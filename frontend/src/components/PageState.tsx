import type { ReactNode } from "react";
import { AlertCircle, Inbox, RotateCw } from "lucide-react";
import { cn } from "@/lib/cn";
import { Button } from "./ui/button";
import { Skeleton } from "./ui/skeleton";

type StateProps = { title: string; description: string; action?: ReactNode; className?: string; compact?: boolean };

function StateFrame({ icon, title, description, action, tone, className, compact }: StateProps & { icon: ReactNode; tone: "neutral" | "danger" }) {
  return (
    <div data-slot="page-state" className={cn("flex flex-col items-center justify-center rounded-xl border border-dashed text-center",
      compact ? "min-h-36 gap-1 p-5" : "min-h-52 gap-1 p-8",
      tone === "danger" ? "border-danger/30 bg-danger-soft/40" : "border-border-strong bg-surface-1/60", className)}>
      <div className={cn("mb-3 grid size-10 place-items-center rounded-lg border",
        tone === "danger" ? "border-danger/30 bg-surface-1 text-danger" : "border-border bg-surface-2 text-brand-fg")}>{icon}</div>
      <h2 data-slot="state-title" className="text-body-strong text-fg">{title}</h2>
      <p className="max-w-md text-small text-fg-muted [overflow-wrap:anywhere]">{description}</p>
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

/**
 * In-place loading region: a skeleton shaped like the content, with the title as a polite live status for assistive
 * technology (standards/interaction.md#loading). `lines` controls the skeleton height.
 */
export function LoadingState({ title = "Loading", lines = 3, className, children }: {
  title?: string; lines?: number; className?: string; children?: ReactNode;
}) {
  return <div data-slot="loading-state" className={cn("space-y-3", className)} aria-busy="true">
    <p role="status" className="flex items-center gap-2 text-small text-fg-subtle">
      <span aria-hidden className="size-1.5 animate-pulse rounded-full bg-highlight"/>{title}</p>
    {children ?? <div className="space-y-2.5 rounded-lg border border-border bg-surface-1 p-5">
      <Skeleton className="h-4 w-1/3"/>
      {Array.from({ length: lines }, (_, i) => <Skeleton key={i} className={cn("h-3", i % 2 ? "w-2/3" : "w-5/6")}/>)}
    </div>}
  </div>;
}

export function EmptyState({ title, description, action, className, compact, icon }: StateProps & { icon?: ReactNode }) {
  return <StateFrame tone="neutral" icon={icon ?? <Inbox className="size-5" aria-hidden/>} title={title} description={description}
    action={action} className={className} compact={compact}/>;
}

export function ErrorState({ title, description, onRetry, className, compact }: StateProps & { onRetry?: () => void }) {
  return (
    <StateFrame tone="danger" icon={<AlertCircle className="size-5" aria-hidden/>} title={title} description={description}
      className={className} compact={compact}
      action={onRetry ? <Button variant="secondary" onClick={onRetry}><RotateCw aria-hidden/>Try again</Button> : undefined}
    />
  );
}
