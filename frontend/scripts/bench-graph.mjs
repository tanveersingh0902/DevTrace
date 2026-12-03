/** Run from frontend with Node 24. Uses the production layout functions and API edge cap. */
import { performance } from "node:perf_hooks";
import { layoutGraph, parallelIndex } from "../src/features/explorer/layout.ts";

function medianMs(fn) {
  fn();
  const samples = Array.from({ length: 11 }, () => {
    const start = performance.now();
    fn();
    return performance.now() - start;
  });
  return Number(samples.sort((a, b) => a - b)[5].toFixed(3));
}

const edges = Array.from({ length: 2000 }, (_, i) => ({
  id: String(i), source: i % 3 ? "a" : "b", target: i % 3 ? "b" : "a"
}));
const nodes = Array.from({ length: 200 }, (_, i) => ({ id: String(i) }));
const chain = nodes.slice(1).map((n, i) => ({ source: String(i), target: n.id }));
console.log(JSON.stringify({
  node: process.version,
  parallel2000Ms: medianMs(() => parallelIndex(edges)),
  layout200Ms: medianMs(() => layoutGraph(nodes, chain, "LR"))
}));
