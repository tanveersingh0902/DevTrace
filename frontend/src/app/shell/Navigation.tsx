import { useState } from "react";
import { NavLink, useMatch, useNavigate, useResolvedPath } from "react-router-dom";
import {
  ChevronsLeft, ChevronsRight, ChevronsUpDown, FolderGit2, LayoutDashboard, LayoutGrid, Settings, Users, type LucideIcon
} from "lucide-react";
import { BrandLink } from "@/components/Brand";
import { Kbd } from "@/components/patterns/Primitives";
import { Badge } from "@/components/ui/badge";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/cn";
import type { Project } from "@/lib/contracts";
import { errorMessage } from "@/lib/errors";
import { MOD_LABEL } from "@/lib/hotkeys";
import { projects as projectApi } from "@/features/projects/api";
import { safeText } from "@/features/explorer/labels";
import { useShell } from "./context";

type Item = { to: string; label: string; icon: LucideIcon; end?: boolean };

export function projectItems(project: Project): Item[] {
  const base = "/projects/" + project.id;
  const items: Item[] = [
    { to: base, label: "Overview", icon: LayoutDashboard, end: true },
    { to: base + "/repositories", label: "Repositories", icon: FolderGit2 },
    { to: base + "/members", label: "Members", icon: Users }
  ];
  if (project.role === "OWNER" || project.role === "ADMIN") items.push({ to: base + "/settings", label: "Settings", icon: Settings });
  return items;
}

/** Rail item: surface-3 + 2 px trace line on the current page (patterns/navigation.md). */
function RailLink({ item, collapsed, onNavigate }: { item: Item; collapsed: boolean; onNavigate?: () => void }) {
  const Icon = item.icon;
  const resolved = useResolvedPath(item.to);
  const active = !!useMatch({ path: resolved.pathname, end: item.end ?? false });
  const link = <NavLink to={item.to} end={item.end} onClick={onNavigate} aria-label={collapsed ? item.label : undefined}
    className={cn("group/rail relative flex h-9 items-center gap-3 rounded-md px-2.5 text-body text-fg-muted " +
      "transition-colors duration-fast hover:bg-surface-3 hover:text-fg", collapsed && "justify-center px-0",
      active && "bg-surface-3 font-medium text-fg")}>
    {({ isActive }) => <>
      {isActive && <span aria-hidden className="absolute inset-y-1.5 left-0 w-0.5 rounded-full bg-trace"/>}
      <Icon className={cn("size-4 shrink-0", isActive ? "text-brand-fg" : "text-fg-subtle group-hover/rail:text-fg-muted")} aria-hidden/>
      {!collapsed && <span className="truncate">{item.label}</span>}
    </>}
  </NavLink>;
  if (!collapsed) return link;
  return <Tooltip><TooltipTrigger asChild>{link}</TooltipTrigger><TooltipContent side="right">{item.label}</TooltipContent></Tooltip>;
}

/** Popover listing the first page of the user's projects (existing `GET /projects`, 12 items). */
function ProjectSwitcher({ project, collapsed }: { project: Project; collapsed: boolean }) {
  const navigate = useNavigate();
  const [state, setState] = useState<{ items?: Project[]; error?: string; more?: boolean }>({});
  function load(open: boolean) {
    if (!open || state.items) return;
    projectApi.list().then(({ data }) => setState({ items: data.items, more: !!data.next_cursor }),
      cause => setState({ error: errorMessage(cause) }));
  }
  const name = safeText(project.name, 80);
  return <DropdownMenu onOpenChange={load}>
    <DropdownMenuTrigger aria-label={collapsed ? "Switch project (current: " + name + ")" : undefined} className={cn(
      "flex w-full min-w-0 items-center gap-2 rounded-md border border-border bg-surface-1 text-left text-body text-fg transition-colors " +
      "duration-fast hover:border-border-strong hover:bg-surface-2", collapsed ? "size-9 justify-center p-0" : "h-9 px-2.5")}>
      <span aria-hidden className="grid size-5 shrink-0 place-items-center rounded-sm bg-brand-soft font-mono text-[11px] font-semibold text-brand-fg">
        {name.slice(0, 1).toUpperCase()}</span>
      {!collapsed && <><span className="min-w-0 flex-1 truncate"><span className="sr-only">Switch project, current: </span>{name}</span>
        <ChevronsUpDown className="size-3.5 shrink-0 text-fg-subtle" aria-hidden/></>}
    </DropdownMenuTrigger>
    <DropdownMenuContent align="start" side={collapsed ? "right" : "bottom"} className="w-64">
      <DropdownMenuLabel>Switch project</DropdownMenuLabel>
      {state.error ? <p role="alert" className="px-2 py-1.5 text-small text-danger">{state.error}</p> : !state.items ?
        <div className="space-y-1.5 p-2" aria-label="Loading projects"><Skeleton className="h-4 w-4/5"/><Skeleton className="h-4 w-3/5"/></div> :
        state.items.map(item => <DropdownMenuItem key={item.id} onSelect={() => navigate("/projects/" + item.id)}
          aria-current={item.id === project.id || undefined}>
          <span className="min-w-0 flex-1 truncate">{safeText(item.name, 80)}</span>
          <Badge mono className="ml-auto">{item.role}</Badge>
        </DropdownMenuItem>)}
      <DropdownMenuSeparator/>
      <DropdownMenuItem onSelect={() => navigate("/dashboard")}><LayoutGrid aria-hidden/>
        {state.more ? "All projects (more on the dashboard)" : "All projects"}</DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>;
}

/** Navigation body shared by the desktop rail and the mobile sheet. */
export function NavigationBody({ collapsed, onNavigate }: { collapsed: boolean; onNavigate?: () => void }) {
  const { project } = useShell();
  return <nav aria-label="Primary" className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto overflow-x-hidden px-2 py-3">
    <RailLink item={{ to: "/dashboard", label: "Projects", icon: LayoutGrid }} collapsed={collapsed} onNavigate={onNavigate}/>
    {project && <div className="mt-4 space-y-1">
      {!collapsed && <p className="truncate px-2.5 pb-1 font-mono text-overline uppercase text-fg-subtle">Project</p>}
      <ProjectSwitcher project={project} collapsed={collapsed}/>
      <div className="space-y-0.5 pt-1">
        {projectItems(project).map(item => <RailLink key={item.to} item={item} collapsed={collapsed} onNavigate={onNavigate}/>)}
      </div>
    </div>}
  </nav>;
}

/** Desktop rail: 240 px, or 56 px collapsed (Ctrl/⌘ B). Width changes animate (instant under reduced motion). */
export function Rail({ collapsed, onToggle }: { collapsed: boolean; onToggle: () => void }) {
  const Toggle = collapsed ? ChevronsRight : ChevronsLeft;
  return <aside data-collapsed={collapsed} className={cn(
    "sticky top-0 z-rail hidden h-dvh shrink-0 flex-col border-r border-border bg-surface-1/60 transition-[width] duration-slow ease-emphasized md:flex",
    collapsed ? "w-rail-collapsed" : "w-rail")}>
    <div className={cn("flex h-header shrink-0 items-center border-b border-border", collapsed ? "justify-center px-2" : "px-4")}>
      <BrandLink collapsed={collapsed}/>
    </div>
    <NavigationBody collapsed={collapsed}/>
    <div className={cn("shrink-0 border-t border-border p-2", collapsed && "flex justify-center")}>
      <Tooltip>
        <TooltipTrigger asChild>
          <button type="button" onClick={onToggle} aria-label={collapsed ? "Expand navigation" : undefined}
            aria-keyshortcuts={(MOD_LABEL === "⌘" ? "Meta" : "Control") + "+B"}
            className={cn("flex h-8 items-center gap-2 rounded-md text-small text-fg-subtle transition-colors duration-fast hover:bg-surface-3 hover:text-fg",
              collapsed ? "w-9 justify-center" : "w-full px-2.5")}>
            <Toggle className="size-4" aria-hidden/>
            {!collapsed && <><span className="flex-1 text-left">Collapse<span className="sr-only"> navigation</span></span>
              <span aria-hidden className="flex gap-0.5"><Kbd>{MOD_LABEL}</Kbd><Kbd>B</Kbd></span></>}
          </button>
        </TooltipTrigger>
        <TooltipContent side="right">{collapsed ? "Expand navigation" : "Collapse navigation"} ({MOD_LABEL}+B)</TooltipContent>
      </Tooltip>
    </div>
  </aside>;
}
