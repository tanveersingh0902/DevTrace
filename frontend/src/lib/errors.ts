import axios from "axios";

const codes: Record<string, string> = {
  ai_disabled: "AI is not configured. Ask an administrator to enable a real provider.",
  ai_credentials_missing: "The AI provider credential is unavailable. Ask an administrator to configure it.",
  ai_budget_exceeded: "The rolling 24-hour AI budget is exhausted. Try again after older reservations expire.",
  ai_busy: "Another AI request is active. Wait or cancel it before asking again.",
  ai_context_not_found: "The selected source does not belong to this analysis run.",
  ai_history_limit: "This conversation has reached its question limit. Start a new conversation.",
  ai_rate_limited: "Too many AI requests. Wait a minute before asking again.",
  ai_conversation_limit: "You have reached the conversation limit for this project.",
  ai_key_conflict: "This request was already submitted with different content. Send it again.",
  ai_not_found: "The conversation is unavailable or private to another member.",
  membership_exists: "This user is already a member.",
  registration_conflict: "Registration could not be completed with this email.",
  repository_exists: "A repository with this name already exists in the project.",
  import_in_progress: "An import is already queued or running for this repository.",
  upload_unavailable: "The staged upload is no longer available. Upload the archive again.",
  source_type_mismatch: "This action does not match the repository source type.",
  job_finished: "This import has already finished.",
  job_not_retryable: "Only failed or cancelled imports can be retried.",
  idempotency_key_reused: "This request conflicts with an earlier submission. Try again.",
  job_limit: "This project has too many active imports. Wait for one to finish.",
  upload_limit: "The archive exceeds the upload size limit.",
  upload_timeout: "The upload timed out. Check your connection and try again.",
  invalid_upload: "Choose one ZIP archive to upload.",
  invalid_archive: "The file is not a valid ZIP archive.",
  source_limit: "The archive exceeds the upload size limit.",
  analysis_not_found: "The analysis run is unavailable.",
  analysis_not_complete: "Structural analysis has not completed for this run.",
  snapshot_not_found: "The snapshot is unavailable.",
  graph_not_found: "No dependency graph has been generated for this run.",
  graph_not_complete: "Dependency graph generation has not completed.",
  graph_in_progress: "Graph generation is already queued or running.",
  traversal_depth_exceeded: "The traversal depth exceeds the server limit.",
  node_not_found: "The graph node is unavailable in this run.",
  edge_not_found: "The relationship is unavailable in this run.",
  file_not_found: "The file is not part of this analysis run.",
  symbol_not_found: "The symbol is not part of this analysis run.",
  invalid_path: "The file path is invalid.",
  csrf_failed: "The API does not trust this page's address. Open DevTrace at an origin listed in the API's CORS_ORIGINS setting."
};

const UNREACHABLE = "The DevTrace API could not be reached. Check that the API server is running, then try again.";

/** The stable API error code of a failed request, or an empty string. */
export function errorCode(error: unknown): string {
  const response = axios.isAxiosError(error) ? error.response : undefined;
  return typeof response?.data?.code === "string" ? response.data.code : "";
}

export function errorMessage(error: unknown, overrides: Record<string, string> = {}) {
  const response = axios.isAxiosError(error) ? error.response : undefined;
  const code = errorCode(error);
  if (overrides[code]) return overrides[code];
  if (codes[code]) return codes[code];
  if (axios.isAxiosError(error) && !axios.isCancel(error)) {
    if (!response && (error.code === "ECONNABORTED" || error.code === "ETIMEDOUT"))
      return "The DevTrace API did not respond in time. Try again.";
    if (!response) return UNREACHABLE;
    // Every API error has a problem body with a code and an X-Request-ID header. Browsers hide that header
    // on cross-origin calls, so either signal marks a 5xx as the API's own; with neither, a proxy failed.
    const fromApi = code !== "" || !!response.headers?.["x-request-id"];
    if (response.status >= 500 && !fromApi) return UNREACHABLE;
  }
  switch (response?.status) {
    case 401: return "Sign-in failed. Check your email and password or sign in again.";
    case 403: return "Your account does not have permission for this action.";
    case 404: return "The requested resource is unavailable.";
    case 409: return "This change conflicts with the current account or project.";
    case 413: return "The file is too large.";
    case 422: return "Check the fields and try again.";
    case 429: {
      const seconds = Number(response.headers?.["retry-after"]);
      return Number.isInteger(seconds) && seconds > 0
        ? "Too many attempts. Try again in " + seconds + " seconds."
        : "Too many attempts. Wait before trying again.";
    }
    default:
      if (axios.isCancel(error)) return "The upload was cancelled.";
      return "The request could not be completed. Check your connection and try again.";
  }
}
