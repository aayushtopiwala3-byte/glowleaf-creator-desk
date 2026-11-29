// README screenshots from a clean server (V3 §10).
//   DATABASE_URL=pglite://./.pglite-shots npx next start -p 3200   (in another shell)
//   npx tsx scripts/readme-shots.ts http://localhost:3200
// The local server has no email/scheduler keys, so its setup banners are hidden in captures
// (production has the keys and does not show them).
// Seeds one official upload + one practice campaign played part-way, then captures key screens.

import { chromium } from "@playwright/test";
import { mkdirSync, readFileSync } from "fs";

const BASE = (process.argv[2] ?? "http://localhost:3200").replace(/\/$/, "");
const OUT = "docs/screenshots/v3";
mkdirSync(OUT, { recursive: true });

const post = (path: string, body: unknown) => fetch(`${BASE}${path}`, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify(body) });

(async () => {
  const fd = new FormData();
  fd.append("file", new Blob([new Uint8Array(readFileSync("fixtures/official_template.xlsx"))]), "Glowleaf_Input_Template.xlsx");
  await fetch(`${BASE}/api/runs`, { method: "POST", body: fd, headers: { Accept: "application/json" } });
  const demo = (await (await post("/api/demo", {})).json()) as { runId: string };
  for (let i = 0; i < 3; i++) await post(`/api/sandbox/runs/${demo.runId}/advance`, { minutes: 0.25 });

  const browser = await chromium.launch();
  const shot = async (name: string, path: string, opts: { width?: number; height?: number; full?: boolean; setup?: (p: import("@playwright/test").Page) => Promise<void> } = {}) => {
    const page = await browser.newPage({ viewport: { width: opts.width ?? 1366, height: opts.height ?? 900 }, deviceScaleFactor: 2 });
    await page.goto(`${BASE}${path}`, { waitUntil: "networkidle" });
    await page.addStyleTag({ content: '[data-testid="global-banners"]{display:none!important}' });
    if (opts.setup) await opts.setup(page);
    await page.waitForTimeout(700);
    await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: opts.full ?? false });
    console.log(`saved ${OUT}/${name}.png`);
    await page.close();
  };
  await shot("today", "/?practice=1", { full: true });
  await shot("campaign-board", `/campaigns/${demo.runId}`, { full: true });
  await shot("creator-drawer", `/campaigns/${demo.runId}?creator=INV-104`);
  await shot("new-campaign-preview", "/campaigns/new", { setup: async (p) => {
    await p.getByTestId("upload-input").setInputFiles("fixtures/official_template.xlsx");
    await p.getByTestId("upload-preview").getByText("Glow Serum Launch").waitFor();
  } });
  for (let i = 0; i < 45; i++) await post(`/api/sandbox/runs/${demo.runId}/advance`, { minutes: 0.25 });
  await shot("campaign-wrapped", `/campaigns/${demo.runId}`, { full: true });
  await shot("creators", "/creators?practice=1");
  await shot("mobile-today", "/?practice=1", { width: 390, height: 844 });
  await shot("mobile-campaign", `/campaigns/${demo.runId}`, { width: 390, height: 844 });
  await browser.close();
})();
