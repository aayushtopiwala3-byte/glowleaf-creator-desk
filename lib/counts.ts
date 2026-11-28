// One function computes counts everywhere (header, table, API) so they always agree.

import { asc, eq } from "drizzle-orm";
import type { Exec } from "./db/client";
import { invitations, runs } from "./db/schema";

export interface RunCounts {
  runStatus: string;
  total: number;
  open: number;
  CONFIRMED: number;
  DECLINED: number;
  NO_RESPONSE: number;
  ESCALATED: number;
  committed: number;
  ceiling: number;
  aboveMax: number;
  atStandard: number;
  aboveStandard: number;
  belowStandard: number;
}

export function computeCounts(rows: (typeof invitations.$inferSelect)[], runStatus: string): RunCounts {
  const c: RunCounts = { runStatus, total: rows.length, open: 0, CONFIRMED: 0, DECLINED: 0, NO_RESPONSE: 0, ESCALATED: 0, committed: 0, ceiling: 0, aboveMax: 0, atStandard: 0, aboveStandard: 0, belowStandard: 0 };
  for (const r of rows) {
    const s = r.finalStatus as keyof RunCounts | null;
    if (s && (s === "CONFIRMED" || s === "DECLINED" || s === "NO_RESPONSE" || s === "ESCALATED")) c[s]++;
    else c.open++;
    if (r.finalStatus !== "DECLINED" || r.finalReason !== "previously asked not to be emailed") c.ceiling += r.maxFee;
    if (r.finalStatus === "CONFIRMED" && r.agreedFee !== null) {
      c.committed += r.agreedFee;
      if (r.agreedFee > r.maxFee) c.aboveMax++;
      if (r.agreedFee === r.standardFee) c.atStandard++;
      else if (r.agreedFee > r.standardFee) c.aboveStandard++;
      else c.belowStandard++;
    }
  }
  return c;
}

export async function countsForRun(db: Exec, runId: string): Promise<RunCounts> {
  const run = (await db.select({ status: runs.status }).from(runs).where(eq(runs.id, runId)))[0];
  const rows = await db.select().from(invitations).where(eq(invitations.runId, runId)).orderBy(asc(invitations.sheetOrder));
  return computeCounts(rows, run?.status ?? "UNKNOWN");
}
