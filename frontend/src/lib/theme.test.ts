/// <reference types="node" />  // test-only: reads design tokens from disk
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { DEFAULT_THEME, THEME_STORAGE_KEY, theme } from "./theme";

const read = (relative: string) => readFileSync(fileURLToPath(new URL(relative, import.meta.url)), "utf8");
const originalMatchMedia = window.matchMedia;
function osPrefersLight(light: boolean) {
  window.matchMedia = ((query: string) => ({
    matches: light && query === "(prefers-color-scheme: light)", media: query, onchange: null,
    addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false
  })) as unknown as typeof window.matchMedia;
}

beforeEach(() => { localStorage.clear(); window.matchMedia = originalMatchMedia; theme.reset(); });

describe("theme store", () => {
  it("defaults to dark", () => {
    expect(DEFAULT_THEME).toBe("dark");
    expect(theme.snapshot()).toEqual({ preference: "dark", resolved: "dark" });
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
  });

  it("persists an explicit preference and applies it to the document", () => {
    theme.set("light");
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("light");
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");
    expect(document.documentElement.style.colorScheme).toBe("light");
    theme.reset();
    expect(theme.snapshot().preference).toBe("light");
  });

  it("follows the operating system in system mode", () => {
    osPrefersLight(true);
    theme.set("system");
    expect(theme.snapshot()).toEqual({ preference: "system", resolved: "light" });
    osPrefersLight(false);
    theme.reset();
    expect(theme.snapshot()).toEqual({ preference: "system", resolved: "dark" });
  });

  it("ignores corrupt stored values and syncs changes from other tabs", () => {
    localStorage.setItem(THEME_STORAGE_KEY, "neon");
    theme.reset();
    expect(theme.snapshot().preference).toBe("dark");
    const listener = vi.fn();
    const unsubscribe = theme.subscribe(listener);
    localStorage.setItem(THEME_STORAGE_KEY, "light");
    window.dispatchEvent(new StorageEvent("storage", { key: THEME_STORAGE_KEY }));
    expect(theme.snapshot().resolved).toBe("light");
    expect(listener).toHaveBeenCalled();
    unsubscribe();
  });
});

describe("no-flash contract", () => {
  it("the blocking external script uses the same key, values and default under a self-only CSP", () => {
    const html = read("../../index.html");
    const script = read("../../public/theme.js");
    expect(script).toContain(`localStorage.getItem("${THEME_STORAGE_KEY}")`);
    expect(html).toContain('<html lang="en" data-theme="dark">');
    expect(script).toContain('var root = document.documentElement, theme = "dark"');
    expect(script).toContain('"(prefers-color-scheme: light)"');
    // The script must run before the app module so the first paint already has the right theme.
    expect(html).toContain('<script src="/theme.js"></script>');
    expect(html).not.toContain('<script>');
    expect(html.indexOf("/theme.js")).toBeLessThan(html.indexOf("/src/main.tsx"));
  });
});

describe("reduced motion", () => {
  it("zeroes every duration token and stops animations when the OS asks", () => {
    const tokens = read("../styles/tokens.css");
    const block = tokens.slice(tokens.indexOf("@media (prefers-reduced-motion: reduce)"));
    for (const name of ["instant", "fast", "base", "slow", "slower"]) expect(block).toContain(`--dt-duration-${name}: 0ms;`);
    const styles = read("../styles.css");
    expect(styles).toMatch(/@media \(prefers-reduced-motion: reduce\)[\s\S]*animation-duration: 0\.01ms !important/);
  });
});
