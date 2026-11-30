import { useRef, useState, type ReactNode } from "react";
import { m, AnimatePresence } from "motion/react";
import {
  ChevronDown, Maximize, Minimize, PanelBottom, PanelBottomClose, PanelLeft, PanelLeftClose, PanelRight, PanelRightClose
} from "lucide-react";
import { Kbd } from "@/components/patterns/Primitives";
import { ResizableGroup, ResizableHandle, ResizablePanel, usePersistentLayout } from "@/components/ui/resizable";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useShell } from "@/app/shell/context";
import { cn } from "@/lib/cn";
import { useHotkeys } from "@/lib/hotkeys";
import { DESKTOP, useMediaQuery } from "@/lib/media";
import { isBoolean, usePreference } from "@/lib/preferences";

export type Region = { title: string; content: ReactNode; actions?: ReactNode; label?: string };

function ToolbarToggle({ pressed, onClick, label, shortcut, icon: Icon, activeIcon: Active }: {
  pressed: boolean; onClick: () => void; label: string; shortcut: string; icon: typeof PanelLeft; activeIcon: typeof PanelLeft;
}) {
  const Shown = pressed ? Active : Icon;
  return <Tooltip><TooltipTrigger asChild>
    <button type="button" aria-pressed={pressed} aria-label={label} onClick={onClick} aria-keyshortcuts={shortcut}
      className={cn("grid size-8 place-items-center rounded-md text-fg-muted transition-colors duration-fast hover:bg-surface-3 hover:text-fg",
        pressed && "bg-surface-3 text-fg")}><Shown className="size-4" aria-hidden/></button>
  </TooltipTrigger><TooltipContent>{label} <Kbd className="ml-1">{shortcut}</Kbd></TooltipContent></Tooltip>;
}

/** Panel chrome: a 36 px title bar and an independently scrolling body. */
function PanelFrame({ region, onClose, closeLabel, className }: { region: Region; onClose?: () => void; closeLabel?: string; className?: string }) {
  return <section aria-label={region.label ?? region.title} className={cn("flex h-full min-h-0 flex-col overflow-hidden rounded-lg border border-border bg-surface-1", className)}>
    <div className="flex h-9 shrink-0 items-center gap-2 border-b border-border px-3">
      <h2 data-slot="panel-title" className="min-w-0 flex-1 truncate font-mono text-overline uppercase text-fg-subtle">{region.title}</h2>
      {region.actions}
      {onClose && <button type="button" onClick={onClose} aria-label={closeLabel}
        className="grid size-6 place-items-center rounded-sm text-fg-subtle hover:bg-surface-3 hover:text-fg"><ChevronDown className="size-3.5 rotate-90" aria-hidden/></button>}
    </div>
    <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden p-3">{region.content}</div>
  </section>;
}

/** Stacked section for layouts below lg: a disclosure header and inline content. */
function StackedSection({ region, defaultOpen, id }: { region: Region; defaultOpen: boolean; id: string }) {
  const [open, setOpen] = useState(defaultOpen);
  return <section aria-label={region.label ?? region.title} className="rounded-lg border border-border bg-surface-1">
    <h2 data-slot="panel-title" className="m-0">
      <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}
        className="flex h-11 w-full items-center gap-2 px-3 text-left font-mono text-overline uppercase text-fg-subtle">
        <span className="flex-1">{region.title}</span><ChevronDown className={cn("size-4 transition-transform duration-base", !open && "-rotate-90")} aria-hidden/>
      </button>
    </h2>
    {open && <div id={id} className="border-t border-border p-3">{region.content}</div>}
  </section>;
}

/**
 * IDE workspace (design-system/patterns/workspaces.md): controls · canvas (+ split analysis panel) · inspector.
 * ≥ lg: resizable, collapsible panels whose sizes persist under `devtrace.ui.explorer.<id>.*` (never in the URL).
 * < lg: canvas first, then collapsible stacked sections. Focus mode hides the app chrome and the side panels.
 * Single-key shortcuts ([ ] . Z Esc) only fire while focus is inside the canvas region (WCAG 2.1.4).
 */
export function IdeLayout({ id, left, right, bottom, center, toolbar, status }: {
  id: string; left: Region; right: Region; bottom?: Region; center: ReactNode; toolbar?: ReactNode; status?: ReactNode;
}) {
  const desktop = useMediaQuery(DESKTOP);
  const shell = useShell();
  const focus = shell.focusMode;
  const [leftOpen, setLeftOpen] = usePreference("explorer." + id + ".left", true, isBoolean);
  const [rightOpen, setRightOpen] = usePreference("explorer." + id + ".right", true, isBoolean);
  const [bottomOpen, setBottomOpen] = usePreference("explorer." + id + ".bottom", false, isBoolean);
  const showLeft = leftOpen && !focus, showBottom = !!bottom && bottomOpen && !focus, showRight = rightOpen;
  const panels = [...(showLeft ? ["left"] : []), "center", ...(showRight ? ["right"] : [])];
  const horizontal = usePersistentLayout("explorer." + id + ".layout", panels);
  const vertical = usePersistentLayout("explorer." + id + ".split", showBottom ? ["canvas", "bottom"] : ["canvas"]);
  const canvasRegion = useRef<HTMLDivElement>(null);
  const toggleFocus = () => shell.setFocusMode(value => !value);

  useHotkeys([
    { key: "[", handler: () => setLeftOpen(open => !open) },
    { key: "]", handler: () => setRightOpen(open => !open) },
    ...(bottom ? [{ key: ".", handler: () => setBottomOpen(open => !open) }] : []),
    { key: "z", handler: toggleFocus },
    { key: "?", handler: () => shell.shortcuts.setOpen(true) },
    { key: "Escape", when: () => focus, handler: () => shell.setFocusMode(false) }
  ], canvasRegion, true, desktop);

  const toggles = <div role="toolbar" aria-label="Workspace layout" className="flex items-center gap-0.5 rounded-md border border-border bg-surface-1 p-0.5">
    {desktop && <ToolbarToggle pressed={showLeft} onClick={() => { if (focus) shell.setFocusMode(false); setLeftOpen(!leftOpen || focus); }}
      label={showLeft ? "Hide controls panel" : "Show controls panel"} shortcut="[" icon={PanelLeft} activeIcon={PanelLeftClose}/>}
    {desktop && bottom && <ToolbarToggle pressed={showBottom} onClick={() => { if (focus) shell.setFocusMode(false); setBottomOpen(!bottomOpen || focus); }}
      label={showBottom ? "Hide analysis panel" : "Show analysis panel"} shortcut="." icon={PanelBottom} activeIcon={PanelBottomClose}/>}
    {desktop && <ToolbarToggle pressed={showRight} onClick={() => setRightOpen(!rightOpen)}
      label={showRight ? "Hide inspector panel" : "Show inspector panel"} shortcut="]" icon={PanelRight} activeIcon={PanelRightClose}/>}
    <ToolbarToggle pressed={focus} onClick={toggleFocus} label={focus ? "Exit focus mode" : "Enter focus mode"} shortcut="Z" icon={Maximize} activeIcon={Minimize}/>
  </div>;

  const head = <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
    <div className="min-w-0 flex-1">{status}</div>
    {toolbar}
    {toggles}
  </div>;

  if (!desktop) return <div className="space-y-3" data-layout="stacked">
    {head}
    <div ref={canvasRegion} className="h-[62vh] min-h-[420px]">{center}</div>
    <StackedSection id={id + "-controls"} region={left} defaultOpen/>
    <StackedSection id={id + "-inspector"} region={right} defaultOpen/>
    {bottom && <StackedSection id={id + "-analysis"} region={bottom} defaultOpen={false}/>}
  </div>;

  return <div className="flex h-full min-h-0 flex-col gap-2" data-layout="panels" data-focus={focus || undefined}>
    {head}
    <div className="flex min-h-0 flex-1">
      {!showLeft && <CollapsedRail side="left" label="Show controls panel" onClick={() => { shell.setFocusMode(false); setLeftOpen(true); }}/>}
      <ResizableGroup orientation="horizontal" defaultLayout={horizontal.defaultLayout} onLayoutChanged={horizontal.onLayoutChanged} className="min-h-0 flex-1">
        {showLeft && <ResizablePanel key="left" id="left" defaultSize="22%" minSize="240px" maxSize="32%">
          <PanelFrame region={left} onClose={() => setLeftOpen(false)} closeLabel="Hide controls panel"/></ResizablePanel>}
        {showLeft && <ResizableHandle key="left-handle" label="Resize controls panel"/>}
        <ResizablePanel key="center" id="center" minSize="30%">
          <div ref={canvasRegion} className="h-full min-h-0">
            <ResizableGroup orientation="vertical" defaultLayout={vertical.defaultLayout} onLayoutChanged={vertical.onLayoutChanged}>
              <ResizablePanel key="canvas" id="canvas" minSize="35%">{center}</ResizablePanel>
              {showBottom && <ResizableHandle key="bottom-handle" orientation="vertical" label="Resize analysis panel"/>}
              {showBottom && <ResizablePanel key="bottom" id="bottom" defaultSize="32%" minSize="140px" maxSize="65%">
                <AnimatePresence initial={false}>
                  <m.div className="h-full pt-0" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
                    <PanelFrame region={bottom!} onClose={() => setBottomOpen(false)} closeLabel="Hide analysis panel"/>
                  </m.div>
                </AnimatePresence>
              </ResizablePanel>}
            </ResizableGroup>
          </div>
        </ResizablePanel>
        {showRight && <ResizableHandle key="right-handle" label="Resize inspector panel"/>}
        {showRight && <ResizablePanel key="right" id="right" defaultSize="28%" minSize="300px" maxSize="42%">
          <PanelFrame region={right} onClose={() => setRightOpen(false)} closeLabel="Hide inspector panel"/></ResizablePanel>}
      </ResizableGroup>
      {!showRight && <CollapsedRail side="right" label="Show inspector panel" onClick={() => setRightOpen(true)}/>}
    </div>
  </div>;
}

/** 32 px rail left by a collapsed side panel, with an expand button (workspaces.md#rules). */
function CollapsedRail({ side, label, onClick }: { side: "left" | "right"; label: string; onClick: () => void }) {
  const Icon = side === "left" ? PanelLeft : PanelRight;
  return <div className={cn("flex w-8 shrink-0 flex-col items-center pt-1", side === "left" ? "mr-1" : "ml-1")}>
    <Tooltip><TooltipTrigger asChild>
      <button type="button" onClick={onClick} aria-label={label}
        className="grid size-8 place-items-center rounded-md border border-border bg-surface-1 text-fg-muted hover:bg-surface-3 hover:text-fg">
        <Icon className="size-4" aria-hidden/></button>
    </TooltipTrigger><TooltipContent side={side === "left" ? "right" : "left"}>{label}</TooltipContent></Tooltip>
  </div>;
}
