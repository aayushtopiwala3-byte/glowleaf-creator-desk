// Applies an engine Decision to a locked invitation row: emails (via the guarded outbox),
// escalations, suppression, audit log, state update. Runs inside the caller's transaction.

import { and, eq, isNull } from "drizzle-orm";
import type { Exec } from "../db/client";
import { decisions, escalations, invitations, messages, runSuppression, runs, suppression } from "../db/schema";
import type { Decision, ExtraType, InvitationState, LastAsked } from "../engine/types";
import { isTerminal } from "../engine/types";
import type { RunSettings } from "../settings-defaults";
import { siteUrl } from "../env";
import { newId } from "../ids";
import {
  clarificationEmail,
  confirmationEmail,
  counterEmail,
  escalationEmail,
  holdingEmail,
  lateAckEmail,
  lateNoticeEmail,
  politeNoEmail,
  reminderEmail,
  thanksEmail,
  type Brand,
  type InvCtx,
  type Rendered,
} from "../email/templates";
import type { OutKind } from "../email/guard";
import { createOutbound, type InvRow, type RunRow } from "./outbox";

export function rowToState(r: InvRow): InvitationState {
  return {
    inviteId: r.inviteId,
    state: r.state as InvitationState["state"],
    standardFee: r.standardFee,
    maxFee: r.maxFee,
    currentOffer: r.currentOffer,
    counterUsed: r.counterUsed,
    clarificationUsed: r.clarificationUsed,
    reminderUsed: r.reminderUsed,
    awaitingSince: r.awaitingSince,
    outboundCount: r.outboundCount,
    lastAsked: r.lastAsked as LastAsked,
    agreedFee: r.agreedFee,
    lateAckSent: r.lateAckAt !== null && r.lateAckAt !== undefined,
  };
}

export function invCtx(r: InvRow): InvCtx {
  return {
    inviteId: r.inviteId,
    creatorName: r.creatorName,
    creatorEmail: r.creatorEmail,
    campaign: r.campaign,
    deliverables: r.deliverables,
    postDeadline: r.postDeadline,
    standardFee: r.standardFee,
    maxFee: r.maxFee,
  };
}

export function invLink(runId: string, inviteId: string): string {
  return `${siteUrl()}/runs/${runId}/inv/${encodeURIComponent(inviteId)}`;
}

/**
 * Globally suppressed (live opt-out), or opted out inside this run (sandbox, D36).
 * V5 C (D70): when the address is shared by several creator rows, an opt-out stops its own invitation
 * and every future upload, but another creator's invitation in the same run that already existed when
 * the opt-out arrived carries on.
 */
export async function isSuppressed(tx: Exec, email: string, runId?: string, forInv?: { runId: string; creatorId: string; createdAt: Date }): Promise<boolean> {
  const e = email.toLowerCase();
  const r = await tx.select().from(suppression).where(and(eq(suppression.email, e), isNull(suppression.liftedAt)));
  if (r.length > 0 && !(await sharedAddressExempt(tx, r[0], forInv))) return true;
  if (!runId) return false;
  const rs = await tx.select().from(runSuppression).where(and(eq(runSuppression.runId, runId), eq(runSuppression.email, e)));
  return rs.length > 0 && !(await sharedAddressExempt(tx, rs[0], forInv));
}

/** D70: the opt-out came from a different creator's invitation in the same run, after this one was created. */
async function sharedAddressExempt(tx: Exec, s: { sourceMessageId: string | null; createdAt: Date }, forInv?: { runId: string; creatorId: string; createdAt: Date }): Promise<boolean> {
  if (!forInv || !s.sourceMessageId) return false;
  const src = (await tx.select({ invitationId: messages.invitationId }).from(messages).where(eq(messages.id, s.sourceMessageId)))[0];
  if (!src?.invitationId) return false;
  const from = (await tx.select({ runId: invitations.runId, creatorId: invitations.creatorId }).from(invitations).where(eq(invitations.id, src.invitationId)))[0];
  if (!from) return false;
  return from.runId === forInv.runId && from.creatorId !== forInv.creatorId && forInv.createdAt.getTime() < s.createdAt.getTime();
}

export interface ApplyContext {
  run: RunRow;
  settings: RunSettings;
  brand: Brand;
  managerEmails: string[];
  /** Inbound message that triggered this (null for timers). */
  messageId: string | null;
  aiSummary: string | null;
  reader: string;
  inputs: Record<string, unknown>;
  actor?: "system" | "manager";
  now: Date;
  /** V5 B: the creator's cleaned words and what we read, for the late-reply notice. */
  replyText?: string;
  readLine?: string;
}

export interface ApplyResult {
  createdMessageIds: string[];
  finalState: string;
  guardBlocked: boolean;
}

export async function applyDecision(tx: Exec, row: InvRow, d: Decision, ctx: ApplyContext): Promise<ApplyResult> {
  const created: string[] = [];
  const stateBefore = row.state;
  const next = d.nextState;
  let outboundCount = row.outboundCount;
  let lastOurMessageId = row.lastOurMessageId;
  let threadReferences = row.threadReferences;
  let guardBlocked: string | null = null;
  let lateReply = row.lateReply;
  const suppressedNow = await isSuppressed(tx, row.creatorEmail, row.runId, row);
  const ic = invCtx(row);

  let lateAckAt = row.lateAckAt;
  let lateSkipped = false;
  let lateAckSentNow = false;
  for (const a of d.actions) {
    // V5 B: nothing at all goes out about a late reply from a suppressed address.
    if (suppressedNow && ((a.type === "send_creator" && a.kind === "late_ack") || a.type === "notify_manager")) {
      lateSkipped = true;
      continue;
    }
    if (a.type === "notify_manager") {
      const r = lateNoticeEmail(ic, { state: row.state, agreedFee: row.agreedFee, words: ctx.replyText ?? "", readLine: ctx.readLine ?? "no fee named", ackSent: lateAckSentNow, link: invLink(row.runId, row.inviteId) });
      const m = await createOutbound(tx, { run: ctx.run, liveSending: ctx.settings.liveSending, senderName: ctx.brand.senderName, kind: "late_notice", to: row.managerEmail, rendered: r, managerEmails: ctx.managerEmails, invitation: { row, stateBefore, agreedFee: row.agreedFee, currentOffer: row.currentOffer, counterAllowed: true, outboundCount } });
      created.push(m.messageId);
      continue;
    }
    if (a.type === "send_creator") {
      let rendered: Rendered;
      switch (a.kind) {
        case "counter":
          rendered = counterEmail(ctx.brand, ic);
          break;
        case "clarification":
          rendered = clarificationEmail(ctx.brand, ic, a.offer ?? row.currentOffer, a.clarifyAsk ?? "confirm");
          break;
        case "reminder":
          rendered = reminderEmail(ctx.brand, ic, a.offer ?? row.currentOffer, a.waitingOn ?? "invite");
          break;
        case "confirmation":
          rendered = confirmationEmail(ctx.brand, ic, a.agreedFee ?? next.agreedFee ?? row.currentOffer);
          break;
        case "polite_no":
          rendered = politeNoEmail(ctx.brand, ic);
          break;
        case "thanks":
          rendered = thanksEmail(ctx.brand, ic, a.thanksVariant ?? "decline");
          break;
        case "holding":
          rendered = holdingEmail(ctx.brand, ic, a.topic ?? "other");
          break;
        case "late_ack":
          rendered = lateAckEmail(ctx.brand, ic, row.state, row.agreedFee);
          break;
      }
      const res = await createOutbound(tx, {
        run: ctx.run,
        liveSending: ctx.settings.liveSending,
        senderName: ctx.brand.senderName,
        kind: a.kind as OutKind,
        to: row.creatorEmail,
        rendered,
        managerEmails: ctx.managerEmails,
        suppressed: suppressedNow,
        invitation: {
          row: { ...row, lastOurMessageId, threadReferences },
          stateBefore,
          agreedFee: a.kind === "confirmation" ? (a.agreedFee ?? null) : row.agreedFee,
          currentOffer: next.currentOffer,
          counterAllowed: ctx.settings.counterEnabled || next.counterUsed,
          outboundCount,
          lateAckSent: !!row.lateAckAt,
        },
      });
      created.push(res.messageId);
      if (res.blocked) guardBlocked = res.guard.blockedReason;
      else {
        if (a.kind === "late_ack") {
          lateAckAt = ctx.now;
          lateAckSentNow = true;
        }
        outboundCount++;
        threadReferences = [threadReferences, lastOurMessageId].filter(Boolean).join(" ").trim() || null;
        lastOurMessageId = res.ourMessageId;
      }
    } else if (a.type === "escalate") {
      const ins = await tx
        .insert(escalations)
        .values({ id: newId(), runId: row.runId, invitationId: row.id, category: a.category, quote: a.quote, feeContext: a.feeContext, aiSummary: ctx.aiSummary, status: "open", createdAt: ctx.now })
        .onConflictDoNothing()
        .returning({ id: escalations.id });
      if (ins.length) {
        const r = escalationEmail(ic, { category: a.category, quote: a.quote, feeContext: a.feeContext, aiSummary: ctx.aiSummary, reader: ctx.reader, holdingNoteSent: a.holdingNoteSent, link: invLink(row.runId, row.inviteId) });
        const m = await createOutbound(tx, { run: ctx.run, liveSending: ctx.settings.liveSending, senderName: ctx.brand.senderName, kind: "escalation", to: row.managerEmail, rendered: r, managerEmails: ctx.managerEmails, invitation: { row, stateBefore, agreedFee: null, currentOffer: row.currentOffer, counterAllowed: true, outboundCount } });
        created.push(m.messageId);
      }
    } else if (a.type === "suppress" && ctx.run.mode === "sandbox") {
      // D36: a sandbox opt-out only applies to this run; the global list is written by live runs only.
      await tx
        .insert(runSuppression)
        .values({ id: newId(), runId: row.runId, email: row.creatorEmail.toLowerCase(), reason: a.quote ? `asked not to be emailed: "${a.quote}"` : "asked not to be emailed", sourceMessageId: ctx.messageId, createdAt: ctx.now })
        .onConflictDoNothing();
    } else if (a.type === "suppress") {
      const email = row.creatorEmail.toLowerCase();
      const existing = await tx.select().from(suppression).where(eq(suppression.email, email));
      if (existing.length === 0) {
        await tx.insert(suppression).values({ id: newId(), email, reason: a.quote ? `asked not to be emailed: "${a.quote}"` : "asked not to be emailed", sourceMessageId: ctx.messageId, createdAt: ctx.now });
      } else if (existing[0].liftedAt) {
        await tx.update(suppression).set({ liftedAt: null, liftedReason: null, reason: a.quote ? `asked not to be emailed: "${a.quote}"` : "asked not to be emailed", sourceMessageId: ctx.messageId, createdAt: ctx.now }).where(eq(suppression.email, email));
      }
    } else if (a.type === "mark_late_reply") {
      lateReply = true;
    }
  }

  let toState = next.state;
  let finalStatus = d.finalStatus ?? (isTerminal(next.state) ? next.state : null);
  let finalReason = d.finalReason ?? row.finalReason;
  let escalationReason = row.escalationReason;
  let agreedFee = d.agreedFee ?? next.agreedFee ?? row.agreedFee;
  if (d.finalStatus === "ESCALATED") escalationReason = d.finalReason ?? "needs the manager's decision";

  // A blocked creator email stops automation: ESCALATED with reason "system guard blocked an email".
  if (guardBlocked && !isTerminal(stateBefore as InvitationState["state"])) {
    const wasEscalated = toState === "ESCALATED";
    toState = "ESCALATED";
    finalStatus = "ESCALATED";
    agreedFee = null;
    finalReason = "system guard blocked an email";
    escalationReason = wasEscalated ? `${escalationReason}; system guard blocked an email` : "system guard blocked an email";
    if (!wasEscalated) {
      const ins = await tx
        .insert(escalations)
        .values({ id: newId(), runId: row.runId, invitationId: row.id, category: "other", quote: "(no creator words — blocked by the outbound guard)", feeContext: guardBlocked, aiSummary: null, status: "open", createdAt: ctx.now })
        .onConflictDoNothing()
        .returning({ id: escalations.id });
      if (ins.length) {
        const r = escalationEmail(ic, { category: "other" as ExtraType, quote: "", feeContext: `offered ${row.currentOffer}, approved max ${row.maxFee}`, aiSummary: null, reader: ctx.reader, holdingNoteSent: false, link: invLink(row.runId, row.inviteId), guardReason: guardBlocked });
        const m = await createOutbound(tx, { run: ctx.run, liveSending: ctx.settings.liveSending, senderName: ctx.brand.senderName, kind: "escalation", to: row.managerEmail, rendered: r, managerEmails: ctx.managerEmails, invitation: { row, stateBefore, agreedFee: null, currentOffer: row.currentOffer, counterAllowed: true, outboundCount } });
        created.push(m.messageId);
      }
    }
  }

  const changed = toState !== stateBefore || d.actions.length > 0 || d.ruleId !== "NONE";
  if (changed) {
    await tx
      .update(invitations)
      .set({
        state: toState,
        finalStatus: isTerminal(toState as InvitationState["state"]) ? finalStatus : null,
        finalReason: isTerminal(toState as InvitationState["state"]) ? finalReason : null,
        agreedFee: toState === "CONFIRMED" ? agreedFee : null,
        currentOffer: next.currentOffer,
        counterUsed: next.counterUsed,
        clarificationUsed: next.clarificationUsed,
        reminderUsed: next.reminderUsed,
        awaitingSince: next.awaitingSince,
        lastAsked: next.lastAsked,
        outboundCount,
        lastOurMessageId,
        threadReferences,
        escalationReason,
        lateReply,
        lateAckAt,
        lastActivityAt: ctx.now,
        updatedAt: new Date(),
      })
      .where(eq(invitations.id, row.id));

    await tx.insert(decisions).values({
      id: newId(),
      runId: row.runId,
      invitationId: row.id,
      ruleId: guardBlocked ? `${d.ruleId}+GUARD` : d.ruleId,
      fromState: stateBefore,
      toState,
      inputs: { ...ctx.inputs, reader: ctx.reader },
      explanation: guardBlocked
        ? `${d.explanation} The outbound guard then blocked an email (${guardBlocked})${isTerminal(stateBefore as InvitationState["state"]) ? "; nothing else changed" : ", so the invitation was ESCALATED to the manager"}.`
        : lateSkipped
          ? `Reply arrived after the invitation was already ${stateBefore}. This address asked not to be emailed, so nothing was sent; nothing changed (D13, D22).`
          : d.explanation,
      whatWouldChange: d.whatWouldChange ?? null,
      actor: ctx.actor ?? "system",
      messageId: ctx.messageId,
      createdAt: ctx.now,
    });
  }
  void runs;
  return { createdMessageIds: created, finalState: toState, guardBlocked: !!guardBlocked };
}
