// Thin Gemini wrapper. One job: return the model's JSON text + token usage, or a typed error.

import { GoogleGenAI, ThinkingLevel } from "@google/genai";
import { resolveModel } from "./model";

export interface ModelCall {
  system: string;
  prompt: string;
  jsonSchema: unknown;
}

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

export const geminiCaller: ModelCaller = async (call) => {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new ModelError("GEMINI_API_KEY is not set", null, false);
  const model = resolveModel();
  client ??= new GoogleGenAI({ apiKey: key });
  const is25 = model.includes("2.5");
  const run = async (withTemperature: boolean) =>
    client!.models.generateContent({
      model,
      contents: call.prompt,
      config: {
        systemInstruction: call.system,
        responseMimeType: "application/json",
        responseJsonSchema: call.jsonSchema,
        ...(withTemperature ? { temperature: 0 } : {}),
        thinkingConfig: is25 ? { thinkingBudget: 0 } : { thinkingLevel: ThinkingLevel.LOW },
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
    const status = typeof (e as { status?: unknown }).status === "number" ? (e as { status: number }).status : null;
    const msg = e instanceof Error ? e.message : String(e);
    const retryable = status === null || status === 429 || status >= 500;
    throw new ModelError(msg.slice(0, 500), status, retryable);
  }
};
