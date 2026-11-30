import { expect, test } from "@playwright/test";

// V4 journeys: practice with your own file, reply as a creator, the F-15 card (a held invite), plain words.

test("practice with my own file, then reply as a creator from the drawer", async ({ page }) => {
  await page.goto("/campaigns/new");
  await page.getByTestId("upload-input").setInputFiles("fixtures/official_template.xlsx");
  await page.getByTestId("upload-practice").click();
  const result = page.getByTestId("upload-result");
  await expect(result).toHaveAttribute("data-accepted", "true");
  await expect(result).toContainText("nothing is emailed");
  await result.getByRole("link", { name: "Open campaign" }).click();
  await expect(page.getByTestId("practice-ribbon")).toBeVisible();
  await expect(page.getByTestId("practice-controls")).toBeVisible();
  const runUrl = page.url().split("?")[0];

  await page.goto(`${runUrl}?creator=INV-001`);
  const box = page.getByTestId("practice-reply");
  await expect(box).toBeVisible();
  await box.getByRole("button", { name: "Accept" }).click();
  await expect(page.getByTestId("practice-reply-body")).not.toHaveValue("");
  await page.getByTestId("practice-reply-send").click();
  await expect(box.getByRole("status")).toContainText("Sent as");
  await page.reload();
  await expect(page.getByTestId("what-happened")).toContainText("said yes");
});

test("F-15: the held invite card is plain, offers only 'I'll reply myself' and 'Dismiss'", async ({ page, request }) => {
  await page.goto("/");
  await page.getByTestId("upload-input").setInputFiles("fixtures/F-15_injection_fields.xlsx");
  await page.getByTestId("upload-submit").click();
  await page.waitForURL(/\/runs\/[0-9a-f-]{36}\?uploaded=1/);
  const runId = page.url().split("/runs/")[1].split("?")[0];
  const card = page.getByTestId("decision-card").first();
  await expect(card.getByTestId("invite-blocked")).toContainText("invite: your file's deliverables mention ₹50,000, above");
  await expect(card).not.toContainText("neutral note");
  await expect(card.getByTestId("decide-self")).toBeVisible();
  await expect(card.getByTestId("decide-dismiss")).toBeVisible();
  await expect(card.getByTestId("decide-approve")).toHaveCount(0);
  await expect(page.getByTestId("summary-text")).toHaveText("INV-001 | ESCALATED | -");
  const api = await (await request.get(`/api/runs/${runId}/summary`)).text();
  expect(api).toBe("INV-001 | ESCALATED | -");
  await card.getByTestId("decide-dismiss").click();
  await expect(card.getByTestId("decide-done")).toContainText("Dismissed");
});

test("the drawer explains itself in plain English (no rule codes, no engine words)", async ({ page, request }) => {
  const demo = await (await request.post("/api/demo", { data: {} })).json();
  for (let i = 0; i < 48; i++) await request.post(`/api/sandbox/runs/${demo.runId}/advance`, { data: { minutes: 0.25 } });
  await page.goto(`/campaigns/${demo.runId}?creator=INV-104`);
  const drawer = page.getByTestId("creator-drawer");
  await drawer.getByText("Why this happened").click();
  await expect(drawer).toContainText("found in their email");
  const text = await drawer.innerText();
  for (const bad of ["R-0", "R-1", "INVITED", "COUNTERED", "guard", "checker", "simulated", "Gemini"]) expect(text, bad).not.toContain(bad);
  await expect(page.getByTestId("summary-legend")).toContainText("CONFIRMED = Locked");
});
