import { useCallback, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Archive, CircleCheck, ExternalLink, Github, Network, Pencil, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { StatusBadge } from "@/components/ui/status-badge";
import { notify } from "@/lib/notify";
import { PageHeader } from "@/components/patterns/PageHeader";
import { DescriptionList, IdChip, RelativeTime } from "@/components/patterns/Primitives";
import { usePageMeta } from "@/app/shell/context";
import { confirm } from "@/lib/confirm";
import { ErrorState, LoadingState } from "../../components/PageState";
import type { AnalysisRun, Job, JobDetail, Project } from "../../lib/contracts";
import { errorMessage } from "../../lib/errors";
import { useResource } from "../projects/useResource";
import { projectCrumbs } from "../projects/ProjectPage";
import { FormError } from "../projects/ProjectForm";
import { jobs, repositories } from "./api";
import { ImportHistory, SnapshotHistory } from "./History";
import { ImportPanel } from "./ImportPanel";
import { JobMonitor } from "./JobMonitor";
import { canManage, isActive, jobError, repositoryStatus, shortId } from "./labels";
import { RepositoryForm } from "./RepositoryForm";
import { useJobPolling } from "./useJobPolling";
import { AnalysisRuns } from "../explorer/AnalysisRuns";
import { explorerPath, safeText } from "../explorer/labels";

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
  const [latestRun, setLatestRun] = useState<AnalysisRun>();
  const retryKeys = useRef(new Map<string, string>());
  // Jobs already seen in a terminal state are never polled again, even if a list read is stale.
  const settledIds = useRef(new Set<string>());
  const repo = repository.data;
  usePageMeta(projectCrumbs(project, { label: "Repositories", to: "/projects/" + p + "/repositories" },
    repo ? { label: safeText(repo.name, 80) } : { label: "Repository", loading: true }));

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
    if (!activeId || !(await confirm({ title: "Cancel this import?", description: "Earlier snapshots are kept.",
      confirmLabel: "Cancel import", cancelLabel: "Keep importing", destructive: true }))) return;
    await jobs.cancel(p, activeId);
    poll.resume();
  });

  if (repository.error) return <ErrorState title="Repository unavailable" description={repository.error} onRetry={repository.reload}/>;
  if (!repo) return <LoadingState title="Loading repository" lines={4}/>;
  const monitoring = activeId && (!poll.job || isActive(poll.job));
  const name = safeText(repo.name, 120);
  const completed = latestRun?.status === "completed" ? latestRun : undefined;
  return <div className="space-y-6">
    <PageHeader eyebrow={repo.source_type === "GITHUB" ? "GitHub repository" : "ZIP archive"} title={name}
      meta={<StatusBadge status={repo.status}>{repositoryStatus[repo.status]}</StatusBadge>}
      description={repo.description ? <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{safeText(repo.description, 2000)}</p> : undefined}
      actions={<>
        {manage && <Button variant="secondary" onClick={() => setEditing(true)}><Pencil aria-hidden/>Edit details</Button>}
        {completed && <Button asChild><Link to={explorerPath(p, repo.id, completed.id)}><Network aria-hidden/>Open explorer</Link></Button>}
      </>}/>
    {notice && <p role="status" className="flex items-center gap-2 rounded-md border border-success/30 bg-success-soft px-3 py-2 text-body text-success">
      <CircleCheck className="size-4 shrink-0" aria-hidden/>{notice}</p>}
    {error && <FormError>{error}</FormError>}
    <Dialog open={editing} onOpenChange={setEditing}>
      <DialogContent>
        <DialogHeader><DialogTitle>Edit repository</DialogTitle><DialogDescription>Rename the repository or change its description. The source cannot change.</DialogDescription></DialogHeader>
        <RepositoryForm initial={repo} cancel={() => setEditing(false)} save={async body => {
          await repositories.update(p, repo.id, { name: body.name, description: body.description });
          setEditing(false); setNotice("Repository updated."); repository.reload();
        }}/>
      </DialogContent>
    </Dialog>
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="min-w-0 space-y-5">
        {monitoring && (poll.job ? <JobMonitor job={poll.job} error={poll.error} exhausted={poll.exhausted} resume={poll.resume}
          busy={busy} cancel={manage ? cancel : undefined}/> : poll.error ?
          <ErrorState title="Import status unavailable" description={poll.error} onRetry={poll.resume}/> :
          <LoadingState title="Loading import status" lines={2}/>)}
        {manage && !monitoring && <ImportPanel repository={repo} disabled={busy} queued={queued}/>}
        <AnalysisRuns project={project} repository={repo} revision={revision} onRuns={runs => setLatestRun(runs[0])}/>
        <ImportHistory page={history} cursors={cursors} setCursors={setCursors} busy={busy || !!monitoring}
          retry={manage && !monitoring ? retry : undefined}/>
      </div>
      <div className="min-w-0 space-y-5">
        <Card title="Repository details">
          <DescriptionList className="sm:grid-cols-1" items={[
            { label: "Source", value: repo.source_type === "GITHUB" ? <a className="text-link inline-flex items-center gap-1 break-all" href={repo.source_url!}
              rel="noreferrer noopener" target="_blank"><Github className="size-3.5 shrink-0" aria-hidden/>{safeText(repo.source_url, 200)}
              <ExternalLink className="size-3 shrink-0" aria-label="(opens in a new tab)"/></a> :
              <span className="inline-flex items-center gap-1.5"><Archive className="size-3.5 text-fg-subtle" aria-hidden/>ZIP archive upload</span> },
            ...(repo.source_type === "GITHUB" ? [{ label: "Default reference", value: <span className="font-mono text-code">{repo.requested_ref ? safeText(repo.requested_ref, 255) : "Repository default branch"}</span> }] : []),
            { label: "Registered", value: <RelativeTime value={repo.created_at}/> },
            { label: "Repository ID", value: <IdChip value={repo.id} label="repository ID" length={36}/> }
          ]}/>
          {manage && <div className="mt-5 border-t border-border pt-4">
            <Button variant="ghost" className="text-danger hover:bg-danger-soft hover:text-danger" disabled={busy} onClick={() => act(async () => {
              if (!(await confirm({ title: "Delete " + name + "?", description: "Delete " + name + " with its snapshots and import history? This cannot be undone.",
                confirmLabel: "Delete repository", destructive: true }))) return;
              await repositories.delete(p, repo.id);
              notify.success("Repository deleted");
              navigate("/projects/" + p + "/repositories", { replace: true });
            })}><Trash2 aria-hidden/>Delete repository</Button></div>}
        </Card>
        <SnapshotHistory projectId={p} repositoryId={repo.id} revision={revision}/>
      </div>
    </div>
  </div>;
}
