import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ArrowLeft, Info, LoaderCircle, MousePointerClick, TriangleAlert, X } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/cn";
import { usePreference } from "@/lib/preferences";
import { useHotkeys } from "@/lib/hotkeys";
import { Button } from "@/components/ui/button";
import { EmptyState, ErrorState, LoadingState } from "../../components/PageState";
import type {
  GraphCycle, GraphEdge, GraphEdgeKind, GraphNode, GraphNodeKind, GraphProjection, GraphTraversalDirection
} from "../../lib/contracts";
import { errorMessage } from "../../lib/errors";
import {
  DEFAULT_NODE_KINDS, EDGE_KINDS, GRAPH_LIMITS, NODE_KINDS, graph, projectionParams, type ProjectionQuery
} from "./api";
import type { Highlight } from "./GraphCanvas";
const GraphCanvas = lazy(() => import("./GraphCanvas").then(module => ({ default: module.GraphCanvas })));
import { EdgeInspector, NodeInspector } from "./Inspector";
import { nodeKindLabel, safeText } from "./labels";
import { MetricsPanel } from "./MetricsPanel";
import { FileTree, FilterPanel, SEARCH_INPUT_ID, SearchPanel } from "./Sidebar";
import { FindingList } from "./Findings";
import { IdeLayout } from "./IdeLayout";
import { nodeInsights, runFindings } from "./insights";
// Analytics loads only when its tab opens.
const Analytics = lazy(() => import("./Analytics"));

type OpenTab = { key: string; label: string; kind?: GraphNodeKind };
const MAX_TABS = 6;
const validTabKeys = (value: unknown): value is string[] => Array.isArray(value) && value.length <= MAX_TABS &&
  value.every(key => typeof key === "string" && /^(node|edge):[a-zA-Z0-9_-]{1,128}$/.test(key));
const KIND_DOT: Record<GraphNodeKind, string> = { file: "bg-graph-file", module: "bg-graph-module", symbol: "bg-graph-symbol", external: "bg-graph-external", unresolved: "bg-graph-unresolved" };
import { useRequest } from "./useRequest";

const DEFAULT_MAX_NODES = 200;
const DEFAULT_MAX_EDGES = 500;
const DIRECTIONS: GraphTraversalDirection[] = ["in", "out", "both"];

function list<T extends string>(raw: string | null, allowed: T[], fallback: T[]): T[] {
  if (raw === null) return fallback;
  const values = raw.split(",").filter((item): item is T => (allowed as string[]).includes(item));
  return values.length ? [...new Set(values)] : fallback;
}
const bounded = (raw: string | null, fallback: number, max: number) => {
  const value = Number(raw);
  return Number.isInteger(value) && value >= 1 ? Math.min(value, max) : fallback;
};

/** Explorer state lives in the URL so every view is deep-linkable and shareable within the project. */
export function readQuery(params: URLSearchParams): ProjectionQuery {
  const center = params.get("center") ?? undefined;
  const dir = params.get("dir") as GraphTraversalDirection | null;
  return {
    center: center && center.length <= 128 ? center : undefined,
    depth: bounded(params.get("depth"), 1, GRAPH_LIMITS.maxDepth),
    direction: dir && DIRECTIONS.includes(dir) ? dir : "both",
    kinds: list<GraphNodeKind>(params.get("kinds"), NODE_KINDS, center ? NODE_KINDS : DEFAULT_NODE_KINDS),
    edgeKinds: list<GraphEdgeKind>(params.get("edges"), EDGE_KINDS, EDGE_KINDS),
    excludeTypeOnly: params.get("types") === "hide",
    maxNodes: bounded(params.get("n"), DEFAULT_MAX_NODES, GRAPH_LIMITS.maxNodes),
    maxEdges: bounded(params.get("e"), DEFAULT_MAX_EDGES, GRAPH_LIMITS.maxEdges)
  };
}

function writeQuery(query: ProjectionQuery, selection: { node?: string; edge?: string }) {
  const params = new URLSearchParams();
  if (query.center) {
    params.set("center", query.center); params.set("depth", String(query.depth)); params.set("dir", query.direction);
  }
  const defaultKinds = query.center ? NODE_KINDS : DEFAULT_NODE_KINDS;
  if (query.kinds.join() !== defaultKinds.join()) params.set("kinds", query.kinds.join(","));
  if (query.edgeKinds.length !== EDGE_KINDS.length) params.set("edges", query.edgeKinds.join(","));
  if (query.excludeTypeOnly) params.set("types", "hide");
  if (query.maxNodes !== DEFAULT_MAX_NODES) params.set("n", String(query.maxNodes));
  if (query.maxEdges !== DEFAULT_MAX_EDGES) params.set("e", String(query.maxEdges));
  if (selection.node) params.set("node", selection.node);
  else if (selection.edge) params.set("edge", selection.edge);
  return params;
}

type Expansion = { key: string; nodes: GraphNode[]; edges: GraphEdge[] };

function merge(view: GraphProjection | undefined, expansion: Expansion | undefined) {
  if (!view) return { nodes: [] as GraphNode[], edges: [] as GraphEdge[] };
  if (!expansion?.nodes.length && !expansion?.edges.length) return { nodes: view.nodes, edges: view.edges };
  const nodes = new Map(view.nodes.map(node => [node.id, node]));
  for (const node of expansion.nodes) if (!nodes.has(node.id)) nodes.set(node.id, node);
  // Edges are keyed by their stable ID, so parallel relationships between one pair are all preserved.
  const edges = new Map(view.edges.map(edge => [edge.id, edge]));
  for (const edge of expansion.edges) if (!edges.has(edge.id) && nodes.has(edge.source) && nodes.has(edge.target)) edges.set(edge.id, edge);
  return { nodes: [...nodes.values()], edges: [...edges.values()] };
}

export function Workspace({ projectId, runId }: { projectId: string; runId: string }) {
  const scope = useMemo(() => ({ projectId, runId }), [projectId, runId]);
  const [params, setParams] = useSearchParams();
  const query = useMemo(() => readQuery(params), [params]);
  const selectedNode = params.get("node") ?? undefined;
  const selectedEdge = selectedNode ? undefined : params.get("edge") ?? undefined;
  const queryKey = runId + ":" + JSON.stringify(projectionParams(query));
  const projection = useRequest(queryKey, signal => graph.projection(projectId, runId, query, signal));
  const summary = useRequest(projection.error && !projection.previous ? "summary:" + runId : undefined, signal => graph.summary(projectId, runId, signal));
  const cycles = useRequest("cycles:" + runId, signal => graph.cycles(projectId, runId, signal));
  const view = projection.data ?? projection.previous;

  // A lower effective cap in a response is the server's own limit; later requests and inputs respect it.
  const [caps, setCaps] = useState<{ nodes: number; edges: number }>({ nodes: GRAPH_LIMITS.maxNodes, edges: GRAPH_LIMITS.maxEdges });
  useEffect(() => {
    const limits = projection.data?.limits;
    if (!limits) return;
    if (limits.max_nodes >= query.maxNodes && limits.max_edges >= query.maxEdges) return;
    setCaps(previous => ({
      nodes: limits.max_nodes < query.maxNodes ? Math.min(previous.nodes, limits.max_nodes) : previous.nodes,
      edges: limits.max_edges < query.maxEdges ? Math.min(previous.edges, limits.max_edges) : previous.edges
    }));
  }, [projection.data]); // eslint-disable-line react-hooks/exhaustive-deps

  const [expansion, setExpansion] = useState<Expansion>();
  const [note, setNote] = useState("");
  const [tab, setTab] = useState<"inspect" | "metrics">(selectedNode || selectedEdge ? "inspect" : "metrics");
  const [activeCycle, setActiveCycle] = useState<number>();
  const expanding = useRef<AbortController>();
  useEffect(() => () => expanding.current?.abort(), []);
  const currentExpansion = expansion?.key === queryKey ? expansion : undefined;
  const merged = useMemo(() => merge(view, currentExpansion), [view, currentExpansion]);
  const nodeIndex = useMemo(() => new Map(merged.nodes.map(node => [node.id, node])), [merged.nodes]);
  const visibleFiles = useMemo(() => new Set(merged.nodes.filter(n => n.kind === "file").map(n => n.path)), [merged.nodes]);

  const navigate = useCallback((next: ProjectionQuery, selection: { node?: string; edge?: string }, replace = false) => {
    expanding.current?.abort();
    setNote("");
    setParams(writeQuery(next, selection), { replace });
  }, [setParams]);
  const select = useCallback((selection: { node?: string; edge?: string }) => {
    if (selection.node || selection.edge) setTab("inspect");
    navigate(query, selection, true);
  }, [navigate, query]);
  const selectNode = useCallback((id: string | undefined) => select({ node: id }), [select]);
  const selectEdge = useCallback((id: string) => select({ edge: id }), [select]);
  const focus = useCallback((id: string, direction: GraphTraversalDirection = "both", depth = 1, kinds?: GraphNodeKind[]) => {
    setTab("inspect");
    navigate({ ...query, center: id, direction, depth, kinds: kinds ?? (query.center ? query.kinds : NODE_KINDS) }, { node: id });
  }, [navigate, query]);
  const pick = useCallback((id: string) => { if (nodeIndex.has(id)) selectNode(id); else focus(id); }, [nodeIndex, selectNode, focus]);

  async function expand(node: GraphNode, direction: GraphTraversalDirection) {
    const budget = caps.nodes - merged.nodes.length;
    const edgeBudget = caps.edges - merged.edges.length;
    if (budget <= 0 || edgeBudget <= 0) {
      setNote("The view already holds the " + caps.nodes + "-node / " + caps.edges + "-edge limit. Focus on this node instead.");
      return;
    }
    expanding.current?.abort();
    const controller = new AbortController();
    expanding.current = controller;
    setNote("Loading neighbors…");
    try {
      const { data } = await graph.neighbors(projectId, runId, node.id, { depth: 1, direction, edgeKinds: query.edgeKinds,
        excludeTypeOnly: query.excludeTypeOnly, maxNodes: Math.min(budget + 1, caps.nodes), maxEdges: edgeBudget }, controller.signal);
      if (controller.signal.aborted) return;
      const allowed = new Set(query.kinds);
      const known = new Set(merged.nodes.map(item => item.id));
      const added = data.nodes.filter(item => allowed.has(item.kind) && !known.has(item.id)).slice(0, budget);
      const hidden = data.nodes.filter(item => !allowed.has(item.kind) && !known.has(item.id)).length;
      const ids = new Set([...known, ...added.map(item => item.id)]);
      const knownEdges = new Set(merged.edges.map(edge => edge.id));
      const edges = data.edges.filter(edge => !knownEdges.has(edge.id) && ids.has(edge.source) && ids.has(edge.target)).slice(0, edgeBudget);
      setExpansion(previous => {
        const base = previous?.key === queryKey ? previous : { key: queryKey, nodes: [], edges: [] };
        return { key: queryKey, nodes: [...base.nodes, ...added], edges: [...base.edges, ...edges] };
      });
      setNote("Added " + added.length + " node" + (added.length === 1 ? "" : "s") + " and " + edges.length + " relationship" +
        (edges.length === 1 ? "" : "s") + "." + (hidden ? " " + hidden + " hidden by node-kind filters." : "") +
        (data.truncated ? " The neighborhood was truncated at the limit." : ""));
    } catch (cause) {
      if (!controller.signal.aborted) setNote(errorMessage(cause));
    }
  }

  const fileLookup = useRef<AbortController>();
  useEffect(() => () => fileLookup.current?.abort(), []);
  async function pickFile(path: string) {
    const existing = merged.nodes.find(node => node.kind === "file" && node.path === path);
    if (existing) return selectNode(existing.id);
    fileLookup.current?.abort();
    const controller = new AbortController();
    fileLookup.current = controller;
    try {
      const { data } = await graph.search(projectId, runId, path.slice(-200), controller.signal);
      if (controller.signal.aborted) return;
      const match = data.nodes.find(node => node.kind === "file" && node.path === path);
      if (match) focus(match.id);
      else setNote("No graph node exists for " + safeText(path, 200) + ". It may be unsupported or excluded from analysis.");
    } catch (cause) {
      if (!controller.signal.aborted) setNote(errorMessage(cause));
    }
  }

  const cycleList = cycles.data?.cycles;
  const highlight = useMemo<Highlight | undefined>(() => {
    const cycle = activeCycle !== undefined ? cycleList?.[activeCycle] : undefined;
    if (!cycle) return undefined;
    const ids = new Set(cycle.nodes.map(node => node.node_id));
    const paths = new Set(cycle.nodes.map(node => node.path));
    for (const node of merged.nodes) if ((node.kind === "file" || node.kind === "module") && paths.has(node.path)) ids.add(node.id);
    const edges = new Set(cycle.edges.map(edge => edge.edge_id));
    // Any dependency between two members of one strongly connected component lies on a cycle.
    for (const edge of merged.edges) if (ids.has(edge.source) && ids.has(edge.target) &&
      (edge.kind === "import" || edge.kind === "re_export" || edge.kind === "dependency")) edges.add(edge.id);
    return { nodes: ids, edges };
  }, [activeCycle, cycleList, merged]);
  const focusCycle = useCallback((cycle: GraphCycle) => {
    const index = cycleList?.indexOf(cycle);
    setActiveCycle(index !== undefined && index >= 0 ? index : undefined);
    const first = cycle.nodes[0];
    if (first) focus(first.node_id, "both", Math.min(Math.max(cycle.size, 1), GRAPH_LIMITS.maxDepth), NODE_KINDS);
  }, [cycleList, focus]);

  const selected = selectedNode ? nodeIndex.get(selectedNode) : undefined;
  const graphSummary = view?.summary ?? summary.data;
  const limits = view?.limits;
  const centerLabel = query.center ? nodeIndex.get(query.center)?.label ?? query.center : undefined;
  const resetQuery: ProjectionQuery = { depth: 1, direction: "both", kinds: DEFAULT_NODE_KINDS, edgeKinds: EDGE_KINDS,
    excludeTypeOnly: false, maxNodes: DEFAULT_MAX_NODES, maxEdges: DEFAULT_MAX_EDGES };

  // Persist only opaque IDs, scoped to an immutable run; never repository names or source.
  // Labels are reconstructed from authorized API data. The URL remains the active selection.
  const [tabKeys, setTabKeys] = usePreference<string[]>("explorer." + projectId + "." + runId + ".tabs", [], validTabKeys);
  const openTabs: OpenTab[] = tabKeys.map(key => {
    const node = key.startsWith("node:") ? nodeIndex.get(key.slice(5)) : undefined;
    return { key, kind: node?.kind, label: key.startsWith("node:") ? safeText(node?.label ?? "Node " + key.slice(5, 13), 40) : "Relationship" };
  });
  const activeKey = selectedNode ? "node:" + selectedNode : selectedEdge ? "edge:" + selectedEdge : undefined;
  useEffect(() => {
    if (!activeKey) return;
    if (validTabKeys([activeKey]) && !tabKeys.includes(activeKey)) setTabKeys([...tabKeys, activeKey].slice(-MAX_TABS));
  }, [activeKey, tabKeys, setTabKeys]);
  const openTab = (key: string) => key.startsWith("node:") ? select({ node: key.slice(5) }) : select({ edge: key.slice(5) });
  const closeTab = (key: string) => {
    const rest = openTabs.filter(item => item.key !== key);
    setTabKeys(rest.map(item => item.key));
    if (key === activeKey) { const next = rest.at(-1); if (next) openTab(next.key); else select({}); }
  };

  const findings = useMemo(() => runFindings(graphSummary, cycles.data, { nodes: merged.nodes, edges: merged.edges, truncated: view?.truncated }),
    [graphSummary, cycles.data, merged, view?.truncated]);
  const insights = useMemo(() => selected ? nodeInsights(selected, graphSummary, cycles.data) : [], [selected, graphSummary, cycles.data]);
  const [analysisTab, setAnalysisTab] = useState("findings");
  const focusNode = useCallback((id: string) => focus(id), [focus]);
  const expandNode = useCallback((id: string, direction: GraphTraversalDirection) => {
    const node = nodeIndex.get(id);
    if (node) { select({ node: id }); void expand(node, direction); }
  }, [nodeIndex, select]); // eslint-disable-line react-hooks/exhaustive-deps

  // Ctrl/⌘ F inside the explorer focuses node search instead of the browser's find bar.
  const root = useRef<HTMLDivElement>(null);
  useHotkeys([{ key: "f", mod: true, inInputs: true, handler: () => document.getElementById(SEARCH_INPUT_ID)?.focus() }], root);

  let canvas;
  if (!view) {
    canvas = projection.error ? <ErrorState title="Graph view unavailable" description={projection.error}
      onRetry={query.center && projection.code === "node_not_found" ? () => navigate(resetQuery, {}) : projection.reload}/> :
      <LoadingState title="Loading dependency graph" className="h-full"><div className="graph-frame grid h-full min-h-64 place-items-center">
        <div className="flex gap-6 opacity-60">{[0, 1, 2].map(i => <Skeleton key={i} className="h-14 w-40"/>)}</div></div></LoadingState>;
  } else if (!merged.nodes.length) {
    canvas = <EmptyState title="No nodes match this view" description="Widen the node or relationship filters, or return to the overview."
      action={<Button variant="secondary" onClick={() => navigate(resetQuery, {})}>Reset view</Button>}/>;
  } else {
    canvas = <Suspense fallback={<LoadingState title="Opening graph canvas" className="h-full"/>}><GraphCanvas nodes={merged.nodes} edges={merged.edges} selectedNode={selectedNode} selectedEdge={selectedEdge}
      center={query.center} cycle={highlight} onSelectNode={selectNode} onSelectEdge={selectEdge}
      onFocusNode={focusNode} onExpandNode={expandNode}/></Suspense>;
  }

  const status = <div className="view-bar" aria-live="polite">
    <span>{query.center ? <>Neighborhood of <strong>{safeText(centerLabel, 80)}</strong> · depth {limits?.depth ?? query.depth} ·{" "}
      {query.direction === "both" ? "incoming and outgoing" : query.direction === "in" ? "incoming" : "outgoing"}</> : "Overview"}
      {" · "}{merged.nodes.length} nodes · {merged.edges.length} relationships</span>
    {query.center && <Button size="sm" variant="ghost" onClick={() => navigate({ ...query, center: undefined, kinds: DEFAULT_NODE_KINDS }, { node: selectedNode })}>
      <ArrowLeft aria-hidden/>Back to overview</Button>}
    {projection.loading && view && <span className="inline-flex items-center gap-1 text-highlight-fg">
      <LoaderCircle size={14} className="animate-spin" aria-hidden/>Updating…</span>}
  </div>;

  const center = <div className="flex h-full min-h-0 flex-col gap-2">
    <p className="notice-info"><Info size={15} aria-hidden/>Static dependency view: relationships come from import and export
      declarations in source text. They are not runtime calls or execution order.</p>
    {view?.truncated && <p className="notice-warn" role="note"><TriangleAlert size={15} aria-hidden/>
      <span>Bounded view: showing {view.nodes.length} of {view.summary.node_count} nodes and {view.edges.length} of{" "}
      {view.summary.edge_count} relationships (limits: {limits?.max_nodes} nodes, {limits?.max_edges} edges
      {limits?.depth ? ", depth " + limits.depth : ""}{limits?.kinds ? "; kinds " + limits.kinds.map(k => nodeKindLabel[k]).join(", ") : ""}).
      Narrow the filters or focus on a node to see more.</span></p>}
    {projection.error && view && <p role="alert" className="text-body text-danger">Could not update the view: {projection.error}</p>}
    {note && <p role="status" className="notice-info text-highlight-fg">{note}</p>}
    <div className="min-h-0 flex-1">{canvas}</div>
  </div>;

  const inspector = <div className="space-y-3">
    {openTabs.length > 0 && <div aria-label="Open items" role="group" className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1">
      {openTabs.map(item => <div key={item.key} className={cn("group/tab flex h-7 shrink-0 items-center rounded-md border text-small transition-colors duration-fast",
        item.key === activeKey ? "border-brand/40 bg-brand-soft text-fg" : "border-border bg-surface-2 text-fg-muted hover:text-fg")}>
        <button type="button" aria-current={item.key === activeKey || undefined} onClick={() => openTab(item.key)}
          aria-label={"Open " + item.label} className="flex h-full max-w-40 items-center gap-1.5 truncate pl-2 pr-1" title={item.label}>
          <span aria-hidden className={cn("size-1.5 shrink-0 rounded-full", item.kind ? KIND_DOT[item.kind] : "bg-fg-subtle")}/>
          <span className="truncate">{item.label}</span></button>
        <button type="button" onClick={() => closeTab(item.key)} aria-label={"Close " + item.label}
          className="mr-0.5 grid size-5 place-items-center rounded-sm text-fg-subtle opacity-70 hover:bg-surface-3 hover:text-fg group-hover/tab:opacity-100">
          <X className="size-3" aria-hidden/></button>
      </div>)}
    </div>}
    <Tabs value={tab} onValueChange={value => setTab(value as "inspect" | "metrics")}>
      <TabsList variant="segmented" className="w-full">
        <TabsTrigger variant="segmented" value="inspect" className="flex-1">Inspector</TabsTrigger>
        <TabsTrigger variant="segmented" value="metrics" className="flex-1">Metrics & cycles</TabsTrigger>
      </TabsList>
      <TabsContent value="metrics" className="mt-3">
        {graphSummary ? <MetricsPanel summary={graphSummary} cycles={cycles.data} cyclesError={cycles.error}
          reloadCycles={cycles.reload} activeCycle={activeCycle} onHighlightCycle={setActiveCycle} onFocusCycle={focusCycle}
          onPickNode={pick}/> : summary.error ? <p role="alert" className="text-body text-danger">{summary.error}</p> :
          <LoadingState title="Loading metrics" lines={4}/>}
      </TabsContent>
      <TabsContent value="inspect" className="mt-3">
        {selected ? <NodeInspector key={selected.id} scope={scope} node={selected} canvasEdges={merged.edges} nodes={nodeIndex}
            insights={insights} activeCycle={activeCycle} onHighlightCycle={setActiveCycle}
            onSelectEdge={selectEdge} onFocus={(direction, depth) => focus(selected.id, direction, depth)}
            onExpand={direction => void expand(selected, direction)}/>
          : selectedNode ? <div className="space-y-3"><p className="text-body">The selected node is not in the current view.</p>
            <Button variant="secondary" onClick={() => focus(selectedNode)}>Focus on it</Button></div>
          : selectedEdge ? <EdgeInspector key={selectedEdge} scope={scope} edgeId={selectedEdge} onSelectNode={pick}/>
          : <EmptyState compact icon={<MousePointerClick className="size-5" aria-hidden/>} title="Nothing selected"
            description="Select a node or relationship in the graph, search results or file tree to inspect it. Right-click a node for more actions."/>}
      </TabsContent>
    </Tabs>
  </div>;

  const analysis = <Tabs value={analysisTab} onValueChange={setAnalysisTab}>
    <TabsList variant="segmented">
      <TabsTrigger variant="segmented" value="findings">Findings{findings.length ? " (" + findings.length + ")" : ""}</TabsTrigger>
      <TabsTrigger variant="segmented" value="analytics">Analytics</TabsTrigger>
    </TabsList>
    <TabsContent value="findings" className="mt-3">
      <p className="mb-2 text-caption text-fg-subtle">Derived from this run's graph metrics and the current view. Not AI-generated.</p>
      <FindingList findings={findings} activeCycle={activeCycle} onHighlightCycle={setActiveCycle}
        onFocusNodes={ids => pick(ids[0])} emptyText="No findings for this run."/>
    </TabsContent>
    <TabsContent value="analytics" className="mt-3">
      {graphSummary ? <Suspense fallback={<LoadingState title="Loading charts" lines={4}/>}>
        <Analytics summary={graphSummary} nodes={merged.nodes}/></Suspense> : <LoadingState title="Loading metrics" lines={4}/>}
    </TabsContent>
  </Tabs>;

  const controls = <div className="space-y-5">
    <SearchPanel scope={scope} onPick={node => pick(node.id)}/>
    <FilterPanel query={query} caps={caps} onChange={next => navigate(next, { node: selectedNode, edge: selectedEdge })}/>
    <FileTree scope={scope} visible={visibleFiles} selected={selected?.kind === "file" ? selected.path : undefined} onPick={pickFile}/>
  </div>;

  return <div ref={root} className="h-full">
    <IdeLayout id="dependencies" status={status} center={center}
      left={{ title: "Explorer", label: "Explorer controls", content: controls }}
      right={{ title: "Details", content: inspector }}
      bottom={{ title: "Analysis", label: "Analysis panel", content: analysis }}/>
  </div>;
}
