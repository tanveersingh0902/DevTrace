import type { PropsWithChildren, ReactNode } from "react";
import { LazyMotion, MotionConfig, m, type Transition } from "motion/react";
import { cn } from "@/lib/cn";

/**
 * Motion (AURA 7, design-system/standards/motion.md). `LazyMotion` keeps the animation features out of the first-paint
 * bundle; `reducedMotion="user"` turns transforms off when the OS asks for reduced motion (opacity still fades, and the
 * global CSS rule zeroes CSS durations). Durations mirror the --dt-duration-* tokens.
 */
const features = () => import("./motion-features").then(module => module.default);

export function MotionProvider({ children }: PropsWithChildren) {
  return <LazyMotion features={features} strict>
    <MotionConfig reducedMotion="user" transition={{ duration: 0.18, ease: [0.2, 0.8, 0.2, 1] }}>{children}</MotionConfig>
  </LazyMotion>;
}

export const EASE_EMPHASIZED: Transition["ease"] = [0.2, 0.8, 0.2, 1];

/**
 * Route entry transition: a 4 px rise and fade. There is no exit animation, so the next page is never delayed and the
 * old page never lingers for assistive technology.
 */
export function PageTransition({ id, children, className }: { id: string; children: ReactNode; className?: string }) {
  return <m.div key={id} className={className} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }}
    transition={{ duration: 0.18, ease: EASE_EMPHASIZED }}>{children}</m.div>;
}

/** Shared-layout indicator for tabs: the active underline slides between tabs (trace gradient, 2 px). */
export function TabIndicator({ id, className }: { id: string; className?: string }) {
  return <m.span layoutId={id} aria-hidden transition={{ type: "spring", stiffness: 500, damping: 40 }}
    className={cn("absolute inset-x-0 -bottom-px h-0.5 rounded-full bg-trace", className)}/>;
}

/** Staggered list entry for grids of cards. Children animate once on mount. */
export function Stagger({ children, className, as = "div" }: { children: ReactNode; className?: string; as?: "div" | "ul" }) {
  const Component = as === "ul" ? m.ul : m.div;
  return <Component className={className} initial="hidden" animate="show"
    variants={{ hidden: {}, show: { transition: { staggerChildren: 0.035 } } }}>{children}</Component>;
}

export function StaggerItem({ children, className, as = "div" }: { children: ReactNode; className?: string; as?: "div" | "li" }) {
  const Component = as === "li" ? m.li : m.div;
  return <Component className={className} variants={{ hidden: { opacity: 0, y: 6 }, show: { opacity: 1, y: 0 } }}
    transition={{ duration: 0.22, ease: EASE_EMPHASIZED }}>{children}</Component>;
}

