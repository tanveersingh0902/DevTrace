import { defineConfig, devices } from "@playwright/test";

/**
 * Browser regression suite (AURA 9). Runs the production build against the fixture-backed mock API
 * (scripts/mock-api.mjs): no backend, database or credentials. Uses the locally installed Google Chrome
 * (channel "chrome"), so no browser download is needed. Build first: `npm run build`, then `npm run test:e2e`.
 */
const port = Number(process.env.E2E_PORT ?? 4173);
export default defineConfig({
  testDir: "e2e",
  outputDir: "../.local/playwright/results",
  fullyParallel: true,
  // Each worker runs a full Chrome with React Flow and axe; more than two saturates a typical laptop and causes timeouts.
  workers: process.env.CI ? 2 : Number(process.env.E2E_WORKERS ?? 2),
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: [["list"], ["html", { outputFolder: "../.local/playwright/report", open: "never" }]],
  timeout: 60_000,
  expect: { timeout: 7_000 },
  use: {
    baseURL: "http://localhost:" + port,
    channel: process.env.E2E_CHANNEL ?? "chrome",
    trace: "retain-on-failure",
    colorScheme: "dark"
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], channel: process.env.E2E_CHANNEL ?? "chrome", viewport: { width: 1440, height: 900 } }, testIgnore: /mobile\.spec\.ts/ },
    { name: "mobile", use: { ...devices["Pixel 7"], channel: process.env.E2E_CHANNEL ?? "chrome" }, testMatch: /mobile\.spec\.ts/ }
  ],
  webServer: {
    command: "node scripts/mock-api.mjs --dist dist --port " + port,
    url: "http://localhost:" + port,
    reuseExistingServer: !process.env.CI,
    timeout: 30_000
  }
});
