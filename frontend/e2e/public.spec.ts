import { axe, expect, test } from "./fixtures";

test.describe("public pages (signed out)", () => {
  test.use({ fixtureMode: "signedIn=0" });

  test("landing page: hero, preview, bento, open source and accessible in both themes", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(/Understand your code\.\s*Trace every connection\./);
    await expect(page).toHaveTitle("DevTrace · Understand your code. Trace every connection.");
    const preview = page.getByRole("group", { name: "Dependency graph preview" });
    await preview.getByRole("button", { name: "File api-client.ts" }).hover();
    await expect(preview.getByRole("button", { name: "File api-client.ts" })).toHaveAttribute("aria-pressed", "true");
    await page.getByRole("tab", { name: "Metrics" }).click();
    await expect(page.getByText("Max fan-in")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Dependency graphs" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Built in the open. Run it yourself." })).toBeVisible();
    expect(await axe(page)).toEqual([]);
    await page.getByRole("button", { name: "Theme: Dark" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    expect(await axe(page)).toEqual([]);
  });

  test("landing CTAs reach registration and sign-in", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("link", { name: "Get started", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Create your account" })).toBeVisible();
    await page.getByRole("link", { name: "Already registered? Sign in" }).click();
    await expect(page.getByRole("heading", { name: "Sign in to DevTrace" })).toBeVisible();
  });

  test("auth pages are branded, accessible and keep validation", async ({ page }) => {
    await page.goto("/register");
    await expect(page.getByRole("complementary", { name: "About DevTrace" })).toBeVisible();
    await expect(page.getByText("Understand your code. Trace every connection.").first()).toBeVisible();
    await page.getByLabel("Display name").fill("Sam");
    await page.getByLabel("Email").fill("sam@example.org");
    await page.getByLabel("Password", { exact: true }).fill("example-test-password");
    await page.getByLabel("Confirm password").fill("different-password");
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(page.getByRole("alert")).toHaveText("Passwords must match.");
    await page.getByRole("button", { name: "Show password" }).click();
    await expect(page.getByLabel("Password", { exact: true })).toHaveAttribute("type", "text");
    expect(await axe(page)).toEqual([]);
    await page.goto("/login");
    expect(await axe(page)).toEqual([]);
  });

  test("protected routes redirect to sign-in and return after login", async ({ page }) => {
    await page.goto(`/projects/aaaaaaaa-aaaa-4aaa-baaa-aaaaaaaaaaaa/members`);
    await expect(page.getByRole("heading", { name: "Sign in to DevTrace" })).toBeVisible();
    await page.getByLabel("Email").fill("sam@example.org");
    await page.getByLabel("Password", { exact: true }).fill("example-test-password");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("heading", { name: "Project members" })).toBeVisible();
    await expect(page).toHaveURL(/\/members$/);
  });
});
