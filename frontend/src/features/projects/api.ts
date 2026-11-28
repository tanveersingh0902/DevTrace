import { apiClient } from "../../lib/api-client";
import type { Member, Page, Project, ProjectFields, Role } from "../../lib/contracts";

const path = (id: string) => "/projects/" + encodeURIComponent(id);
export const projects = {
  list: (cursor?: string) => apiClient.get<Page<Project>>("/projects", { params: { cursor, limit: 12 } }),
  get: (id: string) => apiClient.get<Project>(path(id)),
  create: (body: ProjectFields) => apiClient.post<Project>("/projects", body),
  update: (id: string, body: ProjectFields) => apiClient.patch<Project>(path(id), body),
  delete: (id: string) => apiClient.delete(path(id)),
  members: (id: string, cursor?: string) => apiClient.get<Page<Member>>(path(id) + "/members", { params: { cursor, limit: 25 } }),
  add: (id: string, user_id: string, role: Role) => apiClient.post<Member>(path(id) + "/members", { user_id, role }),
  role: (id: string, user: string, role: Role) => apiClient.patch<Member>(path(id) + "/members/" + user, { role }),
  remove: (id: string, user: string) => apiClient.delete(path(id) + "/members/" + user),
  transfer: (id: string, user_id: string) => apiClient.post<Member>(path(id) + "/transfer-ownership", { user_id })
};
export function allowedRoles(role: Role): Role[] {
  if (role === "OWNER") return ["VIEWER", "MEMBER", "ADMIN"];
  if (role === "ADMIN") return ["VIEWER", "MEMBER"];
  return [];
}
