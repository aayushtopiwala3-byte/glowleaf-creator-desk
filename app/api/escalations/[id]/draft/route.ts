// GET /api/escalations/{id}/draft?decision=approved|declined — the editable reply that "Approve" or
// "Decline politely" would send (V3 §6.3). Read-only.

import { getDb } from "@/lib/db/client";
import { guarded, json } from "@/lib/http";
import { draftFor } from "@/lib/jobs/decide";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = guarded(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const d = new URL(req.url).searchParams.get("decision");
  if (d !== "approved" && d !== "declined") return json({ error: "decision must be approved or declined" }, 400);
  const r = await draftFor(await getDb(), id, d);
  if (!r) return json({ error: "not found" }, 404);
  return json({ to: r.to, subject: r.draft.subject, body: r.draft.text });
});
