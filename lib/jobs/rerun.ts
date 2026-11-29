// V3 §6.6 Run it again: rebuild the official roster workbook from a wrapped live campaign — the
// creators you keep, a new posting deadline — and send it through exactly the same path as an upload
// (createRun: same parser, same validation, same guard). Nothing about the old campaign changes.

import { and, asc, eq, inArray } from "drizzle-orm";
import type { DB } from "../db/client";
import { invitations, runCreators, runs } from "../db/schema";
import { book, type Row } from "../evals/files";
import { createRun, type CreateRunResult } from "./createRun";

const C_HEAD: Row = ["creator_id", "name", "email", "niche", "standard_fee", "max_fee"];
const I_HEAD: Row = ["invite_id", "creator_id", "campaign", "deliverables", "post_deadline", "manager_email"];

export type RerunRefusal = { ok: false; status: 404 | 409 | 422; error: string };

export async function rosterForRerun(db: DB, runId: string, opts: { keep: string[]; postDeadline: string; now?: Date }): Promise<{ ok: true; buffer: Buffer; fileName: string; count: number } | RerunRefusal> {
  const run = (await db.select().from(runs).where(eq(runs.id, runId)))[0];
  if (!run) return { ok: false, status: 404, error: "Campaign not found." };
  if (run.mode !== "live") return { ok: false, status: 409, error: "Practice campaigns can't be run again — start a new practice campaign instead." };
  if (run.status !== "COMPLETE") return { ok: false, status: 409, error: "Only a wrapped campaign can be run again." };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(opts.postDeadline)) return { ok: false, status: 422, error: "Choose a posting deadline (YYYY-MM-DD)." };
  const todayIst = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(opts.now ?? new Date());
  if (opts.postDeadline <= todayIst) return { ok: false, status: 422, error: "Choose a posting deadline after today." };
  const keep = new Set(opts.keep);
  const invs = (await db.select().from(invitations).where(eq(invitations.runId, runId)).orderBy(asc(invitations.sheetOrder))).filter((i) => keep.has(i.inviteId));
  if (!invs.length) return { ok: false, status: 422, error: "Tick at least one creator." };
  const rcs = await db.select().from(runCreators).where(and(eq(runCreators.runId, runId), inArray(runCreators.id, [...new Set(invs.map((i) => i.runCreatorId))]))).orderBy(asc(runCreators.sheetRow));
  const creatorsRows: Row[] = rcs.map((c) => [c.creatorId, c.name, c.email, c.niche, c.standardFee, c.maxFee]);
  const inviteRows: Row[] = invs.map((i) => [i.inviteId, i.creatorId, i.campaign, i.deliverables, opts.postDeadline, i.managerEmail]);
  const name = (run.displayName ?? "campaign").replace(/[^\w\- ]+/g, "").trim() || "campaign";
  return { ok: true, buffer: book({ Creators: [C_HEAD, ...creatorsRows], Invitations: [I_HEAD, ...inviteRows] }), fileName: `Run again - ${name}.xlsx`, count: invs.length };
}

export async function rerunCampaign(db: DB, runId: string, opts: { keep: string[]; postDeadline: string; now?: Date }): Promise<CreateRunResult | RerunRefusal> {
  const r = await rosterForRerun(db, runId, opts);
  if (!r.ok) return r;
  return createRun(db, { buffer: new Uint8Array(r.buffer), fileName: r.fileName, mode: "live", now: opts.now });
}
