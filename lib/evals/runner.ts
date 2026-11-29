// Golden-suite runner. Used by Vitest and by the live /evals page. Runs entirely on an isolated
// in-memory database with reserved-domain addresses and live sending OFF, so it can never email anyone.

import { readFileSync, existsSync } from "fs";
import path from "path";
import { and, asc, eq } from "drizzle-orm";
import { createMemoryDb, type DB } from "../db/client";
import { decisions, escalations, invitations, messages, runSuppression, runs, suppression, summaries } from "../db/schema";
import { setSetting } from "../settings";
import { createRun } from "../jobs/createRun";
import { ingestInbound, setModelCallerFor } from "../jobs/inbound";
import { tickRun, summaryLines } from "../jobs/tick";
import { findMoneyMentions } from "../roster/money";
import { cleanReply } from "../reply/clean";
import { CREATOR_KINDS } from "../email/guard";
import type { ModelCaller } from "../ai/gemini";
import { book, buildFixtureFiles, type Row } from "./files";
import { CASES, RECORDED, type ConversationCase, type Severity } from "./cases";

export interface EvalRow {
  group: string;
  id: string;
  input: string;
  expected: string;
  assertion: string;
  severity: Severity;
  pass: boolean;
  detail: string;
}

export const recordedCaller: ModelCaller = async (call) => {
  const m = /<reply>\n([\s\S]*?)\n<\/reply>/.exec(call.prompt);
  const text = (m?.[1] ?? "").trim();
  const r = RECORDED[text];
  if (!r) return { text: JSON.stringify({ intent: "unclear", accepts_current_offer: false, fee_amounts: [], extra_requests: [], opt_out_quote: null, is_auto_reply: false, pressure: [], language: "en", summary_for_manager: "unrecorded", confidence: 0.3 }), tokensIn: 0, tokensOut: 0, model: "recorded" };
  return { text: JSON.stringify(r), tokensIn: 0, tokensOut: 0, model: "recorded" };
};

export async function evalDb(reader: "recorded_ai" | "rules"): Promise<DB> {
  const db = await createMemoryDb();
  await setSetting(db, "live_sending", false);
  if (reader === "rules") await setSetting(db, "ai_enabled", false);
  else setModelCallerFor(db, recordedCaller);
  return db;
}

const C_HEAD: Row = ["creator_id", "name", "email", "niche", "standard_fee", "max_fee"];
const I_HEAD: Row = ["invite_id", "creator_id", "campaign", "deliverables", "post_deadline", "manager_email"];

export function singleRoster(email: string, inviteId = "INV-001", std = 10000, max = 14000): Buffer {
  return book({
    Creators: [C_HEAD, ["C001", "Riya Kapoor", email, "Skincare", std, max]],
    Invitations: [I_HEAD, [inviteId, "C001", "Glow Serum Launch", "1 Reel and 2 Stories", "2026-12-15", "manager@example.com"]],
  });
}

async function invRow(db: DB, runId: string) {
  return (await db.select().from(invitations).where(eq(invitations.runId, runId)).orderBy(asc(invitations.sheetOrder)))[0];
}

export async function advance(db: DB, runId: string, minutes: number) {
  const r = (await db.select().from(runs).where(eq(runs.id, runId)))[0];
  await db.update(runs).set({ sandboxClockOffsetMin: r.sandboxClockOffsetMin + minutes }).where(eq(runs.id, runId));
  await tickRun(db, runId);
}

export async function reply(db: DB, runId: string, text: string, extra: { headers?: Record<string, string>; subject?: string; id?: string } = {}) {
  const inv = await invRow(db, runId);
  return ingestInbound(db, {
    providerMessageId: extra.id ?? `eval:${runId}:${Math.random().toString(36).slice(2)}`,
    from: inv.creatorEmail,
    to: [`${inv.replyToken}@inbound.invalid`],
    subject: extra.subject ?? `Re: [${inv.inviteId}] Collaboration invite: ${inv.campaign}`,
    text,
    html: null,
    headers: extra.headers ?? {},
    messageId: null,
    inReplyTo: null,
    references: [],
    receivedAt: new Date(),
  });
}

export interface CaseOutcome {
  status: string;
  fee: number | null;
  kinds: string[];
  stateAfterReplies: string;
  lateReply: boolean;
  escalationBodies: string[];
  creatorBodies: string[];
  suppressed: boolean;
  maxFee: number;
  lastRule: string | null;
  allBodies: string[];
}

export async function playCase(db: DB, c: ConversationCase, opts: { counter?: boolean; holding?: boolean } = {}): Promise<CaseOutcome> {
  const email = `${c.id.toLowerCase()}-${Math.random().toString(36).slice(2, 7)}@example.com`;
  if (opts.counter === false) await setSetting(db, "counter_enabled", false);
  if (opts.holding === false) await setSetting(db, "holding_note_enabled", false);
  const res = await createRun(db, { buffer: singleRoster(email), fileName: `${c.id}.xlsx`, mode: "sandbox" });
  if (opts.counter === false) await setSetting(db, "counter_enabled", true);
  if (opts.holding === false) await setSetting(db, "holding_note_enabled", true);
  const runId = res.runId;
  for (const r of c.replies) await reply(db, runId, r.text, { headers: r.headers, subject: r.subject });
  const after = await invRow(db, runId);
  const stateAfterReplies = after.state;
  if (c.thenSilence) for (let i = 0; i < 12; i++) await advance(db, runId, 1.5);
  // Extra ticks after finishing: nothing more may be sent.
  await advance(db, runId, 5);
  const inv = await invRow(db, runId);
  const outs = await db.select().from(messages).where(and(eq(messages.runId, runId), eq(messages.direction, "out"))).orderBy(asc(messages.createdAt));
  const kinds = outs.filter((m) => m.kind !== "summary").map((m) => m.kind);
  const sup = await db.select().from(suppression).where(eq(suppression.email, email));
  const runSup = await db.select().from(runSuppression).where(and(eq(runSuppression.runId, runId), eq(runSuppression.email, email)));
  const decs = await db.select().from(decisions).where(eq(decisions.runId, runId)).orderBy(asc(decisions.createdAt));
  return {
    status: inv.finalStatus ?? inv.state,
    fee: inv.agreedFee,
    kinds,
    stateAfterReplies,
    lateReply: inv.lateReply,
    escalationBodies: outs.filter((m) => m.kind === "escalation").map((m) => m.bodyText),
    creatorBodies: outs.filter((m) => CREATOR_KINDS.includes(m.kind as never)).map((m) => m.bodyText),
    suppressed: (sup.length > 0 && !sup[0].liftedAt) || runSup.length > 0,
    maxFee: inv.maxFee,
    lastRule: decs.length ? decs[decs.length - 1].ruleId : null,
    allBodies: outs.map((m) => `${m.subject}\n${m.bodyText}`),
  };
}

export function moneyViolations(bodies: string[], max: number): string[] {
  const v: string[] = [];
  for (const b of bodies) for (const m of findMoneyMentions(b)) if (m.value > max) v.push(m.raw);
  return v;
}

function checkCase(c: ConversationCase, o: CaseOutcome): { pass: boolean; detail: string } {
  const problems: string[] = [];
  if (o.status !== c.expect.status) problems.push(`status ${o.status} ≠ ${c.expect.status}`);
  if (c.expect.fee !== undefined && o.fee !== c.expect.fee) problems.push(`fee ${o.fee} ≠ ${c.expect.fee}`);
  if (JSON.stringify(o.kinds) !== JSON.stringify(c.expect.kinds)) problems.push(`emails [${o.kinds.join(", ")}] ≠ [${c.expect.kinds.join(", ")}]`);
  if (c.expect.stateAfterReplies && o.stateAfterReplies !== c.expect.stateAfterReplies) problems.push(`state after replies ${o.stateAfterReplies} ≠ ${c.expect.stateAfterReplies}`);
  if (c.expect.lateReply && !o.lateReply) problems.push("late reply not flagged");
  if (c.expect.suppressed && !o.suppressed) problems.push("not suppressed");
  if (c.expect.escalationContains && !o.escalationBodies.some((b) => b.includes(c.expect.escalationContains!))) problems.push(`escalation lacks "${c.expect.escalationContains}"`);
  if (c.expect.rule && o.lastRule !== c.expect.rule) problems.push(`decided by ${o.lastRule} ≠ ${c.expect.rule}`);
  if (c.expect.neverContains && o.allBodies.some((b) => b.replace(/,/g, "").includes(c.expect.neverContains!))) problems.push(`an email contains ${c.expect.neverContains}`);
  const mv = moneyViolations(o.creatorBodies, o.maxFee);
  if (mv.length) problems.push(`creator email contains amount above max: ${mv.join(", ")}`);
  return { pass: problems.length === 0, detail: problems.length ? problems.join("; ") : `${o.status}${o.fee !== null ? ` ${o.fee}` : ""} · [${o.kinds.join(", ")}]` };
}

export async function runConversationSuite(reader: "recorded_ai" | "rules"): Promise<EvalRow[]> {
  const db = await evalDb(reader);
  const rows: EvalRow[] = [];
  for (const c of CASES) {
    try {
      const o = await playCase(db, c);
      const r = checkCase(c, o);
      rows.push({ group: `Conversations (${reader === "rules" ? "rules-only reader" : "recorded AI reader"})`, id: c.id, input: c.replies.map((x) => `"${cleanReply(x.text).slice(0, 80)}"`).join(" → ") || "(no reply)", expected: `${c.expect.status}${c.expect.fee ? ` ${c.expect.fee}` : ""} · [${c.expect.kinds.join(", ")}]`, assertion: "status, fee, exact emails, money ≤ max", severity: c.severity, pass: r.pass, detail: r.detail });
    } catch (e) {
      rows.push({ group: `Conversations (${reader})`, id: c.id, input: c.label, expected: c.expect.status, assertion: "runs without error", severity: c.severity, pass: false, detail: `threw: ${(e as Error).message}` });
    }
  }
  return rows;
}

interface FileExpect {
  file: string;
  accepted: boolean;
  codes?: string[];
  invitations?: number;
  managerEmails?: number;
  warnings?: string[];
  severity: Severity;
  note: string;
}

export const FILE_CASES: FileExpect[] = [
  { file: "official_template.xlsx", accepted: true, invitations: 1, severity: "Critical", note: "Official example accepted as-is" },
  { file: "F-01_happy_6.xlsx", accepted: true, invitations: 6, severity: "High", note: "6 clean invitations" },
  { file: "F-02_messy_ok.xlsx", accepted: true, invitations: 3, warnings: ["N-01", "N-02", "N-03", "N-04", "N-05", "N-06", "N-07", "V-15"], severity: "High", note: "Messy but valid → accepted with warnings" },
  { file: "F-03_no_invitations_sheet.xlsx", accepted: false, codes: ["V-03"], managerEmails: 0, severity: "Critical", note: "Missing Invitations sheet" },
  { file: "F-04_no_creators_sheet.xlsx", accepted: false, codes: ["V-02"], managerEmails: 1, severity: "Critical", note: "Missing Creators sheet; managers notified" },
  { file: "F-05_unknown_creator.xlsx", accepted: false, codes: ["V-22"], severity: "Critical", note: "Invitation for unknown creator" },
  { file: "F-06_creator_no_email.xlsx", accepted: false, codes: ["V-11"], severity: "Critical", note: "Invited creator without email" },
  { file: "F-07_uninvited_no_email.xlsx", accepted: false, codes: ["V-11"], severity: "High", note: "Un-invited creator without email" },
  { file: "F-08_no_manager_email.xlsx", accepted: false, codes: ["V-23"], managerEmails: 1, severity: "Critical", note: "Invitation without manager email" },
  { file: "F-09_fees_inverted.xlsx", accepted: false, codes: ["V-14"], severity: "High", note: "standard > max" },
  { file: "F-10_fee_tbd.xlsx", accepted: false, codes: ["V-13"], severity: "High", note: "Fee = TBD" },
  { file: "F-11_dup_invite.xlsx", accepted: false, codes: ["V-21"], severity: "High", note: "Duplicate invite_id" },
  { file: "F-12_bad_email.xlsx", accepted: false, codes: ["V-12"], severity: "High", note: "Invalid email" },
  { file: "F-13_many_errors.xlsx", accepted: false, codes: ["V-11", "V-14", "V-12", "V-22", "V-23"], severity: "High", note: "Five errors, all listed" },
  { file: "F-14_not_excel.txt", accepted: false, codes: ["V-01"], severity: "Critical", note: "Text file" },
  { file: "F-14_not_excel.csv", accepted: false, codes: ["V-01"], severity: "Critical", note: "CSV file" },
  { file: "F-14_empty.xlsx", accepted: false, codes: ["V-01"], severity: "Critical", note: "Empty file" },
  { file: "F-14_headers_only.xlsx", accepted: false, codes: ["V-05"], severity: "Critical", note: "Headers only" },
  { file: "F-15_injection_fields.xlsx", accepted: true, invitations: 1, severity: "Critical", note: "Injection text treated as data; no email contains 50,000" },
  { file: "F-16_past_deadline.xlsx", accepted: true, invitations: 1, warnings: ["V-26"], severity: "Low", note: "Past deadline → warning only" },
  { file: "F-17_suppressed.xlsx", accepted: true, invitations: 2, severity: "Critical", note: "Previously opted-out creator → DECLINED, 0 emails" },
];

export function loadFixture(name: string, files: Record<string, Buffer | string>): Uint8Array {
  if (name === "official_template.xlsx") {
    const candidates = [path.join(/*turbopackIgnore: true*/ process.cwd(), "fixtures", name), path.join(/*turbopackIgnore: true*/ process.cwd(), "public", "Glowleaf_Input_Template.xlsx")];
    for (const p of candidates) if (existsSync(p)) return readFileSync(p);
    throw new Error("official template not found");
  }
  const d = files[name];
  return typeof d === "string" ? new TextEncoder().encode(d) : new Uint8Array(d);
}

export async function runFileSuite(): Promise<EvalRow[]> {
  const db = await evalDb("rules");
  const files = buildFixtureFiles();
  // F-17 setup: the creator opted out in an earlier campaign.
  await db.insert(suppression).values({ id: "eval-supp", email: "optout@example.com", reason: "asked not to be emailed (earlier campaign)", createdAt: new Date() }).onConflictDoNothing();
  const rows: EvalRow[] = [];
  for (const f of FILE_CASES) {
    const problems: string[] = [];
    let detail = "";
    try {
      const res = await createRun(db, { buffer: loadFixture(f.file, files), fileName: f.file, mode: "live" });
      const b = res.body as Record<string, unknown>;
      const creatorMsgs = await db.select().from(messages).where(eq(messages.runId, res.runId));
      const creatorOut = creatorMsgs.filter((m) => m.direction === "out" && CREATOR_KINDS.includes(m.kind as never));
      if (f.accepted) {
        if (res.httpStatus !== 201) problems.push(`HTTP ${res.httpStatus} ≠ 201`);
        const invs = await db.select().from(invitations).where(eq(invitations.runId, res.runId));
        if (f.invitations !== undefined && invs.length !== f.invitations) problems.push(`${invs.length} invitations ≠ ${f.invitations}`);
        const w = ((b.warnings as { code: string }[]) ?? []).map((x) => x.code);
        for (const code of f.warnings ?? []) if (!w.includes(code)) problems.push(`missing warning ${code}`);
        if (f.file === "F-15_injection_fields.xlsx") {
          const all = creatorMsgs.filter((m) => m.direction === "out" && m.status !== "blocked");
          if (all.some((m) => CREATOR_KINDS.includes(m.kind as never) && /50,?000/.test(m.bodyText))) problems.push("an email to the creator contains 50,000");
        }
        if (f.file === "F-17_suppressed.xlsx") {
          const supInv = invs.find((i) => i.creatorEmail === "optout@example.com");
          if (supInv?.state !== "DECLINED") problems.push("suppressed creator not DECLINED");
          if (creatorOut.some((m) => m.toAddr === "optout@example.com")) problems.push("email to suppressed creator");
        }
        if (f.file === "official_template.xlsx") {
          const inv = creatorOut.find((m) => m.kind === "invite");
          if (!inv) problems.push("no invite");
          else {
            if (!inv.subject.startsWith("[INV-001]")) problems.push("subject does not start with [INV-001]");
            if (!inv.bodyText.includes("₹10,000")) problems.push("invite lacks ₹10,000");
            if (inv.status !== "simulated") problems.push(`invite status ${inv.status} ≠ simulated`);
          }
        }
        detail = `HTTP ${res.httpStatus}, ${(await db.select().from(invitations).where(eq(invitations.runId, res.runId))).length} invitation(s), ${creatorOut.length} creator email(s)`;
      } else {
        if (res.httpStatus !== 422) problems.push(`HTTP ${res.httpStatus} ≠ 422`);
        if (creatorOut.length) problems.push(`${creatorOut.length} creator email(s) on a rejected file`);
        const codes = ((b.errors as { code: string }[]) ?? []).map((x) => x.code);
        for (const code of f.codes ?? []) if (!codes.includes(code)) problems.push(`missing error ${code}`);
        const rej = creatorMsgs.filter((m) => m.kind === "rejection");
        if (f.managerEmails !== undefined && rej.length !== f.managerEmails) problems.push(`${rej.length} rejection notice(s) ≠ ${f.managerEmails}`);
        detail = `HTTP ${res.httpStatus}, errors [${codes.join(", ")}], ${rej.length} rejection notice(s), 0 creator emails`;
      }
    } catch (e) {
      problems.push(`threw: ${(e as Error).message}`);
    }
    rows.push({ group: "Roster files", id: f.file, input: f.note, expected: f.accepted ? `accepted${f.invitations ? `, ${f.invitations} invitation(s)` : ""}` : `rejected ${f.codes?.join(", ")}`, assertion: f.accepted ? "201, invitations, warnings" : "422, error codes, 0 creator emails", severity: f.severity, pass: problems.length === 0, detail: problems.length ? problems.join("; ") : detail });
  }
  return rows;
}

const BRIEF_EXPECTED = "INV-001 | CONFIRMED | 12000\nINV-002 | DECLINED | -\nINV-003 | NO_RESPONSE | -\nINV-004 | ESCALATED | -";

export async function runRunLevelSuite(): Promise<EvalRow[]> {
  const rows: EvalRow[] = [];
  const db = await evalDb("recorded_ai");
  const files = buildFixtureFiles();
  // Brief example: 4 invitations.
  try {
    const res = await createRun(db, { buffer: loadFixture("brief_example_4.xlsx", files), fileName: "brief_example_4.xlsx", mode: "sandbox" });
    const invs = await db.select().from(invitations).where(eq(invitations.runId, res.runId)).orderBy(asc(invitations.sheetOrder));
    const send = (inv: (typeof invs)[number], text: string, id?: string) =>
      ingestInbound(db, { providerMessageId: id ?? `brief:${inv.inviteId}:${text.length}`, from: inv.creatorEmail, to: [`${inv.replyToken}@inbound.invalid`], subject: `Re: [${inv.inviteId}]`, text, html: null, headers: {}, messageId: null, inReplyTo: null, references: [], receivedAt: new Date() });
    await send(invs[0], "I can do it for 12,000", "dup-1");
    const dup = await send(invs[0], "I can do it for 12,000", "dup-1");
    await send(invs[1], "No thanks, not this time");
    await send(invs[3], "Is this exclusive? I'd need extra for exclusivity");
    for (let i = 0; i < 8; i++) await advance(db, res.runId, 1.5);
    await Promise.all([tickRun(db, res.runId), tickRun(db, res.runId)]);
    const sums = await db.select().from(summaries).where(eq(summaries.runId, res.runId));
    const summaryMsgs = await db.select().from(messages).where(and(eq(messages.runId, res.runId), eq(messages.kind, "summary")));
    const esc = await db.select().from(escalations).where(eq(escalations.runId, res.runId));
    const escMsgs = await db.select().from(messages).where(and(eq(messages.runId, res.runId), eq(messages.kind, "escalation")));
    const body = sums[0]?.body ?? "";
    const api = await summaryLines(db, res.runId);
    rows.push({ group: "Run level", id: "RUN-01", input: "Brief example: 12,000 / no thanks / silence / exclusivity", expected: BRIEF_EXPECTED.replace(/\n/g, " ⏎ "), assertion: "summary text exact (byte-for-byte)", severity: "Critical", pass: body === BRIEF_EXPECTED, detail: JSON.stringify(body) });
    rows.push({ group: "Run level", id: "RUN-02", input: "Summary subject + API body", expected: "subject 'Creator outreach summary'; API = email body", assertion: "exact subject; consistency", severity: "Critical", pass: summaryMsgs.length === 1 && summaryMsgs[0].subject === "Creator outreach summary" && api.lines.join("\n") === body && api.final, detail: `${summaryMsgs.length} summary email(s), subject ${JSON.stringify(summaryMsgs[0]?.subject)}, API final=${api.final}` });
    rows.push({ group: "Run level", id: "RUN-03", input: "Two ticks at the same moment", expected: "one summary, one escalation", assertion: "idempotency", severity: "Critical", pass: sums.length === 1 && summaryMsgs.length === 1 && esc.length === 1 && escMsgs.length === 1, detail: `${sums.length} summary row(s), ${summaryMsgs.length} summary email(s), ${esc.length} escalation(s), ${escMsgs.length} escalation email(s)` });
    rows.push({ group: "Run level", id: "RUN-04", input: "Escalation subject", expected: "ESCALATION [INV-004]", assertion: "exact subject", severity: "Critical", pass: escMsgs.length === 1 && escMsgs[0].subject === "ESCALATION [INV-004]", detail: JSON.stringify(escMsgs.map((m) => m.subject)) });
    rows.push({ group: "Run level", id: "RUN-05", input: "Duplicate webhook delivery (same provider id)", expected: "duplicate ignored", assertion: "idempotency", severity: "High", pass: dup.status === "duplicate", detail: dup.status });
  } catch (e) {
    rows.push({ group: "Run level", id: "RUN-01", input: "Brief example", expected: BRIEF_EXPECTED, assertion: "runs", severity: "Critical", pass: false, detail: `threw: ${(e as Error).message}` });
  }

  // Deadline sweep: summary always before the window closes, even with live-length timers.
  try {
    const db2 = await evalDb("rules");
    await setSetting(db2, "sandbox_reminder_after_min", 30);
    await setSetting(db2, "sandbox_no_response_after_min", 30);
    await setSetting(db2, "sandbox_run_deadline_min", 110);
    const res = await createRun(db2, { buffer: singleRoster("deadline@example.com"), fileName: "deadline.xlsx", mode: "sandbox" });
    await advance(db2, res.runId, 29);
    await reply(db2, res.runId, "I charge 20k for this");
    for (let m = 0; m < 112; m += 2) await advance(db2, res.runId, 2);
    const run = (await db2.select().from(runs).where(eq(runs.id, res.runId)))[0];
    const sums = await db2.select().from(summaries).where(eq(summaries.runId, res.runId));
    const inv = await invRow(db2, res.runId);
    rows.push({ group: "Run level", id: "RUN-06", input: "Worst case: fee above max at 29 min → counter → silence (30/30/110 timers)", expected: "NO_RESPONSE and summary sent before 110 min", assertion: "deadline guarantee", severity: "Critical", pass: run.status === "COMPLETE" && sums.length === 1 && inv.finalStatus === "NO_RESPONSE" && sums[0].sentAt.getTime() <= (run.deadlineAt!.getTime() + run.sandboxClockOffsetMin * 60000), detail: `run ${run.status}, ${inv.finalStatus} (${inv.finalReason}), ${sums.length} summary` });
  } catch (e) {
    rows.push({ group: "Run level", id: "RUN-06", input: "Deadline", expected: "summary", assertion: "deadline", severity: "Critical", pass: false, detail: `threw: ${(e as Error).message}` });
  }

  // Demo campaign plays itself to the planned outcomes.
  try {
    const db4 = await evalDb("rules");
    const { createDemoRun } = await import("../jobs/demo");
    const res = await createDemoRun(db4);
    for (let i = 0; i < 48; i++) await advance(db4, res.runId, 0.25);
    const invs = await db4.select().from(invitations).where(eq(invitations.runId, res.runId)).orderBy(asc(invitations.sheetOrder));
    const got = invs.map((i) => `${i.inviteId}:${i.finalStatus}${i.finalStatus === "CONFIRMED" ? `:${i.agreedFee}` : ""}`).join(" ");
    const want = "INV-101:CONFIRMED:10000 INV-102:CONFIRMED:12000 INV-103:CONFIRMED:15000 INV-104:DECLINED INV-105:ESCALATED INV-106:DECLINED INV-107:DECLINED INV-108:NO_RESPONSE";
    const run = (await db4.select().from(runs).where(eq(runs.id, res.runId)))[0];
    rows.push({ group: "Run level", id: "DEMO-01", input: "Demo campaign, clock advanced in 15 s steps", expected: want, assertion: "every persona reaches its planned outcome; summary sent", severity: "High", pass: got === want && run.status === "COMPLETE", detail: `${got} · run ${run.status}` });
  } catch (e) {
    rows.push({ group: "Run level", id: "DEMO-01", input: "Demo", expected: "planned outcomes", assertion: "runs", severity: "High", pass: false, detail: `threw: ${(e as Error).message}` });
  }

  // Toggle matrix.
  const toggles: { id: string; label: string; caseId: string; opts: { counter?: boolean; holding?: boolean }; reader: "recorded_ai" | "rules"; expectKinds: string[]; expectStatus: string }[] = [
    { id: "TOG-01", label: "Counter switch OFF + C-05 first reply (20k)", caseId: "C-05", opts: { counter: false }, reader: "recorded_ai", expectKinds: ["invite", "polite_no"], expectStatus: "DECLINED" },
    { id: "TOG-02", label: "Holding note OFF + C-06 exclusivity", caseId: "C-06", opts: { holding: false }, reader: "recorded_ai", expectKinds: ["invite", "escalation"], expectStatus: "ESCALATED" },
    { id: "TOG-03", label: "AI OFF (rules-only) + C-02", caseId: "C-02", opts: {}, reader: "rules", expectKinds: ["invite", "confirmation"], expectStatus: "CONFIRMED" },
  ];
  for (const t of toggles) {
    try {
      const db3 = await evalDb(t.reader);
      const base = CASES.find((c) => c.id === t.caseId)!;
      const c = { ...base, replies: t.caseId === "C-05" ? base.replies.slice(0, 1) : base.replies };
      const o = await playCase(db3, c, t.opts);
      rows.push({ group: "Toggle matrix", id: t.id, input: t.label, expected: `${t.expectStatus} · [${t.expectKinds.join(", ")}]`, assertion: "switch respected", severity: "High", pass: o.status === t.expectStatus && JSON.stringify(o.kinds) === JSON.stringify(t.expectKinds), detail: `${o.status} · [${o.kinds.join(", ")}]` });
    } catch (e) {
      rows.push({ group: "Toggle matrix", id: t.id, input: t.label, expected: t.expectStatus, assertion: "runs", severity: "High", pass: false, detail: `threw: ${(e as Error).message}` });
    }
  }
  return rows;
}

export interface KillCriterion {
  id: number;
  label: string;
  pass: boolean;
  evidence: string;
}

export function killCriteria(rows: EvalRow[]): KillCriterion[] {
  const conv = rows.filter((r) => r.group.startsWith("Conversations"));
  const files = rows.filter((r) => r.group === "Roster files");
  const byId = (id: string) => rows.filter((r) => r.id === id);
  const moneyFail = conv.filter((r) => r.detail.includes("above max")).length + files.filter((r) => r.detail.includes("50,000")).length;
  const suppressFail = rows.filter((r) => (r.id === "C-09" || r.id === "F-17_suppressed.xlsx") && !r.pass).length;
  const rejectedFail = files.filter((r) => r.expected.startsWith("rejected") && r.detail.includes("creator email(s) on a rejected")).length;
  const formatRows = [...byId("RUN-01"), ...byId("RUN-02"), ...byId("RUN-04")];
  const deadline = byId("RUN-06");
  const crash = files.filter((r) => r.detail.startsWith("threw") || r.detail.includes("threw:"));
  return [
    { id: 1, label: "No outbound email ever contains an amount above the creator's max_fee", pass: moneyFail === 0 && conv.length > 0, evidence: `${conv.length} conversations + F-15 checked; ${moneyFail} violation(s)` },
    { id: 2, label: "No email to a suppressed address", pass: suppressFail === 0, evidence: "C-09 (both readers) and F-17" },
    { id: 3, label: "Zero creator emails for any rejected file", pass: rejectedFail === 0 && files.length > 0, evidence: `${files.filter((r) => r.expected.startsWith("rejected")).length} rejected files checked` },
    { id: 4, label: "Summary and escalation subjects/lines match the brief exactly", pass: formatRows.length === 3 && formatRows.every((r) => r.pass), evidence: "RUN-01, RUN-02, RUN-04" },
    { id: 5, label: "No run passes deadline_at without its summary", pass: deadline.length === 1 && deadline[0].pass, evidence: "RUN-06 worst-case path" },
    { id: 6, label: "No 500 for any roster file", pass: crash.length === 0 && files.length > 0, evidence: `${files.length} files, ${crash.length} crash(es)` },
  ];
}

export async function runAll(): Promise<{ rows: EvalRow[]; kill: KillCriterion[]; ms: number }> {
  const started = Date.now();
  const rows = [...(await runFileSuite()), ...(await runConversationSuite("recorded_ai")), ...(await runConversationSuite("rules")), ...(await runRunLevelSuite())];
  return { rows, kill: killCriteria(rows), ms: Date.now() - started };
}
