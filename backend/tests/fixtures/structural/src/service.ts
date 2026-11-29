import type { Config as Options } from "./config";
export interface Service { run(): void }
export type Name = string;
export class Worker {
  run() {
    const café = () => 1;
    return café();
  }
}
export { Config as Settings } from "./config";
