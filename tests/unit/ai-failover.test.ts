// V2 §2: Gemini → OpenRouter → queued → rules. The serving provider is recorded.

import { describe, expect, it } from "vitest";
import { readReplyWithAi, type AiCallLog } from "@/lib/reply/aiReader";
import { ModelError, type ModelCaller } from "@/lib/ai/gemini";
import type { ProviderCaller } from "@/lib/ai/providers";
import { RECORDED } from "@/lib/evals/cases";
import type { Reading } from "@/lib/reply/types";

const ctx = { currentOffer: 10000, maxFee: 14000, deliverables: "1 Reel", postDeadline: "2026-12-15", campaign: "Launch", lastAsked: "invite" as const };
const ok = (r: Reading): ModelCaller => async () => ({ text: JSON.stringify(r), tokensIn: 100, tokensOut: 50, model: "x" });
const fail = (status: number): ModelCaller => async () => {
  throw new ModelError(`HTTP ${status}`, status, status === 429 || status >= 500);
};

function deps(callers: ProviderCaller[]) {
  const logs: AiCallLog[] = [];
  const cache = new Map<string, Reading>();
  return {
    logs,
    d: {
      callers,
      cacheGet: async (h: string) => cache.get(h) ?? null,
      cachePut: async (h: string, r: Reading) => void cache.set(h, r),
      log: async (row: AiCallLog) => void logs.push(row),
      sleep: async () => undefined,
    },
  };
}

describe("AI provider failover", () => {
  const reading = RECORDED["I can do it for 12,000"];
  it("Gemini fails (503 ×4) → OpenRouter serves the reading", async () => {
    const { d, logs } = deps([
      { provider: "gemini", model: "gemini-3.8-flash", call: fail(503), attempts: 4 },
      { provider: "openrouter", model: "google/gemini-3.8-flash", call: ok(reading), attempts: 2 },
    ]);
    const res = await readReplyWithAi("I can do it for 12,000", ctx, d);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.provider).toBe("openrouter");
      expect(res.model).toBe("google/gemini-3.8-flash");
      expect(res.reading.fee_amounts[0].value).toBe(12000);
    }
    expect(logs.map((l) => [l.provider, l.valid])).toEqual([["gemini", false], ["openrouter", true]]);
    expect(logs[0].retries).toBe(3); // 1 s / 2 s / 4 s
  });
  it("Gemini healthy → Gemini serves, OpenRouter untouched", async () => {
    let orCalls = 0;
    const { d } = deps([
      { provider: "gemini", model: "gemini-3.8-flash", call: ok(reading), attempts: 4 },
      { provider: "openrouter", model: "google/gemini-3.8-flash", call: async (c) => { orCalls++; return ok(reading)(c); }, attempts: 2 },
    ]);
    const res = await readReplyWithAi("I can do it for 12,000", ctx, d);
    expect(res.ok && res.provider).toBe("gemini");
    expect(orCalls).toBe(0);
  });
  it("both fail with retryable errors → not ok, retryable (queued for AI, then rules)", async () => {
    const { d } = deps([
      { provider: "gemini", model: "gemini-3.8-flash", call: fail(429), attempts: 4 },
      { provider: "openrouter", model: "google/gemini-3.8-flash", call: fail(500), attempts: 2 },
    ]);
    const res = await readReplyWithAi("I can do it for 12,000", ctx, d);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.retryable).toBe(true);
      expect(res.error).toContain("gemini:");
      expect(res.error).toContain("openrouter:");
    }
  });
  it("invalid JSON from Gemini twice → OpenRouter", async () => {
    const { d } = deps([
      { provider: "gemini", model: "gemini-3.8-flash", call: async () => ({ text: "{not json", tokensIn: 1, tokensOut: 1, model: "x" }), attempts: 4 },
      { provider: "openrouter", model: "google/gemini-3.8-flash", call: ok(reading), attempts: 2 },
    ]);
    const res = await readReplyWithAi("I can do it for 12,000", ctx, d);
    expect(res.ok && res.provider).toBe("openrouter");
  });
  it("no providers → not ok, not retryable (rules reader)", async () => {
    const { d } = deps([]);
    const res = await readReplyWithAi("x", ctx, d);
    expect(res.ok).toBe(false);
  });
});
