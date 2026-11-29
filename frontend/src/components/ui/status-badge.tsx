import type { ReactNode } from "react";
import type { AnalysisStatus, JobStatus, RepositoryStatus } from "@/lib/contracts";
import { Badge, type BadgeProps } from "./badge";

/** Every domain status DevTrace renders, across repositories, import jobs, analysis runs and graph/flow jobs. */
export type DomainStatus = RepositoryStatus | JobStatus | AnalysisStatus | "not_started";

type Tone = { variant: NonNullable<BadgeProps["variant"]>; dot?: BadgeProps["dot"] };

/**
 * Single status vocabulary (design-system/foundations/color.md). An explicit map of complete values: never build
 * class names by concatenation, or Tailwind drops them from the production CSS (AURA 0 finding F-01).
 */
export const STATUS_TONE: Record<DomainStatus, Tone> = {
  REGISTERED: { variant: "neutral" },
  CANCELLED: { variant: "neutral" },
  cancelled: { variant: "neutral" },
  not_started: { variant: "neutral" },
  PENDING: { variant: "highlight", dot: "pulse" },
  FETCHING: { variant: "highlight", dot: "pulse" },
  QUEUED: { variant: "highlight", dot: "pulse" },
  RUNNING: { variant: "highlight", dot: "pulse" },
  queued: { variant: "highlight", dot: "pulse" },
  running: { variant: "highlight", dot: "pulse" },
  READY: { variant: "success", dot: true },
  SUCCEEDED: { variant: "success", dot: true },
  completed: { variant: "success", dot: true },
  FAILED: { variant: "danger", dot: true },
  failed: { variant: "danger", dot: true }
};

/** Status badge with a dot. The visible label is passed by the caller so existing copy stays unchanged. */
export function StatusBadge({ status, children, className }: { status: DomainStatus; children: ReactNode; className?: string }) {
  const tone = STATUS_TONE[status] ?? { variant: "neutral" };
  return <Badge variant={tone.variant} dot={tone.dot} className={className} data-status={status}>{children}</Badge>;
}
