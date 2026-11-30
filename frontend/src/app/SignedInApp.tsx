import { Navigate, Route, Routes, useParams } from "react-router-dom";
import { ConfirmHost } from "@/components/ConfirmHost";
import { MotionProvider } from "@/components/motion";
import { TooltipProvider } from "@/components/ui/tooltip";
import { DashboardPage } from "../features/dashboard/DashboardPage";
import { ProjectPage } from "../features/projects/ProjectPage";
import { ShellProvider } from "./shell/context";
import { AppShell } from "./shell/AppShell";

function ProjectRoute() {
  const { projectId = "", tab, repositoryId, runId } = useParams();
  return <ProjectPage key={projectId} id={projectId} tab={repositoryId ? "repositories" : tab ?? "overview"}
    repositoryId={repositoryId} runId={runId}/>;
}

/**
 * Everything behind sign-in, in its own chunk: the shell, pages, motion and the confirmation dialog. The landing and
 * auth pages never download it, which keeps their first paint small (Lighthouse budget, AURA 9).
 */
export default function SignedInApp({ userId }: { userId: string }) {
  return <MotionProvider><TooltipProvider>
    <ShellProvider>
      <AppShell>
        <Routes key={userId}>
          <Route path="/dashboard" element={<DashboardPage/>}/>
          <Route path="/projects/:projectId/repositories/:repositoryId/runs/:runId" element={<ProjectRoute/>}/>
          <Route path="/projects/:projectId/repositories/:repositoryId" element={<ProjectRoute/>}/>
          <Route path="/projects/:projectId/:tab?" element={<ProjectRoute/>}/>
          <Route path="*" element={<Navigate replace to="/dashboard"/>}/>
        </Routes>
      </AppShell>
    </ShellProvider>
    <ConfirmHost/>
  </TooltipProvider></MotionProvider>;
}
