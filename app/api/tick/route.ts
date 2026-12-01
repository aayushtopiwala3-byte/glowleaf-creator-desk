// POST /api/tick — the keyless scheduler endpoint (cron-job.org, GitHub Actions) and the UI's
// "Run tick now". Ticks are idempotent; at most one real tick runs per 30 s globally (D37) and extra
// calls return 200 { skipped: true }. The scheduler source is recorded either way (D38).

import { lt } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { settings as settingsTable } from "@/lib/db/schema";
import { guarded, json } from "@/lib/http";
import { runTick } from "@/lib/jobs/tick";
import { detectTickSource, recordTickReceipt } from "@/lib/scheduler";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// V5 A7 (D67): 300 s is the Vercel maximum on Hobby with Fluid compute (the code never relies on it).
export const maxDuration = 300;

const TICK_THROTTLE_MS = 30000;

const handler = guarded(async (req: Request) => {
  const source = detectTickSource(req);
  const db = await getDb();
  const now = new Date();
  const claim = await db
    .insert(settingsTable)
    .values({ key: "_tick_api_at", value: now.getTime(), updatedAt: now })
    .onConflictDoUpdate({ target: settingsTable.key, set: { value: now.getTime(), updatedAt: now }, setWhere: lt(settingsTable.updatedAt, new Date(now.getTime() - TICK_THROTTLE_MS)) })
    .returning({ key: settingsTable.key });
  if (!claim.length) {
    await recordTickReceipt(db, source, true);
    return json({ skipped: true, source, reason: "another tick ran in the last 30 s" });
  }
  return json(await runTick(db, { source }));
});

export const POST = handler;
export const GET = handler;
