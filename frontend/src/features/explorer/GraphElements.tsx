import { memo } from "react";
import {
  BaseEdge, EdgeLabelRenderer, Handle, Position, type Edge, type EdgeProps, type Node, type NodeProps
} from "@xyflow/react";
import { Box, CircleHelp, FileCode2, Package, Shapes } from "lucide-react";
import type { GraphEdge, GraphNode, GraphNodeKind } from "../../lib/contracts";
import { cn } from "../../lib/cn";
import { edgeKindLabel, nodeKindLabel, safeText } from "./labels";
import { NODE_KIND_CLASS } from "@/lib/state-classes";

export type FlowNodeData = { node: GraphNode; highlighted: boolean; dimmed: boolean; center: boolean; cycle: boolean;
  vertical: boolean };
export type FlowEdgeData = { edge: GraphEdge; index: number; count: number; sign: 1 | -1; multiplicity: number;
  highlighted: boolean; dimmed: boolean; cycle: boolean };
export type FlowNode = Node<FlowNodeData, "graph">;
export type FlowEdge = Edge<FlowEdgeData, "relationship">;

const icons: Record<GraphNodeKind, typeof FileCode2> = {
  file: FileCode2, module: Box, symbol: Shapes, external: Package, unresolved: CircleHelp
};

export const kindColor: Record<GraphNodeKind, string> = {
  file: "rgb(var(--dt-graph-file))", module: "rgb(var(--dt-graph-module))", symbol: "rgb(var(--dt-graph-symbol))", external: "rgb(var(--dt-graph-external))", unresolved: "rgb(var(--dt-graph-unresolved))"
};

function nodeBadge(node: GraphNode): string | null {
  const meta = node.metadata ?? {};
  if (node.kind === "unresolved") {
    const candidates = Array.isArray(meta.candidates) ? meta.candidates.length : 0;
    return meta.resolution === "ambiguous" || candidates > 1 ? "ambiguous · " + candidates : "unresolved";
  }
  if (node.kind === "external" && meta.builtin === true) return "built-in";
  if (node.kind === "symbol" && node.symbol_kind) return safeText(node.symbol_kind, 20);
  return node.language ? safeText(node.language, 20) : null;
}

/** One component for every node kind; kind drives icon, colour and badges. */
export const GraphNodeCard = memo(function GraphNodeCard({ data, selected }: NodeProps<FlowNode>) {
  const { node } = data;
  const Icon = icons[node.kind];
  const badge = nodeBadge(node);
  return <div className={cn("graph-node", NODE_KIND_CLASS[node.kind], selected && "graph-node-selected",
    data.highlighted && "graph-node-highlighted", data.dimmed && "graph-node-dimmed", data.cycle && "graph-node-cycle",
    data.center && "graph-node-center")} title={safeText(node.path, 1000)}>
    <Handle type="target" position={data.vertical ? Position.Top : Position.Left} isConnectable={false}/>
    <div className="flex min-w-0 items-center gap-2">
      <Icon size={15} aria-hidden className="shrink-0" style={{ color: kindColor[node.kind] }}/>
      <span className="graph-node-label">{safeText(node.label, 80)}</span>
    </div>
    <div className="graph-node-meta">
      <span>{nodeKindLabel[node.kind]}</span>
      {badge && <span className="graph-node-badge">{badge}</span>}
      <span className="ml-auto font-mono" aria-label={"fan-in " + node.fan_in + ", fan-out " + node.fan_out}>
        ↓{node.fan_in} ↑{node.fan_out}</span>
    </div>
    <Handle type="source" position={data.vertical ? Position.Bottom : Position.Right} isConnectable={false}/>
  </div>;
});

const edgeColor: Record<string, string> = {
  import: "rgb(var(--dt-graph-file))", re_export: "rgb(var(--dt-graph-module))", export: "rgb(var(--dt-graph-symbol))", dependency: "rgb(var(--dt-graph-external))", containment: "rgb(var(--dt-graph-edge))"
};
const confidenceWidth: Record<string, number> = { high: 2, medium: 1.6, low: 1.2, none: 1 };

/** Style for a relationship. Ambiguous/unresolved edges are dashed red; type-only edges are dotted. */
export function edgeStyle(edge: GraphEdge, highlighted: boolean, dimmed: boolean, cycle: boolean) {
  const uncertain = edge.resolution === "ambiguous" || edge.resolution === "unresolved";
  return {
    stroke: cycle ? "rgb(var(--dt-graph-cycle))" : uncertain ? "rgb(var(--dt-graph-unresolved))" : edgeColor[edge.kind] ?? "rgb(var(--dt-graph-edge))",
    strokeWidth: (confidenceWidth[edge.confidence] ?? 1) + (highlighted || cycle ? 1.2 : 0),
    strokeDasharray: edge.is_type_only ? "2 4" : uncertain ? "7 4" : undefined,
    opacity: dimmed ? 0.18 : edge.confidence === "low" || edge.confidence === "none" ? 0.7 : 0.95
  };
}

/**
 * A directed relationship drawn as a quadratic curve. Parallel and antiparallel edges between one pair get
 * distinct perpendicular offsets, so every stable edge stays individually visible and selectable.
 */
export const RelationshipEdge = memo(function RelationshipEdge(props: EdgeProps<FlowEdge>) {
  const { id, sourceX, sourceY, targetX, targetY, data, markerEnd, selected, interactionWidth } = props;
  if (!data) return null;
  const { edge } = data;
  const dx = targetX - sourceX, dy = targetY - sourceY;
  const length = Math.hypot(dx, dy) || 1;
  const offset = (data.index - (data.count - 1) / 2) * 26 * data.sign;
  const cx = (sourceX + targetX) / 2 - (dy / length) * offset;
  const cy = (sourceY + targetY) / 2 + (dx / length) * offset;
  const path = `M ${sourceX},${sourceY} Q ${cx},${cy} ${targetX},${targetY}`;
  const labelX = 0.25 * sourceX + 0.5 * cx + 0.25 * targetX;
  const labelY = 0.25 * sourceY + 0.5 * cy + 0.25 * targetY;
  const first = data.index === 0 || selected;
  const label = selected ? edgeKindLabel[edge.kind] + " · " + edge.confidence + (edge.is_type_only ? " · type" : "")
    : data.multiplicity > 1 && first ? "×" + data.multiplicity : null;
  return <>
    <BaseEdge id={id} path={path} markerEnd={markerEnd} interactionWidth={interactionWidth ?? 14}
      style={edgeStyle(edge, data.highlighted || !!selected, data.dimmed, data.cycle)}/>
    {label && <EdgeLabelRenderer>
      <div className={cn("graph-edge-label", selected && "graph-edge-label-selected")}
        style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)` }}>{label}</div>
    </EdgeLabelRenderer>}
  </>;
});

export const nodeTypes = { graph: GraphNodeCard };
export const edgeTypes = { relationship: RelationshipEdge };
