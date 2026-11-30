import { useMemo, useState } from "react";
import { BarChart3, FileCode2, Package, Waypoints } from "lucide-react";
import { BorderBeam } from "@/components/brand/BrandEffects";
import { cn } from "@/lib/cn";

/*
 * Interactive product preview for the landing page. A lightweight SVG rendition of the explorer (no React Flow, so the
 * landing stays fast). The graph is DevTrace's own frontend: these files and import relationships exist in
 * frontend/src. It is illustrative, not a live analysis, and says so on screen.
 */
type PreviewNode = { id: string; label: string; path: string; x: number; y: number; kind: "file" | "external" };
const NODES: PreviewNode[] = [
  { id: "main", label: "main.tsx", path: "src/main.tsx", x: 70, y: 150, kind: "file" },
  { id: "routes", label: "AppRoutes.tsx", path: "src/app/AppRoutes.tsx", x: 230, y: 150, kind: "file" },
  { id: "auth", label: "useAuth.ts", path: "src/features/auth/useAuth.ts", x: 400, y: 70, kind: "file" },
  { id: "project", label: "ProjectPage.tsx", path: "src/features/projects/ProjectPage.tsx", x: 400, y: 230, kind: "file" },
  { id: "explorer", label: "ExplorerPage.tsx", path: "src/features/explorer/ExplorerPage.tsx", x: 570, y: 230, kind: "file" },
  { id: "flow", label: "FlowWorkspace.tsx", path: "src/features/explorer/FlowWorkspace.tsx", x: 740, y: 230, kind: "file" },
  { id: "client", label: "api-client.ts", path: "src/lib/api-client.ts", x: 910, y: 70, kind: "file" },
  { id: "xyflow", label: "@xyflow/react", path: "@xyflow/react", x: 910, y: 230, kind: "external" },
  { id: "axios", label: "axios", path: "axios", x: 1075, y: 150, kind: "external" }
];
// Direct imports only, as they appear in the source.
const EDGES: [string, string][] = [["main", "routes"], ["routes", "auth"], ["routes", "project"], ["auth", "client"], ["project", "explorer"],
  ["explorer", "flow"], ["flow", "client"], ["flow", "xyflow"], ["client", "axios"]];

const byId = new Map(NODES.map(node => [node.id, node]));
const W = 160, H = 44;

export function ProductPreview() {
  const [active, setActive] = useState<string>("explorer");
  const [tab, setTab] = useState<"graph" | "metrics">("graph");
  const related = useMemo(() => {
    const nodes = new Set([active]), edges = new Set<number>();
    EDGES.forEach(([a, b], i) => { if (a === active || b === active) { nodes.add(a); nodes.add(b); edges.add(i); } });
    return { nodes, edges };
  }, [active]);
  const node = byId.get(active)!;
  const fanIn = EDGES.filter(([, b]) => b === active).length, fanOut = EDGES.filter(([a]) => a === active).length;
  const maxFanIn = Math.max(...NODES.map(n => EDGES.filter(([, b]) => b === n.id).length));

  return <div className="beam-host relative rounded-xl border border-border-strong bg-surface-1 shadow-lg">
    <BorderBeam/>
    <div className="flex h-10 items-center gap-3 border-b border-border px-4">
      <span aria-hidden className="flex gap-1.5">{[0, 1, 2].map(i => <span key={i} className="size-2.5 rounded-full bg-surface-3"/>)}</span>
      <div role="tablist" aria-label="Preview view" className="ml-2 flex gap-1">
        {([["graph", "Dependencies", Waypoints], ["metrics", "Metrics", BarChart3]] as const).map(([value, label, Icon]) =>
          <button key={value} type="button" role="tab" aria-selected={tab === value} onClick={() => setTab(value)}
            className={cn("relative flex h-7 items-center gap-1.5 rounded-sm px-2.5 text-small font-medium transition-colors duration-fast",
              tab === value ? "bg-surface-3 text-fg" : "text-fg-muted hover:text-fg")}>
            <Icon className="size-3.5" aria-hidden/>{label}</button>)}
      </div>
      <span className="ml-auto hidden font-mono text-caption text-fg-subtle sm:inline">devtrace / frontend</span>
    </div>
    <div className="grid lg:grid-cols-[minmax(0,1fr)_15rem]">
      <div className="relative min-h-72 overflow-hidden border-b border-border bg-canvas lg:border-b-0 lg:border-r">
        <div aria-hidden className="absolute inset-0 bg-[radial-gradient(rgb(var(--dt-graph-dot))_1px,transparent_1px)] [background-size:20px_20px] opacity-70"/>
        {tab === "graph" ? <svg viewBox="-12 0 1184 300" className="relative h-full min-h-72 w-full" role="group" aria-label="Dependency graph preview">
          <defs><marker id="preview-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M0,0 L10,5 L0,10 z" className="fill-graph-edge"/></marker></defs>
          {EDGES.map(([a, b], i) => {
            const s = byId.get(a)!, t = byId.get(b)!;
            const x1 = s.x + W / 2, y1 = s.y, x2 = t.x - W / 2, y2 = t.y;
            const on = related.edges.has(i);
            return <path key={i} d={`M ${x1} ${y1} C ${x1 + 50} ${y1}, ${x2 - 50} ${y2}, ${x2} ${y2}`} fill="none" markerEnd="url(#preview-arrow)"
              className={cn("transition-[opacity,stroke-width] duration-base", on ? "stroke-highlight opacity-100" : "stroke-graph-edge opacity-50")}
              strokeWidth={on ? 2.2 : 1.4} strokeDasharray={t.kind === "external" ? "6 4" : undefined}/>;
          })}
          {NODES.map(n => {
            const on = related.nodes.has(n.id), current = n.id === active;
            return <g key={n.id} transform={`translate(${n.x - W / 2} ${n.y - H / 2})`} className="cursor-pointer" role="button" tabIndex={0}
              aria-label={(n.kind === "external" ? "Package " : "File ") + n.label} aria-pressed={current}
              onClick={() => setActive(n.id)} onMouseEnter={() => setActive(n.id)} onFocus={() => setActive(n.id)}
              onKeyDown={event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setActive(n.id); } }}>
              <rect width={W} height={H} rx={8} className={cn("fill-surface-1 transition-[stroke,opacity] duration-base", current ? "stroke-highlight" : "stroke-border-strong",
                !on && "opacity-50")} strokeWidth={current ? 2 : 1}/>
              <rect width={3} height={H - 12} x={0} y={6} rx={1.5} className={n.kind === "external" ? "fill-graph-external" : "fill-graph-file"}/>
              <text x={14} y={27} className={cn("fill-fg font-mono text-[13px]", !on && "opacity-60")}>{n.label}</text>
            </g>;
          })}
        </svg> : <div className="relative grid min-h-72 grid-cols-2 content-center gap-3 p-6 sm:grid-cols-4">
          {[["Nodes", NODES.length], ["Relationships", EDGES.length], ["External", NODES.filter(n => n.kind === "external").length], ["Max fan-in", maxFanIn]].map(([label, value]) =>
            <div key={label} className="rounded-md border border-border bg-surface-1/90 px-3 py-3"><p className="text-caption text-fg-subtle">{label}</p>
              <p className="font-mono text-h3 tabular-nums text-fg">{value}</p></div>)}
          <p className="col-span-full text-small text-fg-muted">The explorer computes fan-in, fan-out, coupling, instability and circular dependencies for every run.</p>
        </div>}
      </div>
      <div className="space-y-3 p-4" aria-live="polite">
        <p className="font-mono text-overline uppercase text-brand-fg">{node.kind === "external" ? "External package" : "File"}</p>
        <p className="flex items-center gap-2 text-body-strong text-fg">
          {node.kind === "external" ? <Package className="size-4 text-graph-external" aria-hidden/> : <FileCode2 className="size-4 text-graph-file" aria-hidden/>}
          {node.label}</p>
        <p className="break-all font-mono text-caption text-fg-subtle">{node.path}</p>
        <dl className="grid grid-cols-2 gap-2">
          <div className="rounded-md border border-border bg-canvas/60 px-2.5 py-2"><dt className="text-caption text-fg-subtle">Fan-in</dt><dd className="m-0 font-mono text-body-lg text-fg">{fanIn}</dd></div>
          <div className="rounded-md border border-border bg-canvas/60 px-2.5 py-2"><dt className="text-caption text-fg-subtle">Fan-out</dt><dd className="m-0 font-mono text-body-lg text-fg">{fanOut}</dd></div>
        </dl>
        <p className="text-caption text-fg-subtle">Hover, tap or Tab through the nodes. Illustrative preview of DevTrace's own frontend imports, not a live analysis.</p>
      </div>
    </div>
  </div>;
}
