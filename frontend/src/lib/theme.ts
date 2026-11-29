import { useSyncExternalStore } from "react";

/** User preference. "system" follows the operating system. Keep in sync with the inline script in index.html. */
export type ThemePreference = "dark" | "light" | "system";
export type ResolvedTheme = "dark" | "light";

export const THEME_STORAGE_KEY = "devtrace.ui.theme";
export const DEFAULT_THEME: ThemePreference = "dark";
const QUERY = "(prefers-color-scheme: light)";

type Snapshot = { preference: ThemePreference; resolved: ResolvedTheme };
const listeners = new Set<() => void>();
let snapshot: Snapshot | undefined;

const isPreference = (value: unknown): value is ThemePreference => value === "dark" || value === "light" || value === "system";

function readPreference(): ThemePreference {
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    return isPreference(saved) ? saved : DEFAULT_THEME;
  } catch {
    return DEFAULT_THEME;
  }
}

function systemTheme(): ResolvedTheme {
  return typeof window.matchMedia === "function" && window.matchMedia(QUERY).matches ? "light" : "dark";
}

function apply(preference: ThemePreference) {
  const resolved = preference === "system" ? systemTheme() : preference;
  const root = document.documentElement;
  root.setAttribute("data-theme", resolved);
  root.style.colorScheme = resolved;
  if (snapshot?.preference !== preference || snapshot.resolved !== resolved) {
    snapshot = { preference, resolved };
    listeners.forEach(listener => listener());
  }
}

let started = false, wired = false;
function start() {
  if (started) return;
  started = true;
  apply(readPreference());
  if (wired) return;
  wired = true;
  if (typeof window.matchMedia === "function") {
    const media = window.matchMedia(QUERY);
    media.addEventListener?.("change", () => { if (snapshot?.preference === "system") apply("system"); });
  }
  // Another tab changed the preference.
  window.addEventListener("storage", event => {
    if (event.key === THEME_STORAGE_KEY || event.key === null) apply(readPreference());
  });
}

export const theme = {
  snapshot(): Snapshot {
    start();
    return snapshot!;
  },
  subscribe(listener: () => void) {
    start();
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  },
  set(preference: ThemePreference) {
    try { window.localStorage.setItem(THEME_STORAGE_KEY, preference); } catch { /* storage unavailable: session only */ }
    apply(preference);
  },
  /** Test helper: re-reads storage and the media query. */
  reset() {
    started = false;
    snapshot = undefined;
    start();
  }
};

export function useTheme() {
  const state = useSyncExternalStore(theme.subscribe, theme.snapshot, theme.snapshot);
  return { ...state, setTheme: theme.set };
}

/** True when the user asked the OS for reduced motion. */
export function prefersReducedMotion(): boolean {
  return typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}
