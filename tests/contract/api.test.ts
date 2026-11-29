// V3 §0.1 — the grading contract, frozen. Exact status codes and JSON key sets for every public
// endpoint the grading script may touch. Any change here is a bug, not a refactor.

import { describe, expect, it, beforeAll } from "vitest";
import { readFileSync } from "fs";
import { asc, eq } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { messages, runs, summaries } from "@/lib/db/schema";
import { POST as runsPOST, GET as runsGET } from "@/app/api/runs/route";
import { GET as runGET } from "@/app/api/runs/[runId]/route";
import { GET as summaryGET } from "@/app/api/runs/[runId]/summary/route";
import { POST as repliesPOST } from "@/app/api/sandbox/runs/[runId]/replies/route";
import { POST as advancePOST } from "@/app/api/sandbox/runs/[runId]/advance/route";
import { POST as demoPOST } from "@/app/api/demo/route";
import { POST as tickPOST } from "@/app/api/tick/route";
import { POST as cronPOST } from "@/app/api/cron/tick/route";
import { GET as healthGET } from "@/app/api/health/route";
import { buildFixtureFiles } from "@/lib/evals/files";

const keys = (o: object) => Object.keys(o).sort();
let ipN = 0;
const upload = async (buf: Uint8Array | Buffer, name: string, mode?: "sandbox") => {
  const fd = new FormData();
  fd.append("file", new Blob([new Uint8Array(buf)]), name);
  if (mode) fd.append("mode", mode);
  const res = await runsPOST(new Request("https://app.test/api/runs", { method: "POST", body: fd, headers: { Accept: "application/json", "x-forwarded-for": `10.0.0.${++ipN}` } }));
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
};
const ctx = (runId: string) => ({ params: Promise.resolve({ runId }) });
const post = (url: string, body: unknown, headers: Record<string, string> = {}) =>
  new Request(`https://app.test${url}`, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json", ...headers }, body: JSON.stringify(body) });

const OFFICIAL = readFileSync("fixtures/official_template.xlsx");
const files = buildFixtureFiles();

beforeAll(async () => {
  await getDb();
});

describe("POST /api/runs", () => {
  it("official template → 201 with the frozen key set", async () => {
    const r = await upload(OFFICIAL, "Glowleaf_Input_Template.xlsx");
    expect(r.status).toBe(201);
    expect(keys(r.body)).toEqual(["accepted", "deadlineAt", "invitations", "invitesSent", "links", "message", "mode", "runId", "status", "warnings"]);
    expect(r.body.accepted).toBe(true);
    expect(r.body.status).toBe("ACTIVE");
    expect(r.body.invitesSent).toBe(1);
    const inv = (r.body.invitations as Record<string, unknown>[])[0];
    expect(keys(inv)).toEqual(["creatorEmail", "inviteId", "status"]);
    expect(inv).toEqual({ inviteId: "INV-001", creatorEmail: "riya.kapoor@example.com", status: "INVITED" });
    const links = r.body.links as Record<string, string>;
    expect(links).toEqual({ run: `/runs/${r.body.runId}`, status: `/api/runs/${r.body.runId}`, summary: `/api/runs/${r.body.runId}/summary` });
    expect(r.body.message).toBe("Accepted — 1 invitation sent (simulated: reserved test domain)");
  });

  it("broken file → 422 with every error and the frozen key set", async () => {
    const r = await upload(files["F-13_many_errors.xlsx"] as Buffer, "F-13.xlsx");
    expect(r.status).toBe(422);
    expect(keys(r.body)).toEqual(["accepted", "creatorsContacted", "errorCount", "errors", "links", "managerNotice", "managerNotified", "message", "runId", "status", "warnings"]);
    expect(r.body).toMatchObject({ accepted: false, status: "REJECTED", creatorsContacted: 0, errorCount: 5, message: "Rejected — nothing was sent to creators" });
    for (const e of r.body.errors as Record<string, unknown>[]) expect(keys(e)).toEqual(["code", "field", "fix", "level", "message", "row", "sheet", "value"]);
  });

  it("not an Excel file / no file → 422, never 500", async () => {
    expect((await upload(new TextEncoder().encode("a,b\n1,2"), "x.csv")).status).toBe(422);
    const fd = new FormData();
    fd.append("foo", "bar");
    const r = await runsPOST(new Request("https://app.test/api/runs", { method: "POST", body: fd, headers: { Accept: "application/json", "x-forwarded-for": "10.9.9.9" } }));
    expect(r.status).toBe(422);
  });

  it("mode=sandbox → 201, mode sandbox", async () => {
    const r = await upload(OFFICIAL, "x.xlsx", "sandbox");
    expect(r.status).toBe(201);
    expect(r.body.mode).toBe("sandbox");
  });

  it("browser form post (Accept: text/html) → 303 to /runs/{id}", async () => {
    const fd = new FormData();
    fd.append("file", new Blob([new Uint8Array(OFFICIAL)]), "x.xlsx");
    const r = await runsPOST(new Request("https://app.test/api/runs", { method: "POST", body: fd, headers: { Accept: "text/html", "x-forwarded-for": "10.8.8.8" } }));
    expect(r.status).toBe(303);
    expect(r.headers.get("location")).toMatch(/\/runs\/[0-9a-f-]{36}$/);
  });
});

describe("GET /api/runs and /api/runs/{id}", () => {
  it("list shape", async () => {
    const r = await runsGET();
    const b = (await r.json()) as { runs: Record<string, unknown>[] };
    expect(r.status).toBe(200);
    expect(keys(b)).toEqual(["runs"]);
    expect(keys(b.runs[0])).toEqual(["fileName", "links", "mode", "runId", "status", "uploadedAt"]);
  });

  it("run shape, invitation shape, 404 for unknown", async () => {
    const up = await upload(OFFICIAL, "x.xlsx");
    const r = await runGET(new Request("https://app.test/x"), ctx(up.body.runId as string));
    expect(r.status).toBe(200);
    const b = (await r.json()) as Record<string, unknown>;
    expect(keys(b)).toEqual(["clockNow", "completedAt", "counts", "deadlineAt", "errors", "fileName", "invitations", "links", "mode", "runId", "settings", "status", "summary", "uploadedAt", "warnings"]);
    const inv = (b.invitations as Record<string, unknown>[])[0];
    expect(keys(inv)).toEqual(["agreedFee", "creatorEmail", "creatorId", "creatorName", "currentOffer", "flags", "inviteId", "managerEmail", "maxFee", "nextTimer", "reason", "standardFee", "state", "status"]);
    expect(inv.status).toBe("PENDING");
    expect(keys(b.summary as object)).toEqual(["final", "text"]);
    expect((await runGET(new Request("https://app.test/x"), ctx("nope"))).status).toBe(404);
  });
});

describe("summary endpoint and sandbox endpoints", () => {
  it("sandbox reply + advance → final summary, byte-identical to the email body, X-Summary-Final", async () => {
    const up = await upload(files["brief_example_4.xlsx"] as Buffer, "brief.xlsx", "sandbox");
    const id = up.body.runId as string;
    const pre = await summaryGET(new Request(`https://app.test/api/runs/${id}/summary`), ctx(id));
    expect(pre.headers.get("content-type")).toContain("text/plain");
    expect(pre.headers.get("x-summary-final")).toBe("false");

    const say = async (inviteId: string, body: string) => repliesPOST(post(`/api/sandbox/runs/${id}/replies`, { inviteId, body }), ctx(id));
    const r1 = await say("INV-001", "I can do it for 12,000");
    expect(r1.status).toBe(200);
    const b1 = (await r1.json()) as Record<string, unknown>;
    expect(keys(b1)).toEqual(["invitation", "ok", "result"]);
    expect(keys(b1.invitation as object)).toEqual(["agreedFee", "inviteId", "state", "status"]);
    await say("INV-002", "No thanks, not this time");
    await say("INV-004", "Is this exclusive? I'd need extra for exclusivity");
    let adv: Record<string, unknown> = {};
    for (let i = 0; i < 6; i++) {
      const a = await advancePOST(post(`/api/sandbox/runs/${id}/advance`, { minutes: 3 }), ctx(id));
      expect(a.status).toBe(200);
      adv = (await a.json()) as Record<string, unknown>;
    }
    expect(keys(adv)).toEqual(["advancedMinutes", "counts", "ok", "summariesSent", "totalOffsetMin", "transitions"]);

    const fin = await summaryGET(new Request(`https://app.test/api/runs/${id}/summary`), ctx(id));
    const text = await fin.text();
    expect(fin.headers.get("x-summary-final")).toBe("true");
    expect(text).toBe("INV-001 | CONFIRMED | 12000\nINV-002 | DECLINED | -\nINV-003 | NO_RESPONSE | -\nINV-004 | ESCALATED | -");
    const db = await getDb();
    const sent = (await db.select().from(summaries).where(eq(summaries.runId, id)))[0];
    const mail = (await db.select().from(messages).where(eq(messages.id, sent.messageId!)))[0];
    expect(mail.subject).toBe("Creator outreach summary");
    expect(mail.bodyText).toBe(text);
    expect(mail.bodyHtml).toBe(`<pre>${text}</pre>`);
    const esc = (await db.select().from(messages).where(eq(messages.kind, "escalation")).orderBy(asc(messages.createdAt))).filter((m) => m.runId === id);
    expect(esc.map((m) => m.subject)).toEqual(["ESCALATION [INV-004]"]);
  });

  it("sandbox endpoints refuse live runs (403); rejected run summary → 409; unknown → 404", async () => {
    const live = await upload(OFFICIAL, "x.xlsx");
    const id = live.body.runId as string;
    expect((await repliesPOST(post(`/api/sandbox/runs/${id}/replies`, { inviteId: "INV-001", body: "yes" }), ctx(id))).status).toBe(403);
    expect((await advancePOST(post(`/api/sandbox/runs/${id}/advance`, { minutes: 5 }), ctx(id))).status).toBe(403);
    const bad = await upload(files["F-05_unknown_creator.xlsx"] as Buffer, "f5.xlsx");
    expect((await summaryGET(new Request("https://app.test/s"), ctx(bad.body.runId as string))).status).toBe(409);
    expect((await summaryGET(new Request("https://app.test/s"), ctx("nope"))).status).toBe(404);
  });
});

describe("demo, tick, cron, health", () => {
  it("POST /api/demo → 201 with frozen keys", async () => {
    const r = await demoPOST(post("/api/demo", {}));
    expect(r.status).toBe(201);
    expect(keys((await r.json()) as object)).toEqual(["invalidSummaryEmail", "links", "runId", "summaryCopyTo", "summaryEmailIgnored"]);
  });
  it("POST /api/tick → 200 (report or skipped)", async () => {
    const r = await tickPOST(new Request("https://app.test/api/tick", { method: "POST" }));
    expect(r.status).toBe(200);
    const b = (await r.json()) as Record<string, unknown>;
    expect(b.skipped === true || Array.isArray(b.errors)).toBe(true);
  });
  it("POST /api/cron/tick → 401 without auth, 200 with Bearer CRON_SECRET", async () => {
    expect((await cronPOST(new Request("https://app.test/api/cron/tick", { method: "POST" }))).status).toBe(401);
    process.env.CRON_SECRET = "contract-secret";
    const ok = await cronPOST(new Request("https://app.test/api/cron/tick", { method: "POST", headers: { Authorization: "Bearer contract-secret" } }));
    delete process.env.CRON_SECRET;
    expect(ok.status).toBe(200);
  });
  it("GET /api/health → JSON with ok, dbOk, commit", async () => {
    const r = await healthGET();
    expect([200, 503]).toContain(r.status);
    const b = (await r.json()) as Record<string, unknown>;
    for (const k of ["ok", "dbOk", "commit", "tickStale", "ticksBySource", "envProblems"]) expect(b).toHaveProperty(k);
    void runs;
  });
});
