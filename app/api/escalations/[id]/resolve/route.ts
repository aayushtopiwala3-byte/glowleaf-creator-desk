// POST /api/escalations/{id}/resolve — the manager marks an escalation handled ("I'll handle it"), with a note.
// Records who/when/why. The app never agrees to or refuses the request itself.

import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { decisions, escalations, invitations } from "@/lib/db/schema";
import { guarded, json } from "@/lib/http";
import { newId } from "@/lib/ids";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = guarded(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  let note = "";
  let by = "brand manager";
  const ct = req.headers.get("content-type") ?? "";
  try {
    if (ct.includes("json")) {
      const b = (await req.json()) as { note?: string; by?: string };
      note = (b.note ?? "").slice(0, 2000);
      by = (b.by ?? by).slice(0, 200) || by;
    } else {
      const f = await req.formData();
      note = String(f.get("note") ?? "").slice(0, 2000);
      by = String(f.get("by") ?? by).slice(0, 200) || by;
    }
  } catch {
    // empty body is fine
  }
  const db = await getDb();
  const e = (await db.select().from(escalations).where(eq(escalations.id, id)))[0];
  if (!e) return json({ error: "escalation not found" }, 404);
  if (e.status === "resolved") return json({ ok: true, alreadyResolved: true });
  const now = new Date();
  await db.update(escalations).set({ status: "resolved", resolvedNote: note || null, resolvedBy: by, resolvedAt: now }).where(eq(escalations.id, id));
  const inv = (await db.select().from(invitations).where(eq(invitations.id, e.invitationId)))[0];
  await db.insert(decisions).values({ id: newId(), runId: e.runId, invitationId: e.invitationId, ruleId: "MANAGER", fromState: inv?.state ?? "ESCALATED", toState: inv?.state ?? "ESCALATED", inputs: { escalationId: id }, explanation: `Marked resolved by ${by}: "I'll handle it."`, actor: "manager", note: note || null, createdAt: now });
  const accept = req.headers.get("accept") ?? "";
  if (accept.includes("text/html")) return Response.redirect(new URL(req.headers.get("referer") ?? `/runs/${e.runId}`, req.url), 303);
  return json({ ok: true });
});
