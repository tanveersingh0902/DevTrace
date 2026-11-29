import { useCallback, useState } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { Card } from "../../components/Card";
import { Button } from "../../components/Button";
import { ErrorState, LoadingState } from "../../components/PageState";
import { projects } from "./api";
import { ProjectForm } from "./ProjectForm";
import { Members } from "./Members";
import { useResource } from "./useResource";
import { errorMessage } from "../../lib/errors";
import { RepositoryList } from "../repositories/RepositoryList";
import { RepositoryPage } from "../repositories/RepositoryPage";

export function ProjectPage({ id, tab, repositoryId }: { id: string; tab: string; repositoryId?: string }) {
  const project = useResource(useCallback(() => projects.get(id), [id]));
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();
  const data = project.data;
  if (project.error) return <ErrorState title="Project unavailable" description={project.error} onRetry={project.reload}/>;
  if (!data) return <LoadingState title="Loading project"/>;
  const edit = data.role === "OWNER" || data.role === "ADMIN";
  const base = "/projects/" + id;
  return <div className="space-y-6">
    <p className="breadcrumb"><Link to="/dashboard">Projects</Link> / Project details</p>
    <div className="flex flex-wrap items-center gap-4"><h1>{data.name}</h1><span className="badge">{data.role}</span></div>
    <nav className="tabs" aria-label="Project navigation"><NavLink end to={base}>Overview</NavLink>
      <NavLink to={base + "/repositories"}>Repositories</NavLink>
      <NavLink to={base + "/members"}>Members</NavLink>{edit && <NavLink to={base + "/settings"}>Settings</NavLink>}</nav>
    {(notice || location.state?.created) && <p role="status">{notice || "Project created."}</p>}
    {tab === "overview" ? <>
      <Card title="Project overview"><p className="whitespace-pre-wrap">{data.description || "No description provided."}</p>
        <dl className="metadata"><div><dt>Created</dt><dd>{new Date(data.created_at).toLocaleDateString()}</dd></div>
        <div><dt>Updated</dt><dd>{new Date(data.updated_at).toLocaleDateString()}</dd></div></dl></Card>
      <Card title="Repository intake" description="Register public GitHub repositories or ZIP archives and import immutable source snapshots.">
        <Link className="text-link" to={base + "/repositories"}>View repositories</Link></Card>
      <Card title="Repository analysis" description="Planned for a future release. Dependency graphs and analysis will appear here."/>
    </> : tab === "repositories" ? (repositoryId ? <RepositoryPage key={repositoryId} project={data} repositoryId={repositoryId}/>
      : <RepositoryList project={data}/>) : tab === "members" ? <Members project={data} transferred={() => {
      setNotice("Ownership transferred. Your role is now ADMIN."); project.reload();
    }}/> : tab === "settings" && edit ? <>
      <Card title="Project settings"><ProjectForm initial={data} save={async body => {
        await projects.update(id, body); setNotice("Project updated."); project.reload();
      }}/></Card>
      {data.role === "OWNER" && <Card title="Delete project" description="Permanently delete this project and all its memberships.">
        <Button variant="secondary" disabled={busy} onClick={async () => {
          if (!window.confirm("Permanently delete " + data.name + " and all its memberships?")) return;
          setBusy(true);
          try { await projects.delete(id); navigate("/dashboard", { replace: true }); }
          catch (cause) { setError(errorMessage(cause)); setBusy(false); }
        }}>Delete project</Button>{error && <p role="alert">{error}</p>}</Card>}
    </> : <ErrorState title="Page unavailable" description="This page is unavailable for your current project access."/>}
  </div>;
}
