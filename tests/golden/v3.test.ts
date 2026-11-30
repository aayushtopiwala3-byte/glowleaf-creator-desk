// V3 features: decide in one tap, founder copy, story, money, creator memory, preview, post-deal.

import { describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { createMemoryDb, getDb, type DB } from "@/lib/db/client";
import { escalationResolutions, escalations, invitations, messages, runs, summaries } from "@/lib/db/schema";
import { createRun } from "@/lib/jobs/createRun";
import { createDemoRun } from "@/lib/jobs/demo";
import { ingestInbound } from "@/lib/jobs/inbound";
import { tickRun, summaryLines } from "@/lib/jobs/tick";
import { decideEscalation, draftFor } from "@/lib/jobs/decide";
import { founderStatus, campaignName, relative } from "@/lib/ui/copy";
import { storyFor } from "@/lib/ui/story";
import { moneyFor } from "@/lib/ui/data";
import { creatorSummaries, feeInsight } from "@/lib/ui/creators";
import { singleRoster } from "@/lib/evals/runner";
import { POST as previewPOST } from "@/app/api/runs/preview/route";
import { POST as postDealPOST } from "@/app/api/post-deal/route";
import { readFileSync } from "fs";
import { newId } from "@/lib/ids";

async function playDemo(db: DB) {
  const res = await createDemoRun(db);
  for (let m = 0.25; m <= 12; m += 0.25) {
    await db.update(runs).set({ sandboxClockOffsetMin: m }).where(eq(runs.id, res.runId));
    await tickRun(db, res.runId);
  }
  return res.runId;
}

async function reply(db: DB, runId: string, text: string) {
  const inv = (await db.select().from(invitations).where(eq(invitations.runId, runId)))[0];
  return ingestInbound(db, { providerMessageId: `t:${newId()}`, from: inv.creatorEmail, to: [`${inv.replyToken}@in.invalid`], subject: "Re: x", text, html: null, headers: {}, messageId: null, inReplyTo: null, references: [], receivedAt: new Date() });
}

describe("decide in one tap (§6.3)", () => {
  it("practice: Decline politely → drafted reply sent through the guard; resolved; summary unchanged", async () => {
    const db = await createMemoryDb();
    const runId = await playDemo(db);
    const before = (await db.select().from(summaries).where(eq(summaries.runId, runId)))[0];
    expect(before.body).toContain("INV-105 | ESCALATED | -");
    const inv = (await db.select().from(invitations).where(and(eq(invitations.runId, runId), eq(invitations.inviteId, "INV-105"))))[0];
    const esc = (await db.select().from(escalations).where(eq(escalations.invitationId, inv.id)))[0];
    const draft = await draftFor(db, esc.id, "declined");
    expect(draft!.draft.subject).toBe("[INV-105] Re: Collaboration invite: Vitamin C Glow Serum Launch");
    expect(draft!.draft.text).toContain("exclusivity");
    const r = await decideEscalation(db, { escalationId: esc.id, decision: "declined", body: draft!.draft.text, note: "Not for this launch", adminOk: false });
    expect(r.ok).toBe(true);
    const m = (await db.select().from(messages).where(and(eq(messages.invitationId, inv.id), eq(messages.kind, "decision_reply"))))[0];
    expect(m.status).toBe("simulated");
    expect(m.subject.startsWith("[INV-105]")).toBe(true);
    expect((await db.select().from(escalationResolutions).where(eq(escalationResolutions.invitationId, inv.id)))[0].decision).toBe("declined");
    expect((await db.select().from(escalations).where(eq(escalations.id, esc.id)))[0].status).toBe("resolved");
    expect((await db.select().from(invitations).where(eq(invitations.id, inv.id)))[0].finalStatus).toBe("ESCALATED");
    const after = await db.select().from(summaries).where(eq(summaries.runId, runId));
    expect(after).toHaveLength(1);
    expect(after[0].body).toBe(before.body);
    expect((await summaryLines(db, runId)).lines.join("\n")).toBe(before.body);
    // second decision refused
    expect((await decideEscalation(db, { escalationId: esc.id, decision: "approved", body: "x x x x x", adminOk: true })).ok).toBe(false);
  });

  it("an approval naming a fee above max is blocked by the guard; nothing is recorded", async () => {
    const db = await createMemoryDb();
    const runId = await playDemo(db);
    const inv = (await db.select().from(invitations).where(and(eq(invitations.runId, runId), eq(invitations.inviteId, "INV-105"))))[0];
    const esc = (await db.select().from(escalations).where(eq(escalations.invitationId, inv.id)))[0];
    const r = await decideEscalation(db, { escalationId: esc.id, decision: "approved", body: "Hi Neha, happy to do exclusivity for ₹50,000.", adminOk: true });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("above this creator's max");
    expect(await db.select().from(escalationResolutions).where(eq(escalationResolutions.invitationId, inv.id))).toHaveLength(0);
    const blocked = await db.select().from(messages).where(and(eq(messages.invitationId, inv.id), eq(messages.kind, "decision_reply")));
    expect(blocked.map((b) => b.status)).toEqual(["blocked"]);
  });

  it("live campaign: sending needs the admin unlock; 'I'll reply myself' always works", async () => {
    const db = await createMemoryDb();
    const live = await createRun(db, { buffer: singleRoster("excl@example.com"), fileName: "l.xlsx", mode: "live" });
    await reply(db, live.runId, "Would this be exclusive? I'd need extra for exclusivity");
    const esc = (await db.select().from(escalations).where(eq(escalations.runId, live.runId)))[0];
    const r1 = await decideEscalation(db, { escalationId: esc.id, decision: "approved", body: "Hi, yes we can do that.", adminOk: false });
    expect(r1.ok).toBe(false);
    if (!r1.ok) expect(r1.status).toBe(403);
    const r2 = await decideEscalation(db, { escalationId: esc.id, decision: "self", adminOk: false });
    expect(r2.ok).toBe(true);
    if (r2.ok) expect(r2.mailto).toBe(`mailto:excl@example.com?subject=${encodeURIComponent("[INV-001] Re: Collaboration invite: Glow Serum Launch")}`);
  });
});

describe("founder copy (§3)", () => {
  const base = { finalReason: null, agreedFee: null, currentOffer: 10000, maxFee: 14000, standardFee: 10000, reminderUsed: false, escalationReason: null };
  it.each([
    [{ state: "INVITED", finalStatus: null }, "waiting", "Waiting", "waiting"],
    [{ state: "COUNTERED", finalStatus: null, currentOffer: 14000 }, "talking", "Talking", "talking"],
    [{ state: "CLARIFYING", finalStatus: null }, "talking", "Talking", "talking"],
    [{ state: "CONFIRMED", finalStatus: "CONFIRMED", agreedFee: 12000 }, "locked", "Locked", "locked"],
    [{ state: "ESCALATED", finalStatus: "ESCALATED", escalationReason: "asked for exclusivity" }, "needs", "Needs you", "needs"],
    [{ state: "DECLINED", finalStatus: "DECLINED", finalReason: "asked not to be emailed" }, "passed", "Passed", "out"],
    [{ state: "NO_RESPONSE", finalStatus: "NO_RESPONSE" }, "noreply", "No reply", "out"],
  ])("%o → %s", (inv, key, label, col) => {
    const s = founderStatus({ ...base, ...inv } as Parameters<typeof founderStatus>[0]);
    expect([s.key, s.label, s.column]).toEqual([key, label, col]);
  });
  it("a decided escalation is Handled, in Out", () => {
    const s = founderStatus({ ...base, state: "ESCALATED", finalStatus: "ESCALATED", escalationReason: "asked for exclusivity" }, { decision: "approved", decidedAt: new Date() });
    expect([s.key, s.column, s.sub]).toEqual(["handled", "out", "Resolved — approved exclusivity"]);
  });
  it("campaign names and relative times", () => {
    expect(campaignName(["Glow Serum Launch", "Glow Serum Launch", "Night Cream"])).toBe("Glow Serum Launch + 1 more");
    // V4 §5.2: first in sheet order, not alphabetical or most common
    expect(campaignName(["Vitamin C Glow Serum Launch", "Night Cream", "Night Cream"])).toBe("Vitamin C Glow Serum Launch + 1 more");
    expect(relative(new Date(Date.now() + 112 * 60000))).toBe("in 1 h 52 min");
  });
});

describe("What happened (§4.3-4)", () => {
  it("counter then polite no — matches the spec's example", () => {
    const inv = { creatorName: "Riya Kapoor", standardFee: 10000, maxFee: 14000, agreedFee: null, escalationReason: null, finalReason: null };
    const t = storyFor(inv, [
      { ruleId: "R-01", inputs: {}, createdAt: new Date() },
      { ruleId: "R-08", inputs: { fees: [{ value: 15000 }] }, createdAt: new Date() },
      { ruleId: "R-09", toState: "DECLINED", inputs: { fees: [{ value: 16000 }] }, createdAt: new Date() },
    ], null).join(" ");
    expect(t).toBe("We invited Riya at your standard fee, ₹10,000. Riya asked for ₹15,000. Your max is ₹14,000, so we offered ₹14,000 once. Riya still wanted more than ₹14,000, so we politely closed it.");
  });
});

describe("money (§6.2)", () => {
  it("committed, best, worst, over budget", () => {
    const rows = [
      { finalStatus: "CONFIRMED", state: "CONFIRMED", agreedFee: 12000, maxFee: 14000, standardFee: 10000 },
      { finalStatus: null, state: "INVITED", agreedFee: null, maxFee: 15000, standardFee: 11000 },
      { finalStatus: null, state: "COUNTERED", agreedFee: null, maxFee: 13000, standardFee: 9000 },
      { finalStatus: "DECLINED", state: "DECLINED", agreedFee: null, maxFee: 20000, standardFee: 15000 },
    ] as unknown as Parameters<typeof moneyFor>[0];
    const m = moneyFor(rows, 34000);
    expect([m.committed, m.best, m.worst, m.overBudgetWorst]).toEqual([12000, 32000, 40000, 6000]);
  });
});

describe("creator memory (§6.1)", () => {
  it("fee insight suggests the fee agreed twice; under 2 deals says not enough history", async () => {
    const db = await createMemoryDb();
    const a = await createRun(db, { buffer: singleRoster("memo@example.com"), fileName: "a.xlsx", mode: "live" });
    let c = (await creatorSummaries(db, { email: "memo@example.com" }))[0];
    expect(feeInsight(c)).toContain("Not enough history yet");
    await reply(db, a.runId, "I can do it for 12,000");
    const b = await createRun(db, { buffer: singleRoster("memo@example.com"), fileName: "b.xlsx", mode: "live" });
    await reply(db, b.runId, "12k works for me");
    // V4 §5.4: rates count finished campaigns only — wrap both (every creator is accounted for).
    await tickRun(db, a.runId);
    await tickRun(db, b.runId);
    c = (await creatorSummaries(db, { email: "memo@example.com" }))[0];
    expect(c.campaigns).toBe(2);
    expect(c.acceptanceRate).toBe(1);
    expect(Math.round(c.avgVsStandardPct!)).toBe(20);
    expect(feeInsight(c)).toBe("Riya accepted ₹12,000 in 2 of their last 2 campaigns — setting their standard at ₹12,000 would likely save a negotiation round.");
    expect(await creatorSummaries(db, { email: "nobody@example.com" })).toEqual([]);
  });
});

describe("preview never writes; post-deal only for locked creators", () => {
  it("POST /api/runs/preview", async () => {
    const db = await getDb();
    const before = (await db.select().from(runs)).length;
    const fd = new FormData();
    fd.append("file", new Blob([new Uint8Array(readFileSync("fixtures/official_template.xlsx"))]), "t.xlsx");
    const r = await previewPOST(new Request("https://app.test/api/runs/preview", { method: "POST", body: fd, headers: { "x-forwarded-for": "11.1.1.1" } }));
    const b = (await r.json()) as { ok: boolean; invites: number; name: string; totals: { atStandard: number; atMax: number } };
    expect(b).toMatchObject({ ok: true, invites: 1, name: "Glow Serum Launch", totals: { atStandard: 10000, atMax: 14000 } });
    expect((await db.select().from(runs)).length).toBe(before);
    expect((await db.select().from(messages)).filter((m) => m.createdAt.getTime() > Date.now() - 2000 && m.kind === "invite").length).toBe(0);
  });
  it("POST /api/post-deal", async () => {
    const db = await getDb();
    const run = await createRun(db, { buffer: singleRoster("pd@example.com"), fileName: "pd.xlsx", mode: "live" });
    const inv = (await db.select().from(invitations).where(eq(invitations.runId, run.runId)))[0];
    const call = (body: unknown) => postDealPOST(new Request("https://app.test/api/post-deal", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }));
    expect((await call({ invitationId: inv.id, field: "productSent", on: true })).status).toBe(409);
    await reply(db, run.runId, "Yes, happy to do it!");
    const ok = await call({ invitationId: inv.id, field: "productSent", on: true });
    expect(ok.status).toBe(200);
    expect(((await ok.json()) as { productSentAt: string | null }).productSentAt).not.toBeNull();
    expect((await call({ invitationId: inv.id, field: "posted", on: true, postUrl: "not a url" })).status).toBe(400);
  });
});
