import dagre from "@dagrejs/dagre";
import type { GraphEdge, GraphNode } from "../../lib/contracts";

export const NODE_WIDTH = 230;
export const NODE_HEIGHT = 64;
export type LayoutDirection = "LR" | "TB";
export type Position = { x: number; y: number };

/** A key that changes only when the visible topology changes, so selection never triggers a relayout. */
export function topologyKey(nodes: GraphNode[], edges: GraphEdge[], direction: LayoutDirection) {
  return direction + "|" + nodes.map(n => n.id).join(",") + "|" + edges.map(e => e.source + ">" + e.target).join(",");
}

/**
 * Layered layout with dagre. Parallel edges between one pair only add one layout constraint, so
 * multiplicity does not distort ranks. Edges whose endpoint is not visible are ignored.
 */
export function layoutGraph(nodes: Pick<GraphNode, "id">[], edges: Pick<GraphEdge, "source" | "target">[], direction: LayoutDirection): Map<string, Position> {
  const graph = new dagre.graphlib.Graph({ multigraph: false });
  graph.setGraph({ rankdir: direction, nodesep: 28, ranksep: 90, marginx: 20, marginy: 20 });
  graph.setDefaultEdgeLabel(() => ({}));
  for (const node of nodes) graph.setNode(node.id, { width: NODE_WIDTH, height: NODE_HEIGHT });
  for (const edge of edges) {
    if (edge.source !== edge.target && graph.hasNode(edge.source) && graph.hasNode(edge.target) &&
      !graph.hasEdge(edge.source, edge.target)) graph.setEdge(edge.source, edge.target);
  }
  dagre.layout(graph);
  const positions = new Map<string, Position>();
  for (const node of nodes) {
    const placed = graph.node(node.id);
    positions.set(node.id, { x: (placed?.x ?? 0) - NODE_WIDTH / 2, y: (placed?.y ?? 0) - NODE_HEIGHT / 2 });
  }
  return positions;
}

/**
 * Index parallel and antiparallel edges per unordered endpoint pair so each renders as a distinct curve.
 * `sign` orients the offset against the pair's canonical direction so A→B and B→A separate too.
 */
export function parallelIndex(edges: GraphEdge[]) {
  const groups = new Map<string, GraphEdge[]>();
  for (const edge of edges) {
    const key = edge.source < edge.target ? edge.source + "|" + edge.target : edge.target + "|" + edge.source;
    const group = groups.get(key);
    if (group) group.push(edge); else groups.set(key, [edge]);
  }
  const result = new Map<string, { index: number; count: number; sign: 1 | -1; multiplicity: number }>();
  for (const group of groups.values()) {
    const forward = group.reduce((count, edge) => count + Number(edge.source <= edge.target), 0);
    group.forEach((edge, index) => {
      const multiplicity = edge.source <= edge.target ? forward : group.length - forward;
      result.set(edge.id, { index, count: group.length, sign: edge.source <= edge.target ? 1 : -1, multiplicity });
    });
  }
  return result;
}
