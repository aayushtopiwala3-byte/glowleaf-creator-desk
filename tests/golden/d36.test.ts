// §3 (D36): sandbox and demo opt-outs never leak into the global suppression list.

import { describe, expect, it } from "vitest";
import { and, asc, eq } from "drizzle-orm";
import { createMemoryDb, type DB } from "@/lib/db/client";
import { decisions, invitations, messages, runSuppression, runs, settings, suppression, systemEvents } from "@/lib/db/schema";
import { createRun } from "@/lib/jobs/createRun";
import { createDemoRun } from "@/lib/jobs/demo";
import { ingestInbound } from "@/lib/jobs/inbound";
import { tickRun } from "@/lib/jobs/tick";
import { setSetting } from "@/lib/settings";
import { singleRoster } from "@/lib/evals/runner";
import { runDataMigrations } from "@/lib/db/migrations";
import { newId } from "@/lib/ids";

async function optOut(db: DB, runId: string) {
  const inv = (await db.select().from(invitations).where(eq(invitations.runId, runId)))[0];
  return ingestInbound(db, { providerMessageId: `t:${newId()}`, from: inv.creatorEmail, to: [`${inv.replyToken}@in.invalid`], subject: "Re: x", text: "Please don't email me again", html: null, headers: {}, messageId: null, inReplyTo: null, references: [], receivedAt: new Date() });
}

async function playDemo(db: DB) {
  const res = await createDemoRun(db);
  for (let m = 0.25; m <= 12; m += 0.25) {
    await db.update(runs).set({ sandboxClockOffsetMin: m }).where(eq(runs.id, res.runId));
    await tickRun(db, res.runId);
  }
  const inv = (await db.select().from(invitations).where(and(eq(invitations.runId, res.runId), eq(invitations.inviteId, "INV-106"))))[0];
  const decs = await db.select().from(decisions).where(eq(decisions.invitationId, inv.id)).orderBy(asc(decisions.createdAt));
  return { inv, rules: decs.map((d) => d.ruleId) };
}

describe("D36 sandbox-scoped opt-outs", () => {
  it("two demo runs in a row both play the opt-out scene (R-03, not 'previously asked')", async () => {
    const db = await createMemoryDb();
    const a = await playDemo(db);
    const b = await playDemo(db);
    for (const r of [a, b]) {
      expect(r.inv.finalStatus).toBe("DECLINED");
      expect(r.inv.finalReason).toBe("asked not to be emailed");
      expect(r.rules).toContain("R-03");
      expect(r.rules).not.toContain("V-28");
    }
    expect(a.inv.creatorEmail).not.toBe(b.inv.creatorEmail);
    expect(await db.select().from(suppression)).toHaveLength(0);
  });

  it("a sandbox opt-out is scoped to its run and does not block a live run with the same address", async () => {
    const db = await createMemoryDb();
    const sb = await createRun(db, { buffer: singleRoster("same@example.com"), fileName: "sb.xlsx", mode: "sandbox" });
    await optOut(db, sb.runId);
    expect(await db.select().from(suppression)).toHaveLength(0);
    expect(await db.select().from(runSuppression).where(eq(runSuppression.runId, sb.runId))).toHaveLength(1);
    // no further email inside the sandbox run, even when timers fire
    for (let m = 1; m <= 20; m += 1) {
      await db.update(runs).set({ sandboxClockOffsetMin: m }).where(eq(runs.id, sb.runId));
      await tickRun(db, sb.runId);
    }
    const sbOut = await db.select().from(messages).where(and(eq(messages.runId, sb.runId), eq(messages.toAddr, "same@example.com")));
    expect(sbOut.map((m) => m.kind)).toEqual(["invite"]);
    const live = await createRun(db, { buffer: singleRoster("same@example.com"), fileName: "live.xlsx", mode: "live" });
    expect((live.body.invitations as { status: string }[])[0].status).toBe("INVITED");
  });

  it("a live opt-out still goes on the global list and blocks later runs (D7)", async () => {
    const db = await createMemoryDb();
    await setSetting(db, "live_sending", true);
    const live = await createRun(db, { buffer: singleRoster("stop@example.com"), fileName: "live.xlsx", mode: "live" });
    await optOut(db, live.runId);
    expect((await db.select().from(suppression)).map((s) => s.email)).toEqual(["stop@example.com"]);
    const next = await createRun(db, { buffer: singleRoster("stop@example.com"), fileName: "next.xlsx", mode: "live" });
    expect((next.body.invitations as { status: string }[])[0].status).toBe("DECLINED");
  });

  it("the one-off migration removes global rows created by sandbox runs, keeps live ones, and logs them", async () => {
    const db = await createMemoryDb();
    const sb = await createRun(db, { buffer: singleRoster("leak@example.com"), fileName: "sb.xlsx", mode: "sandbox" });
    const live = await createRun(db, { buffer: singleRoster("real@example.com"), fileName: "live.xlsx", mode: "live" });
    const sbMsg = (await db.select().from(messages).where(eq(messages.runId, sb.runId)))[0];
    const liveMsg = (await db.select().from(messages).where(eq(messages.runId, live.runId)))[0];
    await db.insert(suppression).values([
      { id: newId(), email: "leak@example.com", reason: "old sandbox opt-out", sourceMessageId: sbMsg.id, createdAt: new Date() },
      { id: newId(), email: "real@example.com", reason: "live opt-out", sourceMessageId: liveMsg.id, createdAt: new Date() },
    ]);
    await db.delete(settings).where(eq(settings.key, "_migration_d36"));
    await runDataMigrations(db);
    expect((await db.select().from(suppression)).map((s) => s.email)).toEqual(["real@example.com"]);
    const ev = (await db.select().from(systemEvents).where(eq(systemEvents.kind, "migration"))).pop();
    expect((ev?.detail as { removed: string[] }).removed).toEqual(["leak@example.com"]);
    await runDataMigrations(db); // runs once only
    expect(await db.select().from(suppression)).toHaveLength(1);
  });
});
