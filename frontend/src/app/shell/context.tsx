import {
  createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type PropsWithChildren, type ReactNode
} from "react";
import type { LucideIcon } from "lucide-react";
import type { Project } from "@/lib/contracts";

export type Crumb = { label: string; to?: string; loading?: boolean };

/** A command contributed by the current page (for example explorer canvas actions). */
export type Command = {
  id: string;
  label: string;
  group: string;
  icon?: LucideIcon;
  shortcut?: string[];
  keywords?: string[];
  run: () => void;
};

type ShellState = {
  crumbs: Crumb[];
  project?: Project;
  commands: Map<string, Command[]>;
  setCrumbs: (crumbs: Crumb[]) => void;
  setProject: (project: Project | undefined) => void;
  setCommands: (owner: string, commands: Command[] | undefined) => void;
  /** Explorer focus mode hides the rail and header so the canvas takes the viewport. */
  focusMode: boolean;
  setFocusMode: (value: boolean | ((previous: boolean) => boolean)) => void;
  palette: { open: boolean; setOpen: (open: boolean) => void };
  shortcuts: { open: boolean; setOpen: (open: boolean) => void };
  extra?: ReactNode;
};

const ShellContext = createContext<ShellState | null>(null);

export function ShellProvider({ children }: PropsWithChildren) {
  const [crumbs, setCrumbs] = useState<Crumb[]>([]);
  const [project, setProject] = useState<Project>();
  const [commands, setCommandMap] = useState(() => new Map<string, Command[]>());
  const [focusMode, setFocusMode] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const setCommands = useCallback((owner: string, list: Command[] | undefined) => setCommandMap(previous => {
    const next = new Map(previous);
    if (list?.length) next.set(owner, list); else next.delete(owner);
    return next;
  }), []);
  const value = useMemo<ShellState>(() => ({
    crumbs, setCrumbs, project, setProject, commands, setCommands, focusMode, setFocusMode,
    palette: { open: paletteOpen, setOpen: setPaletteOpen }, shortcuts: { open: shortcutsOpen, setOpen: setShortcutsOpen }
  }), [crumbs, project, commands, setCommands, focusMode, paletteOpen, shortcutsOpen]);
  return <ShellContext.Provider value={value}>{children}</ShellContext.Provider>;
}

/** Shell state, or a no-op stand-in when a page renders outside the shell (tests of isolated components). */
export function useShell(): ShellState {
  const context = useContext(ShellContext);
  if (context) return context;
  return fallback;
}
const noop = () => {};
const fallback: ShellState = {
  crumbs: [], commands: new Map(), setCrumbs: noop, setProject: noop, setCommands: noop, focusMode: false, setFocusMode: noop,
  palette: { open: false, setOpen: noop }, shortcuts: { open: false, setOpen: noop }
};

/**
 * Publishes the page's breadcrumbs and sets `document.title` (A-04). The last crumb is the current page. Only the
 * leaf page of a route calls this, so nested pages never overwrite each other.
 */
export function usePageMeta(crumbs: Crumb[], enabled = true) {
  const { setCrumbs } = useShell();
  const key = JSON.stringify(crumbs);
  useEffect(() => {
    if (!enabled) return;
    const list = JSON.parse(key) as Crumb[];
    setCrumbs(list);
    const named = list.filter(crumb => !crumb.loading).map(crumb => crumb.label);
    document.title = named.length ? [...named].reverse().slice(0, 3).join(" · ") + " · DevTrace" : "DevTrace";
  }, [key, enabled, setCrumbs]);
}

/** Makes the loaded project available to the rail, switcher and command palette. */
export function useShellProject(project: Project | undefined) {
  const { setProject } = useShell();
  useEffect(() => {
    setProject(project);
  }, [project, setProject]);
  useEffect(() => () => setProject(undefined), [setProject]);
}

/** Registers contextual commands for the command palette while the component is mounted. */
export function useCommands(owner: string, commands: Command[]) {
  const { setCommands } = useShell();
  const latest = useRef(commands);
  latest.current = commands;
  const signature = commands.map(command => command.id + ":" + command.label).join("|");
  useEffect(() => {
    // Commands call through `latest` so handlers always see current state without re-registering.
    setCommands(owner, latest.current.map(command => ({ ...command, run: () => latest.current.find(c => c.id === command.id)?.run() })));
  }, [owner, signature, setCommands]);
  useEffect(() => () => setCommands(owner, undefined), [owner, setCommands]);
}
