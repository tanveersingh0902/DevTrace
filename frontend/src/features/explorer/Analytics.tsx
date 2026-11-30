import { useMemo, useState } from "react";
import { Table2, BarChart3 } from "lucide-react";
import type { GraphNode, GraphSummary } from "../../lib/contracts";
import { edgeKindLabel, fixed, nodeKindLabel, resolutionLabel, safeText } from "./labels";

/*
 * Run analytics (AURA 6, design-system/patterns/analytics.md). Dependency-free HTML bars (Phase 9.3 replaced Recharts,
 * a 118 kB gzip chunk, for three simple bar charts). Every chart has a table equivalent (toggle), single-series charts
 * use --dt-chart-1, the one two-series chart uses chart-1/chart-2 with a legend, grid and axes stay recessive, values
 * use text tokens, and every bar row has a hover/focus tooltip. Values come only from the graph summary and the view.
 */

type Row = { label: string; value: number; title?: string };
type Series = { name: string; color: string };
type Datum = { label: string; title?: string; values: number[] };

/** Upper bound rounded to 1, 2 or 5 x 10^n so gridlines land on readable integers. */
export function niceMax(max: number) {
  if (max <= 4) return Math.max(1, max);
  const step = 10 ** Math.floor(Math.log10(max));
  return [1, 2, 5, 10].map(m => m * step).find(v => v >= max)!;
}

const SINGLE = (unit: string): Series[] => [{ name: unit, color: "rgb(var(--dt-chart-1))" }];

function Tip({ datum, series }: { datum: Datum; series: Series[] }) {
  return <div role="presentation" className="pointer-events-none absolute right-0 top-0 z-10 rounded-md border border-border-strong bg-surface-2 px-2 py-1 text-caption shadow-md">
    <p className="max-w-56 truncate font-medium text-fg">{datum.title ?? datum.label}</p>
    {series.map((s, i) => <p key={s.name} className="flex items-center gap-1.5 text-fg-muted">
      <span className="size-2 rounded-full" style={{ background: s.color }}/>{s.name}: <span className="font-mono text-fg">{datum.values[i]}</span></p>)}
  </div>;
}

function Grid({ max, vertical = false }: { max: number; vertical?: boolean }) {
  return <div className="pointer-events-none absolute inset-0">{[0, 0.5, 1].map(f => <span key={f}
    className={vertical ? "absolute inset-x-0 border-t border-dashed border-chart-grid" : "absolute inset-y-0 border-l border-dashed border-chart-grid"}
    style={vertical ? { bottom: f * 100 + "%" } : { left: f * 100 + "%" }}>
    <span className={vertical ? "absolute -left-6 -translate-y-1/2 font-mono text-[11px] text-fg-subtle" : "absolute -bottom-4 -translate-x-1/2 font-mono text-[11px] text-fg-subtle"}>
      {Math.round(max * f)}</span></span>)}</div>;
}

/** Horizontal bars; with two series, bars are grouped per row with a 2 px gap. */
function HBars({ data, series }: { data: Datum[]; series: Series[] }) {
  const [hover, setHover] = useState<number>();
  const max = niceMax(Math.max(0, ...data.flatMap(d => d.values)));
  return <div className="relative flex h-full flex-col">
    {series.length > 1 && <div className="mb-1 flex gap-3 text-caption text-fg-muted">{series.map(s =>
      <span key={s.name} className="flex items-center gap-1.5"><span className="size-2 rounded-full" style={{ background: s.color }}/>{s.name}</span>)}</div>}
    <div className="relative flex min-h-0 flex-1 gap-2 pb-4">
      <div className="flex w-28 shrink-0 flex-col justify-around">{data.map(d =>
        <span key={d.label} className="truncate text-right text-[12px] text-fg-subtle" title={d.title}>{d.label}</span>)}</div>
      <div className="relative flex flex-1 flex-col justify-around">
        <Grid max={max}/>
        {data.map((d, i) => <div key={d.label} className="relative flex min-h-0 flex-1 flex-col justify-center gap-[2px] rounded-sm hover:bg-surface-3/60"
          onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(undefined)}>
          {d.values.map((v, j) => <span key={j} data-chart-bar className="block rounded-r-[4px]"
            style={{ width: (v / max) * 100 + "%", minWidth: v ? 2 : 0, height: series.length > 1 ? 8 : 14, background: series[j].color }}/>)}
          {hover === i && <Tip datum={d} series={series}/>}
        </div>)}
      </div>
    </div>
  </div>;
}

/** Vertical histogram bars anchored to the baseline. */
function VBars({ data, unit, prefix }: { data: Row[]; unit: string; prefix: string }) {
  const [hover, setHover] = useState<number>();
  const max = niceMax(Math.max(0, ...data.map(d => d.value)));
  return <div className="relative ml-7 flex h-full flex-col pb-5">
    <div className="relative flex min-h-0 flex-1 items-end gap-[2px]">
      <Grid max={max} vertical/>
      {data.map((d, i) => <div key={d.label} className="relative flex h-full flex-1 items-end justify-center hover:bg-surface-3/60"
        onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(undefined)}>
        <span data-chart-bar className="block w-full max-w-7 rounded-t-[4px] bg-chart-1" style={{ height: (d.value / max) * 100 + "%", minHeight: d.value ? 2 : 0 }}/>
        <span className="absolute -bottom-5 font-mono text-[11px] text-fg-subtle">{d.label}</span>
        {hover === i && <Tip datum={{ label: prefix + d.label, values: [d.value] }} series={SINGLE(unit)}/>}
      </div>)}
    </div>
  </div>;
}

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
  return <HBars data={rows.map(r => ({ label: r.label, title: r.title, values: [r.value] }))} series={SINGLE(unit)}/>;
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
  return <div className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3" aria-label="Graph analytics">
    <ChartCard title="Nodes by kind" description="Whole graph" columns={["Kind", "Nodes"]} rows={kinds.map(row => [row.label, row.value])}>
      <KindBars rows={kinds} unit="Nodes"/></ChartCard>
    <ChartCard title="Relationships by kind" description="Whole graph" columns={["Kind", "Relationships"]} rows={relations.map(row => [row.label, row.value])}>
      <KindBars rows={relations} unit="Relationships"/></ChartCard>
    {resolution.length > 0 && <ChartCard title="Resolution outcomes" description="How import specifiers resolved" columns={["Outcome", "Count"]}
      rows={resolution.map(row => [row.label, row.value])}><KindBars rows={resolution} unit="Specifiers"/></ChartCard>}
    <ChartCard title="Fan-in distribution" description={"Nodes in the current view (" + nodes.length + ")"} columns={["Incoming", "Nodes"]}
      rows={fanIn.map(row => [row.label, row.value])}>
      <VBars data={fanIn} unit="Nodes" prefix="Fan-in "/>
    </ChartCard>
    {coupled.length > 0 && <ChartCard title="Most coupled files" description="Afferent (Ca) and efferent (Ce) coupling" columns={["File", "Ca", "Ce", "I"]}
      rows={coupled.map(row => [row.title, row.Ca, row.Ce, fixed(row.I)])}>
      <HBars data={coupled.map(row => ({ label: row.label, title: row.title, values: [row.Ca, row.Ce] }))}
        series={[{ name: "Ca (dependents)", color: "rgb(var(--dt-chart-1))" }, { name: "Ce (dependencies)", color: "rgb(var(--dt-chart-2))" }]}/>
    </ChartCard>}
  </div>;
}
