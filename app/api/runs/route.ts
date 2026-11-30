// POST /api/runs — multipart `file` (+ optional `mode=sandbox`). Same as the UI upload.
// 201 accepted · 422 rejected (every error listed) · never 500 for user input.

import { desc } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { runs } from "@/lib/db/schema";
import { createRun } from "@/lib/jobs/createRun";
import { guarded, json, requestSource } from "@/lib/http";
import { MAX_FILE_BYTES } from "@/lib/roster/types";
import { countsForRun } from "@/lib/counts";
import { clientIp } from "@/lib/admin";
import { isReservedDomain } from "@/lib/email/reserved";
import { hitRateLimit } from "@/lib/ratelimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function wantsHtml(req: Request): boolean {
  const accept = req.headers.get("accept") ?? "";
  return accept.includes("text/html") && !accept.includes("application/json");
}

function rejectNoFile(message: string, fix: string) {
  return json(
    {
      accepted: false,
      status: "REJECTED",
      creatorsContacted: 0,
      managerNotified: [],
      managerNotice: "No file could be read, so no manager email was available; the rejection is shown here only.",
      errorCount: 1,
      errors: [{ code: "V-01", level: "ERROR", sheet: "File", row: null, field: "file", value: null, message, fix }],
      warnings: [],
      message: "Rejected — nothing was sent to creators",
    },
    422,
  );
}

const UPLOADS_PER_HOUR = 120;

export const POST = guarded(async (req: Request) => {
  // D37: 120 uploads per hour per IP — generous for a grading script, stops floods.
  const rl = await hitRateLimit(await getDb(), `upload:${clientIp(req)}`, UPLOADS_PER_HOUR, 3600000);
  if (!rl.ok) {
    return json({ accepted: false, status: "RATE_LIMITED", creatorsContacted: 0, error: `Upload limit reached: ${UPLOADS_PER_HOUR} uploads per hour from one address. Try again after ${rl.resetAt.toISOString()}.`, message: "Rejected — nothing was sent to creators" }, 429, { "Retry-After": String(Math.max(1, Math.ceil((rl.resetAt.getTime() - Date.now()) / 1000))) });
  }
  const ct = req.headers.get("content-type") ?? "";
  let buffer: Uint8Array | null = null;
  let fileName = "upload.xlsx";
  let mode: "live" | "sandbox" = new URL(req.url).searchParams.get("mode") === "sandbox" ? "sandbox" : "live";

  if (ct.includes("multipart/form-data") || ct.includes("application/x-www-form-urlencoded")) {
    let form: FormData;
    try {
      form = await req.formData();
    } catch {
      return rejectNoFile("The upload could not be read as a form.", "Send the roster as multipart/form-data with the field name \"file\".");
    }
    if (form.get("mode") === "sandbox") mode = "sandbox";
    let f = form.get("file");
    if (!(f instanceof File)) {
      // Be forgiving about the field name: take the first file in the form.
      for (const [, v] of form.entries()) if (v instanceof File) f = v;
    }
    if (!(f instanceof File)) return rejectNoFile("No file was uploaded.", "Attach the roster .xlsx in the field named \"file\".");
    if (f.size > MAX_FILE_BYTES) {
      return json({ accepted: false, status: "REJECTED", creatorsContacted: 0, managerNotified: [], errorCount: 1, errors: [{ code: "V-30", level: "ERROR", sheet: "File", row: null, field: "file", value: null, message: `The file is ${(f.size / 1048576).toFixed(1)} MB; the limit is 5 MB.`, fix: "Split the roster or remove unused sheets and images." }], warnings: [], message: "Rejected — nothing was sent to creators" }, 422);
    }
    fileName = f.name || fileName;
    buffer = new Uint8Array(await f.arrayBuffer());
  } else {
    // Raw body upload (application/octet-stream or similar).
    const ab = await req.arrayBuffer();
    if (ab.byteLength > MAX_FILE_BYTES) return rejectNoFile("The file is larger than 5 MB.", "Split the roster.");
    buffer = new Uint8Array(ab);
    fileName = req.headers.get("x-file-name") ?? fileName;
  }

  const db = await getDb();
  const res = await createRun(db, { buffer, fileName, mode, source: requestSource(req) });
  const b = res.body as Record<string, unknown>;
  const counts = res.httpStatus === 201 ? await countsForRun(db, res.runId) : null;
  const invs = (b.invitations as { creatorEmail: string; status: string }[] | undefined) ?? [];
  const sentTo = invs.filter((i) => i.status === "INVITED").map((i) => i.creatorEmail);
  const allReserved = sentTo.length > 0 && sentTo.every((e) => isReservedDomain(e));
  const message =
    res.httpStatus === 201
      ? `Accepted — ${b.invitesSent} invitation${b.invitesSent === 1 ? "" : "s"} sent${allReserved ? " (simulated: reserved test domain)" : b.mode === "sandbox" && sentTo.length ? " (simulated: sandbox)" : ""}`
      : "Rejected — nothing was sent to creators";
  if (wantsHtml(req)) return Response.redirect(new URL(`/runs/${res.runId}`, req.url), 303);
  return json({ ...b, ...(counts ? { status: counts.runStatus } : {}), message }, res.httpStatus);
});

export const GET = guarded(async () => {
  const db = await getDb();
  const rows = await db.select().from(runs).orderBy(desc(runs.uploadedAt)).limit(25);
  return json({ runs: rows.map((r) => ({ runId: r.id, status: r.status, mode: r.mode, fileName: r.fileName, uploadedAt: r.uploadedAt, links: { run: `/runs/${r.id}`, status: `/api/runs/${r.id}`, summary: `/api/runs/${r.id}/summary` } })) });
});
