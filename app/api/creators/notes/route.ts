// POST /api/creators/notes — { email, notes, tags[] } (V3 §6.1). Validated with Zod.

import { z } from "zod";
import { getDb } from "@/lib/db/client";
import { creatorNotes } from "@/lib/db/schema";
import { guarded, json } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Body = z.object({ email: z.string().email().max(320), notes: z.string().max(4000).default(""), tags: z.array(z.string().min(1).max(40)).max(20).default([]) });

export const POST = guarded(async (req: Request) => {
  let parsed;
  try {
    parsed = Body.safeParse(await req.json());
  } catch {
    return json({ error: "Send JSON: { email, notes, tags }" }, 400);
  }
  if (!parsed.success) return json({ error: "Notes up to 4,000 characters; up to 20 tags of 40 characters." }, 400);
  const { email, notes, tags } = parsed.data;
  const now = new Date();
  const db = await getDb();
  await db
    .insert(creatorNotes)
    .values({ email: email.toLowerCase(), notes, tags, updatedAt: now })
    .onConflictDoUpdate({ target: creatorNotes.email, set: { notes, tags, updatedAt: now } });
  return json({ ok: true });
});
