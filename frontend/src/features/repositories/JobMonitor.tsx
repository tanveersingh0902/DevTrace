import { CircleCheck, CircleDot, Circle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type { JobDetail } from "../../lib/contracts";
import { shortId, stageLabel, stages, when } from "./labels";
import { STAGE_CLASS } from "@/lib/state-classes";

/** Shows the worker-reported stage. No percentage is shown because the backend reports none. */
export function JobMonitor({ job, error, exhausted, resume, cancel, busy }: {
  job: JobDetail; error?: string; exhausted?: boolean; resume: () => void;
  cancel?: () => void; busy: boolean
}) {
  const current = stages.indexOf(job.stage);
  const waiting = job.status === "QUEUED" && job.attempt_count > 0;
  return <Card title={"Import " + shortId(job.id) + (job.status === "QUEUED" ? " is queued" : " is running")}
    description={job.kind === "GITHUB_IMPORT" ? "GitHub " + (job.requested_ref ?? "default branch") : "Staged ZIP archive"}>
    <ol className="stage-list" aria-label="Import progress">{stages.slice(0, -1).map((stage, index) => {
      const state = job.status === "QUEUED" ? (index === 0 ? "current" : "pending")
        : index < current ? "done" : index === current ? "current" : "pending";
      return <li key={stage} className={STAGE_CLASS[state]} aria-current={state === "current" ? "step" : undefined}>
        {state === "done" ? <CircleCheck size={16} aria-hidden/> : state === "current" ? <CircleDot size={16} aria-hidden/>
          : <Circle size={16} aria-hidden/>}{stageLabel[stage]}</li>;
    })}</ol>
    <dl className="metadata flex-wrap"><div><dt>Attempt</dt><dd>{job.attempt_count} of {job.max_attempts}</dd></div>
      <div><dt>Submitted</dt><dd>{when(job.created_at)}</dd></div>
      {waiting && <div><dt>Next attempt</dt><dd>{when(job.available_at)}</dd></div>}</dl>
    {job.cancel_requested && <p role="status">Cancellation requested. The worker stops at its next safe checkpoint.</p>}
    {error && <p role="alert">Status updates paused: {error}</p>}
    {exhausted && <p role="status">Automatic status updates stopped. Refresh to check again.</p>}
    <div className="actions mt-4">
      {(error || exhausted) && <Button variant="secondary" onClick={resume}>Refresh status</Button>}
      {cancel && !job.cancel_requested && <Button variant="secondary" disabled={busy} onClick={cancel}>Cancel import</Button>}
    </div>
  </Card>;
}
