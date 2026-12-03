import { lazy, Suspense, useCallback, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Ban, GitCommitHorizontal, Network, RotateCw, Sparkles, Waypoints, Workflow } from "lucide-react";
import { Select } from "@/components/ui/select";
const AIWorkspace = lazy(() => import("@/features/ai/Workspace"));
import { TabIndicator } from "@/components/motion";
import { DescriptionList, RelativeTime, Stepper, type StepState } from "@/components/patterns/Primitives";
import { usePageMeta, useShell } from "@/app/shell/context";
import { confirm } from "@/lib/confirm";
import { cn } from "@/lib/cn";
import { projectCrumbs } from "../projects/ProjectPage";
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
import { first, prefetch } from "../../lib/prefetch";
import { useRequest } from "./useRequest";
const FlowWorkspace = lazy(() => import("./FlowWorkspace").then(module => ({ default: module.FlowWorkspace })));
import { Workspace } from "./Workspace";
import { StatusBadge } from "@/components/ui/status-badge";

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
  // Reloads when the current run changes status so its label never goes stale. Waiting for the first status
  // avoids requesting the same list twice on every explorer visit (once unknown, once loaded).
  const runs = useRequest(status ? "runs:" + repositoryId + ":" + runId + ":" + status : undefined,
    signal => analysis.list(projectId, { repositoryId }, signal));
  const items = runs.data?.items ?? [];
  const known = items.some(item => item.id === runId);
  return <label className="run-switcher grid gap-1 text-caption text-fg-subtle">Analysis run
    <Select size="sm" value={runId} disabled={!runs.data} className="font-mono text-code-sm" onChange={event => navigate(explorerPath(projectId, repositoryId, event.target.value))}>
      {!known && <option value={runId}>Run {shortId(runId)}</option>}
      {items.map(item => <option key={item.id} value={item.id}>
        {shortId(item.id)} · snapshot {shortId(item.snapshot_id)} · {runStatus[item.status]} · {when(item.created_at)}</option>)}
    </Select>
    {runs.error && <span role="alert">{runs.error}</span>}
  </label>;
}

const STAGES: JobStage[] = ["QUEUED", "ACQUIRING", "EXTRACTING", "PUBLISHING"];
function StageList({ status }: { status: GraphStatus }) {
  const current = STAGES.indexOf(status.stage);
  return <Stepper label="Graph generation progress" steps={STAGES.map((stage, index) => {
    const state: StepState = status.status === "queued" ? (index === 0 ? "current" : "pending")
      : index < current ? "done" : index === current ? "current" : "pending";
    return { key: stage, label: graphStage[stage], state };
  })}/>;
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
    {active && <p role="status" className="text-body text-highlight-fg">{run.status === "queued" ? "Waiting for a worker to parse the snapshot." :
      "Parsing supported repository sources. The graph can be generated once this completes."}</p>}
    {active && <Stepper label="Analysis progress" steps={[
      { key: "queued", label: "Waiting for a worker", state: run.status === "queued" ? "current" : "done" },
      { key: "parsing", label: "Parsing sources", state: run.status === "running" ? "current" : "pending" },
      { key: "graph", label: "Ready to build the graph", state: "pending" }]}/>}
    {run.status === "failed" && <p role="alert" className="text-body text-danger">{jobFailure(run.error_code)}</p>}
    {run.status === "cancelled" && <p className="muted">This run was cancelled before it completed.</p>}
    {poll.error && <p role="alert" className="text-body text-danger">Status updates paused: {poll.error}</p>}
    {poll.exhausted && <p role="status" className="text-body text-fg-muted">Automatic status updates stopped. Refresh to check again.</p>}
    <DescriptionList className="mt-4 sm:grid-cols-3" items={[{ label: "Submitted", value: <RelativeTime value={run.created_at}/> },
      { label: "Started", value: <RelativeTime value={run.started_at}/> }, { label: "Finished", value: <RelativeTime value={run.finished_at}/> }]}/>
    <div className="actions mt-4">
      {(poll.error || poll.exhausted) && <Button variant="secondary" onClick={poll.resume}><RotateCw aria-hidden/>Refresh status</Button>}
      {active && member && <Button variant="secondary" disabled={action.busy} onClick={() => action.run(async () => {
        if (!(await confirm({ title: "Cancel this analysis run?", description: "The worker stops at its next safe checkpoint. You can run the analysis again later.",
          confirmLabel: "Cancel analysis", cancelLabel: "Keep running", destructive: true }))) return;
        await analysis.cancel(project.id, run.id);
        refresh();
      })}><Ban aria-hidden/>Cancel analysis</Button>}
      {!active && member && <Button disabled={action.busy} onClick={retry}>
        {canRetryRun(project.role) ? "Retry analysis" : "Run analysis again"}</Button>}
      {!member && !active && <p className="muted text-sm">Viewers cannot start analysis. Ask a project member.</p>}
    </div>
    {action.error && <p role="alert" className="mt-3 text-body text-danger">{action.error}</p>}
  </Card>;
}

/** Graph lifecycle for a completed run: not started → queued → running → completed | failed | cancelled. */
function GraphLifecycle({ project, run }: { project: Project; run: AnalysisRun }) {
  const p = project.id;
  const [revision, setRevision] = useState(0);
  const summary = useRequest("explorer-summary:" + run.id + ":" + revision,
    signal => first("summary:" + p + ":" + run.id, () => graph.runSummary(p, run.id, signal)));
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
  if (!summary.data) return <LoadingState title="Checking dependency graph" lines={4}/>;
  if (state === "completed") return <Workspace projectId={p} runId={run.id}/>;
  const current = status.data;
  const failure = terminal.data;
  return <Card title={state === "not_started" ? "Generate the dependency graph" : "Dependency graph " + runStatus[state!].toLowerCase()}
    description="Builds a versioned graph of files, modules, symbols and packages from this run's static structure.">
    {state === "not_started" && (member ? <p className="muted">Structural analysis completed with{" "}
      {run.counts?.files ?? 0} files. Generate the graph to explore it.</p> :
      <p className="muted">No graph has been generated yet. Viewers cannot start generation; ask a project member.</p>)}
    {active && (current ? <StageList status={current}/> : <p role="status" className="text-body text-highlight-fg">Checking graph progress…</p>)}
    {state === "failed" && <p role="alert" className="text-body text-danger">Graph generation failed. {jobFailure(failure?.error_code ?? null)}</p>}
    {state === "cancelled" && <p className="muted">Graph generation was cancelled.</p>}
    {status.error && <p role="alert" className="text-body text-danger">Status updates paused: {status.error}</p>}
    {status.exhausted && <p role="status" className="text-body text-fg-muted">Automatic status updates stopped. Refresh to check again.</p>}
    <div className="actions mt-4">
      {(status.error || status.exhausted) && <Button variant="secondary" onClick={status.resume}><RotateCw aria-hidden/>Refresh status</Button>}
      {member && state === "not_started" && <Button disabled={action.busy} onClick={() => keyed(k => graph.submit(p, run.id, k))}>
        <Network size={16}/>{action.busy ? "Queuing…" : "Generate graph"}</Button>}
      {member && active && <Button variant="secondary" disabled={action.busy} onClick={() => action.run(async () => {
        if (!(await confirm({ title: "Cancel graph generation?", description: "You can retry generation afterwards.",
          confirmLabel: "Cancel generation", cancelLabel: "Keep generating", destructive: true }))) return;
        await graph.cancel(p, run.id);
        setRevision(n => n + 1);
      })}>Cancel generation</Button>}
      {member && (state === "failed" || state === "cancelled") &&
        <Button disabled={action.busy} onClick={() => keyed(k => graph.retry(p, run.id, k))}><RotateCw aria-hidden/>Retry generation</Button>}
    </div>
    {action.error && <p role="alert" className="mt-3 text-body text-danger">{action.error}</p>}
  </Card>;
}

/** Deep links: request the run and its graph summary while the project itself is still loading. */
export function prefetchRun(projectId: string, runId: string) {
  const run = prefetch("run:" + projectId + ":" + runId, () => analysis.get(projectId, runId));
  // Only a run already completed has a graph summary worth reusing; one fetched while the run was still
  // active would be stale by the time the graph view mounts.
  prefetch("summary:" + projectId + ":" + runId, () => run.then(response =>
    response?.data.status === "completed" ? graph.runSummary(projectId, runId) : undefined));
}

export function ExplorerPage({ project, repositoryId, runId }: { project: Project; repositoryId: string; runId: string }) {
  const p = project.id;
  const [query, setQuery] = useSearchParams();
  const flowView = query.get("view") === "flow";
  const aiView = query.get("view") === "ai";
  const repository = useResource(useCallback(() => repositories.get(p, repositoryId), [p, repositoryId]));
  const [revision, setRevision] = useState(0);
  const run = usePolling<AnalysisRun>(runId + ":" + revision,
    signal => first("run:" + p + ":" + runId, () => analysis.get(p, runId, signal)),
    data => isActiveStatus(data.status));
  const data = run.data;
  const base = "/projects/" + p + "/repositories/" + repositoryId;
  const shell = useShell();
  // The dependency view's URL is kept while the flow view is open, so switching back restores it (AURA 0 U-09).
  const [dependencyQuery, setDependencyQuery] = useState("");
  usePageMeta(projectCrumbs(project, { label: "Repositories", to: "/projects/" + p + "/repositories" },
    repository.data ? { label: safeText(repository.data.name, 80), to: base } : { label: "Repository", loading: true },
    { label: "Run " + shortId(runId) }));
  if (run.error && !data) return <ErrorState title="Analysis run unavailable" description={run.error} onRetry={run.resume}/>;
  const mismatch = data && data.repository_source_id !== repositoryId;
  const completed = data?.status === "completed" && !mismatch;
  const switchView = (flow: boolean) => {
    if (!aiView && flow === flowView) return;
    if (flow) { setDependencyQuery(query.toString()); setQuery({ view: "flow" }); }
    else setQuery(new URLSearchParams(dependencyQuery));
  };
  return <div className={cn("flex flex-col gap-3", completed && "lg:h-[calc(100dvh-var(--dt-layout-header-height)-1.5rem)]",
    completed && shell.focusMode && "lg:h-[calc(100dvh-1.5rem)]")}>
    {!shell.focusMode && <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div className="min-w-0 space-y-1">
        <p className="font-mono text-overline uppercase text-brand-fg">{repository.data ? safeText(repository.data.name, 80) : "Repository"}</p>
        <div className="flex flex-wrap items-center gap-3">
          <h1 data-slot="page-title" tabIndex={-1} className="text-h2 text-fg outline-none">Architecture explorer</h1>
          {data && <StatusBadge status={data.status}>{runStatus[data.status]}</StatusBadge>}
        </div>
        {data && <p className="flex flex-wrap items-center gap-x-2 text-small text-fg-muted">Snapshot <span className="font-mono">{shortId(data.snapshot_id)}</span>
          {data.source_revision && <><span aria-hidden>·</span><GitCommitHorizontal className="size-3.5" aria-hidden/>commit{" "}
            <span className="font-mono">{safeText(data.source_revision, 40).slice(0, 12)}</span></>}</p>}
      </div>
      <div className="flex min-w-0 max-w-full flex-wrap items-end gap-3">
        {completed && <nav aria-label="Explorer view" className="flex max-w-full flex-wrap items-center gap-1 rounded-md border border-border bg-surface-1 p-1">
          {[{ flow: false, label: "Dependencies", icon: Waypoints }, { flow: true, label: "Execution flow", icon: Workflow }].map(item =>
            <button key={item.label} type="button" aria-pressed={!aiView && flowView === item.flow} onClick={() => switchView(item.flow)}
              className={cn("relative flex h-8 items-center gap-2 rounded-sm px-3 text-body-strong transition-colors duration-fast",
                !aiView && flowView === item.flow ? "bg-surface-3 text-fg" : "text-fg-muted hover:text-fg")}>
              <item.icon className="size-4" aria-hidden/>{item.label}
              {!aiView && flowView === item.flow && <TabIndicator id="explorer-view" className="-bottom-1"/>}
            </button>)}
          <button type="button" aria-pressed={aiView} onClick={() => setQuery({ view: "ai" })}
            className={cn("relative flex h-8 items-center gap-2 rounded-sm px-3 text-body-strong", aiView ? "bg-surface-3 text-fg" : "text-fg-muted hover:text-fg")}>
            <Sparkles className="size-4" aria-hidden/>AI assistant{aiView && <TabIndicator id="explorer-view" className="-bottom-1"/>}</button>
        </nav>}
        <RunSwitcher projectId={p} repositoryId={repositoryId} runId={runId} status={data?.status}/>
      </div>
    </div>}
    <div className="min-h-0 flex-1">
    {!data ? <LoadingState title="Loading analysis run" lines={6}/> : mismatch ?
      <ErrorState title="Analysis run unavailable" description="This run belongs to a different repository."/> :
      data.status === "completed" ? (aiView ? <Suspense fallback={<LoadingState title="Opening assistant" lines={4}/>}>
        <AIWorkspace key={p + data.id} projectId={p} runId={data.id} revision={data.source_revision ?? data.content_digest}/></Suspense> :
        flowView ? <Suspense fallback={<LoadingState title="Opening execution flow" lines={4}/>}><FlowWorkspace key={data.id} project={project} runId={data.id}/></Suspense> :
          <GraphLifecycle key={data.id} project={project} run={data}/>) :
      <RunLifecycle project={project} run={data} refresh={() => setRevision(n => n + 1)} poll={run}/>}
    </div>
  </div>;
}
