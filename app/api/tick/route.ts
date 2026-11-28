// POST /api/tick — "Run tick now" from the UI, and the keyless scheduler endpoint (GitHub Actions,
// cron-job.org). Ticks are idempotent, so exposing this is safe; /api/cron/tick is the signed variant.

import { getDb } from "@/lib/db/client";
import { guarded, json } from "@/lib/http";
import { runTick } from "@/lib/jobs/tick";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const SOURCES = new Set(["github-actions", "cron-job.org", "qstash", "manual"]);

export const POST = guarded(async (req: Request) => {
  const s = (req.headers.get("x-tick-source") ?? "manual").toLowerCase();
  const db = await getDb();
  return json(await runTick(db, { source: SOURCES.has(s) ? s : "manual" }));
});

export const GET = POST;
