import { getDb } from "@/lib/db/client";
import { getHealth } from "@/lib/health";
import { json } from "@/lib/http";
import { commitSha } from "@/lib/env";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const db = await getDb();
    const h = await getHealth(db);
    return json({ ok: h.dbOk && h.envProblems.length === 0 && !h.tickStale, commit: commitSha(), ...h }, h.dbOk ? 200 : 503);
  } catch (e) {
    return json({ ok: false, dbOk: false, dbError: e instanceof Error ? e.message : String(e), commit: commitSha() }, 503);
  }
}
