import { useCallback, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Circle, CircleCheck, CircleDot, Network } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ErrorState, LoadingState } from "../../components/PageState";
import type { AnalysisRun, GraphStatus, JobStage, Project, RunExplorerSummary } from "../../lib/contracts";
import { errorMessage } from "../../lib/errors";
import { useResource } from "../projects/useResource";
import { repositories } from "../repositories/api";
import { analysis, graph } from "./api";
import {
  canAnalyze, canRetryRun, explorerPath, graphStage, isActiveStatus, jobFailure, runStatus, safeText, shortId, when
} from "./labels";
import { usePolling } from "./usePolling";
import { useRequest } from "./useRequest";
import { FlowWorkspace } from "./FlowWorkspace";
import { Workspace } from "./Workspace";
import { StatusBadge } from "@/components/ui/status-badge";
import { STAGE_CLASS } from "@/lib/state-classes";

const conflictMessages = { job_finished: "This job has already finished.", job_not_retryable: "Only failed or cancelled jobs can be retried." };

function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const run = useCallback(async (work: () => Promise<void>) => {
    if (busy) return;
    setBusy(true); setError("");
    try { await work(); } catch (cause) { setError(errorMessage(cause, conflictMessages)); } finally { setBusy(false); }
  }, [busy]);
  return { busy, error, run };
}

/** Lists this repository's analysis runs so users can switch between snapshots and runs. */
function RunSwitcher({ projectId, repositoryId, runId, status }: {
  projectId: string; repositoryId: string; runId: string; status?: string
}) {
  const navigate = useNavigate();
  // Reloads when the current run changes status so its label never goes stale.
  const runs = useRequest("runs:" + repositoryId + ":" + runId + ":" + (status ?? ""), signal => analysis.list(projectId, { repositoryId }, signal));
  const items = runs.data?.items ?? [];
  const known = items.some(item => item.id === runId);
  return <label className="run-switcher">Analysis run
    <select value={runId} disabled={!runs.data} onChange={event => navigate(explorerPath(projectId, repositoryId, event.target.value))}>
      {!known && <option value={runId}>Run {shortId(runId)}</option>}
      {items.map(item => <option key={item.id} value={item.id}>
        {shortId(item.id)} · snapshot {shortId(item.snapshot_id)} · {runStatus[item.status]} · {when(item.created_at)}</option>)}
    </select>
    {runs.error && <span role="alert">{runs.error}</span>}
  </label>;
}

const STAGES: JobStage[] = ["QUEUED", "ACQUIRING", "EXTRACTING", "PUBLISHING"];
function StageList({ status }: { status: GraphStatus }) {
  const current = STAGES.indexOf(status.stage);
  return <ol className="stage-list" aria-label="Graph generation progress">{STAGES.map((stage, index) => {
    const state = status.status === "queued" ? (index === 0 ? "current" : "pending")
      : index < current ? "done" : index === current ? "current" : "pending";
    return <li key={stage} className={STAGE_CLASS[state]} aria-current={state === "current" ? "step" : undefined}>
      {state === "done" ? <CircleCheck size={16} aria-hidden/> : state === "current" ? <CircleDot size={16} aria-hidden/>
        : <Circle size={16} aria-hidden/>}{graphStage[stage]}</li>;
  })}</ol>;
}

/** Structural run lifecycle: polls queued/running runs and offers cancel, retry or re-run by role. */
function RunLifecycle({ project, run, refresh, poll }: {
  project: Project; run: AnalysisRun; refresh: () => void; poll: { error?: string; exhausted?: boolean; resume: () => void }
}) {
  const navigate = useNavigate();
  const action = useAction();
  const key = useRef<string>();
  const member = canAnalyze(project.role);
  const active = isActiveStatus(run.status);
  const retry = () => action.run(async () => {
    key.current ??= crypto.randomUUID();
    const { data } = canRetryRun(project.role) ? await analysis.retry(project.id, run.id, key.current)
      : await analysis.submit(project.id, run.snapshot_id, key.current);
    key.current = undefined;
    navigate(explorerPath(project.id, run.repository_source_id, data.id));
  });
  return <Card title={"Structural analysis " + runStatus[run.status].toLowerCase()}
    description={"Snapshot " + shortId(run.snapshot_id) + " · analyzer " + safeText(run.analyzer_version, 40)}>
    {active && <p role="status">{run.status === "queued" ? "Waiting for a worker to parse the snapshot." :
      "Parsing JavaScript and TypeScript sources. The graph can be generated once this completes."}</p>}
    {run.status === "failed" && <p role="alert">{jobFailure(run.error_code)}</p>}
    {run.status === "cancelled" && <p className="muted">This run was cancelled before it completed.</p>}
    {poll.error && <p role="alert">Status updates paused: {poll.error}</p>}
    {poll.exhausted && <p role="status">Automatic status updates stopped. Refresh to check again.</p>}
    <dl className="metadata flex-wrap"><div><dt>Submitted</dt><dd>{when(run.created_at)}</dd></div>
      <div><dt>Started</dt><dd>{when(run.started_at)}</dd></div><div><dt>Finished</dt><dd>{when(run.finished_at)}</dd></div></dl>
    <div className="actions mt-4">
      {(poll.error || poll.exhausted) && <Button variant="secondary" onClick={poll.resume}>Refresh status</Button>}
      {active && member && <Button variant="secondary" disabled={action.busy} onClick={() => action.run(async () => {
        if (!window.confirm("Cancel this analysis run?")) return;
        await analysis.cancel(project.id, run.id);
        refresh();
      })}>Cancel analysis</Button>}
      {!active && member && <Button disabled={action.busy} onClick={retry}>
        {canRetryRun(project.role) ? "Retry analysis" : "Run analysis again"}</Button>}
      {!member && !active && <p className="muted text-sm">Viewers cannot start analysis. Ask a project member.</p>}
    </div>
    {action.error && <p role="alert">{action.error}</p>}
  </Card>;
}

/** Graph lifecycle for a completed run: not started → queued → running → completed | failed | cancelled. */
function GraphLifecycle({ project, run }: { project: Project; run: AnalysisRun }) {
  const p = project.id;
  const [revision, setRevision] = useState(0);
  const summary = useRequest("explorer-summary:" + run.id + ":" + revision, signal => graph.runSummary(p, run.id, signal));
  const state: RunExplorerSummary["graph_status"] | undefined = summary.data?.graph_status;
  const active = !!state && isActiveStatus(state);
  const status = usePolling<GraphStatus>(active ? "graph:" + run.id + ":" + revision : undefined,
    signal => graph.status(p, run.id, signal), data => isActiveStatus(data.status), () => setRevision(n => n + 1));
  // The latest graph status is needed for failure codes, so terminal states are read once as well.
  const terminal = useRequest(state === "failed" || state === "cancelled" ? "graph-final:" + run.id + ":" + revision : undefined,
    signal => graph.status(p, run.id, signal));
  const action = useAction();
  const key = useRef<string>();
  const member = canAnalyze(project.role);
  const keyed = (work: (k: string) => Promise<unknown>) => action.run(async () => {
    key.current ??= crypto.randomUUID();
    await work(key.current);
    key.current = undefined;
    setRevision(n => n + 1);
  });

  if (summary.error) return <ErrorState title="Graph status unavailable" description={summary.error} onRetry={summary.reload}/>;
  if (!summary.data) return <LoadingState title="Checking dependency graph"/>;
  if (state === "completed") return <Workspace projectId={p} runId={run.id}/>;
  const current = status.data;
  const failure = terminal.data;
  return <Card title={state === "not_started" ? "Generate the dependency graph" : "Dependency graph " + runStatus[state!].toLowerCase()}
    description="Builds a versioned graph of files, modules, symbols and packages from this run's static structure.">
    {state === "not_started" && (member ? <p className="muted">Structural analysis completed with{" "}
      {run.counts?.files ?? 0} files. Generate the graph to explore it.</p> :
      <p className="muted">No graph has been generated yet. Viewers cannot start generation; ask a project member.</p>)}
    {active && (current ? <StageList status={current}/> : <p role="status">Checking graph progress…</p>)}
    {state === "failed" && <p role="alert">Graph generation failed. {jobFailure(failure?.error_code ?? null)}</p>}
    {state === "cancelled" && <p className="muted">Graph generation was cancelled.</p>}
    {status.error && <p role="alert">Status updates paused: {status.error}</p>}
    {status.exhausted && <p role="status">Automatic status updates stopped. Refresh to check again.</p>}
    <div className="actions mt-4">
      {(status.error || status.exhausted) && <Button variant="secondary" onClick={status.resume}>Refresh status</Button>}
      {member && state === "not_started" && <Button disabled={action.busy} onClick={() => keyed(k => graph.submit(p, run.id, k))}>
        <Network size={16}/>{action.busy ? "Queuing…" : "Generate graph"}</Button>}
      {member && active && <Button variant="secondary" disabled={action.busy} onClick={() => action.run(async () => {
        if (!window.confirm("Cancel graph generation?")) return;
        await graph.cancel(p, run.id);
        setRevision(n => n + 1);
      })}>Cancel generation</Button>}
      {member && (state === "failed" || state === "cancelled") &&
        <Button disabled={action.busy} onClick={() => keyed(k => graph.retry(p, run.id, k))}>Retry generation</Button>}
    </div>
    {action.error && <p role="alert">{action.error}</p>}
  </Card>;
}

export function ExplorerPage({ project, repositoryId, runId }: { project: Project; repositoryId: string; runId: string }) {
  const p = project.id;
  const [query, setQuery] = useSearchParams();
  const flowView = query.get("view") === "flow";
  const repository = useResource(useCallback(() => repositories.get(p, repositoryId), [p, repositoryId]));
  const [revision, setRevision] = useState(0);
  const run = usePolling<AnalysisRun>(runId + ":" + revision, signal => analysis.get(p, runId, signal),
    data => isActiveStatus(data.status));
  const data = run.data;
  const base = "/projects/" + p + "/repositories/" + repositoryId;
  if (run.error && !data) return <ErrorState title="Analysis run unavailable" description={run.error} onRetry={run.resume}/>;
  const mismatch = data && data.repository_source_id !== repositoryId;
  return <div className="space-y-5">
    <p className="breadcrumb"><Link to={"/projects/" + p + "/repositories"}>Repositories</Link> /{" "}
      <Link to={base}>{repository.data ? safeText(repository.data.name, 120) : "Repository"}</Link> / Run {shortId(runId)}</p>
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0"><h2 className="text-2xl">Architecture explorer</h2>
        {data && <p className="muted text-sm">Snapshot <span className="font-mono">{shortId(data.snapshot_id)}</span>
          {data.source_revision && <> at commit <span className="font-mono">{safeText(data.source_revision, 40).slice(0, 12)}</span></>}
          {" · "}<StatusBadge status={data.status}>{runStatus[data.status]}</StatusBadge></p>}
      </div>
      <RunSwitcher projectId={p} repositoryId={repositoryId} runId={runId} status={data?.status}/>
    </div>
    {!data ? <LoadingState title="Loading analysis run"/> : mismatch ?
      <ErrorState title="Analysis run unavailable" description="This run belongs to a different repository."/> :
      data.status === "completed" ? <>
        <nav className="actions" aria-label="Explorer view">
          <Button aria-pressed={!flowView} variant={flowView ? "secondary" : "primary"} onClick={() => setQuery({})}>Dependencies</Button>
          <Button aria-pressed={flowView} variant={flowView ? "primary" : "secondary"} onClick={() => setQuery({ view: "flow" })}>Execution flow</Button>
        </nav>
        {flowView ? <FlowWorkspace key={data.id} project={project} runId={data.id}/> :
          <GraphLifecycle key={data.id} project={project} run={data}/>}
      </> :
      <RunLifecycle project={project} run={data} refresh={() => setRevision(n => n + 1)} poll={run}/>}
  </div>;
}
