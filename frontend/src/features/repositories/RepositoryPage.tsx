import { useCallback, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ErrorState, LoadingState } from "../../components/PageState";
import type { Job, JobDetail, Project } from "../../lib/contracts";
import { errorMessage } from "../../lib/errors";
import { useResource } from "../projects/useResource";
import { jobs, repositories } from "./api";
import { ImportHistory, SnapshotHistory } from "./History";
import { ImportPanel } from "./ImportPanel";
import { JobMonitor } from "./JobMonitor";
import { canManage, isActive, jobError, repositoryStatus, shortId, when } from "./labels";
import { RepositoryForm } from "./RepositoryForm";
import { useJobPolling } from "./useJobPolling";
import { AnalysisRuns } from "../explorer/AnalysisRuns";
import { StatusBadge } from "@/components/ui/status-badge";

export function RepositoryPage({ project, repositoryId }: { project: Project; repositoryId: string }) {
  const p = project.id;
  const manage = canManage(project.role);
  const navigate = useNavigate();
  const location = useLocation();
  const repository = useResource(useCallback(() => repositories.get(p, repositoryId), [p, repositoryId]));
  const [cursors, setCursors] = useState<(string | undefined)[]>([undefined]);
  const cursor = cursors.at(-1);
  const history = useResource(useCallback(() => jobs.list(p, repositoryId, cursor), [p, repositoryId, cursor]));
  const [tracked, setTracked] = useState<string>();
  const [revision, setRevision] = useState(0);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(location.state?.repositoryCreated ? "Repository registered. Import a snapshot next." : "");
  const [error, setError] = useState("");
  const retryKeys = useRef(new Map<string, string>());
  // Jobs already seen in a terminal state are never polled again, even if a list read is stale.
  const settledIds = useRef(new Set<string>());

  const newest = cursors.length === 1 ? history.data?.items[0] : undefined;
  const activeId = tracked ?? (newest && isActive(newest) && !settledIds.current.has(newest.id) ? newest.id : undefined);
  const refresh = () => { repository.reload(); history.reload(); setRevision(n => n + 1); };
  const poll = useJobPolling(p, activeId, settled => {
    settledIds.current.add(settled.id);
    setTracked(undefined);
    setNotice(settled.status === "SUCCEEDED" ? "Import completed. Snapshot " + shortId(settled.snapshot_id ?? "") + " is available."
      : settled.status === "CANCELLED" ? "Import cancelled." : "Import failed. " + jobError(settled.error_code));
    setCursors([undefined]);
    refresh();
  });

  async function act(work: () => Promise<void>) {
    if (busy) return;
    setBusy(true); setError(""); setNotice("");
    try { await work(); }
    catch (cause) { setError(errorMessage(cause)); }
    finally { setBusy(false); }
  }
  function queued(job: JobDetail) {
    setTracked(job.id); setNotice("Import queued."); setCursors([undefined]); repository.reload(); history.reload();
  }
  const retry = (job: Job) => act(async () => {
    const key = retryKeys.current.get(job.id) ?? crypto.randomUUID();
    retryKeys.current.set(job.id, key);
    const { data } = await jobs.retry(p, job.id, key);
    retryKeys.current.delete(job.id);
    queued(data);
  });
  const cancel = () => act(async () => {
    if (!activeId || !window.confirm("Cancel this import? Earlier snapshots are kept.")) return;
    await jobs.cancel(p, activeId);
    poll.resume();
  });

  const repo = repository.data;
  if (repository.error) return <ErrorState title="Repository unavailable" description={repository.error} onRetry={repository.reload}/>;
  if (!repo) return <LoadingState title="Loading repository"/>;
  const monitoring = activeId && (!poll.job || isActive(poll.job));
  return <div className="space-y-5">
    <p className="breadcrumb"><Link to={"/projects/" + p + "/repositories"}>Repositories</Link> / {repo.name}</p>
    <div className="flex flex-wrap items-center gap-3"><h2 className="text-2xl">{repo.name}</h2>
      <StatusBadge status={repo.status}>{repositoryStatus[repo.status]}</StatusBadge></div>
    {notice && <p role="status">{notice}</p>}
    {error && <p role="alert">{error}</p>}
    {editing ? <Card title="Edit repository"><RepositoryForm initial={repo} cancel={() => setEditing(false)} save={async body => {
      await repositories.update(p, repo.id, { name: body.name, description: body.description });
      setEditing(false); setNotice("Repository updated."); repository.reload();
    }}/></Card> :
    <Card title="Repository details">
      {repo.description && <p className="whitespace-pre-wrap">{repo.description}</p>}
      <dl className="snapshot-meta">
        <div><dt>Source</dt><dd>{repo.source_type === "GITHUB" ? <a className="text-link" href={repo.source_url!}
          rel="noreferrer noopener" target="_blank">{repo.source_url}</a> : "ZIP archive upload"}</dd></div>
        {repo.source_type === "GITHUB" && <div><dt>Default reference</dt><dd>{repo.requested_ref ?? "Repository default branch"}</dd></div>}
        <div><dt>Registered</dt><dd>{when(repo.created_at)}</dd></div>
        <div><dt>Repository ID</dt><dd className="uuid">{repo.id}</dd></div>
      </dl>
      {manage && <div className="actions mt-4">
        <Button variant="secondary" onClick={() => setEditing(true)}>Edit details</Button>
        <Button variant="ghost" disabled={busy} onClick={() => act(async () => {
          if (!window.confirm("Delete " + repo.name + " with its snapshots and import history?")) return;
          await repositories.delete(p, repo.id);
          navigate("/projects/" + p + "/repositories", { replace: true });
        })}>Delete repository</Button></div>}
    </Card>}
    {monitoring && (poll.job ? <JobMonitor job={poll.job} error={poll.error} exhausted={poll.exhausted} resume={poll.resume}
      busy={busy} cancel={manage ? cancel : undefined}/> : poll.error ?
      <ErrorState title="Import status unavailable" description={poll.error} onRetry={poll.resume}/> :
      <LoadingState title="Loading import status"/>)}
    {manage && !monitoring && <ImportPanel repository={repo} disabled={busy} queued={queued}/>}
    <ImportHistory page={history} cursors={cursors} setCursors={setCursors} busy={busy || !!monitoring}
      retry={manage && !monitoring ? retry : undefined}/>
    <AnalysisRuns project={project} repository={repo} revision={revision}/>
    <SnapshotHistory projectId={p} repositoryId={repo.id} revision={revision}/>
  </div>;
}
