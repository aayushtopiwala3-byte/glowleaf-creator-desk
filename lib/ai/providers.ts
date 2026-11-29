// The AI provider chain (V2 §2): Gemini first (with 1 s / 2 s / 4 s + jitter retries), then OpenRouter.
// If both fail the reply is queued for AI for 10 minutes, then read by the rules-only reader.

import { geminiCaller, type ModelCaller } from "./gemini";
import { openrouterCaller } from "./openrouter";
import { safeModelId, safeOpenRouterModelId } from "./model";

export type Provider = "gemini" | "openrouter";

export interface ProviderCaller {
  provider: Provider;
  model: string;
  call: ModelCaller;
  /** Attempts for retryable errors (429 / 5xx / network) before moving to the next provider. */
  attempts: number;
}

export function modelCallers(): ProviderCaller[] {
  const out: ProviderCaller[] = [];
  const g = safeModelId();
  if (process.env.GEMINI_API_KEY && !g.startsWith("INVALID")) out.push({ provider: "gemini", model: g, call: geminiCaller, attempts: 4 });
  const o = safeOpenRouterModelId();
  if (process.env.OPENROUTER_API_KEY && !o.startsWith("INVALID")) out.push({ provider: "openrouter", model: o, call: openrouterCaller, attempts: 2 });
  return out;
}
