export interface User {
  id: string;
  email: string;
  display_name: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export type Role = "OWNER" | "ADMIN" | "MEMBER" | "VIEWER";
export interface Project {
  id: string;
  name: string;
  description: string | null;
  role: Role;
  created_at: string;
  updated_at: string;
}
export interface Member {
  project_id: string;
  user_id: string;
  role: Role;
  created_at: string;
  updated_at: string;
}
export interface Page<T> { items: T[]; next_cursor: string | null }
export interface Credentials { email: string; password: string }
export interface Registration extends Credentials { display_name: string }
export interface ProjectFields { name: string; description: string | null }

export type SourceType = "GITHUB" | "ZIP_UPLOAD";
export type RepositoryStatus = "REGISTERED" | "PENDING" | "FETCHING" | "READY" | "FAILED";
export interface Repository {
  id: string;
  project_id: string;
  created_by: string;
  name: string;
  description: string | null;
  source_type: SourceType;
  source_url: string | null;
  requested_ref: string | null;
  status: RepositoryStatus;
  created_at: string;
  updated_at: string;
}
export interface RepositoryCreate {
  name: string;
  description: string | null;
  source_type: SourceType;
  source_url?: string;
  requested_ref?: string;
}
export interface RepositoryUpdate { name: string; description: string | null }
export interface Snapshot {
  id: string;
  repository_id: string;
  source_revision: string | null;
  content_digest: string;
  file_count: number;
  total_size: number;
  created_at: string;
}
export interface UploadReceipt { upload_id: string; repository_id: string; status: "STAGED" }
export type JobStatus = "QUEUED" | "RUNNING" | "SUCCEEDED" | "FAILED" | "CANCELLED";
export type JobStage = "QUEUED" | "ACQUIRING" | "EXTRACTING" | "PUBLISHING" | "COMPLETE";
export interface Job {
  id: string;
  project_id: string;
  repository_id: string;
  requested_by: string;
  retry_of_id: string | null;
  kind: "GITHUB_IMPORT" | "ZIP_IMPORT";
  status: JobStatus;
  stage: JobStage;
  requested_ref: string | null;
  upload_id: string | null;
  attempt_count: number;
  max_attempts: number;
  available_at: string;
  cancel_requested: boolean;
  error_code: string | null;
  error_retryable: boolean | null;
  snapshot_id: string | null;
  resolved_revision: string | null;
  started_at: string | null;
  finished_at: string | null;
  created_at: string;
  updated_at: string;
}
export interface JobAttempt {
  number: number;
  outcome: "RUNNING" | "SUCCEEDED" | "FAILED" | "RETRY" | "CANCELLED" | "EXPIRED";
  error_code: string | null;
  started_at: string;
  finished_at: string | null;
}
export interface JobDetail extends Job { attempts: JobAttempt[] }

// Phase 4 & 5 typed contracts prepared for the Phase 6 React Flow explorer.
export type AnalysisStatus = "queued" | "running" | "completed" | "failed" | "cancelled";
export type GraphNodeKind = "file" | "module" | "symbol" | "external" | "unresolved";
export type GraphEdgeKind = "import" | "export" | "re_export" | "containment" | "dependency";
export type GraphImportKind = "named" | "default" | "namespace" | "side_effect" | "type_only" | "require";
export type GraphResolution = "resolved" | "external" | "unresolved" | "ambiguous";
export type GraphConfidence = "high" | "medium" | "low" | "none";
export type GraphTraversalDirection = "in" | "out" | "both";

export interface AnalysisRun {
  id: string;
  project_id: string;
  repository_source_id: string;
  snapshot_id: string;
  content_digest: string;
  source_revision: string | null;
  analyzer_version: string;
  configuration: Record<string, number>;
  status: AnalysisStatus;
  counts: Record<string, number> | null;
  diagnostic_summary: Record<string, number> | null;
  error_code: string | null;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
}

export interface GraphStatus {
  job_id: string;
  run_id: string;
  project_id: string;
  repository_source_id: string;
  snapshot_id: string;
  version: string;
  configuration: Record<string, number>;
  status: AnalysisStatus;
  stage: JobStage;
  node_count: number;
  edge_count: number;
  truncated: boolean;
  error_code: string | null;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
}

export interface GraphCouplingNode {
  node_id: string;
  path: string;
  afferent_coupling: number;
  efferent_coupling: number;
  instability: number;
}

export interface GraphCycle {
  size: number;
  nodes: Array<{
    node_id: string;
    kind: string;
    path: string;
    label: string;
  }>;
  edges: Array<{
    edge_id: string;
    source: string;
    target: string;
    kind: string;
    specifier: string | null;
    confidence: GraphConfidence | null;
    is_type_only: boolean;
  }>;
}

export interface GraphMetrics {
  node_count: number;
  edge_count: number;
  node_counts_by_kind: Record<string, number>;
  edge_counts_by_kind: Record<string, number>;
  resolution_counts: Record<string, number>;
  type_only_edges: number;
  value_edges: number;
  avg_fan_in: number;
  avg_fan_out: number;
  max_fan_in: number;
  max_fan_out: number;
  dependency_avg_fan_in: number;
  dependency_avg_fan_out: number;
  dependency_max_fan_in: number;
  dependency_max_fan_out: number;
  connected_components: number;
  dependency_connected_components: number;
  strongly_connected_components: number;
  circular_dependencies: GraphCycle[];
  density: number;
  dependency_density: number;
  coupling: {
    internal_module_links: number;
    external_package_links: number;
    avg_instability: number;
    top_coupled_nodes: GraphCouplingNode[];
  };
}

export interface GraphSummary {
  run_id: string;
  graph_id: string;
  version: string;
  configuration: Record<string, number>;
  node_count: number;
  edge_count: number;
  file_count: number;
  module_count: number;
  symbol_count: number;
  external_count: number;
  unresolved_count: number;
  truncated: boolean;
  metrics: GraphMetrics | null;
  diagnostics: Array<Record<string, unknown>> | null;
  has_circular_dependencies: boolean;
  circular_dependency_count: number;
}

export interface GraphNode {
  id: string;
  kind: GraphNodeKind;
  path: string;
  label: string;
  name: string | null;
  qualified_name: string | null;
  symbol_kind: string | null;
  language: string | null;
  fan_in: number;
  fan_out: number;
  metadata: Record<string, unknown> | null;
}

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  kind: GraphEdgeKind;
  import_kind: GraphImportKind | null;
  imported_name: string | null;
  local_name: string | null;
  original_name: string | null;
  specifier: string | null;
  resolution: GraphResolution | null;
  confidence: GraphConfidence;
  is_type_only: boolean;
  evidence: string | null;
  source_line: number | null;
  source_column: number | null;
  end_line: number | null;
  end_column: number | null;
  metadata: Record<string, unknown> | null;
}

export interface AppliedGraphLimits {
  center_node_id: string | null;
  depth: number | null;
  direction: GraphTraversalDirection | null;
  max_nodes: number;
  max_edges: number;
  kinds: GraphNodeKind[] | null;
  edge_kinds: GraphEdgeKind[] | null;
  exclude_type_only: boolean;
}

export interface GraphProjection {
  run_id: string;
  graph_id: string;
  version: string;
  summary: GraphSummary;
  nodes: GraphNode[];
  edges: GraphEdge[];
  limits: AppliedGraphLimits;
  truncated: boolean;
  diagnostics: Array<Record<string, unknown>> | null;
}

export interface GraphNeighborhood {
  center_id: string;
  nodes: GraphNode[];
  edges: GraphEdge[];
  depth_reached: number;
  truncated: boolean;
  limits: AppliedGraphLimits;
}

export interface GraphPage<T> extends Page<T> {
  total: number | null;
}

export interface EdgeDetail {
  edge: GraphEdge;
  source_node: GraphNode;
  target_node: GraphNode;
}

export interface FileSummary {
  path: string;
  language: string | null;
  status: string;
  size: number;
  sha256: string;
}

export interface FileDetail extends FileSummary {
  symbols: Array<Record<string, unknown>>;
  imports: Array<Record<string, unknown>>;
  exports: Array<Record<string, unknown>>;
  diagnostics: Array<Record<string, unknown>>;
  incoming_edges: GraphEdge[];
  outgoing_edges: GraphEdge[];
}

export interface SymbolListItem {
  stable_id: string;
  name: string | null;
  qualified_name: string | null;
  kind: string;
  path: string;
  start_line: number;
  end_line: number;
  parent_id: string | null;
}

export interface SymbolDetail extends SymbolListItem {
  children: Array<Record<string, unknown>>;
  incoming_edges: GraphEdge[];
  outgoing_edges: GraphEdge[];
}

export interface CircularDependencyResponse {
  count: number;
  truncated: boolean;
  cycles: GraphCycle[];
}

export interface GraphSearchResult {
  nodes: GraphNode[];
  total: number;
  truncated: boolean;
}

export interface RunExplorerSummary {
  run_id: string;
  snapshot_id: string;
  analyzer_version: string;
  status: string;
  counts: Record<string, number> | null;
  diagnostic_summary: Record<string, number> | null;
  graph_status: "not_started" | AnalysisStatus;
  graph_id: string | null;
  graph_version: string | null;
  graph_node_count: number | null;
  graph_edge_count: number | null;
  has_circular_dependencies: boolean | null;
}
