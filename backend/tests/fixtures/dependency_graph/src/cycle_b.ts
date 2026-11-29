import { a } from "./cycle_a";

export function b(): number {
  return a();
}
