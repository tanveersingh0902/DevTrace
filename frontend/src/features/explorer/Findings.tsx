import { CircleAlert, ChevronDown, Info, Sparkles, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import type { Insight, Severity } from "./insights";

const SEVERITY: Record<Severity, { icon: typeof Info; label: string; className: string }> = {
  high: { icon: CircleAlert, label: "High", className: "border-danger/30 bg-danger-soft/40 [&_[data-icon]]:text-danger" },
  medium: { icon: TriangleAlert, label: "Medium", className: "border-warning/30 bg-warning-soft/40 [&_[data-icon]]:text-warning" },
  info: { icon: Info, label: "Info", className: "border-border bg-surface-2/40 [&_[data-icon]]:text-highlight-fg" }
};

/** Expandable findings: severity icon + label (never colour alone), detail and actions on expand. */
export function FindingList({ findings, activeCycle, onHighlightCycle, onFocusNodes, emptyText }: {
  findings: Insight[]; activeCycle?: number; onHighlightCycle?: (index: number | undefined) => void;
  onFocusNodes?: (ids: string[]) => void; emptyText: string;
}) {
  if (!findings.length) return <p className="flex items-center gap-2 text-small text-success"><Sparkles className="size-4" aria-hidden/>{emptyText}</p>;
  return <ul className="space-y-2" aria-label="Findings">
    {findings.map(finding => {
      const severity = SEVERITY[finding.severity];
      const Icon = severity.icon;
      const actionable = finding.cycleIndex !== undefined || !!finding.nodeIds?.length;
      return <li key={finding.id}>
        <details className={cn("group rounded-md border", severity.className)} open={finding.severity === "high" && findings.length <= 3 ? true : undefined}>
          <summary className="flex cursor-pointer list-none items-start gap-2.5 px-3 py-2 [&::-webkit-details-marker]:hidden">
            <Icon data-icon className="mt-0.5 size-4 shrink-0" aria-hidden/>
            <span className="min-w-0 flex-1"><span className="sr-only">{severity.label} severity: </span>
              <span className="block text-body-strong text-fg">{finding.title}</span></span>
            <ChevronDown className="mt-0.5 size-4 shrink-0 -rotate-90 text-fg-subtle transition-transform duration-base group-open:rotate-0" aria-hidden/>
          </summary>
          <div className="space-y-2 px-3 pb-3 pl-9">
            <p className="text-small text-fg-muted [overflow-wrap:anywhere]">{finding.detail}</p>
            {actionable && <div className="flex flex-wrap gap-1.5">
              {finding.cycleIndex !== undefined && onHighlightCycle && <Button size="sm" variant={activeCycle === finding.cycleIndex ? "primary" : "secondary"}
                aria-pressed={activeCycle === finding.cycleIndex}
                onClick={() => onHighlightCycle(activeCycle === finding.cycleIndex ? undefined : finding.cycleIndex)}>
                {activeCycle === finding.cycleIndex ? "Remove canvas highlight" : "Highlight on canvas"}</Button>}
              {finding.nodeIds?.length && onFocusNodes ? <Button size="sm" variant="ghost" onClick={() => onFocusNodes(finding.nodeIds!)}>
                Inspect first affected node</Button> : null}
            </div>}
          </div>
        </details>
      </li>;
    })}
  </ul>;
}
