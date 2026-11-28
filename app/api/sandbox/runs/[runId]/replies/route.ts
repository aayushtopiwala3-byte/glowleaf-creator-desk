// POST /api/sandbox/runs/{runId}/replies — { inviteId, body, headers?, subject? } injects a creator reply.
// Sandbox runs only (403 for live runs). Goes through exactly the same pipeline as a real email.

import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/lib/db/client";
import { invitations, runs } from "@/lib/db/schema";
import { guarded, json } from "@/lib/http";
import { ingestInbound } from "@/lib/jobs/inbound";
import { newId } from "@/lib/ids";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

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
  }, { invitationId: inv.id });
  const after = (await db.select().from(invitations).where(eq(invitations.id, inv.id)))[0];
  return json({ ok: true, result: res.status, invitation: { inviteId: after.inviteId, state: after.state, status: after.finalStatus ?? "PENDING", agreedFee: after.agreedFee } });
});
