import { useMemo, useRef, useState } from "react";
import { Background, Controls, MarkerType, Position, ReactFlow } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { useSearchParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ErrorState, LoadingState } from "../../components/PageState";
import { apiClient } from "../../lib/api-client";
import type { Project } from "../../lib/contracts";
import { errorMessage } from "../../lib/errors";
import { useTheme } from "../../lib/theme";
import { canAnalyze, isActiveStatus } from "./labels";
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

function FlowCanvas({ base, limits }: { base: string; limits?: FlowLimits }) {
  const { resolved: colorMode } = useTheme();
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
  const drawing = useMemo(() => {
    if (!data) return { nodes: [], edges: [] };
    const resolved = data.edges.filter((e): e is Relationship & {target: string} => e.target !== null);
    const positions = layoutGraph(data.nodes, resolved, "LR");
    const cycles = new Map(data.nodes.map(n => [n.id, n.cycle]));
    return {
      nodes: data.nodes.map(n => ({ id: n.id, position: positions.get(n.id)!, sourcePosition: Position.Right, targetPosition: Position.Left, data: {
        label: <>{n.entry && <strong className="graph-node-badge">Entry</strong>} {n.label}{n.cycle && <small> · recursive</small>}</> },
        style: { width: 220, background: "rgb(var(--dt-bg-surface-1))", color: "rgb(var(--dt-fg))", borderColor: n.cycle ? "rgb(var(--dt-graph-cycle))" : "rgb(var(--dt-border-strong))" } })),
      edges: resolved.map(e => ({ id: e.id, source: e.source, target: e.target, label: e.kind, labelStyle: { fill: "rgb(var(--dt-fg))" }, labelBgStyle: { fill: "rgb(var(--dt-bg-surface-2))" },
        markerEnd: { type: MarkerType.ArrowClosed }, style: {
          stroke: e.kind === "route" ? "rgb(var(--dt-graph-route))" : cycles.get(e.source) && cycles.get(e.source) === cycles.get(e.target) ? "rgb(var(--dt-graph-cycle))" : "rgb(var(--dt-graph-file))",
          strokeWidth: 2, strokeDasharray: e.kind === "route" ? "6 3" : undefined
        } }))
    };
  }, [data]);
  const edge = detail.data;
  return <div className="space-y-4">
    <div className="actions flex-wrap">
      <label>Route <select value={routes.data?.items.some(n => n.id === center) ? center : ""} onChange={e => update({ center: e.target.value, direction: "out", kind: "", resolution: "" })}>
        <option value="">Overview</option>{routes.data?.items.map(r => <option key={r.id} value={r.id}>{r.label}</option>)}</select></label>
      {routes.data?.next_cursor && <Button onClick={() => setCursor(routes.data!.next_cursor!)}>More routes</Button>}
      {cursor && <Button onClick={() => setCursor("")}>First routes</Button>}
      <label>Relationships <select value={kind || ""} onChange={e => update({ kind: e.target.value })}>
        <option value="">All</option><option value="call">Calls</option><option value="route">Route handlers</option></select></label>
      <label>Resolution <select value={resolution || ""} onChange={e => update({ resolution: e.target.value })}>
        <option value="">All</option>{["resolved", "unresolved", "ambiguous", "dynamic"].map(v => <option key={v}>{v}</option>)}</select></label>
      {center && <><label>Explore <select value={direction} onChange={e => update({ direction: e.target.value })}>
        <option value="in">Incoming</option><option value="out">Outgoing</option></select></label>
        <label>Depth <input type="number" min={1} max={maxDepth} value={depth} onChange={e => update({ depth: e.target.value })}/></label>
        <Button onClick={() => update({ center: "" })}>Show overview</Button></>}
    </div>
    {routes.error && <ErrorState title="Routes unavailable" description={routes.error} onRetry={routes.reload}/>}
    {view.error ? <ErrorState title="Flow unavailable" description={view.error} onRetry={view.reload}/> :
      !data ? <LoadingState title="Loading execution flow"/> : <>
        <p>{data.nodes.length} of {data.summary.nodes} nodes · {data.edges.length} of {data.summary.relationships} relationships · {data.summary.recursive_components} recursive component{data.summary.recursive_components === 1 ? "" : "s"}</p>
        {data.truncated && <p role="status">Truncated view. Applied limits are {data.limits.max_nodes} nodes, {data.limits.max_edges} relationships and depth {data.limits.depth}.</p>}
        {data.nodes.length > 0 && <div style={{ height: 480 }} aria-label="Inferred execution flow">
          <ReactFlow key={JSON.stringify(query)} {...drawing} colorMode={colorMode} fitView nodesDraggable={false} nodesConnectable={false}
            onNodeClick={(_, n) => update({ center: n.id })} onEdgeClick={(_, e) => update({ relationship: e.id })}>
            <Background/><Controls showInteractive={false} position="bottom-left"/></ReactFlow></div>}
        <label>Inspect relationship <select value={selected || ""} onChange={e => update({ relationship: e.target.value })}>
          <option value="">Choose a call site or route</option>{data.edges.map(e => <option key={e.id} value={e.id}>
            {e.expression} · {e.path}:{e.start_line + 1} · {e.kind} · {e.resolution}</option>)}</select></label>
      </>}
    {detail.error && <ErrorState title="Relationship unavailable" description={detail.error} onRetry={detail.reload}/>}
    {edge && <Card title={edge.expression} description={edge.path + ":" + (edge.start_line + 1) + ":" + (edge.start_column + 1)}>
      <p>{edge.kind} · {edge.resolution} · {edge.confidence} confidence</p><p>{edge.evidence}</p>
      <div className="actions"><Button onClick={() => update({ center: edge.source, direction: "out" })}>Explore caller</Button>
      {edge.target && <Button onClick={() => update({ center: edge.target!, direction: "in" })}>Explore target</Button>}</div>
    </Card>}
  </div>;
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
    setBusy(true); setFailure("");
    try {
      key.current ??= crypto.randomUUID();
      await apiClient.post(base + suffix, null, { headers: { "Idempotency-Key": key.current } });
      key.current = undefined;
      setRevision(n => n + 1);
    } catch (cause) { setFailure(errorMessage(cause)); } finally { setBusy(false); }
  }
  return <Card title="Static execution flow" description="Possible calls and route handlers inferred from this snapshot.">
    {status.error && <ErrorState title="Status unavailable" description={status.error} onRetry={status.resume}/>}
    {status.exhausted && <Button onClick={status.resume}>Refresh flow status</Button>}
    {!state && !status.error && <LoadingState title="Checking execution flow"/>}
    {state === "completed" ? <FlowCanvas base={base} limits={status.data?.configuration}/> : state && <>
      <p role="status">{state === "not_started" ? "No execution flow generated yet." : state + " · " + (status.data?.error_code || status.data?.stage)}</p>
      {canAnalyze(project.role) && <Button disabled={busy} onClick={() => act(state === "not_started" ? "" : isActiveStatus(state) ? "/cancel" : "/retry")}>
        {state === "not_started" ? "Generate execution flow" : isActiveStatus(state) ? "Cancel flow generation" : "Retry flow generation"}</Button>}
    </>}
    {failure && <p role="alert">{failure}</p>}
  </Card>;
}
