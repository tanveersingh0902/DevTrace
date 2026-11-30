import { useCallback, useState } from "react";
import { Camera, ChevronDown, ChevronLeft, ChevronRight, History as HistoryIcon, RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/status-badge";
import { DescriptionList, IdChip, RelativeTime } from "@/components/patterns/Primitives";
import { EmptyState, ErrorState, LoadingState } from "../../components/PageState";
import type { Job, Page, Snapshot } from "../../lib/contracts";
import { safeText } from "../explorer/labels";
import { useResource } from "../projects/useResource";
import { repositories } from "./api";
import { bytes, jobError, shortId } from "./labels";

type PageResource<T> = { data?: Page<T>; error?: string; reload: () => void };

function Pager({ cursors, setCursors, next, labels }: {
  cursors: (string | undefined)[]; setCursors: (c: (string | undefined)[]) => void; next?: string | null;
  labels: [string, string]
}) {
  if (cursors.length <= 1 && !next) return null;
  return <div className="mt-3 flex justify-end gap-2">
    {cursors.length > 1 && <Button size="sm" variant="secondary" onClick={() => setCursors(cursors.slice(0, -1))}><ChevronLeft aria-hidden/>{labels[0]}</Button>}
    {next && <Button size="sm" variant="secondary" onClick={() => setCursors([...cursors, next])}>{labels[1]}<ChevronRight aria-hidden/></Button>}
  </div>;
}

export function ImportHistory({ page, cursors, setCursors, retry, busy }: {
  page: PageResource<Job>; cursors: (string | undefined)[]; setCursors: (c: (string | undefined)[]) => void;
  retry?: (job: Job) => void; busy: boolean
}) {
  return <Card title="Import history">
    {page.error ? <ErrorState compact title="Import history unavailable" description={page.error} onRetry={page.reload}/> :
      !page.data ? <LoadingState title="Loading import history" lines={2}/> : !page.data.items.length ?
      <EmptyState compact icon={<HistoryIcon className="size-5" aria-hidden/>} title="No imports yet" description="Imports appear here with their outcome and snapshot."/> :
      <ol aria-label="Import history" className="relative space-y-0">{page.data.items.map(job => <li key={job.id}
        className="history-row relative flex flex-wrap items-start justify-between gap-3 border-t border-border py-3 pl-5 first:border-t-0">
        <span aria-hidden className="absolute left-0 top-[1.15rem] size-2 rounded-full border border-border-strong bg-surface-3"/>
        <div className="min-w-0 space-y-1">
          <p className="flex flex-wrap items-center gap-2"><StatusBadge status={job.status}>{job.status}</StatusBadge>
            <span className="font-mono text-code-sm text-fg-subtle">{shortId(job.id)}</span>
            {job.retry_of_id && <span className="text-caption text-fg-subtle">retry of {shortId(job.retry_of_id)}</span>}</p>
          <p className="text-small text-fg-muted">{job.kind === "GITHUB_IMPORT" ? "GitHub " + (job.requested_ref ?? "default branch")
            : "ZIP archive"} · submitted <RelativeTime value={job.created_at}/>{job.finished_at && <> · finished <RelativeTime value={job.finished_at}/></>}
            {" · "}{job.attempt_count} of {job.max_attempts} attempts</p>
          {job.status === "SUCCEEDED" && <p className="text-small text-fg">Snapshot <span className="font-mono">{shortId(job.snapshot_id ?? "")}</span>
            {job.resolved_revision && <> at commit <span className="font-mono">{job.resolved_revision.slice(0, 12)}</span></>}</p>}
          {(job.status === "FAILED" || job.status === "CANCELLED") && <p className="text-small text-danger">{jobError(job.error_code)}</p>}
        </div>
        {retry && (job.status === "FAILED" || job.status === "CANCELLED") &&
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => retry(job)}
            aria-label={"Retry import " + shortId(job.id)}><RotateCw aria-hidden/>Retry</Button>}
      </li>)}</ol>}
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
    {page.error ? <ErrorState compact title="Snapshots unavailable" description={page.error} onRetry={page.reload}/> :
      !page.data ? <LoadingState title="Loading snapshots" lines={2}/> : !page.data.items.length ?
      <EmptyState compact icon={<Camera className="size-5" aria-hidden/>} title="No snapshots yet" description="A successful import publishes the first snapshot."/> :
      <ul aria-label="Snapshots" className="space-y-2">{page.data.items.map((snapshot: Snapshot) => <li key={snapshot.id} className="history-row">
        <details className="group rounded-md border border-border bg-surface-1 open:bg-surface-2/50">
          <summary className="flex cursor-pointer list-none items-center gap-3 rounded-md px-3 py-2.5 transition-colors duration-fast hover:bg-surface-2 [&::-webkit-details-marker]:hidden">
            <ChevronDown className="size-4 shrink-0 -rotate-90 text-fg-subtle transition-transform duration-base group-open:rotate-0" aria-hidden/>
            <span className="font-mono text-body text-fg">{shortId(snapshot.id)}</span>
            <span className="ml-auto text-small text-fg-muted">{snapshot.file_count} files · {bytes(snapshot.total_size)} · <RelativeTime value={snapshot.created_at}/></span>
          </summary>
          <div className="border-t border-border px-3 py-3">
            <DescriptionList items={[
              { label: "Snapshot ID", value: <IdChip value={snapshot.id} label="snapshot ID" length={36}/>, wide: true },
              { label: "Content digest (SHA-256)", value: <span className="uuid mt-0">{snapshot.content_digest}</span>, wide: true },
              { label: "Source revision", value: <span className="uuid mt-0">{snapshot.source_revision ? safeText(snapshot.source_revision, 64) : "None (uploaded archive)"}</span> },
              { label: "Files", value: snapshot.file_count },
              { label: "Total size", value: bytes(snapshot.total_size) + " (" + snapshot.total_size + " bytes)" },
              { label: "Published", value: <RelativeTime value={snapshot.created_at}/> }
            ]}/>
          </div>
        </details></li>)}</ul>}
    <Pager cursors={cursors} setCursors={setCursors} next={page.data?.next_cursor} labels={["Previous snapshots", "More snapshots"]}/>
  </Card>;
}
