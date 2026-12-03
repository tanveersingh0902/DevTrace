import { axe, expect, explorer, nodeId, signedIn, test } from "./fixtures";

test.describe("architecture explorer workspace", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(explorer);
    await signedIn(page);
    await expect(page.locator(".react-flow__node").first()).toBeVisible();
  });

  test("renders the IDE layout with resizable, collapsible panels and persists the layout", async ({ page }) => {
    await expect(page.locator("[data-layout=panels]")).toBeVisible();
    const handle = page.getByRole("separator", { name: "Resize controls panel" });
    await expect(handle).toBeVisible();
    const controls = page.getByRole("region", { name: "Explorer controls" });
    const before = (await controls.boundingBox())!.width;
    await handle.focus();
    for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowRight");
    await expect.poll(async () => (await controls.boundingBox())!.width).toBeGreaterThan(before + 20);
    const saved = await page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith("devtrace.ui.explorer.")));
    expect(saved.length).toBeGreaterThan(0);
    await page.getByRole("button", { name: "Hide controls panel" }).first().click();
    await expect(controls).toHaveCount(0);
    await page.reload();
    await signedIn(page);
    await expect(page.getByRole("button", { name: "Show controls panel" }).first()).toBeVisible();
    await page.getByRole("button", { name: "Show controls panel" }).first().click();
    await expect(page.getByRole("region", { name: "Explorer controls" })).toBeVisible();
  });

  test("inspects a node, opens editor-style tabs and shows derived insights", async ({ page }) => {
    await page.locator(".react-flow__node").filter({ hasText: "App.tsx" }).click();
    await expect(page).toHaveURL(new RegExp("node=" + nodeId(1)));
    const inspector = page.getByLabel("Node inspector");
    await expect(inspector.getByText("Fan-in / fan-out")).toBeVisible();
    await expect(page.getByRole("button", { name: "Open App.tsx" })).toBeVisible();
    await expect(inspector.getByLabel("Insights")).toContainText("Not AI-generated");
    // Opening a relationship from the inspector adds a second editor-style tab.
    await inspector.locator(".relation-row").first().click();
    await expect(page.getByLabel("Relationship inspector")).toBeVisible();
    await expect(page.getByRole("button", { name: "Open Relationship" })).toBeVisible();
    await page.reload();
    await signedIn(page);
    await expect(page.getByRole("button", { name: "Open Relationship" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Open App.tsx" })).toBeVisible();
    await page.getByRole("button", { name: "Open App.tsx" }).click();
    await expect(page).toHaveURL(new RegExp("node=" + nodeId(1)));
  });

  test("right-click context menu focuses a neighborhood", async ({ page }) => {
    await page.locator(".react-flow__node").filter({ hasText: "routes.tsx" }).click({ button: "right" });
    const menu = page.getByRole("menu");
    await expect(menu).toContainText("Focus neighborhood");
    await menu.getByRole("menuitem", { name: /Focus neighborhood/ }).click();
    await expect(page).toHaveURL(new RegExp("center=" + nodeId(2)));
  });

  test("relationship evidence is syntax highlighted with Shiki", async ({ page }) => {
    await page.goto(explorer + "?edge=edge1");
    const evidence = page.getByLabel("Relationship inspector").locator("pre");
    await expect(evidence).toHaveAttribute("data-highlighted", "true");
    await expect(evidence).toHaveText('import { x } from "./x"');
    expect(await evidence.locator("span[style*='--shiki']").count()).toBeGreaterThan(0);
  });

  test("analysis panel: expandable findings, cycle highlight and Recharts analytics with table equivalents", async ({ page }) => {
    await page.getByRole("button", { name: "Show analysis panel" }).click();
    const panel = page.getByRole("region", { name: "Analysis panel" });
    await expect(panel.getByText(/Circular dependency · 2 members/)).toBeVisible();
    await panel.getByRole("button", { name: "Highlight on canvas" }).click();
    await expect(page.locator(".graph-node-cycle")).toHaveCount(2);
    await panel.getByRole("tab", { name: "Analytics" }).click();
    await expect(panel.getByText("Nodes by kind")).toBeVisible();
    await expect(panel.locator("[data-chart-bar]").first()).toBeVisible();
    await panel.getByRole("button", { name: "Show table for Nodes by kind" }).click();
    await expect(panel.getByRole("table").first()).toContainText("File");
  });

  test("canvas shortcuts, focus mode and palette commands", async ({ page }) => {
    // Focus the canvas without a pointer click: a click during the initial fit animation can land on a moving node,
    // and a selected node claims the first Escape (it clears the selection before focus mode exits). Phase 15 flake.
    const canvas = page.getByRole("group", { name: /^Graph canvas/ });
    await canvas.focus();
    await page.keyboard.press("z");
    await expect(page.locator("[data-focus=true]")).toBeVisible();
    await expect(page.getByRole("button", { name: "Account" })).toHaveCount(0);
    await expect(page.locator(".react-flow__node.selected")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("button", { name: "Account" })).toBeVisible();
    await canvas.focus();
    await page.keyboard.press("]");
    await expect(page.getByRole("button", { name: "Show inspector panel" }).first()).toBeVisible();
    await page.keyboard.press("Control+k");
    const palette = page.getByRole("dialog", { name: "Command palette" });
    await page.keyboard.type("fit graph");
    await expect(palette.getByRole("option", { name: /Fit graph to view/ })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(palette).toBeHidden();  // reopening during the exit animation can race the shortcut
    await page.keyboard.press("Control+k");
    await expect(palette).toBeVisible();
    await page.keyboard.type("App");
    await expect(palette.getByRole("option", { name: /App\.tsx/ }).first()).toBeVisible();
  });

  test("execution flow view uses the same workspace with an accessible relationship list", async ({ page }) => {
    await page.getByRole("button", { name: "Execution flow" }).click();
    await expect(page).toHaveURL(/view=flow/);
    await expect(page.getByLabel("Execution flow canvas")).toBeVisible();
    const list = page.getByRole("region", { name: "Relationships in view" });
    await list.getByRole("button").first().click();
    await expect(page).toHaveURL(/relationship=/);
    await expect(page.getByRole("region", { name: "Relationship details" })).toBeVisible();
    await page.getByRole("button", { name: "Dependencies" }).click();
    await expect(page).not.toHaveURL(/view=flow/);
  });

  test("explorer passes axe in dark and light themes", async ({ page }) => {
    expect(await axe(page)).toEqual([]);
    await page.evaluate(() => { localStorage.setItem("devtrace.ui.theme", "light"); });
    await page.reload();
    await signedIn(page);
    await expect(page.locator(".react-flow__node").first()).toBeVisible();
    expect(await axe(page)).toEqual([]);
  });
});

test("lays out a 200-node projection in a worker and renders the visible subset", async ({ page }) => {
  await page.route(/\/analysis-runs\/[^/]+\/graph\?/, async route => {
    const response = await route.fetch();
    const projection = await response.json();
    const nodes = Array.from({ length: 200 }, (_, i) => ({
      ...projection.nodes[0], id: nodeId(i), label: "File " + i
    }));
    const edges = nodes.slice(1).map((node, i) => ({
      ...projection.edges[0], id: "edge-" + i, source: nodes[i].id, target: node.id
    }));
    await route.fulfill({ json: { ...projection, nodes, edges } });
  });
  const worker = page.waitForEvent("worker");
  await page.goto(explorer + "?n=200");
  expect((await worker).url()).toContain("layout.worker");
  await expect(page.locator(".view-bar")).toContainText("200 nodes");
  await expect(page.locator(".react-flow__node").first()).toBeVisible();
  await expect.poll(() => page.locator(".react-flow__node").count()).toBeLessThan(200);
});
