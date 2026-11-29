import type { HTMLAttributes, ReactNode } from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { CircleAlert, CircleCheck, Info, TriangleAlert } from "lucide-react";
import { cn } from "@/lib/cn";

const alertVariants = cva("grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-3 gap-y-1 rounded-lg border px-4 py-3 text-body", {
  variants: {
    tone: {
      info: "border-highlight/30 bg-highlight-soft [&>svg]:text-highlight-fg",
      success: "border-success/30 bg-success-soft [&>svg]:text-success",
      warning: "border-warning/30 bg-warning-soft [&>svg]:text-warning",
      danger: "border-danger/30 bg-danger-soft [&>svg]:text-danger"
    }
  },
  defaultVariants: { tone: "info" }
});

const icons = { info: Info, success: CircleCheck, warning: TriangleAlert, danger: CircleAlert };

export type AlertProps = Omit<HTMLAttributes<HTMLDivElement>, "title"> & VariantProps<typeof alertVariants> & {
  title?: ReactNode;
  action?: ReactNode;
};

/**
 * Inline callout. Static by default; pass `role="alert"` (errors) or `role="status"` (live updates) only when the
 * content appears in response to an action. The icon and title carry meaning in addition to colour.
 */
export function Alert({ className, tone, title, action, children, ...props }: AlertProps) {
  const Icon = icons[tone ?? "info"];
  return <div data-slot="alert" className={cn(alertVariants({ tone }), className)} {...props}>
    <Icon className="mt-0.5 size-4" aria-hidden/>
    <div className="min-w-0 space-y-1">
      {title ? <p className="text-body-strong text-fg">{title}</p> : null}
      {children ? <div className="text-fg-muted">{children}</div> : null}
      {action ? <div className="pt-1">{action}</div> : null}
    </div>
  </div>;
}
