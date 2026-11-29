import { useCallback, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState, ErrorState, LoadingState } from "../../components/PageState";
import type { Job, Page, Snapshot } from "../../lib/contracts";
import { useResource } from "../projects/useResource";
import { repositories } from "./api";
import { bytes, jobError, shortId, when } from "./labels";
import { StatusBadge } from "@/components/ui/status-badge";

type PageResource<T> = { data?: Page<T>; error?: string; reload: () => void };

function Pager({ cursors, setCursors, next, labels }: {
  cursors: (string | undefined)[]; setCursors: (c: (string | undefined)[]) => void; next?: string | null;
  labels: [string, string]
}) {
  return <div className="actions mt-3">
    {cursors.length > 1 && <Button variant="secondary" onClick={() => setCursors(cursors.slice(0, -1))}>{labels[0]}</Button>}
    {next && <Button variant="secondary" onClick={() => setCursors([...cursors, next])}>{labels[1]}</Button>}
  </div>;
}

export function ImportHistory({ page, cursors, setCursors, retry, busy }: {
  page: PageResource<Job>; cursors: (string | undefined)[]; setCursors: (c: (string | undefined)[]) => void;
  retry?: (job: Job) => void; busy: boolean
}) {
  return <Card title="Import history">
    {page.error ? <ErrorState title="Import history unavailable" description={page.error} onRetry={page.reload}/> :
      !page.data ? <LoadingState title="Loading import history"/> : !page.data.items.length ?
      <EmptyState title="No imports yet" description="Imports appear here with their outcome and snapshot."/> :
      <ul aria-label="Import history">{page.data.items.map(job => <li key={job.id} className="history-row">
        <div className="min-w-0">
          <p><StatusBadge status={job.status}>{job.status}</StatusBadge>
            <span className="ml-2 font-mono text-xs text-fg-subtle">{shortId(job.id)}</span>
            {job.retry_of_id && <span className="ml-2 text-xs text-fg-subtle">retry of {shortId(job.retry_of_id)}</span>}</p>
          <p className="muted text-sm">{job.kind === "GITHUB_IMPORT" ? "GitHub " + (job.requested_ref ?? "default branch")
            : "ZIP archive"} · submitted {when(job.created_at)}{job.finished_at && " · finished " + when(job.finished_at)}
            {" · "}{job.attempt_count} of {job.max_attempts} attempts</p>
          {job.status === "SUCCEEDED" && <p className="text-sm">Snapshot <span className="font-mono">{shortId(job.snapshot_id ?? "")}</span>
            {job.resolved_revision && <> at commit <span className="font-mono">{job.resolved_revision.slice(0, 12)}</span></>}</p>}
          {(job.status === "FAILED" || job.status === "CANCELLED") && <p className="text-sm text-danger">{jobError(job.error_code)}</p>}
        </div>
        {retry && (job.status === "FAILED" || job.status === "CANCELLED") &&
          <Button variant="secondary" disabled={busy} onClick={() => retry(job)}
            aria-label={"Retry import " + shortId(job.id)}>Retry</Button>}
      </li>)}</ul>}
    <Pager cursors={cursors} setCursors={setCursors} next={page.data?.next_cursor} labels={["Newer imports", "Older imports"]}/>
  </Card>;
}

export function SnapshotHistory({ projectId, repositoryId, revision }: {
  projectId: string; repositoryId: string; revision: number
}) {
  const [cursors, setCursors] = useState<(string | undefined)[]>([undefined]);
  const cursor = cursors.at(-1);
  // revision changes after an import settles so a new snapshot is fetched.
  const page = useResource(useCallback(() => repositories.snapshots(projectId, repositoryId, cursor),
    [projectId, repositoryId, cursor, revision])); // eslint-disable-line react-hooks/exhaustive-deps
  return <Card title="Snapshots" description="Immutable, content-addressed copies of imported source. Sources are never executed.">
    {page.error ? <ErrorState title="Snapshots unavailable" description={page.error} onRetry={page.reload}/> :
      !page.data ? <LoadingState title="Loading snapshots"/> : !page.data.items.length ?
      <EmptyState title="No snapshots yet" description="A successful import publishes the first snapshot."/> :
      <ul aria-label="Snapshots">{page.data.items.map((snapshot: Snapshot) => <li key={snapshot.id} className="history-row">
        <details className="w-full"><summary className="cursor-pointer">
          <span className="font-mono text-sm">{shortId(snapshot.id)}</span>
          <span className="muted ml-3 text-sm">{snapshot.file_count} files · {bytes(snapshot.total_size)} · {when(snapshot.created_at)}</span>
        </summary>
          <dl className="snapshot-meta">
            <div><dt>Snapshot ID</dt><dd className="uuid">{snapshot.id}</dd></div>
            <div><dt>Content digest (SHA-256)</dt><dd className="uuid">{snapshot.content_digest}</dd></div>
            <div><dt>Source revision</dt><dd className="uuid">{snapshot.source_revision ?? "None (uploaded archive)"}</dd></div>
            <div><dt>Files</dt><dd>{snapshot.file_count}</dd></div>
            <div><dt>Total size</dt><dd>{bytes(snapshot.total_size)} ({snapshot.total_size} bytes)</dd></div>
            <div><dt>Published</dt><dd>{when(snapshot.created_at)}</dd></div>
          </dl></details></li>)}</ul>}
    <Pager cursors={cursors} setCursors={setCursors} next={page.data?.next_cursor} labels={["Previous snapshots", "More snapshots"]}/>
  </Card>;
}
