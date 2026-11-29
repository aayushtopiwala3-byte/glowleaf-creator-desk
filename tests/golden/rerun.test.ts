// V3 §6.6 Run it again: a wrapped live campaign is rebuilt into the official roster format and sent
// through the same createRun path as an upload. The old campaign is untouched.

import { describe, expect, it } from "vitest";
import { asc, eq } from "drizzle-orm";
import { readFileSync } from "fs";
import { createMemoryDb } from "@/lib/db/client";
import { invitations, runs } from "@/lib/db/schema";
import { createRun } from "@/lib/jobs/createRun";
import { createDemoRun } from "@/lib/jobs/demo";
import { rerunCampaign, rosterForRerun } from "@/lib/jobs/rerun";
import { parseRoster } from "@/lib/roster/parse";
import { book } from "@/lib/evals/files";

const C = ["creator_id", "name", "email", "niche", "standard_fee", "max_fee"];
const I = ["invite_id", "creator_id", "campaign", "deliverables", "post_deadline", "manager_email"];
const three = () =>
  new Uint8Array(
    book({
      Creators: [C, ["C001", "Riya Kapoor", "riya@example.com", "Skincare", 10000, 14000], ["C002", "Aarav Mehta", "aarav@example.com", "Haircare", 12000, 15000], ["C003", "Sana Shaikh", "sana@example.com", "Skincare", 9000, 11000]],
      Invitations: [I, ["INV-001", "C001", "Glow Serum Launch", "1 Reel", "2026-12-15", "manager@example.com"], ["INV-002", "C002", "Glow Serum Launch", "2 Stories", "2026-12-15", "manager@example.com"], ["INV-003", "C003", "Glow Serum Launch", "1 Reel", "2026-12-15", "manager@example.com"]],
    }),
  );

describe("run it again (§6.6)", () => {
  it("rebuilds the roster with only the ticked creators and the new deadline, and sends it like an upload", async () => {
    const db = await createMemoryDb();
    const first = await createRun(db, { buffer: three(), fileName: "launch.xlsx", mode: "live" });
    expect(first.httpStatus).toBe(201);
    // Not wrapped yet → refused.
    expect(await rerunCampaign(db, first.runId, { keep: ["INV-001"], postDeadline: "2027-01-20" })).toMatchObject({ ok: false, status: 409 });
    await db.update(runs).set({ status: "COMPLETE", completedAt: new Date() }).where(eq(runs.id, first.runId));

    const roster = await rosterForRerun(db, first.runId, { keep: ["INV-001", "INV-003"], postDeadline: "2027-01-20" });
    if (!roster.ok) throw new Error(roster.error);
    const parsed = parseRoster(new Uint8Array(roster.buffer), { fileName: roster.fileName, now: new Date() });
    expect(parsed.errors).toHaveLength(0);

    const again = await rerunCampaign(db, first.runId, { keep: ["INV-001", "INV-003"], postDeadline: "2027-01-20" });
    if ("ok" in again) throw new Error(again.error);
    expect(again.httpStatus).toBe(201);
    expect(again.runId).not.toBe(first.runId);
    const invs = await db.select().from(invitations).where(eq(invitations.runId, again.runId)).orderBy(asc(invitations.sheetOrder));
    expect(invs.map((i) => [i.inviteId, i.creatorName, i.standardFee, i.maxFee, i.postDeadline, i.deliverables])).toEqual([
      ["INV-001", "Riya Kapoor", 10000, 14000, "2027-01-20", "1 Reel"],
      ["INV-003", "Sana Shaikh", 9000, 11000, "2027-01-20", "1 Reel"],
    ]);
    expect(invs.every((i) => i.state === "INVITED" && i.currentOffer === i.standardFee)).toBe(true);
    // The old campaign is untouched.
    const old = await db.select().from(invitations).where(eq(invitations.runId, first.runId));
    expect(old).toHaveLength(3);
    expect(old.every((i) => i.postDeadline === "2026-12-15")).toBe(true);
    expect((await db.select().from(runs).where(eq(runs.id, first.runId)))[0].status).toBe("COMPLETE");
  });

  it("a deadline that isn't after today is refused before anything is built; no new campaign", async () => {
    const db = await createMemoryDb();
    const first = await createRun(db, { buffer: three(), fileName: "launch.xlsx", mode: "live" });
    await db.update(runs).set({ status: "COMPLETE" }).where(eq(runs.id, first.runId));
    expect(await rerunCampaign(db, first.runId, { keep: ["INV-002"], postDeadline: "2020-01-01" })).toMatchObject({ ok: false, status: 422 });
    expect(await rerunCampaign(db, first.runId, { keep: ["INV-002"], postDeadline: "2026-11-29", now: new Date("2026-11-29T10:00:00Z") })).toMatchObject({ ok: false, status: 422 });
    expect(await db.select().from(runs)).toHaveLength(1);
  });

  it("refuses practice campaigns, empty selections and unknown campaigns", async () => {
    const db = await createMemoryDb();
    const demo = await createDemoRun(db);
    await db.update(runs).set({ status: "COMPLETE" }).where(eq(runs.id, demo.runId));
    expect(await rerunCampaign(db, demo.runId, { keep: ["INV-101"], postDeadline: "2027-01-20" })).toMatchObject({ ok: false, status: 409 });
    const first = await createRun(db, { buffer: new Uint8Array(readFileSync("fixtures/official_template.xlsx")), fileName: "t.xlsx", mode: "live" });
    await db.update(runs).set({ status: "COMPLETE" }).where(eq(runs.id, first.runId));
    expect(await rerunCampaign(db, first.runId, { keep: [], postDeadline: "2027-01-20" })).toMatchObject({ ok: false, status: 422 });
    expect(await rerunCampaign(db, "nope", { keep: ["INV-001"], postDeadline: "2027-01-20" })).toMatchObject({ ok: false, status: 404 });
  });
});
