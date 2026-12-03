import { lazy, Suspense } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { AuthPage } from "../features/auth/AuthPage";
import { destination, useAuth } from "../features/auth/useAuth";
import { BraceMark, BrandLink } from "@/components/Brand";
import { ThemeToggle } from "@/components/ThemeToggle";
import { RouteProgress } from "@/components/RouteProgress";

// Internal design-system showcase: development builds, or builds with VITE_ENABLE_SHOWCASE=true. It is lazy-loaded,
// needs no session and calls no API, so it is excluded from normal production bundles.
export const SHOWCASE_PATH = "/design-system";
const showcaseEnabled = import.meta.env.DEV || import.meta.env.VITE_ENABLE_SHOWCASE === "true";
// The condition is replaced statically at build time, so production builds drop the chunk entirely.
const ShowcasePage = showcaseEnabled
  ? lazy(() => Promise.all([import("../features/showcase/ShowcasePage"), import("@/components/ui/tooltip")])
    .then(([showcase, tooltip]) => ({ default: () => <tooltip.TooltipProvider><showcase.ShowcasePage/></tooltip.TooltipProvider> })))
  : null;
// The public landing page carries the marketing visuals; it never loads for signed-in sessions.
const LandingPage = lazy(() => import("../features/landing/LandingPage").then(module => ({ default: module.LandingPage })));
// The signed-in application (shell, pages, motion, palette host) is its own chunk; auth and landing never load it.
const loadSignedIn = () => import("./SignedInApp");
const SignedInApp = lazy(loadSignedIn);
// A deep link into the workspace almost always restores a session. Fetch its chunks while the refresh cookie is
// exchanged, not after /auth/me answers. Landing and auth routes never reach this; a signed-out deep link only
// downloads code it would need after signing in.
const initialPath = typeof window === "undefined" ? "" : window.location.pathname;
// Started just after the first frame so the splash paints before these chunks download and evaluate.
if (/^\/projects(\/|$)/.test(initialPath)) requestAnimationFrame(() => setTimeout(() => {
  void loadSignedIn().catch(() => { /* The route loader reports failures when it renders. */ });
  if (/\/runs\/[^/]+/.test(initialPath))
    void import("../features/explorer/ExplorerPage").catch(() => { /* Reported by the explorer route. */ });
}, 0));

/** Branded splash while the refresh cookie is exchanged for a session, and while the signed-in chunk loads. */
function Splash({ label }: { label: string }) {
  return <div className="grid min-h-dvh place-items-center bg-canvas" role="status" aria-label={label}>
    <RouteProgress label={label}/>
    <div className="flex flex-col items-center gap-4">
      <BraceMark size="lg" className="animate-pulse"/>
      <p className="text-small text-fg-subtle">{label}</p>
    </div>
  </div>;
}

function Pages() {
  const { pending, user } = useAuth();
  const location = useLocation();
  const publicRoute = ["/login", "/register"].includes(location.pathname);
  if (ShowcasePage && location.pathname === SHOWCASE_PATH)
    return <div className="min-h-dvh bg-canvas">
      <header className="sticky top-0 z-header flex h-header items-center justify-between border-b border-border bg-canvas/80 px-5 backdrop-blur-md sm:px-8">
        <BrandLink to="/"/><ThemeToggle/></header>
      <main id="main-content" className="mx-auto max-w-content px-5 py-10 sm:px-8">
        <Suspense fallback={<RouteProgress label="Loading showcase"/>}><ShowcasePage/></Suspense></main>
    </div>;
  if (pending) return <Splash label="Restoring session"/>;
  if (location.pathname === "/" && !user)
    return <Suspense fallback={<RouteProgress/>}><LandingPage/></Suspense>;
  if (publicRoute) return user ? <Navigate replace to={destination(location.state)}/> :
    <AuthPage key={location.pathname} register={location.pathname === "/register"} />;
  if (!user) return <Navigate replace to="/login" state={{ from: location.pathname + location.search }}/>;
  return <Suspense fallback={<Splash label="Loading workspace"/>}><SignedInApp userId={user.id}/></Suspense>;
}

/** Public routes stay in the main chunk without Radix overlays; tooltips and menus arrive with the signed-in chunk. */
export function AppRoutes() {
  return <Pages/>;
}
