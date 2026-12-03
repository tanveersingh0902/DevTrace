// Fixture-backed mock of the DevTrace API plus a static server for a production build. No backend, database or
// credentials. Shared by scripts/visual-capture.mjs (screenshots) and the Playwright suite (e2e/).
//
//   node scripts/mock-api.mjs --dist dist --port 4173      (standalone, used by playwright.config.ts)
//
// Fixture mode (signed in, empty project list) defaults to setMode() and can be overridden per browser context with a
// "devtrace-fixture" cookie such as "signedIn=0;emptyProjects=1", so parallel tests stay isolated.
import http from "node:http";
import { gzipSync } from "node:zlib";
import { existsSync, readFileSync, statSync } from "node:fs";
import { extname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

// ---------- fixtures (same world as docs/ui-ux/baseline) ----------
export const pid = "aaaaaaaa-aaaa-4aaa-baaa-aaaaaaaaaaaa", rid = "cccccccc-cccc-4ccc-bccc-cccccccccccc";
export const rid2 = "dddddddd-dddd-4ddd-bddd-dddddddddddd", run = "11111111-1111-4111-b111-111111111111";
export const sid = "eeeeeeee-eeee-4eee-beee-eeeeeeeeeeee", gid = "22222222-2222-4222-b222-222222222222";
export const uid = "99999999-9999-4999-b999-999999999999", other = "bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb";
export const stamp = "2026-11-29T10:30:00Z";
export const user = { id: uid, display_name: "Sam Rivera", email: "sam@example.org" };
export const proj = (id, name, description, role) => ({ id, name, description, role, created_at: stamp, updated_at: stamp });
export const projects = [proj(pid, "Atlas platform", "Core web platform and shared UI packages.", "OWNER"),
  proj("a2aaaaaa-aaaa-4aaa-baaa-aaaaaaaaaaaa", "Billing service", "Invoices, payment intents and ledger reconciliation.", "ADMIN"),
  proj("a3aaaaaa-aaaa-4aaa-baaa-aaaaaaaaaaaa", "Mobile client", null, "MEMBER"),
  proj("a4aaaaaa-aaaa-4aaa-baaa-aaaaaaaaaaaa", "Design tokens", "Shared tokens consumed by every client.", "VIEWER")];
export const repo = (id, name, type, status) => ({ id, project_id: pid, created_by: uid, name, description: type === "GITHUB" ? "Main web client." : null,
  source_type: type, source_url: type === "GITHUB" ? "https://github.com/example/atlas-web" : null, requested_ref: null, status,
  created_at: stamp, updated_at: stamp });
export const repos = [repo(rid, "atlas-web", "GITHUB", "READY"), repo(rid2, "legacy-tools", "ZIP_UPLOAD", "FAILED")];
export const snapshot = { id: sid, repository_id: rid, source_revision: "4f2c9a1be07d55aa01c3", content_digest: "f3".repeat(32),
  file_count: 128, total_size: 482113, created_at: stamp };
export const job = (id, status) => ({ id, project_id: pid, repository_id: rid, kind: "GITHUB_IMPORT", status, stage: "COMPLETE", requested_ref: null,
  resolved_revision: status === "SUCCEEDED" ? "4f2c9a1be07d55aa01c3" : null, snapshot_id: status === "SUCCEEDED" ? sid : null,
  attempt_count: 1, max_attempts: 3, cancel_requested: false, error_code: status === "FAILED" ? "rate_limited" : null, retry_of_id: null,
  created_at: stamp, started_at: stamp, finished_at: stamp, available_at: stamp });
export const analysisRun = { id: run, project_id: pid, repository_source_id: rid, snapshot_id: sid, content_digest: "f3".repeat(32),
  source_revision: "4f2c9a1be07d55aa01c3", analyzer_version: "structural-1", configuration: {}, status: "completed",
  counts: { files: 12 }, diagnostic_summary: null, error_code: null, created_at: stamp, started_at: stamp, finished_at: stamp };
export const files = ["src/app/main.tsx", "src/app/App.tsx", "src/app/routes.tsx", "src/api/client.ts", "src/api/errors.ts",
  "src/components/Button.tsx", "src/components/Card.tsx", "src/lib/cn.ts", "src/features/graph/Canvas.tsx",
  "src/features/graph/layout.ts", "src/features/auth/useAuth.ts", "src/features/auth/AuthPage.tsx"];
export const hex = i => (i + 10).toString(16).padStart(2, "0").repeat(16);
export const nodes = files.map((path, i) => ({ id: hex(i), kind: "file", path, label: path.split("/").at(-1), name: null, qualified_name: null,
  symbol_kind: null, language: "typescript", fan_in: 0, fan_out: 0, metadata: null }));
export const ext = (i, name) => ({ id: hex(i), kind: "external", path: name, label: name, name: null, qualified_name: null, symbol_kind: null,
  language: null, fan_in: 0, fan_out: 0, metadata: { builtin: false } });
nodes.push(ext(20, "react"), ext(21, "axios"), ext(22, "@xyflow/react"));
nodes.push({ id: hex(23), kind: "unresolved", path: "./legacy", label: "? ./legacy", name: null, qualified_name: null, symbol_kind: null,
  language: null, fan_in: 0, fan_out: 0, metadata: { resolution: "unresolved" } });
export const N = i => nodes[i].id;
export const pairs = [[0,1],[0,20],[1,2],[1,20],[2,11],[2,8],[3,21],[3,4],[4,3],[5,7],[6,7],[8,9],[8,22],[8,6],[11,10],[11,5],[10,3],[1,23],[9,7]];
export const idx = i => i >= 20 ? 12 + (i - 20) : i;
export const edges = pairs.map(([s, t], k) => ({ id: "edge" + k, source: N(idx(s)), target: N(idx(t)), kind: "import", import_kind: "named",
  imported_name: "x", local_name: "x", original_name: null, specifier: "./x", resolution: t === 23 ? "unresolved" : t >= 20 ? "external" : "resolved",
  confidence: t === 23 ? "none" : k % 5 === 0 ? "medium" : "high", is_type_only: k === 9, evidence: "import { x } from \"./x\"",
  source_line: 2, source_column: 0, end_line: 2, end_column: 26, metadata: null }));
for (const e of edges) { nodes.find(n => n.id === e.source).fan_out++; nodes.find(n => n.id === e.target).fan_in++; }
export const metrics = { node_count: nodes.length, edge_count: edges.length, node_counts_by_kind: { file: 12, external: 3, unresolved: 1 },
  edge_counts_by_kind: { import: edges.length }, resolution_counts: { resolved: 14, external: 4, unresolved: 1 }, type_only_edges: 1,
  value_edges: edges.length - 1, avg_fan_in: 1.19, avg_fan_out: 1.19, max_fan_in: 3, max_fan_out: 4, dependency_avg_fan_in: 1,
  dependency_avg_fan_out: 1, dependency_max_fan_in: 1, dependency_max_fan_out: 1, connected_components: 1,
  dependency_connected_components: 1, strongly_connected_components: 15, density: 0.0792, dependency_density: 0.05,
  circular_dependencies: [], coupling: { internal_module_links: 14, external_package_links: 4, avg_instability: 0.52,
    top_coupled_nodes: nodes.slice(0, 5).map(n => ({ node_id: n.id, path: n.path, afferent_coupling: n.fan_in, efferent_coupling: n.fan_out,
      instability: n.fan_out / Math.max(1, n.fan_in + n.fan_out) })) } };
export const summary = { run_id: run, graph_id: gid, version: "depgraph-1", configuration: {}, node_count: nodes.length, edge_count: edges.length,
  file_count: 12, module_count: 0, symbol_count: 0, external_count: 3, unresolved_count: 1, truncated: false, metrics, diagnostics: null,
  has_circular_dependencies: true, circular_dependency_count: 1 };
export const projection = { run_id: run, graph_id: gid, version: "depgraph-1", summary, nodes, edges, truncated: false, diagnostics: null,
  limits: { center_node_id: null, depth: null, direction: null, max_nodes: 200, max_edges: 500, kinds: ["file", "external", "unresolved"],
    edge_kinds: null, exclude_type_only: false } };
export const cycles = { count: 1, truncated: false, cycles: [{ size: 2, nodes: [N(3), N(4)].map(id => { const n = nodes.find(x => x.id === id);
  return { node_id: id, kind: "file", path: n.path, label: n.label }; }), edges: [edges[7], edges[8]].map(e => ({ edge_id: e.id,
  source: e.source, target: e.target, kind: "import", specifier: "./x", confidence: "high", is_type_only: false })) }] };
export const fileDetail = path => ({ path, language: "typescript", status: "parsed", size: 1840, sha256: "ab".repeat(32),
  symbols: [{ name: "App", kind: "function", start_line: 8, qualified_name: "App" }], imports: [{ specifier: "./routes", kind: "named", start_line: 2 }],
  exports: [{ name: "App", kind: "named", start_line: 8 }], diagnostics: [], incoming_edges: edges.filter(e => e.target === N(1)),
  outgoing_edges: edges.filter(e => e.source === N(1)) });
export const flowNodes = [{ id: "f1", label: "GET /users", path: "src/api/routes.ts", start_line: 4, kind: "route", entry: true },
  { id: "f2", label: "listUsers", path: "src/api/users.ts", start_line: 10, kind: "function" },
  { id: "f3", label: "query", path: "src/db/query.ts", start_line: 3, kind: "function", cycle: "c1" },
  { id: "f4", label: "retry", path: "src/db/retry.ts", start_line: 7, kind: "function", cycle: "c1" },
  { id: "f5", label: "serialize", path: "src/api/serialize.ts", start_line: 1, kind: "function" }];
export const rel = (id, s, t, kind = "call", resolution = "resolved") => ({ id, source: s, target: t, kind, resolution, confidence: "high",
  evidence: "listUsers(req)", expression: kind === "route" ? "app.get" : "call()", path: "src/api/routes.ts", start_line: 4, start_column: 2 });
export const flow = { nodes: flowNodes, edges: [rel("r1", "f1", "f2", "route"), rel("r2", "f2", "f3"), rel("r3", "f3", "f4"), rel("r4", "f4", "f3"),
  rel("r5", "f2", "f5"), rel("r6", "f5", null, "call", "unresolved")], truncated: false, limits: { max_nodes: 100, max_edges: 200, depth: 1 },
  summary: { nodes: 5, relationships: 6, recursive_components: 1 } };


let defaults = { signedIn: true, emptyProjects: false };
export function setMode(next) { defaults = { signedIn: true, emptyProjects: false, ...next }; }
let mode = defaults;

export function api(path, query) {
  const page = items => ({ items, next_cursor: null });
  if (path === "/auth/refresh") return mode.signedIn ? [200, { access_token: "fixture", token_type: "bearer", user }] : [401, { code: "unauthorized" }];
  if (path === "/auth/me") return [200, user];
  if (path.startsWith("/auth/")) return [200, { access_token: "fixture", token_type: "bearer", user }];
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
function cookieMode(header) {
  const raw = /(?:^|;\s*)devtrace-fixture=([^;]+)/.exec(header ?? "")?.[1];
  if (!raw) return defaults;
  const parts = new URLSearchParams(decodeURIComponent(raw).replace(/;/g, "&"));
  return { signedIn: parts.get("signedIn") !== "0", emptyProjects: parts.get("emptyProjects") === "1" };
}

/** Serves the build at dist and the mock API under /api/v1. Resolves with the server and its origin. */
const compressed = new Map();

export async function startMockServer({ dist, port = 0 }) {
  const root = resolve(dist);
  if (!existsSync(join(root, "index.html"))) throw new Error("No build at " + root + ". Run vite build first.");
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://localhost");
    if (url.pathname.startsWith("/api/v1/")) {
      mode = cookieMode(req.headers.cookie);
      const [status, body] = api(url.pathname.slice(7), url.searchParams);
      res.writeHead(status, { "content-type": "application/json", "x-request-id": "fixture" });
      return res.end(JSON.stringify(body));
    }
    let file = join(root, decodeURIComponent(url.pathname));
    if (!file.startsWith(root) || !existsSync(file) || url.pathname === "/") file = join(root, "index.html");
    const cache = file.includes(join(root, "assets")) ? "public, max-age=31536000, immutable" : "no-cache";
    const type = types[extname(file)] ?? "application/octet-stream";
    // Production-like transfer: text assets are gzip-compressed as any static host would (fonts and images already are).
    const textual = type.startsWith("text/") || type.includes("javascript") || type === "image/svg+xml";
    if (textual && (req.headers["accept-encoding"] ?? "").includes("gzip")) {
      // Keyed by path and modification time so a rebuild is never served from a stale entry.
      const key = file + ":" + statSync(file).mtimeMs;
      let body = compressed.get(key);
      if (!body) compressed.set(key, body = gzipSync(readFileSync(file), { level: 9 }));
      res.writeHead(200, { "content-type": type, "cache-control": cache, "content-encoding": "gzip", vary: "accept-encoding" });
      return res.end(body);
    }
    res.writeHead(200, { "content-type": type, "cache-control": cache });
    res.end(readFileSync(file));
  });
  await new Promise(r => server.listen(port, "127.0.0.1", r));
  return { server, origin: "http://localhost:" + server.address().port };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const arg = (name, fallback) => { const i = process.argv.indexOf("--" + name); return i > 0 ? process.argv[i + 1] : fallback; };
  const { origin } = await startMockServer({ dist: arg("dist", "dist"), port: Number(arg("port", "4173")) });
  console.log("DevTrace mock server on " + origin);
}
