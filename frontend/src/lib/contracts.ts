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
