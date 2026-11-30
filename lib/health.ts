// Health snapshot for /health, /api/health and the app-wide banners.

import { and, desc, eq, gte, inArray, sql } from "drizzle-orm";
import type { DB } from "./db/client";
import { aiCalls, messages, runs, systemEvents } from "./db/schema";
import { isReservedDomain } from "./email/reserved";
import { envProblems, getEnv } from "./env";
import { safeModelId, safeOpenRouterModelId } from "./ai/model";
import { isStale, lastScheduled, lastTickBySource, STALE_TICK_MIN, type LastBySource } from "./scheduler";

export { STALE_TICK_MIN };

export interface Health {
  dbOk: boolean;
  dbError: string | null;
  lastTick: Date | null;
  lastTickSource: string | null;
  tickStale: boolean;
  lastScheduledTick: Date | null;
  ticksBySource: LastBySource;
  lastWebhook: Date | null;
  lastWebhookOk: boolean | null;
  unmatchedInbound: number;
  emailsToday: number;
  emailDailyLimit: number;
  failedSends24h: number;
  blockedSends24h: number;
  /** Failed/blocked sends from test traffic (reserved domains, sandbox runs) — shown, never flagged. */
  testIssues24h: number;
  ai: { ok: number; invalid: number; fallback: number; rateLimited: number; cached: number };
  aiCostToday: number;
  aiCostMonth: number;
  ceilingHitRuns: number;
  aiCeilingUsd: number;
  queuedForAi: number;
  envProblems: string[];
  provider: string;
  model: string;
  fallbackModel: string;
  fallbackConfigured: boolean;
  aiByProvider: Record<string, number>;
  recentErrors: { kind: string; at: Date; detail: unknown; test?: boolean }[];
  qstashSchedule: { at: Date; ok: boolean; detail: unknown } | null;
}

function startOfIstDay(now = new Date()): Date {
  const ist = new Date(now.getTime() + 5.5 * 3600000);
  ist.setUTCHours(0, 0, 0, 0);
  return new Date(ist.getTime() - 5.5 * 3600000);
}

export async function getHealth(db: DB): Promise<Health> {
  const env = getEnv();
  const base: Health = {
    dbOk: true,
    dbError: null,
    lastTick: null,
    lastTickSource: null,
    tickStale: true,
    lastScheduledTick: null,
    ticksBySource: {},
    lastWebhook: null,
    lastWebhookOk: null,
    unmatchedInbound: 0,
    emailsToday: 0,
    emailDailyLimit: env.EMAIL_DAILY_LIMIT,
    failedSends24h: 0,
    blockedSends24h: 0,
    testIssues24h: 0,
    ai: { ok: 0, invalid: 0, fallback: 0, rateLimited: 0, cached: 0 },
    aiCostToday: 0,
    aiCostMonth: 0,
    ceilingHitRuns: 0,
    aiCeilingUsd: env.AI_COST_CEILING_USD,
    queuedForAi: 0,
    envProblems: envProblems(),
    provider: env.EMAIL_PROVIDER,
    model: safeModelId(),
    fallbackModel: safeOpenRouterModelId(),
    fallbackConfigured: !!env.OPENROUTER_API_KEY,
    aiByProvider: {},
    recentErrors: [],
    qstashSchedule: null,
  };
  try {
    const now = new Date();
    const dayStart = startOfIstDay(now);
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const ago24 = new Date(now.getTime() - 86400000);
    const [tick] = await db.select().from(systemEvents).where(inArray(systemEvents.kind, ["tick", "tick_piggyback"])).orderBy(desc(systemEvents.createdAt)).limit(1);
    // A "scheduled" tick comes from a scheduler (cron-job.org / QStash / GitHub / CRON_SECRET), never a page load or click.
    base.ticksBySource = await lastTickBySource(db);
    const schedAt = lastScheduled(base.ticksBySource);
    const [hook] = await db.select().from(systemEvents).where(inArray(systemEvents.kind, ["webhook", "inbound_poll"])).orderBy(desc(systemEvents.createdAt)).limit(1);
    base.lastTick = tick?.createdAt ?? null;
    base.lastTickSource = tick ? (tick.kind === "tick" ? ((tick.detail as { source?: string })?.source ?? "scheduler") : "piggyback") : null;
    base.lastScheduledTick = schedAt;
    base.tickStale = isStale(schedAt, now);
    const [qs] = await db.select().from(systemEvents).where(eq(systemEvents.kind, "qstash_schedule")).orderBy(desc(systemEvents.createdAt)).limit(1);
    base.qstashSchedule = qs ? { at: qs.createdAt, ok: qs.ok, detail: qs.detail } : null;
    base.lastWebhook = hook?.createdAt ?? null;
    base.lastWebhookOk = hook?.ok ?? null;
    const cnt = async (where: ReturnType<typeof and>) => Number((await db.select({ n: sql<number>`count(*)` }).from(messages).where(where))[0]?.n ?? 0);
    base.unmatchedInbound = await cnt(eq(messages.status, "unmatched"));
    base.emailsToday = await cnt(and(eq(messages.status, "sent"), gte(messages.createdAt, dayStart)));
    // §5.1: failures/blocks addressed to reserved test domains, or in sandbox runs, are test traffic
    // (golden suite, harness, sandbox). They are listed as "test" but never flag the health state.
    const bad = await db
      .select({ status: messages.status, to: messages.toAddr, mode: runs.mode, source: runs.source })
      .from(messages)
      .leftJoin(runs, eq(runs.id, messages.runId))
      .where(and(inArray(messages.status, ["failed", "blocked"]), gte(messages.createdAt, ago24)));
    const isTest = (m: { to: string; mode: string | null; source: string | null }) => isReservedDomain(m.to) || m.mode === "sandbox" || m.source === "test";
    base.failedSends24h = bad.filter((m) => m.status === "failed" && !isTest(m)).length;
    base.blockedSends24h = bad.filter((m) => m.status === "blocked" && !isTest(m)).length;
    base.testIssues24h = bad.filter(isTest).length;
    base.queuedForAi = await cnt(eq(messages.status, "queued_for_ai"));
    const calls = await db.select().from(aiCalls).where(gte(aiCalls.createdAt, monthStart));
    for (const c of calls) {
      if (c.valid && !c.cached) base.aiByProvider[c.provider] = (base.aiByProvider[c.provider] ?? 0) + 1;
      if (c.cached) base.ai.cached++;
      else if (c.valid) base.ai.ok++;
      else {
        base.ai.invalid++;
        if (c.error && /429|quota|rate/i.test(c.error)) base.ai.rateLimited++;
      }
      base.aiCostMonth += c.costUsd;
      if (c.createdAt >= dayStart) base.aiCostToday += c.costUsd;
    }
    base.ai.fallback = Number((await db.select({ n: sql<number>`count(*)` }).from(systemEvents).where(and(eq(systemEvents.kind, "ai_fallback"), gte(systemEvents.createdAt, monthStart))))[0]?.n ?? 0);
    base.ceilingHitRuns = Number((await db.select({ n: sql<number>`count(*)` }).from(runs).where(eq(runs.aiCeilingHit, true)))[0]?.n ?? 0);
    base.recentErrors = (await db.select().from(systemEvents).where(and(eq(systemEvents.ok, false), gte(systemEvents.createdAt, ago24))).orderBy(desc(systemEvents.createdAt)).limit(15)).map((e) => {
      // Public page: drop sender/subject fields of inbound mail.
      const d = (e.detail ?? {}) as Record<string, unknown>;
      const { from: _f, subject: _s, ...rest } = d;
      void _f;
      void _s;
      const to = typeof d.to === "string" ? d.to : null;
      const test = !!to && isReservedDomain(to);
      return { kind: e.kind, at: e.createdAt, detail: rest, test };
    });
  } catch (e) {
    base.dbOk = false;
    base.dbError = e instanceof Error ? e.message : String(e);
  }
  return base;
}
