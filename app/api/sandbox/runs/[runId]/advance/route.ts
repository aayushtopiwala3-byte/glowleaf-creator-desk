// POST /api/sandbox/runs/{runId}/advance — { minutes } moves a sandbox run's clock forward, then ticks it.

import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { runs } from "@/lib/db/schema";
import { guarded, json } from "@/lib/http";
import { tickRun } from "@/lib/jobs/tick";
import { countsForRun } from "@/lib/counts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export const POST = guarded(async (req: Request, ctx: { params: Promise<{ runId: string }> }) => {
  const { runId } = await ctx.params;
  const db = await getDb();
  const run = (await db.select().from(runs).where(eq(runs.id, runId)))[0];
  if (!run) return json({ error: "run not found" }, 404);
  if (run.mode !== "sandbox") return json({ error: "The clock can only be moved for sandbox runs." }, 403);
  let minutes = 5;
  try {
    const b = (await req.json()) as { minutes?: unknown };
    if (typeof b.minutes === "number" && b.minutes > 0 && b.minutes <= 240) minutes = b.minutes;
  } catch {
    // default 5
  }
  await db.update(runs).set({ sandboxClockOffsetMin: run.sandboxClockOffsetMin + minutes }).where(eq(runs.id, runId));
  const t = await tickRun(db, runId);
  return json({ ok: true, advancedMinutes: minutes, totalOffsetMin: run.sandboxClockOffsetMin + minutes, ...t, counts: await countsForRun(db, runId) });
});
