import { test as base, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

// Fixture world from scripts/mock-api.mjs.
export const pid = "aaaaaaaa-aaaa-4aaa-baaa-aaaaaaaaaaaa";
export const rid = "cccccccc-cccc-4ccc-bccc-cccccccccccc";
export const run = "11111111-1111-4111-b111-111111111111";
export const explorer = `/projects/${pid}/repositories/${rid}/runs/${run}`;
export const nodeId = (i: number) => (i + 10).toString(16).padStart(2, "0").repeat(16);

// Browser log lines for designed 401 (signed-out session probe) and 404 (concealed resource) API answers.
const EXPECTED_HTTP = new RegExp("^Failed to load resource: the server responded with a status of 40[14] ");

type Fixtures = { consoleErrors: string[]; fixtureMode: string };

/**
 * Every test fails on application console errors or uncaught exceptions ("zero known application console errors").
 * Switch fixture modes per test with `test.use({ fixtureMode: "signedIn=0" })` (sent as a cookie to the mock API).
 */
export const test = base.extend<Fixtures>({
  fixtureMode: ["", { option: true }],
  context: async ({ context, fixtureMode, baseURL }, use) => {
    if (fixtureMode) await context.addCookies([{ name: "devtrace-fixture", value: encodeURIComponent(fixtureMode), url: baseURL! }]);
    await use(context);
  },
  consoleErrors: [async ({ page }, use) => {
    const errors: string[] = [];
    page.on("console", message => {
      // The browser logs every 4xx response as "Failed to load resource". The 401 from the signed-out session probe and
      // the 404 of a concealed project are designed API answers that the UI handles; anything else is an error.
      if (message.type() !== "error" || EXPECTED_HTTP.test(message.text())) return;
      errors.push(message.text());
    });
    page.on("response", response => { if (response.status() >= 500) errors.push("HTTP " + response.status() + " " + response.url()); });
    page.on("pageerror", error => errors.push("pageerror: " + error.message));
    await use(errors);
    expect(errors, "console errors").toEqual([]);
  }, { auto: true }]
});
export { expect };

/** axe-core against WCAG 2.0–2.2 A/AA rules. Returns violations so callers can assert and report. */
export async function axe(page: Page, exclude: string[] = []) {
  let builder = new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]);
  for (const selector of exclude) builder = builder.exclude(selector);
  const { violations } = await builder.analyze();
  return violations.map(v => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.slice(0, 3).map(n => n.target.join(" ")) }));
}

/** Waits for the signed-in shell (the account button renders once the lazy chunk and session are ready). */
export async function signedIn(page: Page) {
  await expect(page.getByRole("button", { name: "Account" })).toBeVisible();
}
