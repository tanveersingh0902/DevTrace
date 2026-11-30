import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

/**
 * Page title block shared by every reading page: mono overline, h1, description and actions. The h1 receives focus
 * after navigation (AppShell), so it carries tabIndex -1 and no visible focus ring from pointer focus.
 */
export function PageHeader({ eyebrow, title, description, actions, meta, className, as: Heading = "h1" }: {
  eyebrow?: ReactNode; title: ReactNode; description?: ReactNode; actions?: ReactNode; meta?: ReactNode;
  className?: string; as?: "h1" | "h2";
}) {
  return <header data-slot="page-header" className={cn("flex flex-wrap items-end justify-between gap-x-6 gap-y-4", className)}>
    <div className="min-w-0 max-w-3xl space-y-2">
      {eyebrow && <p className="font-mono text-overline uppercase text-brand-fg">{eyebrow}</p>}
      <div className="flex min-w-0 flex-wrap items-center gap-3">
        <Heading data-slot="page-title" tabIndex={-1} className={cn("min-w-0 text-fg outline-none [overflow-wrap:anywhere]",
          Heading === "h1" ? "text-h1" : "text-h2")}>{title}</Heading>
        {meta}
      </div>
      {description && <div className="text-body text-fg-muted">{description}</div>}
    </div>
    {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
  </header>;
}

/** A titled region inside a page. Lighter than a Card: a heading row and content. */
export function Section({ title, description, actions, children, className, id, labelledBy }: {
  title: ReactNode; description?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; id?: string;
  labelledBy?: string;
}) {
  const headingId = labelledBy ?? (id ? id + "-title" : undefined);
  return <section id={id} aria-labelledby={headingId} className={cn("space-y-4", className)}>
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0 space-y-1">
        <h2 id={headingId} data-slot="section-title" className="text-h4 text-fg">{title}</h2>
        {description && <p className="text-small text-fg-muted">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
    {children}
  </section>;
}
