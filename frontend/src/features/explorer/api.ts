import { apiClient } from "../../lib/api-client";
import type {
  AnalysisRun, CircularDependencyResponse, EdgeDetail, FileDetail, FileSummary, GraphEdgeKind, GraphNeighborhood,
  GraphNodeKind, GraphPage, GraphProjection, GraphSearchResult, GraphStatus, GraphSummary, GraphTraversalDirection,
  JobDetail, Page, RunExplorerSummary, SymbolDetail
} from "../../lib/contracts";

const enc = encodeURIComponent;
const runs = (p: string) => "/projects/" + enc(p) + "/analysis-runs";
const run = (p: string, r: string) => runs(p) + "/" + enc(r);
const keyed = (key: string) => ({ headers: { "Idempotency-Key": key } });
// FastAPI reads repeated list parameters (kind=a&kind=b), not kind[]=a.
const repeated = { paramsSerializer: { indexes: null } };

/** Server-side projection caps from the Phase 5 API. Responses may report lower effective limits. */
export const GRAPH_LIMITS = { maxNodes: 500, maxEdges: 2000, maxDepth: 10 } as const;
export const DEFAULT_NODE_KINDS: GraphNodeKind[] = ["file", "external", "unresolved"];
export const NODE_KINDS: GraphNodeKind[] = ["file", "module", "symbol", "external", "unresolved"];
export const EDGE_KINDS: GraphEdgeKind[] = ["import", "re_export", "export", "dependency", "containment"];

export interface ProjectionQuery {
  center?: string;
  depth: number;
  direction: GraphTraversalDirection;
  kinds: GraphNodeKind[];
  edgeKinds: GraphEdgeKind[];
  excludeTypeOnly: boolean;
  maxNodes: number;
  maxEdges: number;
}

const clamp = (value: number, max: number) => Math.max(1, Math.min(Math.floor(value) || 1, max));

export function projectionParams(query: ProjectionQuery) {
  return {
    center_node_id: query.center,
    depth: query.center ? clamp(query.depth, GRAPH_LIMITS.maxDepth) : undefined,
    direction: query.center ? query.direction : undefined,
    kind: query.kinds.length ? query.kinds : undefined,
    // Every edge kind selected is the same as no filter, so the parameter is omitted.
    edge_kind: query.edgeKinds.length && query.edgeKinds.length < EDGE_KINDS.length ? query.edgeKinds : undefined,
    exclude_type_only: query.excludeTypeOnly || undefined,
    max_nodes: clamp(query.maxNodes, GRAPH_LIMITS.maxNodes),
    max_edges: clamp(query.maxEdges, GRAPH_LIMITS.maxEdges)
  };
}

/** Repository paths are encoded per segment so the route's path parameter keeps its separators. */
export const encodePath = (path: string) => path.split("/").map(enc).join("/");

export const analysis = {
  list: (p: string, filters: { repositoryId?: string; snapshotId?: string; cursor?: string }, signal?: AbortSignal) =>
    apiClient.get<Page<AnalysisRun>>(runs(p), {
      signal, params: { repository_source_id: filters.repositoryId, snapshot_id: filters.snapshotId,
        cursor: filters.cursor, limit: 10 }
    }),
  get: (p: string, r: string, signal?: AbortSignal) => apiClient.get<AnalysisRun>(run(p, r), { signal }),
  submit: (p: string, snapshotId: string, key: string) =>
    apiClient.post<AnalysisRun>(runs(p), { snapshot_id: snapshotId }, keyed(key)),
  cancel: (p: string, r: string) => apiClient.post<AnalysisRun>(run(p, r) + "/cancel"),
  // Structural runs are durable jobs; retry reuses the job endpoint, which requires ADMIN.
  retry: (p: string, r: string, key: string) =>
    apiClient.post<JobDetail>("/projects/" + enc(p) + "/jobs/" + enc(r) + "/retry", null, keyed(key))
};

export const graph = {
  runSummary: (p: string, r: string, signal?: AbortSignal) =>
    apiClient.get<RunExplorerSummary>(run(p, r) + "/summary", { signal }),
  status: (p: string, r: string, signal?: AbortSignal) => apiClient.get<GraphStatus>(run(p, r) + "/graph/status", { signal }),
  submit: (p: string, r: string, key: string) => apiClient.post<GraphStatus>(run(p, r) + "/graph", null, keyed(key)),
  cancel: (p: string, r: string) => apiClient.post<GraphStatus>(run(p, r) + "/graph/cancel"),
  retry: (p: string, r: string, key: string) => apiClient.post<GraphStatus>(run(p, r) + "/graph/retry", null, keyed(key)),
  projection: (p: string, r: string, query: ProjectionQuery, signal?: AbortSignal) =>
    apiClient.get<GraphProjection>(run(p, r) + "/graph", { ...repeated, signal, params: projectionParams(query) }),
  summary: (p: string, r: string, signal?: AbortSignal) => apiClient.get<GraphSummary>(run(p, r) + "/graph/summary", { signal }),
  neighbors: (p: string, r: string, node: string, params: {
    depth: number; direction: GraphTraversalDirection; edgeKinds: GraphEdgeKind[]; excludeTypeOnly: boolean;
    maxNodes: number; maxEdges: number
  }, signal?: AbortSignal) => apiClient.get<GraphNeighborhood>(run(p, r) + "/graph/nodes/" + enc(node) + "/neighbors", {
    ...repeated, signal, params: {
      depth: clamp(params.depth, GRAPH_LIMITS.maxDepth), direction: params.direction,
      edge_kind: params.edgeKinds.length && params.edgeKinds.length < EDGE_KINDS.length ? params.edgeKinds : undefined,
      exclude_type_only: params.excludeTypeOnly || undefined,
      max_nodes: clamp(params.maxNodes, GRAPH_LIMITS.maxNodes), max_edges: clamp(params.maxEdges, GRAPH_LIMITS.maxEdges)
    }
  }),
  edge: (p: string, r: string, edge: string, signal?: AbortSignal) =>
    apiClient.get<EdgeDetail>(run(p, r) + "/graph/edges/" + enc(edge), { signal }),
  file: (p: string, r: string, path: string, signal?: AbortSignal) =>
    apiClient.get<FileDetail>(run(p, r) + "/files/" + encodePath(path), { signal }),
  symbol: (p: string, r: string, id: string, signal?: AbortSignal) =>
    apiClient.get<SymbolDetail>(run(p, r) + "/symbols/" + enc(id), { signal }),
  files: (p: string, r: string, cursor: string | undefined, signal?: AbortSignal) =>
    apiClient.get<GraphPage<FileSummary>>(run(p, r) + "/files", { signal, params: { cursor, limit: 100 } }),
  cycles: (p: string, r: string, signal?: AbortSignal) =>
    apiClient.get<CircularDependencyResponse>(run(p, r) + "/graph/circular-dependencies", { signal }),
  search: (p: string, r: string, q: string, signal?: AbortSignal) =>
    apiClient.get<GraphSearchResult>(run(p, r) + "/graph/search", { signal, params: { q, limit: 25 } })
};
