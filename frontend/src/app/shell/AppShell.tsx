import { lazy, Suspense, useEffect, useRef, useState, type PropsWithChildren } from "react";
import { useLocation } from "react-router-dom";
import { PageTransition } from "@/components/motion";
import { cn } from "@/lib/cn";
import { useHotkeys } from "@/lib/hotkeys";
import { DESKTOP, useMediaQuery } from "@/lib/media";
import { isBoolean, usePreference } from "@/lib/preferences";
import { useShell } from "./context";
import { Header } from "./Header";
import { Rail } from "./Navigation";
import { ShortcutsDialog } from "./ShortcutsDialog";

// cmdk and the palette's data hooks load on first use only.
const CommandPalette = lazy(() => import("./CommandPalette"));
export const EXPLORER_ROUTE = /\/runs\/[^/]+$/;

/**
 * Signed-in application shell (design-system/patterns/navigation.md): collapsible rail, sticky header with
 * breadcrumbs, search and account, skip link, focus management on navigation and global shortcuts.
 */
export function AppShell({ children }: PropsWithChildren) {
  const location = useLocation();
  const shell = useShell();
  const explorer = EXPLORER_ROUTE.test(location.pathname);
  const desktop = useMediaQuery(DESKTOP);
  // The explorer keeps its own preference and starts collapsed to give the canvas room.
  const [railPref, setRailPref] = usePreference("rail.collapsed", false, isBoolean);
  const [explorerRail, setExplorerRail] = usePreference("rail.explorer.collapsed", true, isBoolean);
  const preferred = explorer ? explorerRail : railPref;
  // md (768–1023) always shows the 56 px icon rail; below md the rail is a sheet opened from the header.
  const collapsed = preferred || !desktop;
  const toggleRail = () => (explorer ? setExplorerRail : setRailPref)(!preferred);
  const [paletteRequested, setPaletteRequested] = useState(false);
  if (shell.palette.open && !paletteRequested) setPaletteRequested(true);

  useHotkeys([
    { key: "k", mod: true, inInputs: true, handler: () => shell.palette.setOpen(!shell.palette.open) },
    { key: "b", mod: true, handler: toggleRail }
  ]);
  useEffect(() => {
    const listener = () => toggleRail();
    window.addEventListener("devtrace:toggle-rail", listener);
    return () => window.removeEventListener("devtrace:toggle-rail", listener);
  });

  // After client-side navigation, move focus to the new page's h1 so screen readers announce it (AURA 0 A-04).
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    const frame = requestAnimationFrame(() => {
      const heading = document.querySelector<HTMLElement>("#main-content h1");
      (heading ?? document.getElementById("main-content"))?.focus({ preventScroll: false });
    });
    return () => cancelAnimationFrame(frame);
  }, [location.pathname]);

  // Leaving the explorer always exits focus mode.
  const { setFocusMode } = shell;
  useEffect(() => { if (!explorer) setFocusMode(false); }, [explorer, setFocusMode]);
  const focus = shell.focusMode && explorer;

  return <div className="flex min-h-dvh bg-canvas">
    <a href="#main-content" className="sr-only z-toast rounded-md bg-brand-solid px-3 py-2 text-body-strong text-fg-on-solid focus:not-sr-only focus:fixed focus:left-3 focus:top-3">
      Skip to content</a>
    {!focus && <Rail collapsed={collapsed} onToggle={toggleRail}/>}
    <div className="flex min-w-0 flex-1 flex-col">
      {!focus && <Header/>}
      <main id="main-content" tabIndex={-1} className={cn("min-w-0 flex-1 outline-none",
        explorer ? "px-3 py-3 sm:px-4" : "px-4 py-8 sm:px-6 lg:px-10 lg:py-10")}>
        {/* Keyed by section (/dashboard, /projects/:id) so switching project tabs keeps the loaded project mounted. */}
        <PageTransition id={location.pathname.split("/").slice(0, 3).join("/")} className={explorer ? "h-full" : "mx-auto w-full max-w-content"}>{children}</PageTransition>
      </main>
    </div>
    {paletteRequested && <Suspense fallback={null}><CommandPalette/></Suspense>}
    <ShortcutsDialog/>
  </div>;
}
