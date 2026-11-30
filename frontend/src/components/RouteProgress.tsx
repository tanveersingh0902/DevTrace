/** Thin indeterminate bar for route-level loading (Suspense fallback of lazy routes). CSS only, so it needs no Motion. */
export function RouteProgress({ label = "Loading page" }: { label?: string }) {
  return <div role="progressbar" aria-label={label} className="pointer-events-none fixed inset-x-0 top-0 z-toast h-0.5 overflow-hidden">
    <span className="block h-full w-1/3 animate-trace bg-trace"/>
  </div>;
}
