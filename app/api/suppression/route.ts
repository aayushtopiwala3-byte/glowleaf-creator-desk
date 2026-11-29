// POST /api/suppression — lift a suppression with a reason (D7). Logged.

import { and, eq, isNull } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { suppression, systemEvents } from "@/lib/db/schema";
import { guarded, json } from "@/lib/http";
import { newId } from "@/lib/ids";
import { isAdminRequest } from "@/lib/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = guarded(async (req: Request) => {
  if (!isAdminRequest(req)) {
    if ((req.headers.get("accept") ?? "").includes("text/html")) return Response.redirect(new URL("/settings?locked=1", req.url), 303);
    return json({ error: "Read-only — lifting a suppression requires the admin password (unlock on /settings)." }, 403);
  }
  const ct = req.headers.get("content-type") ?? "";
  const input = ct.includes("json") ? ((await req.json()) as Record<string, string>) : Object.fromEntries((await req.formData()).entries());
  const email = String(input.email ?? "").trim().toLowerCase();
  const reason = String(input.reason ?? "").trim();
  if (!email || !reason) return json({ error: "email and reason are both required to lift a suppression" }, 400);
  const db = await getDb();
  const r = await db.update(suppression).set({ liftedAt: new Date(), liftedReason: reason.slice(0, 500) }).where(and(eq(suppression.email, email), isNull(suppression.liftedAt))).returning({ id: suppression.id });
  if (!r.length) return json({ error: "no active suppression for that email" }, 404);
  await db.insert(systemEvents).values({ id: newId(), kind: "suppression_lifted", ok: true, detail: { email, reason }, createdAt: new Date() });
  if ((req.headers.get("accept") ?? "").includes("text/html")) return Response.redirect(new URL("/settings?lifted=1", req.url), 303);
  return json({ ok: true });
});
