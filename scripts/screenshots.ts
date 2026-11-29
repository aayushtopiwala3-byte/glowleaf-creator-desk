// Screenshots of the main pages (desktop + 375 px) into docs/screenshots/<label>/.
//   npx tsx scripts/screenshots.ts http://localhost:3000 v2-baseline
// Creates a practice campaign and plays it forward so the campaign pages have content.

import { chromium } from "@playwright/test";
import { mkdirSync } from "fs";

const BASE = (process.argv[2] ?? "http://localhost:3000").replace(/\/$/, "");
const LABEL = process.argv[3] ?? "current";
const OUT = `docs/screenshots/${LABEL}`;
mkdirSync(OUT, { recursive: true });

(async () => {
  const demo = (await (await fetch(`${BASE}/api/demo`, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: "{}" })).json()) as { runId: string };
  for (let i = 0; i < 40; i++) await fetch(`${BASE}/api/sandbox/runs/${demo.runId}/advance`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ minutes: 0.25 }) });
  const pages: [string, string][] = [
    ["home", "/"],
    ["campaign", `/runs/${demo.runId}`],
    ["creator", `/runs/${demo.runId}/inv/INV-104`],
    ["campaigns", "/campaigns"],
    ["creators", "/creators"],
    ["messages", "/messages"],
    ["settings", "/settings"],
    ["health", "/health"],
  ];
  const browser = await chromium.launch();
  for (const [vw, size] of [["desktop", { width: 1366, height: 900 }], ["mobile", { width: 375, height: 812 }]] as const) {
    const page = await browser.newPage({ viewport: size });
    for (const [name, path] of pages) {
      const res = await page.goto(`${BASE}${path}`, { waitUntil: "networkidle" }).catch(() => null);
      if (!res || res.status() >= 400) {
        console.log(`skip ${name} (${res?.status() ?? "error"})`);
        continue;
      }
      await page.waitForTimeout(600);
      await page.screenshot({ path: `${OUT}/${name}-${vw}.png`, fullPage: true });
      console.log(`saved ${OUT}/${name}-${vw}.png`);
    }
    await page.close();
  }
  await browser.close();
})();
