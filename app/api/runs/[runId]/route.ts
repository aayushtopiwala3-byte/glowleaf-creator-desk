// GET /api/runs/{runId} — run + every invitation's current status, agreed fee, flags, next timer.

import { asc, eq } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { invitations, runs } from "@/lib/db/schema";
import { guarded, json } from "@/lib/http";
import { maybeTick, summaryLines } from "@/lib/jobs/tick";
import { computeCounts } from "@/lib/counts";
import { nextTimer } from "@/lib/engine/tick";
import { rowToState } from "@/lib/jobs/apply";
import { runNow } from "@/lib/jobs/context";
import type { RunSettings } from "@/lib/settings-defaults";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export const GET = guarded(async (_req: Request, ctx: { params: Promise<{ runId: string }> }) => {
  const { runId } = await ctx.params;
  const db = await getDb();
  const exists = (await db.select({ id: runs.id }).from(runs).where(eq(runs.id, runId)))[0];
  if (!exists) return json({ error: `Run ${runId} not found` }, 404);
  await maybeTick(db, runId);
  const run = (await db.select().from(runs).where(eq(runs.id, runId)))[0];
  const rows = await db.select().from(invitations).where(eq(invitations.runId, runId)).orderBy(asc(invitations.sheetOrder));
  const s = run.settingsSnapshot as RunSettings;
  const now = runNow(run);
  const summary = await summaryLines(db, runId);
  return json({
    runId: run.id,
    status: run.status,
    mode: run.mode,
    fileName: run.fileName,
    uploadedAt: run.uploadedAt,
    deadlineAt: run.deadlineAt,
    completedAt: run.completedAt,
    clockNow: now,
    settings: s,
    counts: computeCounts(rows, run.status),
    errors: run.errors,
    warnings: run.warnings,
    invitations: rows.map((r) => {
      const t = run.deadlineAt ? nextTimer(rowToState(r), s, run.deadlineAt) : null;
      return {
        inviteId: r.inviteId,
        creatorId: r.creatorId,
        creatorName: r.creatorName,
        creatorEmail: r.creatorEmail,
        managerEmail: r.managerEmail,
        state: r.state,
        status: r.finalStatus ?? "PENDING",
        agreedFee: r.agreedFee,
        standardFee: r.standardFee,
        maxFee: r.maxFee,
        currentOffer: r.currentOffer,
        flags: { counterUsed: r.counterUsed, clarificationUsed: r.clarificationUsed, reminderUsed: r.reminderUsed, lateReply: r.lateReply, bounced: r.bounced },
        reason: r.finalReason,
        nextTimer: t ? { what: t.what, at: t.at, inSeconds: Math.max(0, Math.round((t.at.getTime() - now.getTime()) / 1000)) } : null,
      };
    }),
    summary: { final: summary.final, text: summary.lines.join("\n") },
    links: { run: `/runs/${run.id}`, summary: `/api/runs/${run.id}/summary` },
  });
});
