// Freeze step (build prompt §13.8): delete test runs from a database, keeping the runs you name.
// Keeps the audit/cost logs (system_events, ai_calls, ai_cache, settings, brand_profile).
//   DATABASE_URL=... npx tsx scripts/freeze.ts --keep <runId>[,<runId>] [--apply]
// Without --apply it only counts what would be deleted.

import { and, inArray, isNotNull, like, not, notInArray } from "drizzle-orm";
import { getDb } from "../lib/db/client";
import { creators, decisions, escalations, invitations, messages, readingFeedback, replyReadings, runCreators, runs, scheduledReplies, summaries, suppression } from "../lib/db/schema";

(async () => {
  const keepArg = process.argv.find((a, i) => process.argv[i - 1] === "--keep") ?? "";
  const keep = keepArg.split(",").map((s) => s.trim()).filter(Boolean);
  const apply = process.argv.includes("--apply");
  if (!keep.length) throw new Error("Pass --keep <runId>");
  const db = await getDb();
  const kept = await db.select({ id: runs.id, file: runs.fileName, status: runs.status }).from(runs).where(inArray(runs.id, keep));
  if (kept.length !== keep.length) throw new Error(`Some --keep run ids were not found (found ${kept.length}/${keep.length}); nothing deleted.`);
  const doomedRuns = (await db.select({ id: runs.id }).from(runs).where(notInArray(runs.id, keep))).map((r) => r.id);
  const doomedInv = doomedRuns.length ? (await db.select({ id: invitations.id }).from(invitations).where(inArray(invitations.runId, doomedRuns))).map((r) => r.id) : [];
  const keptEmails = (await db.select({ e: runCreators.email }).from(runCreators).where(inArray(runCreators.runId, keep))).map((r) => r.e);
  const doomedMsgs = doomedRuns.length ? (await db.select({ id: messages.id }).from(messages).where(inArray(messages.runId, doomedRuns))).map((r) => r.id) : [];
  const doomedReadings = doomedInv.length ? (await db.select({ id: replyReadings.id }).from(replyReadings).where(inArray(replyReadings.invitationId, doomedInv))).map((r) => r.id) : [];
  // Test suppressions: reserved-domain addresses not belonging to a kept run.
  const supp = (await db.select({ id: suppression.id, email: suppression.email }).from(suppression).where(like(suppression.email, "%@example.com"))).filter((s) => !keptEmails.includes(s.email));
  const orphanCreators = (await db.select({ email: creators.email }).from(creators)).filter((c) => !keptEmails.includes(c.email) && /@example\.(com|org|net)$/.test(c.email));
  const unmatched = (await db.select({ id: messages.id }).from(messages).where(and(not(isNotNull(messages.runId)), like(messages.status, "unmatched")))).map((r) => r.id);

  console.log("Keeping:", kept.map((k) => `${k.id} (${k.file}, ${k.status})`).join("; "));
  console.log(`Would delete: ${doomedRuns.length} runs, ${doomedInv.length} invitations, ${doomedMsgs.length} messages, ${doomedReadings.length} readings, ${supp.length} test suppressions, ${orphanCreators.length} test creator records, ${unmatched.length} unmatched inbound copies`);
  if (!apply) return console.log("Dry run only. Re-run with --apply to delete.");

  await db.transaction(async (tx) => {
    if (doomedReadings.length) await tx.delete(readingFeedback).where(inArray(readingFeedback.readingId, doomedReadings));
    if (doomedInv.length) {
      await tx.delete(replyReadings).where(inArray(replyReadings.invitationId, doomedInv));
      await tx.delete(decisions).where(inArray(decisions.invitationId, doomedInv));
      await tx.delete(escalations).where(inArray(escalations.invitationId, doomedInv));
      await tx.delete(messages).where(inArray(messages.invitationId, doomedInv));
    }
    if (doomedRuns.length) {
      await tx.delete(messages).where(inArray(messages.runId, doomedRuns));
      await tx.delete(summaries).where(inArray(summaries.runId, doomedRuns));
      await tx.delete(scheduledReplies).where(inArray(scheduledReplies.runId, doomedRuns));
      await tx.delete(invitations).where(inArray(invitations.runId, doomedRuns));
      await tx.delete(runCreators).where(inArray(runCreators.runId, doomedRuns));
      await tx.delete(runs).where(inArray(runs.id, doomedRuns));
    }
    if (supp.length) await tx.delete(suppression).where(inArray(suppression.id, supp.map((s) => s.id)));
    if (orphanCreators.length) await tx.delete(creators).where(inArray(creators.email, orphanCreators.map((c) => c.email)));
    if (unmatched.length) await tx.delete(messages).where(inArray(messages.id, unmatched));
  });
  const left = await db.select({ id: runs.id }).from(runs);
  console.log(`Deleted. Runs remaining: ${left.length}`);
  process.exit(0);
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
