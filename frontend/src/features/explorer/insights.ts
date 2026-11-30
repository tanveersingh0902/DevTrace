import type { CircularDependencyResponse, GraphEdge, GraphNode, GraphSummary } from "../../lib/contracts";
import { fixed, nodeKindLabel, safeText } from "./labels";

/**
 * Deterministic, explainable observations computed from data the API already returned. They are not AI-generated and
 * never speculate: each one states the numbers it is based on. DevTrace has no AI backend (see docs/ui-ux/AURA_3_9.md).
 */
export type Severity = "high" | "medium" | "info";
export type Insight = { id: string; severity: Severity; title: string; detail: string; nodeIds?: string[]; cycleIndex?: number };

const plural = (count: number, word: string) => count + " " + word + (count === 1 ? "" : "s");

/** Observations about one node, relative to the run's averages. */
export function nodeInsights(node: GraphNode, summary: GraphSummary | undefined, cycles: CircularDependencyResponse | undefined): Insight[] {
  const out: Insight[] = [];
  const m = summary?.metrics;
  if (node.kind === "unresolved") out.push({ id: "unresolved", severity: "medium", title: "Unresolved reference",
    detail: "No single file in the snapshot matches this import specifier. Check the candidates below or the import path." });
  if (node.kind === "external") out.push({ id: "external", severity: "info", title: "External package",
    detail: "A dependency outside the snapshot. Its own imports are not analyzed." });
  if (m && m.avg_fan_in > 0 && node.fan_in >= Math.max(3, m.avg_fan_in * 3))
    out.push({ id: "fan-in", severity: node.fan_in >= m.max_fan_in && m.max_fan_in > 0 ? "high" : "medium", title: "Widely depended on",
      detail: plural(node.fan_in, "incoming relationship") + ", " + fixed(node.fan_in / m.avg_fan_in, 1) + "× the run average of " +
        fixed(m.avg_fan_in) + ". Changes here reach many dependents." });
  if (m && m.avg_fan_out > 0 && node.fan_out >= Math.max(3, m.avg_fan_out * 3))
    out.push({ id: "fan-out", severity: "medium", title: "Depends on many modules",
      detail: plural(node.fan_out, "outgoing relationship") + ", " + fixed(node.fan_out / m.avg_fan_out, 1) + "× the run average of " +
        fixed(m.avg_fan_out) + "." });
  const total = node.fan_in + node.fan_out;
  if ((node.kind === "file" || node.kind === "module") && total >= 2) {
    const instability = node.fan_out / total;
    out.push({ id: "instability", severity: "info", title: "Instability " + fixed(instability),
      detail: instability >= 0.8 ? "Mostly depends on others (Ce/(Ca+Ce)); usually safe to change." :
        instability <= 0.2 ? "Mostly depended upon; changes ripple outward, so keep its interface stable." :
        "Balanced between dependents and dependencies." });
  }
  const index = cycles?.cycles.findIndex(cycle => cycle.nodes.some(member => member.node_id === node.id || member.path === node.path));
  if (cycles && index !== undefined && index >= 0)
    out.push({ id: "cycle", severity: "high", title: "Part of a circular dependency",
      detail: "Shares a strongly connected group of " + plural(cycles.cycles[index].size, "member") + ".", cycleIndex: index });
  return out;
}

/** Run-level findings for the analysis panel, ordered by severity. */
export function runFindings(summary: GraphSummary | undefined, cycles: CircularDependencyResponse | undefined,
  view: { nodes: GraphNode[]; edges: GraphEdge[]; truncated?: boolean }): Insight[] {
  const out: Insight[] = [];
  cycles?.cycles.forEach((cycle, index) => out.push({ id: "cycle-" + index, severity: "high", cycleIndex: index,
    title: "Circular dependency · " + plural(cycle.size, "member"),
    detail: cycle.nodes.slice(0, 4).map(node => safeText(node.path || node.label, 80)).join(" → ") + (cycle.nodes.length > 4 ? " → …" : ""),
    nodeIds: cycle.nodes.map(node => node.node_id) }));
  if (summary && summary.unresolved_count > 0) {
    const visible = view.nodes.filter(node => node.kind === "unresolved");
    out.push({ id: "unresolved", severity: "medium", title: plural(summary.unresolved_count, "unresolved reference"),
      detail: "Import specifiers the resolver could not match to one file." + (visible.length ? " " + visible.length + " in the current view." : ""),
      nodeIds: visible.map(node => node.id) });
  }
  const coupled = summary?.metrics?.coupling.top_coupled_nodes.filter(node => node.afferent_coupling + node.efferent_coupling >= 4 &&
    node.instability <= 0.2) ?? [];
  if (coupled.length) out.push({ id: "stable-core", severity: "info", title: plural(coupled.length, "highly depended-on file"),
    detail: "Low instability (≤ 0.20) with several dependents: " + coupled.slice(0, 3).map(node => safeText(node.path, 60)).join(", ") + ".",
    nodeIds: coupled.map(node => node.node_id) });
  const m = summary?.metrics;
  if (m && m.value_edges + m.type_only_edges > 0 && m.type_only_edges / (m.value_edges + m.type_only_edges) >= 0.25)
    out.push({ id: "type-only", severity: "info", title: Math.round(m.type_only_edges / (m.value_edges + m.type_only_edges) * 100) + "% type-only relationships",
      detail: plural(m.type_only_edges, "relationship") + " are erased at compile time. Hide them to see runtime-relevant structure." });
  if (summary?.truncated) out.push({ id: "truncated", severity: "medium", title: "Graph construction reached its limits",
    detail: "Some nodes or relationships were not recorded, so totals are lower bounds." });
  if (view.truncated) out.push({ id: "view-truncated", severity: "info", title: "Bounded view",
    detail: "The current view shows " + view.nodes.length + " " + (view.nodes.length === 1 ? "node" : "nodes") + ". Narrow the filters or focus on a node to see more." });
  const order: Record<Severity, number> = { high: 0, medium: 1, info: 2 };
  return out.sort((a, b) => order[a.severity] - order[b.severity]);
}

export const kindSummary = (node: GraphNode) => nodeKindLabel[node.kind];
