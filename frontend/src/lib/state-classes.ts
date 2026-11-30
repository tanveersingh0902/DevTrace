import type { GraphConfidence, GraphNodeKind } from "./contracts";

// Complete, literal class names per state. Tailwind only emits classes it can find verbatim in source, so building
// them by concatenation ("pill-" + state) silently removed these styles from production CSS (AURA 0 finding F-01).
// Job stages use the typed map inside components/patterns/Primitives.tsx (Stepper) since AURA 4.

export const CONFIDENCE_PILL_CLASS: Record<GraphConfidence, string> = {
  high: "pill pill-high",
  medium: "pill pill-medium",
  low: "pill pill-low",
  none: "pill pill-none"
};

/** Explorer tests select nodes by these class names; keep them stable. */
export const NODE_KIND_CLASS: Record<GraphNodeKind, string> = {
  file: "graph-node-file",
  module: "graph-node-module",
  symbol: "graph-node-symbol",
  external: "graph-node-external",
  unresolved: "graph-node-unresolved"
};
