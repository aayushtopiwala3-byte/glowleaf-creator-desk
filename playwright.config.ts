import { defineConfig, devices } from "@playwright/test";

// Founder journeys (V3 §9.3). Runs against E2E_BASE_URL (default: a local server on :3000).
//   npx playwright test                         # local (start `npm run dev` first)
//   E2E_BASE_URL=https://glowleaf-creator-desk.vercel.app npx playwright test
export default defineConfig({
  testDir: "tests/e2e",
  timeout: 120_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: { baseURL: process.env.E2E_BASE_URL ?? "http://localhost:3000", trace: "retain-on-failure" },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1366, height: 900 } }, grepInvert: /@mobile/ },
    { name: "mobile", use: { ...devices["Pixel 7"], viewport: { width: 375, height: 812 } }, grep: /@mobile/ },
  ],
});
