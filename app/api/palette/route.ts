// V3 §6.7 Command palette data: recent campaigns and creators (names only). Read-only.

import { NextResponse } from "next/server";
import { and, desc, eq, inArray, ne } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { invitations, runs } from "@/lib/db/schema";
import { campaignName, istWhen } from "@/lib/ui/copy";

export const dynamic = "force-dynamic";

export async function GET() {
  const db = await getDb();
  const rs = await db.select({ id: runs.id, name: runs.displayName, mode: runs.mode, at: runs.uploadedAt }).from(runs).where(and(eq(runs.source, "user"), ne(runs.status, "REJECTED"))).orderBy(desc(runs.uploadedAt)).limit(60);
  const invs = rs.length ? await db.select({ runId: invitations.runId, name: invitations.creatorName, email: invitations.creatorEmail, campaign: invitations.campaign }).from(invitations).where(inArray(invitations.runId, rs.map((r) => r.id))) : [];
  const campaignsByRun = new Map<string, string[]>();
  for (const i of invs) campaignsByRun.set(i.runId, [...(campaignsByRun.get(i.runId) ?? []), i.campaign]);
  const modeByRun = new Map(rs.map((r) => [r.id, r.mode]));
  const creators = new Map<string, { email: string; name: string; practice: boolean }>();
  for (const i of invs) {
    const practice = modeByRun.get(i.runId) === "sandbox";
    const prev = creators.get(i.email);
    if (!prev || (prev.practice && !practice)) creators.set(i.email, { email: i.email, name: i.name, practice });
  }
  return NextResponse.json({
    campaigns: rs.map((r) => ({ id: r.id, name: r.name ?? campaignName(campaignsByRun.get(r.id) ?? []), practice: r.mode === "sandbox", when: istWhen(r.at) })),
    creators: [...creators.values()].sort((a, b) => Number(a.practice) - Number(b.practice)).slice(0, 300), // real creators first
  });
}
