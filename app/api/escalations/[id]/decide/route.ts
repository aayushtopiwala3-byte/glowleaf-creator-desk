// POST /api/escalations/{id}/decide — { decision: approved|declined|self|dismissed, body?, note?, by? } (V3 §6.3, V4 §3).
// Approve / decline send the (edited) drafted reply through the outbound guard; on live campaigns that
// needs the admin cookie. "self" records the decision and returns a mailto link. Summary stays ESCALATED.

import { z } from "zod";
import { getDb } from "@/lib/db/client";
import { guarded, json } from "@/lib/http";
import { decideEscalation } from "@/lib/jobs/decide";
import { isAdminRequest } from "@/lib/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const Body = z.object({ decision: z.enum(["approved", "declined", "self", "dismissed"]), body: z.string().max(5000).optional(), note: z.string().max(2000).optional(), by: z.string().max(120).optional() });

export const POST = guarded(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  let parsed;
  try {
    parsed = Body.safeParse(await req.json());
  } catch {
    return json({ error: "Send JSON: { decision, body?, note? }" }, 400);
  }
  if (!parsed.success) return json({ error: "invalid request", issues: parsed.error.issues }, 400);
  const r = await decideEscalation(await getDb(), { escalationId: id, decision: parsed.data.decision, body: parsed.data.body, note: parsed.data.note, decidedBy: parsed.data.by, adminOk: isAdminRequest(req) });
  if (!r.ok) return json({ error: r.error }, r.status);
  return json(r);
});
