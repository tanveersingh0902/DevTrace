import { useEffect, useRef, useState } from "react";
import { errorMessage } from "../../lib/errors";
import { polling } from "../repositories/useJobPolling";

type State<T> = { key?: string; data?: T; error?: string; exhausted?: boolean };

/**
 * Poll a resource while `active(data)` holds, then call onSettled once and stop. Uses the same bounded,
 * geometrically growing schedule as import polling. Each request is aborted on unmount or when the key
 * changes, and responses for an earlier key are discarded.
 */
export function usePolling<T>(key: string | undefined, load: (signal: AbortSignal) => Promise<{ data: T }>,
  active: (data: T) => boolean, onSettled?: (data: T) => void) {
  const [state, setState] = useState<State<T>>({});
  const [resume, setResume] = useState(0);
  const loader = useRef(load);
  const isActive = useRef(active);
  const settled = useRef(onSettled);
  loader.current = load; isActive.current = active; settled.current = onSettled;
  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let delay = polling.initialMs, polls = 0, failures = 0;
    async function tick() {
      polls++;
      try {
        const { data } = await loader.current(controller.signal);
        if (controller.signal.aborted) return;
        failures = 0;
        setState({ key, data });
        if (!isActive.current(data)) { settled.current?.(data); return; }
      } catch (cause) {
        if (controller.signal.aborted) return;
        if (++failures >= polling.maxFailures) {
          setState(previous => ({ ...(previous.key === key ? previous : {}), key, error: errorMessage(cause) }));
          return;
        }
      }
      if (polls >= polling.maxPolls) {
        setState(previous => ({ ...previous, key, exhausted: true }));
        return;
      }
      timer = setTimeout(tick, delay);
      delay = Math.min(polling.maxMs, delay * polling.factor);
    }
    void tick();
    return () => { controller.abort(); if (timer) clearTimeout(timer); };
  }, [key, resume]);
  const current = state.key === key ? state : {};
  return { data: current.data, error: current.error, exhausted: current.exhausted,
    resume: () => { setState(previous => ({ ...previous, error: undefined, exhausted: undefined })); setResume(n => n + 1); } };
}
