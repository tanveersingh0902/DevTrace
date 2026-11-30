import { useId, type CSSProperties, type HTMLAttributes, type ReactNode } from "react";
import { cn } from "@/lib/cn";

/*
 * Brand-surface effects for the landing and auth pages only (MASTER §4: never on working screens).
 *
 * Copy-in adaptations, rewritten for this codebase rather than installed:
 * - DotPattern and BorderBeam follow Magic UI's components of the same name (MIT, magicui.design).
 * - Spotlight follows Aceternity UI's Spotlight (MIT, ui.aceternity.com).
 * - BentoGrid / BentoCard follow Magic UI's Bento Grid.
 * Changes: Next.js and framer-motion specifics removed, colours from --dt- tokens, motion in CSS keyframes that the
 * global prefers-reduced-motion rule stops, no canvas or WebGL, decorative layers aria-hidden.
 */

/** Static SVG dot grid with a radial fade. Purely decorative. */
export function DotPattern({ className, gap = 20, radius = 1 }: { className?: string; gap?: number; radius?: number }) {
  const id = useId().replace(/:/g, "");
  return <svg aria-hidden className={cn("pointer-events-none absolute inset-0 h-full w-full fill-graph-dot", className)}>
    <defs>
      <pattern id={"dots" + id} width={gap} height={gap} patternUnits="userSpaceOnUse">
        <circle cx={gap / 2} cy={gap / 2} r={radius}/>
      </pattern>
      <radialGradient id={"fade" + id} cx="50%" cy="40%" r="70%">
        <stop offset="0%" stopColor="white" stopOpacity="1"/><stop offset="100%" stopColor="white" stopOpacity="0"/>
      </radialGradient>
      <mask id={"mask" + id}><rect width="100%" height="100%" fill={`url(#fade${id})`}/></mask>
    </defs>
    <rect width="100%" height="100%" fill={`url(#dots${id})`} mask={`url(#mask${id})`}/>
  </svg>;
}

/**
 * A light that travels around a container's border (Magic UI BorderBeam). Uses an animated conic gradient masked to
 * the 1 px border; stops entirely under reduced motion (static border remains).
 */
export function BorderBeam({ className, duration = 9 }: { className?: string; duration?: number }) {
  return <span aria-hidden style={{ "--beam-duration": duration + "s" } as CSSProperties}
    className={cn("border-beam pointer-events-none absolute inset-0 rounded-[inherit]", className)}/>;
}

/**
 * Soft directional light behind a hero (Aceternity Spotlight). Drawn as a rotated radial-gradient ellipse rather than
 * an SVG Gaussian blur, which cost over a second of main-thread rendering on throttled devices (AURA 9 Lighthouse).
 */
export function Spotlight({ className }: { className?: string }) {
  return <div aria-hidden className={cn("spotlight pointer-events-none absolute h-[38rem] w-[70rem] -rotate-[28deg] rounded-full " +
    "[background:radial-gradient(closest-side,rgb(var(--dt-brand)/0.16),transparent)]", className)}/>;
}

/** Responsive bento layout: 1 column on mobile, 3 on desktop; cards choose their span. */
export function BentoGrid({ children, className }: { children: ReactNode; className?: string }) {
  return <ul role="list" className={cn("grid auto-rows-[minmax(15rem,auto)] grid-cols-1 gap-4 md:grid-cols-3", className)}>{children}</ul>;
}

export function BentoCard({ icon, title, description, children, className, ...props }: {
  icon: ReactNode; title: string; description: string; children?: ReactNode; className?: string;
} & Omit<HTMLAttributes<HTMLLIElement>, "title">) {
  return <li {...props} className={cn("bento-card group relative flex flex-col overflow-hidden rounded-xl border border-border bg-surface-1 " +
    "transition-[border-color,transform] duration-base ease-standard hover:-translate-y-0.5 hover:border-border-strong", className)}>
    {children && <div aria-hidden className="relative min-h-32 flex-1 overflow-hidden border-b border-border bg-canvas/50">{children}</div>}
    <div className="relative space-y-1.5 p-5">
      <div className="mb-3 grid size-9 place-items-center rounded-md border border-border bg-surface-2 text-brand-fg">{icon}</div>
      <h3 data-slot="bento-title" className="text-h4 text-fg">{title}</h3>
      <p className="text-small text-fg-muted">{description}</p>
    </div>
  </li>;
}
