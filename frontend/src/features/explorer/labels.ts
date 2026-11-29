import type {
  AnalysisStatus, GraphConfidence, GraphEdgeKind, GraphNodeKind, GraphResolution, JobStage, Role
} from "../../lib/contracts";

export const explorerPath = (projectId: string, repositoryId: string, runId: string) =>
  "/projects/" + projectId + "/repositories/" + repositoryId + "/runs/" + runId;

export const canAnalyze = (role: Role) => role !== "VIEWER";
export const canRetryRun = (role: Role) => role === "OWNER" || role === "ADMIN";
export const isActiveStatus = (status: string) => status === "queued" || status === "running";

export const runStatus: Record<AnalysisStatus | "not_started", string> = {
  not_started: "Not generated",
  queued: "Queued",
  running: "Running",
  completed: "Completed",
  failed: "Failed",
  cancelled: "Cancelled"
};

export const graphStage: Record<JobStage, string> = {
  QUEUED: "Waiting for a worker",
  ACQUIRING: "Loading structural output",
  EXTRACTING: "Resolving and building the graph",
  PUBLISHING: "Publishing the graph",
  COMPLETE: "Complete"
};

// Stable public worker codes for structural and graph jobs; anything else gets a generic message.
const jobErrors: Record<string, string> = {
  cancelled: "The job was cancelled.",
  snapshot_integrity: "The snapshot failed its integrity check.",
  analysis_file_limit: "The snapshot exceeds the analysis file limit.",
  analysis_record_limit: "The analysis produced more records than the limit allows.",
  analysis_parse_timeout: "Parsing took longer than the analysis time limit.",
  analysis_memory_limit: "The parser exceeded its memory limit.",
  analysis_name_limit: "A file contains a name longer than the analysis limit.",
  analysis_incomplete: "Structural analysis output was incomplete.",
  analyzer_unavailable: "This analyzer version is unavailable on the worker.",
  parser_unavailable: "The parser is unavailable on the worker.",
  graph_integrity: "The graph failed integrity validation and was not published.",
  graph_already_published: "A graph was already published for this run.",
  graph_version_unavailable: "This graph version is unavailable on the worker.",
  access_revoked: "The requester no longer has permission in this project.",
  source_unavailable: "The repository or project no longer exists.",
  lease_expired: "The worker stopped responding during the job.",
  job_timeout: "The job exceeded its time limit.",
  storage_failure: "Snapshot storage was unavailable.",
  database_unavailable: "The database was unavailable during the job.",
  internal_error: "The job failed unexpectedly."
};
export const jobFailure = (code: string | null) => code ? jobErrors[code] ?? "The job failed (" + safeText(code, 60) + ")." : "";

export const nodeKindLabel: Record<GraphNodeKind, string> = {
  file: "File", module: "Module", symbol: "Symbol", external: "External package", unresolved: "Unresolved"
};
export const edgeKindLabel: Record<GraphEdgeKind, string> = {
  import: "Import", re_export: "Re-export", export: "Export", dependency: "Module dependency", containment: "Containment"
};
export const confidenceLabel: Record<GraphConfidence, string> = {
  high: "High confidence", medium: "Medium confidence", low: "Low confidence", none: "No confidence"
};
export const resolutionLabel: Record<GraphResolution, string> = {
  resolved: "Resolved", external: "External", unresolved: "Unresolved", ambiguous: "Ambiguous"
};

// Bidirectional overrides and other control characters can disguise repository-controlled text.
// eslint-disable-next-line no-control-regex
const unsafe = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F‎‏‪-‮⁦-⁩]/g;

/** Repository-controlled text for display: control and bidi characters replaced, length bounded. React escapes the rest. */
export function safeText(value: unknown, max = 500): string {
  if (value === null || value === undefined) return "";
  const text = String(value).replace(unsafe, "�");
  return text.length > max ? text.slice(0, max - 1) + "…" : text;
}

/** Phase 4 records zero-based lines; people read one-based lines. */
export const displayLine = (line: unknown) => typeof line === "number" && Number.isInteger(line) && line >= 0 ? line + 1 : null;

export const shortId = (value: string) => value.slice(0, 8);
export const when = (value: string | null) => value ? new Date(value).toLocaleString() : "—";
export const fixed = (value: number | undefined | null, digits = 2) =>
  typeof value === "number" && Number.isFinite(value) ? value.toFixed(digits) : "—";
