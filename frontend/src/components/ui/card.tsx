import type { HTMLAttributes, PropsWithChildren, ReactNode } from "react";
import { cn } from "@/lib/cn";

type CardProps = PropsWithChildren<{
  className?: string;
  /** Shorthand header. For custom layouts use CardHeader / CardTitle / CardDescription / CardContent instead. */
  title?: ReactNode;
  description?: ReactNode;
  /** Heading element for `title`. Defaults to h2, matching the existing document outline. */
  titleAs?: "h2" | "h3" | "h4";
}>;

/** Level-1 surface: cards and panels. Keeps the pre-AURA `title` / `description` API used across features. */
export function Card({ children, className, title, description, titleAs = "h2" }: CardProps) {
  return <section data-slot="card" className={cn("rounded-lg border border-border bg-surface-1 p-5 text-fg shadow-xs", className)}>
    {title || description ? <CardHeader>
      {title ? <CardTitle as={titleAs}>{title}</CardTitle> : null}
      {description ? <CardDescription>{description}</CardDescription> : null}
    </CardHeader> : null}
    {children ? <div className={title || description ? "mt-5" : undefined}>{children}</div> : null}
  </section>;
}

export function CardHeader({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div data-slot="card-header" className={cn("space-y-1", className)} {...props}/>;
}

export function CardTitle({ className, as: Heading = "h3", ...props }: HTMLAttributes<HTMLHeadingElement> & { as?: "h2" | "h3" | "h4" }) {
  return <Heading data-slot="card-title" className={cn("text-h4 text-fg", className)} {...props}/>;
}

export function CardDescription({ className, ...props }: HTMLAttributes<HTMLParagraphElement>) {
  return <p data-slot="card-description" className={cn("text-small text-fg-muted", className)} {...props}/>;
}

export function CardContent({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div data-slot="card-content" className={cn("mt-5", className)} {...props}/>;
}

export function CardFooter({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div data-slot="card-footer" className={cn("mt-5 flex flex-wrap items-center gap-2 border-t border-border pt-4", className)} {...props}/>;
}
