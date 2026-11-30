import { useSyncExternalStore } from "react";

/**
 * Persistent UI preferences (design-system/patterns/navigation.md, workspaces.md). Every key lives under the
 * `devtrace.ui.` prefix in localStorage. Preferences are cosmetic: they never hold data, credentials or URL state.
 * Storage failures (private mode, quota) degrade to in-memory values for the session.
 */
export const PREFIX = "devtrace.ui.";

type Listener = () => void;
const listeners = new Map<string, Set<Listener>>();
const memory = new Map<string, unknown>();

function read<T>(key: string, fallback: T, valid: (value: unknown) => value is T): T {
  if (memory.has(key)) return memory.get(key) as T;
  let value: T = fallback;
  try {
    const raw = window.localStorage.getItem(PREFIX + key);
    if (raw !== null) {
      const parsed: unknown = JSON.parse(raw);
      if (valid(parsed)) value = parsed;
    }
  } catch { /* unreadable or malformed: use the fallback */ }
  memory.set(key, value);
  return value;
}

export function setPreference<T>(key: string, value: T) {
  memory.set(key, value);
  try { window.localStorage.setItem(PREFIX + key, JSON.stringify(value)); } catch { /* session only */ }
  listeners.get(key)?.forEach(listener => listener());
}

export function getPreference<T>(key: string, fallback: T, valid: (value: unknown) => value is T): T {
  return read(key, fallback, valid);
}

/** Test helper: forget cached values so the next read comes from storage. */
export function resetPreferences() {
  memory.clear();
}

if (typeof window !== "undefined") {
  // Another tab changed a preference.
  window.addEventListener("storage", event => {
    if (!event.key?.startsWith(PREFIX)) return;
    const key = event.key.slice(PREFIX.length);
    memory.delete(key);
    listeners.get(key)?.forEach(listener => listener());
  });
}

export const isBoolean = (value: unknown): value is boolean => typeof value === "boolean";

/** A typed, persisted preference shared by every component that reads it. */
export function usePreference<T>(key: string, fallback: T, valid: (value: unknown) => value is T) {
  const subscribe = (listener: Listener) => {
    let set = listeners.get(key);
    if (!set) listeners.set(key, set = new Set());
    set.add(listener);
    return () => { set!.delete(listener); };
  };
  const snapshot = () => read(key, fallback, valid);
  const value = useSyncExternalStore(subscribe, snapshot, snapshot);
  return [value, (next: T | ((previous: T) => T)) => {
    const current = read(key, fallback, valid);
    setPreference(key, typeof next === "function" ? (next as (previous: T) => T)(current) : next);
  }] as const;
}
