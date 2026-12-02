import { defineConfig, devices } from "@playwright/test";

/**
 * Real-backend acceptance. Unlike playwright.config.ts this starts nothing: run the API, a worker and
 * `vite preview` (which proxies /api to 127.0.0.1:8000) first. ACCEPT_BASE_URL defaults to the preview origin.
 */
export default defineConfig({
  testDir: "e2e-real",
  outputDir: "../.local/playwright-real/results",
  workers: 1,
  retries: 0,
  reporter: [["list"], ["html", { outputFolder: "../.local/playwright-real/report", open: "never" }]],
  timeout: 600_000,
  expect: { timeout: 15_000 },
  use: {
    baseURL: process.env.ACCEPT_BASE_URL ?? "http://localhost:4174",
    channel: process.env.E2E_CHANNEL ?? "chrome",
    // Real requests carry session cookies, bearer tokens and registration fields.
    trace: "off",
    colorScheme: "dark",
    ...devices["Desktop Chrome"],
    viewport: { width: 1440, height: 900 }
  }
});
