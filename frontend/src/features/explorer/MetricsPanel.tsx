import { memo } from "react";
import { RefreshCcw } from "lucide-react";
import { Button } from "../../components/Button";
import type { CircularDependencyResponse, GraphCycle, GraphSummary } from "../../lib/contracts";
import { fixed, safeText } from "./labels";

function Stat({ label, value }: { label: string; value: string | number }) {
  return <div className="stat"><dt>{label}</dt><dd>{value}</dd></div>;
}

function Counts({ title, values }: { title: string; values: Record<string, number> | undefined }) {
  const entries = Object.entries(values ?? {}).sort(([, a], [, b]) => b - a);
  if (!entries.length) return null;
  return <div className="inspector-section"><h4>{title}</h4>
    <dl className="count-list">{entries.map(([key, count]) => <div key={key}><dt>{safeText(key, 40)}</dt><dd>{count}</dd></div>)}</dl></div>;
}

export const MetricsPanel = memo(function MetricsPanel({ summary, cycles, cyclesError, reloadCycles, activeCycle,
  onHighlightCycle, onFocusCycle, onPickNode }: {
  summary: GraphSummary; cycles?: CircularDependencyResponse; cyclesError?: string; reloadCycles: () => void;
  activeCycle?: number; onHighlightCycle: (index: number | undefined) => void; onFocusCycle: (cycle: GraphCycle) => void;
  onPickNode: (id: string) => void
}) {
  const m = summary.metrics;
  return <div className="space-y-4" aria-label="Graph metrics">
    <dl className="stat-grid">
      <Stat label="Nodes" value={summary.node_count}/><Stat label="Edges" value={summary.edge_count}/>
      <Stat label="Files" value={summary.file_count}/><Stat label="Symbols" value={summary.symbol_count}/>
      <Stat label="External" value={summary.external_count}/><Stat label="Unresolved" value={summary.unresolved_count}/>
    </dl>
    {summary.truncated && <p className="notice-warn">Graph construction reached the server's size limits. Some nodes or
      relationships were not recorded, so totals are lower bounds.</p>}
    {m && <>
      <dl className="stat-grid">
        <Stat label="Avg fan-in" value={fixed(m.avg_fan_in)}/><Stat label="Avg fan-out" value={fixed(m.avg_fan_out)}/>
        <Stat label="Max fan-in" value={m.max_fan_in}/><Stat label="Max fan-out" value={m.max_fan_out}/>
        <Stat label="Components" value={m.connected_components}/><Stat label="Density" value={fixed(m.density, 4)}/>
        <Stat label="Value edges" value={m.value_edges}/><Stat label="Type-only edges" value={m.type_only_edges}/>
      </dl>
      <div className="inspector-section"><h4>Coupling</h4>
        <dl className="stat-grid">
          <Stat label="Internal links" value={m.coupling.internal_module_links}/>
          <Stat label="External links" value={m.coupling.external_package_links}/>
          <Stat label="Avg instability" value={fixed(m.coupling.avg_instability)}/>
          <Stat label="Dependency density" value={fixed(m.dependency_density, 4)}/>
        </dl>
        {m.coupling.top_coupled_nodes.length > 0 && <table className="metric-table">
          <caption className="sr-only">Most coupled files</caption>
          <thead><tr><th scope="col">File</th><th scope="col" title="Afferent coupling">Ca</th>
            <th scope="col" title="Efferent coupling">Ce</th><th scope="col" title="Instability Ce/(Ca+Ce)">I</th></tr></thead>
          <tbody>{m.coupling.top_coupled_nodes.slice(0, 10).map(node => <tr key={node.node_id}>
            <td><button type="button" className="text-link truncate text-left" onClick={() => onPickNode(node.node_id)}
              title={safeText(node.path, 1000)}>{safeText(node.path, 80)}</button></td>
            <td>{node.afferent_coupling}</td><td>{node.efferent_coupling}</td><td>{fixed(node.instability)}</td></tr>)}</tbody>
        </table>}
      </div>
      <Counts title="Nodes by kind" values={m.node_counts_by_kind}/>
      <Counts title="Relationships by kind" values={m.edge_counts_by_kind}/>
      <Counts title="Resolution outcomes" values={m.resolution_counts}/>
    </>}
    <div className="inspector-section" aria-label="Circular dependencies">
      <h4>Circular dependencies</h4>
      <p className="muted text-xs">Strongly connected file and module groups in the static dependency graph.</p>
      {cyclesError ? <div><p role="alert">{cyclesError}</p>
        <Button variant="ghost" onClick={reloadCycles}><RefreshCcw size={14}/>Retry</Button></div> :
        !cycles ? <p className="muted text-sm">Loading cycles…</p> : !cycles.cycles.length ?
        <p className="text-sm text-emerald-300">No circular dependencies detected.</p> : <>
          <p className="text-sm text-rose-300">{cycles.count} cycle{cycles.count === 1 ? "" : "s"} detected
            {cycles.truncated && " · " + cycles.cycles.length + " reported (server report limit)"}</p>
          <ul className="space-y-2">{cycles.cycles.map((cycle, index) => <li key={index} className="cycle-row">
            <p className="text-sm">{cycle.size} participants · {cycle.edges.length} edges</p>
            <ul className="inspector-list">{cycle.nodes.slice(0, 8).map(node => <li key={node.node_id} className="truncate font-mono">
              {safeText(node.path || node.label, 160)}</li>)}</ul>
            {cycle.nodes.length > 8 && <p className="muted text-xs">and {cycle.nodes.length - 8} more</p>}
            <div className="actions mt-1">
              <Button variant={activeCycle === index ? "primary" : "secondary"} aria-pressed={activeCycle === index}
                onClick={() => onHighlightCycle(activeCycle === index ? undefined : index)}>
                {activeCycle === index ? "Clear highlight" : "Highlight"}</Button>
              <Button variant="ghost" onClick={() => onFocusCycle(cycle)}>Focus cycle</Button>
            </div>
          </li>)}</ul></>}
    </div>
  </div>;
});
