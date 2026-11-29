// POST /api/runs/{runId}/rerun — V3 §6.6 "Run it again". JSON { keep: ["INV-001", …], postDeadline: "YYYY-MM-DD" }.
// Builds the roster from the wrapped campaign and sends it through the same path as an upload:
// 201 accepted / 422 rejected (same body as POST /api/runs), 404 / 409 when it can't be re-run.

import { z } from "zod";
import { getDb } from "@/lib/db/client";
import { guarded, json } from "@/lib/http";
import { rerunCampaign } from "@/lib/jobs/rerun";
import { clientIp } from "@/lib/admin";
import { hitRateLimit } from "@/lib/ratelimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const Body = z.object({ keep: z.array(z.string().min(1).max(40)).min(1).max(500), postDeadline: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) });

export const POST = guarded(async (req: Request, ctx: { params: Promise<{ runId: string }> }) => {
  const { runId } = await ctx.params;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return json({ ok: false, error: "Send { keep: [invite ids], postDeadline: \"YYYY-MM-DD\" }." }, 400);
  const db = await getDb();
  const rl = await hitRateLimit(db, `upload:${clientIp(req)}`, 120, 3600000);
  if (!rl.ok) return json({ ok: false, error: "Upload limit reached — try again later." }, 429);
  const res = await rerunCampaign(db, runId, parsed.data);
  if ("ok" in res && res.ok === false) return json({ ok: false, error: res.error }, res.status);
  const r = res as Exclude<typeof res, { ok: false }>;
  const b = r.body as Record<string, unknown>;
  return json({ ...b, message: r.httpStatus === 201 ? `Accepted — ${b.invitesSent} invitation${b.invitesSent === 1 ? "" : "s"} sent` : "Rejected — nothing was sent to creators" }, r.httpStatus);
});
