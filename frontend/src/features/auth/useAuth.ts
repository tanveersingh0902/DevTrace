import { useEffect, useSyncExternalStore } from "react";
import { auth } from "../../lib/api-client";

export function useAuth() {
  const state = useSyncExternalStore(auth.subscribe, auth.snapshot);
  useEffect(() => { void auth.initialize(); }, []);
  return state;
}

export function destination(state: unknown): string {
  const path = (state as { from?: unknown } | null)?.from;
  return typeof path === "string" && /^\/(dashboard|projects\/[a-zA-Z0-9-]+(?:\/(settings|members|repositories(?:\/[a-zA-Z0-9-]+)?))?)$/.test(path)
    ? path : "/dashboard";
}
