import { forwardRef, type ComponentPropsWithoutRef, type ElementRef, type ReactNode } from "react";
import * as TooltipPrimitive from "@radix-ui/react-tooltip";
import { cn } from "@/lib/cn";

/** Mounted once at the app root. 400 ms delay; instant when moving between tooltips. */
export function TooltipProvider({ children }: { children: ReactNode }) {
  return <TooltipPrimitive.Provider delayDuration={400} skipDelayDuration={300}>{children}</TooltipPrimitive.Provider>;
}
export const Tooltip = TooltipPrimitive.Root;
export const TooltipTrigger = TooltipPrimitive.Trigger;

/** Supplementary text only. Never the sole source of essential information (it is unreachable on touch). */
export const TooltipContent = forwardRef<ElementRef<typeof TooltipPrimitive.Content>, ComponentPropsWithoutRef<typeof TooltipPrimitive.Content>>(
  ({ className, sideOffset = 6, ...props }, ref) => <TooltipPrimitive.Portal>
    <TooltipPrimitive.Content ref={ref} sideOffset={sideOffset} data-slot="tooltip-content" className={cn(
      "z-tooltip max-w-xs rounded-sm border border-border-strong bg-surface-2 px-2 py-1 text-caption text-fg shadow-md duration-base " +
      "animate-in fade-in-0 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[side=bottom]:slide-in-from-top-1 " +
      "data-[side=top]:slide-in-from-bottom-1", className)} {...props}/>
  </TooltipPrimitive.Portal>);
TooltipContent.displayName = "TooltipContent";
