/**
 * Real-backend acceptance (Phase 9). Drives the production build against a live FastAPI API, durable worker and
 * PostgreSQL. No fixture API. Requires ACCEPT_ZIP (a ZIP of backend/tests/fixtures/python_project).
 * See docs/PHASE_9_MILESTONES.md "Real-backend browser acceptance" for the launch commands.
 */
import { readFileSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

const stamp = Date.now();
const email = `atlas-${stamp}@example.org`;
const password = "Accept-" + stamp + "-correct-horse";
const csrf = { "X-CSRF-Protection": "1" };

async function waitFor<T>(read: () => Promise<T>, done: (value: T) => boolean, label: string, seconds = 240): Promise<T> {
  const until = Date.now() + seconds * 1000;
  for (;;) {
    const value = await read();
    if (done(value)) return value;
    if (Date.now() > until) throw new Error(`Timed out waiting for ${label}`);
    await new Promise(resolve => setTimeout(resolve, 1000));
  }
}

async function api(request: APIRequestContext) {
  const login = await request.post("/api/v1/auth/login", { headers: csrf, data: { email, password } });
  expect(login.status(), "Acceptance account login").toBe(200);
  const headers = { Authorization: "Bearer " + (await login.json()).access_token };
  const call = async (method: "get" | "post", path: string, options: Record<string, unknown> = {}) => {
    const { headers: extra, ...rest } = options;
    const response = await request[method]("/api/v1" + path, { ...rest, headers: { ...headers, ...(extra as object) } });
    expect(response.ok(), `${method.toUpperCase()} ${path}: ${response.status()}`).toBeTruthy();
    return response.status() === 204 ? null : response.json();
  };
  return call;
}

async function noAxeViolations(page: Page) {
  const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
  expect(result.violations.map(v => `${v.id}: ${v.nodes.length}`)).toEqual([]);
}

test("register, import Python + TypeScript, analyse, explore graph, flows and AI states", async ({ page, request }) => {
  test.setTimeout(600_000);
  const zip = process.env.ACCEPT_ZIP;
  test.skip(!zip, "set ACCEPT_ZIP");

  await page.goto("/register");
  await page.getByLabel("Display name").fill("Atlas Acceptance");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByLabel("Confirm password").fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByText("Account created. Sign in to continue.")).toBeVisible();
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Projects" })).toBeVisible();

  const call = await api(request);
  const project = await call("post", "/projects", { headers: csrf, data: { name: "Acceptance " + stamp } });
  const base = `/projects/${project.id}`;
  const repo = await call("post", `${base}/repositories`, { data: { name: "shop", source_type: "ZIP_UPLOAD" } });
  const upload = await call("post", `${base}/repositories/${repo.id}/upload`, {
    multipart: { file: { name: "shop.zip", mimeType: "application/zip", buffer: readFileSync(zip!) } } });
  const job = await call("post", `${base}/repositories/${repo.id}/jobs`, { data: { upload_id: upload.upload_id } });
  const imported = await waitFor(() => call("get", `${base}/jobs/${job.id}`), j => ["SUCCEEDED", "FAILED"].includes(j.status), "import");
  expect(imported.status).toBe("SUCCEEDED");
  const run = await call("post", `${base}/analysis-runs`, { headers: { "Idempotency-Key": "accept-" + stamp }, data: { snapshot_id: imported.snapshot_id } });
  const analysed = await waitFor(() => call("get", `${base}/analysis-runs/${run.id}`), r => ["completed", "failed"].includes(r.status), "analysis");
  expect(analysed.status).toBe("completed");
  expect(analysed.analyzer_version).toBe("structural-2");

  // The browser starts graph generation through the real UI.
  await page.goto(`/projects/${project.id}/repositories/${repo.id}/runs/${run.id}`);
  // Wait for the browser's own submission before polling: the status route is 404 until the build is queued.
  const queued = page.waitForResponse(r => r.request().method() === "POST" && r.url().endsWith(`/analysis-runs/${run.id}/graph`));
  await page.getByRole("button", { name: /Generate (dependency )?graph/ }).click();
  expect((await queued).ok(), "graph submission").toBeTruthy();
  await waitFor(() => call("get", `${base}/analysis-runs/${run.id}/graph/status`), g => ["completed", "failed"].includes(g.status), "graph");
  const summary = await call("get", `${base}/analysis-runs/${run.id}/graph/summary`);
  expect(summary.version).toBe("depgraph-2");
  expect(Object.keys(summary.metrics.resolution_quality.by_language)).toEqual(["python"]);
  await page.reload();
  const canvas = page.getByRole("application", { name: "Dependency graph canvas" });
  await expect(canvas).toBeVisible({ timeout: 30_000 });
  // A resolved Python package re-export (shop/__init__.py -> services.py) rendered from the real graph.
  await expect(canvas.getByRole("group", { name: "Import from src/shop/__init__.py to src/shop/services.py" })).toHaveCount(1);
  await noAxeViolations(page);

  await page.getByRole("button", { name: "Execution flow" }).click();
  await page.getByRole("button", { name: "Generate execution flow" }).click();
  await waitFor(() => call("get", `${base}/analysis-runs/${run.id}/flow/status`), f => ["completed", "failed"].includes(f.status), "flow");
  await page.reload();
  // Detected FastAPI, Flask and Django routes are offered as flow entry points (options of a closed <select>).
  for (const route of ["GET /items/{item_id}", "GET|HEAD /health", "GET|POST /", "ANY home/"])
    await expect(page.getByRole("option", { name: route, exact: true }).first()).toBeAttached({ timeout: 30_000 });

  await page.getByRole("button", { name: "AI assistant" }).click();
  const model = process.env.ACCEPT_AI_MODEL;
  if (model) {
    await page.getByLabel("Model", { exact: true }).selectOption(model);
    await page.getByLabel("File context (optional)").fill("src/shop/services.py");
    await page.getByLabel("Question type").selectOption("explain");
    await page.getByLabel("Your question").fill("Explain checkout using the source lines in this file.");
    await page.getByRole("button", { name: /Ask assistant/ }).click();
    const citation = page.getByRole("button", { name: /\.py:\d+–\d+$/ }).first();
    const failure = page.getByRole("region", { name: "Grounded assistant" }).getByRole("alert");
    await expect(citation.or(failure).first()).toBeVisible({ timeout: 180_000 });
    await expect(failure).toHaveCount(0);
    await citation.click();
    await expect(page.getByText("Verified source", { exact: true })).toBeVisible();
    await page.reload();
    await expect(citation).toBeVisible();
    await expect(page.getByLabel("Model", { exact: true })).toHaveValue(model);
  } else {
    await expect(page.getByText("AI answers are unavailable")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole("button", { name: /Ask assistant/ })).toBeDisabled();
  }
  await noAxeViolations(page);
});
