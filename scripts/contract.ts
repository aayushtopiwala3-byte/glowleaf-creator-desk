// V3 §0.1 — page + HTTP contract against any base URL (local or production). Run before and after every
// UI phase:   npx tsx scripts/contract.ts http://localhost:3000
// Checks the one-click upload form and data-testids on GET /, that old /runs/{id} and
// /runs/{id}/inv/{inviteId} URLs still render with run-status + summary-text, that every frozen API
// answers with its status code, and that every kept page URL still opens.

import "./test-source";
import { readFileSync } from "fs";

const BASE = (process.argv.find((a) => a.startsWith("http")) ?? "http://localhost:3000").replace(/\/$/, "");
const results: { id: string; pass: boolean; detail: string }[] = [];
const check = (id: string, pass: boolean, detail = "") => {
  results.push({ id, pass, detail });
  console.log(`${pass ? "PASS" : "FAIL"} ${id}${detail ? ` — ${detail}` : ""}`);
};

const html = async (path: string) => {
  const r = await fetch(`${BASE}${path}`, { redirect: "follow" });
  return { status: r.status, text: await r.text() };
};

(async () => {
  console.log(`Contract → ${BASE}\n`);
  // GET / — one-click upload form and every data-testid.
  const home = await html("/");
  check("GET / → 200", home.status === 200, `HTTP ${home.status}`);
  const form = /<form[^>]*data-testid="upload-form"[^>]*>/.exec(home.text)?.[0] ?? /<form[^>]*action="\/api\/runs"[^>]*>/.exec(home.text)?.[0] ?? "";
  check("upload form posts multipart to /api/runs", /action="\/api\/runs"/.test(form) && /method="post"/i.test(form) && /multipart\/form-data/.test(form), form.slice(0, 160));
  check('file input name="file"', /<input[^>]*type="file"[^>]*name="file"|<input[^>]*name="file"[^>]*type="file"/.test(home.text));
  for (const id of ["upload-form", "upload-input", "upload-submit", "template-download", "demo-start"]) check(`GET / has data-testid="${id}"`, home.text.includes(`data-testid="${id}"`));

  // Upload the official template through the API and follow the old URLs.
  const fd = new FormData();
  fd.append("file", new Blob([new Uint8Array(readFileSync("fixtures/official_template.xlsx"))]), "Glowleaf_Input_Template.xlsx");
  const up = await fetch(`${BASE}/api/runs`, { method: "POST", body: fd, headers: { Accept: "application/json" } });
  const ub = (await up.json()) as { runId?: string; links?: { run: string }; accepted?: boolean };
  check("POST /api/runs official → 201", up.status === 201 && ub.accepted === true, `HTTP ${up.status}`);
  check("links.run points to /runs/{id}", ub.links?.run === `/runs/${ub.runId}`, ub.links?.run ?? "");
  const run = await html(`/runs/${ub.runId}`);
  check("/runs/{id} renders", run.status === 200, `HTTP ${run.status}`);
  check('/runs/{id} has data-testid="run-status"', run.text.includes('data-testid="run-status"'));
  check('/runs/{id} has data-testid="summary-text"', run.text.includes('data-testid="summary-text"'));
  // V4 §2: while running, the page says "Still talking" where the API preview says PENDING (checked below).
  check("/runs/{id} shows the summary preview line (\"Still talking\" on screen)", run.text.includes("INV-001 | Still talking | -"));
  const uploaded = await html(`/runs/${ub.runId}?uploaded=1`);
  check('/runs/{id}?uploaded=1 has data-testid="upload-result"', uploaded.text.includes('data-testid="upload-result"'));
  const inv = await html(`/runs/${ub.runId}/inv/INV-001`);
  check("/runs/{id}/inv/INV-001 renders", inv.status === 200, `HTTP ${inv.status}`);

  // Rejected file.
  const bad = new FormData();
  bad.append("file", new Blob([new TextEncoder().encode("not,excel")]), "x.csv");
  const br = await fetch(`${BASE}/api/runs`, { method: "POST", body: bad, headers: { Accept: "application/json" } });
  const bb = (await br.json()) as { runId?: string };
  check("POST /api/runs not-Excel → 422", br.status === 422, `HTTP ${br.status}`);
  if (bb.runId) {
    const rj = await html(`/runs/${bb.runId}`);
    check("rejected /runs/{id} renders with upload-result", rj.status === 200 && rj.text.includes('data-testid="upload-result"'), `HTTP ${rj.status}`);
  }

  // Frozen APIs.
  const status = async (method: string, path: string, body?: unknown) => (await fetch(`${BASE}${path}`, { method, headers: body ? { "Content-Type": "application/json", Accept: "application/json" } : { Accept: "application/json" }, body: body ? JSON.stringify(body) : undefined })).status;
  check("GET /api/runs → 200", (await status("GET", "/api/runs")) === 200);
  check("GET /api/runs/{id} → 200", (await status("GET", `/api/runs/${ub.runId}`)) === 200);
  const sum = await fetch(`${BASE}/api/runs/${ub.runId}/summary`);
  check("GET /api/runs/{id}/summary → text/plain + X-Summary-Final", sum.status === 200 && (sum.headers.get("content-type") ?? "").includes("text/plain") && sum.headers.has("x-summary-final"));
  check("API summary preview keeps PENDING (unchanged)", (await (await fetch(`${BASE}/api/runs/${ub.runId}/summary`)).text()) === "INV-001 | PENDING | -");
  check("POST sandbox replies on a live run → 403", (await status("POST", `/api/sandbox/runs/${ub.runId}/replies`, { inviteId: "INV-001", body: "yes" })) === 403);
  check("POST sandbox advance on a live run → 403", (await status("POST", `/api/sandbox/runs/${ub.runId}/advance`, { minutes: 1 })) === 403);
  check("POST /api/demo → 201", (await status("POST", "/api/demo", {})) === 201);
  check("POST /api/tick → 200", (await status("POST", "/api/tick")) === 200);
  check("POST /api/cron/tick without auth → 401", (await status("POST", "/api/cron/tick")) === 401);
  check("GET /api/health → 200/503", [200, 503].includes(await status("GET", "/api/health")));

  // Kept page URLs.
  for (const p of ["/sandbox", "/outbox", "/evals", "/health", "/why", "/api-docs", "/settings", "/Glowleaf_Input_Template.xlsx"]) {
    const r = await fetch(`${BASE}${p}`);
    check(`${p} → 200`, r.status === 200, `HTTP ${r.status}`);
  }

  const failed = results.filter((r) => !r.pass);
  console.log(`\n${results.length - failed.length}/${results.length} contract checks passed`);
  process.exit(failed.length ? 1 : 0);
})();
