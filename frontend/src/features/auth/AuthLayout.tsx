import type { ReactNode } from "react";
import { GitBranch, Network, ShieldCheck, Workflow } from "lucide-react";
import { BrandLink } from "@/components/Brand";
import { ThemeToggle } from "@/components/ThemeToggle";
import { DotPattern, Spotlight } from "@/components/brand/BrandEffects";

export const TAGLINE = "Understand your code. Trace every connection.";

/** Capabilities DevTrace ships today; nothing here is aspirational (MASTER principle 6). */
const POINTS = [
  { icon: GitBranch, title: "Immutable snapshots", text: "Import public GitHub repositories or ZIP archives into content-addressed snapshots." },
  { icon: Network, title: "Dependency graphs", text: "Files, modules, symbols and packages with resolution confidence and cycles." },
  { icon: Workflow, title: "Static execution flow", text: "Possible calls and route handlers inferred from source text." },
  { icon: ShieldCheck, title: "Never executed", text: "Sources are parsed statically. Nothing from a repository runs." }
];

/**
 * Split auth layout (design-system/pages/auth.md): the aurora brand panel is the one aurora surface in the view; the
 * form side stays plain graphite. Below lg the brand panel is replaced by a compact header.
 */
export function AuthLayout({ children }: { children: ReactNode }) {
  return <div className="grid min-h-dvh bg-canvas lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
    <aside aria-label="About DevTrace" className="relative hidden overflow-hidden border-r border-border bg-surface-1 lg:flex lg:flex-col">
      <div aria-hidden className="absolute inset-0 opacity-[0.22] [background:var(--dt-gradient-aurora)] [mask-image:radial-gradient(70%_60%_at_20%_10%,black,transparent)]"/>
      <Spotlight className="-left-40 -top-40"/>
      <DotPattern className="opacity-60"/>
      <div className="relative flex flex-1 flex-col justify-between p-10 xl:p-14">
        <BrandLink to="/"/>
        <div className="max-w-md space-y-8">
          <div className="space-y-3">
            <p className="font-mono text-overline uppercase text-brand-fg">Codebase intelligence</p>
            <p className="text-display text-fg [text-wrap:balance]">{TAGLINE}</p>
          </div>
          <ul className="grid gap-4">
            {POINTS.map(({ icon: Icon, title, text }) => <li key={title} className="flex gap-3">
              <span className="grid size-8 shrink-0 place-items-center rounded-md border border-border-strong bg-surface-2/80 text-highlight-fg">
                <Icon className="size-4" aria-hidden/></span>
              <span><span className="block text-body-strong text-fg">{title}</span>
                <span className="block text-small text-fg-muted">{text}</span></span>
            </li>)}
          </ul>
        </div>
        <p className="text-caption text-fg-subtle">Open source under the MIT License.</p>
      </div>
    </aside>
    <div className="flex min-w-0 flex-col">
      <div className="flex h-header items-center justify-between px-5 sm:px-8">
        <BrandLink to="/" className="lg:invisible"/>
        <ThemeToggle/>
      </div>
      <main id="main-content" tabIndex={-1} className="flex flex-1 items-center justify-center px-5 pb-16 pt-4 outline-none sm:px-8">
        <div className="w-full max-w-auth">{children}</div>
      </main>
    </div>
  </div>;
}
