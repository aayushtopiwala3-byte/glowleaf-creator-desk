// V3 §6.3 Decide in one tap. The manager approves or declines an escalated request (a drafted, editable
// email sent through the guard) or replies herself (mailto). The invitation's summary status stays
// ESCALATED and a sent summary is never re-sent or changed — only the decision is recorded.

import { eq } from "drizzle-orm";
import type { DB } from "../db/client";
import { decisions, escalationResolutions, escalations, invitations } from "../db/schema";
import { decisionDraft, HOLDING_TOPIC, type Rendered } from "../email/templates";
import type { ExtraType } from "../engine/types";
import { followUpSubject } from "../email/subjects";
import { newId } from "../ids";
import { invCtx, isSuppressed } from "./apply";
import { loadRunContext } from "./context";
import { createOutbound, dispatch } from "./outbox";

/** V4 §3: "dismissed" — the founder closes a held invite without replying (nothing is sent). */
export type DecisionKind = "approved" | "declined" | "self" | "dismissed";

export function topicFor(category: string): string {
  return HOLDING_TOPIC[category as ExtraType] ?? "your request";
}

export async function draftFor(db: DB, escalationId: string, decision: "approved" | "declined"): Promise<{ to: string; draft: Rendered } | null> {
  const e = (await db.select().from(escalations).where(eq(escalations.id, escalationId)))[0];
  if (!e) return null;
  const inv = (await db.select().from(invitations).where(eq(invitations.id, e.invitationId)))[0];
  const rc = await loadRunContext(db, e.runId);
  if (!inv || !rc) return null;
  return { to: inv.creatorEmail, draft: decisionDraft(rc.brand, invCtx(inv), decision, topicFor(e.category)) };
}

export type DecideResult =
  | { ok: true; decision: DecisionKind; messageId: string | null; delivery: string | null; mailto: string | null }
  | { ok: false; status: number; error: string };

export async function decideEscalation(
  db: DB,
  input: { escalationId: string; decision: DecisionKind; body?: string; note?: string; decidedBy?: string; adminOk: boolean },
): Promise<DecideResult> {
  const e = (await db.select().from(escalations).where(eq(escalations.id, input.escalationId)))[0];
  if (!e) return { ok: false, status: 404, error: "That decision no longer exists." };
  const already = (await db.select().from(escalationResolutions).where(eq(escalationResolutions.invitationId, e.invitationId)))[0];
  if (already) return { ok: false, status: 409, error: "You've already decided this one." };
  const rc = await loadRunContext(db, e.runId);
  const inv0 = (await db.select().from(invitations).where(eq(invitations.id, e.invitationId)))[0];
  if (!rc || !inv0) return { ok: false, status: 404, error: "Campaign not found." };
  const by = (input.decidedBy ?? "Brand manager").slice(0, 120) || "Brand manager";
  const note = input.note?.slice(0, 2000) || null;
  const now = new Date();
  const topic = topicFor(e.category);
  const subject = followUpSubject(inv0.inviteId, inv0.campaign);

  if (input.decision === "self" || input.decision === "dismissed") {
    const d = input.decision;
    await db.transaction(async (tx) => {
      await tx.insert(escalationResolutions).values({ id: newId(), invitationId: e.invitationId, decision: d, note, messageId: null, decidedAt: now, decidedBy: by }).onConflictDoNothing();
      await tx.update(escalations).set({ status: "resolved", resolvedNote: note ?? (d === "self" ? "Replying myself" : "Dismissed"), resolvedBy: by, resolvedAt: now }).where(eq(escalations.id, e.id));
      await tx.insert(decisions).values({ id: newId(), runId: e.runId, invitationId: e.invitationId, ruleId: "MANAGER", fromState: inv0.state, toState: inv0.state, inputs: { escalationId: e.id, decision: d }, explanation: d === "self" ? `${by} chose to reply to ${inv0.creatorName} directly about ${topic}.` : `${by} dismissed this for ${inv0.creatorName}; nothing was sent.`, actor: "manager", note, createdAt: now });
    });
    return { ok: true, decision: d, messageId: null, delivery: null, mailto: d === "self" ? `mailto:${inv0.creatorEmail}?subject=${encodeURIComponent(subject)}` : null };
  }

  // Approve / decline: an email to a real creator on a live campaign needs the admin unlock.
  if (rc.run.mode === "live" && !input.adminOk) return { ok: false, status: 403, error: "Sending a reply on a live campaign needs the admin unlock (Settings). You can still choose “I’ll reply myself”." };
  const body = (input.body ?? "").trim();
  if (body.length < 5) return { ok: false, status: 400, error: "The reply is empty." };
  if (body.length > 5000) return { ok: false, status: 400, error: "The reply is too long." };

  let created: { messageId: string; blocked: boolean; reason: string | null; ourMessageId: string } | null = null;
  await db.transaction(async (tx) => {
    const inv = (await tx.select().from(invitations).where(eq(invitations.id, e.invitationId)).for("update"))[0];
    const res = await createOutbound(tx, {
      run: rc.run,
      liveSending: rc.settings.liveSending,
      senderName: rc.brand.senderName,
      kind: "decision_reply",
      to: inv.creatorEmail,
      rendered: { subject, text: body, html: body.split(/\n{2,}/).map((p) => `<p>${p.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\n/g, "<br>")}</p>`).join("") },
      managerEmails: rc.managerEmails,
      suppressed: await isSuppressed(tx, inv.creatorEmail, inv.runId, inv),
      invitation: { row: inv, stateBefore: inv.state, agreedFee: inv.agreedFee, currentOffer: inv.currentOffer, counterAllowed: true, outboundCount: inv.outboundCount },
    });
    created = { messageId: res.messageId, blocked: res.blocked, reason: res.guard.blockedReason, ourMessageId: res.ourMessageId };
    if (res.blocked) return; // nothing recorded as decided; the blocked draft stays visible in the log
    await tx
      .update(invitations)
      .set({ outboundCount: inv.outboundCount + 1, lastOurMessageId: res.ourMessageId, threadReferences: [inv.threadReferences, inv.lastOurMessageId].filter(Boolean).join(" ").trim() || null, updatedAt: now })
      .where(eq(invitations.id, inv.id));
    await tx.insert(escalationResolutions).values({ id: newId(), invitationId: inv.id, decision: input.decision, note, messageId: res.messageId, decidedAt: now, decidedBy: by }).onConflictDoNothing();
    await tx.update(escalations).set({ status: "resolved", resolvedNote: note ?? (input.decision === "approved" ? `Approved ${topic}` : `Declined ${topic} politely`), resolvedBy: by, resolvedAt: now }).where(eq(escalations.id, e.id));
    await tx.insert(decisions).values({ id: newId(), runId: e.runId, invitationId: inv.id, ruleId: "MANAGER", fromState: inv.state, toState: inv.state, inputs: { escalationId: e.id, decision: input.decision, messageId: res.messageId }, explanation: `${by} ${input.decision === "approved" ? "approved" : "politely declined"} ${topic} and sent ${inv.creatorName} a reply. The outreach summary still lists this creator as ESCALATED.`, actor: "manager", note, createdAt: now });
  });
  const c = created as { messageId: string; blocked: boolean; reason: string | null } | null;
  if (!c) return { ok: false, status: 500, error: "Nothing was created." };
  if (c.blocked) {
    const money = /Money check/.test(c.reason ?? "");
    return { ok: false, status: 422, error: money ? "That reply mentions a fee above this creator's max, so it wasn't sent. To agree a higher fee, use “I’ll reply myself”." : `A safety check stopped this reply: ${c.reason}` };
  }
  await dispatch(db, { ids: [c.messageId], budgetMs: 20000 });
  const { messages } = await import("../db/schema");
  const m = (await db.select().from(messages).where(eq(messages.id, c.messageId)))[0];
  return { ok: true, decision: input.decision, messageId: c.messageId, delivery: m?.status === "simulated" ? m.statusDetail : m?.status ?? null, mailto: null };
}
