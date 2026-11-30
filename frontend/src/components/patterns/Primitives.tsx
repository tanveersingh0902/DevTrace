import { useEffect, useRef, useState, type ReactNode } from "react";
import { Check, Circle, CircleCheck, CircleDot, Copy } from "lucide-react";
import { cn } from "@/lib/cn";
import { absoluteTime, relativeTime } from "@/lib/format";
import { Tooltip, TooltipContent, TooltipTrigger } from "../ui/tooltip";

/** Keyboard key hint. Decorative when inside a labelled control; pass `label` to make it readable on its own. */
export function Kbd({ children, className }: { children: ReactNode; className?: string }) {
  return <kbd className={cn("inline-flex h-5 min-w-5 items-center justify-center rounded-sm border border-border-strong bg-surface-2 " +
    "px-1 font-mono text-[11px] leading-none text-fg-muted shadow-xs", className)}>{children}</kbd>;
}

/**
 * Copies a value to the clipboard with visible and announced confirmation. The value is never shown in a toast
 * (identifiers can be long and are already on screen).
 */
export function CopyButton({ value, label, className }: { value: string; label: string; className?: string }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(timer.current), []);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 1600);
    } catch { /* clipboard unavailable (insecure context or denied): the value stays selectable on screen */ }
  }
  return <Tooltip>
    <TooltipTrigger asChild>
      <button type="button" onClick={() => void copy()} aria-label={copied ? "Copied" : label}
        className={cn("inline-grid size-6 shrink-0 place-items-center rounded-sm text-fg-subtle transition-colors duration-fast " +
          "hover:bg-surface-3 hover:text-fg", className)}>
        {copied ? <Check className="size-3.5 text-success" aria-hidden/> : <Copy className="size-3.5" aria-hidden/>}
      </button>
    </TooltipTrigger>
    <TooltipContent>{copied ? "Copied" : label}</TooltipContent>
  </Tooltip>;
}

/** A short identifier in mono with a copy button for the full value (AURA 0 U-15). */
export function IdChip({ value, label, length = 8, className }: { value: string; label: string; length?: number; className?: string }) {
  return <span className={cn("inline-flex max-w-full items-center gap-0.5 rounded-sm border border-border bg-surface-2 py-px pl-1.5 pr-0.5 " +
    "font-mono text-code-sm text-fg-muted", className)}>
    <span className="truncate" title={value}>{value.slice(0, length)}</span>
    <CopyButton value={value} label={"Copy " + label}/>
  </span>;
}

/** Relative time with the absolute value available on hover and to assistive technology (AURA 0 U-16). */
export function RelativeTime({ value, className }: { value: string | null | undefined; className?: string }) {
  if (!value) return <span className={className}>—</span>;
  return <time dateTime={value} title={absoluteTime(value)} className={className}>{relativeTime(value)}</time>;
}

export type StepState = "done" | "current" | "pending" | "failed";
const STEP_CLASS: Record<StepState, string> = {
  done: "border-success/30 text-success",
  current: "border-highlight/50 bg-highlight-soft text-highlight-fg",
  pending: "border-border text-fg-subtle",
  failed: "border-danger/40 bg-danger-soft text-danger"
};
const STEP_ICON: Record<StepState, typeof Circle> = { done: CircleCheck, current: CircleDot, pending: Circle, failed: Circle };

/**
 * One stepper for import, analysis, graph and flow jobs (AURA 0 U-10). Shows the worker-reported stage only; no
 * percentage is invented. The current step's indicator pulses (static under reduced motion).
 */
export function Stepper({ label, steps }: { label: string; steps: { key: string; label: string; state: StepState }[] }) {
  return <ol aria-label={label} className="grid gap-2 sm:grid-flow-col sm:auto-cols-fr">
    {steps.map(step => {
      const Icon = STEP_ICON[step.state];
      return <li key={step.key} aria-current={step.state === "current" ? "step" : undefined} data-state={step.state}
        className={cn("stage relative flex min-h-10 items-center gap-2 overflow-hidden rounded-md border px-3 py-2 text-small", STEP_CLASS[step.state])}>
        <Icon size={16} aria-hidden className={cn("shrink-0", step.state === "current" && "animate-pulse")}/>
        <span className="min-w-0">{step.label}</span>
        {step.state === "current" && <span aria-hidden className="absolute bottom-0 left-0 h-0.5 w-1/3 animate-trace bg-trace"/>}
      </li>;
    })}
  </ol>;
}

/** Metric tile: mono tabular value, caption label (patterns/analytics.md). */
export function StatTile({ label, value, hint, tone = "neutral", className }: {
  label: string; value: ReactNode; hint?: ReactNode; tone?: "neutral" | "success" | "warning" | "danger"; className?: string;
}) {
  const toneClass = { neutral: "text-fg", success: "text-success", warning: "text-warning", danger: "text-danger" }[tone];
  return <div className={cn("stat rounded-md border border-border bg-surface-1 px-3 py-2.5", className)}>
    <dt className="text-caption text-fg-subtle">{label}</dt>
    <dd className={cn("m-0 mt-0.5 font-mono text-body-lg tabular-nums", toneClass)}>{value}</dd>
    {hint && <p className="mt-0.5 text-caption text-fg-subtle">{hint}</p>}
  </div>;
}

/** Label / value pairs in a responsive grid. */
export function DescriptionList({ items, className }: { items: { label: string; value: ReactNode; wide?: boolean }[]; className?: string }) {
  return <dl className={cn("grid gap-x-6 gap-y-4 sm:grid-cols-2", className)}>
    {items.map(item => <div key={item.label} className={cn("min-w-0", item.wide && "sm:col-span-2")}>
      <dt className="text-caption text-fg-subtle">{item.label}</dt>
      <dd className="m-0 mt-1 min-w-0 text-body text-fg [overflow-wrap:anywhere]">{item.value}</dd>
    </div>)}
  </dl>;
}
