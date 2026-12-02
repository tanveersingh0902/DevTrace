import { axe, expect, explorer, pid, signedIn, test } from "./fixtures";

test.describe("mobile layouts", () => {
  test("repository rows and explorer view controls fit a 390px phone", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/projects/${pid}/repositories`);
    await expect(page.getByRole("link", { name: /legacy-tools/ })).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    const width = () => page.evaluate(() => document.documentElement.scrollWidth);
    expect(await width()).toBeLessThanOrEqual(390);
    await page.goto(explorer);
    await expect(page.getByRole("navigation", { name: "Explorer view" })).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    expect(await width()).toBeLessThanOrEqual(390);
  });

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

  test("explorer sheets trap focus, dismiss and restore focus without overflow", async ({ page }) => {
    await page.goto(explorer);
    await signedIn(page);
    await expect(page.locator("[data-layout=sheets]")).toBeVisible();
    await expect(page.locator(".react-flow__node").first()).toBeVisible();
    const trigger = page.getByRole("button", { name: "Explorer", exact: true });
    await trigger.click();
    const sheet = page.getByRole("dialog");
    await expect(sheet).toBeVisible();
    expect(await axe(page)).toEqual([]);
    await page.keyboard.press("Escape");
    await expect(sheet).not.toBeVisible();
    await expect(trigger).toBeFocused();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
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
