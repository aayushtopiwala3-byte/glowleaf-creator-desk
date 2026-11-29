// Scheduler bookkeeping (D38): which scheduler sent a tick, the last tick per source, and the
// stale-scheduler alert. Several independent schedulers drive /api/tick and /api/cron/tick so one
// failing never stalls runs; piggyback ticks on page loads are a safety net, not a scheduler.

import { desc, gte, inArray, lt } from "drizzle-orm";
import type { DB } from "./db/client";
import { settings as settingsTable, systemEvents } from "./db/schema";
import { getEnv } from "./env";
import { newId } from "./ids";

export const SCHEDULED_SOURCES = ["cron-job.org", "qstash", "github-actions", "cron"] as const;
export const ALL_SOURCES = [...SCHEDULED_SOURCES, "piggyback", "manual"] as const;
export const STALE_TICK_MIN = 6;
/** Alert once the scheduler has been stale for this long (on top of STALE_TICK_MIN). */
export const ALERT_AFTER_STALE_MIN = 10;

const KNOWN = new Set<string>(ALL_SOURCES);

/** Work out which scheduler sent a tick: explicit header, QStash signature, or the caller's user agent. */
export function detectTickSource(req: Request): string {
  const h = (req.headers.get("x-tick-source") ?? "").trim().toLowerCase();
  if (h && KNOWN.has(h) && h !== "piggyback") return h;
  if (req.headers.get("upstash-signature")) return "qstash";
  const ua = (req.headers.get("user-agent") ?? "").toLowerCase();
  if (ua.includes("cron-job.org")) return "cron-job.org";
  if (ua.includes("upstash") || ua.includes("qstash")) return "qstash";
  if (ua.includes("github")) return "github-actions";
  return "manual";
}

export function isScheduledSource(s: string | null | undefined): boolean {
  return !!s && (SCHEDULED_SOURCES as readonly string[]).includes(s);
}

/** Record that a scheduler called us even when the tick itself was skipped by the 30 s throttle. */
export async function recordTickReceipt(db: DB, source: string, skipped: boolean): Promise<void> {
  await db.insert(systemEvents).values({ id: newId(), kind: "tick_received", ok: true, detail: { source, skipped }, createdAt: new Date() });
}

export type LastBySource = Record<string, Date | null>;

/** Last time each source delivered a tick (run or throttled), looking back 7 days. */
export async function lastTickBySource(db: DB): Promise<LastBySource> {
  const out: LastBySource = Object.fromEntries(ALL_SOURCES.map((s) => [s, null]));
  const since = new Date(Date.now() - 7 * 86400000);
  const rows = await db
    .select({ kind: systemEvents.kind, detail: systemEvents.detail, at: systemEvents.createdAt })
    .from(systemEvents)
    .where(inArray(systemEvents.kind, ["tick", "tick_piggyback", "tick_received"]))
    .orderBy(desc(systemEvents.createdAt))
    .limit(600);
  for (const r of rows) {
    if (r.at < since) break;
    const src = r.kind === "tick_piggyback" ? "piggyback" : ((r.detail as { source?: string } | null)?.source ?? "manual");
    const key = KNOWN.has(src) ? src : "manual";
    if (!out[key]) out[key] = r.at;
  }
  void gte;
  return out;
}

export function lastScheduled(by: LastBySource): Date | null {
  let best: Date | null = null;
  for (const s of SCHEDULED_SOURCES) {
    const d = by[s];
    if (d && (!best || d > best)) best = d;
  }
  return best;
}

export function isStale(last: Date | null, now = new Date()): boolean {
  return !last || now.getTime() - last.getTime() > STALE_TICK_MIN * 60000;
}

/**
 * When the scheduler has been stale for more than ALERT_AFTER_STALE_MIN minutes, email ADMIN_ALERT_EMAIL —
 * at most once per hour across all instances. Called from every tick (including piggyback ticks).
 */
export async function maybeSendStaleAlert(db: DB, now = new Date()): Promise<boolean> {
  const to = getEnv().ADMIN_ALERT_EMAIL?.trim().toLowerCase();
  if (!to) return false;
  const by = await lastTickBySource(db);
  const last = lastScheduled(by);
  const staleFor = last ? (now.getTime() - last.getTime()) / 60000 : Infinity;
  if (staleFor <= STALE_TICK_MIN + ALERT_AFTER_STALE_MIN) return false;
  const claim = await db
    .insert(settingsTable)
    .values({ key: "_admin_alert_at", value: now.getTime(), updatedAt: now })
    .onConflictDoUpdate({ target: settingsTable.key, set: { value: now.getTime(), updatedAt: now }, setWhere: lt(settingsTable.updatedAt, new Date(now.getTime() - 3600000)) })
    .returning({ key: settingsTable.key });
  if (!claim.length) return false;
  const { sendAdminAlert } = await import("./jobs/alerts");
  await sendAdminAlert(db, to, { staleMin: Number.isFinite(staleFor) ? Math.round(staleFor) : null, lastBySource: by });
  return true;
}
