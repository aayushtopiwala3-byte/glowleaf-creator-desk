// D38: the deployed app keeps its own QStash schedule in place. Vercel marks the QStash keys "Sensitive",
// so they can't be pulled to a laptop — the app, which holds them, creates or updates the schedule itself.
// Checked at most every 6 hours (from any tick); same scheduleId, so it never duplicates.

import { lt } from "drizzle-orm";
import type { DB } from "./db/client";
import { settings as settingsTable, systemEvents } from "./db/schema";
import { siteUrl } from "./env";
import { newId } from "./ids";

export const QSTASH_SCHEDULE_ID = "creator-desk-tick";
export const QSTASH_CRON = "*/2 * * * *";
const CHECK_EVERY_MS = 6 * 3600 * 1000;

export async function ensureQstashSchedule(db: DB, opts: { force?: boolean } = {}): Promise<{ ok: boolean; detail: string } | null> {
  const token = process.env.QSTASH_TOKEN;
  if (!token) return null;
  const destination = `${siteUrl()}/api/cron/tick`;
  if (destination.startsWith("http://localhost")) return null;
  if (!opts.force) {
    const now = new Date();
    const claim = await db
      .insert(settingsTable)
      .values({ key: "_qstash_schedule_check", value: now.getTime(), updatedAt: now })
      .onConflictDoUpdate({ target: settingsTable.key, set: { value: now.getTime(), updatedAt: now }, setWhere: lt(settingsTable.updatedAt, new Date(now.getTime() - CHECK_EVERY_MS)) })
      .returning({ key: settingsTable.key });
    if (!claim.length) return null;
  }
  try {
    const { Client } = await import("@upstash/qstash");
    const client = new Client({ token, ...(process.env.QSTASH_URL ? { baseUrl: process.env.QSTASH_URL } : {}) });
    await client.schedules.create({ destination, cron: QSTASH_CRON, scheduleId: QSTASH_SCHEDULE_ID, method: "POST", retries: 2 });
    const all = await client.schedules.list();
    const mine = all.find((s) => s.scheduleId === QSTASH_SCHEDULE_ID);
    const detail = `schedule ${QSTASH_SCHEDULE_ID}: ${mine?.cron ?? QSTASH_CRON} → ${mine?.destination ?? destination}${mine?.isPaused ? " (PAUSED)" : ""}`;
    await db.insert(systemEvents).values({ id: newId(), kind: "qstash_schedule", ok: !mine?.isPaused, detail: { destination, cron: QSTASH_CRON, scheduleId: QSTASH_SCHEDULE_ID, paused: !!mine?.isPaused, total: all.length }, createdAt: new Date() });
    return { ok: !mine?.isPaused, detail };
  } catch (e) {
    const msg = e instanceof Error ? e.message.slice(0, 300) : String(e);
    await db.insert(systemEvents).values({ id: newId(), kind: "qstash_schedule", ok: false, detail: { destination, error: msg }, createdAt: new Date() });
    return { ok: false, detail: msg };
  }
}
