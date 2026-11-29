// POST /api/runs/{runId}/budget — { budget: number | null } (V3 §6.2). Optional, campaign-level, ₹.

import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/lib/db/client";
import { runs } from "@/lib/db/schema";
import { guarded, json } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Body = z.object({ budget: z.number().int().min(0).max(1_000_000_000).nullable() });

export const POST = guarded(async (req: Request, ctx: { params: Promise<{ runId: string }> }) => {
  const { runId } = await ctx.params;
  let parsed;
  try {
    const raw = (await req.json()) as { budget?: unknown };
    parsed = Body.safeParse({ budget: typeof raw.budget === "number" ? Math.round(raw.budget) : raw.budget ?? null });
  } catch {
    return json({ error: "Send JSON: { budget: number | null }" }, 400);
  }
  if (!parsed.success) return json({ error: "Budget must be a whole number of rupees (or empty to clear)." }, 400);
  const db = await getDb();
  const r = await db.update(runs).set({ budget: parsed.data.budget }).where(eq(runs.id, runId)).returning({ id: runs.id });
  if (!r.length) return json({ error: "Campaign not found" }, 404);
  return json({ ok: true, budget: parsed.data.budget });
});
