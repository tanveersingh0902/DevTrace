import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Info, LoaderCircle, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState, ErrorState, LoadingState } from "../../components/PageState";
import type {
  GraphCycle, GraphEdge, GraphEdgeKind, GraphNode, GraphNodeKind, GraphProjection, GraphTraversalDirection
} from "../../lib/contracts";
import { errorMessage } from "../../lib/errors";
import {
  DEFAULT_NODE_KINDS, EDGE_KINDS, GRAPH_LIMITS, NODE_KINDS, graph, projectionParams, type ProjectionQuery
} from "./api";
import { GraphCanvas, type Highlight } from "./GraphCanvas";
import { EdgeInspector, NodeInspector } from "./Inspector";
import { nodeKindLabel, safeText } from "./labels";
import { MetricsPanel } from "./MetricsPanel";
import { FileTree, FilterPanel, SearchPanel } from "./Sidebar";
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
  const summary = useRequest("summary:" + runId, signal => graph.summary(projectId, runId, signal));
  const cycles = useRequest("cycles:" + runId, signal => graph.cycles(projectId, runId, signal));
  const view = projection.data ?? projection.previous;

  // A lower effective cap in a response is the server's own limit; later requests and inputs respect it.
  const [caps, setCaps] = useState<{ nodes: number; edges: number }>({ nodes: GRAPH_LIMITS.maxNodes, edges: GRAPH_LIMITS.maxEdges });
  useEffect(() => {
    const limits = projection.data?.limits;
    if (!limits) return;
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
  const graphSummary = summary.data ?? view?.summary;
  const limits = view?.limits;
  const centerLabel = query.center ? nodeIndex.get(query.center)?.label ?? query.center : undefined;
  const resetQuery: ProjectionQuery = { depth: 1, direction: "both", kinds: DEFAULT_NODE_KINDS, edgeKinds: EDGE_KINDS,
    excludeTypeOnly: false, maxNodes: DEFAULT_MAX_NODES, maxEdges: DEFAULT_MAX_EDGES };

  let canvas;
  if (!view) {
    canvas = projection.error ? <ErrorState title="Graph view unavailable" description={projection.error}
      onRetry={query.center && projection.code === "node_not_found" ? () => navigate(resetQuery, {}) : projection.reload}/> :
      <LoadingState title="Loading dependency graph"/>;
  } else if (!merged.nodes.length) {
    canvas = <EmptyState title="No nodes match this view" description="Widen the node or relationship filters, or return to the overview."
      action={<Button variant="secondary" onClick={() => navigate(resetQuery, {})}>Reset view</Button>}/>;
  } else {
    canvas = <GraphCanvas nodes={merged.nodes} edges={merged.edges} selectedNode={selectedNode} selectedEdge={selectedEdge}
      center={query.center} cycle={highlight} onSelectNode={selectNode} onSelectEdge={selectEdge}/>;
  }

  return <div className="explorer-grid">
    <aside className="explorer-side" aria-label="Explorer controls">
      <SearchPanel scope={scope} onPick={node => pick(node.id)}/>
      <FilterPanel query={query} caps={caps} onChange={next => navigate(next, { node: selectedNode, edge: selectedEdge })}/>
      <FileTree scope={scope} visible={visibleFiles} selected={selected?.kind === "file" ? selected.path : undefined} onPick={pickFile}/>
    </aside>
    <section className="explorer-main" aria-label="Dependency graph">
      <p className="notice-info"><Info size={15} aria-hidden/>Static dependency view: relationships come from import and export
        declarations in source text. They are not runtime calls or execution order.</p>
      <div className="view-bar" aria-live="polite">
        <span>{query.center ? <>Neighborhood of <strong>{safeText(centerLabel, 80)}</strong> · depth {limits?.depth ?? query.depth} ·{" "}
          {query.direction === "both" ? "incoming and outgoing" : query.direction === "in" ? "incoming" : "outgoing"}</> : "Overview"}
          {" · "}{merged.nodes.length} nodes · {merged.edges.length} relationships</span>
        {query.center && <Button variant="ghost" onClick={() => navigate({ ...query, center: undefined, kinds: DEFAULT_NODE_KINDS }, { node: selectedNode })}>
          Back to overview</Button>}
        {projection.loading && view && <span className="inline-flex items-center gap-1 text-highlight-fg">
          <LoaderCircle size={14} className="animate-spin" aria-hidden/>Updating…</span>}
      </div>
      {view?.truncated && <p className="notice-warn" role="note"><TriangleAlert size={15} aria-hidden/>
        <span>Bounded view: showing {view.nodes.length} of {view.summary.node_count} nodes and {view.edges.length} of{" "}
        {view.summary.edge_count} relationships (limits: {limits?.max_nodes} nodes, {limits?.max_edges} edges
        {limits?.depth ? ", depth " + limits.depth : ""}{limits?.kinds ? "; kinds " + limits.kinds.map(k => nodeKindLabel[k]).join(", ") : ""}).
        Narrow the filters or focus on a node to see more.</span></p>}
      {projection.error && view && <p role="alert">Could not update the view: {projection.error}</p>}
      {note && <p role="status">{note}</p>}
      {canvas}
    </section>
    <aside className="explorer-inspector" aria-label="Details">
      <div className="tabs mb-4" role="tablist">
        <button type="button" role="tab" aria-selected={tab === "inspect"} className={tab === "inspect" ? "active" : ""}
          onClick={() => setTab("inspect")}>Inspector</button>
        <button type="button" role="tab" aria-selected={tab === "metrics"} className={tab === "metrics" ? "active" : ""}
          onClick={() => setTab("metrics")}>Metrics & cycles</button>
      </div>
      <div role="tabpanel">
        {tab === "metrics" ? (graphSummary ? <MetricsPanel summary={graphSummary} cycles={cycles.data} cyclesError={cycles.error}
          reloadCycles={cycles.reload} activeCycle={activeCycle} onHighlightCycle={setActiveCycle} onFocusCycle={focusCycle}
          onPickNode={pick}/> : summary.error ? <p role="alert">{summary.error}</p> : <p className="muted text-sm">Loading metrics…</p>)
          : selected ? <NodeInspector key={selected.id} scope={scope} node={selected} canvasEdges={merged.edges} nodes={nodeIndex}
            onSelectEdge={selectEdge} onFocus={(direction, depth) => focus(selected.id, direction, depth)}
            onExpand={direction => void expand(selected, direction)}/>
          : selectedNode ? <div className="space-y-3"><p className="text-sm">The selected node is not in the current view.</p>
            <Button variant="secondary" onClick={() => focus(selectedNode)}>Focus on it</Button></div>
          : selectedEdge ? <EdgeInspector key={selectedEdge} scope={scope} edgeId={selectedEdge} onSelectNode={pick}/>
          : <p className="muted text-sm">Select a node or relationship in the graph, search results or file tree to inspect it.</p>}
      </div>
    </aside>
  </div>;
}
