// V3 §6.1 Creator memory. Every number is computed by code from stored invitations, messages and the
// suppression list — nothing is duplicated, nothing is invented.

import { and, asc, desc, eq, inArray, isNull, ne } from "drizzle-orm";
import type { DB } from "../db/client";
import { creatorNotes, invitations, messages, runCreators, runs, suppression } from "../db/schema";
import { formatInr } from "../format";
import { campaignName } from "./copy";
import type { InvRow, RunRow } from "./data";

export interface CreatorDeal {
  inv: InvRow;
  run: RunRow;
  campaign: string;
  replyMin: number | null;
}

export interface CreatorSummary {
  email: string;
  name: string;
  niche: string;
  deals: CreatorDeal[];
  campaigns: number;
  confirmed: number;
  settled: number;
  /** locked deals inside finished campaigns (the numerator of acceptanceRate) */
  settledYes: number;
  acceptanceRate: number | null;
  avgVsStandardPct: number | null;
  typicalReplyMin: number | null;
  last: CreatorDeal | null;
  optedOut: boolean;
  notes: string | null;
  tags: string[];
}

const TERMINAL = ["CONFIRMED", "DECLINED", "NO_RESPONSE", "ESCALATED"];

function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export async function creatorSummaries(db: DB, opts: { includePractice?: boolean; email?: string } = {}): Promise<CreatorSummary[]> {
  const runWhere = opts.includePractice ? and(eq(runs.source, "user"), ne(runs.status, "REJECTED")) : and(eq(runs.source, "user"), eq(runs.mode, "live"), ne(runs.status, "REJECTED"));
  const rs = await db.select().from(runs).where(runWhere).orderBy(desc(runs.uploadedAt)).limit(500);
  if (!rs.length) return [];
  const runIds = rs.map((r) => r.id);
  const invs = await db.select().from(invitations).where(opts.email ? and(inArray(invitations.runId, runIds), eq(invitations.creatorEmail, opts.email)) : inArray(invitations.runId, runIds));
  if (!invs.length) return [];
  const invIds = invs.map((i) => i.id);
  const msgs = await db
    .select({ inv: messages.invitationId, dir: messages.direction, kind: messages.kind, status: messages.status, at: messages.createdAt })
    .from(messages)
    .where(inArray(messages.invitationId, invIds));
  const niches = new Map((await db.select({ id: runCreators.id, niche: runCreators.niche }).from(runCreators).where(inArray(runCreators.runId, runIds))).map((x) => [x.id, x.niche]));
  const allCampaigns = new Map<string, string[]>();
  for (const i of await db.select({ runId: invitations.runId, campaign: invitations.campaign }).from(invitations).where(inArray(invitations.runId, runIds))) {
    allCampaigns.set(i.runId, [...(allCampaigns.get(i.runId) ?? []), i.campaign]);
  }
  const emails = [...new Set(invs.map((i) => i.creatorEmail))];
  const opted = new Set((await db.select({ e: suppression.email }).from(suppression).where(and(inArray(suppression.email, emails), isNull(suppression.liftedAt)))).map((x) => x.e));
  const notes = new Map((await db.select().from(creatorNotes).where(inArray(creatorNotes.email, emails))).map((n) => [n.email, n]));
  const runById = new Map(rs.map((r) => [r.id, r]));

  const out: CreatorSummary[] = [];
  for (const email of emails) {
    const mine = invs.filter((i) => i.creatorEmail === email).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    const deals: CreatorDeal[] = mine.map((inv) => {
      const m = msgs.filter((x) => x.inv === inv.id);
      const invite = m.find((x) => x.dir === "out" && x.kind === "invite" && x.status !== "blocked");
      const reply = m.filter((x) => x.dir === "in" && x.status !== "ignored").sort((a, b) => a.at.getTime() - b.at.getTime())[0];
      const replyMin = invite && reply ? Math.max(0, (reply.at.getTime() - invite.at.getTime()) / 60000) : null;
      const run = runById.get(inv.runId)!;
      return { inv, run, campaign: run.displayName ?? campaignName(allCampaigns.get(inv.runId) ?? []), replyMin };
    });
    // V4 §5.4: rates only count finished (wrapped) campaigns, so a creator shows "—" rather than "0%" until one ends.
    const settledDeals = deals.filter((d) => d.run.status === "COMPLETE" && d.inv.finalStatus && TERMINAL.includes(d.inv.finalStatus) && d.inv.finalReason !== "previously asked not to be emailed");
    const confirmed = deals.filter((d) => d.inv.finalStatus === "CONFIRMED" && d.inv.agreedFee !== null);
    const premiums = confirmed.map((d) => ((d.inv.agreedFee! - d.inv.standardFee) / d.inv.standardFee) * 100);
    const n = notes.get(email);
    out.push({
      email,
      name: mine[0].creatorName,
      niche: niches.get(mine[0].runCreatorId) ?? "",
      deals,
      campaigns: new Set(mine.map((i) => i.runId)).size,
      confirmed: confirmed.length,
      settled: settledDeals.length,
      settledYes: settledDeals.filter((d) => d.inv.finalStatus === "CONFIRMED").length,
      acceptanceRate: settledDeals.length ? settledDeals.filter((d) => d.inv.finalStatus === "CONFIRMED").length / settledDeals.length : null,
      avgVsStandardPct: premiums.length ? premiums.reduce((a, b) => a + b, 0) / premiums.length : null,
      typicalReplyMin: median(deals.map((d) => d.replyMin).filter((x): x is number => x !== null)),
      last: deals[0] ?? null,
      optedOut: opted.has(email),
      notes: n?.notes ?? null,
      tags: Array.isArray(n?.tags) ? (n!.tags as string[]) : [],
    });
  }
  return out.sort((a, b) => (b.last?.inv.createdAt.getTime() ?? 0) - (a.last?.inv.createdAt.getTime() ?? 0));
}

/** Code-computed suggestion, labelled as such in the UI. "Not enough history yet" below 2 deals. */
export function feeInsight(c: CreatorSummary): string {
  const deals = c.deals.filter((d) => d.inv.finalStatus === "CONFIRMED" && d.inv.agreedFee !== null);
  const first = c.name.split(" ")[0];
  if (deals.length < 2) return "Not enough history yet — we need at least two agreed deals to suggest anything.";
  const last3 = deals.slice(0, 3);
  const counts = new Map<number, number>();
  for (const d of last3) counts.set(d.inv.agreedFee!, (counts.get(d.inv.agreedFee!) ?? 0) + 1);
  const [fee, times] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  const currentStandard = c.deals[0].inv.standardFee;
  if (times >= 2 && fee !== currentStandard) {
    return `${first} accepted ${formatInr(fee)} in ${times} of their last ${last3.length} campaigns — setting their standard at ${formatInr(fee)} would likely save a negotiation round.`;
  }
  if (c.avgVsStandardPct !== null && Math.abs(c.avgVsStandardPct) >= 2) {
    return `${first} usually settles ${Math.round(Math.abs(c.avgVsStandardPct))}% ${c.avgVsStandardPct > 0 ? "above" : "below"} standard.`;
  }
  return `${first} usually accepts the standard fee — no change suggested.`;
}

export function replyTimeLabel(min: number | null): string {
  if (min === null) return "—";
  if (min < 1) return "under a minute";
  if (min < 60) return `${Math.round(min)} min`;
  if (min < 48 * 60) return `${Math.round(min / 60)} h`;
  return `${Math.round(min / 1440)} days`;
}

/** Full message history across campaigns (for the profile). */
export async function creatorMessages(db: DB, invIds: string[]) {
  if (!invIds.length) return [];
  return db.select().from(messages).where(inArray(messages.invitationId, invIds)).orderBy(asc(messages.createdAt));
}
