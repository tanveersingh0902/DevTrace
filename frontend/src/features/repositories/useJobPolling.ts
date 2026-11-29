import { useEffect, useRef, useState } from "react";
import type { JobDetail } from "../../lib/contracts";
import { errorMessage } from "../../lib/errors";
import { jobs } from "./api";
import { isActive } from "./labels";

// Exported so tests can shorten delays. Delays grow geometrically and polling is bounded.
export const polling = { initialMs: 1000, maxMs: 10_000, factor: 1.5, maxPolls: 240, maxFailures: 3 };

type State = { job?: JobDetail; error?: string; exhausted?: boolean };

/** Poll one job until it reaches a terminal state, then call onSettled once and stop. */
export function useJobPolling(projectId: string, jobId: string | undefined, onSettled: (job: JobDetail) => void) {
  const [state, setState] = useState<State & { id?: string }>({});
  const [resume, setResume] = useState(0);
  const settled = useRef(onSettled);
  settled.current = onSettled;
  useEffect(() => {
    if (!jobId) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let active = true;
    let delay = polling.initialMs, polls = 0, failures = 0;
    async function tick() {
      polls++;
      try {
        const { data } = await jobs.get(projectId, jobId!);
        if (!active) return;
        failures = 0;
        setState({ id: jobId, job: data });
        if (!isActive(data)) { settled.current(data); return; }
      } catch (cause) {
        if (!active) return;
        if (++failures >= polling.maxFailures) {
          setState(previous => ({ ...previous, id: jobId, error: errorMessage(cause) }));
          return;
        }
      }
      if (polls >= polling.maxPolls) {
        setState(previous => ({ ...previous, id: jobId, exhausted: true }));
        return;
      }
      timer = setTimeout(tick, delay);
      delay = Math.min(polling.maxMs, delay * polling.factor);
    }
    void tick();
    return () => { active = false; if (timer) clearTimeout(timer); };
  }, [projectId, jobId, resume]);
  const current = state.id === jobId ? state : {};
  return { ...current, resume: () => { setState({}); setResume(n => n + 1); } };
}
