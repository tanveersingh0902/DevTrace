import { useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Table2, BarChart3 } from "lucide-react";
import type { GraphNode, GraphSummary } from "../../lib/contracts";
import { prefersReducedMotion } from "@/lib/theme";
import { edgeKindLabel, fixed, nodeKindLabel, resolutionLabel, safeText } from "./labels";

/*
 * Run analytics (AURA 6, design-system/patterns/analytics.md). Recharts loads in this lazy chunk only. Every chart has
 * a table equivalent (toggle), single-series charts use --dt-chart-1, the one two-series chart uses chart-1/chart-2
 * with a legend, axes and grid stay recessive, and values come only from the graph summary and the current view.
 */

type Row = { label: string; value: number; title?: string };

const axisTick = { fill: "rgb(var(--dt-fg-subtle))", fontSize: 12, fontFamily: "var(--dt-font-mono)" };
const tooltipStyle = {
  contentStyle: { background: "rgb(var(--dt-bg-surface-2))", border: "1px solid rgb(var(--dt-border-strong))", borderRadius: 8,
    color: "rgb(var(--dt-fg))", fontSize: 13, boxShadow: "var(--dt-shadow-md)" },
  labelStyle: { color: "rgb(var(--dt-fg))", fontWeight: 500 },
  itemStyle: { color: "rgb(var(--dt-fg-muted))" },
  cursor: { fill: "rgb(var(--dt-bg-surface-3) / 0.6)" }
};

function ChartCard({ title, description, rows, columns, children }: {
  title: string; description: string; rows: (string | number)[][]; columns: string[]; children: React.ReactNode;
}) {
  const [table, setTable] = useState(false);
  return <figure className="min-w-0 rounded-lg border border-border bg-canvas/40 p-3">
    <figcaption className="mb-2 flex items-start justify-between gap-2">
      <span className="min-w-0"><span className="block text-body-strong text-fg">{title}</span>
        <span className="block text-caption text-fg-subtle">{description}</span></span>
      <button type="button" onClick={() => setTable(!table)} aria-pressed={table} aria-label={(table ? "Show chart for " : "Show table for ") + title}
        className="grid size-7 shrink-0 place-items-center rounded-sm text-fg-subtle hover:bg-surface-3 hover:text-fg">
        {table ? <BarChart3 className="size-4" aria-hidden/> : <Table2 className="size-4" aria-hidden/>}</button>
    </figcaption>
    {table ? <table className="metric-table mt-0">
      <thead><tr>{columns.map(column => <th key={column} scope="col">{column}</th>)}</tr></thead>
      <tbody>{rows.map((row, i) => <tr key={i}>{row.map((cell, j) => <td key={j} className={j ? "" : "font-sans"}>{cell}</td>)}</tr>)}</tbody>
    </table> : <div aria-hidden className="h-44">{children}</div>}
    {!table && <p className="sr-only">Chart. Use the table toggle for the values.</p>}
  </figure>;
}

function KindBars({ rows, unit }: { rows: Row[]; unit: string }) {
  const animate = !prefersReducedMotion();
  return <ResponsiveContainer width="100%" height="100%">
    <BarChart data={rows} layout="vertical" margin={{ top: 0, right: 12, bottom: 0, left: 4 }} barCategoryGap={6}>
      <CartesianGrid horizontal={false} stroke="rgb(var(--dt-chart-grid))" strokeDasharray="2 4"/>
      <XAxis type="number" allowDecimals={false} tick={axisTick} axisLine={false} tickLine={false}/>
      <YAxis type="category" dataKey="label" width={112} tick={{ ...axisTick, fontFamily: "var(--dt-font-sans)" }} axisLine={false} tickLine={false}/>
      <Tooltip {...tooltipStyle} formatter={value => [String(value), unit]}/>
      <Bar dataKey="value" name={unit} fill="rgb(var(--dt-chart-1))" radius={[0, 4, 4, 0]} maxBarSize={18} isAnimationActive={animate}/>
    </BarChart>
  </ResponsiveContainer>;
}

const entries = (values: Record<string, number> | undefined, label: (key: string) => string): Row[] =>
  Object.entries(values ?? {}).sort(([, a], [, b]) => b - a).map(([key, value]) => ({ label: label(key), value }));

/** Fan-in distribution of the nodes currently on the canvas (bucketed), so the chart always matches the view. */
function distribution(nodes: GraphNode[]): Row[] {
  const buckets = [{ label: "0", max: 0 }, { label: "1", max: 1 }, { label: "2–3", max: 3 }, { label: "4–7", max: 7 }, { label: "8–15", max: 15 },
    { label: "16+", max: Infinity }];
  const counts = buckets.map(bucket => ({ label: bucket.label, value: 0 }));
  for (const node of nodes) counts[buckets.findIndex(bucket => node.fan_in <= bucket.max)].value++;
  return counts;
}

export default function Analytics({ summary, nodes }: { summary: GraphSummary; nodes: GraphNode[] }) {
  const m = summary.metrics;
  const kinds = useMemo(() => entries(m?.node_counts_by_kind, key => nodeKindLabel[key as keyof typeof nodeKindLabel] ?? safeText(key, 30)), [m]);
  const relations = useMemo(() => entries(m?.edge_counts_by_kind, key => edgeKindLabel[key as keyof typeof edgeKindLabel] ?? safeText(key, 30)), [m]);
  const resolution = useMemo(() => entries(m?.resolution_counts, key => resolutionLabel[key as keyof typeof resolutionLabel] ?? safeText(key, 30)), [m]);
  const fanIn = useMemo(() => distribution(nodes), [nodes]);
  const coupled = (m?.coupling.top_coupled_nodes ?? []).slice(0, 8).map(node => ({
    label: safeText(node.path.split("/").at(-1) ?? node.path, 28), title: safeText(node.path, 300),
    Ca: node.afferent_coupling, Ce: node.efferent_coupling, I: node.instability }));
  if (!m) return <p className="text-small text-fg-muted">Metrics are not available for this graph version.</p>;
  const animate = !prefersReducedMotion();
  return <div className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3" aria-label="Graph analytics">
    <ChartCard title="Nodes by kind" description="Whole graph" columns={["Kind", "Nodes"]} rows={kinds.map(row => [row.label, row.value])}>
      <KindBars rows={kinds} unit="Nodes"/></ChartCard>
    <ChartCard title="Relationships by kind" description="Whole graph" columns={["Kind", "Relationships"]} rows={relations.map(row => [row.label, row.value])}>
      <KindBars rows={relations} unit="Relationships"/></ChartCard>
    {resolution.length > 0 && <ChartCard title="Resolution outcomes" description="How import specifiers resolved" columns={["Outcome", "Count"]}
      rows={resolution.map(row => [row.label, row.value])}><KindBars rows={resolution} unit="Specifiers"/></ChartCard>}
    <ChartCard title="Fan-in distribution" description={"Nodes in the current view (" + nodes.length + ")"} columns={["Incoming", "Nodes"]}
      rows={fanIn.map(row => [row.label, row.value])}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={fanIn} margin={{ top: 4, right: 8, bottom: 0, left: -16 }} barCategoryGap={4}>
          <CartesianGrid vertical={false} stroke="rgb(var(--dt-chart-grid))" strokeDasharray="2 4"/>
          <XAxis dataKey="label" tick={axisTick} axisLine={false} tickLine={false}/>
          <YAxis allowDecimals={false} tick={axisTick} axisLine={false} tickLine={false}/>
          <Tooltip {...tooltipStyle} labelFormatter={label => "Fan-in " + label} formatter={value => [String(value), "Nodes"]}/>
          <Bar dataKey="value" fill="rgb(var(--dt-chart-1))" radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={animate}/>
        </BarChart>
      </ResponsiveContainer>
    </ChartCard>
    {coupled.length > 0 && <ChartCard title="Most coupled files" description="Afferent (Ca) and efferent (Ce) coupling" columns={["File", "Ca", "Ce", "I"]}
      rows={coupled.map(row => [row.title, row.Ca, row.Ce, fixed(row.I)])}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={coupled} layout="vertical" margin={{ top: 0, right: 12, bottom: 0, left: 4 }} barGap={2} barCategoryGap={6}>
          <CartesianGrid horizontal={false} stroke="rgb(var(--dt-chart-grid))" strokeDasharray="2 4"/>
          <XAxis type="number" allowDecimals={false} tick={axisTick} axisLine={false} tickLine={false}/>
          <YAxis type="category" dataKey="label" width={112} tick={axisTick} axisLine={false} tickLine={false}/>
          <Tooltip {...tooltipStyle} labelFormatter={(_, payload) => payload?.[0]?.payload?.title ?? ""}/>
          <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12, color: "rgb(var(--dt-fg-muted))" }}/>
          <Bar dataKey="Ca" name="Ca (dependents)" fill="rgb(var(--dt-chart-1))" radius={[0, 4, 4, 0]} maxBarSize={10} isAnimationActive={animate}/>
          <Bar dataKey="Ce" name="Ce (dependencies)" fill="rgb(var(--dt-chart-2))" radius={[0, 4, 4, 0]} maxBarSize={10} isAnimationActive={animate}/>
        </BarChart>
      </ResponsiveContainer>
    </ChartCard>}
  </div>;
}
