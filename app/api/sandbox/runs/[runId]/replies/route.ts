// POST /api/sandbox/runs/{runId}/replies — { inviteId, body, headers?, subject? } injects a creator reply.
// Sandbox runs only (403 for live runs). Goes through exactly the same pipeline as a real email.
// V5 A8: same claim and AI timeout as the tick. If the read isn't finished in about 40 s the reply stays
// queued and the route answers 202 { ok: true, result: "queued" }; the next tick finishes it.

import { and, asc, eq, gte } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/lib/db/client";
import { decisions, invitations, messages, runs } from "@/lib/db/schema";
import { guarded, json } from "@/lib/http";
import { ingestInbound } from "@/lib/jobs/inbound";
import { maybeTick } from "@/lib/jobs/tick";

const READ_WITHIN_MS = 35000;
import { newId } from "@/lib/ids";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// V5 A7 (D67): 300 s is the Vercel maximum on Hobby with Fluid compute (the code never relies on it).
export const maxDuration = 300;

const Body = z.object({ inviteId: z.string().min(1), body: z.string().min(1).max(20000), headers: z.record(z.string(), z.string()).optional(), subject: z.string().max(500).optional() });

export const POST = guarded(async (req: Request, ctx: { params: Promise<{ runId: string }> }) => {
  const { runId } = await ctx.params;
  const db = await getDb();
  const run = (await db.select().from(runs).where(eq(runs.id, runId)))[0];
  if (!run) return json({ error: "run not found" }, 404);
  if (run.mode !== "sandbox") return json({ error: "Reply injection is only allowed for sandbox runs. Live runs receive replies by real email." }, 403);
  let parsed;
  try {
    parsed = Body.safeParse(await req.json());
  } catch {
    return json({ error: "body must be JSON: { inviteId, body, headers? }" }, 400);
  }
  if (!parsed.success) return json({ error: "invalid body", issues: parsed.error.issues }, 400);
  const inv = (await db.select().from(invitations).where(and(eq(invitations.runId, runId), eq(invitations.inviteId, parsed.data.inviteId))))[0];
  if (!inv) return json({ error: `invitation ${parsed.data.inviteId} not found in this run` }, 404);
  const res = await ingestInbound(db, {
    providerMessageId: `sandbox:${newId()}`,
    from: inv.creatorEmail,
    to: [`${inv.replyToken}@sandbox.invalid`],
    subject: parsed.data.subject ?? `Re: [${inv.inviteId}] Collaboration invite: ${inv.campaign}`,
    text: parsed.data.body,
    html: null,
    headers: Object.fromEntries(Object.entries(parsed.data.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v])),
    messageId: null,
    inReplyTo: null,
    references: [],
    receivedAt: new Date(),
  }, { invitationId: inv.id, deadline: Date.now() + READ_WITHIN_MS });
  const pending = res.status === "queued_for_ai" || res.status === "reading" || res.status === "to_read";
  const after = (await db.select().from(invitations).where(eq(invitations.id, inv.id)))[0];
  if (pending) return json({ ok: true, result: "queued", messageId: res.messageId, invitation: { inviteId: after.inviteId, state: after.state, status: after.finalStatus ?? "PENDING", agreedFee: after.agreedFee } }, 202);
  // The 200 shape is pinned by the API contract test; ?detail=1 (scripts/reply-check.ts) adds the message id.
  const detail = new URL(req.url).searchParams.get("detail") === "1" ? { messageId: res.messageId } : {};
  return json({ ok: true, result: res.status, ...detail, invitation: { inviteId: after.inviteId, state: after.state, status: after.finalStatus ?? "PENDING", agreedFee: after.agreedFee } });
});

/** GET ?messageId=… — where an injected reply is (V5 A8: the drawer waits on this after a 202). Nudges a tick. */
export const GET = guarded(async (req: Request, ctx: { params: Promise<{ runId: string }> }) => {
  const { runId } = await ctx.params;
  const messageId = new URL(req.url).searchParams.get("messageId") ?? "";
  const db = await getDb();
  const run = (await db.select().from(runs).where(eq(runs.id, runId)))[0];
  if (!run || run.mode !== "sandbox") return json({ error: "sandbox run not found" }, 404);
  await maybeTick(db, runId);
  const m = (await db.select().from(messages).where(and(eq(messages.id, messageId), eq(messages.runId, runId))))[0];
  if (!m) return json({ error: "message not found in this run" }, 404);
  const d = await db.select({ ruleId: decisions.ruleId, toState: decisions.toState, at: decisions.createdAt }).from(decisions).where(eq(decisions.messageId, messageId));
  // Emails to the creator created after this reply arrived (answers and any later timer emails), oldest first.
  const after = m.invitationId
    ? await db
        .select({ kind: messages.kind, status: messages.status, at: messages.createdAt })
        .from(messages)
        .where(and(eq(messages.invitationId, m.invitationId), eq(messages.direction, "out"), gte(messages.createdAt, m.createdAt)))
        .orderBy(asc(messages.createdAt))
    : [];
  return json({ ok: true, status: m.status, receivedAt: m.createdAt, readAttempts: m.readAttempts, decisions: d, emailsAfter: after });
});
