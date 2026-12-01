// V4 §7 copy lint: crawl every founder page on a seeded dev server and fail if any system word, code or
// raw field name is visible. Allowed only inside the exact summary lines and on Under the hood pages.
//
//   COPY_LINT_BASE_URL=http://localhost:3200 npx vitest run tests/copy-lint.test.ts
//
// Seeding goes through the public API WITHOUT the test-source header (so it shows up like a founder's
// data): the official template, the F-15 injection file, the messy F-02 file (tidy-ups), a rejected
// F-05 file, a practice upload of the official file, and a full practice campaign with one decision.
// Skipped when COPY_LINT_BASE_URL is not set (it needs a running server, never production).

import { describe, expect, it } from "vitest";
import { readFileSync } from "fs";
import { buildFixtureFiles } from "@/lib/evals/files";

const BASE = (process.env.COPY_LINT_BASE_URL ?? "").replace(/\/$/, "");

/** [label, pattern] — codes are case-sensitive; system words match whole words, any case. */
export const BANNED: [string, RegExp][] = [
  ["R-0", /R-0/],
  ["R-1", /R-1/],
  ["D8", /\bD8\b/],
  ["Check 5", /Check 5/],
  ["guard", /\bguard\b/i],
  ["checker", /\bchecker\b/i],
  ["simulated", /\bsimulated\b/i],
  ["reserved", /\breserved\b/i],
  ["sandbox", /\bsandbox\b/i],
  ["tick", /\btick\b/i],
  ["INVITED", /INVITED/],
  ["COUNTERED", /COUNTERED/],
  ["CLARIFYING", /CLARIFYING/],
  ["PENDING", /PENDING/],
  ["_id", /_id\b/],
  ["_email", /_email\b/],
  ["_fee", /_fee\b/],
  ["post_deadline", /post_deadline/],
  ["N-0", /\bN-0/],
  ["V-0", /\bV-0/],
  ["V-1", /\bV-1/],
  ["V-2", /\bV-2/],
  ["Gemini", /Gemini/i],
];

/** Visible text of server-rendered HTML: no scripts, styles, tags or attributes; summary lines removed. */
export function visibleText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<template[\s\S]*?<\/template>/gi, " ")
    .replace(/<pre[^>]*data-testid="summary-text"[\s\S]*?<\/pre>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ");
}

export function lint(text: string): { word: string; context: string }[] {
  const hits: { word: string; context: string }[] = [];
  for (const [word, re] of BANNED) {
    const g = new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g");
    for (const m of text.matchAll(g)) hits.push({ word, context: text.slice(Math.max(0, m.index! - 50), m.index! + 50).trim() });
  }
  return hits;
}

const get = async (path: string) => {
  const r = await fetch(`${BASE}${path}`, { headers: { Accept: "text/html" } });
  return { status: r.status, html: await r.text() };
};
const post = async (path: string, body: unknown) => (await fetch(`${BASE}${path}`, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify(body) })).json() as Promise<Record<string, unknown>>;
const upload = async (buf: Uint8Array, name: string, mode?: "sandbox") => {
  const fd = new FormData();
  fd.append("file", new Blob([new Uint8Array(buf)]), name);
  if (mode) fd.append("mode", mode);
  return (await (await fetch(`${BASE}/api/runs`, { method: "POST", body: fd, headers: { Accept: "application/json" } })).json()) as { runId: string };
};

describe.skipIf(!BASE)("copy lint (founder pages say it like a founder)", () => {
  it("no codes, system words or raw field names on any founder page", { timeout: 600_000 }, async () => {
    const fx = buildFixtureFiles();
    const file = (n: string) => {
      const d = fx[n];
      return typeof d === "string" ? new TextEncoder().encode(d) : new Uint8Array(d);
    };
    const official = new Uint8Array(readFileSync("fixtures/official_template.xlsx"));
    const runIds: string[] = [];
    runIds.push((await upload(official, "Glowleaf_Input_Template.xlsx")).runId);
    runIds.push((await upload(file("F-15_injection_fields.xlsx"), "F-15_injection_fields.xlsx")).runId);
    runIds.push((await upload(file("F-02_messy_ok.xlsx"), "F-02_messy_ok.xlsx")).runId);
    runIds.push((await upload(file("F-05_unknown_creator.xlsx"), "F-05_unknown_creator.xlsx")).runId);
    runIds.push((await upload(official, "my-roster.xlsx", "sandbox")).runId);
    const demo = (await post("/api/demo", {})) as { runId: string };
    runIds.push(demo.runId);
    const mid = (await post("/api/demo", {})) as { runId: string }; // a practice campaign left mid-way
    runIds.push(mid.runId);
    for (let i = 0; i < 3; i++) await post(`/api/sandbox/runs/${mid.runId}/advance`, { minutes: 0.25 });
    for (let i = 0; i < 48; i++) await post(`/api/sandbox/runs/${demo.runId}/advance`, { minutes: 0.25 });
    // one decision so the drawer shows a resolution
    const run = (await (await fetch(`${BASE}/api/runs/${demo.runId}`)).json()) as { invitations: { inviteId: string; creatorEmail: string; state: string }[] };
    // V5 B: a late reply on a closed invitation (acknowledgement + "Replied after the campaign closed…").
    const closed = run.invitations.find((i) => i.state === "CONFIRMED");
    if (closed) await post(`/api/sandbox/runs/${demo.runId}/replies`, { inviteId: closed.inviteId, body: "Actually, could we make it 13,000?" });

    const pages = ["/", "/?practice=1", "/campaigns", "/campaigns?f=practice", "/campaigns?f=rejected", "/campaigns/new", "/creators", "/creators?practice=1", "/messages", "/messages?practice=1", "/messages?filter=needs&practice=1", "/settings"];
    for (const id of runIds) {
      pages.push(`/campaigns/${id}`, `/campaigns/${id}?view=list`, `/runs/${id}?uploaded=1`);
      const r = (await (await fetch(`${BASE}/api/runs/${id}`)).json()) as { invitations?: { inviteId: string; creatorEmail: string }[] };
      for (const inv of r.invitations ?? []) pages.push(`/campaigns/${id}?creator=${encodeURIComponent(inv.inviteId)}`);
    }
    for (const inv of run.invitations.slice(0, 4)) pages.push(`/creators/${encodeURIComponent(inv.creatorEmail)}`);
    pages.push(`/creators/${encodeURIComponent("riya.kapoor@example.com")}`);

    const report: string[] = [];
    let total = 0;
    for (const p of pages) {
      const { status, html } = await get(p);
      if (status !== 200) continue; // e.g. a creator profile that doesn't exist
      const hits = lint(visibleText(html));
      total += hits.length;
      if (hits.length) report.push(`${p}\n${hits.map((h) => `    ${h.word}: …${h.context}…`).join("\n")}`);
    }
    console.log(`copy-lint: ${pages.length} founder pages crawled, ${total} banned string(s) found${report.length ? `\n${report.join("\n")}` : ""}`);
    expect(report).toEqual([]);
  });
});
