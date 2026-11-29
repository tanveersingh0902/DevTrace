import type { HTMLAttributes } from "react";
import { cn } from "@/lib/cn";

/** In-place loading placeholder. Decorative: pair it with a text status for assistive technology. Static under reduced motion. */
export function Skeleton({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div data-slot="skeleton" aria-hidden className={cn("animate-pulse rounded-md bg-surface-3", className)} {...props}/>;
}
