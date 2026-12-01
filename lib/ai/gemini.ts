// Thin Gemini wrapper. One job: return the model's JSON text + token usage, or a typed error.

import { GoogleGenAI, ThinkingLevel } from "@google/genai";
import { resolveModel } from "./model";

export interface ModelCall {
  system: string;
  prompt: string;
  jsonSchema: unknown;
  /** V5 A5: hard per-call timeout; the caller aborts the request after this many ms. */
  timeoutMs?: number;
}

/** V5 A5: every model call gets at most 20 s. A timeout is retryable (queued for AI, then rules). */
export const AI_CALL_TIMEOUT_MS = 20000;

/** V5 A6 (D66): thinking level for Gemini 3.x Flash. The model id never changes. */
export type GeminiThinking = "minimal" | "low" | "off";
export const GEMINI_THINKING: GeminiThinking = "low";

export interface ModelResult {
  text: string;
  tokensIn: number;
  tokensOut: number;
  model: string;
}

export class ModelError extends Error {
  constructor(
    message: string,
    public status: number | null,
    public retryable: boolean,
  ) {
    super(message);
  }
}

export type ModelCaller = (call: ModelCall) => Promise<ModelResult>;

let client: GoogleGenAI | null = null;
let temperatureRejected = false;

export const geminiCaller: ModelCaller = (call) => makeGeminiCaller(GEMINI_THINKING)(call);

/** A Gemini caller with an explicit thinking level (the AI eval compares levels with this). */
export const makeGeminiCaller = (thinking: GeminiThinking): ModelCaller => async (call) => {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new ModelError("GEMINI_API_KEY is not set", null, false);
  const model = resolveModel();
  client ??= new GoogleGenAI({ apiKey: key });
  const is25 = model.includes("2.5");
  const timeoutMs = call.timeoutMs ?? AI_CALL_TIMEOUT_MS;
  const signal = AbortSignal.timeout(timeoutMs);
  const run = async (withTemperature: boolean) =>
    client!.models.generateContent({
      model,
      contents: call.prompt,
      config: {
        systemInstruction: call.system,
        responseMimeType: "application/json",
        responseJsonSchema: call.jsonSchema,
        ...(withTemperature ? { temperature: 0 } : {}),
        thinkingConfig: is25 || thinking === "off" ? { thinkingBudget: 0 } : { thinkingLevel: thinking === "minimal" ? ThinkingLevel.MINIMAL : ThinkingLevel.LOW },
        abortSignal: signal,
      },
    });
  try {
    let res;
    try {
      res = await run(!temperatureRejected);
    } catch (e) {
      // Newer Flash models may reject sampling parameters; fall back once without temperature.
      const msg = e instanceof Error ? e.message : String(e);
      if (!temperatureRejected && /temperature/i.test(msg)) {
        temperatureRejected = true;
        res = await run(false);
      } else throw e;
    }
    const text = res.text ?? "";
    const u = res.usageMetadata;
    return {
      text,
      tokensIn: u?.promptTokenCount ?? 0,
      tokensOut: (u?.candidatesTokenCount ?? 0) + (u?.thoughtsTokenCount ?? 0),
      model,
    };
  } catch (e) {
    if (e instanceof ModelError) throw e;
    if (signal.aborted) throw new ModelError(`Gemini timed out after ${Math.round(timeoutMs / 1000)} s`, null, true);
    const status = typeof (e as { status?: unknown }).status === "number" ? (e as { status: number }).status : null;
    const msg = e instanceof Error ? e.message : String(e);
    const retryable = status === null || status === 429 || status >= 500;
    throw new ModelError(msg.slice(0, 500), status, retryable);
  }
};
