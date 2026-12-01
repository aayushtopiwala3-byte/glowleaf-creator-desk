// OpenRouter fallback (V2 §2): OpenAI-compatible chat completions, same prompt, same JSON schema,
// same Zod validation and checker downstream. Used only when Gemini fails.

import { resolveOpenRouterModel } from "./model";
import { ModelError, type ModelCaller } from "./gemini";
import { siteUrl } from "../env";

const ENDPOINT = "https://openrouter.ai/api/v1/chat/completions";
let strictSchemaRejected = false;

export const openrouterCaller: ModelCaller = async (call) => {
  // Tolerate stray whitespace or quotes from copy-paste into the Vercel dashboard.
  const key = process.env.OPENROUTER_API_KEY?.trim().replace(/^["']|["']$/g, "").trim();
  if (!key) throw new ModelError("OPENROUTER_API_KEY is not set", null, false);
  const model = resolveOpenRouterModel();
  const send = async (strict: boolean) => {
    const res = await fetch(ENDPOINT, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "HTTP-Referer": siteUrl(), "X-Title": "Creator Desk" },
      body: JSON.stringify({
        model,
        temperature: 0,
        messages: [
          { role: "system", content: call.system },
          { role: "user", content: call.prompt },
        ],
        response_format: strict ? { type: "json_schema", json_schema: { name: "reply_reading", strict: true, schema: call.jsonSchema } } : { type: "json_object" },
      }),
      signal: AbortSignal.timeout(call.timeoutMs ?? 20000),
    });
    return res;
  };
  let res: Response;
  try {
    res = await send(!strictSchemaRejected);
    if (res.status === 400 && !strictSchemaRejected) {
      // Some routes don't accept strict json_schema; plain JSON mode + Zod validation is equivalent for us.
      strictSchemaRejected = true;
      res = await send(false);
    }
  } catch (e) {
    throw new ModelError(`OpenRouter request failed: ${(e as Error).message}`, null, true);
  }
  if (!res.ok) {
    const body = (await res.text().catch(() => "")).slice(0, 300);
    const hint = res.status === 401 ? " (OPENROUTER_API_KEY is not a valid key — create a new one at openrouter.ai/keys)" : res.status === 402 ? " (no OpenRouter credits — add credits at openrouter.ai/credits)" : "";
    throw new ModelError(`OpenRouter HTTP ${res.status}: ${body}${hint}`, res.status, res.status === 429 || res.status >= 500);
  }
  const data = (await res.json()) as { choices?: { message?: { content?: string } }[]; usage?: { prompt_tokens?: number; completion_tokens?: number }; error?: { message?: string } };
  if (data.error) throw new ModelError(`OpenRouter error: ${data.error.message}`, null, true);
  const text = data.choices?.[0]?.message?.content ?? "";
  return { text, tokensIn: data.usage?.prompt_tokens ?? 0, tokensOut: data.usage?.completion_tokens ?? 0, model };
};
