// §0a (D38): runs complete on scheduled ticks alone; per-source bookkeeping; stale alert.

import { afterEach, describe, expect, it } from "vitest";
import { and, asc, eq } from "drizzle-orm";
import { createMemoryDb } from "@/lib/db/client";
import { invitations, messages, runs, summaries, systemEvents } from "@/lib/db/schema";
import { createRun } from "@/lib/jobs/createRun";
import { runTick } from "@/lib/jobs/tick";
import { singleRoster } from "@/lib/evals/runner";
import { detectTickSource, isStale, lastScheduled, lastTickBySource, maybeSendStaleAlert } from "@/lib/scheduler";
import { newId } from "@/lib/ids";

const req = (headers: Record<string, string>) => new Request("https://x.test/api/tick", { method: "POST", headers });

describe("scheduler source detection", () => {
  it("header, QStash signature and user agents", () => {
    expect(detectTickSource(req({ "x-tick-source": "github-actions" }))).toBe("github-actions");
    expect(detectTickSource(req({ "upstash-signature": "abc" }))).toBe("qstash");
    expect(detectTickSource(req({ "user-agent": "Mozilla/5.0 (compatible; cron-job.org/1.2; +https://cron-job.org/en/close-account/)" }))).toBe("cron-job.org");
    expect(detectTickSource(req({ "user-agent": "Mozilla/5.0 Chrome/130" }))).toBe("manual");
    expect(detectTickSource(req({ "x-tick-source": "piggyback" }))).toBe("manual");
  });
});

describe("live run completes purely through scheduled ticks (no piggyback)", () => {
  it("reminder at +30, NO_RESPONSE at +60, summary sent", async () => {
    const db = await createMemoryDb(); // live sending ON; example.com recipients are simulated (D8)
    const res = await createRun(db, { buffer: singleRoster("silent@example.com"), fileName: "live.xlsx", mode: "live" });
    const run0 = (await db.select().from(runs).where(eq(runs.id, res.runId)))[0];
    expect(run0.mode).toBe("live");
    const tickAt = async (min: number) => {
      await db.update(runs).set({ sandboxClockOffsetMin: min }).where(eq(runs.id, res.runId));
      await runTick(db, { source: "qstash" });
    };
    const kinds = async () => (await db.select().from(messages).where(and(eq(messages.runId, res.runId), eq(messages.direction, "out"))).orderBy(asc(messages.createdAt))).map((m) => m.kind);

    await tickAt(29);
    expect(await kinds()).toEqual(["invite"]);
    await tickAt(31);
    expect(await kinds()).toEqual(["invite", "reminder"]);
    await tickAt(60);
    expect((await db.select().from(invitations).where(eq(invitations.runId, res.runId)))[0].state).toBe("INVITED");
    await tickAt(62);
    const inv = (await db.select().from(invitations).where(eq(invitations.runId, res.runId)))[0];
    expect(inv.finalStatus).toBe("NO_RESPONSE");
    const sums = await db.select().from(summaries).where(eq(summaries.runId, res.runId));
    expect(sums.map((s) => s.body)).toEqual(["INV-001 | NO_RESPONSE | -"]);
    expect(await kinds()).toEqual(["invite", "reminder", "summary"]);
    expect((await db.select().from(runs).where(eq(runs.id, res.runId)))[0].status).toBe("COMPLETE");
    const by = await lastTickBySource(db);
    expect(by.qstash).not.toBeNull();
    expect(by.piggyback).toBeNull();
  });
});

describe("stale-scheduler alert", () => {
  afterEach(() => {
    delete process.env.ADMIN_ALERT_EMAIL;
  });
  const tickEvent = (source: string, minAgo: number) => ({ id: newId(), kind: "tick", ok: true, detail: { source }, createdAt: new Date(Date.now() - minAgo * 60000) });

  it("no alert while a scheduler is fresh", async () => {
    process.env.ADMIN_ALERT_EMAIL = "ops@example.com";
    const db = await createMemoryDb();
    await db.insert(systemEvents).values(tickEvent("cron-job.org", 2));
    expect(isStale(lastScheduled(await lastTickBySource(db)))).toBe(false);
    expect(await maybeSendStaleAlert(db)).toBe(false);
  });

  it("piggyback ticks don't count as a scheduler", async () => {
    const db = await createMemoryDb();
    await db.insert(systemEvents).values({ id: newId(), kind: "tick_piggyback", ok: true, detail: { source: "piggyback" }, createdAt: new Date() });
    expect(isStale(lastScheduled(await lastTickBySource(db)))).toBe(true);
  });

  it("stale > 10 min → one alert email, then at most one per hour", async () => {
    process.env.ADMIN_ALERT_EMAIL = "ops@example.com";
    const db = await createMemoryDb();
    await db.insert(systemEvents).values(tickEvent("qstash", 20));
    expect(await maybeSendStaleAlert(db)).toBe(true);
    expect(await maybeSendStaleAlert(db)).toBe(false);
    const alerts = await db.select().from(messages).where(eq(messages.kind, "admin_alert"));
    expect(alerts).toHaveLength(1);
    expect(alerts[0].subject.startsWith("Creator Desk alert —")).toBe(true);
    expect(alerts[0].status).toBe("simulated");
  });

  it("no alert without ADMIN_ALERT_EMAIL", async () => {
    const db = await createMemoryDb();
    expect(await maybeSendStaleAlert(db)).toBe(false);
  });
});
