import { isValidElement, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Command } from "cmdk";
import { useLocation, useNavigate } from "react-router-dom";
import {
  ArrowRight, Box, CircleHelp, Copy, CornerDownLeft, FileCode2, FolderGit2, Keyboard, LayoutGrid, LogOut, Monitor, Moon,
  Package, PanelLeft, Plus, Search, Shapes, Sun, type LucideIcon
} from "lucide-react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Kbd } from "@/components/patterns/Primitives";
import { notify } from "@/lib/notify";
import { overlayClass } from "@/components/ui/dialog";
import { auth } from "@/lib/api-client";
import { cn } from "@/lib/cn";
import type { GraphNode, GraphNodeKind, Project, Repository } from "@/lib/contracts";
import { errorMessage } from "@/lib/errors";
import { MOD_LABEL } from "@/lib/hotkeys";
import { useTheme } from "@/lib/theme";
import { useAuth } from "@/features/auth/useAuth";
import { graph } from "@/features/explorer/api";
import { nodeKindLabel, safeText, shortId } from "@/features/explorer/labels";
import { projects as projectApi } from "@/features/projects/api";
import { repositories as repositoryApi } from "@/features/repositories/api";
import { useShell, type Command as ShellCommand } from "./context";
import { projectItems } from "./Navigation";

const EXPLORER = /^\/projects\/([a-zA-Z0-9-]+)\/repositories\/([a-zA-Z0-9-]+)\/runs\/([a-zA-Z0-9-]+)$/;
const kindIcon: Record<GraphNodeKind, LucideIcon> = { file: FileCode2, module: Box, symbol: Shapes, external: Package, unresolved: CircleHelp };
const KIND_STRIPE: Record<GraphNodeKind, string> = {
  file: "bg-graph-file", module: "bg-graph-module", symbol: "bg-graph-symbol", external: "bg-graph-external", unresolved: "bg-graph-unresolved"
};

type Loaded<T> = { items?: T[]; error?: string };

function useLoad<T>(key: string | undefined, load: () => Promise<{ data: { items: T[] } }>): Loaded<T> {
  const [state, setState] = useState<Loaded<T> & { key?: string }>({});
  useEffect(() => {
    if (!key) return;
    let active = true;
    load().then(({ data }) => { if (active) setState({ key, items: data.items }); },
      cause => { if (active) setState({ key, error: errorMessage(cause) }); });
    return () => { active = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return state.key === key ? state : {};
}

/** Debounced server-side graph node search for explorer routes (existing endpoint, aborts stale requests). */
function useGraphSearch(scope: { projectId: string; runId: string } | undefined, term: string) {
  const [state, setState] = useState<{ term?: string; nodes?: GraphNode[]; error?: string; total?: number }>({});
  useEffect(() => {
    const query = term.trim().slice(0, 200);
    if (!scope || query.length < 2) return;
    const controller = new AbortController();
    const handle = setTimeout(() => {
      graph.search(scope.projectId, scope.runId, query, controller.signal).then(
        ({ data }) => setState({ term: query, nodes: data.nodes, total: data.total }),
        cause => { if (!controller.signal.aborted) setState({ term: query, error: errorMessage(cause) }); });
    }, 300);
    return () => { clearTimeout(handle); controller.abort(); };
  }, [scope, term]);
  const query = term.trim().slice(0, 200);
  return scope && query.length >= 2 ? (state.term === query ? state : { term: query, searching: true as const }) : undefined;
}

/** Visible text of an item's children, so cmdk can filter on what the user reads rather than on internal IDs. */
function textOf(node: ReactNode): string {
  if (node === null || node === undefined || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (isValidElement<{ children?: ReactNode }>(node)) return textOf(node.props.children);
  return "";
}

function Item({ icon: Icon, children, onSelect, value, keywords, shortcut, hint, forceMount }: {
  icon?: LucideIcon; children: ReactNode; onSelect: () => void; value: string; keywords?: string[]; shortcut?: string[];
  hint?: ReactNode; forceMount?: boolean;
}) {
  // `value` stays a unique ID (two projects may share a name); the label and keywords drive filtering.
  return <Command.Item value={value} keywords={[textOf(children), ...(keywords ?? [])]} onSelect={onSelect} forceMount={forceMount}
    className="group relative flex min-h-10 cursor-default select-none items-center gap-3 rounded-md px-3 py-2 text-body text-fg-muted outline-none
      transition-colors duration-fast data-[selected=true]:bg-surface-3 data-[selected=true]:text-fg">
    {Icon && <Icon className="size-4 shrink-0 text-fg-subtle group-data-[selected=true]:text-brand-fg" aria-hidden/>}
    <span className="min-w-0 flex-1 truncate">{children}</span>
    {hint}
    {shortcut && <span className="flex gap-0.5" aria-hidden>{shortcut.map(key => <Kbd key={key}>{key}</Kbd>)}</span>}
  </Command.Item>;
}

const groupClass = "px-1.5 pb-1 [&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:pt-3 " +
  "[&_[cmdk-group-heading]]:font-mono [&_[cmdk-group-heading]]:text-overline [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:text-fg-subtle";

function Row({ children }: { children: ReactNode }) {
  return <div className="px-3 py-2 text-small text-fg-subtle">{children}</div>;
}

/**
 * Ctrl/⌘ K command palette (patterns/command-palette.md). Reaches existing routes and actions only, through existing
 * endpoints: the first page of projects, the current project's repositories, and graph node search on explorer routes.
 */
export default function CommandPalette() {
  const { palette, project, commands, shortcuts } = useShell();
  const { user } = useAuth();
  const { setTheme } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();
  const [search, setSearch] = useState("");
  const returnFocus = useRef<HTMLElement | null>(null);
  const pendingAction = useRef<(() => void) | null>(null);
  const open = palette.open;
  const explorerMatch = EXPLORER.exec(location.pathname);
  const scope = useMemo(() => explorerMatch && location.search.indexOf("view=flow") < 0
    ? { projectId: explorerMatch[1], runId: explorerMatch[3] } : undefined, [explorerMatch?.[1], explorerMatch?.[3], location.search]); // eslint-disable-line react-hooks/exhaustive-deps

  const projectList = useLoad<Project>(open ? "projects" : undefined, () => projectApi.list());
  const repositoryList = useLoad<Repository>(open && project ? "repos:" + project.id : undefined, () => repositoryApi.list(project!.id));
  const nodes = useGraphSearch(open ? scope : undefined, search);

  useEffect(() => { if (!open) setSearch(""); }, [open]);

  function run(action: () => void) {
    pendingAction.current = action;
    palette.setOpen(false);
  }
  const contextual = useMemo(() => {
    const groups = new Map<string, ShellCommand[]>();
    for (const list of commands.values()) for (const command of list) {
      groups.set(command.group, [...(groups.get(command.group) ?? []), command]);
    }
    return [...groups.entries()];
  }, [commands]);

  return <DialogPrimitive.Root open={open} onOpenChange={palette.setOpen}>
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className={overlayClass}/>
      <DialogPrimitive.Content aria-describedby={undefined} data-slot="command-palette"
        onOpenAutoFocus={() => {
          returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        }}
        onCloseAutoFocus={event => {
          // There is no Radix Trigger for the global shortcut. Restore its actual origin,
          // then run actions only once the exit animation and focus trap have finished.
          event.preventDefault();
          if (returnFocus.current?.isConnected) returnFocus.current.focus();
          const action = pendingAction.current;
          pendingAction.current = null;
          action?.();
        }}
        className="fixed left-1/2 top-[12vh] z-modal w-[calc(100vw-2rem)] max-w-[640px] -translate-x-1/2 overflow-hidden rounded-xl border
          border-border-strong bg-surface-2 text-fg shadow-lg duration-base ease-emphasized data-[state=open]:animate-in data-[state=closed]:animate-out
          data-[state=open]:fade-in-0 data-[state=closed]:fade-out-0 data-[state=open]:zoom-in-[0.98] data-[state=open]:slide-in-from-top-2">
        <DialogPrimitive.Title className="sr-only">Command palette</DialogPrimitive.Title>
        {/* cmdk's Ctrl+K Vim binding prevents the global palette toggle from receiving the key. */}
        <Command label="Command palette" loop vimBindings={false} className="flex max-h-[min(60vh,520px)] flex-col">
          <div className="flex items-center gap-3 border-b border-border px-4">
            <Search className="size-4 shrink-0 text-fg-subtle" aria-hidden/>
            <Command.Input value={search} onValueChange={setSearch} maxLength={200}
              placeholder={scope ? "Search graph nodes, projects or commands…" : "Type a command or search…"}
              className="h-12 min-w-0 flex-1 bg-transparent text-body-lg text-fg outline-none placeholder:text-fg-subtle"/>
            <Kbd>Esc</Kbd>
          </div>
          <Command.List className="min-h-0 overflow-y-auto overscroll-contain pb-2">
            <Command.Empty><Row>No matching commands.</Row></Command.Empty>

            {nodes && <Command.Group heading={"Graph nodes · run " + shortId(scope!.runId)} className={groupClass} forceMount>
              {"searching" in nodes ? <Command.Loading><Row>Searching…</Row></Command.Loading> :
                nodes.error ? <Row><span role="alert" className="text-danger">{nodes.error}</span></Row> :
                !nodes.nodes?.length ? <Row>No graph nodes match “{safeText(nodes.term, 60)}”.</Row> :
                nodes.nodes.map(node => <Item key={node.id} value={"node:" + node.id} forceMount icon={kindIcon[node.kind]}
                  onSelect={() => run(() => navigate(location.pathname + "?center=" + encodeURIComponent(node.id) +
                    "&depth=1&dir=both&node=" + encodeURIComponent(node.id)))}
                  hint={<span className="hidden max-w-[40%] truncate font-mono text-code-sm text-fg-subtle sm:block" title={safeText(node.path, 1000)}>
                    {safeText(node.path, 120)}</span>}>
                  <span className={cn("absolute inset-y-2 left-0.5 w-0.5 rounded-full", KIND_STRIPE[node.kind])} aria-hidden/>
                  {safeText(node.label, 80)}<span className="sr-only"> · {nodeKindLabel[node.kind]}</span>
                </Item>)}
              {nodes && !("searching" in nodes) && nodes.total !== undefined && nodes.nodes && nodes.total > nodes.nodes.length &&
                <Row>Showing the first {nodes.nodes.length} of {nodes.total} matches.</Row>}
            </Command.Group>}

            <Command.Group heading="Navigation" className={groupClass}>
              <Item icon={LayoutGrid} value="nav:projects" keywords={["dashboard", "home"]} onSelect={() => run(() => navigate("/dashboard"))}>Projects</Item>
              {project && projectItems(project).map(item => <Item key={item.to} icon={item.icon} value={"nav:" + item.to}
                onSelect={() => run(() => navigate(item.to))}>{safeText(project.name, 60)} · {item.label}</Item>)}
            </Command.Group>

            {contextual.map(([group, list]) => <Command.Group key={group} heading={group} className={groupClass}>
              {list.map(command => <Item key={command.id} icon={command.icon} value={"cmd:" + command.id} keywords={command.keywords}
                shortcut={command.shortcut} onSelect={() => run(command.run)}>{command.label}</Item>)}
            </Command.Group>)}

            {project && <Command.Group heading={"Repositories · " + safeText(project.name, 40)} className={groupClass}>
              {repositoryList.error ? <Row><span role="alert" className="text-danger">{repositoryList.error}</span></Row> :
                !repositoryList.items ? <Command.Loading><Row>Loading repositories…</Row></Command.Loading> :
                repositoryList.items.map(repository => <Item key={repository.id} icon={FolderGit2} value={"repo:" + repository.id}
                  keywords={[safeText(repository.name, 120), safeText(repository.source_url, 200)]}
                  onSelect={() => run(() => navigate("/projects/" + project.id + "/repositories/" + repository.id))}
                  hint={<ArrowRight className="size-3.5 text-fg-subtle" aria-hidden/>}>{safeText(repository.name, 80)}</Item>)}
            </Command.Group>}

            <Command.Group heading="Projects" className={groupClass}>
              {projectList.error ? <Row><span role="alert" className="text-danger">{projectList.error}</span></Row> :
                !projectList.items ? <Command.Loading><Row>Loading projects…</Row></Command.Loading> :
                projectList.items.map(item => <Item key={item.id} icon={LayoutGrid} value={"project:" + item.id}
                  keywords={[safeText(item.name, 120)]} onSelect={() => run(() => navigate("/projects/" + item.id))}
                  hint={<span className="font-mono text-code-sm text-fg-subtle">{item.role}</span>}>{safeText(item.name, 80)}</Item>)}
            </Command.Group>

            <Command.Group heading="Actions" className={groupClass}>
              <Item icon={Plus} value="action:new-project" keywords={["create"]}
                onSelect={() => run(() => navigate("/dashboard", { state: { create: true } }))}>New project</Item>
              {user && <Item icon={Copy} value="action:copy-id" keywords={["account", "uuid"]} onSelect={() => run(() => {
                navigator.clipboard?.writeText(user.id).then(() => notify.success("Account ID copied"), () => undefined);
              })}>Copy account ID</Item>}
              <Item icon={PanelLeft} value="action:toggle-rail" shortcut={[MOD_LABEL, "B"]} keywords={["sidebar", "navigation", "collapse"]}
                onSelect={() => run(() => window.dispatchEvent(new CustomEvent("devtrace:toggle-rail")))}>Toggle navigation</Item>
              <Item icon={Moon} value="action:theme-dark" keywords={["appearance"]} onSelect={() => run(() => setTheme("dark"))}>Theme: Dark</Item>
              <Item icon={Sun} value="action:theme-light" keywords={["appearance"]} onSelect={() => run(() => setTheme("light"))}>Theme: Light</Item>
              <Item icon={Monitor} value="action:theme-system" keywords={["appearance"]} onSelect={() => run(() => setTheme("system"))}>Theme: System</Item>
              <Item icon={Keyboard} value="action:shortcuts" shortcut={["?"]} onSelect={() => run(() => shortcuts.setOpen(true))}>Keyboard shortcuts</Item>
              <Item icon={LogOut} value="action:sign-out" onSelect={() => run(() => void auth.logout())}>Sign out</Item>
            </Command.Group>
          </Command.List>
          <div className="flex items-center gap-4 border-t border-border px-4 py-2 text-caption text-fg-subtle" aria-hidden>
            <span className="flex items-center gap-1"><Kbd>↑</Kbd><Kbd>↓</Kbd> to navigate</span>
            <span className="flex items-center gap-1"><Kbd><CornerDownLeft className="size-3"/></Kbd> to select</span>
            <span className="ml-auto">Only existing pages and actions</span>
          </div>
        </Command>
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  </DialogPrimitive.Root>;
}
