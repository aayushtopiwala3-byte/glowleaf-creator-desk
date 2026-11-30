// Freeze (V2 §6): delete sandbox and test runs, keeping the newest demo run and the newest live run
// (or the runs named in `keep`). Also removes global suppression rows created by sandbox runs.
// Audit and cost logs (system_events, ai_calls, ai_cache), settings and the brand profile are kept.

import { and, desc, eq, inArray, lt, ne, notInArray, sql } from "drizzle-orm";
import { newId } from "../ids";
import type { DB } from "../db/client";
import { aiCache, aiCalls, creatorNotes, creators, decisions, escalationResolutions, escalations, invitations, postDeal, systemEvents, messages, readingFeedback, replyReadings, runCreators, runSuppression, runs, scheduledReplies, summaries, suppression } from "../db/schema";

export interface FreezePlan {
  keep: { id: string; fileName: string; mode: string; status: string; uploadedAt: Date; why: string }[];
  deleteRuns: { id: string; fileName: string; mode: string; status: string; uploadedAt: Date }[];
  counts: { invitations: number; messages: number; readings: number; runSuppressions: number };
  sandboxSuppressions: { id: string; email: string }[];
}

export async function planFreeze(db: DB, keepIds?: string[]): Promise<FreezePlan> {
  const keep: FreezePlan["keep"] = [];
  if (keepIds?.length) {
    for (const r of await db.select().from(runs).where(inArray(runs.id, keepIds))) keep.push({ id: r.id, fileName: r.fileName, mode: r.mode, status: r.status, uploadedAt: r.uploadedAt, why: "--keep" });
    if (keep.length !== keepIds.length) throw new Error(`Some --keep run ids were not found (${keep.length}/${keepIds.length}); nothing planned.`);
  } else {
    const demo = (await db.select().from(runs).where(eq(runs.isDemo, true)).orderBy(desc(runs.uploadedAt)).limit(1))[0];
    if (demo) keep.push({ id: demo.id, fileName: demo.fileName, mode: demo.mode, status: demo.status, uploadedAt: demo.uploadedAt, why: "newest demo run" });
    const live =
      (await db.select().from(runs).where(and(eq(runs.mode, "live"), eq(runs.source, "user"), ne(runs.status, "REJECTED"))).orderBy(desc(runs.uploadedAt)).limit(1))[0] ??
      (await db.select().from(runs).where(eq(runs.mode, "live")).orderBy(desc(runs.uploadedAt)).limit(1))[0];
    if (live) keep.push({ id: live.id, fileName: live.fileName, mode: live.mode, status: live.status, uploadedAt: live.uploadedAt, why: "newest live run" });
  }
  const keptIds = keep.map((k) => k.id);
  const doomed = await db
    .select({ id: runs.id, fileName: runs.fileName, mode: runs.mode, status: runs.status, uploadedAt: runs.uploadedAt })
    .from(runs)
    .where(keptIds.length ? notInArray(runs.id, keptIds) : undefined)
    .orderBy(desc(runs.uploadedAt));
  const ids = doomed.map((r) => r.id);
  const invIds = ids.length ? (await db.select({ id: invitations.id }).from(invitations).where(inArray(invitations.runId, ids))).map((r) => r.id) : [];
  const msgCount = ids.length ? (await db.select({ id: messages.id }).from(messages).where(inArray(messages.runId, ids))).length : 0;
  const readCount = invIds.length ? (await db.select({ id: replyReadings.id }).from(replyReadings).where(inArray(replyReadings.invitationId, invIds))).length : 0;
  const rsCount = ids.length ? (await db.select({ id: runSuppression.id }).from(runSuppression).where(inArray(runSuppression.runId, ids))).length : 0;

  // Global suppression rows whose source message belongs to a sandbox run (D36).
  const supp = await db.select({ id: suppression.id, email: suppression.email, src: suppression.sourceMessageId }).from(suppression);
  const srcIds = supp.map((s) => s.src).filter((x): x is string => !!x);
  const srcRuns = srcIds.length ? await db.select({ id: messages.id, runId: messages.runId }).from(messages).where(inArray(messages.id, srcIds)) : [];
  const runIds = [...new Set(srcRuns.map((m) => m.runId).filter((x): x is string => !!x))];
  const modes = new Map(runIds.length ? (await db.select({ id: runs.id, mode: runs.mode }).from(runs).where(inArray(runs.id, runIds))).map((r) => [r.id, r.mode]) : []);
  const runOf = new Map(srcRuns.map((m) => [m.id, m.runId ?? ""]));
  const sandboxSuppressions = supp.filter((s) => s.src && modes.get(runOf.get(s.src) ?? "") === "sandbox").map(({ id, email }) => ({ id, email }));

  return { keep, deleteRuns: doomed, counts: { invitations: invIds.length, messages: msgCount, readings: readCount, runSuppressions: rsCount }, sandboxSuppressions };
}

export async function applyFreeze(db: DB, plan: FreezePlan): Promise<void> {
  const ids = plan.deleteRuns.map((r) => r.id);
  await db.transaction(async (tx) => {
    if (plan.sandboxSuppressions.length) await tx.delete(suppression).where(inArray(suppression.id, plan.sandboxSuppressions.map((s) => s.id)));
    if (!ids.length) return;
    const invIds = (await tx.select({ id: invitations.id }).from(invitations).where(inArray(invitations.runId, ids))).map((r) => r.id);
    if (invIds.length) {
      const readingIds = (await tx.select({ id: replyReadings.id }).from(replyReadings).where(inArray(replyReadings.invitationId, invIds))).map((r) => r.id);
      if (readingIds.length) await tx.delete(readingFeedback).where(inArray(readingFeedback.readingId, readingIds));
      await tx.delete(replyReadings).where(inArray(replyReadings.invitationId, invIds));
      await tx.delete(decisions).where(inArray(decisions.invitationId, invIds));
      await tx.delete(escalations).where(inArray(escalations.invitationId, invIds));
      await tx.delete(messages).where(inArray(messages.invitationId, invIds));
    }
    await tx.delete(messages).where(inArray(messages.runId, ids));
    await tx.delete(summaries).where(inArray(summaries.runId, ids));
    await tx.delete(scheduledReplies).where(inArray(scheduledReplies.runId, ids));
    await tx.delete(runSuppression).where(inArray(runSuppression.runId, ids));
    await tx.delete(invitations).where(inArray(invitations.runId, ids));
    await tx.delete(runCreators).where(inArray(runCreators.runId, ids));
    await tx.delete(runs).where(inArray(runs.id, ids));
  });
}

export function describePlan(p: FreezePlan): string {
  const lines = [
    `Keeping ${p.keep.length} run(s):`,
    ...p.keep.map((k) => `  KEEP   ${k.id}  ${k.mode.padEnd(7)} ${k.status.padEnd(9)} ${k.uploadedAt.toISOString()}  ${k.fileName}  (${k.why})`),
    `Deleting ${p.deleteRuns.length} run(s), ${p.counts.invitations} invitation(s), ${p.counts.messages} message(s), ${p.counts.readings} reading(s), ${p.counts.runSuppressions} run-scoped opt-out(s):`,
    ...p.deleteRuns.map((r) => `  DELETE ${r.id}  ${r.mode.padEnd(7)} ${r.status.padEnd(9)} ${r.uploadedAt.toISOString()}  ${r.fileName}`),
    `Removing ${p.sandboxSuppressions.length} global suppression row(s) created by sandbox runs${p.sandboxSuppressions.length ? `: ${p.sandboxSuppressions.map((s) => s.email).join(", ")}` : ""}`,
  ];
  return lines.join("\n");
}

// ---- V4 §1.4 Full wipe ("start fresh") ----------------------------------------------------------------
// Deletes every campaign (live, practice, automated test, rejected) and everything hanging off it, every
// suppression row, the AI cache and cost log, the creator memory, and system events older than `now`.
// Keeps the brand profile and settings (switches, timers, admin-only flags). Same code path for
// `scripts/freeze.ts --all` and the admin-only "Start fresh" button.


const WIPE_TABLES = [
  ["runs", runs],
  ["invitations", invitations],
  ["run creators", runCreators],
  ["creators", creators],
  ["messages", messages],
  ["readings", replyReadings],
  ["reading feedback", readingFeedback],
  ["decisions", decisions],
  ["escalations", escalations],
  ["resolutions", escalationResolutions],
  ["post-deal records", postDeal],
  ["creator notes", creatorNotes],
  ["summaries", summaries],
  ["scheduled replies", scheduledReplies],
  ["suppressions", suppression],
  ["run-scoped opt-outs", runSuppression],
  ["AI cache entries", aiCache],
  ["AI call log", aiCalls],
] as const;

export interface WipePlan {
  at: Date;
  counts: Record<string, number>;
  total: number;
}

export async function planWipe(db: DB, now = new Date()): Promise<WipePlan> {
  const counts: Record<string, number> = {};
  for (const [name, t] of WIPE_TABLES) counts[name] = Number((await db.select({ n: sql<number>`count(*)` }).from(t))[0]?.n ?? 0);
  counts["system events"] = Number((await db.select({ n: sql<number>`count(*)` }).from(systemEvents).where(lt(systemEvents.createdAt, now)))[0]?.n ?? 0);
  return { at: now, counts, total: Object.values(counts).reduce((a, b) => a + b, 0) };
}

export async function applyWipe(db: DB, plan: WipePlan): Promise<WipePlan["counts"]> {
  await db.transaction(async (tx) => {
    for (const [, t] of WIPE_TABLES) await tx.delete(t);
    await tx.delete(systemEvents).where(lt(systemEvents.createdAt, plan.at));
  });
  await db.insert(systemEvents).values({ id: newId(), kind: "wipe", ok: true, detail: { counts: plan.counts }, createdAt: new Date() });
  return plan.counts;
}

export function describeWipe(p: WipePlan): string {
  return [
    `Full wipe — everything except the brand profile and settings (as of ${p.at.toISOString()}):`,
    ...Object.entries(p.counts).map(([k, v]) => `  ${String(v).padStart(6)}  ${k}`),
    `  ${String(p.total).padStart(6)}  rows in total`,
  ].join("\n");
}
