import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Background, BackgroundVariant, Controls, MarkerType, MiniMap, Panel, ReactFlow, ReactFlowProvider, useReactFlow,
  type EdgeChange, type NodeChange
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import {
  ArrowLeftRight, Copy, Crosshair, Expand, Eye, Maximize2, Minimize2, Rows3, Columns3, ScanSearch
} from "lucide-react";
import {
  ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuLabel, ContextMenuSeparator, ContextMenuShortcut, ContextMenuTrigger
} from "@/components/ui/context-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { notify } from "@/lib/notify";
import { useCommands } from "@/app/shell/context";
import { useHotkeys } from "@/lib/hotkeys";
import { prefersReducedMotion } from "@/lib/theme";
import type { GraphEdge, GraphNode, GraphNodeKind, GraphTraversalDirection } from "../../lib/contracts";
import { cn } from "../../lib/cn";
import { useTheme } from "../../lib/theme";
import {
  edgeTypes, kindColor, nodeTypes, type FlowEdge, type FlowNode
} from "./GraphElements";
import { edgeKindLabel, nodeKindLabel, safeText } from "./labels";
import { layoutGraph, parallelIndex, topologyKey, type LayoutDirection, type Position } from "./layout";

export type Highlight = { nodes: Set<string>; edges: Set<string> };

type Props = {
  nodes: GraphNode[];
  edges: GraphEdge[];
  selectedNode?: string;
  selectedEdge?: string;
  center?: string;
  cycle?: Highlight;
  onSelectNode: (id: string | undefined) => void;
  onSelectEdge: (id: string) => void;
  /** Focus the neighborhood of a node (double-click, context menu). */
  onFocusNode?: (id: string) => void;
  /** Add a node's neighbors to the view (context menu). */
  onExpandNode?: (id: string, direction: GraphTraversalDirection) => void;
};

type MenuTarget = { kind: "node"; node: GraphNode } | { kind: "edge"; edge: GraphEdge } | { kind: "pane" };

const legendNodes: GraphNodeKind[] = ["file", "module", "symbol", "external", "unresolved"];
const duration = (ms: number) => prefersReducedMotion() ? 0 : ms;

async function copy(text: string, what: string) {
  try { await navigator.clipboard.writeText(text); notify.success(what + " copied"); } catch { /* clipboard unavailable */ }
}

export function ToolButton({ label, onClick, pressed, children, shortcut }: {
  label: string; onClick: () => void; pressed?: boolean; children: React.ReactNode; shortcut?: string;
}) {
  return <Tooltip><TooltipTrigger asChild>
    <button type="button" className="graph-tool" onClick={onClick} aria-label={label} aria-pressed={pressed}
      aria-keyshortcuts={shortcut}>{children}</button>
  </TooltipTrigger><TooltipContent side="bottom">{label}{shortcut && <span className="ml-1.5 font-mono text-fg-subtle">{shortcut}</span>}</TooltipContent></Tooltip>;
}

function Canvas({ nodes, edges, selectedNode, selectedEdge, center, cycle, onSelectNode, onSelectEdge, onFocusNode, onExpandNode }: Props) {
  const { resolved: colorMode } = useTheme();
  const flow = useReactFlow();
  const frame = useRef<HTMLDivElement>(null);
  const [direction, setDirection] = useState<LayoutDirection>("LR");
  const [fullscreen, setFullscreen] = useState(false);
  const [dragged, setDragged] = useState<{ key: string; positions: Map<string, Position> }>();
  const [menu, setMenu] = useState<MenuTarget>({ kind: "pane" });

  // Layout depends only on topology. Selection, highlighting and cycle changes reuse these positions.
  const key = useMemo(() => topologyKey(nodes, edges, direction), [nodes, edges, direction]);
  const input = useMemo(() => ({
    nodes: nodes.map(({ id }) => ({ id })), edges: edges.map(({ source, target }) => ({ source, target })), direction
  }), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const background = input.nodes.length >= 200 && typeof Worker !== "undefined";
  const immediate = useMemo(() => background ? undefined : layoutGraph(input.nodes, input.edges, input.direction), [input, background]);
  const [placed, setPlaced] = useState<{ input: typeof input; positions: Map<string, Position> }>();
  useEffect(() => {
    if (!background) return;
    let worker: Worker | undefined;
    const fallback = () => {
      worker?.terminate();
      setPlaced({ input, positions: layoutGraph(input.nodes, input.edges, input.direction) });
    };
    try {
      worker = new Worker(new URL("./layout.worker.ts", import.meta.url), { type: "module" });
      worker.onmessage = event => setPlaced({ input, positions: event.data });
      worker.onerror = fallback;
      worker.postMessage(input);
    } catch { fallback(); }
    return () => worker?.terminate();
  }, [background, input]);
  const layout = immediate ?? (placed?.input === input ? placed.positions : undefined);
  const parallel = useMemo(() => parallelIndex(edges), [edges]);
  const overrides = dragged?.key === key ? dragged.positions : undefined;
  const nodeById = useMemo(() => new Map(nodes.map(node => [node.id, node])), [nodes]);

  const neighborhood = useMemo(() => {
    const active = new Set<string>(), activeEdges = new Set<string>();
    if (selectedNode) {
      active.add(selectedNode);
      for (const edge of edges) if (edge.source === selectedNode || edge.target === selectedNode) {
        activeEdges.add(edge.id); active.add(edge.source); active.add(edge.target);
      }
    } else if (selectedEdge) {
      const edge = edges.find(e => e.id === selectedEdge);
      if (edge) { activeEdges.add(edge.id); active.add(edge.source); active.add(edge.target); }
    }
    return { nodes: active, edges: activeEdges };
  }, [edges, selectedNode, selectedEdge]);
  const focusing = neighborhood.nodes.size > 0;

  const flowNodes = useMemo<FlowNode[]>(() => nodes.map(node => ({
    id: node.id, type: "graph", position: overrides?.get(node.id) ?? layout?.get(node.id) ?? { x: 0, y: 0 },
    selected: node.id === selectedNode,
    ariaLabel: nodeKindLabel[node.kind] + " " + safeText(node.label, 120),
    data: { node, center: node.id === center, cycle: !!cycle?.nodes.has(node.id), vertical: direction === "TB",
      highlighted: focusing && neighborhood.nodes.has(node.id), dimmed: focusing && !neighborhood.nodes.has(node.id) }
  })), [nodes, layout, overrides, selectedNode, center, cycle, focusing, neighborhood, direction]);

  const labels = useMemo(() => new Map(nodes.map(n => [n.id, safeText(n.label, 80)])), [nodes]);
  const flowEdges = useMemo<FlowEdge[]>(() => edges.map(edge => {
    const placement = parallel.get(edge.id) ?? { index: 0, count: 1, sign: 1 as const, multiplicity: 1 };
    const inCycle = !!cycle?.edges.has(edge.id);
    return {
      id: edge.id, source: edge.source, target: edge.target, type: "relationship", selected: edge.id === selectedEdge,
      ariaLabel: edgeKindLabel[edge.kind] + " from " + labels.get(edge.source) + " to " + labels.get(edge.target),
      markerEnd: { type: MarkerType.ArrowClosed, width: 16, height: 16,
        color: inCycle ? "rgb(var(--dt-graph-cycle))" : edge.resolution === "ambiguous" || edge.resolution === "unresolved" ? "rgb(var(--dt-graph-unresolved))" : "rgb(var(--dt-graph-edge))" },
      zIndex: inCycle || neighborhood.edges.has(edge.id) ? 1 : 0,
      data: { edge, ...placement, cycle: inCycle, highlighted: neighborhood.edges.has(edge.id),
        dimmed: focusing && !neighborhood.edges.has(edge.id) }
    };
  }), [edges, parallel, selectedEdge, cycle, neighborhood, focusing, labels]);

  const fit = useCallback(() => void flow.fitView({ padding: 0.15, duration: duration(200) }), [flow]);
  // Fit the view whenever the visible topology changes.
  useEffect(() => {
    const handle = requestAnimationFrame(fit);
    return () => cancelAnimationFrame(handle);
  }, [layout, fit]);

  // Bring a node chosen outside the canvas (search, tree, inspector) into view.
  useEffect(() => {
    if (!selectedNode) return;
    const position = overrides?.get(selectedNode) ?? layout?.get(selectedNode);
    if (position) void flow.setCenter(position.x + 115, position.y + 32, { zoom: Math.max(flow.getZoom(), 0.9), duration: duration(250) });
  }, [selectedNode, layout]); // eslint-disable-line react-hooks/exhaustive-deps

  const onNodesChange = useCallback((changes: NodeChange<FlowNode>[]) => {
    for (const change of changes) {
      if (change.type === "select" && change.selected) onSelectNode(change.id);
      if (change.type === "position" && change.position) {
        const { id, position } = change;
        setDragged(previous => {
          const positions = new Map(previous?.key === key ? previous.positions : undefined);
          positions.set(id, position);
          return { key, positions };
        });
      }
    }
  }, [key, onSelectNode]);
  const onEdgesChange = useCallback((changes: EdgeChange<FlowEdge>[]) => {
    for (const change of changes) if (change.type === "select" && change.selected) onSelectEdge(change.id);
  }, [onSelectEdge]);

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
    else setFullscreen(value => !value); // CSS fallback when the Fullscreen API is unavailable.
  }, []);
  const toggleDirection = useCallback(() => setDirection(d => d === "LR" ? "TB" : "LR"), []);

  // Single-key shortcuts while the canvas has focus (standards/interaction.md#keyboard-shortcuts).
  useHotkeys([
    { key: "f", handler: fit },
    { key: "f", shift: true, handler: toggleFullscreen },
    { key: "l", handler: toggleDirection },
    { key: "+", handler: () => void flow.zoomIn({ duration: duration(150) }) },
    { key: "=", handler: () => void flow.zoomIn({ duration: duration(150) }) },
    { key: "-", handler: () => void flow.zoomOut({ duration: duration(150) }) },
    { key: "Escape", when: () => (fullscreen && !document.fullscreenElement) || !!selectedNode || !!selectedEdge, handler: () => {
      if (fullscreen && !document.fullscreenElement) setFullscreen(false);
      else onSelectNode(undefined);
    } }
  ], frame);

  useCommands("graph-canvas", [
    { id: "fit", group: "Graph", label: "Fit graph to view", icon: ScanSearch, shortcut: ["F"], run: fit },
    { id: "layout", group: "Graph", label: direction === "LR" ? "Use top-to-bottom layout" : "Use left-to-right layout", icon: direction === "LR" ? Rows3 : Columns3,
      shortcut: ["L"], run: toggleDirection },
    { id: "fullscreen", group: "Graph", label: fullscreen ? "Exit fullscreen" : "Enter fullscreen", icon: Maximize2, shortcut: ["Shift", "F"], run: toggleFullscreen }
  ]);

  if (!layout) return <div className="graph-frame grid h-full place-items-center" role="status">Arranging graph…</div>;
  const target = menu;
  // Focusable so a click on the canvas moves focus here and the canvas shortcuts apply (they never fire elsewhere).
  return <div ref={frame} tabIndex={0} role="group" aria-label="Graph canvas. Press question mark for shortcuts." className={cn("graph-frame h-full", fullscreen && "graph-frame-fullscreen")}>
    <ContextMenu onOpenChange={open => { if (!open) setMenu({ kind: "pane" }); }}>
      <ContextMenuTrigger asChild>
        <div className="h-full w-full">
          <ReactFlow<FlowNode, FlowEdge> nodes={flowNodes} edges={flowEdges} nodeTypes={nodeTypes} edgeTypes={edgeTypes}
            onNodesChange={onNodesChange} onEdgesChange={onEdgesChange} onPaneClick={() => onSelectNode(undefined)}
            onNodeDoubleClick={onFocusNode ? (_, node) => onFocusNode(node.id) : undefined}
            onNodeContextMenu={(_, node) => { const graphNode = nodeById.get(node.id); if (graphNode) setMenu({ kind: "node", node: graphNode }); }}
            onEdgeContextMenu={(_, edge) => { const data = (edge as FlowEdge).data; if (data) setMenu({ kind: "edge", edge: data.edge }); }}
            onPaneContextMenu={() => setMenu({ kind: "pane" })}
            colorMode={colorMode} minZoom={0.05} maxZoom={2.5} fitView nodesConnectable={false} elementsSelectable zoomOnDoubleClick={!onFocusNode}
            deleteKeyCode={null} selectionKeyCode={null} multiSelectionKeyCode={null} proOptions={{ hideAttribution: true }}
            onlyRenderVisibleElements={nodes.length > 150} aria-label="Dependency graph canvas">
            <Background variant={BackgroundVariant.Dots} gap={24} size={1.2} color="rgb(var(--dt-graph-dot))"/>
            <Controls showInteractive={false} position="bottom-left"/>
            <MiniMap pannable zoomable ariaLabel="Graph minimap" position="bottom-right"
              nodeColor={node => kindColor[(node.data as FlowNode["data"]).node.kind]} maskColor="rgb(var(--dt-bg-canvas) / 0.7)"/>
            <Panel position="top-right" className="graph-toolbar">
              <ToolButton label="Fit graph to view" onClick={fit} shortcut="F"><ScanSearch size={16} aria-hidden/></ToolButton>
              <ToolButton label={direction === "LR" ? "Use top-to-bottom layout" : "Use left-to-right layout"} onClick={toggleDirection} shortcut="L">
                {direction === "LR" ? <Rows3 size={16} aria-hidden/> : <Columns3 size={16} aria-hidden/>}</ToolButton>
              <ToolButton label={fullscreen ? "Exit fullscreen" : "Enter fullscreen"} onClick={toggleFullscreen} pressed={fullscreen} shortcut="Shift+F">
                {fullscreen ? <Minimize2 size={16} aria-hidden/> : <Maximize2 size={16} aria-hidden/>}</ToolButton>
            </Panel>
            <Panel position="bottom-center" className="graph-legend" aria-label="Legend">
              <ul>{legendNodes.map(kind => <li key={kind}><span className="legend-dot" style={{ background: kindColor[kind] }}/>
                {nodeKindLabel[kind]}</li>)}</ul>
              <ul><li><span className="legend-line"/>Value import</li><li><span className="legend-line legend-dotted"/>Type-only</li>
                <li><span className="legend-line legend-dashed"/>Ambiguous / unresolved</li></ul>
            </Panel>
          </ReactFlow>
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent>
        {target.kind === "node" ? <>
          <ContextMenuLabel title={safeText(target.node.path, 1000)}>{nodeKindLabel[target.node.kind]} · {safeText(target.node.label, 60)}</ContextMenuLabel>
          <ContextMenuItem onSelect={() => onSelectNode(target.node.id)}><Eye aria-hidden/>Inspect<ContextMenuShortcut>Enter</ContextMenuShortcut></ContextMenuItem>
          {onFocusNode && <ContextMenuItem onSelect={() => onFocusNode(target.node.id)}><Crosshair aria-hidden/>Focus neighborhood
            <ContextMenuShortcut>Dbl-click</ContextMenuShortcut></ContextMenuItem>}
          {onExpandNode && <>
            <ContextMenuItem onSelect={() => onExpandNode(target.node.id, "both")}><Expand aria-hidden/>Add all neighbors</ContextMenuItem>
            <ContextMenuItem onSelect={() => onExpandNode(target.node.id, "in")}><ArrowLeftRight aria-hidden/>Add incoming neighbors</ContextMenuItem>
            <ContextMenuItem onSelect={() => onExpandNode(target.node.id, "out")}><ArrowLeftRight aria-hidden/>Add outgoing neighbors</ContextMenuItem>
          </>}
          <ContextMenuSeparator/>
          <ContextMenuItem onSelect={() => void copy(target.node.path, "Path")}><Copy aria-hidden/>Copy path</ContextMenuItem>
          <ContextMenuItem onSelect={() => void copy(target.node.id, "Node ID")}><Copy aria-hidden/>Copy node ID</ContextMenuItem>
        </> : target.kind === "edge" ? <>
          <ContextMenuLabel>{edgeKindLabel[target.edge.kind]} relationship</ContextMenuLabel>
          <ContextMenuItem onSelect={() => onSelectEdge(target.edge.id)}><Eye aria-hidden/>Inspect relationship</ContextMenuItem>
          <ContextMenuItem onSelect={() => onSelectNode(target.edge.source)}><Crosshair aria-hidden/>Select source ({labels.get(target.edge.source)})</ContextMenuItem>
          <ContextMenuItem onSelect={() => onSelectNode(target.edge.target)}><Crosshair aria-hidden/>Select target ({labels.get(target.edge.target)})</ContextMenuItem>
        </> : <>
          <ContextMenuLabel>Canvas</ContextMenuLabel>
          <ContextMenuItem onSelect={fit}><ScanSearch aria-hidden/>Fit graph to view<ContextMenuShortcut>F</ContextMenuShortcut></ContextMenuItem>
          <ContextMenuItem onSelect={toggleDirection}><Rows3 aria-hidden/>Toggle layout direction<ContextMenuShortcut>L</ContextMenuShortcut></ContextMenuItem>
          <ContextMenuItem onSelect={toggleFullscreen}><Maximize2 aria-hidden/>{fullscreen ? "Exit fullscreen" : "Enter fullscreen"}<ContextMenuShortcut>⇧F</ContextMenuShortcut></ContextMenuItem>
        </>}
      </ContextMenuContent>
    </ContextMenu>
  </div>;
}

/** Interactive dependency canvas. Memoized so inspector and sidebar updates do not re-render the graph. */
export const GraphCanvas = memo(function GraphCanvas(props: Props) {
  return <ReactFlowProvider><Canvas {...props}/></ReactFlowProvider>;
});
