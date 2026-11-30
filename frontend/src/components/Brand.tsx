import { Link } from "react-router-dom";
import { cn } from "@/lib/cn";

/** The brace mark: `{ }` in Geist Semibold inside an 8 px-radius square with a 1 px aurora border (MASTER §1). */
export function BraceMark({ className, size = "md" }: { className?: string; size?: "sm" | "md" | "lg" }) {
  const box = { sm: "size-7 text-[13px]", md: "size-8 text-sm", lg: "size-11 text-lg" }[size];
  return <span aria-hidden className={cn("relative inline-grid shrink-0 place-items-center rounded-md bg-aurora p-px", box, className)}>
    <span className="grid size-full place-items-center rounded-[7px] bg-surface-1 font-semibold tracking-tight text-fg">{"{ }"}</span>
  </span>;
}

/** Brand link. The accessible name is exactly "DevTrace" (tests and assistive technology rely on it). */
export function BrandLink({ to = "/dashboard", collapsed = false, className }: { to?: string; collapsed?: boolean; className?: string }) {
  return <Link to={to} aria-label="DevTrace" className={cn("inline-flex min-w-0 items-center gap-2.5 rounded-md text-h4 tracking-tight text-fg", className)}>
    <BraceMark/>
    {!collapsed && <span aria-hidden className="truncate">DevTrace</span>}
  </Link>;
}
