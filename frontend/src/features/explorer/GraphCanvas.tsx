import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Background, Controls, MarkerType, MiniMap, Panel, ReactFlow, ReactFlowProvider, useReactFlow,
  type EdgeChange, type NodeChange
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { Maximize2, Minimize2, Rows3, Columns3, ScanSearch } from "lucide-react";
import type { GraphEdge, GraphNode, GraphNodeKind } from "../../lib/contracts";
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
};

const legendNodes: GraphNodeKind[] = ["file", "module", "symbol", "external", "unresolved"];

function Canvas({ nodes, edges, selectedNode, selectedEdge, center, cycle, onSelectNode, onSelectEdge }: Props) {
  const { resolved: colorMode } = useTheme();
  const flow = useReactFlow();
  const frame = useRef<HTMLDivElement>(null);
  const [direction, setDirection] = useState<LayoutDirection>("LR");
  const [fullscreen, setFullscreen] = useState(false);
  const [dragged, setDragged] = useState<{ key: string; positions: Map<string, Position> }>();

  // Layout depends only on topology. Selection, highlighting and cycle changes reuse these positions.
  const key = useMemo(() => topologyKey(nodes, edges, direction), [nodes, edges, direction]);
  const layout = useMemo(() => layoutGraph(nodes, edges, direction), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const parallel = useMemo(() => parallelIndex(edges), [edges]);
  const overrides = dragged?.key === key ? dragged.positions : undefined;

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
    id: node.id, type: "graph", position: overrides?.get(node.id) ?? layout.get(node.id) ?? { x: 0, y: 0 },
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

  // Fit the view whenever the visible topology changes.
  useEffect(() => {
    const handle = requestAnimationFrame(() => { void flow.fitView({ padding: 0.15, duration: 200 }); });
    return () => cancelAnimationFrame(handle);
  }, [key, flow]);

  // Bring a node chosen outside the canvas (search, tree, inspector) into view.
  useEffect(() => {
    if (!selectedNode) return;
    const position = overrides?.get(selectedNode) ?? layout.get(selectedNode);
    if (position) void flow.setCenter(position.x + 115, position.y + 32, { zoom: Math.max(flow.getZoom(), 0.9), duration: 250 });
  }, [selectedNode]); // eslint-disable-line react-hooks/exhaustive-deps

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
  function toggleFullscreen() {
    const element = frame.current;
    if (!element) return;
    if (document.fullscreenElement) void document.exitFullscreen();
    else if (element.requestFullscreen) void element.requestFullscreen().catch(() => setFullscreen(value => !value));
    else setFullscreen(value => !value); // CSS fallback when the Fullscreen API is unavailable.
  }

  return <div ref={frame} className={cn("graph-frame", fullscreen && "graph-frame-fullscreen")}
    onKeyDown={event => { if (event.key === "Escape" && fullscreen && !document.fullscreenElement) setFullscreen(false); }}>
    <ReactFlow<FlowNode, FlowEdge> nodes={flowNodes} edges={flowEdges} nodeTypes={nodeTypes} edgeTypes={edgeTypes}
      onNodesChange={onNodesChange} onEdgesChange={onEdgesChange} onPaneClick={() => onSelectNode(undefined)}
      colorMode={colorMode} minZoom={0.05} maxZoom={2.5} fitView nodesConnectable={false} elementsSelectable
      deleteKeyCode={null} selectionKeyCode={null} multiSelectionKeyCode={null} proOptions={{ hideAttribution: true }}
      onlyRenderVisibleElements={nodes.length > 150} aria-label="Dependency graph canvas">
      <Background gap={24} color="rgb(var(--dt-graph-dot))"/>
      <Controls showInteractive={false} position="bottom-left"/>
      <MiniMap pannable zoomable ariaLabel="Graph minimap" position="bottom-right"
        nodeColor={node => kindColor[(node.data as FlowNode["data"]).node.kind]} maskColor="rgb(var(--dt-bg-canvas) / 0.7)"/>
      <Panel position="top-right" className="graph-toolbar">
        <button type="button" className="graph-tool" onClick={() => void flow.fitView({ padding: 0.15, duration: 200 })}
          aria-label="Fit graph to view" title="Fit view"><ScanSearch size={16}/></button>
        <button type="button" className="graph-tool" onClick={() => setDirection(d => d === "LR" ? "TB" : "LR")}
          aria-label={direction === "LR" ? "Use top-to-bottom layout" : "Use left-to-right layout"} title="Layout direction">
          {direction === "LR" ? <Rows3 size={16}/> : <Columns3 size={16}/>}</button>
        <button type="button" className="graph-tool" onClick={toggleFullscreen} aria-pressed={fullscreen}
          aria-label={fullscreen ? "Exit fullscreen" : "Enter fullscreen"} title="Fullscreen">
          {fullscreen ? <Minimize2 size={16}/> : <Maximize2 size={16}/>}</button>
      </Panel>
      <Panel position="bottom-center" className="graph-legend" aria-label="Legend">
        <ul>{legendNodes.map(kind => <li key={kind}><span className="legend-dot" style={{ background: kindColor[kind] }}/>
          {nodeKindLabel[kind]}</li>)}</ul>
        <ul><li><span className="legend-line"/>Value import</li><li><span className="legend-line legend-dotted"/>Type-only</li>
          <li><span className="legend-line legend-dashed"/>Ambiguous / unresolved</li></ul>
      </Panel>
    </ReactFlow>
  </div>;
}

/** Interactive dependency canvas. Memoized so inspector and sidebar updates do not re-render the graph. */
export const GraphCanvas = memo(function GraphCanvas(props: Props) {
  return <ReactFlowProvider><Canvas {...props}/></ReactFlowProvider>;
});
