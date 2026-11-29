// Inbound pipeline: idempotent insert → match → clean → read (AI → checker, or rules) → engine under a row lock.

import { and, eq, sql } from "drizzle-orm";
import type { DB } from "../db/client";
import { aiCache, aiCalls, invitations, messages, replyReadings, runs, systemEvents } from "../db/schema";
import { cleanReply, htmlToText } from "../reply/clean";
import { readSignals, rulesReading } from "../reply/rulesReader";
import { readReplyWithAi } from "../reply/aiReader";
import { toEngineReply, verifyReading } from "../reply/checker";
import type { Reading, ReaderKind, ReplyContext } from "../reply/types";
import { decide } from "../engine/decide";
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

export type IngestStatus = "duplicate" | "unmatched" | "processed" | "queued_for_ai" | "ignored" | "late";

export async function ingestInbound(db: DB, e: InboundEmail, opts: { invitationId?: string } = {}): Promise<{ status: IngestStatus; messageId: string | null; invitationId: string | null }> {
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
    .set({ invitationId, runId: inv.runId, cleanedText: cleanReply(raw), statusDetail: `matched by ${method}` })
    .where(eq(messages.id, id));
  const status = await processReply(db, id);
  return { status, messageId: id, invitationId };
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

/** Read + decide for one stored inbound message. Safe to call again for queued_for_ai messages. */
export async function processReply(db: DB, messageId: string): Promise<IngestStatus> {
  const msg = (await db.select().from(messages).where(eq(messages.id, messageId)))[0];
  if (!msg || !msg.invitationId) return "unmatched";
  const inv0 = (await db.select().from(invitations).where(eq(invitations.id, msg.invitationId)))[0];
  const rc = await loadRunContext(db, inv0.runId);
  if (!rc) return "unmatched";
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
  } else {
    const res = await readReplyWithAi(cleaned, ctx, aiDeps(db, rc.run.id, inv0.id, callers));
    if (res.ok) {
      reading = res.reading;
      reader = "ai";
      servedBy = `${res.provider}:${res.model}`;
      note = `${res.provider === "openrouter" ? "Read by OpenRouter fallback (Gemini unavailable)" : "Read by Gemini"}${res.cached ? " (cached)" : ""}`;
    } else {
      const first = msg.firstAiAttemptAt ?? new Date();
      const ageMin = (Date.now() - first.getTime()) / 60000;
      if (res.retryable && ageMin < AI_QUEUE_WINDOW_MIN) {
        await db.update(messages).set({ status: "queued_for_ai", firstAiAttemptAt: first, statusDetail: `AI unavailable (${res.error.slice(0, 160)}); queued, retrying on the next ticks` }).where(eq(messages.id, messageId));
        await db.insert(systemEvents).values({ id: newId(), kind: "ai_call", ok: false, detail: { messageId, error: res.error, status: res.status, queued: true }, createdAt: new Date() });
        return "queued_for_ai";
      }
      note = "Read by rules — AI unavailable";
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
  await db.insert(replyReadings).values({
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
  });

  let finalStatus: IngestStatus = "processed";
  let created: string[] = [];
  await db.transaction(async (tx) => {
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
    });
    created = res.createdMessageIds;
    finalStatus = d.ruleId === "R-02" ? "ignored" : d.ruleId === "D13" ? "late" : "processed";
    await tx
      .update(messages)
      .set({ status: finalStatus, statusDetail: `${d.ruleId}: ${d.explanation.slice(0, 300)}` })
      .where(and(eq(messages.id, messageId)));
  });
  if (created.length) await dispatch(db, { ids: created, budgetMs: 30000 });
  return finalStatus;
}
