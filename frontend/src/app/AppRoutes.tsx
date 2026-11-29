import { Navigate, Route, Routes, useLocation, useParams } from "react-router-dom";
import { AppLayout } from "./AppLayout";
import { DashboardPage } from "../features/dashboard/DashboardPage";
import { ProjectPage } from "../features/projects/ProjectPage";
import { AuthPage } from "../features/auth/AuthPage";
import { destination, useAuth } from "../features/auth/useAuth";
import { LoadingState } from "../components/PageState";

function ProjectRoute() {
  const { projectId = "", tab, repositoryId, runId } = useParams();
  return <ProjectPage key={projectId} id={projectId} tab={repositoryId ? "repositories" : tab ?? "overview"}
    repositoryId={repositoryId} runId={runId}/>;
}

export function AppRoutes() {
  const { pending, user } = useAuth();
  const location = useLocation();
  const publicRoute = ["/login", "/register"].includes(location.pathname);
  let page;
  if (pending) page = <LoadingState title="Restoring session"/>;
  else if (publicRoute) page = user ? <Navigate replace to={destination(location.state)}/> :
    <AuthPage key={location.pathname} register={location.pathname === "/register"} />;
  else if (!user) page = <Navigate replace to="/login" state={{ from: location.pathname + location.search }}/>;
  else page = <Routes key={user.id}>
    <Route path="/dashboard" element={<DashboardPage/>}/>
    <Route path="/projects/:projectId/repositories/:repositoryId/runs/:runId" element={<ProjectRoute/>}/>
    <Route path="/projects/:projectId/repositories/:repositoryId" element={<ProjectRoute/>}/>
    <Route path="/projects/:projectId/:tab?" element={<ProjectRoute/>}/>
    <Route path="*" element={<Navigate replace to="/dashboard"/>}/>
  </Routes>;
  return <AppLayout>{page}</AppLayout>;
}
