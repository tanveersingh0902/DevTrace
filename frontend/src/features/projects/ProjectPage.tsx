import { useEffect, lazy, Suspense, useCallback, useState } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { ArrowRight, CircleCheck, FolderGit2, Network, TriangleAlert, Upload } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/status-badge";
import { notify } from "@/lib/notify";
import { PageTransition, TabIndicator } from "@/components/motion";
import { RouteProgress } from "@/components/RouteProgress";
import { PageHeader } from "@/components/patterns/PageHeader";
import { DescriptionList, RelativeTime } from "@/components/patterns/Primitives";
import { usePageMeta, useShellProject, type Crumb } from "@/app/shell/context";
import { confirm } from "@/lib/confirm";
import { cn } from "@/lib/cn";
import type { Project } from "@/lib/contracts";
import { ErrorState, LoadingState } from "../../components/PageState";
import { ROLE_VARIANT } from "../dashboard/DashboardPage";
import { safeText } from "../explorer/labels";
import { projects } from "./api";
import { ProjectForm } from "./ProjectForm";
import { Members } from "./Members";
import { useResource } from "./useResource";
import { errorMessage } from "../../lib/errors";
import { RepositoryList } from "../repositories/RepositoryList";
import { RepositoryPage } from "../repositories/RepositoryPage";
import { repositories } from "../repositories/api";
import { repositoryStatus } from "../repositories/labels";
// React Flow and the layout engine load only when an explorer route opens.
const loadExplorer = () => import("../explorer/ExplorerPage");
const ExplorerPage = lazy(() => loadExplorer().then(module => ({ default: module.ExplorerPage })));

const TAB_LABEL: Record<string, string> = { overview: "Overview", repositories: "Repositories", members: "Members", settings: "Settings" };

/** Breadcrumbs for pages inside a project (patterns/navigation.md). */
export function projectCrumbs(project: Project, ...rest: Crumb[]): Crumb[] {
  return [{ label: "Projects", to: "/dashboard" }, { label: safeText(project.name, 80), to: "/projects/" + project.id }, ...rest];
}

function ProjectTabs({ base, edit }: { base: string; edit: boolean }) {
  const tabs = [{ to: base, label: "Overview", end: true }, { to: base + "/repositories", label: "Repositories" },
    { to: base + "/members", label: "Members" }, ...(edit ? [{ to: base + "/settings", label: "Settings" }] : [])];
  return <nav aria-label="Project navigation" className="-mx-1 overflow-x-auto border-b border-border">
    <ul className="flex min-w-max gap-1 px-1">
      {tabs.map(tab => <li key={tab.to}><NavLink end={tab.end} to={tab.to} className={({ isActive }) => cn(
        "relative inline-flex h-10 items-center rounded-t-sm px-3 text-body-strong transition-colors duration-fast",
        isActive ? "text-fg" : "text-fg-muted hover:text-fg")}>
        {({ isActive }) => <>{tab.label}{isActive && <TabIndicator id="project-tab"/>}</>}
      </NavLink></li>)}
    </ul>
  </nav>;
}

/** Overview: description, dates and the repositories already in this project (first page, existing endpoint). */
function Overview({ project }: { project: Project }) {
  const base = "/projects/" + project.id;
  const repos = useResource(useCallback(() => repositories.list(project.id), [project.id]));
  const items = repos.data?.items ?? [];
  const ready = items.filter(repo => repo.status === "READY").length;
  const steps = [
    { icon: FolderGit2, title: "Register a repository", text: "A public GitHub repository or a ZIP archive.", done: items.length > 0 },
    { icon: Upload, title: "Import a snapshot", text: "An immutable, content-addressed copy of the source.", done: ready > 0 },
    { icon: Network, title: "Analyze and explore", text: "Build the dependency graph and execution flow from the repository page.", done: false }
  ];
  return <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
    <div className="space-y-5">
      <Card title="Project overview">
        <p className="whitespace-pre-wrap text-body text-fg-muted [overflow-wrap:anywhere]">{project.description ? safeText(project.description, 2000) : "No description provided."}</p>
        <DescriptionList className="mt-5 border-t border-border pt-4 sm:grid-cols-3" items={[
          { label: "Your role", value: <Badge mono variant={ROLE_VARIANT[project.role]}>{project.role}</Badge> },
          { label: "Created", value: <RelativeTime value={project.created_at}/> },
          { label: "Updated", value: <RelativeTime value={project.updated_at}/> }
        ]}/>
      </Card>
      <Card title="Repository intake" description="Register public GitHub repositories or ZIP archives and import immutable source snapshots.">
        {repos.error ? <p role="alert" className="text-body text-danger">{repos.error}</p> : !repos.data ? <LoadingState title="Loading repositories" lines={2}/> :
          !items.length ? <p className="text-body text-fg-muted">No repositories yet.</p> :
          <ul className="divide-y divide-border rounded-md border border-border" aria-label="Project repositories">
            {items.slice(0, 5).map(repo => <li key={repo.id}><Link to={base + "/repositories/" + repo.id}
              className="flex items-center gap-3 px-3 py-2.5 text-body text-fg transition-colors duration-fast hover:bg-surface-2">
              <FolderGit2 className="size-4 shrink-0 text-fg-subtle" aria-hidden/>
              <span className="min-w-0 flex-1 truncate">{safeText(repo.name, 120)}</span>
              <StatusBadge status={repo.status}>{repositoryStatus[repo.status]}</StatusBadge></Link></li>)}
          </ul>}
        <Link className="text-link mt-4 inline-flex items-center gap-1" to={base + "/repositories"}>View repositories<ArrowRight className="size-3.5" aria-hidden/></Link>
      </Card>
    </div>
    <Card title="Architecture explorer" description="Analyze an imported snapshot from its repository page, generate the dependency graph and explore files, modules, symbols and packages.">
      <ol className="space-y-3" aria-label="Getting started">
        {steps.map(({ icon: Icon, title, text, done }, index) => <li key={title} className="flex gap-3">
          <span className={cn("grid size-8 shrink-0 place-items-center rounded-full border text-caption font-semibold",
            done ? "border-success/40 bg-success-soft text-success" : "border-border-strong bg-surface-2 text-fg-muted")}>
            {done ? <CircleCheck className="size-4" aria-label="Done"/> : index + 1}</span>
          <span className="min-w-0"><span className="flex items-center gap-1.5 text-body-strong text-fg"><Icon className="size-3.5 text-fg-subtle" aria-hidden/>{title}</span>
            <span className="block text-small text-fg-muted">{text}</span></span>
        </li>)}
      </ol>
      <Link className="text-link mt-5 inline-flex items-center gap-1" to={base + "/repositories"}>Choose a repository<ArrowRight className="size-3.5" aria-hidden/></Link>
    </Card>
  </div>;
}

function SettingsTab({ project, saved }: { project: Project; saved: () => void }) {
  const navigate = useNavigate();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const name = safeText(project.name, 120);
  return <div className="space-y-5">
    <Card title="Project settings" description="Rename the project or change its description."><ProjectForm initial={project} save={async body => {
      await projects.update(project.id, body); saved();
    }}/></Card>
    {project.role === "OWNER" && <section aria-labelledby="danger-title" className="rounded-lg border border-danger/40 bg-danger-soft/30 p-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 space-y-1">
          <h2 id="danger-title" data-slot="section-title" className="flex items-center gap-2 text-h4 text-danger">
            <TriangleAlert className="size-4" aria-hidden/>Danger zone</h2>
          <p className="text-body-strong text-fg">Delete project</p>
          <p className="text-small text-fg-muted">Permanently delete this project and all its memberships.</p>
        </div>
        <Button variant="destructive" disabled={busy} onClick={async () => {
          if (!(await confirm({ title: "Delete " + name + "?", description: "Permanently delete " + name +
            " and all its memberships? This cannot be undone.", confirmLabel: "Delete permanently", destructive: true }))) return;
          setBusy(true);
          try { await projects.delete(project.id); notify.success("Project deleted"); navigate("/dashboard", { replace: true }); }
          catch (cause) { setError(errorMessage(cause)); setBusy(false); }
        }}>Delete project</Button>
      </div>
      {error && <p role="alert" className="mt-3 text-body text-danger">{error}</p>}
    </section>}
  </div>;
}

export function ProjectPage({ id, tab, repositoryId, runId }: { id: string; tab: string; repositoryId?: string; runId?: string }) {
  useEffect(() => {
    // The explorer chunk is usually warm already; the run and summary then load alongside the project.
    if (repositoryId && runId) void loadExplorer().then(module => module.prefetchRun(id, runId))
      .catch(() => { /* Route loader reports failures on navigation. */ });
  }, [id, repositoryId, runId]);
  const project = useResource(useCallback(() => projects.get(id), [id]));
  const [notice, setNotice] = useState("");
  const location = useLocation();
  const data = project.data;
  useShellProject(data);
  const leaf = !repositoryId;
  usePageMeta(data ? projectCrumbs(data, ...(tab === "overview" ? [] : [{ label: TAB_LABEL[tab] ?? "Page" }]))
    : [{ label: "Projects", to: "/dashboard" }, { label: "Project", loading: true }], leaf);
  if (project.error) return <ErrorState title="Project unavailable" description={project.error} onRetry={project.reload}/>;
  if (!data) return <LoadingState title="Loading project" lines={4}/>;
  const edit = data.role === "OWNER" || data.role === "ADMIN";
  const base = "/projects/" + id;
  // Explorer and repository pages own the full width and their own headers.
  if (tab === "repositories" && repositoryId && runId) return <Suspense fallback={<><RouteProgress label="Loading explorer"/><LoadingState title="Loading explorer" lines={6}/></>}>
    <ExplorerPage key={repositoryId + runId} project={data} repositoryId={repositoryId} runId={runId}/></Suspense>;
  if (tab === "repositories" && repositoryId) return <RepositoryPage key={repositoryId} project={data} repositoryId={repositoryId}/>;
  const status = notice || (location.state?.created ? "Project created." : "");
  return <div className="space-y-6">
    <PageHeader eyebrow="Project" title={safeText(data.name, 120)} meta={<Badge mono variant={ROLE_VARIANT[data.role]}>{data.role}</Badge>}/>
    <ProjectTabs base={base} edit={edit}/>
    {status && <p role="status" className="flex items-center gap-2 rounded-md border border-success/30 bg-success-soft px-3 py-2 text-body text-success">
      <CircleCheck className="size-4 shrink-0" aria-hidden/>{status}</p>}
    <PageTransition id={tab}>
      {tab === "overview" ? <Overview project={data}/>
        : tab === "repositories" ? <RepositoryList project={data}/>
        : tab === "members" ? <Members project={data} transferred={() => {
          setNotice("Ownership transferred. Your role is now ADMIN."); project.reload();
        }}/> : tab === "settings" && edit ? <SettingsTab project={data} saved={() => { setNotice("Project updated."); project.reload(); }}/>
        : <ErrorState title="Page unavailable" description="This page is unavailable for your current project access."/>}
    </PageTransition>
  </div>;
}
