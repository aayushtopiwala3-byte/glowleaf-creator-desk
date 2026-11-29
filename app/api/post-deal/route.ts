// POST /api/post-deal — { invitationId, field: productSent|posted|paid, on, postUrl? } (V3 §6.4).
// Only for Locked (CONFIRMED) creators. Returns the tracker's current state.

import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/lib/db/client";
import { invitations, postDeal } from "@/lib/db/schema";
import { guarded, json } from "@/lib/http";
import { newId } from "@/lib/ids";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Body = z.object({
  invitationId: z.string().min(1),
  field: z.enum(["productSent", "posted", "paid"]),
  on: z.boolean(),
  postUrl: z.string().url().max(1000).nullable().optional(),
});

export const POST = guarded(async (req: Request) => {
  let parsed;
  try {
    parsed = Body.safeParse(await req.json());
  } catch {
    return json({ error: "Send JSON: { invitationId, field, on }" }, 400);
  }
  if (!parsed.success) return json({ error: parsed.error.issues.some((i) => i.path[0] === "postUrl") ? "That post link isn't a valid URL." : "invalid request" }, 400);
  const { invitationId, field, on, postUrl } = parsed.data;
  const db = await getDb();
  const inv = (await db.select().from(invitations).where(eq(invitations.id, invitationId)))[0];
  if (!inv) return json({ error: "Creator not found" }, 404);
  if (inv.finalStatus !== "CONFIRMED") return json({ error: "Only locked creators have a post-deal tracker." }, 409);
  const now = new Date();
  const col = field === "productSent" ? { productSentAt: on ? now : null } : field === "posted" ? { postedAt: on ? now : null, ...(postUrl !== undefined ? { postUrl: on ? postUrl : null } : on ? {} : { postUrl: null }) } : { paidAt: on ? now : null };
  await db.insert(postDeal).values({ id: newId(), invitationId, updatedAt: now, ...col }).onConflictDoUpdate({ target: postDeal.invitationId, set: { ...col, updatedAt: now } });
  const row = (await db.select().from(postDeal).where(eq(postDeal.invitationId, invitationId)))[0];
  return json({ productSentAt: row.productSentAt, postedAt: row.postedAt, postUrl: row.postUrl, paidAt: row.paidAt });
});
