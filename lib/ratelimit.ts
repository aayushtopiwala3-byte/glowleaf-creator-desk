// D37: fixed-window rate limits stored in Postgres (works across serverless instances).

import { sql } from "drizzle-orm";
import type { DB } from "./db/client";
import { rateLimits } from "./db/schema";

export interface RateResult {
  ok: boolean;
  count: number;
  limit: number;
  resetAt: Date;
}

export async function hitRateLimit(db: DB, key: string, limit: number, windowMs: number, now = new Date()): Promise<RateResult> {
  const cutoff = sql`${new Date(now.getTime() - windowMs).toISOString()}::timestamptz`;
  const nowSql = sql`${now.toISOString()}::timestamptz`;
  const rows = await db
    .insert(rateLimits)
    .values({ key, windowStart: now, count: 1 })
    .onConflictDoUpdate({
      target: rateLimits.key,
      set: {
        count: sql`CASE WHEN ${rateLimits.windowStart} < ${cutoff} THEN 1 ELSE ${rateLimits.count} + 1 END`,
        windowStart: sql`CASE WHEN ${rateLimits.windowStart} < ${cutoff} THEN ${nowSql} ELSE ${rateLimits.windowStart} END`,
      },
    })
    .returning({ count: rateLimits.count, windowStart: rateLimits.windowStart });
  const r = rows[0];
  return { ok: r.count <= limit, count: r.count, limit, resetAt: new Date(r.windowStart.getTime() + windowMs) };
}
