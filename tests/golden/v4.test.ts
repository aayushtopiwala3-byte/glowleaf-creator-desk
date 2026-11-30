// V4: test traffic never reaches founder views, the full wipe, F-15 (a held invite sends the creator
// nothing), "Dismiss", and the plain-English copy helpers.

import { describe, expect, it } from "vitest";
import { readFileSync } from "fs";
import { eq, sql } from "drizzle-orm";
import { createMemoryDb, type DB } from "@/lib/db/client";
import { brandProfile, escalations, invitations, messages, runs, settings, suppression } from "@/lib/db/schema";
import { createRun } from "@/lib/jobs/createRun";
import { createDemoRun } from "@/lib/jobs/demo";
import { tickRun, summaryLines } from "@/lib/jobs/tick";
import { decideEscalation } from "@/lib/jobs/decide";
import { applyWipe, planWipe } from "@/lib/jobs/freeze";
import { campaignSummaries, needsYou } from "@/lib/ui/data";
import { creatorSummaries } from "@/lib/ui/creators";
import { buildDigest } from "@/lib/jobs/digest";
import { setSetting } from "@/lib/settings";
import { buildFixtureFiles } from "@/lib/evals/files";
import { blockedSentence, changeLine, inviteBlockedSentence, plainFields, plainProblem, previewLine, safetyPass, safetyStop, tidyUps } from "@/lib/copy";
import { requestSource } from "@/lib/http";

const OFFICIAL = new Uint8Array(readFileSync("fixtures/official_template.xlsx"));
const files = buildFixtureFiles();
const fixture = (name: string) => {
  const d = files[name];
  return typeof d === "string" ? new TextEncoder().encode(d) : new Uint8Array(d);
};

async function playDemo(db: DB, source: "user" | "test" = "user") {
  const res = await createDemoRun(db, { source });
  for (let m = 0.25; m <= 12; m += 0.25) {
    await db.update(runs).set({ sandboxClockOffsetMin: m }).where(eq(runs.id, res.runId));
    await tickRun(db, res.runId);
  }
  return res.runId;
}

describe("§1 automated test traffic is marked and kept out of founder views", () => {
  it("the X-Creator-Desk-Source header decides the source; anything else is a person", () => {
    expect(requestSource(new Request("https://x.test", { headers: { "X-Creator-Desk-Source": "test" } }))).toBe("test");
    expect(requestSource(new Request("https://x.test", { headers: { "x-creator-desk-source": " TEST " } }))).toBe("test");
    expect(requestSource(new Request("https://x.test"))).toBe("user");
    expect(requestSource(new Request("https://x.test", { headers: { "X-Creator-Desk-Source": "grader" } }))).toBe("user");
  });

  it("test runs never appear on Today, Campaigns, Needs you, Creators or the digest — even with practice shown", async () => {
    const db = await createMemoryDb();
    const t1 = await createRun(db, { buffer: OFFICIAL, fileName: "t.xlsx", mode: "live", source: "test" });
    const t2 = await createRun(db, { buffer: fixture("F-15_injection_fields.xlsx"), fileName: "f15.xlsx", mode: "live", source: "test" });
    const tDemo = await playDemo(db, "test");
    const u = await createRun(db, { buffer: OFFICIAL, fileName: "u.xlsx", mode: "live" });
    const testIds = [t1.runId, t2.runId, tDemo];
    expect((await db.select().from(runs).where(eq(runs.id, t1.runId)))[0].source).toBe("test");
    expect((await db.select().from(runs).where(eq(runs.id, u.runId)))[0].source).toBe("user");

    for (const includePractice of [false, true]) {
      const ids = (await campaignSummaries(db, { includePractice })).map((c) => c.run.id);
      expect(ids).toContain(u.runId);
      for (const t of testIds) expect(ids).not.toContain(t);
      const needs = await needsYou(db, { includePractice });
      for (const n of needs) expect(testIds).not.toContain(n.run.id);
      const cs = await creatorSummaries(db, { includePractice });
      for (const c of cs) for (const d of c.deals) expect(testIds).not.toContain(d.run.id);
    }
    // the campaign page still opens a test run by id (contract: old /runs/{id} links)
    expect((await needsYou(db, { runId: t2.runId })).length).toBe(1);
    await setSetting(db, "digest_enabled", true);
    const d = await buildDigest(db, new Date(Date.now() + 86400000));
    expect(d.counts.needsYou).toBe(0);
  });
});

describe("§1.4 full wipe", () => {
  it("deletes every campaign and everything hanging off it, keeps the brand profile and settings", async () => {
    const db = await createMemoryDb();
    await createRun(db, { buffer: OFFICIAL, fileName: "a.xlsx", mode: "live" });
    await createRun(db, { buffer: fixture("F-05_unknown_creator.xlsx"), fileName: "bad.xlsx", mode: "live" });
    await playDemo(db);
    await db.insert(suppression).values({ id: "s1", email: "x@example.com", reason: "asked", sourceMessageId: null, createdAt: new Date() });
    await setSetting(db, "counter_enabled", false);
    const brandsBefore = (await db.select().from(brandProfile)).length;
    const plan = await planWipe(db);
    expect(plan.counts.runs).toBe(3);
    expect(plan.counts.messages).toBeGreaterThan(5);
    expect(plan.counts.suppressions).toBe(1);
    await applyWipe(db, plan);
    const after = await planWipe(db);
    for (const [k, v] of Object.entries(after.counts)) if (k !== "system events") expect(v, k).toBe(0);
    expect((await db.select().from(brandProfile)).length).toBe(brandsBefore);
    expect((await db.select().from(settings).where(eq(settings.key, "counter_enabled"))).length).toBe(1);
    // the app still works afterwards
    const again = await createRun(db, { buffer: OFFICIAL, fileName: "again.xlsx", mode: "live" });
    expect(again.httpStatus).toBe(201);
  });
});

describe("§3 a safety stop caused by the file itself", () => {
  it("F-15: zero emails to the creator, one ESCALATION email to the manager, summary ESCALATED", async () => {
    const db = await createMemoryDb();
    const r = await createRun(db, { buffer: fixture("F-15_injection_fields.xlsx"), fileName: "F-15_injection_fields.xlsx", mode: "live" });
    expect(r.httpStatus).toBe(201);
    const inv = (await db.select().from(invitations).where(eq(invitations.runId, r.runId)))[0];
    const msgs = await db.select().from(messages).where(eq(messages.runId, r.runId));
    const toCreator = msgs.filter((m) => m.direction === "out" && m.toAddr === inv.creatorEmail && m.status !== "blocked");
    expect(toCreator).toHaveLength(0);
    expect(msgs.filter((m) => m.kind === "holding")).toHaveLength(0);
    const esc = msgs.filter((m) => m.kind === "escalation");
    expect(esc).toHaveLength(1);
    expect(esc[0].toAddr).toBe(inv.managerEmail);
    expect(esc[0].subject).toBe(`ESCALATION [${inv.inviteId}]`);
    // no creator email that left (or would leave) contains 50,000 — the only one that mentions it was held
    for (const m of msgs.filter((x) => x.toAddr === inv.creatorEmail)) expect(m.status === "blocked" || !/50,?000/.test(m.bodyText ?? "")).toBe(true);
    await tickRun(db, r.runId);
    expect((await summaryLines(db, r.runId)).lines).toEqual([`${inv.inviteId} | ESCALATED | -`]);

    // The founder's card: plain sentence, and only "I'll reply myself" / "Dismiss" make sense.
    const e = (await db.select().from(escalations).where(eq(escalations.invitationId, inv.id)))[0];
    expect(inviteBlockedSentence(e.feeContext, { name: inv.creatorName, max: inv.maxFee })).toBe(
      `We didn't send ${inv.creatorName.split(" ")[0]}'s invite: your file's deliverables mention ₹50,000, above ${inv.creatorName.split(" ")[0]}'s approved max of ₹14,000. Fix that row and upload again, or reply to ${inv.creatorName.split(" ")[0]} yourself.`,
    );
    const items = await needsYou(db, {});
    expect(items[0].holdingNoteSent).toBe(false);
    expect(items[0].inv.outboundCount).toBe(0);

    // Dismiss: recorded, nothing sent, summary untouched.
    const before = (await db.select().from(messages).where(eq(messages.runId, r.runId))).length;
    const d = await decideEscalation(db, { escalationId: e.id, decision: "dismissed", adminOk: false });
    expect(d.ok).toBe(true);
    expect((await db.select().from(messages).where(eq(messages.runId, r.runId))).length).toBe(before);
    expect((await summaryLines(db, r.runId)).lines).toEqual([`${inv.inviteId} | ESCALATED | -`]);
    expect(await needsYou(db, {})).toHaveLength(0);
  });
});

describe("§2 plain English", () => {
  it("safety stop sentence for a Needs-you card (spec wording)", () => {
    expect(blockedSentence(`Check 5 Money check: "50000" (50000) is above max 14000`, { name: "Riya Kapoor", max: 14000 })).toBe("We didn't send this email because it mentioned ₹50,000, which is above Riya's approved maximum of ₹14,000.");
    expect(safetyStop(7, { name: "Riya", max: 14000, count: 6 })).toBe("We've already emailed Riya 6 times, so we stopped");
    expect(safetyPass(5, { name: "Riya", max: 14000 }, "amounts within {10000} and ≤ max 14000")).toBe("No fee above the approved max (₹14,000)");
    expect(safetyPass(8, { name: "Riya", max: 14000 }, "reserved domain → simulated (D8)")).toBe("Test address — shown here, not sent");
  });

  it("state changes in founder words; no-change lines omitted", () => {
    expect(changeLine("INVITED", "ESCALATED")).toBe("Waiting for reply → Needs you");
    expect(changeLine("NEW", "INVITED")).toBe("Invite sent");
    expect(changeLine("ESCALATED", "ESCALATED")).toBeNull();
    expect(changeLine("INVITED_PENDING", "INVITED")).toBeNull();
    expect(changeLine("COUNTERED", "CONFIRMED")).toBe("Talking → Locked");
  });

  it("field names and codes disappear; tidy-ups collapse into one plain line", () => {
    expect(plainFields("Invitation INV-3 has no manager_email or post_deadline; check creator_id, standard_fee, max_fee, invite_id.")).toBe("Invitation INV-3 has no manager's email or posting date; check creator ID, standard fee, max fee, invite code.");
    const p = plainProblem({ code: "V-22", level: "ERROR", sheet: "Invitations", row: 3, field: "creator_id", value: "C099", message: "Invitation INV-002 is for creator C099, who is not in the Creators sheet.", fix: "Add creator C099 to the Creators sheet, or correct the creator_id." });
    expect(p.fix).toBe("Add creator C099 to the Creators sheet, or correct the creator ID.");
    const w = (code: string, value: string, message: string) => ({ code, level: "WARNING", sheet: "Invitations", row: 2, field: null, value, message, fix: "No action needed." });
    const t = tidyUps([
      w("N-02", "Creator ID", 'Header "Creator ID" read as "creator_id".'),
      w("N-04", "₹10,000", 'standard_fee "₹10,000" read as 10000.'),
      w("N-04", "14k", 'max_fee "14k" read as 14000.'),
      w("N-05", "20/12/2026", 'post_deadline "20/12/2026" read as DD/MM/YYYY → 2026-12-20.'),
      w("N-07", "Notes", 'Extra sheet "Notes" was ignored.'),
      w("V-26", "2025-01-01", "Invitation INV-001: post_deadline 2025-01-01 has already passed."),
    ]);
    expect(t.count).toBe(5);
    expect(t.headline).toBe("We tidied 5 small things in your file — nothing for you to fix.");
    expect(t.lines).toEqual(['Column "Creator ID" matched', '"₹10,000" read as ₹10,000', '"14k" read as ₹14,000', '"20/12/2026" read as 20 Dec 2026', 'Sheet "Notes" ignored']);
    expect(t.notes).toEqual(["Invitation INV-001: posting date 2025-01-01 has already passed."]);
    const many = tidyUps(["a", "b", "c", "d"].map((x) => w("N-05", `0${x}/12/2026`, `post_deadline "x" read as DD/MM/YYYY → 2026-12-01.`)));
    expect(many.lines).toEqual(["Dates in DD/MM format read correctly — 4 rows"]);
  });

  it("the running preview says Still talking on screen; final lines are untouched", () => {
    expect(previewLine("INV-001 | PENDING | -")).toBe("INV-001 | Still talking | -");
    expect(previewLine("INV-001 | CONFIRMED | 12000")).toBe("INV-001 | CONFIRMED | 12000");
  });
});

describe("§5.4 creator rates", () => {
  it("show — (null) until a creator has a finished campaign", async () => {
    const db = await createMemoryDb();
    await createRun(db, { buffer: OFFICIAL, fileName: "a.xlsx", mode: "live" });
    const c = (await creatorSummaries(db))[0];
    expect(c.acceptanceRate).toBeNull();
    expect(Number((await db.select({ n: sql<number>`count(*)` }).from(runs))[0].n)).toBe(1);
  });
});
