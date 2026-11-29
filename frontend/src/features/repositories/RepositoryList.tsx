import { useCallback, useState } from "react";
import { Archive, ChevronRight, Github, Plus } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState, ErrorState, LoadingState } from "../../components/PageState";
import type { Project } from "../../lib/contracts";
import { useResource } from "../projects/useResource";
import { repositories } from "./api";
import { canManage, repositoryStatus } from "./labels";
import { RepositoryForm } from "./RepositoryForm";
import { StatusBadge } from "@/components/ui/status-badge";

export function RepositoryList({ project }: { project: Project }) {
  const [creating, setCreating] = useState(false);
  const [cursors, setCursors] = useState<(string | undefined)[]>([undefined]);
  const cursor = cursors.at(-1);
  const page = useResource(useCallback(() => repositories.list(project.id, cursor), [project.id, cursor]));
  const navigate = useNavigate();
  const manage = canManage(project.role);
  const base = "/projects/" + project.id + "/repositories/";
  return <div className="space-y-5">
    <div className="section-head"><div><h2>Repositories</h2>
      <p className="muted">Register public GitHub repositories or ZIP archives and import immutable snapshots.</p></div>
      {manage && !creating && <Button onClick={() => setCreating(true)}><Plus size={16}/> New repository</Button>}</div>
    {creating && <Card title="Register a repository" description="Registration stores metadata only. Import a snapshot next.">
      <RepositoryForm cancel={() => setCreating(false)} save={async body => {
        const { data } = await repositories.create(project.id, body);
        navigate(base + data.id, { state: { repositoryCreated: true } });
      }}/></Card>}
    {page.error ? <ErrorState title="Repositories unavailable" description={page.error} onRetry={page.reload}/> :
      !page.data ? <LoadingState title="Loading repositories"/> : !page.data.items.length ?
      <EmptyState title="No repositories yet" description={manage ? "Register a repository to import its source."
        : "A project owner or administrator can register repositories."}/> :
      <ul className="grid gap-3" aria-label="Repositories">{page.data.items.map(repo => <li key={repo.id}>
        <Link className="repo-row" to={base + repo.id}>
          {repo.source_type === "GITHUB" ? <Github size={20} aria-hidden/> : <Archive size={20} aria-hidden/>}
          <div className="min-w-0 flex-1"><h3>{repo.name}</h3>
            <p className="muted truncate text-sm">{repo.source_url ?? "ZIP archive upload"}</p></div>
          <StatusBadge status={repo.status}>{repositoryStatus[repo.status]}</StatusBadge>
          <ChevronRight size={16} aria-hidden/></Link></li>)}</ul>}
    <div className="actions">{cursors.length > 1 &&
      <Button variant="secondary" onClick={() => setCursors(c => c.slice(0, -1))}>Previous repositories</Button>}
      {page.data?.next_cursor && <Button variant="secondary"
        onClick={() => setCursors([...cursors, page.data!.next_cursor!])}>More repositories</Button>}</div>
  </div>;
}
