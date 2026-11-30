// POST /api/demo — creates the demo sandbox campaign (optional { summaryEmail }).

import { getDb } from "@/lib/db/client";
import { guarded, json, requestSource } from "@/lib/http";
import { createDemoRun } from "@/lib/jobs/demo";
import { isAdminRequest } from "@/lib/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export const POST = guarded(async (req: Request) => {
  let summaryEmail: string | null = null;
  const ct = req.headers.get("content-type") ?? "";
  try {
    if (ct.includes("application/json")) summaryEmail = ((await req.json()) as { summaryEmail?: string }).summaryEmail ?? null;
    else if (ct.includes("form")) summaryEmail = ((await req.formData()).get("summaryEmail") as string | null) ?? null;
  } catch {
    // no body
  }
  // D37: a real summary email from the demo needs the admin cookie; otherwise the demo runs fully simulated.
  const emailIgnored = !!summaryEmail && !isAdminRequest(req);
  if (emailIgnored) summaryEmail = null;
  const db = await getDb();
  const res = await createDemoRun(db, { summaryEmail, source: requestSource(req) });
  const accept = req.headers.get("accept") ?? "";
  if (accept.includes("text/html") && !accept.includes("application/json")) return Response.redirect(new URL(`/runs/${res.runId}`, req.url), 303);
  return json({ runId: res.runId, links: { run: `/runs/${res.runId}` }, summaryCopyTo: res.summaryCopyTo, invalidSummaryEmail: res.invalidSummaryEmail, summaryEmailIgnored: emailIgnored ? "Emailing the demo summary needs the admin password; the demo runs fully simulated." : null }, 201);
});
