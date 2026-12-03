import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import "../../test/desktop";
import { resetPreferences } from "../../lib/preferences";
import { MemoryRouter, useLocation } from "react-router-dom";
import { AxiosError, type AxiosAdapter, type InternalAxiosRequestConfig } from "axios";
import { auth, authClient, apiClient } from "../../lib/api-client";
import { AppRoutes } from "../../app/AppRoutes";
import { polling } from "../repositories/useJobPolling";
import { clearPrefetch } from "../../lib/prefetch";
import { answerConfirm } from "../../test/confirm";
import type { GraphEdge, GraphNode } from "../../lib/contracts";

const pid = "aaaaaaaa-aaaa-4aaa-baaa-aaaaaaaaaaaa";
const rid = "cccccccc-cccc-4ccc-bccc-cccccccccccc";
const run = "11111111-1111-4111-b111-111111111111";
const sid = "eeeeeeee-eeee-4eee-beee-eeeeeeeeeeee";
const gid = "22222222-2222-4222-b222-222222222222";
const stamp = "2026-11-29T00:00:00Z";
const user = { id: pid, display_name: "Sam", email: "sam@example.org" };
const project = (role: string) => ({ id: pid, name: "Atlas", description: null, role, created_at: stamp, updated_at: stamp });
const repository = { id: rid, project_id: pid, created_by: pid, name: "Tools", description: null, source_type: "ZIP_UPLOAD",
  source_url: null, requested_ref: null, status: "READY", created_at: stamp, updated_at: stamp };
const snapshot = { id: sid, repository_id: rid, source_revision: null, content_digest: "f".repeat(64), file_count: 5,
  total_size: 900, created_at: stamp };
const analysisRun = (status: string, fields: Record<string, unknown> = {}) => ({ id: run, project_id: pid,
  repository_source_id: rid, snapshot_id: sid, content_digest: "f".repeat(64), source_revision: null,
  analyzer_version: "structural-1", configuration: {}, status, counts: status === "completed" ? { files: 4 } : null,
  diagnostic_summary: null, error_code: null, created_at: stamp, started_at: null, finished_at: null, ...fields });
const graphStatus = (status: string, stage = "QUEUED", fields: Record<string, unknown> = {}) => ({ job_id: gid, run_id: run,
  project_id: pid, repository_source_id: rid, snapshot_id: sid, version: "depgraph-1", configuration: {}, status, stage,
  node_count: 0, edge_count: 0, truncated: false, error_code: null, created_at: stamp, started_at: null, finished_at: null, ...fields });
const explorerSummary = (graph_status: string) => ({ run_id: run, snapshot_id: sid, analyzer_version: "structural-1",
  status: "completed", counts: { files: 4 }, diagnostic_summary: null, graph_status, graph_id: graph_status === "not_started" ? null : gid });

const node = (id: string, kind: GraphNode["kind"], path: string, label = path.split("/").at(-1)!, extra: Partial<GraphNode> = {}): GraphNode =>
  ({ id, kind, path, label, name: null, qualified_name: null, symbol_kind: null, language: kind === "file" ? "typescript" : null,
    fan_in: 1, fan_out: 1, metadata: null, ...extra });
const edge = (id: string, source: string, target: string, extra: Partial<GraphEdge> = {}): GraphEdge => ({ id, source, target,
  kind: "import", import_kind: "named", imported_name: "x", local_name: "x", original_name: null, specifier: "./b",
  resolution: "resolved", confidence: "high", is_type_only: false, evidence: "import { x } from \"./b\"", source_line: 3,
  source_column: 0, end_line: 3, end_column: 24, metadata: null, ...extra });
const A = node("a".repeat(32), "file", "src/a.ts");
const B = node("b".repeat(32), "file", "src/b.ts");
const REACT = node("c".repeat(32), "external", "react", "react");
const MISSING = node("d".repeat(32), "unresolved", "./missing", "? ./missing (ambiguous: 2)",
  { metadata: { resolution: "ambiguous", candidates: ["src/missing.ts", "src/missing/index.ts"] } });
const SYMBOL = node("e".repeat(64), "symbol", "src/c.ts", "helper", { symbol_kind: "function", qualified_name: "helper" });
const EDGES = [
  edge("e1", A.id, B.id),
  edge("e2", A.id, B.id, { import_kind: "type_only", is_type_only: true, imported_name: "T", confidence: "medium" }),
  edge("e3", B.id, A.id, { specifier: "./a" }),
  edge("e4", A.id, REACT.id, { specifier: "react", resolution: "external" }),
  edge("e5", A.id, MISSING.id, { specifier: "./missing", resolution: "ambiguous", confidence: "low" })
];
const metrics = { node_count: 4, edge_count: 5, node_counts_by_kind: { file: 2, external: 1, unresolved: 1 },
  edge_counts_by_kind: { import: 5 }, resolution_counts: { resolved: 3, external: 1, ambiguous: 1 }, type_only_edges: 1,
  value_edges: 4, avg_fan_in: 1.25, avg_fan_out: 1.25, max_fan_in: 2, max_fan_out: 4, dependency_avg_fan_in: 1,
  dependency_avg_fan_out: 1, dependency_max_fan_in: 1, dependency_max_fan_out: 1, connected_components: 1,
  dependency_connected_components: 1, strongly_connected_components: 1, density: 0.4167, dependency_density: 0.2,
  circular_dependencies: [], coupling: { internal_module_links: 3, external_package_links: 1, avg_instability: 0.5,
    top_coupled_nodes: [{ node_id: A.id, path: "src/a.ts", afferent_coupling: 1, efferent_coupling: 4, instability: 0.8 }] } };
const summary = { run_id: run, graph_id: gid, version: "depgraph-1", configuration: {}, node_count: 48, edge_count: 78,
  file_count: 13, module_count: 13, symbol_count: 17, external_count: 3, unresolved_count: 2, truncated: false, metrics,
  diagnostics: null, has_circular_dependencies: true, circular_dependency_count: 1 };
const projection = (nodes: GraphNode[], edges: GraphEdge[], limits: Record<string, unknown> = {}, truncated = true) => ({
  run_id: run, graph_id: gid, version: "depgraph-1", summary, nodes, edges, truncated, diagnostics: null,
  limits: { center_node_id: null, depth: null, direction: null, max_nodes: 200, max_edges: 500,
    kinds: ["file", "external", "unresolved"], edge_kinds: null, exclude_type_only: false, ...limits } });
const cycles = { count: 1, truncated: false, cycles: [{ size: 2, nodes: [
  { node_id: A.id, kind: "file", path: "src/a.ts", label: "a.ts" }, { node_id: B.id, kind: "file", path: "src/b.ts", label: "b.ts" }],
  edges: [{ edge_id: "e1", source: A.id, target: B.id, kind: "import", specifier: "./b", confidence: "high", is_type_only: false },
    { edge_id: "e3", source: B.id, target: A.id, kind: "import", specifier: "./a", confidence: "high", is_type_only: false }] }] };
const fileDetail = { path: "src/a.ts", language: "typescript", status: "parsed", size: 120, sha256: "a".repeat(64),
  symbols: [{ name: "main", kind: "function", start_line: 5, qualified_name: "main" }],
  imports: [{ specifier: "./b", kind: "named", start_line: 3 }], exports: [], diagnostics: [], incoming_edges: [EDGES[2]],
  outgoing_edges: EDGES.filter(e => e.source === A.id) };
const empty = { items: [], next_cursor: null };

type Call = { url: string; method: string; params: Record<string, unknown>; config: InternalAxiosRequestConfig };
type Reply = [number, unknown] | Promise<[number, unknown]>;
type Handler = (call: Call) => Reply | undefined;
let calls: Call[] = [];
const runBase = "/projects/" + pid + "/analysis-runs/" + run;

/** Answers the explorer endpoints with fixture data; `override` handles what a test varies. */
function serve(role: string, override: Handler = () => undefined): AxiosAdapter {
  return async config => {
    const call = { url: config.url!, method: config.method!, params: (config.params ?? {}) as Record<string, unknown>, config };
    calls.push(call);
    const { url, method } = call;
    const reply = await (override(call) ?? (
      url === "/projects/" + pid ? [200, project(role)] :
      url.endsWith("/repositories/" + rid) ? [200, repository] :
      url.endsWith("/snapshots") ? [200, { items: [snapshot], next_cursor: null }] :
      url.endsWith("/jobs") ? [200, empty] :
      url.endsWith("/analysis-runs") && method === "get" ? [200, { items: [analysisRun("completed")], next_cursor: null }] :
      url === runBase ? [200, analysisRun("completed")] :
      url === runBase + "/summary" ? [200, explorerSummary("completed")] :
      url === runBase + "/graph/summary" ? [200, summary] :
      url === runBase + "/graph/circular-dependencies" ? [200, cycles] :
      url === runBase + "/graph" && method === "get" ? [200, projection([A, B, REACT, MISSING], EDGES)] :
      url === runBase + "/files" ? [200, { items: [{ path: "src/a.ts", language: "typescript", status: "parsed", size: 1, sha256: "a" },
        { path: "src/b.ts", language: "typescript", status: "parsed", size: 1, sha256: "b" },
        { path: "src/c.ts", language: "typescript", status: "parsed", size: 1, sha256: "c" }], next_cursor: null, total: 3 }] :
      url === runBase + "/files/src/a.ts" ? [200, fileDetail] :
      url.startsWith(runBase + "/graph/edges/") ? [200, { edge: EDGES.find(e => url.endsWith("/" + e.id)) ?? EDGES[0], source_node: A, target_node: B }] :
      [404, { code: "not_found" }]));
    const [status, data] = reply as [number, unknown];
    const response = { data, status, statusText: "", headers: {}, config };
    if (status >= 400) throw new AxiosError("HTTP error", undefined, config, undefined, response);
    return response;
  };
}
const graphCalls = () => calls.filter(c => c.url === runBase + "/graph" && c.method === "get");
let location = "";
function Spy() { const where = useLocation(); location = where.pathname + where.search; return null; }
function display(path: string) {
  return render(<MemoryRouter initialEntries={[path]}><AppRoutes/><Spy/></MemoryRouter>);
}
const explorer = "/projects/" + pid + "/repositories/" + rid + "/runs/" + run;
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));

beforeAll(async () => {
  // Transform the lazy route before timing interactions; do not make the first workflow
  // race Vite's cold module compilation when the full suite runs concurrently.
  await import("./ExplorerPage");
  Object.defineProperty(navigator, "locks", { configurable: true, value: { request: (_: string, fn: () => unknown) => fn() } });
  Object.assign(polling, { initialMs: 5, maxMs: 5, maxPolls: 50 });
}, 60_000);
beforeEach(async () => {
  localStorage.clear();
  resetPreferences();
  calls = [];
  authClient.defaults.adapter = async config => ({ data: config.url === "/auth/me" ? user : { access_token: "memory-only" },
    status: 200, statusText: "", headers: {}, config });
  await auth.login({ email: user.email, password: "example-test-password" });
});
afterEach(async () => { await auth.logout(); clearPrefetch(); vi.restoreAllMocks(); });

describe("analysis workflow", () => {
  it("lists repository runs with the repository filter and submits analysis for a snapshot", async () => {
    apiClient.defaults.adapter = serve("MEMBER", ({ url, method }) => url.endsWith("/analysis-runs") && method === "post"
      ? [202, analysisRun("queued")] : url === runBase ? [200, analysisRun("queued")] : undefined);
    display("/projects/" + pid + "/repositories/" + rid);
    const list = await screen.findByRole("list", { name: "Analysis runs" });
    expect(within(list).getByText("Completed")).toBeInTheDocument();
    const listing = calls.find(c => c.url.endsWith("/analysis-runs") && c.method === "get")!;
    expect(listing.params.repository_source_id).toBe(rid);
    click("Analyze snapshot");
    await screen.findByText("Structural analysis queued", {}, { timeout: 5000 });
    const submit = calls.find(c => c.method === "post" && c.url.endsWith("/analysis-runs"))!;
    expect(JSON.parse(submit.config.data)).toEqual({ snapshot_id: sid });
    expect(submit.config.headers["Idempotency-Key"]).toMatch(/^[0-9a-f-]{36}$/);
    expect(location).toBe(explorer);
  });

  it("hides analysis submission from viewers but keeps explorer links", async () => {
    apiClient.defaults.adapter = serve("VIEWER");
    display("/projects/" + pid + "/repositories/" + rid);
    expect(await screen.findByRole("link", { name: /Open explorer for run/ })).toHaveAttribute("href", explorer);
    expect(screen.queryByRole("button", { name: "Analyze snapshot" })).toBeNull();
  });

  it("polls a running structural run to completion, then generates and polls the graph until it is explorable", async () => {
    let runPolls = 0, statusPolls = 0, generated = false;
    apiClient.defaults.adapter = serve("MEMBER", ({ url, method }) => {
      if (url === runBase) return [200, analysisRun(++runPolls < 3 ? "running" : "completed")];
      if (url === runBase + "/summary") return [200, explorerSummary(!generated ? "not_started" : statusPolls < 3 ? "queued" : "completed")];
      if (url === runBase + "/graph" && method === "post") { generated = true; return [202, graphStatus("queued")]; }
      if (url === runBase + "/graph/status") {
        statusPolls++;
        return [200, statusPolls < 2 ? graphStatus("queued") : statusPolls < 3 ? graphStatus("running", "EXTRACTING")
          : graphStatus("completed", "COMPLETE")];
      }
      return undefined;
    });
    display(explorer);
    expect(await screen.findByText("Structural analysis running")).toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: "Generate the dependency graph" })).toBeInTheDocument();
    expect(runPolls).toBe(3);
    click("Generate graph");
    expect(await screen.findByText("a.ts", {}, { timeout: 3000 })).toBeInTheDocument();
    const post = calls.find(c => c.method === "post" && c.url === runBase + "/graph")!;
    expect(post.config.headers["Idempotency-Key"]).toBeTruthy();
    const settled = statusPolls;
    await act(() => new Promise(resolve => setTimeout(resolve, 60)));
    expect(statusPolls).toBe(settled);
    expect(runPolls).toBe(3);
  });

  it("offers cancellation while generating and retry after failure, with failure codes", async () => {
    let state = "running";
    apiClient.defaults.adapter = serve("MEMBER", ({ url, method }) => {
      if (url === runBase + "/summary") return [200, explorerSummary(state)];
      if (url === runBase + "/graph/status") return [200, graphStatus(state, "EXTRACTING", { error_code: state === "failed" ? "graph_integrity" : null })];
      if (url === runBase + "/graph/cancel") { state = "failed"; return [202, graphStatus("running", "EXTRACTING")]; }
      if (url === runBase + "/graph/retry" && method === "post") { state = "queued"; return [202, graphStatus("queued")]; }
      return undefined;
    });
    display(explorer);
    fireEvent.click(await screen.findByRole("button", { name: "Cancel generation" }));
    await answerConfirm(true);
    expect(await screen.findByText(/graph failed integrity validation/)).toBeInTheDocument();
    click("Retry generation");
    await screen.findByRole("button", { name: "Cancel generation" });
    expect(calls.find(c => c.url === runBase + "/graph/retry")!.config.headers["Idempotency-Key"]).toBeTruthy();
  });

  it.each([["ADMIN", "Retry analysis", "/jobs/" + run + "/retry"], ["MEMBER", "Run analysis again", "/analysis-runs"]])(
    "lets %s recover a failed structural run", async (role, label, endpoint) => {
      apiClient.defaults.adapter = serve(role, ({ url, method }) => url === runBase ? [200, analysisRun("failed",
        { error_code: "analysis_parse_timeout" })] : method === "post" ? [201, { ...analysisRun("queued"), id: run }] : undefined);
      display(explorer);
      expect(await screen.findByText("Parsing took longer than the analysis time limit.")).toBeInTheDocument();
      click(label);
      await waitFor(() => expect(calls.some(c => c.method === "post" && c.url.endsWith(endpoint))).toBe(true));
    });

  it("restricts viewers to read-only lifecycle states", async () => {
    apiClient.defaults.adapter = serve("VIEWER", ({ url }) => url === runBase + "/summary" ? [200, explorerSummary("not_started")] : undefined);
    display(explorer);
    expect(await screen.findByText(/Viewers cannot start generation/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Generate graph" })).toBeNull();
  });

  it("switches runs from the run selector", async () => {
    const other = "33333333-3333-4333-b333-333333333333";
    apiClient.defaults.adapter = serve("VIEWER", ({ url, method }) => url.endsWith("/analysis-runs") && method === "get"
      ? [200, { items: [analysisRun("completed"), { ...analysisRun("failed"), id: other }], next_cursor: null }] : undefined);
    display(explorer);
    const select = await screen.findByLabelText("Analysis run");
    await waitFor(() => expect(within(select).getAllByRole("option")).toHaveLength(2));
    fireEvent.change(select, { target: { value: other } });
    expect(location).toBe("/projects/" + pid + "/repositories/" + rid + "/runs/" + other);
  });
});

describe("interactive explorer", () => {
  it("renders custom nodes, preserves parallel edges and states truncation, ambiguity and static semantics", async () => {
    apiClient.defaults.adapter = serve("VIEWER");
    const { container } = display(explorer);
    expect(await screen.findByText("a.ts")).toBeInTheDocument();
    expect(await screen.findByText("? ./missing (ambiguous: 2)")).toBeInTheDocument();
    expect(screen.getByText("ambiguous · 2")).toBeInTheDocument();
    expect(container.querySelector(".graph-node-unresolved")).not.toBeNull();
    expect(container.querySelector(".graph-node-external")).not.toBeNull();
    expect(screen.getByText(/4 nodes · 5 relationships/)).toBeInTheDocument();
    expect(screen.getByRole("note")).toHaveTextContent("Bounded view: showing 4 of 48 nodes and 5 of 78 relationships (limits: 200 nodes, 500 edges");
    expect(screen.getByText(/not runtime calls or execution order/)).toBeInTheDocument();
    expect(screen.getByLabelText("Graph minimap")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Enter fullscreen" })).toBeInTheDocument();
    const request = graphCalls()[0];
    expect(request.params).toMatchObject({ kind: ["file", "external", "unresolved"], max_nodes: 200, max_edges: 500 });
  });

  it("applies node, relationship and type-only filters through bounded server requests", async () => {
    apiClient.defaults.adapter = serve("VIEWER");
    display(explorer);
    await screen.findByText("a.ts");
    fireEvent.click(screen.getByLabelText("Module"));
    await waitFor(() => expect(graphCalls().at(-1)!.params.kind).toEqual(["file", "external", "unresolved", "module"]));
    fireEvent.click(screen.getByLabelText("Hide type-only relationships"));
    await waitFor(() => expect(graphCalls().at(-1)!.params.exclude_type_only).toBe(true));
    fireEvent.click(screen.getByLabelText("Containment"));
    await waitFor(() => expect(graphCalls().at(-1)!.params.edge_kind).toEqual(["import", "re_export", "export", "dependency"]));
    expect(location).toContain("types=hide");
    fireEvent.change(screen.getByLabelText("Max nodes"), { target: { value: "9999" } });
    fireEvent.change(screen.getByLabelText("Max edges"), { target: { value: "50000" } });
    click("Apply limits");
    await waitFor(() => expect(graphCalls().at(-1)!.params).toMatchObject({ max_nodes: 500, max_edges: 2000 }));
    // Serializing repeated parameters matches FastAPI's list format.
    expect(apiClient.getUri(graphCalls().at(-1)!.config)).toContain("kind=file&kind=external");
  });

  it("debounces search, aborts stale requests and focuses a result outside the view", async () => {
    let resolveFirst: ((reply: [number, unknown]) => void) | undefined;
    apiClient.defaults.adapter = serve("VIEWER", ({ url, params }) => {
      if (url !== runBase + "/graph/search") return undefined;
      if (params.q === "hel") return new Promise(resolve => { resolveFirst = resolve; });
      return [200, { nodes: [SYMBOL], total: 1, truncated: false }];
    });
    display(explorer);
    await screen.findByText("a.ts");
    const box = screen.getByRole("searchbox");
    fireEvent.change(box, { target: { value: "h" } });
    fireEvent.change(box, { target: { value: "he" } });
    fireEvent.change(box, { target: { value: "hel" } });
    await waitFor(() => expect(calls.filter(c => c.url.endsWith("/graph/search"))).toHaveLength(1));
    const first = calls.find(c => c.url.endsWith("/graph/search"))!;
    fireEvent.change(box, { target: { value: "helper" } });
    const results = await screen.findByRole("list", { name: "Search results" });
    expect(first.config.signal?.aborted).toBe(true);
    resolveFirst?.([200, { nodes: [A], total: 1, truncated: false }]);
    await act(() => Promise.resolve());
    expect(within(results).getByText("helper")).toBeInTheDocument();
    expect(within(results).queryByText("a.ts")).toBeNull();
    fireEvent.click(within(results).getByRole("button"));
    await waitFor(() => expect(graphCalls().at(-1)!.params).toMatchObject({ center_node_id: SYMBOL.id, depth: 1, direction: "both" }));
    expect(location).toContain("center=" + SYMBOL.id);
    expect(location).toContain("node=" + SYMBOL.id);
  });

  it("inspects a file node with detail APIs, then a relationship with evidence and source lines", async () => {
    apiClient.defaults.adapter = serve("VIEWER");
    display(explorer + "?node=" + A.id);
    const inspector = await screen.findByLabelText("Node inspector");
    expect(within(inspector).getByText("src/a.ts")).toBeInTheDocument();
    expect(await within(inspector).findByText("./b", { selector: "span" })).toBeInTheDocument();
    expect(within(inspector).getByText("L4")).toBeInTheDocument(); // zero-based line 3 shown one-based
    expect(within(inspector).getByText("Incoming in view (1)")).toBeInTheDocument();
    expect(within(inspector).getByText("Outgoing in view (4)")).toBeInTheDocument();
    const outgoing = within(inspector).getAllByRole("button").filter(b => b.textContent?.includes("type"));
    fireEvent.click(outgoing[0]);
    const edgePanel = await screen.findByLabelText("Relationship inspector");
    expect(await within(edgePanel).findByText("Medium confidence")).toBeInTheDocument();
    expect(within(edgePanel).getByText("Type-only (erased at compile time)")).toBeInTheDocument();
    expect(within(edgePanel).getByText("Line 4:1–4:25 (line:byte column)")).toBeInTheDocument();
    expect(within(edgePanel).getByText((_, element) => element?.tagName === "PRE" && element.textContent === 'import { x } from "./b"')).toBeInTheDocument();
    expect(within(edgePanel).getByText(/does not show observed runtime execution/)).toBeInTheDocument();
    expect(location).toContain("edge=e2");
    expect(calls.some(c => c.url === runBase + "/graph/edges/e2")).toBe(true);
  });

  it("shows ambiguous candidates for unresolved nodes rather than guessing a target", async () => {
    apiClient.defaults.adapter = serve("VIEWER");
    display(explorer + "?node=" + MISSING.id);
    const inspector = await screen.findByLabelText("Node inspector");
    expect(within(inspector).getByText("Candidate targets (2)")).toBeInTheDocument();
    expect(within(inspector).getByText("src/missing/index.ts")).toBeInTheDocument();
    expect(within(inspector).getByText(/shown as-is rather than guessed/)).toBeInTheDocument();
  });

  it("adds bounded neighbors and focuses a neighborhood with direction and depth", async () => {
    apiClient.defaults.adapter = serve("VIEWER", ({ url }) => url.endsWith("/neighbors") ? [200, { center_id: B.id,
      nodes: [B, A, SYMBOL, node("f".repeat(32), "module", "src/b.ts", "b module")],
      edges: [edge("e9", B.id, SYMBOL.id, { kind: "export" })], depth_reached: 1, truncated: true,
      limits: { center_node_id: B.id, depth: 1, direction: "out", max_nodes: 197, max_edges: 495, kinds: null, edge_kinds: null,
        exclude_type_only: false } }] : undefined);
    display(explorer + "?node=" + B.id + "&kinds=file,external,unresolved,symbol");
    const inspector = await screen.findByLabelText("Node inspector");
    fireEvent.change(within(inspector).getByLabelText("Direction"), { target: { value: "out" } });
    click("Add neighbors");
    expect(await screen.findByText(/Added 1 node and 1 relationship\. 1 hidden by node-kind filters\. The neighborhood was truncated/)).toBeInTheDocument();
    const request = calls.find(c => c.url.endsWith("/graph/nodes/" + B.id + "/neighbors"))!;
    expect(request.params).toMatchObject({ depth: 1, direction: "out", max_nodes: 497, max_edges: 1995 });
    expect(screen.getByText(/5 nodes · 6 relationships/)).toBeInTheDocument();
    fireEvent.change(within(inspector).getByLabelText("Depth"), { target: { value: "3" } });
    click("Focus");
    await waitFor(() => expect(graphCalls().at(-1)!.params).toMatchObject({ center_node_id: B.id, depth: 3, direction: "out" }));
  });

  it("shows metrics and highlights circular dependencies on the canvas", async () => {
    apiClient.defaults.adapter = serve("VIEWER");
    const { container } = display(explorer);
    await screen.findByText("a.ts");
    const metricsPanel = await screen.findByLabelText("Graph metrics");
    expect(within(metricsPanel).getByText("0.80")).toBeInTheDocument();
    expect(await within(metricsPanel).findByText("1 cycle detected")).toBeInTheDocument();
    expect(container.querySelectorAll(".graph-node-cycle")).toHaveLength(0);
    click("Highlight");
    await waitFor(() => expect(container.querySelectorAll(".graph-node-cycle")).toHaveLength(2));
    expect(screen.getByRole("button", { name: "Clear highlight" })).toHaveAttribute("aria-pressed", "true");
  });

  it("respects a lower server-reported node limit", async () => {
    apiClient.defaults.adapter = serve("VIEWER", ({ url, method, params }) => url === runBase + "/graph" && method === "get"
      ? [200, projection([A, B], [EDGES[0]], { max_nodes: Math.min(Number(params.max_nodes), 300) })] : undefined);
    display(explorer + "?n=500");
    await screen.findByText("a.ts");
    expect(await screen.findByText(/Server caps: 300 nodes, 2000 edges, depth 10\./)).toBeInTheDocument();
    expect(screen.getByLabelText("Max nodes")).toHaveAttribute("max", "300");
  });

  it("recovers from projection errors and resets a stale deep-linked center", async () => {
    let fail = true;
    apiClient.defaults.adapter = serve("VIEWER", ({ url, method, params }) => url === runBase + "/graph" && method === "get" &&
      (fail || params.center_node_id) ? params.center_node_id ? [404, { code: "node_not_found" }] : [500, {}] : undefined);
    display(explorer);
    expect(await screen.findByText("Graph view unavailable")).toBeInTheDocument();
    fail = false;
    click("Try again");
    expect(await screen.findByText("a.ts")).toBeInTheDocument();
  });

  it("resets an unknown deep-linked center node to the overview", async () => {
    apiClient.defaults.adapter = serve("VIEWER", ({ url, method, params }) => url === runBase + "/graph" && method === "get" &&
      params.center_node_id ? [404, { code: "node_not_found" }] : undefined);
    display(explorer + "?center=" + "9".repeat(32) + "&depth=4&dir=in");
    expect(await screen.findByText("The graph node is unavailable in this run.")).toBeInTheDocument();
    click("Try again");
    expect(await screen.findByText("a.ts")).toBeInTheDocument();
    expect(location).toBe(explorer);
  });

  it("hides graph data from users outside the project", async () => {
    apiClient.defaults.adapter = serve("VIEWER", ({ url }) => url === "/projects/" + pid ? [404, { code: "project_not_found" }] : undefined);
    display(explorer);
    expect(await screen.findByText("Project unavailable")).toBeInTheDocument();
    expect(graphCalls()).toHaveLength(0);
  });

  it("renders repository-controlled text inertly", async () => {
    const hostile = node("9".repeat(32), "file", "src/‮evil.ts", "<img src=x onerror=alert(1)>‮gnp.ts");
    apiClient.defaults.adapter = serve("VIEWER", ({ url, method }) => url === runBase + "/graph" && method === "get"
      ? [200, projection([hostile], [])] : undefined);
    const { container } = display(explorer);
    expect(await screen.findByText("<img src=x onerror=alert(1)>�gnp.ts")).toBeInTheDocument();
    expect(container.querySelector(".react-flow img")).toBeNull();
    expect(container.textContent).not.toContain("‮");
  });
});
describe("execution flow", () => {
  it("exposes generation to members and refreshes the flow lifecycle", async () => {
    let status = "not_started";
    apiClient.defaults.adapter = serve("MEMBER", ({ url, method }) => {
      if (url === runBase + "/flow" && method === "post") { status = "queued"; return [202, { status }]; }
      if (url.endsWith("/flow/status")) return [200, { status, stage: "QUEUED" }];
    });
    display(explorer + "?view=flow");
    fireEvent.click(await screen.findByRole("button", { name: "Generate execution flow" }));
    expect(await screen.findByRole("button", { name: "Cancel flow generation" })).toBeInTheDocument();
    expect(calls.find(c => c.method === "post")?.config.headers["Idempotency-Key"]).toBeTruthy();
  });
  it("lets viewers inspect unresolved evidence in a bounded projection", async () => {
    const site = { id: "site", source: A.id, target: null, path: A.path, start_line: 2, start_column: 1,
      expression: "dispatch[key]", evidence: "dynamic callee binding", kind: "call", resolution: "dynamic", confidence: "none" };
    apiClient.defaults.adapter = serve("VIEWER", ({ url }) => {
      if (url.endsWith("/flow/status")) return [200, { status: "completed" }];
      if (url.endsWith("/flow/routes")) return [200, empty];
      if (url.endsWith("/flow/relationships/site")) return [200, site];
      if (url.endsWith("/flow")) return [200, { nodes: [], edges: [site], limits: { max_nodes: 5, max_edges: 5, depth: 1 },
        summary: { nodes: 10, relationships: 12, recursive_components: 0 }, truncated: true }];
    });
    display(explorer + "?view=flow");
    fireEvent.click(await screen.findByRole("button", { name: /dispatch\[key\]/ }));
    expect(await screen.findByText("dynamic callee binding")).toBeInTheDocument();
    expect(screen.getByText(/Truncated view/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Generate execution flow" })).toBeNull();
    expect(location).toContain("relationship=site");
  });
});
