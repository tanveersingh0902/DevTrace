import type { Job, JobStage, RepositoryStatus, Role } from "../../lib/contracts";

export const canManage = (role: Role) => role === "OWNER" || role === "ADMIN";
export const isActive = (job: Pick<Job, "status">) => job.status === "QUEUED" || job.status === "RUNNING";

export const repositoryStatus: Record<RepositoryStatus, string> = {
  REGISTERED: "Not imported",
  PENDING: "Import queued",
  FETCHING: "Importing",
  READY: "Ready",
  FAILED: "Last import failed"
};

export const stages: JobStage[] = ["QUEUED", "ACQUIRING", "EXTRACTING", "PUBLISHING", "COMPLETE"];
export const stageLabel: Record<JobStage, string> = {
  QUEUED: "Waiting for a worker",
  ACQUIRING: "Acquiring source",
  EXTRACTING: "Validating and extracting",
  PUBLISHING: "Publishing snapshot",
  COMPLETE: "Complete"
};

// Only the stable public codes the API stores; anything else gets the generic message.
const jobErrors: Record<string, string> = {
  cancelled: "The import was cancelled.",
  rate_limited: "GitHub rate limited the request. Try again later.",
  network_timeout: "The source host did not respond in time.",
  network_unavailable: "The source host could not be reached.",
  upstream_unavailable: "GitHub was temporarily unavailable.",
  incomplete_download: "The download ended before it was complete.",
  temporary_storage_failure: "Temporary storage was unavailable on the worker.",
  invalid_source: "The registered source is invalid.",
  invalid_source_ref: "The branch, tag or commit is invalid.",
  repository_not_found: "The GitHub repository was not found or is private.",
  repository_not_public: "Only public GitHub repositories can be imported.",
  identity_changed: "The GitHub repository was renamed or transferred. Register it again.",
  unresolved_revision: "The branch, tag or commit could not be found.",
  prohibited_destination: "The download destination was not allowed.",
  invalid_upstream_response: "GitHub returned an unexpected response.",
  download_size_exceeded: "The archive exceeds the download size limit.",
  unsafe_archive: "The archive contains unsafe paths, links or entries.",
  invalid_archive: "The file is not a valid ZIP archive.",
  source_limit: "The archive exceeds a size, depth or file-count limit.",
  processing_timeout: "Archive validation took too long.",
  upload_unavailable: "The staged upload is no longer available. Upload the archive again.",
  upload_corrupted: "The staged upload failed its integrity check. Upload the archive again.",
  upload_timeout: "Reading the staged upload timed out.",
  access_revoked: "The requester no longer has permission to import into this project.",
  source_unavailable: "The repository or project no longer exists.",
  lease_expired: "The worker stopped responding during the import.",
  job_timeout: "The import exceeded its time limit.",
  storage_failure: "Snapshot storage was unavailable.",
  database_unavailable: "The database was unavailable during the import.",
  internal_error: "The import failed unexpectedly."
};
export const jobError = (code: string | null) => code ? jobErrors[code] ?? "The import failed." : "";

export function bytes(value: number) {
  if (value < 1024) return value + " B";
  const units = ["KiB", "MiB", "GiB"];
  let size = value / 1024, unit = 0;
  while (size >= 1024 && unit < units.length - 1) { size /= 1024; unit++; }
  return size.toFixed(size >= 10 ? 0 : 1) + " " + units[unit];
}

export const when = (value: string | null) => value ? new Date(value).toLocaleString() : "—";
export const shortId = (value: string) => value.slice(0, 8);
