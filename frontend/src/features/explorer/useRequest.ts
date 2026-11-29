import { useEffect, useRef, useState } from "react";
import { errorCode, errorMessage } from "../../lib/errors";

type Result<T> = { key: string; data?: T; error?: string; code?: string };

/**
 * Load a resource for `key`. A new key aborts the request in flight, and a response can only be stored
 * under the key it was requested for, so a slow earlier response never replaces a newer one. The last
 * successful value stays available as `previous` so views can keep showing it while the next one loads.
 */
export function useRequest<T>(key: string | undefined, load: (signal: AbortSignal) => Promise<{ data: T }>) {
  const [result, setResult] = useState<Result<T>>();
  const [revision, setRevision] = useState(0);
  const previous = useRef<T>();
  const loader = useRef(load);
  loader.current = load;
  useEffect(() => {
    if (key === undefined) return;
    const controller = new AbortController();
    const requested = key + "#" + revision;
    loader.current(controller.signal).then(({ data }) => {
      if (controller.signal.aborted) return;
      previous.current = data;
      setResult({ key: requested, data });
    }, cause => {
      if (controller.signal.aborted) return;
      setResult({ key: requested, error: errorMessage(cause), code: errorCode(cause) });
    });
    return () => controller.abort();
  }, [key, revision]);
  const current = key !== undefined && result?.key === key + "#" + revision ? result : undefined;
  return {
    data: current?.data, error: current?.error, code: current?.code,
    loading: key !== undefined && !current, previous: previous.current,
    reload: () => setRevision(n => n + 1)
  };
}
