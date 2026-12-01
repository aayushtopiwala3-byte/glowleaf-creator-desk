// Outbox (D25): messages are created — and guard-checked — inside the transaction that made the
// decision, then dispatched after commit. A row is claimed (queued → sending) before the provider
// call, so it is never sent twice. Leftover `queued` rows are dispatched by the next tick.

import { and, eq, inArray, lt, sql } from "drizzle-orm";
import type { DB, Exec } from "../db/client";
import { invitations, messages, runs, systemEvents } from "../db/schema";
import { runGuard, type GuardResult, type OutKind, CREATOR_KINDS } from "../email/guard";
import type { Rendered } from "../email/templates";
import { getTransport, replyAddress, senderIdentity } from "../email/transport";
import { monotonicNow, newId } from "../ids";
import { getEnv } from "../env";

export type RunRow = typeof runs.$inferSelect;
export type InvRow = typeof invitations.$inferSelect;

export interface CreateOutboundArgs {
  run: Pick<RunRow, "id" | "status" | "mode">;
  liveSending: boolean;
  senderName: string;
  kind: OutKind;
  to: string;
  rendered: Rendered;
  managerEmails: string[];
  suppressed?: boolean;
  /** Demo only: the summary copy goes to an address the user typed, even though the run is sandbox. */
  allowLiveInSandbox?: boolean;
  invitation?: {
    row: Pick<InvRow, "id" | "inviteId" | "creatorEmail" | "standardFee" | "maxFee" | "replyToken" | "lastOurMessageId" | "threadReferences">;
    stateBefore: string;
    agreedFee: number | null;
    currentOffer: number;
    counterAllowed: boolean;
    outboundCount: number;
    lateAckSent?: boolean;
  };
}

export interface CreatedOutbound {
  messageId: string;
  ourMessageId: string;
  guard: GuardResult;
  blocked: boolean;
}

export async function createOutbound(tx: Exec, a: CreateOutboundArgs): Promise<CreatedOutbound> {
  const isCreator = CREATOR_KINDS.includes(a.kind);
  const guard = runGuard({
    kind: a.kind,
    to: a.to,
    subject: a.rendered.subject,
    bodyText: a.rendered.text,
    runStatus: a.run.status as "REJECTED" | "ACTIVE" | "COMPLETE",
    runMode: a.run.mode as "live" | "sandbox",
    liveSending: a.liveSending,
    managerEmails: a.managerEmails,
    suppressed: a.suppressed ?? false,
    invitation: a.invitation
      ? {
          inviteId: a.invitation.row.inviteId,
          creatorEmail: a.invitation.row.creatorEmail,
          stateBefore: a.invitation.stateBefore,
          standardFee: a.invitation.row.standardFee,
          maxFee: a.invitation.row.maxFee,
          agreedFee: a.invitation.agreedFee,
          currentOffer: a.invitation.currentOffer,
          counterAllowed: a.invitation.counterAllowed,
          outboundCount: a.invitation.outboundCount,
          lateAckSent: a.invitation.lateAckSent,
        }
      : undefined,
  });
  if (a.allowLiveInSandbox && guard.ok && guard.simulateReason === "simulated (sandbox run)") {
    guard.simulate = false;
    guard.simulateReason = null;
    guard.checks = guard.checks.map((c) => (c.id === 9 ? { ...c, detail: "demo summary copy to the address typed by the user → live" } : c));
  }
  const { from, domain } = senderIdentity(a.senderName);
  const ourMessageId = `<${newId()}@${domain}>`;
  const headers: Record<string, string> = {};
  let replyTo: string | null = null;
  if (isCreator && a.invitation) {
    replyTo = replyAddress(a.invitation.row.replyToken);
    if (a.invitation.row.lastOurMessageId) {
      headers["In-Reply-To"] = a.invitation.row.lastOurMessageId;
      headers["References"] = [a.invitation.row.threadReferences, a.invitation.row.lastOurMessageId].filter(Boolean).join(" ").trim();
    }
    if (replyTo) headers["List-Unsubscribe"] = `<mailto:${replyTo}?subject=STOP>`;
  }
  const id = newId();
  await tx.insert(messages).values({
    id,
    runId: a.run.id || null,
    invitationId: a.invitation?.row.id ?? null,
    direction: "out",
    kind: a.kind,
    toAddr: a.to,
    fromAddr: from,
    replyTo,
    subject: a.rendered.subject,
    bodyText: a.rendered.text,
    bodyHtml: a.rendered.html,
    ourMessageId,
    inReplyTo: headers["In-Reply-To"] ?? null,
    referencesHdr: headers["References"] ?? null,
    headers,
    status: guard.ok ? "queued" : "blocked",
    statusDetail: guard.ok ? guard.simulateReason : guard.blockedReason,
    error: guard.ok ? null : guard.blockedReason,
    guard,
    createdAt: monotonicNow(),
  });
  if (!guard.ok) {
    await tx.insert(systemEvents).values({ id: newId(), kind: "guard_block", ok: false, detail: { messageId: id, kind: a.kind, to: a.to, reason: guard.blockedReason }, createdAt: new Date() });
  }
  return { messageId: id, ourMessageId, guard, blocked: !guard.ok };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Send queued messages. `ids` = specific rows (just created); otherwise every row queued > 20 s ago.
 * Stops starting new real sends after `budgetMs` (the rest stay queued for the next tick).
 */
export async function dispatch(db: DB, opts: { ids?: string[]; budgetMs?: number } = {}): Promise<{ sent: number; simulated: number; failed: number; left: number }> {
  const started = Date.now();
  const budget = opts.budgetMs ?? 40000;
  const where = opts.ids
    ? and(inArray(messages.id, opts.ids.length ? opts.ids : ["-"]), eq(messages.status, "queued"))
    : and(eq(messages.status, "queued"), eq(messages.direction, "out"), lt(messages.createdAt, new Date(Date.now() - 20000)));
  const rows = await db.select().from(messages).where(where).orderBy(messages.createdAt).limit(200);
  const out = { sent: 0, simulated: 0, failed: 0, left: 0 };
  let transport: Awaited<ReturnType<typeof getTransport>> | null = null;
  let realSends = 0;

  for (const m of rows) {
    const guard = m.guard as GuardResult | null;
    const simulate = guard?.simulate ?? true;
    if (!simulate && Date.now() - started > budget) {
      out.left++;
      continue;
    }
    // Claim the row.
    const claimed = await db
      .update(messages)
      .set({ status: "sending", attempts: sql`${messages.attempts} + 1` })
      .where(and(eq(messages.id, m.id), eq(messages.status, "queued")))
      .returning({ id: messages.id });
    if (claimed.length === 0) continue;

    if (simulate) {
      await db.update(messages).set({ status: "simulated", statusDetail: guard?.simulateReason ?? "simulated", sentAt: new Date() }).where(eq(messages.id, m.id));
      out.simulated++;
      continue;
    }

    if (realSends > 0) await sleep(150); // stay under provider rate limits
    realSends++;
    transport ??= await getTransport();
    const headers = (m.headers as Record<string, string> | null) ?? {};
    let result: Awaited<ReturnType<typeof transport.send>> = { ok: false, error: "not attempted" };
    for (let attempt = 0; attempt < 4; attempt++) {
      result = await transport.send({ to: m.toAddr, from: m.fromAddr, replyTo: m.replyTo, subject: m.subject, text: m.bodyText, html: m.bodyHtml ?? "", headers, ourMessageId: m.ourMessageId ?? `<${m.id}@local>` });
      if (result.ok || !result.retryable || attempt === 3) break;
      await sleep(1000 * 2 ** attempt + Math.floor(Math.random() * 250));
    }
    if (result.ok) {
      const actualId = result.messageId ?? m.ourMessageId;
      await db
        .update(messages)
        .set({ status: "sent", statusDetail: `sent via ${transport.name}`, providerMessageId: result.providerId ? `${transport.name}-out:${result.providerId}` : null, ourMessageId: actualId, sentAt: new Date(), error: null })
        .where(eq(messages.id, m.id));
      if (m.invitationId && actualId && actualId !== m.ourMessageId) {
        await db.update(invitations).set({ lastOurMessageId: actualId }).where(and(eq(invitations.id, m.invitationId), eq(invitations.lastOurMessageId, m.ourMessageId ?? "")));
      }
      out.sent++;
    } else {
      await db.update(messages).set({ status: "failed", statusDetail: "send failed", error: result.error ?? "unknown error" }).where(eq(messages.id, m.id));
      await db.insert(systemEvents).values({ id: newId(), kind: "email_send", ok: false, detail: { messageId: m.id, to: m.toAddr, kind: m.kind, error: result.error }, createdAt: new Date() });
      out.failed++;
    }
  }
  if (out.sent || out.failed) {
    await db.insert(systemEvents).values({ id: newId(), kind: "email_dispatch", ok: out.failed === 0, detail: { ...out, provider: getEnv().EMAIL_PROVIDER }, createdAt: new Date() });
  }
  return out;
}
