import { useEffect, useState } from "react";
import { errorMessage } from "../../lib/errors";

// Callers memoize load against the current resource and cursor.
export function useResource<T>(load: () => Promise<{ data: T }>) {
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<{ load: typeof load; revision: number; data?: T; error?: string }>();
  useEffect(() => {
    let active = true;
    load().then(({ data }) => { if (active) setResult({ load, revision, data }); },
      cause => { if (active) setResult({ load, revision, error: errorMessage(cause) }); });
    return () => { active = false; };
  }, [load, revision]);
  const current = result?.load === load && result.revision === revision ? result : undefined;
  return { data: current?.data, error: current?.error, reload: () => setRevision(n => n + 1) };
}
