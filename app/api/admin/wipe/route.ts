// POST /api/admin/wipe — V4 §1.4 "Start fresh (delete all campaigns)". Admin unlock (D37) + typing DELETE.
// Same code path as `scripts/freeze.ts --all --apply`. GET returns the dry-run counts (admin only).

import { getDb } from "@/lib/db/client";
import { guarded, json } from "@/lib/http";
import { isAdminRequest } from "@/lib/admin";
import { applyWipe, planWipe } from "@/lib/jobs/freeze";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export const GET = guarded(async (req: Request) => {
  if (!isAdminRequest(req)) return json({ ok: false, error: "Unlock settings first." }, 403);
  return json({ ok: true, dryRun: true, ...(await planWipe(await getDb())) });
});

export const POST = guarded(async (req: Request) => {
  if (!isAdminRequest(req)) return json({ ok: false, error: "Unlock settings first." }, 403);
  let confirm = "";
  const ct = req.headers.get("content-type") ?? "";
  try {
    if (ct.includes("application/json")) confirm = String(((await req.json()) as { confirm?: unknown }).confirm ?? "");
    else confirm = String((await req.formData()).get("confirm") ?? "");
  } catch {
    confirm = "";
  }
  if (confirm.trim() !== "DELETE") return json({ ok: false, error: "Type DELETE to confirm." }, 422);
  const db = await getDb();
  const plan = await planWipe(db);
  const deleted = await applyWipe(db, plan);
  return json({ ok: true, deleted, total: plan.total });
});
