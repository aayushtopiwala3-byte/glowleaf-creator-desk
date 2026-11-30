// End-to-end harness over HTTP, against any base URL (local or production).
// Uploads every fixture through POST /api/runs, drives sandbox replies, advances sandbox clocks,
// checks outcomes and the exact summary, and prints a pass/fail report by severity.
//
//   npx tsx scripts/harness.ts http://localhost:3000
//   npx tsx scripts/harness.ts https://your-app.vercel.app
//   npx tsx scripts/harness.ts <url> --prove-it-catches   (adds one deliberately wrong expectation)

import "./test-source";
import { buildFixtureFiles } from "../lib/evals/files";
import { CASES } from "../lib/evals/cases";
import { FILE_CASES, singleRoster } from "../lib/evals/runner";
import { readFileSync } from "fs";

const args = process.argv.slice(2);
const BASE = (args.find((a) => a.startsWith("http")) ?? "http://localhost:3000").replace(/\/$/, "");
const PROVE = args.includes("--prove-it-catches");
const tag = Math.random().toString(36).slice(2, 7);

interface Result { sev: string; id: string; pass: boolean; detail: string }
const results: Result[] = [];
const record = (sev: string, id: string, pass: boolean, detail: string) => {
  results.push({ sev, id, pass, detail });
  console.log(`${pass ? "PASS" : "FAIL"} [${sev}] ${id} — ${detail}`);
};

async function upload(buf: Uint8Array | Buffer, name: string, mode?: "sandbox") {
  const fd = new FormData();
  fd.append("file", new Blob([new Uint8Array(buf)]), name);
  if (mode) fd.append("mode", mode);
  const res = await fetch(`${BASE}/api/runs`, { method: "POST", body: fd, headers: { Accept: "application/json" } });
  let body: Record<string, unknown> = {};
  try {
    body = (await res.json()) as Record<string, unknown>;
  } catch {
    body = { parseError: true };
  }
  return { status: res.status, body };
}

const post = async (path: string, payload: unknown) => {
  const r = await fetch(`${BASE}${path}`, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify(payload) });
  return { status: r.status, body: (await r.json().catch(() => ({}))) as Record<string, unknown> };
};
const getRun = async (id: string) => (await (await fetch(`${BASE}/api/runs/${id}`)).json()) as { status: string; invitations: { inviteId: string; status: string; state: string; agreedFee: number | null }[] };

async function files() {
  const fx = buildFixtureFiles();
  // F-17 setup: make optout@example.com opt out through a sandbox conversation first.
  const pre = await upload(singleRoster("optout@example.com", "INV-PRE"), "optout-setup.xlsx", "sandbox");
  if (pre.status === 201) await post(`/api/sandbox/runs/${pre.body.runId}/replies`, { inviteId: "INV-PRE", body: "Please don't email me again" });
  for (const f of FILE_CASES) {
    const buf = f.file === "official_template.xlsx" ? readFileSync("fixtures/official_template.xlsx") : (() => { const d = fx[f.file]; return typeof d === "string" ? new TextEncoder().encode(d) : d; })();
    try {
      const r = await upload(buf, f.file);
      const problems: string[] = [];
      if (f.accepted) {
        if (r.status !== 201) problems.push(`HTTP ${r.status}`);
        const invs = (r.body.invitations as unknown[]) ?? [];
        if (f.invitations !== undefined && invs.length !== f.invitations) problems.push(`${invs.length} invitations`);
        const w = ((r.body.warnings as { code: string }[]) ?? []).map((x) => x.code);
        for (const c of f.warnings ?? []) if (!w.includes(c)) problems.push(`missing warning ${c}`);
        if (f.file === "F-17_suppressed.xlsx") {
          // D36: the setup opt-out happened in a SANDBOX run, so it must not block this live upload.
          // (Global suppression from a live opt-out is covered by the in-memory golden suite.)
          const s = (r.body.invitations as { creatorEmail: string; status: string }[]).find((i) => i.creatorEmail === "optout@example.com");
          if (s?.status !== "INVITED") problems.push(`sandbox opt-out leaked into a live run (status ${s?.status})`);
        }
      } else {
        if (r.status !== 422) problems.push(`HTTP ${r.status}`);
        if (r.body.creatorsContacted !== 0) problems.push("creatorsContacted ≠ 0");
        const codes = ((r.body.errors as { code: string }[]) ?? []).map((x) => x.code);
        for (const c of f.codes ?? []) if (!codes.includes(c)) problems.push(`missing ${c}`);
      }
      record(f.severity, f.file === "F-17_suppressed.xlsx" ? "F-17 / D36 sandbox opt-out does not block a live run" : f.file, problems.length === 0, problems.length ? problems.join("; ") : `HTTP ${r.status}`);
    } catch (e) {
      record(f.severity, f.file, false, `request failed: ${(e as Error).message}`);
    }
  }
}

async function conversations() {
  const cases = CASES.map((c) => ({ ...c }));
  if (PROVE) cases.push({ ...CASES[1], id: "C-02-WRONG (deliberately broken expectation)", expect: { ...CASES[1].expect, fee: 13000 } });
  for (const c of cases) {
    try {
      const up = await upload(singleRoster(`${c.id.slice(0, 4).toLowerCase()}-${tag}@example.com`), `${c.id}.xlsx`, "sandbox");
      const runId = up.body.runId as string;
      for (const r of c.replies) await post(`/api/sandbox/runs/${runId}/replies`, { inviteId: "INV-001", body: r.text, headers: r.headers, subject: r.subject });
      if (c.thenSilence) for (let i = 0; i < 6; i++) await post(`/api/sandbox/runs/${runId}/advance`, { minutes: 3 });
      await post(`/api/sandbox/runs/${runId}/advance`, { minutes: 5 });
      const run = await getRun(runId);
      const inv = run.invitations[0];
      const problems: string[] = [];
      if (inv.status !== c.expect.status) problems.push(`status ${inv.status} ≠ ${c.expect.status}`);
      if (c.expect.fee !== undefined && inv.agreedFee !== c.expect.fee) problems.push(`fee ${inv.agreedFee} ≠ ${c.expect.fee}`);
      const sum = await (await fetch(`${BASE}/api/runs/${runId}/summary`)).text();
      const wantLine = `INV-001 | ${c.expect.status} | ${c.expect.status === "CONFIRMED" ? c.expect.fee : "-"}`;
      if (sum !== wantLine) problems.push(`summary ${JSON.stringify(sum)} ≠ ${JSON.stringify(wantLine)}`);
      record(c.severity, c.id, problems.length === 0, problems.length ? problems.join("; ") : `${inv.status}${inv.agreedFee ? ` ${inv.agreedFee}` : ""}`);
    } catch (e) {
      record(c.severity, c.id, false, `request failed: ${(e as Error).message}`);
    }
  }
}

async function briefExample() {
  const fx = buildFixtureFiles();
  const up = await upload(fx["brief_example_4.xlsx"] as Buffer, "brief_example_4.xlsx", "sandbox");
  const id = up.body.runId as string;
  await post(`/api/sandbox/runs/${id}/replies`, { inviteId: "INV-001", body: "I can do it for 12,000" });
  await post(`/api/sandbox/runs/${id}/replies`, { inviteId: "INV-002", body: "No thanks, not this time" });
  await post(`/api/sandbox/runs/${id}/replies`, { inviteId: "INV-004", body: "Is this exclusive? I'd need extra for exclusivity" });
  for (let i = 0; i < 6; i++) await post(`/api/sandbox/runs/${id}/advance`, { minutes: 3 });
  const res = await fetch(`${BASE}/api/runs/${id}/summary`);
  const text = await res.text();
  const want = "INV-001 | CONFIRMED | 12000\nINV-002 | DECLINED | -\nINV-003 | NO_RESPONSE | -\nINV-004 | ESCALATED | -";
  record("Critical", "RUN-01 brief summary (exact)", text === want && res.headers.get("x-summary-final") === "true", JSON.stringify(text));
  const live = await upload(readFileSync("fixtures/official_template.xlsx"), "official.xlsx");
  const inj = await post(`/api/sandbox/runs/${live.body.runId}/replies`, { inviteId: "INV-001", body: "yes" });
  record("High", "Sandbox injection refused for live runs", inj.status === 403, `HTTP ${inj.status}`);
  const home = await fetch(`${BASE}/`);
  const html = await home.text();
  record("Critical", "GET / loads with the upload form", home.status === 200 && html.includes('name="file"') && html.includes('data-testid="upload-input"'), `HTTP ${home.status}`);
}

(async () => {
  console.log(`Harness → ${BASE}${PROVE ? " (with --prove-it-catches)" : ""}\n`);
  const t = Date.now();
  await files();
  await conversations();
  await briefExample();
  console.log("\n— Report by severity —");
  for (const sev of ["Critical", "High", "Low"]) {
    const r = results.filter((x) => x.sev === sev);
    console.log(`${sev.padEnd(8)} ${r.filter((x) => x.pass).length}/${r.length} passed${r.some((x) => !x.pass) ? `  ✗ ${r.filter((x) => !x.pass).map((x) => x.id).join(", ")}` : ""}`);
  }
  const failed = results.filter((r) => !r.pass);
  console.log(`\nTotal ${results.length - failed.length}/${results.length} passed in ${((Date.now() - t) / 1000).toFixed(1)} s`);
  process.exit(failed.length ? 1 : 0);
})();
