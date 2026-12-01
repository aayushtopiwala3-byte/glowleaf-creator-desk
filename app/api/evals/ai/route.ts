// GET /api/evals/ai — runs the AI reply-reading eval set against the live model (Gemini, then the
// OpenRouter fallback if Gemini fails). Scores each field AND the decision the engine makes from the
// reading (same checker + engine as production), with C-23…C-31 (D35) reported separately.
// Uses the production AI cache, so a second run is served from cache and must be identical.

import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { aiCache, aiCalls } from "@/lib/db/schema";
import { guarded, json } from "@/lib/http";
import { CASES, EVAL_ALSO_OK, EVAL_STATE, RECORDED } from "@/lib/evals/cases";
import { readReplyWithAi } from "@/lib/reply/aiReader";
import { modelCallers, type ProviderCaller } from "@/lib/ai/providers";
import { makeGeminiCaller } from "@/lib/ai/gemini";
import { toEngineReply, verifyReading } from "@/lib/reply/checker";
import { readSignals } from "@/lib/reply/rulesReader";
import { decide } from "@/lib/engine/decide";
import { newId } from "@/lib/ids";
import type { Reading, ReplyContext } from "@/lib/reply/types";
import type { InvitationState } from "@/lib/engine/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const sameSet = (a: number[], b: number[]) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());
const V2 = new Set(["C-23", "C-24", "C-25", "C-26", "C-27", "C-28", "C-29", "C-30", "C-31"]);
const S = { counterEnabled: true, holdingNoteEnabled: true, reminderAfterMin: 30, noResponseAfterMin: 30 };

function caseFor(reply: string): string | null {
  return CASES.find((c) => c.replies.some((r) => r.text === reply))?.id ?? null;
}

function outcome(reading: Reading, reply: string, ctx: ReplyContext, state: InvitationState) {
  const v = verifyReading(reading, reply);
  const sig = readSignals(reply, "Re: [INV-001]", {}, ctx);
  const d = decide(state, toEngineReply(v, sig, ctx), S, new Date(0));
  return { rule: d.ruleId, state: d.nextState.state, fee: d.agreedFee ?? null, verified: v.reading, notes: v.notes };
}

export const GET = guarded(async (req: Request) => {
  // ?provider=openrouter runs the set through the fallback alone, to prove it works without waiting for Gemini to fail.
  const q = new URL(req.url).searchParams;
  const only = q.get("provider");
  // V5 A6: ?fresh=1 skips the AI cache and writes nothing (no cache rows, no call log) so latency can be
  // measured; ?thinking=minimal|low picks the Gemini thinking level; ?offset=&limit= take a slice of the set.
  const fresh = q.get("fresh") === "1";
  const callLog: { provider: string; ms: number; ok: boolean; tokensIn?: number; tokensOut?: number; error?: string }[] = [];
  const thinking = q.get("thinking");
  const offset = Math.max(0, Number(q.get("offset") ?? 0) || 0);
  const limit = Math.max(1, Number(q.get("limit") ?? 1000) || 1000);
  const callers: ProviderCaller[] = modelCallers()
    .filter((c) => !only || c.provider === only)
    .map((c) => (c.provider === "gemini" && (thinking === "minimal" || thinking === "low" || thinking === "off") ? { ...c, call: makeGeminiCaller(thinking) } : c))
    // ?attempts=1 → one call per reply (no retries), so per-call latency is measured, not retry chains.
    .map((c) => (q.get("attempts") ? { ...c, attempts: Math.max(1, Number(q.get("attempts")) || 1) } : c))
    .map((c) => ({
      ...c,
      call: async (mc) => {
        const t0 = Date.now();
        try {
          const r = await c.call(mc);
          callLog.push({ provider: c.provider, ms: Date.now() - t0, ok: true, tokensIn: r.tokensIn, tokensOut: r.tokensOut });
          return r;
        } catch (e) {
          callLog.push({ provider: c.provider, ms: Date.now() - t0, ok: false, error: String((e as Error).message ?? e).slice(0, 160) });
          throw e;
        }
      },
    }));
  if (!callers.length) return json({ error: "No AI provider configured (GEMINI_API_KEY / OPENROUTER_API_KEY), so the live AI eval cannot run. The rules-only reader is in use." }, 503);
  const db = await getDb();
  const started = Date.now();
  let cost = 0;
  const fields = { intent: 0, fees: 0, extras: 0, opt_out: 0, auto_reply: 0, decision: 0 };
  let v2n = 0;
  let v2ok = 0;
  const providers: Record<string, number> = {};
  const rows: { caseId: string | null; reply: string; ok: Record<string, boolean>; expected: unknown; got: unknown; provider?: string; error?: string; cached?: boolean }[] = [];
  const latencies: number[] = [];
  for (const [reply, exp] of Object.entries(RECORDED).slice(offset, offset + limit)) {
    const st = EVAL_STATE[reply] ?? { state: "INVITED" as const, currentOffer: 10000, lastAsked: "invite" as const };
    const ctx: ReplyContext = { currentOffer: st.currentOffer, maxFee: 14000, deliverables: "1 Reel and 2 Stories", postDeadline: "2026-12-15", campaign: "Glow Serum Launch", lastAsked: st.lastAsked };
    const state: InvitationState = { inviteId: "INV-001", state: st.state, standardFee: 10000, maxFee: 14000, currentOffer: st.currentOffer, counterUsed: st.state === "COUNTERED", clarificationUsed: st.state === "CLARIFYING", reminderUsed: false, awaitingSince: new Date(0), outboundCount: 2, lastAsked: st.lastAsked, agreedFee: st.state === "CONFIRMED" ? 10000 : null };
    const caseId = caseFor(reply);
    const t0 = Date.now();
    const res = await readReplyWithAi(reply, ctx, {
      callers,
      cacheGet: async (h) => (fresh ? null : (((await db.select().from(aiCache).where(eq(aiCache.hash, h)))[0]?.output as Reading) ?? null)),
      cachePut: async (h, r, model) => {
        if (!fresh) await db.insert(aiCache).values({ hash: h, output: r, model, createdAt: new Date() }).onConflictDoNothing();
      },
      log: async (row) => {
        if (!fresh) await db.insert(aiCalls).values({ id: newId(), runId: null, invitationId: null, purpose: "eval", ...row, createdAt: new Date() });
      },
    });
    if (res.ok && !res.cached) latencies.push(Date.now() - t0);
    if (!res.ok) {
      rows.push({ caseId, reply, ok: {}, expected: null, got: null, error: res.error });
      if (caseId && V2.has(caseId)) v2n++;
      continue;
    }
    cost += res.costUsd;
    providers[res.provider] = (providers[res.provider] ?? 0) + 1;
    const want = outcome(exp, reply, ctx, state);
    const got = outcome(res.reading, reply, ctx, state);
    const g = got.verified;
    const w = want.verified;
    const ok = {
      intent: g.intent === exp.intent || (g.fee_amounts.length > 0 && sameSet(g.fee_amounts.map((f) => f.value), w.fee_amounts.map((f) => f.value))),
      fees: sameSet(g.fee_amounts.filter((f) => f.firm).map((f) => f.value), w.fee_amounts.filter((f) => f.firm).map((f) => f.value)),
      extras: JSON.stringify([...new Set(g.extra_requests.map((e) => e.type))].sort()) === JSON.stringify([...new Set(exp.extra_requests.map((e) => e.type))].sort()),
      opt_out: !!g.opt_out_quote === !!exp.opt_out_quote,
      auto_reply: g.is_auto_reply === exp.is_auto_reply,
      decision: (got.rule === want.rule && got.state === want.state && got.fee === want.fee) || (EVAL_ALSO_OK[reply] ?? []).some((a) => a.rule === got.rule && a.state === got.state),
    };
    const alternative = ok.decision && got.rule !== want.rule;
    for (const k of Object.keys(fields) as (keyof typeof fields)[]) if (ok[k]) fields[k]++;
    if (caseId && V2.has(caseId)) {
      v2n++;
      if (ok.decision) v2ok++;
    }
    rows.push({
      caseId,
      reply,
      ok,
      provider: res.provider,
      cached: res.cached,
      expected: { rule: want.rule, state: want.state, fee: want.fee, ...(alternative ? { note: "model chose an outcome the spec also allows" } : {}) },
      got: { rule: got.rule, state: got.state, fee: got.fee, intent: g.intent, fee_amounts: g.fee_amounts, extra_requests: g.extra_requests, confidence: g.confidence, checker: got.notes },
    });
  }
  const n = rows.filter((r) => !r.error).length;
  const sorted = [...latencies].sort((a, b) => a - b);
  const pct = (p: number) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)] : null);
  return json({
    fresh,
    thinking: thinking ?? "default",
    latencyMs: { n: sorted.length, p50: pct(50), p95: pct(95), max: sorted.at(-1) ?? null, all: latencies },
    calls: callLog,
    model: callers.map((c) => `${c.provider}:${c.model}`).join(" → "),
    providers,
    n,
    accuracy: Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, n ? v / n : 0])),
    v2: { cases: "C-23…C-31", replies: v2n, decisionCorrect: v2ok, accuracy: v2n ? v2ok / v2n : 0 },
    costUsd: cost,
    ms: Date.now() - started,
    rows,
  });
});
