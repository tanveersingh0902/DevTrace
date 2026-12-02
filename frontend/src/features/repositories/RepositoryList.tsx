import { useCallback, useState } from "react";
import { Archive, ChevronLeft, ChevronRight, FolderGit2, Github, Plus } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusBadge } from "@/components/ui/status-badge";
import { Stagger, StaggerItem } from "@/components/motion";
import { Section } from "@/components/patterns/PageHeader";
import { RelativeTime } from "@/components/patterns/Primitives";
import { EmptyState, ErrorState, LoadingState } from "../../components/PageState";
import type { Project } from "../../lib/contracts";
import { safeText } from "../explorer/labels";
import { useResource } from "../projects/useResource";
import { repositories } from "./api";
import { canManage, repositoryStatus } from "./labels";
import { RepositoryForm } from "./RepositoryForm";

function ListSkeleton() {
  return <ul className="grid gap-2">{Array.from({ length: 3 }, (_, i) => <li key={i} className="flex items-center gap-4 rounded-lg border border-border bg-surface-1 p-4">
    <Skeleton className="size-9"/><div className="flex-1 space-y-2"><Skeleton className="h-4 w-1/4"/><Skeleton className="h-3 w-1/2"/></div>
    <Skeleton className="h-5 w-20"/></li>)}</ul>;
}

export function RepositoryList({ project }: { project: Project }) {
  const [creating, setCreating] = useState(false);
  const [cursors, setCursors] = useState<(string | undefined)[]>([undefined]);
  const cursor = cursors.at(-1);
  const page = useResource(useCallback(() => repositories.list(project.id, cursor), [project.id, cursor]));
  const navigate = useNavigate();
  const manage = canManage(project.role);
  const base = "/projects/" + project.id + "/repositories/";
  const items = page.data?.items;
  return <Section id="repositories" title="Repositories" description="Register public GitHub repositories or ZIP archives and import immutable snapshots."
    actions={manage && <Button onClick={() => setCreating(true)}><Plus size={16} aria-hidden/> New repository</Button>}>
    <Dialog open={creating} onOpenChange={setCreating}>
      <DialogContent>
        <DialogHeader><DialogTitle>Register a repository</DialogTitle>
          <DialogDescription>Registration stores metadata only. Import a snapshot next.</DialogDescription></DialogHeader>
        <RepositoryForm cancel={() => setCreating(false)} save={async body => {
          const { data } = await repositories.create(project.id, body);
          navigate(base + data.id, { state: { repositoryCreated: true } });
        }}/>
      </DialogContent>
    </Dialog>
    {page.error ? <ErrorState title="Repositories unavailable" description={page.error} onRetry={page.reload}/> :
      !items ? <LoadingState title="Loading repositories"><ListSkeleton/></LoadingState> : !items.length ?
      <EmptyState icon={<FolderGit2 className="size-5" aria-hidden/>} title="No repositories yet" description={manage ? "Register a repository to import its source."
        : "A project owner or administrator can register repositories."}/> :
      <Stagger as="ul" className="grid grid-cols-1 gap-2"><>{items.map(repo => <StaggerItem as="li" key={repo.id}>
        <Link className="repo-row group flex items-center gap-4 rounded-lg border border-border bg-surface-1 p-4 transition-[border-color,background-color] duration-base
          hover:border-border-strong hover:bg-surface-2" to={base + repo.id}>
          <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-md border border-border bg-surface-2 text-fg-muted group-hover:text-fg">
            {repo.source_type === "GITHUB" ? <Github size={17}/> : <Archive size={17}/>}</span>
          <div className="min-w-0 flex-1">
            <h3 data-slot="row-title" className="truncate text-body-strong text-fg">{safeText(repo.name, 120)}</h3>
            <p className="truncate font-mono text-code-sm text-fg-subtle">{repo.source_url ? safeText(repo.source_url, 200) : "ZIP archive upload"}</p>
          </div>
          <span className="hidden text-caption text-fg-subtle sm:inline">Updated <RelativeTime value={repo.updated_at}/></span>
          <StatusBadge status={repo.status}>{repositoryStatus[repo.status]}</StatusBadge>
          <ChevronRight size={16} aria-hidden className="text-fg-subtle transition-transform duration-base group-hover:translate-x-0.5"/></Link>
      </StaggerItem>)}</></Stagger>}
    {(cursors.length > 1 || page.data?.next_cursor) && <div className="flex justify-end gap-2">{cursors.length > 1 &&
      <Button variant="secondary" onClick={() => setCursors(c => c.slice(0, -1))}><ChevronLeft aria-hidden/>Previous repositories</Button>}
      {page.data?.next_cursor && <Button variant="secondary"
        onClick={() => setCursors([...cursors, page.data!.next_cursor!])}>More repositories<ChevronRight aria-hidden/></Button>}</div>}
  </Section>;
}
