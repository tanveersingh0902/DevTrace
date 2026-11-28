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
