import type { AxiosProgressEvent } from "axios";
import { apiClient } from "../../lib/api-client";
import type {
  Job, JobDetail, Page, Repository, RepositoryCreate, RepositoryUpdate, Snapshot, UploadReceipt
} from "../../lib/contracts";

const project = (id: string) => "/projects/" + encodeURIComponent(id);
const repository = (p: string, r: string) => project(p) + "/repositories/" + encodeURIComponent(r);
const job = (p: string, j: string) => project(p) + "/jobs/" + encodeURIComponent(j);
const keyed = (key: string) => ({ headers: { "Idempotency-Key": key } });

export const repositories = {
  list: (p: string, cursor?: string) =>
    apiClient.get<Page<Repository>>(project(p) + "/repositories", { params: { cursor, limit: 12 } }),
  get: (p: string, r: string) => apiClient.get<Repository>(repository(p, r)),
  create: (p: string, body: RepositoryCreate) => apiClient.post<Repository>(project(p) + "/repositories", body),
  update: (p: string, r: string, body: RepositoryUpdate) => apiClient.patch<Repository>(repository(p, r), body),
  delete: (p: string, r: string) => apiClient.delete(repository(p, r)),
  snapshots: (p: string, r: string, cursor?: string) =>
    apiClient.get<Page<Snapshot>>(repository(p, r) + "/snapshots", { params: { cursor, limit: 10 } }),
  upload: (p: string, r: string, file: File, onProgress: (loaded: number, total: number) => void,
    signal: AbortSignal) => {
    const form = new FormData();
    form.append("file", file);
    return apiClient.post<UploadReceipt>(repository(p, r) + "/upload", form, {
      signal, timeout: 120_000,
      onUploadProgress: (event: AxiosProgressEvent) => onProgress(event.loaded, event.total ?? file.size)
    });
  }
};

export const jobs = {
  submit: (p: string, r: string, body: { upload_id?: string; requested_ref?: string }, key: string) =>
    apiClient.post<JobDetail>(repository(p, r) + "/jobs", body, keyed(key)),
  list: (p: string, r: string, cursor?: string) =>
    apiClient.get<Page<Job>>(repository(p, r) + "/jobs", { params: { cursor, limit: 10 } }),
  get: (p: string, j: string) => apiClient.get<JobDetail>(job(p, j)),
  cancel: (p: string, j: string) => apiClient.post<JobDetail>(job(p, j) + "/cancel"),
  retry: (p: string, j: string, key: string) => apiClient.post<JobDetail>(job(p, j) + "/retry", null, keyed(key))
};
