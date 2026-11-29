// One-off data migrations, run once at bootstrap. A claimed settings flag makes each run exactly once
// even when several serverless instances start together. Every migration logs what it changed.

import { eq, inArray } from "drizzle-orm";
import type { DB } from "./client";
import { messages, runs, settings, suppression, systemEvents } from "./schema";
import { newId } from "../ids";

/** D36: remove global suppression rows created by opt-outs in sandbox runs. */
async function d36RemoveSandboxSuppressions(db: DB): Promise<void> {
  const claim = await db.insert(settings).values({ key: "_migration_d36", value: { startedAt: Date.now() }, updatedAt: new Date() }).onConflictDoNothing().returning({ key: settings.key });
  if (!claim.length) return;
  const rows = await db.select({ id: suppression.id, email: suppression.email, src: suppression.sourceMessageId }).from(suppression);
  const srcIds = rows.map((r) => r.src).filter((x): x is string => !!x);
  const srcMsgs = srcIds.length ? await db.select({ id: messages.id, runId: messages.runId }).from(messages).where(inArray(messages.id, srcIds)) : [];
  const runIds = [...new Set(srcMsgs.map((m) => m.runId).filter((x): x is string => !!x))];
  const modeOf = new Map<string, string>();
  if (runIds.length) for (const r of await db.select({ id: runs.id, mode: runs.mode }).from(runs).where(inArray(runs.id, runIds))) modeOf.set(r.id, r.mode);
  const runOfMsg = new Map(srcMsgs.map((m) => [m.id, m.runId]));
  const doomed = rows.filter((r) => r.src && modeOf.get(runOfMsg.get(r.src) ?? "") === "sandbox");
  if (doomed.length) await db.delete(suppression).where(inArray(suppression.id, doomed.map((d) => d.id)));
  const removed = doomed.map((d) => d.email);
  await db.update(settings).set({ value: { doneAt: Date.now(), removed }, updatedAt: new Date() }).where(eq(settings.key, "_migration_d36"));
  await db.insert(systemEvents).values({ id: newId(), kind: "migration", ok: true, detail: { name: "D36 remove sandbox suppressions", removed }, createdAt: new Date() });
  if (removed.length) console.log(`[migration D36] removed ${removed.length} sandbox suppression row(s): ${removed.join(", ")}`);
}

export async function runDataMigrations(db: DB): Promise<void> {
  await d36RemoveSandboxSuppressions(db);
}
