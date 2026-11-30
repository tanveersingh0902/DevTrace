import { useState, type ReactNode } from "react";
import { ArrowRight, CircleAlert, Crosshair, Expand, Info, Lightbulb, TriangleAlert } from "lucide-react";
import { CodeBlock } from "@/components/CodeBlock";
import { AskContext } from "@/features/ai/ContextButton";
import { CopyButton } from "@/components/patterns/Primitives";
import { Select } from "@/components/ui/select";
import type { Insight } from "./insights";
import { Button } from "@/components/ui/button";
import type {
  EdgeDetail, FileDetail, GraphEdge, GraphNode, GraphTraversalDirection, SymbolDetail
} from "../../lib/contracts";
import { graph } from "./api";
import { confidenceLabel, displayLine, edgeKindLabel, fixed, nodeKindLabel, resolutionLabel, safeText } from "./labels";
import { useRequest } from "./useRequest";
import { CONFIDENCE_PILL_CLASS } from "@/lib/state-classes";

type Scope = { projectId: string; runId: string };

const STATIC_NOTE = "Static relationship extracted from source text. It does not show observed runtime execution.";

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <div><dt>{label}</dt><dd>{children}</dd></div>;
}

function Meta({ value }: { value: Record<string, unknown> | null }) {
  const entries = Object.entries(value ?? {}).filter(([key]) => key !== "candidates");
  if (!entries.length) return null;
  return <dl className="inspector-fields">{entries.map(([key, item]) => <Field key={key} label={safeText(key, 60)}>
    {typeof item === "number" ? fixed(item, Number.isInteger(item) ? 0 : 3) : safeText(typeof item === "object" ?
      JSON.stringify(item) : item, 300)}</Field>)}</dl>;
}

const INSIGHT_ICON = { high: CircleAlert, medium: TriangleAlert, info: Info } as const;
const INSIGHT_CLASS = { high: "text-danger", medium: "text-warning", info: "text-highlight-fg" } as const;

/** Derived, deterministic observations about the node (see insights.ts). Labelled so nobody mistakes them for AI output. */
function Insights({ insights, activeCycle, onHighlightCycle }: {
  insights: Insight[]; activeCycle?: number; onHighlightCycle?: (index: number | undefined) => void
}) {
  if (!insights.length) return null;
  return <div className="inspector-section" aria-label="Insights">
    <h4 className="flex items-center gap-1.5"><Lightbulb className="size-3.5" aria-hidden/>Insights</h4>
    <ul className="space-y-2">{insights.map(insight => {
      const Icon = INSIGHT_ICON[insight.severity];
      return <li key={insight.id} className="flex gap-2 rounded-md border border-border bg-surface-2/50 px-2.5 py-2">
        <Icon className={"mt-0.5 size-3.5 shrink-0 " + INSIGHT_CLASS[insight.severity]} aria-hidden/>
        <div className="min-w-0 space-y-0.5"><p className="text-small font-medium text-fg">{insight.title}</p>
          <p className="text-caption text-fg-muted">{insight.detail}</p>
          {insight.cycleIndex !== undefined && onHighlightCycle && <Button size="sm" variant="link" className="text-caption"
            onClick={() => onHighlightCycle(activeCycle === insight.cycleIndex ? undefined : insight.cycleIndex)}>
            {activeCycle === insight.cycleIndex ? "Remove cycle highlight" : "Show cycle on canvas"}</Button>}</div>
      </li>;
    })}</ul>
    <p className="mt-2 text-caption text-fg-subtle">Computed from this run's graph metrics. Not AI-generated.</p>
  </div>;
}

function Candidates({ value }: { value: Record<string, unknown> | null }) {
  const list = Array.isArray(value?.candidates) ? value!.candidates as unknown[] : [];
  if (!list.length) return null;
  return <div className="inspector-section"><h4>Candidate targets ({list.length})</h4>
    <p className="muted text-xs">The resolver found several matches and did not pick one.</p>
    <ul className="inspector-list">{list.slice(0, 50).map((item, i) => <li key={i} className="font-mono">{safeText(item, 240)}</li>)}</ul>
  </div>;
}

function EdgeList({ title, edges, nodes, onSelectEdge }: {
  title: string; edges: GraphEdge[]; nodes: Map<string, GraphNode>; onSelectEdge: (id: string) => void
}) {
  if (!edges.length) return null;
  return <div className="inspector-section"><h4>{title} ({edges.length})</h4>
    <ul className="inspector-list">{edges.slice(0, 100).map(edge => {
      const source = nodes.get(edge.source), target = nodes.get(edge.target);
      return <li key={edge.id}><button type="button" className="relation-row" onClick={() => onSelectEdge(edge.id)}>
        <span className="relation-kind">{edgeKindLabel[edge.kind]}</span>
        <span className="truncate">{safeText(source?.label ?? edge.source, 60)}</span><ArrowRight size={12} aria-hidden/>
        <span className="truncate">{safeText(target?.label ?? edge.target, 60)}</span>
        {edge.is_type_only && <span className="pill">type</span>}
        <span className={CONFIDENCE_PILL_CLASS[edge.confidence]}>{edge.confidence}</span>
      </button></li>;
    })}</ul>
    {edges.length > 100 && <p className="muted text-xs">First 100 of {edges.length} shown.</p>}
  </div>;
}

function FileFacts({ detail }: { detail: FileDetail }) {
  const line = (item: Record<string, unknown>) => displayLine(item.start_line) ? "L" + displayLine(item.start_line) : "";
  return <>
    <dl className="inspector-fields">
      <Field label="Status">{safeText(detail.status, 40)}</Field>
      <Field label="Size">{detail.size} bytes</Field>
      <Field label="SHA-256"><span className="uuid">{safeText(detail.sha256, 64)}</span></Field>
      <Field label="Graph edges">{detail.incoming_edges.length} in · {detail.outgoing_edges.length} out
        {(detail.incoming_edges.length >= 100 || detail.outgoing_edges.length >= 100) && " (first 100 per direction)"}</Field>
    </dl>
    {[["Imports", detail.imports, "specifier"], ["Exports", detail.exports, "name"], ["Symbols", detail.symbols, "qualified_name"],
      ["Diagnostics", detail.diagnostics, "kind"]].map(([title, items, field]) => {
      const list = items as Array<Record<string, unknown>>;
      return list.length ? <div className="inspector-section" key={title as string}><h4>{title as string} ({list.length})</h4>
        <ul className="inspector-list">{list.slice(0, 60).map((item, i) => <li key={i} className="flex gap-2">
          <span className="font-mono text-fg-subtle">{line(item)}</span>
          <span className="truncate font-mono">{safeText(item[field as string] ?? item.name ?? item.kind, 160)}</span>
          {typeof item.kind === "string" && field !== "kind" && <span className="pill">{safeText(item.kind, 24)}</span>}
        </li>)}</ul>
        {list.length > 60 && <p className="muted text-xs">First 60 of {list.length} shown.</p>}</div> : null;
    })}
  </>;
}

function SymbolFacts({ detail }: { detail: SymbolDetail }) {
  return <>
    <dl className="inspector-fields">
      <Field label="Kind">{safeText(detail.kind, 40)}</Field>
      <Field label="Location"><span className="font-mono">{safeText(detail.path, 300)}:{displayLine(detail.start_line)}–{displayLine(detail.end_line)}</span></Field>
      {detail.qualified_name && <Field label="Qualified name"><span className="font-mono">{safeText(detail.qualified_name, 300)}</span></Field>}
      <Field label="Graph edges">{detail.incoming_edges.length} in · {detail.outgoing_edges.length} out</Field>
    </dl>
    {detail.children.length > 0 && <div className="inspector-section"><h4>Members ({detail.children.length})</h4>
      <ul className="inspector-list">{detail.children.slice(0, 60).map((child, i) => <li key={i} className="flex gap-2">
        <span className="font-mono text-fg-subtle">L{displayLine(child.start_line) ?? "?"}</span>
        <span className="truncate font-mono">{safeText(child.name ?? child.qualified_name, 120)}</span>
        <span className="pill">{safeText(child.kind, 24)}</span></li>)}</ul></div>}
  </>;
}

export function NodeInspector({ scope, node, canvasEdges, nodes, onSelectEdge, onFocus, onExpand, insights = [], activeCycle, onHighlightCycle }: {
  scope: Scope; node: GraphNode; canvasEdges: GraphEdge[]; nodes: Map<string, GraphNode>;
  onSelectEdge: (id: string) => void; onFocus: (direction: GraphTraversalDirection, depth: number) => void;
  onExpand: (direction: GraphTraversalDirection) => void; insights?: Insight[]; activeCycle?: number;
  onHighlightCycle?: (index: number | undefined) => void
}) {
  const [direction, setDirection] = useState<GraphTraversalDirection>("both");
  const [depth, setDepth] = useState(1);
  const detailPath = node.kind === "file" ? node.path : undefined;
  const file = useRequest(detailPath !== undefined ? "file:" + scope.runId + ":" + detailPath : undefined,
    signal => graph.file(scope.projectId, scope.runId, detailPath!, signal));
  const symbol = useRequest(node.kind === "symbol" ? "symbol:" + scope.runId + ":" + node.id : undefined,
    signal => graph.symbol(scope.projectId, scope.runId, node.id, signal));
  const incoming = canvasEdges.filter(edge => edge.target === node.id);
  const outgoing = canvasEdges.filter(edge => edge.source === node.id);
  const meta = node.metadata;
  return <div className="space-y-4" aria-label="Node inspector">
    {(node.kind === "file" || node.kind === "module" || node.kind === "symbol") &&
      <AskContext path={node.path} symbolId={node.kind === "symbol" ? node.id : undefined}/>}
    <div>
      <p className="eyebrow">{nodeKindLabel[node.kind]}</p>
      <h3 className="inspector-title">{safeText(node.label, 200)}</h3>
      <p className="break-all font-mono text-xs text-fg-subtle">{safeText(node.path, 600)}</p>
    </div>
    <dl className="inspector-fields">
      {node.qualified_name && <Field label="Qualified name"><span className="font-mono">{safeText(node.qualified_name, 300)}</span></Field>}
      {node.symbol_kind && <Field label="Symbol kind">{safeText(node.symbol_kind, 40)}</Field>}
      {node.language && <Field label="Language">{safeText(node.language, 40)}</Field>}
      <Field label="Fan-in / fan-out">{node.fan_in} / {node.fan_out}</Field>
      <Field label="Stable ID"><span className="flex items-start gap-1"><span className="uuid mt-0 min-w-0">{safeText(node.id, 80)}</span><CopyButton value={node.id} label="Copy node ID"/></span></Field>
    </dl>
    <Insights insights={insights} activeCycle={activeCycle} onHighlightCycle={onHighlightCycle}/>
    <Meta value={meta}/>
    <Candidates value={meta}/>
    {node.kind === "unresolved" && <p className="notice-warn">This reference could not be resolved to one file in the snapshot.
      It is shown as-is rather than guessed.</p>}
    <div className="inspector-section">
      <h4>Explore neighborhood</h4>
      <div className="grid grid-cols-2 gap-2">
        <label className="grid gap-1.5 text-small font-medium text-fg">Direction<Select size="sm" value={direction} onChange={e => setDirection(e.target.value as GraphTraversalDirection)}>
          <option value="both">Incoming and outgoing</option><option value="in">Incoming only</option>
          <option value="out">Outgoing only</option></Select></label>
        <label className="grid gap-1.5 text-small font-medium text-fg">Depth<Select size="sm" value={depth} onChange={e => setDepth(Number(e.target.value))}>
          {Array.from({ length: 10 }, (_, i) => i + 1).map(n => <option key={n} value={n}>{n}</option>)}</Select></label>
      </div>
      <div className="actions mt-2">
        <Button variant="secondary" onClick={() => onFocus(direction, depth)}><Crosshair size={15}/>Focus</Button>
        <Button variant="ghost" onClick={() => onExpand(direction)}><Expand size={15}/>Add neighbors</Button>
      </div>
    </div>
    <EdgeList title="Incoming in view" edges={incoming} nodes={nodes} onSelectEdge={onSelectEdge}/>
    <EdgeList title="Outgoing in view" edges={outgoing} nodes={nodes} onSelectEdge={onSelectEdge}/>
    {detailPath !== undefined && (file.error ? <p role="alert">{file.error}</p> : file.data ? <FileFacts detail={file.data}/> :
      <p className="muted text-sm">Loading file details…</p>)}
    {node.kind === "symbol" && (symbol.error ? <p role="alert">{symbol.error}</p> : symbol.data ? <SymbolFacts detail={symbol.data}/> :
      <p className="muted text-sm">Loading symbol details…</p>)}
  </div>;
}

/** Lines are shown one-based; columns are one-based UTF-8 byte offsets, as recorded by Phase 4. */
function span(edge: GraphEdge) {
  const startLine = displayLine(edge.source_line);
  if (startLine === null) return "No source span recorded";
  const start = startLine + (edge.source_column !== null ? ":" + (edge.source_column + 1) : "");
  const endLine = displayLine(edge.end_line);
  const end = endLine !== null ? "–" + endLine + (edge.end_column !== null ? ":" + (edge.end_column + 1) : "") : "";
  return "Line " + start + end + (edge.source_column !== null ? " (line:byte column)" : "");
}

function EdgeFacts({ detail, onSelectNode }: { detail: EdgeDetail; onSelectNode: (id: string) => void }) {
  const { edge, source_node: source, target_node: target } = detail;
  return <>
    <div className="relation-ends">
      <button type="button" className="text-link truncate" onClick={() => onSelectNode(source.id)}>{safeText(source.label, 120)}</button>
      <ArrowRight size={14} aria-label="depends on"/>
      <button type="button" className="text-link truncate" onClick={() => onSelectNode(target.id)}>{safeText(target.label, 120)}</button>
    </div>
    <dl className="inspector-fields">
      <Field label="Direction">{nodeKindLabel[source.kind]} → {nodeKindLabel[target.kind]}</Field>
      <Field label="Source location"><span className="font-mono">{safeText(source.path, 300)}</span><br/>{span(edge)}</Field>
      {edge.specifier !== null && <Field label="Specifier"><span className="font-mono">{safeText(edge.specifier, 300)}</span></Field>}
      {edge.import_kind && <Field label="Import form">{safeText(edge.import_kind, 30)}</Field>}
      {edge.imported_name && <Field label="Imported name"><span className="font-mono">{safeText(edge.imported_name, 200)}</span></Field>}
      {edge.local_name && <Field label="Local name"><span className="font-mono">{safeText(edge.local_name, 200)}</span></Field>}
      {edge.original_name && <Field label="Original name"><span className="font-mono">{safeText(edge.original_name, 200)}</span></Field>}
      <Field label="Resolution">{edge.resolution ? resolutionLabel[edge.resolution] : "Not applicable"}</Field>
      <Field label="Confidence">{confidenceLabel[edge.confidence]}</Field>
      <Field label="Binding">{edge.is_type_only ? "Type-only (erased at compile time)" : "Value"}</Field>
      <Field label="Target path"><span className="font-mono break-all">{safeText(target.path, 300)}</span></Field>
    </dl>
    {edge.evidence && <div className="inspector-section"><h4>Evidence</h4>
      <CodeBlock code={safeText(edge.evidence, 2000)} path={source.path} label="Evidence"/></div>}
    <Meta value={edge.metadata}/>
    <Candidates value={edge.metadata}/>
  </>;
}

export function EdgeInspector({ scope, edgeId, onSelectNode }: { scope: Scope; edgeId: string; onSelectNode: (id: string) => void }) {
  const detail = useRequest("edge:" + scope.runId + ":" + edgeId, signal => graph.edge(scope.projectId, scope.runId, edgeId, signal));
  return <div className="space-y-4" aria-label="Relationship inspector">
    <div><p className="eyebrow">Relationship</p>
      <h3 className="inspector-title">{detail.data ? edgeKindLabel[detail.data.edge.kind] : "Loading relationship"}</h3>
      <p className="flex items-start gap-1"><span className="uuid mt-0 min-w-0">{safeText(edgeId, 80)}</span><CopyButton value={edgeId} label="Copy relationship ID"/></p></div>
    {detail.error ? <p role="alert">{detail.error}</p> : detail.data ? <EdgeFacts detail={detail.data} onSelectNode={onSelectNode}/> :
      <p className="muted text-sm">Loading relationship details…</p>}
    <p className="muted text-xs">{STATIC_NOTE}</p>
  </div>;
}
