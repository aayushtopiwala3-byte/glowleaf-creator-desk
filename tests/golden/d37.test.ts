// §4 (D37): locked settings, timer clamps, rate limits, demo email gate, Gmail budget guard (V-31).

import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { getDb, createMemoryDb } from "@/lib/db/client";
import { messages, rateLimits, settings as settingsTable } from "@/lib/db/schema";
import { getSettings } from "@/lib/settings";
import { ADMIN_COOKIE, clampTimer, makeAdminToken, verifyAdminToken } from "@/lib/admin";
import { hitRateLimit } from "@/lib/ratelimit";
import { createRun } from "@/lib/jobs/createRun";
import { book } from "@/lib/evals/files";
import { POST as settingsPOST } from "@/app/api/settings/route";
import { POST as suppressionPOST } from "@/app/api/suppression/route";
import { POST as tickPOST } from "@/app/api/tick/route";
import { POST as runsPOST } from "@/app/api/runs/route";
import { POST as demoPOST } from "@/app/api/demo/route";
import { POST as unlockPOST } from "@/app/api/admin/unlock/route";

const C = ["creator_id", "name", "email", "niche", "standard_fee", "max_fee"];
const I = ["invite_id", "creator_id", "campaign", "deliverables", "post_deadline", "manager_email"];
function roster(emails: string[]) {
  return book({ Creators: [C, ...emails.map((e, i) => [`C${i}`, `N${i}`, e, "S", 10000, 14000])], Invitations: [I, ...emails.map((_, i) => [`INV-${i}`, `C${i}`, "L", "1 Reel", "2026-12-15", "m@example.com"])] });
}
const jsonReq = (url: string, body: unknown, cookie?: string) =>
  new Request(`https://app.test${url}`, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json", ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) });

beforeAll(() => {
  process.env.ADMIN_PASSWORD = "correct horse";
});
afterEach(() => {
  delete process.env.EMAIL_DAILY_LIMIT;
});

describe("admin token", () => {
  it("signed, expires, rejects tampering and a wrong password", () => {
    const t = makeAdminToken();
    expect(verifyAdminToken(t)).toBe(true);
    expect(verifyAdminToken(t.replace(/.$/, (c) => (c === "a" ? "b" : "a")))).toBe(false);
    expect(verifyAdminToken(makeAdminToken(Date.now() - 13 * 3600000))).toBe(false);
    process.env.ADMIN_PASSWORD = "other";
    expect(verifyAdminToken(t)).toBe(false);
    process.env.ADMIN_PASSWORD = "correct horse";
  });
});

describe("settings are read-only without the admin cookie", () => {
  it("anonymous POSTs are refused (settings, lift suppression)", async () => {
    const r1 = await settingsPOST(jsonReq("/api/settings", { live_sending: false, reminder_after_min: 999 }));
    expect(r1.status).toBe(403);
    const r2 = await suppressionPOST(jsonReq("/api/suppression", { email: "a@b.com", reason: "x" }));
    expect(r2.status).toBe(403);
    const db = await getDb();
    expect((await getSettings(db)).live_sending).toBe(true);
  });
  it("wrong password → 403; right password → cookie that unlocks saves", async () => {
    expect((await unlockPOST(jsonReq("/api/admin/unlock", { password: "nope" }))).status).toBe(403);
    const ok = await unlockPOST(jsonReq("/api/admin/unlock", { password: "correct horse" }));
    expect(ok.status).toBe(200);
    const setCookie = ok.headers.get("set-cookie") ?? "";
    expect(setCookie).toContain(`${ADMIN_COOKIE}=`);
    expect(setCookie).toContain("HttpOnly");
    const cookie = setCookie.split(";")[0];
    const r = await settingsPOST(jsonReq("/api/settings", { reminder_after_min: 999, run_deadline_min: 500, no_response_after_min: 0.2 }, cookie));
    expect(r.status).toBe(200);
    const body = (await r.json()) as { settings: Record<string, number>; clamped: string[] };
    expect(body.settings.reminder_after_min).toBe(60);
    expect(body.settings.run_deadline_min).toBe(115);
    expect(body.settings.no_response_after_min).toBe(1);
    expect(body.clamped.length).toBe(3);
    await settingsPOST(jsonReq("/api/settings", { reminder_after_min: 30, run_deadline_min: 110, no_response_after_min: 30 }, cookie));
  });
  it("timer clamps also apply to values already stored", async () => {
    expect(clampTimer("run_deadline_min", 200)).toBe(115);
    const db = await createMemoryDb();
    await db.update(settingsTable).set({ value: 999 }).where(eq(settingsTable.key, "reminder_after_min"));
    expect((await getSettings(db)).reminder_after_min).toBe(60);
  });
});

describe("rate limits", () => {
  it("fixed window counter", async () => {
    const db = await createMemoryDb();
    for (let i = 1; i <= 3; i++) expect((await hitRateLimit(db, "k", 3, 60000)).ok).toBe(true);
    expect((await hitRateLimit(db, "k", 3, 60000)).ok).toBe(false);
    expect((await hitRateLimit(db, "k", 3, 60000, new Date(Date.now() + 61000))).ok).toBe(true);
  });
  it("121st upload in an hour from one IP → 429 JSON, never 500", async () => {
    const db = await getDb();
    await db.insert(rateLimits).values({ key: "upload:9.9.9.9", windowStart: new Date(), count: 120 }).onConflictDoUpdate({ target: rateLimits.key, set: { count: 120, windowStart: new Date() } });
    const fd = new FormData();
    fd.append("file", new Blob([new Uint8Array([1, 2, 3])]), "x.xlsx");
    const r = await runsPOST(new Request("https://app.test/api/runs", { method: "POST", body: fd, headers: { "x-forwarded-for": "9.9.9.9", Accept: "application/json" } }));
    expect(r.status).toBe(429);
    expect(((await r.json()) as { accepted: boolean }).accepted).toBe(false);
  });
  it("/api/tick runs at most one real tick per 30 s; extra calls return skipped", async () => {
    const a = (await (await tickPOST(new Request("https://app.test/api/tick", { method: "POST", headers: { "x-tick-source": "cron-job.org" } }))).json()) as { skipped?: boolean };
    const b = (await (await tickPOST(new Request("https://app.test/api/tick", { method: "POST", headers: { "x-tick-source": "qstash" } }))).json()) as { skipped?: boolean };
    expect(a.skipped).toBeUndefined();
    expect(b.skipped).toBe(true);
  });
});

describe("demo summary email needs the admin cookie", () => {
  it("anonymous: demo runs, email ignored", async () => {
    const r = await demoPOST(jsonReq("/api/demo", { summaryEmail: "someone@gmail.com" }));
    const b = (await r.json()) as { summaryCopyTo: string | null; summaryEmailIgnored: string | null };
    expect(r.status).toBe(201);
    expect(b.summaryCopyTo).toBeNull();
    expect(b.summaryEmailIgnored).toContain("admin");
  });
});

describe("Gmail budget guard (V-31)", () => {
  it("rejects the whole upload when it would pass EMAIL_DAILY_LIMIT; sends nothing", async () => {
    process.env.EMAIL_DAILY_LIMIT = "2";
    const db = await createMemoryDb();
    const res = await createRun(db, { buffer: roster(["a@gmail.com", "b@gmail.com", "c@gmail.com"]), fileName: "big.xlsx", mode: "live" });
    expect(res.httpStatus).toBe(422);
    const err = (res.body.errors as { code: string; message: string }[])[0];
    expect(err.code).toBe("V-31");
    expect(err.message).toContain("0 of 2 used");
    expect(err.message).toContain("needs 3");
    expect(await db.select().from(messages)).toHaveLength(0);
  });
  it("reserved test domains never count", async () => {
    process.env.EMAIL_DAILY_LIMIT = "1";
    const db = await createMemoryDb();
    const res = await createRun(db, { buffer: roster(["a@example.com", "b@example.com", "c@example.com"]), fileName: "ok.xlsx", mode: "live" });
    expect(res.httpStatus).toBe(201);
  });
});
