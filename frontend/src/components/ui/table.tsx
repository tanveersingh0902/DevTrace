import type { HTMLAttributes, TdHTMLAttributes, ThHTMLAttributes } from "react";
import { cn } from "@/lib/cn";

/** Native table with sticky header. The wrapper scrolls horizontally in its own region (WCAG 1.4.10 reflow). */
export function Table({ className, density = "comfortable", ...props }: HTMLAttributes<HTMLTableElement> & { density?: "dense" | "comfortable" }) {
  return <div data-slot="table-container" className="relative w-full overflow-x-auto rounded-lg border border-border">
    <table data-slot="table" data-density={density} className={cn("group/table w-full caption-bottom border-collapse text-body", className)} {...props}/>
  </div>;
}
export function TableHeader({ className, ...props }: HTMLAttributes<HTMLTableSectionElement>) {
  return <thead data-slot="table-header" className={cn("sticky top-0 z-sticky bg-surface-2", className)} {...props}/>;
}
export function TableBody({ className, ...props }: HTMLAttributes<HTMLTableSectionElement>) {
  return <tbody data-slot="table-body" className={cn("bg-surface-1 [&_tr:last-child]:border-0", className)} {...props}/>;
}
export function TableRow({ className, ...props }: HTMLAttributes<HTMLTableRowElement>) {
  return <tr data-slot="table-row" className={cn("border-b border-border transition-colors duration-fast hover:bg-surface-3/60 " +
    "data-[state=selected]:bg-surface-3", className)} {...props}/>;
}
export function TableHead({ className, scope = "col", ...props }: ThHTMLAttributes<HTMLTableCellElement>) {
  return <th data-slot="table-head" scope={scope} className={cn("h-9 whitespace-nowrap px-3 text-left align-middle text-caption text-fg-subtle " +
    "group-data-[density=dense]/table:h-8", className)} {...props}/>;
}
export function TableCell({ className, ...props }: TdHTMLAttributes<HTMLTableCellElement>) {
  return <td data-slot="table-cell" className={cn("h-10 px-3 align-middle text-fg group-data-[density=dense]/table:h-8", className)} {...props}/>;
}
export function TableCaption({ className, ...props }: HTMLAttributes<HTMLTableCaptionElement>) {
  return <caption data-slot="table-caption" className={cn("py-3 text-small text-fg-muted", className)} {...props}/>;
}
