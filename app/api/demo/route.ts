// POST /api/demo — creates the demo sandbox campaign (optional { summaryEmail }).

import { getDb } from "@/lib/db/client";
import { guarded, json } from "@/lib/http";
import { createDemoRun } from "@/lib/jobs/demo";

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
  const db = await getDb();
  const res = await createDemoRun(db, { summaryEmail });
  const accept = req.headers.get("accept") ?? "";
  if (accept.includes("text/html") && !accept.includes("application/json")) return Response.redirect(new URL(`/runs/${res.runId}`, req.url), 303);
  return json({ runId: res.runId, links: { run: `/runs/${res.runId}` }, summaryCopyTo: res.summaryCopyTo, invalidSummaryEmail: res.invalidSummaryEmail }, 201);
});
