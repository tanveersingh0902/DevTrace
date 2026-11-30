import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowRight, Network, ScanLine } from "lucide-react";
import { Select } from "@/components/ui/select";
import { RelativeTime } from "@/components/patterns/Primitives";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState, ErrorState, LoadingState } from "../../components/PageState";
import type { AnalysisRun, Project, Repository } from "../../lib/contracts";
import { errorMessage } from "../../lib/errors";
import { useResource } from "../projects/useResource";
import { repositories } from "../repositories/api";
import { analysis } from "./api";
import { canAnalyze, explorerPath, jobFailure, runStatus, safeText, shortId, when } from "./labels";
import { StatusBadge } from "@/components/ui/status-badge";

/** Repository-scoped structural analysis runs, with submission for members and explorer links for everyone. */
export function AnalysisRuns({ project, repository, revision, onRuns }: {
  project: Project; repository: Repository; revision: number; onRuns?: (runs: AnalysisRun[]) => void
}) {
  const p = project.id;
  const navigate = useNavigate();
  const [cursors, setCursors] = useState<(string | undefined)[]>([undefined]);
  const cursor = cursors.at(-1);
  const runs = useResource(useCallback(() => analysis.list(p, { repositoryId: repository.id, cursor }),
    [p, repository.id, cursor, revision])); // eslint-disable-line react-hooks/exhaustive-deps
  const member = canAnalyze(project.role);
  const snapshots = useResource(useCallback(() => member ? repositories.snapshots(p, repository.id)
    : Promise.resolve({ data: { items: [], next_cursor: null } }), [p, repository.id, member, revision])); // eslint-disable-line react-hooks/exhaustive-deps
  const [busy, setBusy] = useState(false);
  const report = useRef(onRuns);
  report.current = onRuns;
  // The newest page reports its runs so the repository header can link to the latest explorer.
  useEffect(() => { if (runs.data && cursors.length === 1) report.current?.(runs.data.items); }, [runs.data, cursors.length]);
  const [error, setError] = useState("");
  const key = useRef<{ snapshot: string; key: string }>();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const snapshot = String(new FormData(event.currentTarget).get("snapshot_id") ?? "");
    if (!snapshot || busy) return;
    if (key.current?.snapshot !== snapshot) key.current = { snapshot, key: crypto.randomUUID() };
    setBusy(true); setError("");
    try {
      const { data } = await analysis.submit(p, snapshot, key.current.key);
      key.current = undefined;
      navigate(explorerPath(p, repository.id, data.id));
    } catch (cause) { setError(errorMessage(cause)); }
    finally { setBusy(false); }
  }

  const available = snapshots.data?.items ?? [];
  return <Card title="Structural analysis and architecture explorer"
    description="Parse a snapshot's JavaScript and TypeScript sources, build the dependency graph, then explore it. Sources are never executed.">
    {member && (snapshots.error ? <p role="alert">{snapshots.error}</p> : !snapshots.data ? null : available.length ?
      <form className="mb-5 grid items-end gap-3 sm:grid-cols-[minmax(0,1fr)_auto]" onSubmit={submit}>
        <label className="grid gap-1.5 text-body-strong text-fg">Snapshot<Select name="snapshot_id" defaultValue={available[0].id} disabled={busy} className="font-mono text-code">
          {available.map(snapshot => <option key={snapshot.id} value={snapshot.id}>{shortId(snapshot.id)} · {snapshot.file_count} files
            {snapshot.source_revision ? " · " + safeText(snapshot.source_revision, 40).slice(0, 12) : ""} · {when(snapshot.created_at)}</option>)}
        </Select></label>
        <Button type="submit" disabled={busy}><ScanLine size={16} aria-hidden/>{busy ? "Queuing…" : "Analyze snapshot"}</Button>
      </form> : <p className="muted mb-4 text-sm">Import a snapshot before running analysis.</p>)}
    {error && <p role="alert" className="mb-3 text-body text-danger">{error}</p>}
    {runs.error ? <ErrorState title="Analysis runs unavailable" description={runs.error} onRetry={runs.reload}/> :
      !runs.data ? <LoadingState title="Loading analysis runs"/> : !runs.data.items.length ?
      <EmptyState title="No analysis runs yet" description={member ? "Analyze a snapshot to build its architecture graph."
        : "A project member can analyze a snapshot. Runs appear here for every role."}/> :
      <ul aria-label="Analysis runs" className="divide-y divide-border rounded-md border border-border">{runs.data.items.map(run => <li key={run.id}
        className="flex flex-wrap items-center justify-between gap-3 px-3 py-2.5 transition-colors duration-fast hover:bg-surface-2/60">
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-2"><StatusBadge status={run.status}>{runStatus[run.status]}</StatusBadge>
            <span className="font-mono text-code-sm text-fg-subtle">{shortId(run.id)}</span></p>
          <p className="mt-1 text-small text-fg-muted">Snapshot {shortId(run.snapshot_id)} · {safeText(run.analyzer_version, 40)} · submitted <RelativeTime value={run.created_at}/>
            {run.counts && " · " + (run.counts.files ?? 0) + " files"}</p>
          {run.status === "failed" && <p className="text-small text-danger">{jobFailure(run.error_code)}</p>}
        </div>
        <Link className={run.status === "completed" ? "inline-flex h-8 items-center gap-1.5 rounded-md border border-border-strong bg-surface-2 px-3 text-small font-medium text-fg transition-colors duration-fast hover:bg-surface-3" : "text-link text-small"}
          to={explorerPath(p, repository.id, run.id)} aria-label={"Open explorer for run " + shortId(run.id)}>
          {run.status === "completed" ? <><Network className="size-3.5 text-brand-fg" aria-hidden/>Open explorer</> : "View status"}
          {run.status !== "completed" && <ArrowRight className="ml-1 inline size-3" aria-hidden/>}</Link>
      </li>)}</ul>}
    <div className="actions mt-3">
      {cursors.length > 1 && <Button variant="secondary" onClick={() => setCursors(cursors.slice(0, -1))}>Newer runs</Button>}
      {runs.data?.next_cursor && <Button variant="secondary" onClick={() => setCursors([...cursors, runs.data!.next_cursor!])}>Older runs</Button>}
    </div>
  </Card>;
}
