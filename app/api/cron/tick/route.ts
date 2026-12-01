// POST (or GET) /api/cron/tick — the scheduler entry point.
// Auth: `Authorization: Bearer $CRON_SECRET` (cron-job.org / manual) or a valid QStash signature.

import { getDb } from "@/lib/db/client";
import { guarded, json } from "@/lib/http";
import { runTick } from "@/lib/jobs/tick";
import { getEnv, siteUrl } from "@/lib/env";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// V5 A7 (D67): 300 s is the Vercel maximum on Hobby with Fluid compute (the code never relies on it).
export const maxDuration = 300;

async function authorised(req: Request, body: string): Promise<{ ok: boolean; via: string }> {
  const env = getEnv();
  const auth = req.headers.get("authorization") ?? "";
  if (env.CRON_SECRET && auth === `Bearer ${env.CRON_SECRET}`) return { ok: true, via: "cron_secret" };
  const sig = req.headers.get("upstash-signature");
  if (sig && env.QSTASH_CURRENT_SIGNING_KEY && env.QSTASH_NEXT_SIGNING_KEY) {
    try {
      const { Receiver } = await import("@upstash/qstash");
      const r = new Receiver({ currentSigningKey: env.QSTASH_CURRENT_SIGNING_KEY, nextSigningKey: env.QSTASH_NEXT_SIGNING_KEY });
      await r.verify({ signature: sig, body, url: `${siteUrl()}/api/cron/tick` });
      return { ok: true, via: "qstash" };
    } catch {
      return { ok: false, via: "qstash" };
    }
  }
  return { ok: false, via: "none" };
}

const handler = guarded(async (req: Request) => {
  const body = req.method === "POST" ? await req.text() : "";
  const a = await authorised(req, body);
  if (!a.ok) return json({ error: "unauthorised: send Authorization: Bearer <CRON_SECRET> or a QStash signature" }, 401);
  const db = await getDb();
  const { detectTickSource } = await import("@/lib/scheduler");
  const report = await runTick(db, { source: a.via === "qstash" ? "qstash" : detectTickSource(req) === "manual" ? "cron" : detectTickSource(req) });
  return json({ ok: report.errors.length === 0, ...report });
});

export const POST = handler;
export const GET = handler;
