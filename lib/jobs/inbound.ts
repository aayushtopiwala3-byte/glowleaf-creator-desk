// Inbound pipeline: idempotent insert → match → clean → (V5: stored as `to_read`) → claimed by one worker
// → read (AI → checker, or rules) → engine under row locks on the message and the invitation.

import { and, asc, eq, gte, inArray, isNotNull, lt, notInArray, sql } from "drizzle-orm";
import type { DB } from "../db/client";
import { aiCache, aiCalls, invitations, messages, replyReadings, runs, systemEvents } from "../db/schema";
import { cleanReply, htmlToText } from "../reply/clean";
import { readSignals, rulesReading } from "../reply/rulesReader";
import { readReplyWithAi } from "../reply/aiReader";
import { toEngineReply, verifyReading } from "../reply/checker";
import type { Reading, ReaderKind, ReplyContext } from "../reply/types";
import { decide, topicLabel } from "../engine/decide";
import { formatInr } from "../format";
import type { ModelCaller } from "../ai/gemini";
import { modelCallers, type ProviderCaller } from "../ai/providers";
import { getEnv } from "../env";
import { newId } from "../ids";
import { matchInvitation } from "../email/match";
import type { InboundEmail } from "../email/transport";
import { applyDecision, rowToState } from "./apply";
import { loadRunContext, runNow } from "./context";
import { dispatch } from "./outbox";

export const AI_QUEUE_WINDOW_MIN = 10;

/** Eval/test hook: a model caller bound to one (in-memory) database, e.g. recorded AI outputs. */
const callerByDb = new WeakMap<object, ModelCaller>();
export function setModelCallerFor(db: DB, c: ModelCaller | null) {
  if (c) callerByDb.set(db, c);
  else callerByDb.delete(db);
}

export type IngestStatus = "duplicate" | "unmatched" | "processed" | "queued_for_ai" | "ignored" | "late" | "to_read" | "reading" | "skipped_stale";

/** V5: a reply in one of these states has had its one answer (or never will). */
export const FINAL_STATUSES = ["processed", "ignored", "late", "skipped_stale", "unmatched"];
/** V5: a matched reply waiting for (or in the middle of) its read. */
export const WAITING_STATUSES = ["to_read", "queued_for_ai", "reading"];
/** V5 A2: AI time for one read (one Gemini call is capped at 20 s inside this). */
export const READ_AI_BUDGET_MS = 25000;
/** V5 A4: claims stuck longer than this are re-queued; replies older than STALE are never answered. */
export const STUCK_AFTER_MS = 3 * 60000;
export const STALE_AFTER_MS = 2 * 3600000;
/** V5 A4: after this many read attempts the rules-only reader answers, so a reply always goes out. */
export const MAX_READ_ATTEMPTS = 3;
export const SLOW_AI_NOTE = "Read by rules: AI was too slow";

/** Eval/test hook: per-call AI timeout for one (in-memory) database. */
const timeoutByDb = new WeakMap<object, number>();
export function setAiTimeoutFor(db: DB, ms: number | null) {
  if (ms) timeoutByDb.set(db, ms);
  else timeoutByDb.delete(db);
}

export async function ingestInbound(db: DB, e: InboundEmail, opts: { invitationId?: string; defer?: boolean; deadline?: number } = {}): Promise<{ status: IngestStatus; messageId: string | null; invitationId: string | null }> {
  const id = newId();
  const ins = await db
    .insert(messages)
    .values({
      id,
      direction: "in",
      kind: "creator_reply",
      toAddr: e.to.join(", ").slice(0, 1000),
      fromAddr: e.from,
      subject: e.subject ?? "",
      bodyText: e.text || (e.html ? htmlToText(e.html) : ""),
      bodyHtml: e.html,
      providerMessageId: e.providerMessageId,
      inReplyTo: e.inReplyTo,
      referencesHdr: e.references.join(" ") || null,
      headers: e.headers,
      status: "received",
      createdAt: e.receivedAt ?? new Date(),
    })
    .onConflictDoNothing()
    .returning({ id: messages.id });
  if (ins.length === 0) return { status: "duplicate", messageId: null, invitationId: null };

  let invitationId = opts.invitationId ?? null;
  let method = opts.invitationId ? "direct" : "none";
  if (!invitationId) {
    const m = await matchInvitation(db, e);
    invitationId = m.invitationId;
    method = m.method;
  }
  if (!invitationId) {
    await db.update(messages).set({ status: "unmatched", statusDetail: "no invitation matched (token, thread, subject+sender, sender)" }).where(eq(messages.id, id));
    await db.insert(systemEvents).values({ id: newId(), kind: "inbound_unmatched", ok: false, detail: { messageId: id, from: e.from, subject: e.subject }, createdAt: new Date() });
    return { status: "unmatched", messageId: id, invitationId: null };
  }
  const inv = (await db.select().from(invitations).where(eq(invitations.id, invitationId)))[0];
  const raw = e.text || (e.html ? htmlToText(e.html) : "");
  await db
    .update(messages)
    .set({ invitationId, runId: inv.runId, cleanedText: cleanReply(raw), status: "to_read", statusDetail: `matched by ${method}` })
    .where(eq(messages.id, id));
  // V5 A1: the Gmail poll only stores and matches; the "read replies" tick step does the AI work.
  if (opts.defer) return { status: "to_read", messageId: id, invitationId };
  const status = await readMessage(db, id, { deadline: opts.deadline });
  return { status, messageId: id, invitationId };
}

/**
 * V5 A2: claim one stored reply for reading. Only one worker can win the claim; the others skip it.
 * Returns false when someone else has it (or it is already answered).
 */
export async function claimForReading(db: DB, messageId: string): Promise<boolean> {
  const r = await db
    .update(messages)
    .set({ status: "reading", readingStartedAt: new Date(), readAttempts: sql`${messages.readAttempts} + 1` })
    .where(and(eq(messages.id, messageId), inArray(messages.status, ["to_read", "queued_for_ai"])))
    .returning({ id: messages.id });
  return r.length > 0;
}

/** Claim, then read and decide. Returns the message's status afterwards. */
export async function readMessage(db: DB, messageId: string, opts: { deadline?: number } = {}): Promise<IngestStatus> {
  if (!(await claimForReading(db, messageId))) {
    const m = (await db.select({ status: messages.status }).from(messages).where(eq(messages.id, messageId)))[0];
    return (m?.status ?? "unmatched") as IngestStatus;
  }
  return processReply(db, messageId, opts);
}

/**
 * V5 A4: re-queue replies whose reader died (claimed > 3 min ago, or matched but never read), and mark
 * replies older than 2 hours `skipped_stale` — those are never emailed about.
 */
export async function recoverStuckReplies(db: DB, now = new Date()): Promise<{ requeued: number; stale: number }> {
  const stuckBefore = new Date(now.getTime() - STUCK_AFTER_MS);
  const staleBefore = new Date(now.getTime() - STALE_AFTER_MS);
  const stale = await db
    .update(messages)
    .set({ status: "skipped_stale", statusDetail: "Not answered: this reply was stuck for more than 2 hours, so no email was sent about it (V5 A4)." })
    .where(and(eq(messages.direction, "in"), isNotNull(messages.invitationId), inArray(messages.status, ["received", "reading"]), lt(messages.createdAt, staleBefore)))
    .returning({ id: messages.id });
  const reading = await db
    .update(messages)
    .set({ status: "to_read", statusDetail: "Re-queued: the earlier read did not finish (V5 A4)" })
    .where(and(eq(messages.direction, "in"), eq(messages.status, "reading"), lt(messages.readingStartedAt, stuckBefore)))
    .returning({ id: messages.id });
  const received = await db
    .update(messages)
    .set({ status: "to_read", statusDetail: "Re-queued: stored but never read (V5 A4)" })
    .where(and(eq(messages.direction, "in"), eq(messages.status, "received"), isNotNull(messages.invitationId), lt(messages.createdAt, stuckBefore), gte(messages.createdAt, staleBefore)))
    .returning({ id: messages.id });
  const out = { requeued: reading.length + received.length, stale: stale.length };
  if (out.requeued || out.stale) {
    await db.insert(systemEvents).values({ id: newId(), kind: "read_recovery", ok: true, detail: { ...out, requeuedIds: [...reading, ...received].map((r) => r.id), staleIds: stale.map((r) => r.id) }, createdAt: new Date() });
  }
  return out;
}

/** Replies waiting to be read, oldest first (the tick's read step takes up to `limit`). */
export async function repliesToRead(db: DB, limit = 10): Promise<{ id: string; invitationId: string }[]> {
  const rows = await db
    .select({ id: messages.id, invitationId: messages.invitationId })
    .from(messages)
    .where(and(eq(messages.direction, "in"), inArray(messages.status, ["to_read", "queued_for_ai"])))
    .orderBy(asc(messages.createdAt))
    .limit(limit);
  return rows.map((r) => ({ id: r.id, invitationId: r.invitationId ?? r.id }));
}

/** V5 B: one plain line for the manager's late-reply notice ("asked for ₹13,000", "no fee named"). */
export function readLine(r: { fees: { value: number }[]; accept: boolean; decline: boolean; extraRequests: { type: string }[] }): string {
  const parts: string[] = [];
  if (r.fees.length === 1) parts.push(`asked for ${formatInr(r.fees[0].value)}`);
  else if (r.fees.length > 1) parts.push(`named several amounts (${r.fees.map((f) => formatInr(f.value)).join(", ")})`);
  else parts.push("no fee named");
  if (r.extraRequests.length) parts.push(`asked about ${r.extraRequests.map((e) => topicLabel(e.type as Parameters<typeof topicLabel>[0])).join(", ")}`);
  if (r.accept && !r.fees.length) parts.push("sounds like a yes");
  else if (r.decline && !r.fees.length) parts.push("sounds like a no");
  return parts.join("; ");
}

function callersFor(db: DB): ProviderCaller[] {
  const override = callerByDb.get(db);
  return override ? [{ provider: "gemini", model: "recorded-readings", call: override, attempts: 1 }] : modelCallers();
}

function aiDeps(db: DB, runId: string, invitationId: string, callers: ProviderCaller[]) {
  return {
    callers,
    cacheGet: async (hash: string) => {
      const r = await db.select().from(aiCache).where(eq(aiCache.hash, hash));
      return r[0] ? (r[0].output as Reading) : null;
    },
    cachePut: async (hash: string, reading: Reading, model: string) => {
      await db.insert(aiCache).values({ hash, output: reading, model, createdAt: new Date() }).onConflictDoNothing();
    },
    log: async (row: { provider: string; model: string; promptVersion: string; inputHash: string; tokensIn: number; tokensOut: number; costUsd: number; latencyMs: number; valid: boolean; retries: number; error: string | null; cached: boolean }) => {
      await db.insert(aiCalls).values({ id: newId(), runId, invitationId, purpose: "read_reply", ...row, createdAt: new Date() });
      if (row.costUsd > 0) await db.update(runs).set({ aiCostUsd: sql`${runs.aiCostUsd} + ${row.costUsd}` }).where(eq(runs.id, runId));
    },
  };
}

/**
 * Read + decide for one stored inbound message. Exactly once (V5 A3): the decision is made under a lock
 * on the message row, and a message that already has its final status is left alone.
 */
export async function processReply(db: DB, messageId: string, opts: { deadline?: number } = {}): Promise<IngestStatus> {
  const msg = (await db.select().from(messages).where(eq(messages.id, messageId)))[0];
  if (!msg || !msg.invitationId) return "unmatched";
  if (FINAL_STATUSES.includes(msg.status)) return msg.status as IngestStatus;
  const inv0 = (await db.select().from(invitations).where(eq(invitations.id, msg.invitationId)))[0];
  const rc = inv0 ? await loadRunContext(db, inv0.runId) : null;
  if (!inv0 || !rc) {
    await db.update(messages).set({ status: "unmatched", statusDetail: "invitation or campaign no longer exists" }).where(and(eq(messages.id, messageId), notInArray(messages.status, FINAL_STATUSES)));
    return "unmatched";
  }
  const cleaned = msg.cleanedText ?? cleanReply(msg.bodyText);
  const ctx: ReplyContext = {
    currentOffer: inv0.currentOffer,
    maxFee: inv0.maxFee,
    deliverables: inv0.deliverables,
    postDeadline: inv0.postDeadline,
    campaign: inv0.campaign,
    lastAsked: inv0.lastAsked as ReplyContext["lastAsked"],
  };
  const headers = (msg.headers as Record<string, string> | null) ?? {};
  const signals = readSignals(cleaned, msg.subject, headers, ctx);

  // Reader selection.
  const env = getEnv();
  const callers = callersFor(db);
  let servedBy: string | null = null;
  let reader: ReaderKind = "rules";
  let reading: Reading | null = null;
  let note: string | null = null;
  const ceiling = env.AI_COST_CEILING_USD;
  const aiWanted = rc.settings.aiEnabled && callers.length > 0;
  const rulesCertain = signals.optOut || signals.autoReply;
  // §5.5: a reply that is only quoted text or whitespace is unclear (R-10), never silently ignored.
  const emptyReply = cleaned.trim() === "" && !signals.autoReply;

  if (emptyReply) {
    note = "Empty reply (only quoted text or whitespace) — treated as unclear";
    reader = "rules";
  } else if (!aiWanted) {
    note = rc.settings.aiEnabled ? "AI unavailable (no GEMINI_API_KEY or OPENROUTER_API_KEY) — read by rules" : "AI reply reading switched off — read by rules";
    reader = rc.settings.aiEnabled ? "rules_fallback" : "rules";
  } else if (rc.run.aiCostUsd >= ceiling || rc.run.aiCeilingHit) {
    if (!rc.run.aiCeilingHit) await db.update(runs).set({ aiCeilingHit: true }).where(eq(runs.id, rc.run.id));
    note = `AI cost ceiling ($${ceiling}) reached for this run — read by rules`;
    reader = "rules_fallback";
  } else if (rulesCertain) {
    note = signals.optOut ? "Opt-out phrase found by rules; no AI call needed" : "Auto-reply detected by rules; no AI call needed";
    reader = "rules";
  } else if (msg.readAttempts > MAX_READ_ATTEMPTS) {
    // V5 A4: earlier reads were cut off mid-call; don't risk another one.
    note = SLOW_AI_NOTE;
    reader = "rules_fallback";
  } else {
    const deps = { ...aiDeps(db, rc.run.id, inv0.id, callers), deadline: opts.deadline ?? Date.now() + READ_AI_BUDGET_MS, timeoutMs: timeoutByDb.get(db) };
    const res = await readReplyWithAi(cleaned, ctx, deps);
    if (res.ok) {
      reading = res.reading;
      reader = "ai";
      servedBy = `${res.provider}:${res.model}`;
      note = `${res.provider === "openrouter" ? "Read by OpenRouter fallback (Gemini unavailable)" : "Read by Gemini"}${res.cached ? " (cached)" : ""}`;
    } else {
      const first = msg.firstAiAttemptAt ?? new Date();
      const ageMin = (Date.now() - first.getTime()) / 60000;
      const tooManyTries = msg.readAttempts >= MAX_READ_ATTEMPTS;
      if (res.retryable && ageMin < AI_QUEUE_WINDOW_MIN && !tooManyTries) {
        await db
          .update(messages)
          .set({ status: "queued_for_ai", firstAiAttemptAt: first, statusDetail: `AI unavailable (${res.error.slice(0, 160)}); queued, retrying on the next ticks` })
          .where(and(eq(messages.id, messageId), notInArray(messages.status, FINAL_STATUSES)));
        await db.insert(systemEvents).values({ id: newId(), kind: "ai_call", ok: false, detail: { messageId, error: res.error, status: res.status, queued: true }, createdAt: new Date() });
        return "queued_for_ai";
      }
      note = tooManyTries && res.retryable ? SLOW_AI_NOTE : "Read by rules — AI unavailable";
      reader = "rules_fallback";
      await db.insert(systemEvents).values({ id: newId(), kind: "ai_fallback", ok: false, detail: { messageId, error: res.error }, createdAt: new Date() });
    }
  }

  const base = reading ?? rulesReading(signals);
  const verified = verifyReading(base, cleaned);
  const engineReply = toEngineReply(verified, signals, ctx);
  if (emptyReply) {
    engineReply.unclear = true;
    engineReply.accept = false;
    engineReply.decline = false;
    engineReply.unclearReason = "empty reply (only quoted text or whitespace)";
  }
  const readingId = newId();
  const readingRow = {
    id: readingId,
    messageId,
    invitationId: inv0.id,
    reader,
    model: reader === "ai" ? servedBy : null,
    rawOutput: { reading: base, note, checkerNotes: verified.notes, instructionsIgnored: signals.instructionsIgnored },
    verified: verified.reading,
    droppedItems: verified.dropped,
    engineInput: engineReply,
    confidence: base.confidence,
    createdAt: new Date(),
  };

  let finalStatus: IngestStatus = "processed";
  let created: string[] = [];
  let already: IngestStatus | null = null;
  try {
    await db.transaction(async (tx) => {
      // V5 A3: lock the message first. A second worker waits here, then sees the final status and stops.
      const locked = (await tx.select({ status: messages.status }).from(messages).where(eq(messages.id, messageId)).for("update"))[0];
      if (!locked || FINAL_STATUSES.includes(locked.status)) {
        already = (locked?.status ?? "unmatched") as IngestStatus;
        return;
      }
      await tx.insert(replyReadings).values(readingRow);
      const row = (await tx.select().from(invitations).where(eq(invitations.id, inv0.id)).for("update"))[0];
      const now = runNow(rc.run);
      const d = decide(rowToState(row), engineReply, { counterEnabled: rc.settings.counterEnabled, holdingNoteEnabled: rc.settings.holdingNoteEnabled, reminderAfterMin: rc.settings.reminderAfterMin, noResponseAfterMin: rc.settings.noResponseAfterMin }, now);
      const res = await applyDecision(tx, row, d, {
        run: rc.run,
        settings: rc.settings,
        brand: rc.brand,
        managerEmails: rc.managerEmails,
        messageId,
        aiSummary: reader === "ai" ? base.summary_for_manager : null,
        reader,
        inputs: { offer: row.currentOffer, max: row.maxFee, standard: row.standardFee, fees: engineReply.fees, accept: engineReply.accept, decline: engineReply.decline, unclear: engineReply.unclearReason, extras: engineReply.extraRequests, optOut: engineReply.optOut, pressure: engineReply.pressure, readingId },
        now,
        replyText: cleaned,
        readLine: readLine(engineReply),
      });
      created = res.createdMessageIds;
      finalStatus = d.ruleId === "R-02" ? "ignored" : d.ruleId === "D13" ? "late" : "processed";
      await tx
        .update(messages)
        .set({ status: finalStatus, statusDetail: `${d.ruleId}: ${d.explanation.slice(0, 300)}` })
        .where(and(eq(messages.id, messageId)));
    });
  } catch (e) {
    // The unique index on decisions.message_id (D65) is the backstop: a second decision for the same
    // message is refused by the database, and nothing from that transaction is kept.
    if (/decisions_message_unique|duplicate key/i.test(String((e as { cause?: unknown }).cause ?? e))) return "processed";
    throw e;
  }
  if (already) return already;
  if (created.length) await dispatch(db, { ids: created, budgetMs: 30000 });
  return finalStatus;
}
