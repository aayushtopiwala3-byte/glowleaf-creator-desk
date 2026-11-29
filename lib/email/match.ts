// Match an inbound email to one invitation (build prompt §7.3), in order:
// token in To/Reply address → In-Reply-To/References → [INV-xxx] subject + sender → sender with one active invitation.

import { and, desc, eq, inArray } from "drizzle-orm";
import type { Exec } from "../db/client";
import { invitations, messages, runs, systemEvents } from "../db/schema";
import { newId } from "../ids";
import type { InboundEmail } from "./transport";
import { tokenFromAddresses } from "./transport";

const OPEN_STATES = ["INVITED", "COUNTERED", "CLARIFYING"];

export type MatchMethod = "token" | "thread" | "subject+sender" | "sender" | "none";

export async function matchInvitation(db: Exec, e: Pick<InboundEmail, "to" | "from" | "subject" | "inReplyTo" | "references">): Promise<{ invitationId: string | null; method: MatchMethod }> {
  const token = tokenFromAddresses(e.to);
  if (token) {
    const r = await db.select({ id: invitations.id }).from(invitations).where(eq(invitations.replyToken, token)).limit(1);
    if (r[0]) return { invitationId: r[0].id, method: "token" };
  }

  const ids = [e.inReplyTo, ...e.references].filter((x): x is string => !!x).map((x) => x.trim());
  if (ids.length) {
    const variants = [...new Set(ids.flatMap((x) => [x, x.replace(/^<|>$/g, ""), `<${x.replace(/^<|>$/g, "")}>`]))];
    const r = await db
      .select({ inv: messages.invitationId })
      .from(messages)
      .where(and(eq(messages.direction, "out"), inArray(messages.ourMessageId, variants)))
      .limit(1);
    if (r[0]?.inv) return { invitationId: r[0].inv, method: "thread" };
  }

  const sender = (/<([^>]+)>/.exec(e.from)?.[1] ?? e.from).trim().toLowerCase();
  const subj = /\[([^\]\s]+)\]/.exec(e.subject ?? "");
  if (subj && sender) {
    const r = await db
      .select({ id: invitations.id, state: invitations.state, mode: runs.mode, createdAt: invitations.createdAt })
      .from(invitations)
      .innerJoin(runs, eq(runs.id, invitations.runId))
      .where(and(eq(invitations.inviteId, subj[1]), eq(invitations.creatorEmail, sender)))
      .orderBy(desc(invitations.createdAt));
    if (r.length) {
      // §5.4 tie-break (the same file uploaded several times): most recent OPEN LIVE invitation, then most
      // recent open one, then most recent of any. Never dropped; the tie-break is logged.
      const open = (x: (typeof r)[number]) => OPEN_STATES.includes(x.state);
      const pick = r.find((x) => open(x) && x.mode === "live") ?? r.find(open) ?? r[0];
      if (r.length > 1) {
        await db.insert(systemEvents).values({ id: newId(), kind: "inbound_tiebreak", ok: true, detail: { inviteId: subj[1], candidates: r.length, open: r.filter(open).length, chosen: pick.id, rule: "most recent open live invitation" }, createdAt: new Date() });
      }
      return { invitationId: pick.id, method: "subject+sender" };
    }
  }

  if (sender) {
    const r = await db
      .select({ id: invitations.id })
      .from(invitations)
      .where(and(eq(invitations.creatorEmail, sender), inArray(invitations.state, ["INVITED", "COUNTERED", "CLARIFYING"])));
    if (r.length === 1) return { invitationId: r[0].id, method: "sender" };
  }
  return { invitationId: null, method: "none" };
}
