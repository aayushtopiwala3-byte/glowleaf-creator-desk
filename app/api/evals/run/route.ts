// GET /api/evals/run — runs the golden suite live on an isolated in-memory database.

import { guarded, json } from "@/lib/http";
import { runAll } from "@/lib/evals/runner";
import { getDb } from "@/lib/db/client";
import { readingFeedback, systemEvents } from "@/lib/db/schema";
import { newId } from "@/lib/ids";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export const GET = guarded(async () => {
  const res = await runAll();
  try {
    const db = await getDb();
    const failed = res.rows.filter((r) => !r.pass).length;
    await db.insert(systemEvents).values({ id: newId(), kind: "evals", ok: failed === 0 && res.kill.every((k) => k.pass), detail: { passed: res.rows.length - failed, total: res.rows.length, ms: res.ms }, createdAt: new Date() });
    const fb = await db.select().from(readingFeedback);
    return json({ ...res, feedback: { total: fb.length, incorrect: fb.filter((f) => !f.correct).length } });
  } catch {
    return json(res);
  }
});
