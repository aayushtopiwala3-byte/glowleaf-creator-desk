// POST /api/tick — "Run tick now" from the UI. Ticks are idempotent, so this is safe to expose.
// The scheduler uses the authenticated /api/cron/tick.

import { getDb } from "@/lib/db/client";
import { guarded, json } from "@/lib/http";
import { runTick } from "@/lib/jobs/tick";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export const POST = guarded(async () => {
  const db = await getDb();
  return json(await runTick(db, { source: "manual" }));
});
