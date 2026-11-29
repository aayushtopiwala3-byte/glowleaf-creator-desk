// V3 §6.5 Morning digest: off by default, once per IST day after 9:00 AM, live campaigns only,
// manager mail through the outbound guard.

import { describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { createMemoryDb, type DB } from "@/lib/db/client";
import { messages, runs } from "@/lib/db/schema";
import { createDemoRun } from "@/lib/jobs/demo";
import { tickRun } from "@/lib/jobs/tick";
import { buildDigest, istMidnight, istWeekStart, maybeSendDigest } from "@/lib/jobs/digest";
import { setSetting, getSettings } from "@/lib/settings";
import { runGuard } from "@/lib/email/guard";
import { DIGEST_SUBJECT_PREFIX } from "@/lib/email/subjects";

async function playDemo(db: DB) {
  const res = await createDemoRun(db);
  for (let m = 0.25; m <= 12; m += 0.25) {
    await db.update(runs).set({ sandboxClockOffsetMin: m }).where(eq(runs.id, res.runId));
    await tickRun(db, res.runId);
  }
  return res.runId;
}

/** 9:30 AM IST on the IST day after the real today, so everything decided today counts as "yesterday". */
function tomorrowMorning(): Date {
  return new Date(istMidnight(new Date()).getTime() + 86400000 + 9.5 * 3600000);
}

const digestMsgs = (db: DB) => db.select().from(messages).where(eq(messages.kind, "digest"));

describe("morning digest (§6.5)", () => {
  it("IST helpers: midnight and Monday week start", () => {
    const d = new Date("2026-11-29T20:00:00Z"); // Mon 30 Nov 01:30 IST
    expect(istMidnight(d).toISOString()).toBe("2026-11-29T18:30:00.000Z");
    expect(istWeekStart(d).toISOString()).toBe("2026-11-29T18:30:00.000Z");
    expect(istWeekStart(new Date("2026-11-29T10:00:00Z")).toISOString()).toBe("2026-11-22T18:30:00.000Z"); // Sun → previous Mon
  });

  it("is off by default and sends nothing", async () => {
    const db = await createMemoryDb();
    expect((await getSettings(db)).digest_enabled).toBe(false);
    const runId = await playDemo(db);
    await db.update(runs).set({ mode: "live" }).where(eq(runs.id, runId));
    expect((await maybeSendDigest(db, tomorrowMorning())).reason).toBe("off");
    expect(await digestMsgs(db)).toHaveLength(0);
  });

  it("practice campaigns are never counted", async () => {
    const db = await createMemoryDb();
    await playDemo(db);
    await setSetting(db, "digest_enabled", true);
    const d = await buildDigest(db, tomorrowMorning());
    expect(d.recipients).toHaveLength(0);
    expect((await maybeSendDigest(db, tomorrowMorning())).reason).toBe("no live campaigns");
    expect(await digestMsgs(db)).toHaveLength(0);
  });

  it("when on: waits for 9:00 AM IST, sends once per day through the guard, with the right numbers", async () => {
    const db = await createMemoryDb();
    const runId = await playDemo(db);
    await db.update(runs).set({ mode: "live", displayName: "Vitamin C Glow Serum Launch" }).where(eq(runs.id, runId));
    await setSetting(db, "digest_enabled", true);
    const morning = tomorrowMorning();

    const early = new Date(morning.getTime() - 60 * 60000); // 8:30 AM IST
    expect((await maybeSendDigest(db, early)).reason).toBe("before 9:00 AM IST");

    const d = await buildDigest(db, morning);
    expect(d.subject.startsWith(DIGEST_SUBJECT_PREFIX)).toBe(true);
    expect(d.counts.lockedYesterday).toBe(3); // Ananya ₹10,000, Rohan ₹12,000, Priya ₹15,000
    expect(d.counts.needsYou).toBe(1); // Neha — exclusivity
    expect(d.counts.overdue).toBe(0); // posting deadline is in December
    const yesterdayInWeek = istMidnight(new Date()).getTime() >= istWeekStart(morning).getTime();
    expect(d.counts.committedWeek).toBe(yesterdayInWeek ? 37000 : 0);
    expect(d.text).toContain("Locked yesterday");
    expect(d.text).toContain("Neha Kulkarni (INV-105");
    expect(d.text).toContain("₹15,000");

    const first = await maybeSendDigest(db, morning);
    expect(first.reason).toBe("sent");
    expect(first.sent).toBe(d.recipients.length);
    const sent = await digestMsgs(db);
    expect(sent).toHaveLength(d.recipients.length);
    for (const m of sent) {
      expect(m.status).not.toBe("blocked");
      expect(d.recipients).toContain(m.toAddr);
      expect(m.invitationId).toBeNull();
    }

    expect((await maybeSendDigest(db, new Date(morning.getTime() + 3 * 3600000))).reason).toBe("already sent today");
    expect(await digestMsgs(db)).toHaveLength(d.recipients.length);

    const nextDay = new Date(morning.getTime() + 86400000);
    expect((await maybeSendDigest(db, nextDay)).reason).toBe("sent");
    expect(await db.select().from(messages).where(and(eq(messages.kind, "digest")))).toHaveLength(d.recipients.length * 2);
  });

  it("guard: a digest only goes to a manager named in a campaign, with the digest subject", () => {
    const base = { kind: "digest" as const, bodyText: "Locked yesterday: 0", runStatus: "ACTIVE" as const, runMode: "live" as const, liveSending: true, managerEmails: ["manager@glowleaf.in"], suppressed: false };
    expect(runGuard({ ...base, to: "manager@glowleaf.in", subject: `${DIGEST_SUBJECT_PREFIX} Mon, 30 Nov` }).ok).toBe(true);
    expect(runGuard({ ...base, to: "someone@else.com", subject: `${DIGEST_SUBJECT_PREFIX} Mon, 30 Nov` }).ok).toBe(false);
    expect(runGuard({ ...base, to: "manager@glowleaf.in", subject: "Creator outreach summary" }).ok).toBe(false);
  });
});
