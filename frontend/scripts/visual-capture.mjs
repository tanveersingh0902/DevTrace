// Visual baseline and browser checks for the DevTrace frontend. Zero dependencies (Node >= 20, Chrome installed).
//
//   node scripts/visual-capture.mjs --dist <built dist dir> --out <screenshot dir> [--themes dark,light] [--mobile-themes dark]
//
// Serves the production build with a fixture-backed mock API (no backend, database or credentials), drives headless
// Chrome over the DevTools protocol, screenshots every route in each theme, and, when the build includes the
// /design-system showcase (VITE_ENABLE_SHOWCASE=true), runs browser checks: keyboard focus visibility, reduced motion,
// first-frame theme (no flash) and live contrast. Writes <out>/report.json and exits 1 if any check fails.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";

const arg = (name, fallback) => { const i = process.argv.indexOf("--" + name); return i > 0 ? process.argv[i + 1] : fallback; };
const dist = resolve(arg("dist", "dist")), outDir = resolve(arg("out", "visual-output"));
const themes = arg("themes", "dark,light").split(","), mobileThemes = arg("mobile-themes", "dark").split(",").filter(Boolean);
const chromePath = arg("chrome", process.env.CHROME_PATH ?? (process.platform === "win32"
  ? "C:/Program Files/Google/Chrome/Application/chrome.exe" : "/usr/bin/google-chrome"));
if (!existsSync(join(dist, "index.html"))) throw new Error("No build at " + dist + ". Run vite build first.");
mkdirSync(outDir, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));

// ---------- fixtures (same world as docs/ui-ux/baseline) ----------
import { N, pid, rid, run, setMode, startMockServer } from "./mock-api.mjs";

let mode = { signedIn: true, emptyProjects: false };
const { server, origin } = await startMockServer({ dist });

// ---------- Chrome over CDP ----------
const profile = mkdtempSync(join(tmpdir(), "devtrace-visual-"));
const chrome = spawn(chromePath, ["--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--disable-extensions",
  "--remote-debugging-port=0", "--user-data-dir=" + profile, "about:blank"], { windowsHide: true, stdio: "ignore" });
let port;
for (let i = 0; i < 100 && !port; i++) { try { port = readFileSync(join(profile, "DevToolsActivePort"), "utf8").split("\n")[0]; } catch { await sleep(100); } }
if (!port) throw new Error("Chrome did not start: " + chromePath);
const { webSocketDebuggerUrl } = await (await fetch("http://127.0.0.1:" + port + "/json/version")).json();
const socket = new WebSocket(webSocketDebuggerUrl);
await new Promise(r => { socket.onopen = r; });
let seq = 0;
const pending = new Map(), consoleProblems = [];
socket.onmessage = e => {
  const m = JSON.parse(e.data);
  if (m.method === "Runtime.exceptionThrown") consoleProblems.push("exception: " + (m.params.exceptionDetails.exception?.description ?? "").split("\n")[0]);
  if (m.method === "Runtime.consoleAPICalled" && (m.params.type === "error" || m.params.type === "warning"))
    consoleProblems.push(m.params.type + ": " + m.params.args.map(a => a.value ?? a.description).join(" ").slice(0, 200));
  if (m.method === "Page.javascriptDialogOpening") void call("Page.handleJavaScriptDialog", { accept: false }, m.sessionId);
  if (pending.has(m.id)) { const [r, j] = pending.get(m.id); pending.delete(m.id); m.error ? j(Error(m.error.message)) : r(m.result); }
};
const call = (method, params = {}, sessionId) => new Promise((r, j) => {
  const id = ++seq; pending.set(id, [r, j]); socket.send(JSON.stringify({ id, method, params, sessionId }));
});

/** A fresh, isolated browser context (own storage) with the theme preference and media emulation set before load. */
async function tab({ width, height, mobile, theme, reducedMotion = false }) {
  const { browserContextId } = await call("Target.createBrowserContext");
  const { targetId } = await call("Target.createTarget", { url: "about:blank", browserContextId });
  const { sessionId: s } = await call("Target.attachToTarget", { targetId, flatten: true });
  for (const domain of ["Page", "Runtime"]) await call(domain + ".enable", {}, s);
  await call("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile }, s);
  await call("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: reducedMotion ? "reduce" : "no-preference" }] }, s);
  // Runs before any page script: stores the preference and records the first rendered frame's theme (flash check).
  await call("Page.addScriptToEvaluateOnNewDocument", { source: `
    try { localStorage.setItem("devtrace.ui.theme", ${JSON.stringify(theme)}); } catch (e) {}
    requestAnimationFrame(() => { window.__firstFrame = { theme: document.documentElement.getAttribute("data-theme"),
      background: getComputedStyle(document.documentElement).backgroundColor }; });` }, s);
  return { s, targetId };
}
const ev = async (s, expression) => (await call("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, s)).result.value;
async function waitText(s, text) {
  for (let i = 0; i < 120; i++) { if (await ev(s, "document.body?.innerText.includes(" + JSON.stringify(text) + ")")) return; await sleep(100); }
  throw new Error("timed out waiting for " + JSON.stringify(text));
}
async function shot(s, name, full) {
  await sleep(600);
  let clip;
  if (full) { const { cssContentSize: c } = await call("Page.getLayoutMetrics", {}, s); clip = { x: 0, y: 0, width: c.width, height: Math.min(c.height, 6000), scale: 1 }; }
  const { data } = await call("Page.captureScreenshot", { format: "png", captureBeyondViewport: !!full, ...(clip ? { clip } : {}) }, s);
  writeFileSync(join(outDir, name + ".png"), Buffer.from(data, "base64"));
  console.log("captured", name);
}
const close = targetId => call("Target.closeTarget", { targetId }).catch(() => undefined);

const exp = "/projects/" + pid + "/repositories/" + rid + "/runs/" + run;
const pages = [
  ["00-landing", "/", "Built in the open", { signedIn: false }],
  ["01-login", "/login", "Sign in to DevTrace", { signedIn: false }],
  ["02-register", "/register", "Create your account", { signedIn: false }],
  ["03-dashboard", "/dashboard", "Atlas platform"],
  ["04-dashboard-empty", "/dashboard", "No projects yet", { emptyProjects: true }],
  ["05-project-overview", "/projects/" + pid, "Project overview"],
  ["06-members", "/projects/" + pid + "/members", "Project members"],
  ["07-settings", "/projects/" + pid + "/settings", "Delete project"],
  ["08-repositories", "/projects/" + pid + "/repositories", "legacy-tools"],
  ["09-repository-detail", "/projects/" + pid + "/repositories/" + rid, "Open explorer"],
  ["10-explorer-dependencies", exp, "Metrics & cycles", {}, false],
  ["11-explorer-node-inspector", exp + "?node=" + N(1), "Fan-in / fan-out", {}, false],
  ["12-explorer-execution-flow", exp + "?view=flow", "Static execution flow: possible calls", {}, false],
  ["13-error-state", "/projects/00000000-0000-4000-8000-000000000000", "Project unavailable"]
];
const report = { generated: new Date().toISOString(), screenshots: [], checks: [], console: consoleProblems };
const check = (name, ok, detail) => { report.checks.push({ name, ok, detail }); console.log((ok ? "pass " : "FAIL ") + name + (detail ? " — " + JSON.stringify(detail) : "")); };

const viewports = [...themes.map(t => ["desktop", 1440, 900, false, t]), ...mobileThemes.map(t => ["mobile", 390, 844, true, t])];
for (const [label, width, height, mobile, theme] of viewports) {
  for (const [name, path, text, m = {}, full = true] of pages) {
    mode = { signedIn: true, emptyProjects: false, ...m }; setMode(mode);
    const { s, targetId } = await tab({ width, height, mobile, theme });
    await call("Page.navigate", { url: origin + path }, s);
    try { await waitText(s, text); const file = `${label}-${theme}-${name}`; await shot(s, file, full); report.screenshots.push(file); }
    catch (error) { check(`${label}-${theme}-${name} renders`, false, error.message); }
    await close(targetId);
  }
}

// ---------- browser checks on the showcase (only when the build includes it) ----------
async function hasShowcase() {
  const { s, targetId } = await tab({ width: 1440, height: 900, mobile: false, theme: "dark" });
  await call("Page.navigate", { url: origin + "/design-system" }, s);
  let found = false;
  try { await waitText(s, "Design system showcase"); found = true; } catch { /* not included in this build */ }
  await close(targetId);
  return found;
}
const showcase = await hasShowcase();
if (!showcase) console.log("Showcase not in this build: skipping browser checks (build with VITE_ENABLE_SHOWCASE=true).");
else {
  for (const theme of themes) {
    const { s, targetId } = await tab({ width: 1440, height: 900, mobile: false, theme });
    await call("Page.navigate", { url: origin + "/design-system" }, s);
    await waitText(s, "Design system showcase");
    await shot(s, `showcase-desktop-${theme}`, true);
    report.screenshots.push(`showcase-desktop-${theme}`);
    const first = await ev(s, "window.__firstFrame");
    check(`no theme flash (${theme}): first frame already uses the saved theme`, first?.theme === theme, first);
    await sleep(300);
    const contrast = await ev(s, "document.querySelector('[data-testid=contrast-summary]')?.textContent");
    check(`live contrast (${theme})`, /^All \d+ text pairings pass AA/.test(contrast ?? ""), contrast);

    // Keyboard: Tab through the first 60 stops and confirm each focused element shows a visible indicator.
    const stops = [];
    for (let i = 0; i < 60; i++) {
      await call("Input.dispatchKeyEvent", { type: "keyDown", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 }, s);
      await call("Input.dispatchKeyEvent", { type: "keyUp", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 }, s);
      stops.push(await ev(s, `(() => { const el = document.activeElement; if (!el || el === document.body) return null;
        const cs = getComputedStyle(el); const name = (el.getAttribute("aria-label") || el.textContent || el.tagName).trim().slice(0, 40);
        const outline = cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) >= 2;
        const ring = /rgb/.test(cs.boxShadow) && cs.boxShadow !== "none";
        return { name, tag: el.tagName.toLowerCase(), visible: outline || ring, outline: cs.outlineStyle + " " + cs.outlineWidth + " " + cs.outlineColor,
          focusVisible: el.matches(":focus-visible") }; })()`));
    }
    const focused = stops.filter(Boolean);
    const missing = focused.filter(stop => !stop.visible);
    check(`keyboard focus visible on every Tab stop (${theme}, ${focused.length} stops)`, focused.length > 20 && missing.length === 0, missing.slice(0, 5));
    report[`tabStops_${theme}`] = focused;
    await close(targetId);
  }
  // Reduced motion: emulate the OS preference and confirm tokens and computed transitions collapse to ~0.
  const { s, targetId } = await tab({ width: 1440, height: 900, mobile: false, theme: "dark", reducedMotion: true });
  await call("Page.navigate", { url: origin + "/design-system" }, s);
  await waitText(s, "Design system showcase");
  const motion = await ev(s, `({ token: getComputedStyle(document.documentElement).getPropertyValue("--dt-duration-base").trim(),
    button: getComputedStyle(document.querySelector('[data-slot=button]')).transitionDuration,
    pulse: getComputedStyle(document.querySelector('.animate-pulse')).animationDuration,
    badge: document.querySelector('[data-testid=motion-state]')?.textContent })`);
  check("reduced motion: duration tokens 0ms, transitions and animations ≈ 0", motion.token === "0ms" &&
    parseFloat(motion.button) <= 0.0001 && parseFloat(motion.pulse) <= 0.0001 && /reduced/.test(motion.badge), motion);
  await shot(s, "showcase-reduced-motion", false);
  await close(targetId);
  const { s: m, targetId: mt } = await tab({ width: 390, height: 844, mobile: true, theme: "dark" });
  await call("Page.navigate", { url: origin + "/design-system" }, m);
  await waitText(m, "Design system showcase");
  await shot(m, "showcase-mobile-dark", true);
  await close(mt);
}

check("no console errors, warnings or exceptions", consoleProblems.length === 0, consoleProblems.slice(0, 10));
writeFileSync(join(outDir, "report.json"), JSON.stringify(report, null, 2));
socket.close(); chrome.kill(); server.close();
await sleep(500);
try { rmSync(profile, { recursive: true, force: true }); } catch { /* Chrome may still hold files on Windows */ }
process.exit(report.checks.every(c => c.ok) ? 0 : 1);
