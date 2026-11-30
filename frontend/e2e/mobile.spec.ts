import { axe, expect, explorer, signedIn, test } from "./fixtures";

test.describe("mobile layouts", () => {
  test("navigation opens in a sheet and pages reflow without horizontal scrolling", async ({ page }) => {
    await page.goto("/dashboard");
    await signedIn(page);
    await page.getByRole("button", { name: "Open navigation" }).click();
    const sheet = page.getByRole("dialog");
    await expect(sheet.getByRole("link", { name: "Projects" })).toBeVisible();
    await page.keyboard.press("Escape");
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(1);
    expect(await axe(page)).toEqual([]);
  });

  test("explorer stacks the canvas first with collapsible sections", async ({ page }) => {
    await page.goto(explorer);
    await signedIn(page);
    await expect(page.locator("[data-layout=stacked]")).toBeVisible();
    await expect(page.locator(".react-flow__node").first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Explorer", exact: true })).toHaveAttribute("aria-expanded", "true");
  });

  test.describe("signed out", () => {
    test.use({ fixtureMode: "signedIn=0" });
    test("landing page reflows on a phone", async ({ page }) => {
      await page.goto("/");
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow).toBeLessThanOrEqual(1);
      expect(await axe(page)).toEqual([]);
    });
  });
});
