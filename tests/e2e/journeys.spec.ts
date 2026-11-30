import { expect, test, type Page, type APIRequestContext } from "@playwright/test";

const TEMPLATE = "fixtures/official_template.xlsx";

async function uploadOfficial(page: Page) {
  await page.goto("/");
  await expect(page.getByTestId("upload-form")).toBeVisible();
  await page.getByTestId("upload-input").setInputFiles(TEMPLATE);
  await page.getByTestId("upload-submit").click();
  const result = page.getByTestId("upload-result");
  await expect(result).toBeVisible();
  await expect(result).toHaveAttribute("data-accepted", "true");
  await expect(result).toContainText("on its way");
  await page.waitForURL(/\/runs\/[0-9a-f-]{36}\?uploaded=1/);
  await expect(page.getByTestId("run-status")).toBeVisible();
  // V4 §2: the running preview says "Still talking" on screen (the API keeps PENDING)
  await expect(page.getByTestId("summary-text")).toHaveText("INV-001 | Still talking | -");
  await expect(page.getByTestId("upload-result")).toContainText("Accepted — 1 invitation sent");
}

async function fastForward(request: APIRequestContext, runId: string, steps = 48) {
  for (let i = 0; i < steps; i++) await request.post(`/api/sandbox/runs/${runId}/advance`, { data: { minutes: 0.25 } });
}

test("(a) a stranger uploads the official template with one click and lands on the campaign", async ({ page }) => {
  await uploadOfficial(page);
  await expect(page.getByTestId("campaign-title")).toHaveText("Glow Serum Launch");
});

test("(e) @mobile the same one-click upload at 375 px, no horizontal scroll", async ({ page }) => {
  await uploadOfficial(page);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  await expect(page.getByRole("navigation", { name: "Main (mobile)" })).toBeVisible();
});

test("(b)+(c) practice campaign plays to wrapped; decline an escalation in one tap; summary unchanged", async ({ page, request }) => {
  await page.goto("/");
  await page.getByTestId("demo-start").click();
  await page.waitForURL(/\/campaigns\/[0-9a-f-]{36}$/);
  const runId = page.url().split("/").pop()!;
  await expect(page.getByTestId("practice-ribbon")).toBeVisible();

  await fastForward(request, runId);
  await page.reload();
  const ring = page.getByTestId("glow-ring");
  await expect(ring).toHaveAttribute("data-done", "8");
  await expect(ring).toHaveAttribute("data-total", "8");
  await expect(page.getByTestId("run-status")).toHaveAttribute("data-status", "COMPLETE");
  const expected = ["INV-101 | CONFIRMED | 10000", "INV-102 | CONFIRMED | 12000", "INV-103 | CONFIRMED | 15000", "INV-104 | DECLINED | -", "INV-105 | ESCALATED | -", "INV-106 | DECLINED | -", "INV-107 | DECLINED | -", "INV-108 | NO_RESPONSE | -"].join("\n");
  await expect(page.getByTestId("summary-text")).toHaveText(expected);
  await expect(page.getByTestId("summary-text")).toHaveAttribute("data-final", "true");

  // (c) Needs you → Decline politely → drafted email shown → Send → resolved
  const card = page.getByTestId("decision-card").filter({ hasText: "Neha" }).first();
  await card.getByTestId("decide-decline").click();
  const draft = card.getByTestId("decide-draft");
  await expect(draft).toBeVisible();
  await expect(card.getByTestId("decide-body")).toHaveValue(/exclusivity/);
  await card.getByTestId("decide-send").click();
  await expect(card.getByTestId("decide-done")).toContainText("Declined politely");
  await page.reload();
  await expect(page.getByTestId("decision-card")).toHaveCount(0);
  await expect(page.getByTestId("summary-text")).toHaveText(expected);
  const api = await request.get(`/api/runs/${runId}/summary`);
  expect(await api.text()).toBe(expected);

  // The drawer tells the story and keeps the details folded
  await page.goto(`/campaigns/${runId}?creator=INV-104`);
  await expect(page.getByTestId("creator-drawer")).toBeVisible();
  await expect(page.getByTestId("what-happened")).toContainText("so we offered ₹14,000 once");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("creator-drawer")).toHaveCount(0);
});

test("(d) Creators shows practice creators only when the toggle is on", async ({ page, request }) => {
  const demo = await (await request.post("/api/demo", { data: {} })).json();
  await fastForward(request, demo.runId, 8);
  await page.goto("/creators");
  await expect(page.getByRole("heading", { name: "Creators" })).toBeVisible();
  await expect(page.getByText("Neha Kulkarni")).toHaveCount(0);
  await page.getByTestId("creators-practice-toggle").click();
  await page.waitForURL(/practice=1/);
  await expect(page.getByText("Neha Kulkarni").first()).toBeVisible();
});

test("reduced motion: no pulsing glow", async ({ browser, request }) => {
  const ctx = await browser.newContext({ reducedMotion: "reduce" });
  const page = await ctx.newPage();
  const demo = await (await request.post("/api/demo", { data: {} })).json();
  await page.goto(`/campaigns/${demo.runId}`);
  const anim = await page.locator(".glow-pulse").first().evaluate((el) => getComputedStyle(el).animationName);
  expect(anim).toBe("none");
  await ctx.close();
});
