import { useCallback, useEffect, useState } from "react";
import { ArrowUpRight, ChevronLeft, ChevronRight, FolderOpen, Plus } from "lucide-react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { Stagger, StaggerItem } from "@/components/motion";
import { PageHeader } from "@/components/patterns/PageHeader";
import { RelativeTime } from "@/components/patterns/Primitives";
import { usePageMeta } from "@/app/shell/context";
import type { Project, Role } from "@/lib/contracts";
import { EmptyState, ErrorState, LoadingState } from "../../components/PageState";
import { safeText } from "../explorer/labels";
import { projects } from "../projects/api";
import { ProjectForm } from "../projects/ProjectForm";
import { useResource } from "../projects/useResource";

export const ROLE_VARIANT: Record<Role, "brand" | "highlight" | "neutral"> = {
  OWNER: "brand", ADMIN: "brand", MEMBER: "highlight", VIEWER: "neutral"
};

function ProjectCard({ project }: { project: Project }) {
  const name = safeText(project.name, 120);
  return <Link to={"/projects/" + project.id} className="project-card group relative flex min-h-44 flex-col gap-3 overflow-hidden rounded-lg border border-border
    bg-surface-1 p-5 shadow-xs transition-[border-color,background-color,transform,box-shadow] duration-base ease-standard hover:-translate-y-0.5
    hover:border-border-strong hover:bg-surface-2 hover:shadow-md">
    <div className="flex items-start justify-between gap-3">
      <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-md border border-border bg-surface-2 font-mono text-body-strong
        text-brand-fg transition-colors duration-base group-hover:border-brand/40">{name.slice(0, 1).toUpperCase()}</span>
      <Badge mono variant={ROLE_VARIANT[project.role]}>{project.role}</Badge>
    </div>
    <div className="min-w-0 space-y-1">
      <h2 data-slot="card-title" className="text-h4 text-fg [overflow-wrap:anywhere]">{name}</h2>
      {project.description ? <p className="line-clamp-2 text-small text-fg-muted [overflow-wrap:anywhere]">{safeText(project.description, 400)}</p>
        : <p className="text-small text-fg-subtle">No description</p>}
    </div>
    <div className="mt-auto flex items-center justify-between border-t border-border pt-3 text-caption text-fg-subtle">
      <span>Updated <RelativeTime value={project.updated_at}/></span>
      <ArrowUpRight className="size-4 transition-transform duration-base group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-fg" aria-hidden/>
    </div>
  </Link>;
}

function ProjectGridSkeleton() {
  return <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
    {Array.from({ length: 6 }, (_, i) => <div key={i} className="min-h-44 space-y-3 rounded-lg border border-border bg-surface-1 p-5">
      <div className="flex justify-between"><Skeleton className="size-9"/><Skeleton className="h-5 w-14"/></div>
      <Skeleton className="h-5 w-2/3"/><Skeleton className="h-3 w-5/6"/><Skeleton className="h-3 w-1/2"/>
    </div>)}
  </div>;
}

export function DashboardPage() {
  const location = useLocation();
  const [creating, setCreating] = useState(!!location.state?.create);
  const [cursors, setCursors] = useState<(string | undefined)[]>([undefined]);
  const cursor = cursors.at(-1);
  const page = useResource(useCallback(() => projects.list(cursor), [cursor]));
  const navigate = useNavigate();
  usePageMeta([{ label: "Projects" }]);
  // The command palette opens the create dialog through navigation state.
  useEffect(() => { if (location.state?.create) setCreating(true); }, [location.state]);
  const items = page.data?.items;
  return <div className="space-y-8">
    <PageHeader eyebrow="Workspace" title="Projects" description="Manage your projects and team access."
      actions={<Button onClick={() => setCreating(true)}><Plus size={16} aria-hidden/> New project</Button>}/>
    <Dialog open={creating} onOpenChange={open => { setCreating(open); if (!open && location.state?.create) navigate(".", { replace: true, state: null }); }}>
      <DialogContent>
        <DialogHeader><DialogTitle>New project</DialogTitle>
          <DialogDescription>Projects group repositories and the people who can see them. You become the owner.</DialogDescription></DialogHeader>
        <ProjectForm cancel={() => setCreating(false)} save={async body => {
          const { data } = await projects.create(body);
          navigate("/projects/" + data.id, { state: { created: true } });
        }}/>
      </DialogContent>
    </Dialog>
    {page.error ? <ErrorState title="Could not load projects" description={page.error} onRetry={page.reload}/> :
      !items ? <LoadingState title="Loading projects"><ProjectGridSkeleton/></LoadingState> : !items.length ?
      <EmptyState icon={<FolderOpen className="size-5" aria-hidden/>} title="No projects yet"
        description="Create your first project or ask a project owner to add you."
        action={<Button variant="secondary" onClick={() => setCreating(true)}><Plus aria-hidden/>Create a project</Button>}/> :
      <section aria-label="Your projects" className="space-y-3">
        <p className="text-small text-fg-subtle">{items.length} project{items.length === 1 ? "" : "s"} on this page</p>
        <Stagger as="ul" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {items.map(project => <StaggerItem as="li" key={project.id}><ProjectCard project={project}/></StaggerItem>)}
        </Stagger>
      </section>}
    {(cursors.length > 1 || page.data?.next_cursor) && <div className="flex items-center justify-end gap-2">
      {cursors.length > 1 && <Button variant="secondary" onClick={() => setCursors(c => c.slice(0, -1))}><ChevronLeft aria-hidden/>Previous page</Button>}
      {page.data?.next_cursor && <Button variant="secondary" onClick={() => setCursors([...cursors, page.data!.next_cursor!])}>Next page<ChevronRight aria-hidden/></Button>}
    </div>}
  </div>;
}
