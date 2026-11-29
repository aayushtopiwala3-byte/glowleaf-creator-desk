// Health snapshot for /health, /api/health and the app-wide banners.

import { and, desc, eq, gte, inArray, sql } from "drizzle-orm";
import type { DB } from "./db/client";
import { aiCalls, messages, runs, systemEvents } from "./db/schema";
import { envProblems, getEnv } from "./env";
import { safeModelId } from "./ai/model";

export const STALE_TICK_MIN = 6;

export interface Health {
  dbOk: boolean;
  dbError: string | null;
  lastTick: Date | null;
  lastTickSource: string | null;
  tickStale: boolean;
  lastScheduledTick: Date | null;
  lastWebhook: Date | null;
  lastWebhookOk: boolean | null;
  unmatchedInbound: number;
  emailsToday: number;
  emailDailyLimit: number;
  failedSends24h: number;
  blockedSends24h: number;
  ai: { ok: number; invalid: number; fallback: number; rateLimited: number; cached: number };
  aiCostToday: number;
  aiCostMonth: number;
  ceilingHitRuns: number;
  aiCeilingUsd: number;
  queuedForAi: number;
  envProblems: string[];
  provider: string;
  model: string;
  recentErrors: { kind: string; at: Date; detail: unknown }[];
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
    lastWebhook: null,
    lastWebhookOk: null,
    unmatchedInbound: 0,
    emailsToday: 0,
    emailDailyLimit: env.EMAIL_DAILY_LIMIT,
    failedSends24h: 0,
    blockedSends24h: 0,
    ai: { ok: 0, invalid: 0, fallback: 0, rateLimited: 0, cached: 0 },
    aiCostToday: 0,
    aiCostMonth: 0,
    ceilingHitRuns: 0,
    aiCeilingUsd: env.AI_COST_CEILING_USD,
    queuedForAi: 0,
    envProblems: envProblems(),
    provider: env.EMAIL_PROVIDER,
    model: safeModelId(),
    recentErrors: [],
  };
  try {
    const now = new Date();
    const dayStart = startOfIstDay(now);
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const ago24 = new Date(now.getTime() - 86400000);
    const [tick] = await db.select().from(systemEvents).where(inArray(systemEvents.kind, ["tick", "tick_piggyback"])).orderBy(desc(systemEvents.createdAt)).limit(1);
    // A "scheduled" tick is one from the scheduler (cron / QStash / GitHub Actions), not a manual click.
    const recentTicks = await db.select().from(systemEvents).where(eq(systemEvents.kind, "tick")).orderBy(desc(systemEvents.createdAt)).limit(25);
    const sched = recentTicks.find((t) => (t.detail as { source?: string } | null)?.source !== "manual");
    const [hook] = await db.select().from(systemEvents).where(inArray(systemEvents.kind, ["webhook", "inbound_poll"])).orderBy(desc(systemEvents.createdAt)).limit(1);
    base.lastTick = tick?.createdAt ?? null;
    base.lastTickSource = tick ? (tick.kind === "tick" ? ((tick.detail as { source?: string })?.source ?? "scheduler") : "piggyback") : null;
    base.lastScheduledTick = sched?.createdAt ?? null;
    base.tickStale = !sched || now.getTime() - sched.createdAt.getTime() > STALE_TICK_MIN * 60000;
    base.lastWebhook = hook?.createdAt ?? null;
    base.lastWebhookOk = hook?.ok ?? null;
    const cnt = async (where: ReturnType<typeof and>) => Number((await db.select({ n: sql<number>`count(*)` }).from(messages).where(where))[0]?.n ?? 0);
    base.unmatchedInbound = await cnt(eq(messages.status, "unmatched"));
    base.emailsToday = await cnt(and(eq(messages.status, "sent"), gte(messages.createdAt, dayStart)));
    base.failedSends24h = await cnt(and(eq(messages.status, "failed"), gte(messages.createdAt, ago24)));
    base.blockedSends24h = await cnt(and(eq(messages.status, "blocked"), gte(messages.createdAt, ago24)));
    base.queuedForAi = await cnt(eq(messages.status, "queued_for_ai"));
    const calls = await db.select().from(aiCalls).where(gte(aiCalls.createdAt, monthStart));
    for (const c of calls) {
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
      return { kind: e.kind, at: e.createdAt, detail: rest };
    });
  } catch (e) {
    base.dbOk = false;
    base.dbError = e instanceof Error ? e.message : String(e);
  }
  return base;
}
