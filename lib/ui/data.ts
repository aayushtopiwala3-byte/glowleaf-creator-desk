// Read-side loaders for the founder UI (V3). Pure queries over existing tables — no duplicated state.

import { and, desc, eq, inArray } from "drizzle-orm";
import type { DB } from "../db/client";
import { escalationResolutions, escalations, invitations, messages, runs } from "../db/schema";
import { computeCounts, type RunCounts } from "../counts";
import { campaignName } from "./copy";

export type RunRow = typeof runs.$inferSelect;
export type InvRow = typeof invitations.$inferSelect;

const OPEN = ["INVITED", "COUNTERED", "CLARIFYING"];

export interface Money {
  committed: number;
  /** committed + every open creator at max */
  worst: number;
  /** committed + every open creator at standard */
  best: number;
  openAtMax: number;
  openAtStandard: number;
  budget: number | null;
  overBudgetWorst: number;
}

export function moneyFor(rows: InvRow[], budget: number | null): Money {
  let committed = 0;
  let openAtMax = 0;
  let openAtStandard = 0;
  for (const r of rows) {
    if (r.finalStatus === "CONFIRMED" && r.agreedFee !== null) committed += r.agreedFee;
    if (OPEN.includes(r.state)) {
      openAtMax += r.maxFee;
      openAtStandard += r.standardFee;
    }
  }
  const worst = committed + openAtMax;
  return { committed, worst, best: committed + openAtStandard, openAtMax, openAtStandard, budget, overBudgetWorst: budget !== null ? Math.max(0, worst - budget) : 0 };
}

export interface CampaignSummary {
  run: RunRow;
  name: string;
  practice: boolean;
  counts: RunCounts;
  accounted: number;
  needsYou: number;
  money: Money;
  creatorNames: string[];
}

export function runName(run: RunRow, rows: InvRow[]): string {
  if (run.displayName) return run.displayName;
  if (run.status === "REJECTED") return "Roster upload (rejected)";
  return campaignName(rows.map((r) => r.campaign), "Untitled campaign");
}

export async function campaignSummaries(db: DB, opts: { includePractice?: boolean; limit?: number; runIds?: string[] } = {}): Promise<CampaignSummary[]> {
  // V4 §1: founder views only ever show what a person did (source "user"); automated test runs never appear.
  const where = opts.runIds ? inArray(runs.id, opts.runIds.length ? opts.runIds : ["-"]) : opts.includePractice ? eq(runs.source, "user") : and(eq(runs.source, "user"), eq(runs.mode, "live"));
  const rs = await db.select().from(runs).where(where).orderBy(desc(runs.uploadedAt)).limit(opts.limit ?? 200);
  if (!rs.length) return [];
  const ids = rs.map((r) => r.id);
  const invs = await db.select().from(invitations).where(inArray(invitations.runId, ids));
  const esc = await db.select({ runId: escalations.runId, invitationId: escalations.invitationId }).from(escalations).where(and(inArray(escalations.runId, ids), eq(escalations.status, "open")));
  const resolved = esc.length ? new Set((await db.select({ id: escalationResolutions.invitationId }).from(escalationResolutions).where(inArray(escalationResolutions.invitationId, esc.map((e) => e.invitationId)))).map((r) => r.id)) : new Set<string>();
  return rs.map((run) => {
    const rows = invs.filter((i) => i.runId === run.id).sort((a, b) => a.sheetOrder - b.sheetOrder);
    const counts = computeCounts(rows, run.status);
    return {
      run,
      name: runName(run, rows),
      practice: run.mode === "sandbox",
      counts,
      accounted: counts.total - counts.open,
      needsYou: esc.filter((e) => e.runId === run.id && !resolved.has(e.invitationId)).length,
      money: moneyFor(rows, run.budget ?? null),
      creatorNames: rows.map((r) => r.creatorName),
    };
  });
}

export interface NeedsYouItem {
  escalation: typeof escalations.$inferSelect;
  inv: InvRow;
  run: RunRow;
  campaign: string;
  /** a neutral holding note actually went to the creator */
  holdingNoteSent: boolean;
}

/** Open escalations without a manager decision, newest first (V3 §5.1 "Needs you"). */
export async function needsYou(db: DB, opts: { includePractice?: boolean; runId?: string } = {}): Promise<NeedsYouItem[]> {
  const esc = await db.select().from(escalations).where(opts.runId ? and(eq(escalations.status, "open"), eq(escalations.runId, opts.runId)) : eq(escalations.status, "open")).orderBy(desc(escalations.createdAt)).limit(100);
  if (!esc.length) return [];
  const resolved = new Set((await db.select({ id: escalationResolutions.invitationId }).from(escalationResolutions).where(inArray(escalationResolutions.invitationId, esc.map((e) => e.invitationId)))).map((r) => r.id));
  const open = esc.filter((e) => !resolved.has(e.invitationId));
  if (!open.length) return [];
  const invs = await db.select().from(invitations).where(inArray(invitations.id, open.map((e) => e.invitationId)));
  const rs = await db.select().from(runs).where(inArray(runs.id, [...new Set(open.map((e) => e.runId))]));
  const allInvs = await db.select({ runId: invitations.runId, campaign: invitations.campaign }).from(invitations).where(inArray(invitations.runId, rs.map((r) => r.id)));
  const holding = new Set((await db.select({ inv: messages.invitationId }).from(messages).where(and(inArray(messages.invitationId, open.map((e) => e.invitationId)), eq(messages.kind, "holding"), inArray(messages.status, ["sent", "simulated", "queued", "sending"])))).map((m) => m.inv));
  const out: NeedsYouItem[] = [];
  for (const e of open) {
    const inv = invs.find((i) => i.id === e.invitationId);
    const run = rs.find((r) => r.id === e.runId);
    if (!inv || !run) continue;
    if (!opts.runId && run.source !== "user") continue;
    if (!opts.includePractice && !opts.runId && run.mode === "sandbox") continue;
    out.push({ escalation: e, inv, run, campaign: run.displayName ?? campaignName(allInvs.filter((x) => x.runId === run.id).map((x) => x.campaign)), holdingNoteSent: holding.has(e.invitationId) });
  }
  return out;
}
