import type { HTMLAttributes } from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/cn";

export const badgeVariants = cva(
  "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-sm border px-2 py-0.5 text-caption",
  {
    variants: {
      variant: {
        neutral: "border-border bg-surface-3 text-fg-muted",
        brand: "border-brand/30 bg-brand-soft text-brand-fg",
        highlight: "border-highlight/30 bg-highlight-soft text-highlight-fg",
        success: "border-success/30 bg-success-soft text-success",
        warning: "border-warning/30 bg-warning-soft text-warning",
        danger: "border-danger/30 bg-danger-soft text-danger"
      },
      mono: { true: "font-mono text-code-sm", false: "" }
    },
    defaultVariants: { variant: "neutral", mono: false }
  }
);

export type BadgeProps = HTMLAttributes<HTMLSpanElement> & VariantProps<typeof badgeVariants> & {
  /** Leading status dot. "pulse" animates (static under reduced motion). */
  dot?: boolean | "pulse";
};

export function Badge({ className, variant, mono, dot, children, ...props }: BadgeProps) {
  return <span data-slot="badge" className={cn(badgeVariants({ variant, mono }), className)} {...props}>
    {dot ? <span aria-hidden className={cn("size-1.5 rounded-full bg-current", dot === "pulse" && "animate-pulse")}/> : null}
    {children}
  </span>;
}
