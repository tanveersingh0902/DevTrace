import { forwardRef, type ComponentPropsWithoutRef, type ElementRef } from "react";
import * as TabsPrimitive from "@radix-ui/react-tabs";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/cn";

/**
 * In-page tabs (Radix): aria-controls/labelledby, arrow-key navigation and roving tabindex.
 * Route tabs stay NavLinks; use these for panels inside one page (AURA 0 finding A-01).
 */
export const Tabs = TabsPrimitive.Root;

const listVariants = cva("inline-flex items-center", {
  variants: {
    variant: {
      underline: "w-full gap-5 border-b border-border",
      segmented: "gap-1 rounded-md border border-border bg-surface-2 p-1"
    }
  },
  defaultVariants: { variant: "underline" }
});

const triggerVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap text-body-strong text-fg-muted transition-colors duration-fast " +
  "hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring " +
  "disabled:pointer-events-none disabled:opacity-50",
  {
    variants: {
      variant: {
        // The active underline is the 2 px violet→cyan trace line (design-system/MASTER.md §1).
        underline: "relative -mb-px h-10 data-[state=active]:text-fg data-[state=active]:after:absolute data-[state=active]:after:inset-x-0 " +
          "data-[state=active]:after:bottom-0 data-[state=active]:after:h-0.5 data-[state=active]:after:bg-trace",
        segmented: "h-7 rounded-sm px-3 data-[state=active]:bg-surface-3 data-[state=active]:text-fg data-[state=active]:shadow-xs"
      }
    },
    defaultVariants: { variant: "underline" }
  }
);

export const TabsList = forwardRef<ElementRef<typeof TabsPrimitive.List>,
  ComponentPropsWithoutRef<typeof TabsPrimitive.List> & VariantProps<typeof listVariants>>(
  ({ className, variant, ...props }, ref) => <TabsPrimitive.List ref={ref} data-slot="tabs-list" className={cn(listVariants({ variant }), className)} {...props}/>);
TabsList.displayName = "TabsList";

export const TabsTrigger = forwardRef<ElementRef<typeof TabsPrimitive.Trigger>,
  ComponentPropsWithoutRef<typeof TabsPrimitive.Trigger> & VariantProps<typeof triggerVariants>>(
  ({ className, variant, ...props }, ref) => <TabsPrimitive.Trigger ref={ref} data-slot="tabs-trigger" className={cn(triggerVariants({ variant }), className)} {...props}/>);
TabsTrigger.displayName = "TabsTrigger";

export const TabsContent = forwardRef<ElementRef<typeof TabsPrimitive.Content>, ComponentPropsWithoutRef<typeof TabsPrimitive.Content>>(
  ({ className, ...props }, ref) => <TabsPrimitive.Content ref={ref} data-slot="tabs-content" className={cn("mt-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring", className)} {...props}/>);
TabsContent.displayName = "TabsContent";
