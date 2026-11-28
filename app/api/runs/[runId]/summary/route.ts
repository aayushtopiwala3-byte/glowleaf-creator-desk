// GET /api/runs/{runId}/summary — text/plain summary lines.
// X-Summary-Final: true → exactly the emailed body. false → current preview (PENDING for open invitations, D23).
// ?manager=<email> → exactly the body emailed to that manager (D12).

import { and, eq } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { runs, summaries } from "@/lib/db/schema";
import { guarded } from "@/lib/http";
import { maybeTick, summaryLines } from "@/lib/jobs/tick";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = guarded(async (req: Request, ctx: { params: Promise<{ runId: string }> }) => {
  const { runId } = await ctx.params;
  const db = await getDb();
  const run = (await db.select().from(runs).where(eq(runs.id, runId)))[0];
  const headers = { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" };
  if (!run) return new Response(`Run ${runId} not found\n`, { status: 404, headers: { ...headers, "X-Summary-Final": "false" } });
  if (run.status === "REJECTED") return new Response("This upload was rejected, so there is no outreach summary. Nothing was sent to creators.\n", { status: 409, headers: { ...headers, "X-Summary-Final": "false", "X-Run-Status": "REJECTED" } });
  await maybeTick(db, runId);
  const manager = new URL(req.url).searchParams.get("manager")?.toLowerCase() ?? undefined;
  if (manager) {
    const sent = (await db.select().from(summaries).where(and(eq(summaries.runId, runId), eq(summaries.managerEmail, manager))))[0];
    if (sent) return new Response(sent.body, { status: 200, headers: { ...headers, "X-Summary-Final": "true" } });
  }
  const s = await summaryLines(db, runId, manager);
  return new Response(s.lines.join("\n"), { status: 200, headers: { ...headers, "X-Summary-Final": String(s.final) } });
});
