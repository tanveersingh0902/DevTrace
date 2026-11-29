// Visual baseline and browser checks for the DevTrace frontend. Zero dependencies (Node >= 20, Chrome installed).
//
//   node scripts/visual-capture.mjs --dist <built dist dir> --out <screenshot dir> [--themes dark,light] [--mobile-themes dark]
//
// Serves the production build with a fixture-backed mock API (no backend, database or credentials), drives headless
// Chrome over the DevTools protocol, screenshots every route in each theme, and, when the build includes the
// /design-system showcase (VITE_ENABLE_SHOWCASE=true), runs browser checks: keyboard focus visibility, reduced motion,
// first-frame theme (no flash) and live contrast. Writes <out>/report.json and exits 1 if any check fails.
import http from "node:http";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { extname, join, resolve } from "node:path";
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
const pid = "aaaaaaaa-aaaa-4aaa-baaa-aaaaaaaaaaaa", rid = "cccccccc-cccc-4ccc-bccc-cccccccccccc";
const rid2 = "dddddddd-dddd-4ddd-bddd-dddddddddddd", run = "11111111-1111-4111-b111-111111111111";
const sid = "eeeeeeee-eeee-4eee-beee-eeeeeeeeeeee", gid = "22222222-2222-4222-b222-222222222222";
const uid = "99999999-9999-4999-b999-999999999999", other = "bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb";
const stamp = "2026-11-29T10:30:00Z";
const user = { id: uid, display_name: "Sam Rivera", email: "sam@example.org" };
const proj = (id, name, description, role) => ({ id, name, description, role, created_at: stamp, updated_at: stamp });
const projects = [proj(pid, "Atlas platform", "Core web platform and shared UI packages.", "OWNER"),
  proj("a2aaaaaa-aaaa-4aaa-baaa-aaaaaaaaaaaa", "Billing service", "Invoices, payment intents and ledger reconciliation.", "ADMIN"),
  proj("a3aaaaaa-aaaa-4aaa-baaa-aaaaaaaaaaaa", "Mobile client", null, "MEMBER"),
  proj("a4aaaaaa-aaaa-4aaa-baaa-aaaaaaaaaaaa", "Design tokens", "Shared tokens consumed by every client.", "VIEWER")];
const repo = (id, name, type, status) => ({ id, project_id: pid, created_by: uid, name, description: type === "GITHUB" ? "Main web client." : null,
  source_type: type, source_url: type === "GITHUB" ? "https://github.com/example/atlas-web" : null, requested_ref: null, status,
  created_at: stamp, updated_at: stamp });
const repos = [repo(rid, "atlas-web", "GITHUB", "READY"), repo(rid2, "legacy-tools", "ZIP_UPLOAD", "FAILED")];
const snapshot = { id: sid, repository_id: rid, source_revision: "4f2c9a1be07d55aa01c3", content_digest: "f3".repeat(32),
  file_count: 128, total_size: 482113, created_at: stamp };
const job = (id, status) => ({ id, project_id: pid, repository_id: rid, kind: "GITHUB_IMPORT", status, stage: "COMPLETE", requested_ref: null,
  resolved_revision: status === "SUCCEEDED" ? "4f2c9a1be07d55aa01c3" : null, snapshot_id: status === "SUCCEEDED" ? sid : null,
  attempt_count: 1, max_attempts: 3, cancel_requested: false, error_code: status === "FAILED" ? "rate_limited" : null, retry_of_id: null,
  created_at: stamp, started_at: stamp, finished_at: stamp, available_at: stamp });
const analysisRun = { id: run, project_id: pid, repository_source_id: rid, snapshot_id: sid, content_digest: "f3".repeat(32),
  source_revision: "4f2c9a1be07d55aa01c3", analyzer_version: "structural-1", configuration: {}, status: "completed",
  counts: { files: 12 }, diagnostic_summary: null, error_code: null, created_at: stamp, started_at: stamp, finished_at: stamp };
const files = ["src/app/main.tsx", "src/app/App.tsx", "src/app/routes.tsx", "src/api/client.ts", "src/api/errors.ts",
  "src/components/Button.tsx", "src/components/Card.tsx", "src/lib/cn.ts", "src/features/graph/Canvas.tsx",
  "src/features/graph/layout.ts", "src/features/auth/useAuth.ts", "src/features/auth/AuthPage.tsx"];
const hex = i => (i + 10).toString(16).padStart(2, "0").repeat(16);
const nodes = files.map((path, i) => ({ id: hex(i), kind: "file", path, label: path.split("/").at(-1), name: null, qualified_name: null,
  symbol_kind: null, language: "typescript", fan_in: 0, fan_out: 0, metadata: null }));
const ext = (i, name) => ({ id: hex(i), kind: "external", path: name, label: name, name: null, qualified_name: null, symbol_kind: null,
  language: null, fan_in: 0, fan_out: 0, metadata: { builtin: false } });
nodes.push(ext(20, "react"), ext(21, "axios"), ext(22, "@xyflow/react"));
nodes.push({ id: hex(23), kind: "unresolved", path: "./legacy", label: "? ./legacy", name: null, qualified_name: null, symbol_kind: null,
  language: null, fan_in: 0, fan_out: 0, metadata: { resolution: "unresolved" } });
const N = i => nodes[i].id;
const pairs = [[0,1],[0,20],[1,2],[1,20],[2,11],[2,8],[3,21],[3,4],[4,3],[5,7],[6,7],[8,9],[8,22],[8,6],[11,10],[11,5],[10,3],[1,23],[9,7]];
const idx = i => i >= 20 ? 12 + (i - 20) : i;
const edges = pairs.map(([s, t], k) => ({ id: "edge" + k, source: N(idx(s)), target: N(idx(t)), kind: "import", import_kind: "named",
  imported_name: "x", local_name: "x", original_name: null, specifier: "./x", resolution: t === 23 ? "unresolved" : t >= 20 ? "external" : "resolved",
  confidence: t === 23 ? "none" : k % 5 === 0 ? "medium" : "high", is_type_only: k === 9, evidence: "import { x } from \"./x\"",
  source_line: 2, source_column: 0, end_line: 2, end_column: 26, metadata: null }));
for (const e of edges) { nodes.find(n => n.id === e.source).fan_out++; nodes.find(n => n.id === e.target).fan_in++; }
const metrics = { node_count: nodes.length, edge_count: edges.length, node_counts_by_kind: { file: 12, external: 3, unresolved: 1 },
  edge_counts_by_kind: { import: edges.length }, resolution_counts: { resolved: 14, external: 4, unresolved: 1 }, type_only_edges: 1,
  value_edges: edges.length - 1, avg_fan_in: 1.19, avg_fan_out: 1.19, max_fan_in: 3, max_fan_out: 4, dependency_avg_fan_in: 1,
  dependency_avg_fan_out: 1, dependency_max_fan_in: 1, dependency_max_fan_out: 1, connected_components: 1,
  dependency_connected_components: 1, strongly_connected_components: 15, density: 0.0792, dependency_density: 0.05,
  circular_dependencies: [], coupling: { internal_module_links: 14, external_package_links: 4, avg_instability: 0.52,
    top_coupled_nodes: nodes.slice(0, 5).map(n => ({ node_id: n.id, path: n.path, afferent_coupling: n.fan_in, efferent_coupling: n.fan_out,
      instability: n.fan_out / Math.max(1, n.fan_in + n.fan_out) })) } };
const summary = { run_id: run, graph_id: gid, version: "depgraph-1", configuration: {}, node_count: nodes.length, edge_count: edges.length,
  file_count: 12, module_count: 0, symbol_count: 0, external_count: 3, unresolved_count: 1, truncated: false, metrics, diagnostics: null,
  has_circular_dependencies: true, circular_dependency_count: 1 };
const projection = { run_id: run, graph_id: gid, version: "depgraph-1", summary, nodes, edges, truncated: false, diagnostics: null,
  limits: { center_node_id: null, depth: null, direction: null, max_nodes: 200, max_edges: 500, kinds: ["file", "external", "unresolved"],
    edge_kinds: null, exclude_type_only: false } };
const cycles = { count: 1, truncated: false, cycles: [{ size: 2, nodes: [N(3), N(4)].map(id => { const n = nodes.find(x => x.id === id);
  return { node_id: id, kind: "file", path: n.path, label: n.label }; }), edges: [edges[7], edges[8]].map(e => ({ edge_id: e.id,
  source: e.source, target: e.target, kind: "import", specifier: "./x", confidence: "high", is_type_only: false })) }] };
const fileDetail = path => ({ path, language: "typescript", status: "parsed", size: 1840, sha256: "ab".repeat(32),
  symbols: [{ name: "App", kind: "function", start_line: 8, qualified_name: "App" }], imports: [{ specifier: "./routes", kind: "named", start_line: 2 }],
  exports: [{ name: "App", kind: "named", start_line: 8 }], diagnostics: [], incoming_edges: edges.filter(e => e.target === N(1)),
  outgoing_edges: edges.filter(e => e.source === N(1)) });
const flowNodes = [{ id: "f1", label: "GET /users", path: "src/api/routes.ts", start_line: 4, kind: "route", entry: true },
  { id: "f2", label: "listUsers", path: "src/api/users.ts", start_line: 10, kind: "function" },
  { id: "f3", label: "query", path: "src/db/query.ts", start_line: 3, kind: "function", cycle: "c1" },
  { id: "f4", label: "retry", path: "src/db/retry.ts", start_line: 7, kind: "function", cycle: "c1" },
  { id: "f5", label: "serialize", path: "src/api/serialize.ts", start_line: 1, kind: "function" }];
const rel = (id, s, t, kind = "call", resolution = "resolved") => ({ id, source: s, target: t, kind, resolution, confidence: "high",
  evidence: "listUsers(req)", expression: kind === "route" ? "app.get" : "call()", path: "src/api/routes.ts", start_line: 4, start_column: 2 });
const flow = { nodes: flowNodes, edges: [rel("r1", "f1", "f2", "route"), rel("r2", "f2", "f3"), rel("r3", "f3", "f4"), rel("r4", "f4", "f3"),
  rel("r5", "f2", "f5"), rel("r6", "f5", null, "call", "unresolved")], truncated: false, limits: { max_nodes: 100, max_edges: 200, depth: 1 },
  summary: { nodes: 5, relationships: 6, recursive_components: 1 } };

let mode = { signedIn: true, emptyProjects: false };
function api(path, query) {
  const page = items => ({ items, next_cursor: null });
  if (path === "/auth/refresh") return mode.signedIn ? [200, { access_token: "fixture" }] : [401, { code: "unauthorized" }];
  if (path === "/auth/me") return [200, user];
  if (path.startsWith("/auth/")) return [200, { access_token: "fixture" }];
  if (path === "/projects") return [200, page(mode.emptyProjects ? [] : projects)];
  const base = "/projects/" + pid, runBase = base + "/analysis-runs/" + run;
  if (path === base) return [200, projects[0]];
  if (path === base + "/members") return [200, page([{ user_id: uid, role: "OWNER" }, { user_id: other, role: "ADMIN" },
    { user_id: "cccccccc-1111-4111-b111-111111111111", role: "MEMBER" }, { user_id: "cccccccc-2222-4222-b222-222222222222", role: "VIEWER" }])];
  if (path === base + "/repositories") return [200, page(repos)];
  if (path === base + "/repositories/" + rid) return [200, repos[0]];
  if (path.endsWith("/snapshots")) return [200, page([snapshot])];
  if (path.endsWith("/repositories/" + rid + "/jobs")) return [200, page([job("j1000000-0000-4000-8000-000000000001", "SUCCEEDED"),
    job("j2000000-0000-4000-8000-000000000002", "FAILED")])];
  if (path === base + "/analysis-runs") return [200, page([analysisRun])];
  if (path === runBase) return [200, analysisRun];
  if (path === runBase + "/summary") return [200, { run_id: run, snapshot_id: sid, analyzer_version: "structural-1", status: "completed",
    counts: { files: 12 }, diagnostic_summary: null, graph_status: "completed", graph_id: gid }];
  if (path === runBase + "/graph") return [200, projection];
  if (path === runBase + "/graph/summary") return [200, summary];
  if (path === runBase + "/graph/circular-dependencies") return [200, cycles];
  if (path === runBase + "/files") return [200, { items: files.map(p => ({ path: p, language: "typescript", status: "parsed", size: 1000,
    sha256: "ab".repeat(32) })), next_cursor: null, total: files.length }];
  if (path.startsWith(runBase + "/files/")) return [200, fileDetail(decodeURIComponent(path.slice((runBase + "/files/").length)))];
  if (path.startsWith(runBase + "/graph/edges/")) { const e = edges.find(x => path.endsWith("/" + x.id)) ?? edges[0];
    return [200, { edge: e, source_node: nodes.find(n => n.id === e.source), target_node: nodes.find(n => n.id === e.target) }]; }
  if (path === runBase + "/graph/search") return [200, { nodes: nodes.filter(n => n.label.toLowerCase().includes(String(query.get("q")).toLowerCase())),
    total: 2, truncated: false }];
  if (path === runBase + "/flow/status") return [200, { status: "completed", stage: "COMPLETE",
    configuration: { max_nodes: 100, max_edges: 200, max_neighborhood_size: 100, max_traversal_depth: 10 } }];
  if (path === runBase + "/flow/routes") return [200, page([flowNodes[0]])];
  if (path === runBase + "/flow") return [200, flow];
  if (path.startsWith(runBase + "/flow/relationships/")) return [200, flow.edges[0]];
  return [404, { code: "not_found" }];
}

const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2" };
const server = http.createServer((req, res) => {
  const url = new URL(req.url, "http://localhost");
  if (url.pathname.startsWith("/api/v1/")) {
    const [status, body] = api(url.pathname.slice(7), url.searchParams);
    res.writeHead(status, { "content-type": "application/json", "x-request-id": "fixture" });
    return res.end(JSON.stringify(body));
  }
  let file = join(dist, decodeURIComponent(url.pathname));
  if (!file.startsWith(dist) || !existsSync(file) || url.pathname === "/") file = join(dist, "index.html");
  res.writeHead(200, { "content-type": types[extname(file)] ?? "application/octet-stream" });
  res.end(readFileSync(file));
});
await new Promise(r => server.listen(0, "127.0.0.1", r));
const origin = "http://localhost:" + server.address().port;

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
  ["12-explorer-execution-flow", exp + "?view=flow", "Inspect relationship"],
  ["13-error-state", "/projects/00000000-0000-4000-8000-000000000000", "Project unavailable"]
];
const report = { generated: new Date().toISOString(), screenshots: [], checks: [], console: consoleProblems };
const check = (name, ok, detail) => { report.checks.push({ name, ok, detail }); console.log((ok ? "pass " : "FAIL ") + name + (detail ? " — " + JSON.stringify(detail) : "")); };

const viewports = [...themes.map(t => ["desktop", 1440, 900, false, t]), ...mobileThemes.map(t => ["mobile", 390, 844, true, t])];
for (const [label, width, height, mobile, theme] of viewports) {
  for (const [name, path, text, m = {}, full = true] of pages) {
    mode = { signedIn: true, emptyProjects: false, ...m };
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
