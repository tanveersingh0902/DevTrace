export interface AppConfig {
  port: number;
  name: string;
}
export type Environment = "dev" | "prod";
export const DEFAULT_PORT = 8080;
