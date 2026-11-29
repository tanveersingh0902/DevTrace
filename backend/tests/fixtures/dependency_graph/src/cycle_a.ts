import { b } from "./cycle_b";

export function a(): number {
  return b();
}
