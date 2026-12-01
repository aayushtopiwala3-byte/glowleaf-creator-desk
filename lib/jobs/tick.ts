// Scheduler tick (build prompt §5.3, §7.2). Idempotent: safe to run concurrently and repeatedly.

import { and, asc, eq, gte, inArray, lt, or, sql } from "drizzle-orm";
import type { DB } from "../db/client";
import { invitations, runs, scheduledReplies, settings as settingsTable, summaries, systemEvents } from "../db/schema";
import { tick as engineTick } from "../engine/tick";
import { summaryEmail } from "../email/templates";
import { plainFee } from "../format";
import { newId } from "../ids";
import { getEnv } from "../env";
import { applyDecision, rowToState } from "./apply";
import { loadRunContext, runNow } from "./context";
import { createOutbound, dispatch, type InvRow } from "./outbox";
import { ingestInbound, readMessage, READ_AI_BUDGET_MS, recoverStuckReplies, repliesToRead } from "./inbound";
import type { InboundEmail } from "../email/transport";

const OPEN = ["INVITED", "COUNTERED", "CLARIFYING"];

export function summaryLine(r: Pick<InvRow, "inviteId" | "finalStatus" | "state" | "agreedFee">): string {
  const status = r.finalStatus ?? (OPEN.includes(r.state) ? "PENDING" : r.state);
  const fee = status === "CONFIRMED" && r.agreedFee !== null ? plainFee(r.agreedFee) : "-";
  return `${r.inviteId} | ${status} | ${fee}`;
}

/** Summary lines for a run (optionally one manager's), in sheet order. */
export async function summaryLines(db: DB, runId: string, managerEmail?: string): Promise<{ lines: string[]; final: boolean }> {
  const rows = await db
    .select()
    .from(invitations)
    .where(managerEmail ? and(eq(invitations.runId, runId), eq(invitations.managerEmail, managerEmail)) : eq(invitations.runId, runId))
    .orderBy(asc(invitations.sheetOrder));
  const sent = await db.select().from(summaries).where(eq(summaries.runId, runId));
  const managers = new Set(rows.map((r) => r.managerEmail));
  const final = rows.length > 0 && [...managers].every((m) => sent.some((s) => s.managerEmail === m));
  return { lines: rows.map(summaryLine), final };
}

/** Process scheduled persona replies for a sandbox run. */
async function scheduledFor(db: DB, runId: string): Promise<number> {
  const rc = await loadRunContext(db, runId);
  if (!rc || rc.run.mode !== "sandbox") return 0;
  const pending = await db.select().from(scheduledReplies).where(and(eq(scheduledReplies.runId, runId), eq(scheduledReplies.done, false))).orderBy(asc(scheduledReplies.afterOutbound));
  let n = 0;
  const now = runNow(rc.run);
  for (const s of pending) {
    const inv = (await db.select().from(invitations).where(and(eq(invitations.runId, runId), eq(invitations.inviteId, s.inviteId))))[0];
    if (!inv) continue;
    if (!OPEN.includes(inv.state)) {
      await db.update(scheduledReplies).set({ done: true }).where(eq(scheduledReplies.id, s.id));
      continue;
    }
    if (inv.outboundCount !== s.afterOutbound || !inv.awaitingSince) continue;
    if (now.getTime() < inv.awaitingSince.getTime() + s.afterMin * 60000) continue;
    const claimed = await db.update(scheduledReplies).set({ done: true }).where(and(eq(scheduledReplies.id, s.id), eq(scheduledReplies.done, false))).returning({ id: scheduledReplies.id });
    if (!claimed.length) continue;
    await ingestInbound(
      db,
      { providerMessageId: `sandbox:${s.id}`, from: inv.creatorEmail, to: [`${inv.replyToken}@sandbox.invalid`], subject: `Re: [${inv.inviteId}] Collaboration invite: ${inv.campaign}`, text: s.body, html: null, headers: {}, messageId: null, inReplyTo: null, references: [], receivedAt: new Date() },
      { invitationId: inv.id },
    );
    n++;
  }
  return n;
}

/** Timers + summaries for one run. */
export async function tickRun(db: DB, runId: string): Promise<{ transitions: number; summariesSent: number }> {
  const rc = await loadRunContext(db, runId);
  if (!rc || rc.run.status !== "ACTIVE") return { transitions: 0, summariesSent: 0 };
  if (rc.run.mode === "sandbox") await scheduledFor(db, runId);
  let transitions = 0;
  const created: string[] = [];
  const open = await db.select({ id: invitations.id }).from(invitations).where(and(eq(invitations.runId, runId), inArray(invitations.state, OPEN)));
  for (const { id } of open) {
    await db.transaction(async (tx) => {
      const row = (await tx.select().from(invitations).where(eq(invitations.id, id)).for("update"))[0];
      if (!row || !OPEN.includes(row.state)) return;
      const now = runNow(rc.run);
      const d = engineTick(rowToState(row), now, { counterEnabled: rc.settings.counterEnabled, holdingNoteEnabled: rc.settings.holdingNoteEnabled, reminderAfterMin: rc.settings.reminderAfterMin, noResponseAfterMin: rc.settings.noResponseAfterMin }, rc.run.deadlineAt ?? now);
      if (d.ruleId === "NONE") return;
      const res = await applyDecision(tx, row, d, { run: rc.run, settings: rc.settings, brand: rc.brand, managerEmails: rc.managerEmails, messageId: null, aiSummary: null, reader: "timer", inputs: { awaitingSince: row.awaitingSince, reminderUsed: row.reminderUsed, now: now.toISOString() }, now });
      created.push(...res.createdMessageIds);
      transitions++;
    });
  }
  if (created.length) await dispatch(db, { ids: created, budgetMs: 20000 });
  const summariesSent = await maybeSendSummaries(db, runId);
  return { transitions, summariesSent };
}

/** R-14: once every invitation is terminal, one summary per distinct manager_email (idempotent). */
export async function maybeSendSummaries(db: DB, runId: string): Promise<number> {
  const rc = await loadRunContext(db, runId);
  if (!rc || rc.run.status !== "ACTIVE") return 0;
  const rows = await db.select().from(invitations).where(eq(invitations.runId, runId)).orderBy(asc(invitations.sheetOrder));
  if (rows.length === 0) return 0; // empty-output guard: never a summary for zero invitations
  if (rows.some((r) => OPEN.includes(r.state))) return 0;
  const managers = [...new Set(rows.map((r) => r.managerEmail))];
  const created: string[] = [];
  let sent = 0;
  for (const m of managers) {
    const lines = rows.filter((r) => r.managerEmail === m).map(summaryLine);
    const rendered = summaryEmail(lines);
    await db.transaction(async (tx) => {
      const ins = await tx.insert(summaries).values({ id: newId(), runId, managerEmail: m, body: rendered.text, sentAt: new Date() }).onConflictDoNothing().returning({ id: summaries.id });
      if (!ins.length) return;
      const res = await createOutbound(tx, { run: rc.run, liveSending: rc.settings.liveSending, senderName: rc.brand.senderName, kind: "summary", to: m, rendered, managerEmails: rc.managerEmails });
      await tx.update(summaries).set({ messageId: res.messageId }).where(eq(summaries.id, ins[0].id));
      created.push(res.messageId);
      sent++;
    });
  }
  if (rc.run.summaryCopyTo && !managers.includes(rc.run.summaryCopyTo)) {
    const copyTo = rc.run.summaryCopyTo;
    const rendered = summaryEmail(rows.map(summaryLine));
    await db.transaction(async (tx) => {
      const ins = await tx.insert(summaries).values({ id: newId(), runId, managerEmail: copyTo, body: rendered.text, sentAt: new Date() }).onConflictDoNothing().returning({ id: summaries.id });
      if (!ins.length) return;
      const res = await createOutbound(tx, { run: rc.run, liveSending: rc.settings.liveSending, senderName: rc.brand.senderName, kind: "summary", to: copyTo, rendered, managerEmails: [...rc.managerEmails, copyTo], allowLiveInSandbox: true });
      await tx.update(summaries).set({ messageId: res.messageId }).where(eq(summaries.id, ins[0].id));
      created.push(res.messageId);
    });
  }
  const all = await db.select().from(summaries).where(eq(summaries.runId, runId));
  if (managers.every((m) => all.some((s) => s.managerEmail === m))) {
    await db.update(runs).set({ status: "COMPLETE", completedAt: new Date() }).where(and(eq(runs.id, runId), eq(runs.status, "ACTIVE")));
  }
  if (created.length) await dispatch(db, { ids: created, budgetMs: 15000 });
  return sent;
}

export interface TickReport {
  source: string;
  polled: number;
  scheduledReplies: number;
  /** V5 A2: replies read (AI or rules) this tick; `aiRetried` counts the ones that went back to the AI queue. */
  read: number;
  /** V5 A4: stuck replies re-queued / marked skipped_stale this tick. */
  recovered: number;
  skippedStale: number;
  aiRetried: number;
  transitions: number;
  summariesSent: number;
  dispatched: { sent: number; simulated: number; failed: number; left: number };
  errors: string[];
  ms: number;
}

/**
 * V5 A1: store and match each polled email (no AI here), and mark its Gmail uid seen as soon as its row
 * is committed. The "read replies" step answers them.
 */
export async function ingestPolled(db: DB, emails: (InboundEmail & { uid: number })[], markSeen: (uids: number[]) => Promise<void>): Promise<number> {
  let n = 0;
  for (const e of emails) {
    await ingestInbound(db, e, { defer: true });
    await markSeen([e.uid]);
    n++;
  }
  return n;
}

async function pollIfDue(db: DB, source: string): Promise<number> {
  const env = getEnv();
  if (env.EMAIL_PROVIDER !== "gmail" || !env.GMAIL_USER || !env.GMAIL_APP_PASSWORD) return 0;
  const minGap = source === "piggyback" ? 120 : 20;
  const claim = await db
    .insert(settingsTable)
    .values({ key: "_gmail_poll_at", value: Date.now(), updatedAt: new Date() })
    .onConflictDoUpdate({ target: settingsTable.key, set: { value: Date.now(), updatedAt: new Date() }, setWhere: lt(settingsTable.updatedAt, new Date(Date.now() - minGap * 1000)) })
    .returning({ key: settingsTable.key });
  if (!claim.length) return 0;
  const { pollGmail } = await import("../email/gmail");
  // Open invitations, plus ones closed in the last 7 days (V5 B: a late reply still gets one acknowledgement).
  const open = await db
    .selectDistinct({ id: invitations.inviteId })
    .from(invitations)
    .where(or(inArray(invitations.state, OPEN), gte(invitations.updatedAt, new Date(Date.now() - 7 * 86400000))));
  const p = await pollGmail(open.map((o) => o.id));
  let n = 0;
  try {
    n = await ingestPolled(db, p.emails, p.markSeen);
  } finally {
    await p.close();
  }
  await db.insert(systemEvents).values({ id: newId(), kind: "inbound_poll", ok: true, detail: { provider: "gmail", fetched: n }, createdAt: new Date() });
  return n;
}

/** V5 A2: no new reply is started once this much of the tick has passed; the rest wait for the next tick. */
export const READ_STEP_BUDGET_MS = 30000;
/** D68: replies read in parallel within one tick (each from a different invitation). */
export const READ_LANES = 3;

export async function runTick(db: DB, opts: { source: string; runId?: string; readBudgetMs?: number; readAiBudgetMs?: number } = { source: "manual" }): Promise<TickReport> {
  const started = Date.now();
  const report: TickReport = { source: opts.source, polled: 0, scheduledReplies: 0, read: 0, recovered: 0, skippedStale: 0, aiRetried: 0, transitions: 0, summariesSent: 0, dispatched: { sent: 0, simulated: 0, failed: 0, left: 0 }, errors: [], ms: 0 };
  const step = async (name: string, fn: () => Promise<void>) => {
    try {
      await fn();
    } catch (e) {
      const msg = `${name}: ${e instanceof Error ? e.message : String(e)}`;
      report.errors.push(msg);
      await db.insert(systemEvents).values({ id: newId(), kind: "tick_error", ok: false, detail: { step: name, error: msg }, createdAt: new Date() }).catch(() => undefined);
    }
  };

  await step("inbound poll", async () => {
    report.polled = await pollIfDue(db, opts.source);
  });

  await step("read replies", async () => {
    const rec = await recoverStuckReplies(db);
    report.recovered = rec.requeued;
    report.skippedStale = rec.stale;
    const budget = opts.readBudgetMs ?? READ_STEP_BUDGET_MS;
    // Oldest first; at most one reply per invitation per tick, so one creator's replies are always read in order.
    const queue: string[] = [];
    const seenInv = new Set<string>();
    for (const r of await repliesToRead(db, 10)) {
      if (seenInv.has(r.invitationId)) continue;
      seenInv.add(r.invitationId);
      queue.push(r.id);
    }
    // D68: up to READ_LANES replies are read at once (different invitations never share a lock).
    const lane = async () => {
      for (let id = queue.shift(); id; id = queue.shift()) {
        if (Date.now() - started > budget) return;
        const st = await readMessage(db, id, { deadline: Date.now() + (opts.readAiBudgetMs ?? READ_AI_BUDGET_MS) });
        if (st === "queued_for_ai") report.aiRetried++;
        else if (st !== "reading") report.read++;
      }
    };
    await Promise.all(Array.from({ length: READ_LANES }, lane));
  });

  const active = await db
    .select({ id: runs.id, mode: runs.mode })
    .from(runs)
    .where(opts.runId ? and(eq(runs.id, opts.runId), eq(runs.status, "ACTIVE")) : eq(runs.status, "ACTIVE"))
    .orderBy(asc(runs.uploadedAt))
    .limit(50);

  await step("scheduled sandbox replies", async () => {
    for (const r of active.filter((x) => x.mode === "sandbox")) report.scheduledReplies += await scheduledFor(db, r.id);
  });

  await step("timers and summaries", async () => {
    for (const r of active) {
      const t = await tickRun(db, r.id);
      report.transitions += t.transitions;
      report.summariesSent += t.summariesSent;
    }
  });

  await step("dispatch leftovers", async () => {
    report.dispatched = await dispatch(db, { budgetMs: 20000 });
  });

  report.ms = Date.now() - started;
  await db.insert(systemEvents).values({ id: newId(), kind: opts.source === "piggyback" ? "tick_piggyback" : "tick", ok: report.errors.length === 0, detail: report, createdAt: new Date() });
  await step("QStash schedule check", async () => {
    const { ensureQstashSchedule } = await import("../qstash");
    await ensureQstashSchedule(db);
  });
  await step("morning digest", async () => {
    const { maybeSendDigest } = await import("./digest");
    await maybeSendDigest(db);
  });
  await step("stale-scheduler alert", async () => {
    const { maybeSendStaleAlert } = await import("../scheduler");
    await maybeSendStaleAlert(db);
  });
  return report;
}

/** Piggyback tick from page loads / API GETs, throttled to once per 30 s across instances. */
export async function maybeTick(db: DB, runId?: string): Promise<void> {
  try {
    const claim = await db
      .insert(settingsTable)
      .values({ key: "_piggyback_at", value: Date.now(), updatedAt: new Date() })
      .onConflictDoUpdate({ target: settingsTable.key, set: { value: Date.now(), updatedAt: new Date() }, setWhere: lt(settingsTable.updatedAt, new Date(Date.now() - 30000)) })
      .returning({ key: settingsTable.key });
    if (claim.length) await runTick(db, { source: "piggyback" });
    else if (runId) await tickRun(db, runId); // cheap, idempotent per-run check
  } catch (e) {
    await db.insert(systemEvents).values({ id: newId(), kind: "tick_error", ok: false, detail: { step: "piggyback", error: String(e) }, createdAt: new Date() }).catch(() => undefined);
  }
  void sql;
}
