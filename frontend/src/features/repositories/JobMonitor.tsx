import { Ban, RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/status-badge";
import { DescriptionList, RelativeTime, Stepper, type StepState } from "@/components/patterns/Primitives";
import type { JobDetail } from "../../lib/contracts";
import { shortId, stageLabel, stages } from "./labels";

/** Shows the worker-reported stage. No percentage is shown because the backend reports none. */
export function JobMonitor({ job, error, exhausted, resume, cancel, busy }: {
  job: JobDetail; error?: string; exhausted?: boolean; resume: () => void;
  cancel?: () => void; busy: boolean
}) {
  const current = stages.indexOf(job.stage);
  const waiting = job.status === "QUEUED" && job.attempt_count > 0;
  const steps = stages.slice(0, -1).map((stage, index) => {
    const state: StepState = job.status === "QUEUED" ? (index === 0 ? "current" : "pending")
      : index < current ? "done" : index === current ? "current" : "pending";
    return { key: stage, label: stageLabel[stage], state };
  });
  return <Card className="border-highlight/30" title={"Import " + shortId(job.id) + (job.status === "QUEUED" ? " is queued" : " is running")}
    description={job.kind === "GITHUB_IMPORT" ? "GitHub " + (job.requested_ref ?? "default branch") : "Staged ZIP archive"}>
    <div className="space-y-4">
      <Stepper label="Import progress" steps={steps}/>
      <DescriptionList className="sm:grid-cols-3" items={[
        { label: "Status", value: <StatusBadge status={job.status}>{job.status}</StatusBadge> },
        { label: "Attempt", value: job.attempt_count + " of " + job.max_attempts },
        { label: "Submitted", value: <RelativeTime value={job.created_at}/> },
        ...(waiting ? [{ label: "Next attempt", value: <RelativeTime value={job.available_at}/> }] : [])
      ]}/>
      {job.cancel_requested && <p role="status" className="text-body text-highlight-fg">Cancellation requested. The worker stops at its next safe checkpoint.</p>}
      {error && <p role="alert" className="text-body text-danger">Status updates paused: {error}</p>}
      {exhausted && <p role="status" className="text-body text-fg-muted">Automatic status updates stopped. Refresh to check again.</p>}
      {((error || exhausted) || (cancel && !job.cancel_requested)) && <div className="flex flex-wrap gap-2">
        {(error || exhausted) && <Button variant="secondary" onClick={resume}><RotateCw aria-hidden/>Refresh status</Button>}
        {cancel && !job.cancel_requested && <Button variant="secondary" disabled={busy} onClick={cancel}><Ban aria-hidden/>Cancel import</Button>}
      </div>}
    </div>
  </Card>;
}
