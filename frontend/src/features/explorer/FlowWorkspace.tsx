import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Background, BackgroundVariant, Controls, Handle, MarkerType, MiniMap, Panel, Position, ReactFlow, ReactFlowProvider, useReactFlow,
  type Edge, type Node, type NodeProps
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { useSearchParams } from "react-router-dom";
import { ArrowLeft, ArrowRight, Ban, Info, Maximize2, Minimize2, Play, Repeat, RotateCw, Route, ScanSearch, Workflow } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Select } from "@/components/ui/select";
import { AskContext } from "@/features/ai/ContextButton";
import { Badge } from "@/components/ui/badge";
import { CodeBlock } from "@/components/CodeBlock";
import { useCommands } from "@/app/shell/context";
import { confirm } from "@/lib/confirm";
import { useHotkeys } from "@/lib/hotkeys";
import { ErrorState, LoadingState, EmptyState } from "../../components/PageState";
import { apiClient } from "../../lib/api-client";
import type { Project } from "../../lib/contracts";
import { cn } from "../../lib/cn";
import { errorMessage } from "../../lib/errors";
import { prefersReducedMotion, useTheme } from "../../lib/theme";
import { ToolButton } from "./GraphCanvas";
import { IdeLayout } from "./IdeLayout";
import { canAnalyze, isActiveStatus, safeText } from "./labels";
import { layoutGraph } from "./layout";
import { usePolling } from "./usePolling";
import { useRequest } from "./useRequest";

interface FlowNode { id: string; label: string; path: string; start_line: number; kind: string; entry?: boolean; cycle?: string }
interface Relationship {
  id: string; source: string; target: string | null; kind: string; resolution: string; confidence: string;
  evidence: string; expression: string; path: string; start_line: number; start_column: number;
}
interface Projection {
  nodes: FlowNode[]; edges: Relationship[]; truncated: boolean;
  limits: { max_nodes: number; max_edges: number; depth: number };
  summary: { nodes: number; relationships: number; recursive_components: number };
}
interface FlowLimits { max_nodes: number; max_edges: number; max_neighborhood_size: number; max_traversal_depth: number }
interface Status { configuration?: FlowLimits; status: string; stage?: string; error_code?: string }

type CardData = { node: FlowNode; center: boolean };
type FlowCardNode = Node<CardData, "flow">;
const duration = (ms: number) => prefersReducedMotion() ? 0 : ms;
const fieldClass = "grid gap-1.5 text-small font-medium text-fg";

/** Flow node in the same card language as the dependency graph: kind stripe, icon, label, location. */
const FlowNodeCard = memo(function FlowNodeCard({ data, selected }: NodeProps<FlowCardNode>) {
  const { node } = data;
  const route = node.kind === "route" || node.entry;
  return <div className={cn("graph-node border-l-[3px]", route ? "border-l-graph-route" : "border-l-graph-symbol",
    node.cycle && "graph-node-cycle", data.center && "graph-node-center", selected && "graph-node-selected")} title={safeText(node.path, 1000)}>
    <Handle type="target" position={Position.Left} isConnectable={false}/>
    <div className="flex min-w-0 items-center gap-2">
      {route ? <Route size={15} aria-hidden className="shrink-0 text-graph-route"/> : <Workflow size={15} aria-hidden className="shrink-0 text-graph-symbol"/>}
      <span className="graph-node-label">{safeText(node.label, 80)}</span>
    </div>
    <div className="graph-node-meta">
      {node.entry && <span className="graph-node-badge">Entry</span>}
      {node.cycle && <span className="graph-node-badge inline-flex items-center gap-1"><Repeat className="size-3" aria-hidden/>recursive</span>}
      <span className="ml-auto truncate font-mono">{safeText(node.path.split("/").at(-1), 40)}:{node.start_line + 1}</span>
    </div>
    <Handle type="source" position={Position.Right} isConnectable={false}/>
  </div>;
});
const nodeTypes = { flow: FlowNodeCard };

function FlowCanvas({ data, center, selected, onCenter, onSelect }: {
  data: Projection; center?: string; selected?: string; onCenter: (id: string) => void; onSelect: (id: string) => void;
}) {
  const { resolved: colorMode } = useTheme();
  const flow = useReactFlow();
  const frame = useRef<HTMLDivElement>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const drawing = useMemo(() => {
    const resolved = data.edges.filter((e): e is Relationship & { target: string } => e.target !== null);
    const positions = layoutGraph(data.nodes, resolved, "LR");
    const cycles = new Map(data.nodes.map(n => [n.id, n.cycle]));
    const nodes: FlowCardNode[] = data.nodes.map(n => ({ id: n.id, type: "flow", position: positions.get(n.id) ?? { x: 0, y: 0 },
      ariaLabel: (n.entry ? "Entry " : "") + (n.kind === "route" ? "Route " : "Function ") + safeText(n.label, 120),
      data: { node: n, center: n.id === center } }));
    const edges: Edge[] = resolved.map(e => {
      const recursive = !!cycles.get(e.source) && cycles.get(e.source) === cycles.get(e.target);
      const uncertain = e.resolution !== "resolved";
      const stroke = e.kind === "route" ? "rgb(var(--dt-graph-route))" : recursive ? "rgb(var(--dt-graph-cycle))" : uncertain ? "rgb(var(--dt-graph-unresolved))" : "rgb(var(--dt-graph-file))";
      return { id: e.id, source: e.source, target: e.target, selected: e.id === selected, ariaLabel: e.kind + " " + safeText(e.expression, 80),
        markerEnd: { type: MarkerType.ArrowClosed, width: 16, height: 16, color: stroke }, zIndex: e.id === selected ? 1 : 0,
        style: { stroke, strokeWidth: e.id === selected ? 3 : 2, strokeDasharray: e.kind === "route" ? "6 3" : uncertain ? "7 4" : undefined } };
    });
    return { nodes, edges };
  }, [data, center, selected]);

  const fit = useCallback(() => void flow.fitView({ padding: 0.15, duration: duration(200) }), [flow]);
  useEffect(() => {
    const sync = () => setFullscreen(document.fullscreenElement === frame.current);
    document.addEventListener("fullscreenchange", sync);
    return () => document.removeEventListener("fullscreenchange", sync);
  }, []);
  const toggleFullscreen = useCallback(() => {
    const element = frame.current;
    if (!element) return;
    if (document.fullscreenElement) void document.exitFullscreen();
    else if (element.requestFullscreen) void element.requestFullscreen().catch(() => setFullscreen(value => !value));
    else setFullscreen(value => !value);
  }, []);
  useHotkeys([{ key: "f", handler: fit }, { key: "f", shift: true, handler: toggleFullscreen },
    { key: "Escape", when: () => fullscreen && !document.fullscreenElement, handler: () => setFullscreen(false) }], frame);
  useCommands("flow-canvas", [
    { id: "flow-fit", group: "Execution flow", label: "Fit flow to view", icon: ScanSearch, shortcut: ["F"], run: fit },
    { id: "flow-fullscreen", group: "Execution flow", label: fullscreen ? "Exit fullscreen" : "Enter fullscreen", icon: Maximize2, run: toggleFullscreen }
  ]);

  return <div ref={frame} tabIndex={0} role="group" className={cn("graph-frame h-full", fullscreen && "graph-frame-fullscreen")} aria-label="Inferred execution flow">
    <ReactFlow<FlowCardNode, Edge> nodes={drawing.nodes} edges={drawing.edges} nodeTypes={nodeTypes} colorMode={colorMode} fitView
      nodesDraggable={false} nodesConnectable={false} deleteKeyCode={null} proOptions={{ hideAttribution: true }} minZoom={0.05} maxZoom={2.5}
      onNodeClick={(_, n) => onCenter(n.id)} onEdgeClick={(_, e) => onSelect(e.id)} aria-label="Execution flow canvas">
      <Background variant={BackgroundVariant.Dots} gap={24} size={1.2} color="rgb(var(--dt-graph-dot))"/>
      <Controls showInteractive={false} position="bottom-left"/>
      <MiniMap pannable zoomable ariaLabel="Flow minimap" position="bottom-right" maskColor="rgb(var(--dt-bg-canvas) / 0.7)"
        nodeColor={node => (node.data as CardData).node.kind === "route" ? "rgb(var(--dt-graph-route))" : "rgb(var(--dt-graph-symbol))"}/>
      <Panel position="top-right" className="graph-toolbar">
        <ToolButton label="Fit flow to view" onClick={fit} shortcut="F"><ScanSearch size={16} aria-hidden/></ToolButton>
        <ToolButton label={fullscreen ? "Exit fullscreen" : "Enter fullscreen"} onClick={toggleFullscreen} pressed={fullscreen} shortcut="Shift+F">
          {fullscreen ? <Minimize2 size={16} aria-hidden/> : <Maximize2 size={16} aria-hidden/>}</ToolButton>
      </Panel>
      <Panel position="bottom-center" className="graph-legend" aria-label="Legend">
        <ul><li><span className="legend-dot bg-graph-route"/>Route handler</li><li><span className="legend-dot bg-graph-symbol"/>Function</li></ul>
        <ul><li><span className="legend-line"/>Call</li><li><span className="legend-line legend-route"/>Route</li>
          <li><span className="legend-line legend-dashed"/>Unresolved / dynamic</li><li><span className="legend-line legend-cycle"/>Recursive</li></ul>
      </Panel>
    </ReactFlow>
  </div>;
}

function FlowExplorer({ base, limits }: { base: string; limits?: FlowLimits }) {
  const [params, setParams] = useSearchParams();
  const center = params.get("center") || undefined;
  const direction = params.get("direction") === "in" ? "in" : "out";
  const maxDepth = Math.min(10, limits?.max_traversal_depth ?? 10);
  const depth = Math.max(1, Math.min(maxDepth, Number(params.get("depth")) || 1));
  const kind = params.get("kind") || undefined;
  const resolution = params.get("resolution") || undefined;
  const selected = params.get("relationship") || undefined;
  function update(changes: Record<string, string>) {
    const next = new URLSearchParams(params);
    next.delete("relationship");
    Object.entries(changes).forEach(([key, value]) => value ? next.set(key, value) : next.delete(key));
    setParams(next);
  }
  const query = { center_node_id: center, direction, depth, kind, resolution, max_nodes: Math.min(100, limits?.max_neighborhood_size ?? 100, limits?.max_nodes ?? 100), max_edges: Math.min(200, limits?.max_edges ?? 200) };
  const view = useRequest(base + JSON.stringify(query), signal => apiClient.get<Projection>(base, { params: query, signal }));
  const [cursor, setCursor] = useState("");
  const routes = useRequest(base + "/routes/" + cursor, signal =>
    apiClient.get<{items: FlowNode[]; next_cursor: string | null}>(base + "/routes", { params: { cursor }, signal }));
  const detail = useRequest(selected ? base + selected : undefined, signal =>
    apiClient.get<Relationship>(base + "/relationships/" + encodeURIComponent(selected!), { signal }));
  const data = view.data;
  const edge = detail.data;
  const nodeLabel = useMemo(() => new Map((data?.nodes ?? []).map(n => [n.id, safeText(n.label, 60)])), [data]);

  const controls = <div className="space-y-4">
    <label className={fieldClass}>Route<Select value={routes.data?.items.some(n => n.id === center) ? center : ""}
      onChange={e => update({ center: e.target.value, direction: "out", kind: "", resolution: "" })}>
      <option value="">Overview</option>{routes.data?.items.map(r => <option key={r.id} value={r.id}>{safeText(r.label, 80)}</option>)}</Select></label>
    {(routes.data?.next_cursor || cursor) && <div className="flex gap-2">
      {routes.data?.next_cursor && <Button size="sm" variant="secondary" onClick={() => setCursor(routes.data!.next_cursor!)}>More routes</Button>}
      {cursor && <Button size="sm" variant="ghost" onClick={() => setCursor("")}>First routes</Button>}</div>}
    {routes.error && <ErrorState compact title="Routes unavailable" description={routes.error} onRetry={routes.reload}/>}
    <label className={fieldClass}>Relationships<Select value={kind || ""} onChange={e => update({ kind: e.target.value })}>
      <option value="">All</option><option value="call">Calls</option><option value="route">Route handlers</option></Select></label>
    <label className={fieldClass}>Resolution<Select value={resolution || ""} onChange={e => update({ resolution: e.target.value })}>
      <option value="">All</option>{["resolved", "unresolved", "ambiguous", "dynamic"].map(v => <option key={v}>{v}</option>)}</Select></label>
    {center && <div className="space-y-3 border-t border-border pt-4">
      <p className="font-mono text-overline uppercase text-fg-subtle">Neighborhood</p>
      <div className="grid grid-cols-2 gap-2">
        <label className={fieldClass}>Explore<Select size="sm" value={direction} onChange={e => update({ direction: e.target.value })}>
          <option value="in">Incoming</option><option value="out">Outgoing</option></Select></label>
        <label className={fieldClass}>Depth<input type="number" min={1} max={maxDepth} value={depth} onChange={e => update({ depth: e.target.value })}
          className="h-8 rounded-md border border-input bg-surface-2 px-2 text-small text-fg"/></label>
      </div>
      <Button size="sm" variant="secondary" onClick={() => update({ center: "" })}><ArrowLeft aria-hidden/>Show overview</Button>
    </div>}
    <p className="text-caption text-fg-subtle">Click a node to explore its neighborhood. Click an edge or a row in Details to inspect a call site.</p>
  </div>;

  const inspector = <div className="space-y-4">
    {detail.error && <ErrorState compact title="Relationship unavailable" description={detail.error} onRetry={detail.reload}/>}
    {edge ? <section aria-label="Relationship details" className="space-y-3">
      <AskContext path={edge.path}/>
      <div><p className="eyebrow">{safeText(edge.kind, 20)} · {safeText(edge.resolution, 20)}</p>
        <p className="mt-1 break-all font-mono text-caption text-fg-subtle">{safeText(edge.path, 300)}:{edge.start_line + 1}:{edge.start_column + 1}</p></div>
      <CodeBlock code={safeText(edge.expression, 2000)} path={edge.path} label="Call expression"/>
      <div className="flex flex-wrap gap-1.5"><Badge>{safeText(edge.kind, 20)}</Badge><Badge variant={edge.resolution === "resolved" ? "success" : "warning"}>
        {safeText(edge.resolution, 20)}</Badge><Badge variant="highlight">{safeText(edge.confidence, 20)} confidence</Badge></div>
      <p className="text-small text-fg-muted">{safeText(edge.evidence, 2000)}</p>
      <div className="flex flex-wrap gap-2"><Button size="sm" variant="secondary" onClick={() => update({ center: edge.source, direction: "out" })}>
        <ArrowRight aria-hidden/>Explore caller</Button>
        {edge.target && <Button size="sm" variant="secondary" onClick={() => update({ center: edge.target!, direction: "in" })}>
          <ArrowLeft aria-hidden/>Explore target</Button>}</div>
    </section> : !detail.error && <p className="text-small text-fg-muted">Choose a call site or route below, or click an edge on the canvas.</p>}
    {data && <section aria-label="Relationships in view" className="border-t border-border pt-3">
      <h3 className="mb-2 font-mono text-overline uppercase text-fg-subtle">Relationships in view ({data.edges.length})</h3>
      {!data.edges.length ? <p className="text-small text-fg-muted">No relationships match these filters.</p> :
        <ul className="inspector-list max-h-80">{data.edges.map(e => <li key={e.id}>
          <button type="button" onClick={() => update({ relationship: e.id })} aria-current={e.id === selected || undefined}
            className={cn("relation-row w-full", e.id === selected && "bg-brand-soft")}>
            <span className="relation-kind w-12 shrink-0 truncate">{safeText(e.kind, 12)}</span>
            <span className="min-w-0 flex-1 truncate font-mono text-code-sm">{safeText(e.expression, 80)}</span>
            <span className="shrink-0 truncate text-caption text-fg-subtle">{e.target ? nodeLabel.get(e.target) ?? "" : safeText(e.resolution, 16)}</span>
            <span className="sr-only"> · {safeText(e.path, 200)}:{e.start_line + 1} · {safeText(e.resolution, 20)}</span>
          </button></li>)}</ul>}
    </section>}
  </div>;

  const status = data ? <div className="view-bar"><span>{data.nodes.length} of {data.summary.nodes} nodes · {data.edges.length} of {data.summary.relationships} relationships · {data.summary.recursive_components} recursive component{data.summary.recursive_components === 1 ? "" : "s"}</span></div> : null;

  const canvas = view.error ? <ErrorState title="Flow unavailable" description={view.error} onRetry={view.reload}/> :
    !data ? <LoadingState title="Loading execution flow" lines={5}/> : <div className="flex h-full min-h-0 flex-col gap-2">
      <p className="notice-info"><Info size={15} aria-hidden/>Static execution flow: possible calls and route handlers inferred from source text, not observed runtime behaviour.</p>
      {data.truncated && <p role="status" className="notice-warn">Truncated view. Applied limits are {data.limits.max_nodes} nodes, {data.limits.max_edges} relationships and depth {data.limits.depth}.</p>}
      <div className="min-h-0 flex-1">{data.nodes.length > 0 ? <ReactFlowProvider key={JSON.stringify(query)}>
        <FlowCanvas data={data} center={center} selected={selected} onCenter={id => update({ center: id })} onSelect={id => update({ relationship: id })}/>
      </ReactFlowProvider> : <EmptyState title="No flow nodes in this view" description="Change the route or filters, or inspect the unresolved call sites in Details."/>}</div>
    </div>;

  return <IdeLayout id="flow" status={status} center={canvas}
    left={{ title: "Flow controls", label: "Execution flow controls", content: controls }}
    right={{ title: "Details", label: "Relationship inspector", content: inspector }}/>;
}

export function FlowWorkspace({ project, runId }: { project: Project; runId: string }) {
  const base = "/projects/" + encodeURIComponent(project.id) + "/analysis-runs/" + encodeURIComponent(runId) + "/flow";
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const key = useRef<string>();
  const status = usePolling(base + revision, signal => apiClient.get<Status>(base + "/status", { signal }),
    s => isActiveStatus(s.status));
  const state = status.data?.status;
  async function act(suffix: string) {
    if (suffix === "/cancel" && !(await confirm({ title: "Cancel flow generation?", description: "You can retry generation afterwards.",
      confirmLabel: "Cancel flow generation", cancelLabel: "Keep generating", destructive: true }))) return;
    setBusy(true); setFailure("");
    try {
      key.current ??= crypto.randomUUID();
      await apiClient.post(base + suffix, null, { headers: { "Idempotency-Key": key.current } });
      key.current = undefined;
      setRevision(n => n + 1);
    } catch (cause) { setFailure(errorMessage(cause)); } finally { setBusy(false); }
  }
  if (state === "completed") return <FlowExplorer base={base} limits={status.data?.configuration}/>;
  return <Card title="Static execution flow" description="Possible calls and route handlers inferred from this snapshot.">
    <div className="space-y-4">
      {status.error && <ErrorState title="Status unavailable" description={status.error} onRetry={status.resume}/>}
      {status.exhausted && <Button variant="secondary" onClick={status.resume}><RotateCw aria-hidden/>Refresh flow status</Button>}
      {!state && !status.error && <LoadingState title="Checking execution flow" lines={2}/>}
      {state && <>
        <p role="status" className="text-body text-fg-muted">{state === "not_started" ? "No execution flow generated yet." : state + " · " + (status.data?.error_code || status.data?.stage)}</p>
        {canAnalyze(project.role) && <Button disabled={busy} variant={isActiveStatus(state) ? "secondary" : "primary"}
          onClick={() => act(state === "not_started" ? "" : isActiveStatus(state) ? "/cancel" : "/retry")}>
          {state === "not_started" ? <Play aria-hidden/> : isActiveStatus(state) ? <Ban aria-hidden/> : <RotateCw aria-hidden/>}
          {state === "not_started" ? "Generate execution flow" : isActiveStatus(state) ? "Cancel flow generation" : "Retry flow generation"}</Button>}
      </>}
      {failure && <p role="alert" className="text-body text-danger">{failure}</p>}
    </div>
  </Card>;
}
