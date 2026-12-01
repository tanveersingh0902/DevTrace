import { axe, expect, pid, rid, signedIn, test } from "./fixtures";

test.describe("signed-in shell and pages", () => {
  test("dashboard: project cards, breadcrumbs, title and accessibility", async ({ page }) => {
    await page.goto("/dashboard");
    await signedIn(page);
    await expect(page.getByRole("heading", { level: 1, name: "Projects" })).toBeVisible();
    await expect(page.getByRole("link", { name: /Atlas platform/ })).toBeVisible();
    await expect(page).toHaveTitle("Projects · DevTrace");
    await expect(page.getByRole("navigation", { name: "Breadcrumb" })).toContainText("Projects");
    // Text must retain contrast during entry, not only after a fade has completed.
    expect(await page.getByRole("heading", { level: 1 }).evaluate(element => {
      let opacity = 1;
      for (let node: Element | null = element; node; node = node.parentElement) opacity *= Number(getComputedStyle(node).opacity);
      return opacity;
    })).toBe(1);
    expect(await axe(page)).toEqual([]);
  });

  test("empty dashboard state", async ({ page, context, baseURL }) => {
    await context.addCookies([{ name: "devtrace-fixture", value: encodeURIComponent("emptyProjects=1"), url: baseURL! }]);
    await page.goto("/dashboard");
    await expect(page.getByText("No projects yet")).toBeVisible();
    await page.getByRole("button", { name: "Create a project" }).click();
    await expect(page.getByRole("dialog", { name: "New project" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("command palette: Ctrl+K, search projects and repositories, navigate, Escape restores focus", async ({ page }) => {
    await page.goto("/projects/" + pid);
    await signedIn(page);
    await page.getByRole("heading", { level: 1, name: "Atlas platform" }).waitFor();
    // Hold the palette's repository response until after typing to exercise late cmdk items.
    let releaseRepositories!: () => void;
    const repositoriesReady = new Promise<void>(resolve => { releaseRepositories = resolve; });
    await page.route(`**/projects/${pid}/repositories?*`, async route => {
      await repositoriesReady;
      await route.continue();
    });
    await page.keyboard.press("Control+k");
    const palette = page.getByRole("dialog", { name: "Command palette" });
    await expect(palette).toBeVisible();
    const input = palette.getByRole("combobox");
    await expect(input).toBeFocused();
    await input.fill("atlas-web");
    releaseRepositories();
    const repository = palette.getByRole("option", { name: /atlas-web/ });
    await expect(repository).toBeVisible();
    await expect(repository).toHaveAttribute("aria-selected", "true");
    await input.press("Enter");
    await expect(page).toHaveURL(new RegExp("/repositories/" + rid + "$"));
    await expect(palette).toHaveCount(0);
    const origin = page.getByRole("button", { name: /Search or jump to/ });
    await origin.focus();
    await page.keyboard.press("Control+k");
    await expect(input).toBeFocused();
    await input.press("Escape");
    await expect(palette).toHaveCount(0);
    await expect(origin).toBeFocused();
    await origin.press("Control+k");
    await expect(input).toBeFocused();
    await input.press("Control+k");
    await expect(palette).toHaveCount(0);
    await expect(origin).toBeFocused();
  });

  test("navigation rail collapses with Ctrl+B and the preference survives a reload", async ({ page }) => {
    await page.goto("/dashboard");
    await signedIn(page);
    const rail = page.locator("aside[data-collapsed]");
    await expect(rail).toHaveAttribute("data-collapsed", "false");
    await page.keyboard.press("Control+b");
    await expect(rail).toHaveAttribute("data-collapsed", "true");
    await page.reload();
    await signedIn(page);
    await expect(rail).toHaveAttribute("data-collapsed", "true");
    await page.getByRole("button", { name: "Expand navigation" }).click();
    await expect(rail).toHaveAttribute("data-collapsed", "false");
  });

  test("project overview, members table and settings danger zone with confirmation", async ({ page }) => {
    await page.goto("/projects/" + pid);
    await signedIn(page);
    await expect(page.getByRole("heading", { name: "Project overview" })).toBeVisible();
    await expect(page.getByRole("list", { name: "Project repositories" })).toContainText("atlas-web");
    expect(await axe(page)).toEqual([]);
    await page.getByRole("navigation", { name: "Project navigation" }).getByRole("link", { name: "Members" }).click();
    await expect(page.getByRole("table")).toBeVisible();
    await expect(page).toHaveTitle("Members · Atlas platform · Projects · DevTrace");
    expect(await axe(page)).toEqual([]);
    await page.getByRole("navigation", { name: "Project navigation" }).getByRole("link", { name: "Settings" }).click();
    await page.getByRole("button", { name: "Delete project" }).click();
    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toContainText("Delete Atlas platform?");
    await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
    expect(await axe(page)).toEqual([]);
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(page).toHaveURL(/\/settings$/);
  });

  test("repository detail shows the summary header and opens the explorer", async ({ page }) => {
    await page.goto(`/projects/${pid}/repositories/${rid}`);
    await signedIn(page);
    await expect(page.getByRole("heading", { level: 1, name: "atlas-web" })).toBeVisible();
    await expect(page.getByRole("list", { name: "Analysis runs" })).toBeVisible();
    expect(await axe(page)).toEqual([]);
    await page.getByRole("button", { name: "Open explorer" }).or(page.getByRole("link", { name: "Open explorer", exact: true })).first().click();
    await expect(page.getByRole("heading", { level: 1, name: "Architecture explorer" })).toBeVisible();
  });

  test("error state for an unknown project", async ({ page }) => {
    await page.goto("/projects/00000000-0000-4000-8000-000000000000");
    await expect(page.getByText("Project unavailable")).toBeVisible();
    await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
  });

  test("light theme pages stay accessible", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("devtrace.ui.theme", "light"));
    for (const path of ["/dashboard", `/projects/${pid}/repositories`]) {
      await page.goto(path);
      await signedIn(page);
      await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
      await page.waitForTimeout(400);
      expect(await axe(page), path).toEqual([]);
    }
  });
});
