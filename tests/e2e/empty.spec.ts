import { expect, test } from "@playwright/test";

// V4 §1.5 After a full wipe every page looks intentional when empty. Only meaningful on an EMPTY database
// (a fresh local server or a dev branch right after `freeze.ts --all --apply`), so it runs only with
// E2E_EMPTY=1:   E2E_EMPTY=1 E2E_BASE_URL=http://localhost:3200 npx playwright test empty

test.skip(!process.env.E2E_EMPTY, "set E2E_EMPTY=1 against an empty database");

test("empty Today shows the start hero, the 3-step strip and the onboarding cards", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Lock your next creator campaign in an afternoon" })).toBeVisible();
  for (const step of ["Fill the template", "Upload it here", "We email every creator and come back once"]) await expect(page.getByText(step)).toBeVisible();
  await expect(page.getByTestId("onboarding")).toBeVisible();
  await page.getByTestId("onboarding-dismiss").click();
  await expect(page.getByTestId("onboarding")).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId("onboarding")).toHaveCount(0);
  await expect(page.getByTestId("greeting")).toContainText("nothing needs you");
});

test("empty Creators, Messages and Campaigns say what will appear", async ({ page }) => {
  await page.goto("/creators");
  await expect(page.getByText("Creators appear here after your first campaign")).toBeVisible();
  await page.goto("/messages");
  await expect(page.getByText("Conversations with creators will show up here")).toBeVisible();
  await page.goto("/campaigns");
  await expect(page.getByText("No campaigns yet.")).toBeVisible();
});
