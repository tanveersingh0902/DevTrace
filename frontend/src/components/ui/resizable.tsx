import type { ComponentProps } from "react";
import { Group, Panel, Separator, useDefaultLayout } from "react-resizable-panels";
import { cn } from "@/lib/cn";
import { PREFIX } from "@/lib/preferences";

/**
 * Resizable panels (react-resizable-panels v4: Group / Panel / Separator). Styled per patterns/workspaces.md: a 1 px
 * border-strong line with an 8 px hit area that turns into a 2 px highlight line on hover, focus or drag. The library
 * provides keyboard resizing (arrow keys, Home/End) and the separator role.
 */
export const ResizableGroup = ({ className, ...props }: ComponentProps<typeof Group>) =>
  <Group data-slot="resizable-group" className={cn("flex h-full w-full data-[orientation=vertical]:flex-col", className)} {...props}/>;

export const ResizablePanel = ({ className, ...props }: ComponentProps<typeof Panel>) =>
  <Panel data-slot="resizable-panel" className={cn("min-h-0 min-w-0", className)} {...props}/>;

export function ResizableHandle({ className, label, orientation = "horizontal", ...props }: ComponentProps<typeof Separator> & {
  label: string; orientation?: "horizontal" | "vertical";
}) {
  return <Separator data-slot="resizable-handle" aria-label={label} className={cn(
    "group/handle relative flex shrink-0 items-center justify-center bg-transparent outline-none",
    orientation === "horizontal" ? "w-2 cursor-col-resize" : "h-2 cursor-row-resize", className)} {...props}>
    <span aria-hidden className={cn("absolute bg-border-strong transition-[background-color,width,height] duration-fast " +
      "group-hover/handle:bg-highlight group-focus-visible/handle:bg-highlight group-data-[separator=active]/handle:bg-highlight",
      orientation === "horizontal" ? "inset-y-0 w-px group-hover/handle:w-0.5 group-focus-visible/handle:w-0.5" :
        "inset-x-0 h-px group-hover/handle:h-0.5 group-focus-visible/handle:h-0.5")}/>
    <span aria-hidden className={cn("relative z-raised rounded-full border border-border-strong bg-surface-3 opacity-0 transition-opacity duration-fast " +
      "group-hover/handle:opacity-100 group-focus-visible/handle:opacity-100", orientation === "horizontal" ? "h-6 w-1.5" : "h-1.5 w-6")}/>
  </Separator>;
}

/** localStorage adapter that keeps layouts under the shared `devtrace.ui.` prefix. */
const local = (key: string) => PREFIX + key.replace(/^react-resizable-panels:/, "");
const storage = {
  getItem: (key: string) => { try { return window.localStorage.getItem(local(key)); } catch { return null; } },
  setItem: (key: string, value: string) => { try { window.localStorage.setItem(local(key), value); } catch { /* session only */ } }
};

/** Persisted layout for a group: sizes and collapsed state, never URL state (workspaces.md#rules). */
export function usePersistentLayout(id: string, panelIds: string[]) {
  return useDefaultLayout({ id, panelIds, storage, onlySaveAfterUserInteractions: false });
}
