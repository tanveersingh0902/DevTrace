import { useCallback, useState } from "react";
import { Folder, FolderOpen, Plus, ChevronRight } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { Button } from "../../components/Button";
import { Card } from "../../components/Card";
import { ErrorState, LoadingState } from "../../components/PageState";
import { projects } from "../projects/api";
import { ProjectForm } from "../projects/ProjectForm";
import { useResource } from "../projects/useResource";

export function DashboardPage() {
  const [creating, setCreating] = useState(false);
  const [cursors, setCursors] = useState<(string | undefined)[]>([undefined]);
  const cursor = cursors.at(-1);
  const page = useResource(useCallback(() => projects.list(cursor), [cursor]));
  const navigate = useNavigate();
  return <div className="space-y-8">
    <div className="section-head"><div><p className="breadcrumb">Workspace / Dashboard</p>
      <h1>Projects</h1><p className="muted">Manage your projects and team access.</p></div>
      {!creating && <Button onClick={() => setCreating(true)}><Plus size={16}/> New project</Button>}</div>
    {creating && <Card title="New project"><ProjectForm cancel={() => setCreating(false)} save={async body => {
      const { data } = await projects.create(body);
      navigate("/projects/" + data.id, { state: { created: true } });
    }}/></Card>}
    {page.error ? <ErrorState title="Could not load projects" description={page.error} onRetry={page.reload}/> :
      !page.data ? <LoadingState title="Loading projects"/> : !page.data.items.length ?
      <section className="empty-panel"><FolderOpen size={40} strokeWidth={1.4}/><h2>No projects yet</h2>
        <p className="muted">Create your first project or ask a project owner to add you.</p></section> :
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{page.data.items.map(project =>
        <Link key={project.id} className="project-card" to={"/projects/" + project.id}>
          <div className="flex items-center justify-between"><Folder size={22} className="text-cyan-300"/><span className="badge">{project.role}</span></div>
          <h2>{project.name}</h2>{project.description && <p className="muted line-clamp-2">{project.description}</p>}
          <div className="card-foot">Updated {new Date(project.updated_at).toLocaleDateString()} <ChevronRight size={16}/></div>
        </Link>)}</div>}
    <div className="actions">{cursors.length > 1 && <Button variant="secondary" onClick={() => setCursors(c => c.slice(0,-1))}>Previous page</Button>}
      {page.data?.next_cursor && <Button variant="secondary" onClick={() => setCursors([...cursors, page.data!.next_cursor!])}>Next page</Button>}</div>
  </div>;
}
