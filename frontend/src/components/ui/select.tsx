import { forwardRef, type SelectHTMLAttributes } from "react";
import { cn } from "@/lib/cn";

/**
 * Native select styled on tokens. Kept native (not a Radix listbox) where tests and browser scripts drive it, and
 * because native selects are the most robust control on touch and with assistive technology (AURA 2 decision record).
 */
export const Select = forwardRef<HTMLSelectElement, Omit<SelectHTMLAttributes<HTMLSelectElement>, "size"> & { size?: "sm" | "md" }>(
  ({ className, size = "md", ...props }, ref) => <select ref={ref} data-slot="select" className={cn(
    "w-full min-w-0 appearance-none truncate rounded-md border border-input bg-surface-2 bg-no-repeat pl-3 pr-8 text-body text-fg " +
    "transition-colors duration-fast hover:border-fg-subtle focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 " +
    "focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50 [background-image:var(--dt-select-chevron)] " +
    "[background-position:right_0.6rem_center] [background-size:0.85rem]", size === "sm" ? "h-8 text-small" : "h-9", className)} {...props}/>);
Select.displayName = "Select";
