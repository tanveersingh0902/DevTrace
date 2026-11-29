import { useEffect, useSyncExternalStore } from "react";
import { auth } from "../../lib/api-client";

export function useAuth() {
  const state = useSyncExternalStore(auth.subscribe, auth.snapshot);
  useEffect(() => { void auth.initialize(); }, []);
  return state;
}

export function destination(state: unknown): string {
  const path = (state as { from?: unknown } | null)?.from;
  if (typeof path !== "string") return "/dashboard";
  // Explorer deep links keep a bounded query of plain parameter characters; other routes keep only the path.
  const explorer = /^\/projects\/[a-zA-Z0-9-]+\/repositories\/[a-zA-Z0-9-]+\/runs\/[a-zA-Z0-9-]+(?:\?[A-Za-z0-9=&,_-]{0,1000})?$/;
  if (explorer.test(path)) return path;
  const bare = path.split("?")[0];
  return /^\/(dashboard|projects\/[a-zA-Z0-9-]+(?:\/(settings|members|repositories(?:\/[a-zA-Z0-9-]+)?))?)$/.test(bare)
    ? bare : "/dashboard";
}
