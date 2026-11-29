import { fromTs } from "./ambig";
import { add } from "./math";
import { multiply } from "./math";

export function compute() {
  return add(fromTs, multiply(2, 3));
}
