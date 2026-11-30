import { useEffect } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight, Command, FileSearch, GitBranch, Github, Layers, Network, Scale, ShieldCheck, Terminal, Workflow
} from "lucide-react";
import { BrandLink } from "@/components/Brand";
import { ThemeToggle } from "@/components/ThemeToggle";
import { Button } from "@/components/ui/button";
import { BentoCard, BentoGrid, DotPattern, Spotlight } from "@/components/brand/BrandEffects";
import { Kbd } from "@/components/patterns/Primitives";
import { SOURCE_URL } from "@/lib/site";
import { TAGLINE } from "../auth/AuthLayout";
import { ProductPreview } from "./ProductPreview";

/** Everything listed ships today (README "What works today"); nothing here is a placeholder. */
const STEPS = [
  { icon: GitBranch, title: "Register", text: "Add a public GitHub repository or upload a ZIP archive to a project." },
  { icon: Layers, title: "Snapshot", text: "Imports are pinned to a verified commit and stored content-addressed." },
  { icon: FileSearch, title: "Analyze", text: "Tree-sitter parses JavaScript, JSX, TypeScript and TSX. Nothing is executed." },
  { icon: Network, title: "Explore", text: "Generate the dependency graph and execution flow, then trace every connection." }
];
const STACK = ["React 18", "TypeScript", "React Flow", "FastAPI", "PostgreSQL", "Tree-sitter", "NetworkX", "Docker Compose"];

function MiniGraph() {
  return <svg viewBox="0 0 320 120" className="h-full w-full" aria-hidden>
    {[[40, 60, 140, 30], [40, 60, 140, 90], [140, 30, 250, 60], [140, 90, 250, 60]].map(([x1, y1, x2, y2], i) =>
      <path key={i} d={`M${x1} ${y1} C ${x1 + 50} ${y1}, ${x2 - 50} ${y2}, ${x2} ${y2}`} className={i === 2 ? "stroke-highlight" : "stroke-graph-edge"}
        strokeWidth={i === 2 ? 2 : 1.4} fill="none"/>)}
    {[[40, 60, "fill-graph-file"], [140, 30, "fill-graph-module"], [140, 90, "fill-graph-symbol"], [250, 60, "fill-graph-external"]].map(([x, y, c], i) =>
      <g key={i}><rect x={Number(x) - 26} y={Number(y) - 11} width={52} height={22} rx={6} className="fill-surface-1 stroke-border-strong"/>
        <rect x={Number(x) - 26} y={Number(y) - 8} width={3} height={16} rx={1.5} className={String(c)}/></g>)}
  </svg>;
}

function FlowLines() {
  return <svg viewBox="0 0 320 120" className="h-full w-full" aria-hidden>
    <path d="M30 60 H110" className="stroke-graph-route" strokeDasharray="6 3" strokeWidth={2}/>
    <path d="M150 60 C 190 60, 190 30, 230 30 M150 60 C 190 60, 190 90, 230 90" className="stroke-graph-file" strokeWidth={1.6} fill="none"/>
    <path d="M260 90 C 290 90, 290 110, 260 110" className="stroke-graph-cycle" strokeWidth={1.6} fill="none"/>
    {[[30, 60], [130, 60], [245, 30], [245, 90]].map(([x, y], i) => <circle key={i} cx={x} cy={y} r={7} className={i === 0 ? "fill-graph-route" : "fill-graph-symbol"}/>)}
  </svg>;
}

function Bars() {
  return <div className="flex h-full items-end gap-2 px-8 pb-6 pt-8" aria-hidden>
    {[38, 64, 46, 88, 52, 30, 72].map((h, i) => <span key={i} className="flex-1 rounded-t-sm bg-chart-1/80 transition-[height] duration-slow group-hover:bg-chart-1"
      style={{ height: h + "%" }}/>)}
  </div>;
}

function Palette() {
  return <div className="flex h-full items-center justify-center p-6" aria-hidden>
    <div className="w-full max-w-60 rounded-lg border border-border-strong bg-surface-2 shadow-md">
      <div className="flex items-center gap-2 border-b border-border px-3 py-2 text-caption text-fg-subtle"><Command className="size-3"/>Search or jump to…</div>
      {["Atlas platform · Repositories", "Fit graph to view", "Theme: Light"].map((row, i) => <div key={row}
        className={i === 0 ? "bg-surface-3 px-3 py-1.5 text-caption text-fg" : "px-3 py-1.5 text-caption text-fg-muted"}>{row}</div>)}
    </div>
  </div>;
}

/**
 * Public landing page (AURA 8). Brand surfaces use the aurora once (hero glow), the Spotlight and the dot pattern;
 * everything animates in CSS that stops under prefers-reduced-motion. No third-party requests, no fake metrics.
 */
export function LandingPage() {
  useEffect(() => { document.title = "DevTrace · " + TAGLINE; }, []);
  return <div className="min-h-dvh bg-canvas text-fg">
    <a href="#main-content" className="sr-only z-toast rounded-md bg-brand-solid px-3 py-2 text-body-strong text-fg-on-solid focus:not-sr-only focus:fixed focus:left-3 focus:top-3">
      Skip to content</a>
    <header className="sticky top-0 z-header border-b border-border/60 bg-canvas/75 backdrop-blur-md">
      <div className="mx-auto flex h-header max-w-content items-center gap-6 px-5 sm:px-8">
        <BrandLink to="/"/>
        <nav aria-label="Landing" className="hidden items-center gap-5 text-body text-fg-muted md:flex">
          <a href="#features" className="transition-colors duration-fast hover:text-fg">Features</a>
          <a href="#how-it-works" className="transition-colors duration-fast hover:text-fg">How it works</a>
          <a href="#open-source" className="transition-colors duration-fast hover:text-fg">Open source</a>
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <ThemeToggle/>
          <Button variant="ghost" asChild className="hidden sm:inline-flex"><Link to="/login">Sign in</Link></Button>
          <Button asChild><Link to="/register">Get started</Link></Button>
        </div>
      </div>
    </header>

    <main id="main-content" tabIndex={-1} className="outline-none">
      <section aria-labelledby="hero-title" className="relative overflow-hidden border-b border-border">
        <div aria-hidden className="hero-glow pointer-events-none absolute left-1/2 top-0 h-[520px] w-[900px] -translate-x-1/2 opacity-25 [background:var(--dt-gradient-aurora)] [mask-image:radial-gradient(closest-side,black,transparent)]"/>
        <Spotlight className="-top-40 left-0 md:-top-24 md:left-40"/>
        <DotPattern className="opacity-50 [mask-image:linear-gradient(to_bottom,black,transparent_85%)]"/>
        <div className="relative mx-auto max-w-content px-5 pb-16 pt-20 text-center sm:px-8 sm:pt-28">
          <a href="#open-source" className="landing-rise mx-auto mb-6 inline-flex items-center gap-2 rounded-full border border-border-strong bg-surface-1/80 px-3 py-1 text-small text-fg-muted transition-colors duration-fast hover:text-fg">
            <span className="size-1.5 rounded-full bg-success" aria-hidden/>Open source · MIT License<ArrowRight className="size-3.5" aria-hidden/></a>
          <h1 id="hero-title" className="landing-rise mx-auto max-w-4xl text-[2.5rem] font-semibold leading-[1.08] tracking-tight text-fg [text-wrap:balance] sm:text-6xl">
            Understand your code.<br className="hidden sm:block"/> <span className="text-brand-fg">Trace every connection.</span></h1>
          <p className="landing-rise mx-auto mt-6 max-w-2xl text-body-lg text-fg-muted [animation-delay:80ms] [text-wrap:pretty]">
            DevTrace turns a repository snapshot into a navigable map of files, modules, symbols and packages, with the source evidence behind every relationship.</p>
          <div className="landing-rise mt-9 flex flex-wrap items-center justify-center gap-3 [animation-delay:140ms]">
            <Button size="lg" asChild><Link to="/register">Get started free<ArrowRight aria-hidden/></Link></Button>
            <Button size="lg" variant="secondary" asChild><a href={SOURCE_URL} target="_blank" rel="noreferrer noopener"><Github aria-hidden/>View on GitHub</a></Button>
          </div>
          <p className="landing-rise mt-4 text-small text-fg-subtle [animation-delay:180ms]">Already have an account? <Link to="/login" className="text-link">Sign in</Link></p>
          <div className="landing-rise mx-auto mt-14 max-w-5xl text-left [animation-delay:220ms]" id="preview">
            <ProductPreview/>
          </div>
        </div>
      </section>

      <section id="features" aria-labelledby="features-title" className="mx-auto max-w-content scroll-mt-20 px-5 py-20 sm:px-8 sm:py-28">
        <div className="mb-10 max-w-2xl space-y-3">
          <p className="font-mono text-overline uppercase text-brand-fg">Features</p>
          <h2 id="features-title" className="text-h1 text-fg">An IDE-grade map of any JavaScript or TypeScript codebase</h2>
          <p className="text-body-lg text-fg-muted">Static, explainable and bounded. DevTrace shows what the source says, states when a view is truncated, and never guesses an ambiguous import.</p>
        </div>
        <BentoGrid>
          <BentoCard className="md:col-span-2" icon={<Network className="size-4" aria-hidden/>} title="Dependency graphs"
            description="Files, modules, symbols, external packages and unresolved references, with confidence, type-only edges, neighborhoods and deep links."><MiniGraph/></BentoCard>
          <BentoCard icon={<Workflow className="size-4" aria-hidden/>} title="Static execution flow"
            description="Follow a route to its handler and inspect incoming or outgoing calls, including recursive components."><FlowLines/></BentoCard>
          <BentoCard icon={<Scale className="size-4" aria-hidden/>} title="Metrics and cycles"
            description="Fan-in and fan-out, coupling and instability, connected components and circular dependencies."><Bars/></BentoCard>
          <BentoCard className="md:col-span-2" icon={<Command className="size-4" aria-hidden/>} title="Keyboard-first workspace"
            description="A command palette, resizable panels, focus mode and shortcuts that never get in the way of typing."><Palette/></BentoCard>
          <BentoCard icon={<GitBranch className="size-4" aria-hidden/>} title="Immutable snapshots"
            description="GitHub imports pinned to a verified commit, validated ZIP uploads and SHA-256 content digests."/>
          <BentoCard icon={<ShieldCheck className="size-4" aria-hidden/>} title="Safe by design"
            description="Sources are parsed, never executed. Repository text is rendered inertly, with control and bidi characters neutralised."/>
          <BentoCard icon={<Terminal className="size-4" aria-hidden/>} title="Teams and roles"
            description="Owners, admins, members and viewers, with membership management and ownership transfer."/>
        </BentoGrid>
      </section>

      <section id="how-it-works" aria-labelledby="how-title" className="scroll-mt-20 border-y border-border bg-surface-1/50">
        <div className="mx-auto max-w-content px-5 py-20 sm:px-8">
          <div className="mb-10 max-w-2xl space-y-3"><p className="font-mono text-overline uppercase text-brand-fg">How it works</p>
            <h2 id="how-title" className="text-h1 text-fg">From repository to map in four steps</h2></div>
          <ol className="grid gap-4 md:grid-cols-4">
            {STEPS.map(({ icon: Icon, title, text }, index) => <li key={title} className="relative rounded-lg border border-border bg-surface-1 p-5">
              <span className="font-mono text-caption text-fg-subtle">{String(index + 1).padStart(2, "0")}</span>
              <span className="mt-3 grid size-9 place-items-center rounded-md border border-border bg-surface-2 text-highlight-fg"><Icon className="size-4" aria-hidden/></span>
              <h3 className="mt-4 text-h4 text-fg">{title}</h3>
              <p className="mt-1 text-small text-fg-muted">{text}</p>
            </li>)}
          </ol>
        </div>
      </section>

      <section id="open-source" aria-labelledby="oss-title" className="mx-auto max-w-content scroll-mt-20 px-5 py-20 sm:px-8 sm:py-28">
        <div className="grid items-center gap-10 lg:grid-cols-2">
          <div className="space-y-5">
            <p className="font-mono text-overline uppercase text-brand-fg">Open source</p>
            <h2 id="oss-title" className="text-h1 text-fg">Built in the open. Run it yourself.</h2>
            <p className="text-body-lg text-fg-muted">DevTrace is MIT licensed. The whole stack, from the Tree-sitter workers to this interface, lives in one repository with its design system, tests and roadmap. AI explanations that cite a revision are on the public roadmap, not in the product yet.</p>
            <ul className="flex flex-wrap gap-2" aria-label="Technology">
              {STACK.map(item => <li key={item} className="rounded-sm border border-border bg-surface-1 px-2 py-1 font-mono text-code-sm text-fg-muted">{item}</li>)}
            </ul>
            <div className="flex flex-wrap gap-3 pt-2">
              <Button asChild><a href={SOURCE_URL} target="_blank" rel="noreferrer noopener"><Github aria-hidden/>Source on GitHub</a></Button>
              <Button variant="secondary" asChild><a href={SOURCE_URL + "/blob/main/ROADMAP.md"} target="_blank" rel="noreferrer noopener">Read the roadmap</a></Button>
            </div>
          </div>
          <figure className="overflow-hidden rounded-xl border border-border-strong bg-surface-1 shadow-md">
            <figcaption className="flex items-center gap-2 border-b border-border px-4 py-2.5 text-caption text-fg-subtle"><Terminal className="size-3.5" aria-hidden/>Local development</figcaption>
            <pre tabIndex={0} role="region" aria-label="Local development commands" className="overflow-x-auto p-4 font-mono text-code-sm leading-6 text-fg-muted"><code>git clone {SOURCE_URL}.git{"\n"}cd DevTrace{"\n"}<span className="text-fg-subtle"># API, worker and PostgreSQL: see README → Local development</span>{"\n\n"}cd frontend{"\n"}npm ci{"\n"}npm run dev</code></pre>
            <a href={SOURCE_URL + "#local-development-on-windows"} target="_blank" rel="noreferrer noopener"
              className="flex items-center gap-1 border-t border-border px-4 py-2.5 text-small text-brand-fg hover:underline">Full setup guide<ArrowRight className="size-3.5" aria-hidden/></a>
          </figure>
        </div>
      </section>

      <section aria-labelledby="cta-title" className="border-t border-border">
        <div className="mx-auto flex max-w-content flex-col items-center gap-5 px-5 py-20 text-center sm:px-8">
          <h2 id="cta-title" className="max-w-2xl text-h1 text-fg [text-wrap:balance]">{TAGLINE}</h2>
          <div className="flex flex-wrap justify-center gap-3">
            <Button size="lg" asChild><Link to="/register">Create your account<ArrowRight aria-hidden/></Link></Button>
            <Button size="lg" variant="ghost" asChild><Link to="/login">Sign in</Link></Button>
          </div>
          <p className="flex items-center gap-1.5 text-small text-fg-subtle">Inside the app, press <Kbd>Ctrl</Kbd><Kbd>K</Kbd> to jump anywhere.</p>
        </div>
      </section>
    </main>

    <footer className="border-t border-border">
      <div className="mx-auto flex max-w-content flex-wrap items-center justify-between gap-4 px-5 py-8 text-small text-fg-subtle sm:px-8">
        <BrandLink to="/" className="text-body"/>
        <p>Open source under the MIT License</p>
        <a href={SOURCE_URL} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1.5 hover:text-fg"><Github className="size-4" aria-hidden/>GitHub</a>
      </div>
    </footer>
  </div>;
}
