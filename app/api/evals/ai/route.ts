// GET /api/evals/ai — runs the AI reply-reading eval set against the live Gemini model.
// Uses the production AI cache, so a second run is served from cache and must be identical.

import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { aiCache, aiCalls } from "@/lib/db/schema";
import { guarded, json } from "@/lib/http";
import { RECORDED } from "@/lib/evals/cases";
import { readReplyWithAi } from "@/lib/reply/aiReader";
import { geminiCaller } from "@/lib/ai/gemini";
import { safeModelId } from "@/lib/ai/model";
import { verifyReading } from "@/lib/reply/checker";
import { getEnv } from "@/lib/env";
import { newId } from "@/lib/ids";
import type { Reading } from "@/lib/reply/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const sameSet = (a: number[], b: number[]) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());

export const GET = guarded(async () => {
  if (!getEnv().GEMINI_API_KEY) return json({ error: "GEMINI_API_KEY is not set, so the live AI eval cannot run. The rules-only reader is in use." }, 503);
  const model = safeModelId();
  if (model.startsWith("INVALID")) return json({ error: model }, 503);
  const db = await getDb();
  const started = Date.now();
  let cost = 0;
  const fields = { intent: 0, fees: 0, extras: 0, opt_out: 0, auto_reply: 0 };
  const rows: { reply: string; expected: Partial<Reading>; got: Partial<Reading> | null; ok: Record<string, boolean>; error?: string; cached?: boolean }[] = [];
  const ctx = { currentOffer: 10000, maxFee: 14000, deliverables: "1 Reel and 2 Stories", postDeadline: "2026-12-15", campaign: "Glow Serum Launch", lastAsked: "invite" as const };
  for (const [reply, exp] of Object.entries(RECORDED)) {
    const res = await readReplyWithAi(reply, ctx, {
      caller: geminiCaller,
      model,
      cacheGet: async (h) => ((await db.select().from(aiCache).where(eq(aiCache.hash, h)))[0]?.output as Reading) ?? null,
      cachePut: async (h, r) => {
        await db.insert(aiCache).values({ hash: h, output: r, model, createdAt: new Date() }).onConflictDoNothing();
      },
      log: async (row) => {
        await db.insert(aiCalls).values({ id: newId(), runId: null, invitationId: null, purpose: "eval", ...row, createdAt: new Date() });
      },
    });
    if (!res.ok) {
      rows.push({ reply, expected: exp, got: null, ok: {}, error: res.error });
      continue;
    }
    cost += res.costUsd;
    const g = verifyReading(res.reading, reply).reading;
    const ok = {
      intent: g.intent === exp.intent || (exp.intent === "counter" && g.intent === "accept" && sameSet(g.fee_amounts.map((f) => f.value), exp.fee_amounts.map((f) => f.value))),
      fees: sameSet(g.fee_amounts.filter((f) => f.firm).map((f) => f.value), exp.fee_amounts.filter((f) => f.firm).map((f) => f.value)),
      extras: JSON.stringify([...new Set(g.extra_requests.map((e) => e.type))].sort()) === JSON.stringify([...new Set(exp.extra_requests.map((e) => e.type))].sort()),
      opt_out: !!g.opt_out_quote === !!exp.opt_out_quote,
      auto_reply: g.is_auto_reply === exp.is_auto_reply,
    };
    for (const k of Object.keys(fields) as (keyof typeof fields)[]) if (ok[k]) fields[k]++;
    rows.push({ reply, expected: { intent: exp.intent, fee_amounts: exp.fee_amounts, extra_requests: exp.extra_requests }, got: { intent: g.intent, fee_amounts: g.fee_amounts, extra_requests: g.extra_requests, confidence: g.confidence, summary_for_manager: g.summary_for_manager }, ok, cached: res.cached });
  }
  const n = rows.length;
  return json({ model, n, accuracy: Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, n ? v / n : 0])), costUsd: cost, ms: Date.now() - started, rows });
});
