// V5 Part A: every stored reply gets exactly one answer — store first, read later, one claim, one decision,
// stuck replies recovered, slow AI never leaves a reply unanswered.

import { describe, expect, it } from "vitest";
import { and, eq, inArray, ne } from "drizzle-orm";
import { createMemoryDb, type DB } from "@/lib/db/client";
import { decisions, invitations, messages, replyReadings } from "@/lib/db/schema";
import { createRun } from "@/lib/jobs/createRun";
import { ingestInbound, processReply, readMessage, setAiTimeoutFor, setModelCallerFor, SLOW_AI_NOTE } from "@/lib/jobs/inbound";
import { ingestPolled, runTick } from "@/lib/jobs/tick";
import { getHealth } from "@/lib/health";
import { newId } from "@/lib/ids";
import { book } from "@/lib/evals/files";
import { maybeSendSummaries, tickRun } from "@/lib/jobs/tick";
import { runGuard } from "@/lib/email/guard";
import { runs, summaries, suppression, runSuppression } from "@/lib/db/schema";
import type { ModelCaller } from "@/lib/ai/gemini";
import type { Reading } from "@/lib/reply/types";
import type { InboundEmail } from "@/lib/email/transport";

const reading = (over: Partial<Reading>): Reading => ({
  intent: "unclear",
  accepts_current_offer: false,
  fee_amounts: [],
  extra_requests: [],
  opt_out_quote: null,
  is_auto_reply: false,
  pressure: [],
  language: "en",
  summary_for_manager: "test reading",
  confidence: 0.9,
  ...over,
});

/** A fake model: reads by the start of the reply, optionally slow or hanging. Counts calls. */
function fakeModel(opts: { delayMs?: number; hang?: boolean } = {}) {
  const state = { calls: 0 };
  const caller: ModelCaller = async (call) => {
    state.calls++;
    if (opts.hang) await new Promise(() => undefined);
    if (opts.delayMs) await new Promise((r) => setTimeout(r, opts.delayMs));
    const text = (/<reply>\n([\s\S]*?)\n<\/reply>/.exec(call.prompt)?.[1] ?? "").trim();
    let r: Reading;
    if (text.startsWith("Yes")) r = reading({ intent: "accept", accepts_current_offer: true });
    else if (text.startsWith("No thanks")) r = reading({ intent: "decline" });
    else if (text.startsWith("Can we add exclusivity")) r = reading({ intent: "question", extra_requests: [{ type: "exclusivity", quote: "exclusivity" }] });
    else if (text.startsWith("Actually, could we make it 13,000")) r = reading({ intent: "counter", fee_amounts: [{ value: 13000, quote: "13,000", firm: true }] });
    else if (text.startsWith("Need 15k")) r = reading({ intent: "counter", fee_amounts: [{ value: 15000, quote: "15k", firm: true }], pressure: ["audience_size"] });
    else r = reading({});
    return { text: JSON.stringify(r), tokensIn: 10, tokensOut: 10, model: "fake" };
  };
  return { caller, state };
}

const C_HEAD = ["creator_id", "name", "email", "niche", "standard_fee", "max_fee"];
const I_HEAD = ["invite_id", "creator_id", "campaign", "deliverables", "post_deadline", "manager_email"];

async function setup(n: number, model: ModelCaller, timeoutMs?: number, mode: "live" | "sandbox" = "live"): Promise<{ db: DB; runId: string }> {
  const db = await createMemoryDb();
  setModelCallerFor(db, model);
  if (timeoutMs) setAiTimeoutFor(db, timeoutMs);
  const creators = Array.from({ length: n }, (_, i) => [`C00${i + 1}`, `Creator ${i + 1}`, `creator${i + 1}@example.com`, "Skincare", 10000, 14000]);
  const invites = Array.from({ length: n }, (_, i) => [`INV-50${i + 1}`, `C00${i + 1}`, "Glow Serum Launch", "1 Reel and 2 Stories", "2026-12-20", "manager@example.com"]);
  const buf = book({ Creators: [C_HEAD, ...creators], Invitations: [I_HEAD, ...invites] });
  const res = await createRun(db, { buffer: new Uint8Array(buf), fileName: "v5.xlsx", mode });
  return { db, runId: res.runId };
}

async function inv(db: DB, runId: string, inviteId: string) {
  return (await db.select().from(invitations).where(and(eq(invitations.runId, runId), eq(invitations.inviteId, inviteId))))[0];
}

function email(i: { inviteId: string; creatorEmail: string; replyToken: string; campaign: string }, text: string, uid = 1): InboundEmail & { uid: number } {
  return {
    uid,
    providerMessageId: `gmail:<${newId()}@example.com>`,
    from: i.creatorEmail,
    to: [`${i.replyToken}@inbound.invalid`],
    subject: `Re: [${i.inviteId}] Collaboration invite: ${i.campaign}`,
    text,
    html: null,
    headers: {},
    messageId: null,
    inReplyTo: null,
    references: [],
    receivedAt: new Date(),
  };
}

/** Creator emails after the invite (our answers). */
async function answers(db: DB, invitationId: string) {
  return db.select().from(messages).where(and(eq(messages.invitationId, invitationId), eq(messages.direction, "out"), ne(messages.kind, "invite"), ne(messages.kind, "escalation")));
}

async function decisionsFor(db: DB, messageId: string) {
  return db.select().from(decisions).where(eq(decisions.messageId, messageId));
}

describe("V5 A: every stored reply gets exactly one answer", () => {
  it("A5/A4: a hanging AI times out, the reply is queued, retried next tick, and after 3 attempts the rules reader answers — once", async () => {
    const m = fakeModel({ hang: true });
    const { db, runId } = await setup(1, m.caller, 150);
    const i = await inv(db, runId, "INV-501");
    const r = await ingestInbound(db, email(i, "Yes, happy to do it!"), { defer: true });
    expect(r.status).toBe("to_read");
    const status = async () => (await db.select().from(messages).where(eq(messages.id, r.messageId!)))[0];

    await runTick(db, { source: "test", readAiBudgetMs: 3000 });
    expect((await status()).status).toBe("queued_for_ai");
    expect((await status()).readAttempts).toBe(1);
    await runTick(db, { source: "test", readAiBudgetMs: 3000 });
    expect((await status()).status).toBe("queued_for_ai");
    expect(await answers(db, i.id)).toHaveLength(0);
    await runTick(db, { source: "test", readAiBudgetMs: 3000 });
    expect((await status()).status).toBe("processed");
    expect(m.state.calls).toBe(3);

    const rd = (await db.select().from(replyReadings).where(eq(replyReadings.messageId, r.messageId!)))[0];
    expect(rd.reader).toBe("rules_fallback");
    expect((rd.rawOutput as { note: string }).note).toBe(SLOW_AI_NOTE);
    const out = await answers(db, i.id);
    expect(out).toHaveLength(1);
    expect(out[0].kind).toBe("confirmation");
    expect((await inv(db, runId, "INV-501")).state).toBe("CONFIRMED");

    await runTick(db, { source: "test", readAiBudgetMs: 3000 });
    expect(await answers(db, i.id)).toHaveLength(1);
    expect(await decisionsFor(db, r.messageId!)).toHaveLength(1);
  });

  it("A3: two processReply calls on the same message at once → 1 decision row, 1 outbound email", async () => {
    const m = fakeModel({ delayMs: 20 });
    const { db, runId } = await setup(1, m.caller);
    const i = await inv(db, runId, "INV-501");
    const r = await ingestInbound(db, email(i, "Yes, happy to do it!"), { defer: true });
    const both = await Promise.all([processReply(db, r.messageId!), processReply(db, r.messageId!)]);
    expect(both.every((s) => s === "processed")).toBe(true);
    expect(await decisionsFor(db, r.messageId!)).toHaveLength(1);
    expect(await answers(db, i.id)).toHaveLength(1);
    expect(await db.select().from(replyReadings).where(eq(replyReadings.messageId, r.messageId!))).toHaveLength(1);
  });

  it("A3: the database itself refuses a second decision for the same inbound message", async () => {
    const { db, runId } = await setup(1, fakeModel().caller);
    const i = await inv(db, runId, "INV-501");
    const row = { runId, invitationId: i.id, ruleId: "R-06", fromState: "INVITED", toState: "CONFIRMED", explanation: "x", actor: "system", messageId: "msg-1", createdAt: new Date() };
    await db.insert(decisions).values({ id: newId(), ...row });
    await expect(db.insert(decisions).values({ id: newId(), ...row })).rejects.toThrow();
    // Timer and manager decisions (no message) are unaffected.
    await db.insert(decisions).values({ id: newId(), ...row, messageId: null });
    await db.insert(decisions).values({ id: newId(), ...row, messageId: null });
  });

  it("A4: a reply stuck in 'reading' for 4 minutes is recovered and answered once; a 3-hour-old stuck reply is skipped with no email", async () => {
    const { db, runId } = await setup(3, fakeModel().caller);
    const a = await inv(db, runId, "INV-501");
    const b = await inv(db, runId, "INV-502");
    const c = await inv(db, runId, "INV-503");
    const ra = await ingestInbound(db, email(a, "Yes, happy to do it!"), { defer: true });
    const rb = await ingestInbound(db, email(b, "Yes, happy to do it!!"), { defer: true });
    const rc = await ingestInbound(db, email(c, "Yes, happy to do it!!!"), { defer: true });
    // a: a worker claimed it 4 minutes ago and died mid-call.
    await db.update(messages).set({ status: "reading", readingStartedAt: new Date(Date.now() - 4 * 60000), readAttempts: 1 }).where(eq(messages.id, ra.messageId!));
    // b: the V4 bug — stored as `received` and never read, 3 hours ago.
    await db.update(messages).set({ status: "received", createdAt: new Date(Date.now() - 3 * 3600000) }).where(eq(messages.id, rb.messageId!));
    // c: stored as `received` 10 minutes ago (inside the rescue window).
    await db.update(messages).set({ status: "received", createdAt: new Date(Date.now() - 10 * 60000) }).where(eq(messages.id, rc.messageId!));

    const before = await getHealth(db);
    expect(before.repliesWaiting).toBe(3);
    expect(before.repliesWaitingSlow).toBe(true);

    const t = await runTick(db, { source: "test" });
    expect(t.recovered).toBe(2);
    expect(t.skippedStale).toBe(1);
    const st = async (id: string) => (await db.select().from(messages).where(eq(messages.id, id)))[0].status;
    expect(await st(ra.messageId!)).toBe("processed");
    expect(await st(rc.messageId!)).toBe("processed");
    expect(await st(rb.messageId!)).toBe("skipped_stale");
    expect(await answers(db, a.id)).toHaveLength(1);
    expect(await answers(db, c.id)).toHaveLength(1);
    expect(await answers(db, b.id)).toHaveLength(0);
    expect((await inv(db, runId, "INV-502")).state).toBe("INVITED");

    await runTick(db, { source: "test" });
    expect(await answers(db, a.id)).toHaveLength(1);
    expect(await decisionsFor(db, ra.messageId!)).toHaveLength(1);
    expect((await getHealth(db)).repliesWaiting).toBe(0);
  });

  it("A1/A2: a poll of 5 matched emails with slow AI: no AI in the poll, all 5 marked seen, all answered within 3 ticks, no duplicates (3 read at once)", async () => {
    const m = fakeModel({ delayMs: 300 });
    const { db, runId } = await setup(5, m.caller, 1000);
    const rows = await Promise.all([1, 2, 3, 4, 5].map((k) => inv(db, runId, `INV-50${k}`)));
    const seen: number[] = [];
    const n = await ingestPolled(
      db,
      rows.map((r, k) => email(r, `Yes, happy to do it! #${k + 1}`, 100 + k)),
      async (uids) => void seen.push(...uids),
    );
    expect(n).toBe(5);
    expect(m.state.calls).toBe(0); // the poll never calls the AI
    expect(seen).toEqual([100, 101, 102, 103, 104]);
    const waiting = await db.select().from(messages).where(and(eq(messages.direction, "in"), eq(messages.status, "to_read")));
    expect(waiting).toHaveLength(5);

    let ticks = 0;
    for (; ticks < 3; ticks++) {
      const t = await runTick(db, { source: "test", readBudgetMs: 250 });
      expect(t.read).toBeLessThan(5); // the time budget leaves some for the next tick
      const left = await db.select().from(messages).where(and(eq(messages.direction, "in"), inArray(messages.status, ["to_read", "queued_for_ai", "reading"])));
      if (left.length === 0) break;
    }
    expect(ticks).toBeLessThan(3);
    for (const r of rows) {
      const out = await answers(db, r.id);
      expect(out).toHaveLength(1);
      expect(out[0].kind).toBe("confirmation");
    }
    expect(m.state.calls).toBe(5);
  });

  it("D68: two replies from the same creator in one tick are read one per tick, in the order they arrived", async () => {
    const m = fakeModel({ delayMs: 50 });
    const { db, runId } = await setup(1, m.caller);
    const i = await inv(db, runId, "INV-501");
    const first = await ingestInbound(db, { ...email(i, "Need 15k for this, I have 300k followers."), receivedAt: new Date(Date.now() - 1000) }, { defer: true });
    const second = await ingestInbound(db, email(i, "Yes, happy to do it!"), { defer: true });
    await runTick(db, { source: "test" });
    const st = async (id: string) => (await db.select().from(messages).where(eq(messages.id, id)))[0].status;
    expect(await st(first.messageId!)).toBe("processed");
    expect(await st(second.messageId!)).toBe("to_read");
    expect((await inv(db, runId, "INV-501")).state).toBe("COUNTERED");
    await runTick(db, { source: "test" });
    expect(await st(second.messageId!)).toBe("processed");
    expect((await inv(db, runId, "INV-501")).state).toBe("CONFIRMED");
    expect((await answers(db, i.id)).map((o) => o.kind)).toEqual(["counter", "confirmation"]);
  });

  it("A3: 'Need 15k' raced by two workers → COUNTERED, exactly one counter email, no polite no", async () => {
    const m = fakeModel({ delayMs: 30 });
    const { db, runId } = await setup(2, m.caller);
    const a = await inv(db, runId, "INV-501");
    const ra = await ingestInbound(db, email(a, "Need 15k for this, I have 300k followers."), { defer: true });
    await Promise.all([runTick(db, { source: "cron-job.org" }), runTick(db, { source: "qstash" }), readMessage(db, ra.messageId!)]);
    expect((await inv(db, runId, "INV-501")).state).toBe("COUNTERED");
    let out = await answers(db, a.id);
    expect(out.map((o) => o.kind)).toEqual(["counter"]);

    // Same race, bypassing the claim: the message lock alone keeps it to one decision.
    const b = await inv(db, runId, "INV-502");
    const rb = await ingestInbound(db, email(b, "Need 15k for this, I have 300k followers. "), { defer: true });
    await Promise.all([processReply(db, rb.messageId!), processReply(db, rb.messageId!)]);
    expect((await inv(db, runId, "INV-502")).state).toBe("COUNTERED");
    out = await answers(db, b.id);
    expect(out.map((o) => o.kind)).toEqual(["counter"]);
    expect(out.some((o) => o.kind === "polite_no")).toBe(false);
    expect(out[0].bodyText).toContain("14,000");
    expect(out[0].bodyText).not.toContain("15,000");
  });

  it("A8: a read that runs out of time comes back as queued (the sandbox route then answers 202), and the next tick finishes it", async () => {
    const m = fakeModel({ delayMs: 400 });
    const { db, runId } = await setup(1, m.caller, 1000);
    const i = await inv(db, runId, "INV-501");
    const r = await ingestInbound(db, email(i, "Yes, happy to do it!"), { invitationId: i.id, deadline: Date.now() + 200 });
    expect(r.status).toBe("queued_for_ai");
    await runTick(db, { source: "test" });
    expect((await db.select().from(messages).where(eq(messages.id, r.messageId!)))[0].status).toBe("processed");
    expect(await answers(db, i.id)).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------------------------------------
// Part B (D69): a reply to a closed invitation gets one polite acknowledgement and the manager one notice.

async function emailsOut(db: DB, invitationId: string) {
  return db.select().from(messages).where(and(eq(messages.invitationId, invitationId), eq(messages.direction, "out")));
}
const say = (db: DB, i: Awaited<ReturnType<typeof inv>>, text: string, extra: Partial<InboundEmail> = {}) => ingestInbound(db, { ...email(i, text), ...extra });

async function closeAs(status: "CONFIRMED" | "DECLINED" | "NO_RESPONSE" | "ESCALATED") {
  const { db, runId } = await setup(1, fakeModel().caller, undefined, status === "NO_RESPONSE" ? "sandbox" : "live");
  const i0 = await inv(db, runId, "INV-501");
  if (status === "CONFIRMED") await say(db, i0, "Yes, happy to do it!");
  if (status === "DECLINED") await say(db, i0, "No thanks, not for me.");
  if (status === "ESCALATED") await say(db, i0, "Can we add exclusivity to the deal?");
  if (status === "NO_RESPONSE") {
    for (let k = 1; k <= 6; k++) {
      const r = (await db.select().from(runs).where(eq(runs.id, runId)))[0];
      await db.update(runs).set({ sandboxClockOffsetMin: r.sandboxClockOffsetMin + 3 }).where(eq(runs.id, runId));
      await tickRun(db, runId);
    }
  }
  await maybeSendSummaries(db, runId);
  const i = await inv(db, runId, "INV-501");
  expect(i.state).toBe(status);
  return { db, runId, i };
}

describe("V5 B: late replies get one polite answer", () => {
  const WORD = { CONFIRMED: "Locked", DECLINED: "Passed", NO_RESPONSE: "No reply", ESCALATED: "Needs you" } as const;
  for (const status of ["CONFIRMED", "DECLINED", "NO_RESPONSE", "ESCALATED"] as const) {
    it(`${status}: one acknowledgement to the creator, one notice to the manager; status, fee and summary unchanged`, async () => {
      const { db, runId, i } = await closeAs(status);
      const before = await emailsOut(db, i.id);
      const summaryBefore = (await db.select().from(summaries).where(eq(summaries.runId, runId))).map((x) => x.body);
      expect(summaryBefore).toHaveLength(1);

      const r = await say(db, i, "Actually, could we make it 13,000?");
      expect(r.status).toBe("late");
      const after = await emailsOut(db, i.id);
      const added = after.filter((m) => !before.some((b) => b.id === m.id));
      expect(added.map((m) => m.kind).sort()).toEqual(["late_ack", "late_notice"]);
      const ack = added.find((m) => m.kind === "late_ack")!;
      const notice = added.find((m) => m.kind === "late_notice")!;
      expect(ack.status).not.toBe("blocked");
      expect(notice.status).not.toBe("blocked");
      expect(ack.toAddr).toBe("creator1@example.com");
      expect(ack.subject).toBe("[INV-501] Re: Collaboration invite: Glow Serum Launch");
      expect(ack.bodyText).toContain("Hi Creator,");
      expect(ack.bodyText).toContain("Warm regards");
      expect(ack.bodyText).not.toContain("13,000");
      if (status === "CONFIRMED") expect(ack.bodyText).toContain('Your collaboration on "Glow Serum Launch" is confirmed at ₹10,000 for 1 Reel and 2 Stories');
      else expect(ack.bodyText).not.toMatch(/₹|\d{1,3},\d{3}/);
      if (status === "ESCALATED") expect(ack.bodyText).toContain("Your message is with our brand manager, who is looking at your request");
      if (status === "DECLINED" || status === "NO_RESPONSE") expect(ack.bodyText).toContain('Outreach for "Glow Serum Launch" has now closed');
      expect(notice.toAddr).toBe("manager@example.com");
      expect(notice.subject).toBe(`[INV-501] Late reply from Creator 1 (${WORD[status]})`);
      expect(notice.bodyText).toContain('Their words: "Actually, could we make it 13,000?"');
      expect(notice.bodyText).toContain("What we read: asked for ₹13,000");
      expect(notice.bodyText).toContain("The campaign summary is unchanged. Reply to creator1@example.com directly if you want to reopen this.");

      const now = await inv(db, runId, "INV-501");
      expect(now.state).toBe(status);
      expect(now.finalStatus).toBe(i.finalStatus);
      expect(now.agreedFee).toBe(i.agreedFee);
      expect(now.lateReply).toBe(true);
      expect(now.lateAckAt).not.toBeNull();
      await tickRun(db, runId);
      await maybeSendSummaries(db, runId);
      expect((await db.select().from(summaries).where(eq(summaries.runId, runId))).map((x) => x.body)).toEqual(summaryBefore);

      // A second late reply: logged only.
      const r2 = await say(db, i, "Just checking you got my last message?");
      expect(r2.status).toBe("late");
      expect(await emailsOut(db, i.id)).toHaveLength(after.length);
    });
  }

  it("a late opt-out sends nothing and suppresses the address (D22 unchanged)", async () => {
    const { db, i } = await closeAs("CONFIRMED");
    const before = await emailsOut(db, i.id);
    const r = await say(db, i, "Please stop emailing me.");
    expect(r.status).toBe("late");
    expect(await emailsOut(db, i.id)).toHaveLength(before.length);
    expect(await db.select().from(suppression).where(eq(suppression.email, "creator1@example.com"))).toHaveLength(1);
    // …and a later late reply from the suppressed address gets no acknowledgement either.
    await say(db, i, "Actually, could we make it 13,000?");
    expect(await emailsOut(db, i.id)).toHaveLength(before.length);
    void runSuppression;
  });

  it("a late auto-reply does nothing", async () => {
    const { db, i } = await closeAs("CONFIRMED");
    const before = await emailsOut(db, i.id);
    const r = await say(db, i, "I am out of office until Monday.", { subject: "Automatic reply: out of office", headers: { "auto-submitted": "auto-replied" } });
    expect(r.status).toBe("ignored");
    expect(await emailsOut(db, i.id)).toHaveLength(before.length);
    expect((await inv(db, i.runId, "INV-501")).lateAckAt).toBeNull();
  });

  it("guard: late_ack only on a closed invitation, only once, and never above max", () => {
    const g = { kind: "late_ack" as const, to: "c@example.com", subject: "[INV-501] Re: Collaboration invite: X", runStatus: "COMPLETE" as const, runMode: "live" as const, liveSending: true, managerEmails: ["m@example.com"], suppressed: false };
    const invState = { inviteId: "INV-501", creatorEmail: "c@example.com", stateBefore: "CONFIRMED", standardFee: 10000, maxFee: 14000, agreedFee: 10000, currentOffer: 10000, counterAllowed: true, outboundCount: 2 };
    expect(runGuard({ ...g, bodyText: "confirmed at ₹10,000", invitation: invState }).ok).toBe(true);
    expect(runGuard({ ...g, bodyText: "confirmed at ₹15,000", invitation: invState }).ok).toBe(false);
    expect(runGuard({ ...g, bodyText: "confirmed at ₹12,000", invitation: invState }).ok).toBe(false);
    expect(runGuard({ ...g, bodyText: "thanks", invitation: { ...invState, lateAckSent: true } }).ok).toBe(false);
    expect(runGuard({ ...g, bodyText: "thanks", invitation: { ...invState, stateBefore: "COUNTERED" } }).ok).toBe(false);
    expect(runGuard({ ...g, bodyText: "thanks", suppressed: true, invitation: invState }).ok).toBe(false);
    expect(runGuard({ ...g, bodyText: "thanks", invitation: { ...invState, outboundCount: 6 } }).ok).toBe(false);
    // The manager notice goes only to a manager named in the file, with the late-reply subject.
    const n = { ...g, kind: "late_notice" as const, bodyText: "asked for ₹50,000", invitation: invState };
    expect(runGuard({ ...n, to: "m@example.com", subject: "[INV-501] Late reply from Riya Kapoor (Locked)" }).ok).toBe(true);
    expect(runGuard({ ...n, to: "c@example.com", subject: "[INV-501] Late reply from Riya Kapoor (Locked)" }).ok).toBe(false);
    expect(runGuard({ ...n, to: "m@example.com", subject: "Late reply" }).ok).toBe(false);
  });
});

// ---------------------------------------------------------------------------------------------------------
// Part C (D70): several creator rows share one address (a grader using their own inbox).

describe("V5 C: shared addresses", () => {
  async function sharedRun(db: DB, mode: "live" | "sandbox") {
    const shared = "grader@example.com";
    const creators = [1, 2, 3].map((k) => [`C00${k}`, `Creator ${k}`, shared, "Skincare", 10000, 14000]);
    const invites = [1, 2, 3].map((k) => [`INV-60${k}`, `C00${k}`, "Glow Serum Launch", "1 Reel and 2 Stories", "2026-12-20", "manager@example.com"]);
    const res = await createRun(db, { buffer: new Uint8Array(book({ Creators: [C_HEAD, ...creators], Invitations: [I_HEAD, ...invites] })), fileName: "shared.xlsx", mode });
    expect(res.httpStatus).toBe(201);
    return res.runId;
  }

  for (const mode of ["live", "sandbox"] as const) {
    it(`${mode}: one of 3 creators on a shared address replies STOP — the other two keep negotiating`, async () => {
      const db = await createMemoryDb();
      setModelCallerFor(db, fakeModel().caller);
      const runId = await sharedRun(db, mode);
      const [a, b, c] = await Promise.all(["INV-601", "INV-602", "INV-603"].map((x) => inv(db, runId, x)));
      expect(a.state).toBe("INVITED");
      await ingestInbound(db, email(a, "STOP. Please don't email me again."));
      expect((await inv(db, runId, "INV-601")).state).toBe("DECLINED");
      await ingestInbound(db, email(b, "Need 15k for this, I have 300k followers."));
      await ingestInbound(db, email(c, "Yes, happy to do it!"));
      expect((await inv(db, runId, "INV-602")).state).toBe("COUNTERED");
      expect((await inv(db, runId, "INV-603")).state).toBe("CONFIRMED");
      const outB = await answers(db, b.id);
      const outC = await answers(db, c.id);
      expect(outB.map((m) => [m.kind, m.status === "blocked"])).toEqual([["counter", false]]);
      expect(outC.map((m) => [m.kind, m.status === "blocked"])).toEqual([["confirmation", false]]);
      expect(await answers(db, a.id)).toHaveLength(0);
      // The creator who opted out still gets nothing, even for a late reply.
      await ingestInbound(db, email(a, "Actually, could we make it 13,000?"));
      expect(await answers(db, a.id)).toHaveLength(0);
    });
  }

  it("the next upload with that address is DECLINED without sending (D7 unchanged)", async () => {
    const db = await createMemoryDb();
    setModelCallerFor(db, fakeModel().caller);
    const runId = await sharedRun(db, "live");
    await ingestInbound(db, email(await inv(db, runId, "INV-601"), "STOP. Please don't email me again."));
    const next = await sharedRun(db, "live");
    const rows = await db.select().from(invitations).where(eq(invitations.runId, next));
    expect(rows.map((r) => r.state)).toEqual(["DECLINED", "DECLINED", "DECLINED"]);
    const out = await db.select().from(messages).where(and(eq(messages.runId, next), eq(messages.direction, "out"), ne(messages.kind, "summary")));
    expect(out.filter((m) => m.toAddr === "grader@example.com")).toHaveLength(0);
  });
});
