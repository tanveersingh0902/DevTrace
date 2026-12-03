import { layoutGraph, type LayoutDirection } from "./layout";

type LayoutInput = { nodes: { id: string }[]; edges: { source: string; target: string }[]; direction: LayoutDirection };

self.onmessage = ({ data }: MessageEvent<LayoutInput>) => {
  self.postMessage(layoutGraph(data.nodes, data.edges, data.direction));
  self.close();
};
