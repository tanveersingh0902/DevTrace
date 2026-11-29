import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Copy, LogOut, MoreHorizontal, Plus, Settings, Trash2, Upload } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger
} from "@/components/ui/dialog";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuShortcut,
  DropdownMenuTrigger
} from "@/components/ui/dropdown-menu";
import { Input, Textarea } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { STATUS_TONE, StatusBadge, type DomainStatus } from "@/components/ui/status-badge";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "@/components/ui/toaster";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { prefersReducedMotion, useTheme } from "@/lib/theme";

/**
 * Internal component showcase (AURA 2). Renders every design-system primitive in every variant and state, in the active
 * theme, so visual consistency, contrast, focus and motion can be checked in one place. Dev builds only, or
 * VITE_ENABLE_SHOWCASE=true. Not linked from the app; no API calls; no authentication required.
 */

function Section({ id, title, description, children }: { id: string; title: string; description?: string; children: ReactNode }) {
  return <section id={id} aria-labelledby={id + "-title"} className="scroll-mt-6 space-y-4 border-t border-border pt-8">
    <div className="space-y-1">
      <h2 data-slot="heading" id={id + "-title"} className="text-h3 text-fg">{title}</h2>
      {description ? <p className="max-w-prose text-body text-fg-muted">{description}</p> : null}
    </div>
    {children}
  </section>;
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return <div className="grid gap-2 md:grid-cols-[10rem_minmax(0,1fr)] md:items-center">
    <p className="font-mono text-overline uppercase text-fg-subtle">{label}</p>
    <div className="flex flex-wrap items-center gap-3">{children}</div>
  </div>;
}

const SURFACES = ["bg-canvas", "bg-surface-1", "bg-surface-2", "bg-surface-3"] as const;
const TEXT = ["fg", "fg-muted", "fg-subtle", "brand-fg", "highlight-fg", "success-fg", "warning-fg", "danger-fg"] as const;
const SWATCHES = ["bg-canvas", "bg-surface-1", "bg-surface-2", "bg-surface-3", "border-subtle", "border-strong", "border-input",
  "brand", "brand-solid", "brand-fg", "highlight", "highlight-fg", "success-fg", "warning-fg", "danger-fg", "danger-solid",
  "graph-file", "graph-module", "graph-symbol", "graph-external", "graph-unresolved", "graph-cycle",
  "chart-1", "chart-2", "chart-3", "chart-4", "chart-5", "chart-6"];

function channels(name: string): number[] | null {
  const value = getComputedStyle(document.documentElement).getPropertyValue("--dt-" + name).trim();
  const parts = value.split(/\s+/).map(Number);
  return parts.length === 3 && parts.every(Number.isFinite) ? parts : null;
}
function luminance([r, g, b]: number[]) {
  const lin = (v: number) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}
function ratio(a: number[], b: number[]) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** Live WCAG check of the active theme's computed tokens (the build-time report is design-system/validation). */
function ContrastMatrix() {
  const { resolved } = useTheme();
  const rows = useMemo(() => TEXT.map(fg => ({ fg, values: SURFACES.map(bg => {
    const f = channels(fg), b = channels(bg);
    return f && b ? ratio(f, b) : NaN;
  }) })), [resolved]); // eslint-disable-line react-hooks/exhaustive-deps
  const failures = rows.flatMap(row => row.values).filter(value => !(value >= 4.5)).length;
  return <div className="space-y-3">
    <Table density="dense">
      <TableCaption>Text tokens on each surface in the {resolved} theme. AA requires 4.5:1 for body text.</TableCaption>
      <TableHeader><TableRow><TableHead>Text token</TableHead>{SURFACES.map(s => <TableHead key={s}>{s.replace("bg-", "")}</TableHead>)}</TableRow></TableHeader>
      <TableBody>{rows.map(row => <TableRow key={row.fg}>
        <TableCell className="font-mono text-code-sm">--dt-{row.fg}</TableCell>
        {row.values.map((value, i) => <TableCell key={i} className="font-mono text-code-sm tabular-nums">
          <span className={value >= 4.5 ? "text-success" : "text-danger"}>{Number.isFinite(value) ? value.toFixed(2) : "—"}</span>
          <span className="sr-only">{value >= 4.5 ? " passes" : " fails"}</span>
        </TableCell>)}
      </TableRow>)}</TableBody>
    </Table>
    <p role="status" className="text-small text-fg-muted" data-testid="contrast-summary">
      {failures === 0 ? `All ${rows.length * SURFACES.length} text pairings pass AA in the ${resolved} theme.`
        : `${failures} text pairings fail AA in the ${resolved} theme.`}
    </p>
  </div>;
}

function useReducedMotion() {
  const [reduced, setReduced] = useState(prefersReducedMotion);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(media.matches);
    media.addEventListener?.("change", update);
    return () => media.removeEventListener?.("change", update);
  }, []);
  return reduced;
}

// Literal class names only: template-built names (`text-${size}`) would be purged from production CSS (F-01).
const TYPE_SCALE: [string, string][] = [["display", "text-display"], ["h1", "text-h1"], ["h2", "text-h2"], ["h3", "text-h3"],
  ["h4", "text-h4"], ["body-lg", "text-body-lg"], ["body", "text-body"], ["body-strong", "text-body-strong"], ["small", "text-small"],
  ["caption", "text-caption"]];
const SHADOWS: [string, string][] = [["xs", "shadow-xs"], ["sm", "shadow-sm"], ["md", "shadow-md"], ["lg", "shadow-lg"], ["glow", "shadow-glow"]];
const RADII: [string, string][] = [["sm", "rounded-sm"], ["md", "rounded-md"], ["lg", "rounded-lg"], ["xl", "rounded-xl"]];

const STATUS_LABELS: Record<DomainStatus, string> = {
  REGISTERED: "Not imported", PENDING: "Import queued", FETCHING: "Importing", READY: "Ready", FAILED: "Failed",
  QUEUED: "Queued", RUNNING: "Running", SUCCEEDED: "Succeeded", CANCELLED: "Cancelled",
  queued: "Queued", running: "Running", completed: "Completed", failed: "Failed", cancelled: "Cancelled", not_started: "Not generated"
};

export function ShowcasePage() {
  const { preference, resolved } = useTheme();
  const reduced = useReducedMotion();
  const [busy, setBusy] = useState(false);
  const nav = ["foundations", "contrast", "buttons", "inputs", "badges", "cards", "alerts", "tabs", "overlays", "menus", "tables",
    "skeletons", "notifications", "motion"];

  return <div className="space-y-8 pb-24" data-testid="showcase">
    <header className="flex flex-wrap items-end justify-between gap-4">
      <div className="space-y-2">
        <p className="font-mono text-overline uppercase text-brand-fg">Internal · Obsidian Aurora</p>
        <h1 data-slot="heading" className="text-h1 text-fg">Design system showcase</h1>
        <p className="max-w-prose text-body-lg text-fg-muted">Every primitive in every variant and state, rendered with the live tokens. Switch theme from the header.
          Source of truth: <span className="font-mono text-code">design-system/MASTER.md</span>.</p>
      </div>
      <div className="flex items-center gap-3">
        <Badge variant="neutral" mono>theme: {preference} → {resolved}</Badge>
        <Badge variant={reduced ? "warning" : "neutral"} mono data-testid="motion-state">motion: {reduced ? "reduced" : "full"}</Badge>
      </div>
    </header>
    <nav aria-label="Showcase sections" className="flex flex-wrap gap-2">
      {nav.map(id => <a key={id} href={"#" + id} className="rounded-sm border border-border px-2 py-1 font-mono text-code-sm text-fg-muted hover:bg-surface-3 hover:text-fg">{id}</a>)}
    </nav>

    <Section id="foundations" title="Foundations" description="Semantic colour tokens, type scale, radius and elevation. Components never use raw palette values.">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
        {SWATCHES.map(name => <div key={name} className="space-y-1.5">
          <div className="h-12 rounded-md border border-border" style={{ background: `rgb(var(--dt-${name}))` }}/>
          <p className="truncate font-mono text-code-sm text-fg-muted" title={"--dt-" + name}>{name}</p>
        </div>)}
      </div>
      <div className="h-2 rounded-full bg-aurora" aria-hidden/>
      <div className="space-y-2">
        {TYPE_SCALE.map(([size, cls]) =>
          <div key={size} className="flex items-baseline gap-4"><span className="w-24 shrink-0 font-mono text-code-sm text-fg-subtle">{size}</span>
            <span className={cls + " text-fg"}>Trace every dependency</span></div>)}
        <div className="flex items-baseline gap-4"><span className="w-24 shrink-0 font-mono text-code-sm text-fg-subtle">code</span>
          <span className="font-mono text-code text-fg">import {"{ graph }"} from "./api"; // -&gt; != ===</span></div>
        <div className="flex items-baseline gap-4"><span className="w-24 shrink-0 font-mono text-code-sm text-fg-subtle">metric</span>
          <span className="font-mono text-metric tabular-nums text-fg">1,284</span></div>
      </div>
      <div className="flex flex-wrap gap-4">
        {SHADOWS.map(([level, cls]) => <div key={level}
          className={"grid size-24 place-items-center rounded-lg border border-border bg-surface-1 font-mono text-code-sm text-fg-muted " + cls}>
          shadow-{level}</div>)}
        {RADII.map(([r, cls]) => <div key={r}
          className={"grid size-24 place-items-center border border-border-strong bg-surface-2 font-mono text-code-sm text-fg-muted " + cls}>rounded-{r}</div>)}
      </div>
    </Section>

    <Section id="contrast" title="Live contrast" description="Computed from the variables currently applied to the page. Switch theme to re-check.">
      <ContrastMatrix/>
    </Section>

    <Section id="buttons" title="Buttons" description="One primary action per region. Every variant shows a 2 px focus ring on keyboard focus (press Tab).">
      <Row label="Variants">
        <Button>Primary</Button><Button variant="secondary">Secondary</Button><Button variant="outline">Outline</Button>
        <Button variant="ghost">Ghost</Button><Button variant="destructive">Destructive</Button><Button variant="link">Link</Button>
      </Row>
      <Row label="Sizes">
        <Button size="sm">Small</Button><Button size="md">Medium</Button><Button size="lg">Large</Button>
        <Tooltip><TooltipTrigger asChild><Button size="icon" variant="secondary" aria-label="Add project"><Plus aria-hidden/></Button></TooltipTrigger>
          <TooltipContent>Add project</TooltipContent></Tooltip>
      </Row>
      <Row label="With icon">
        <Button><Upload aria-hidden/>Upload and import</Button><Button variant="secondary"><Settings aria-hidden/>Settings</Button>
      </Row>
      <Row label="States">
        <Button disabled>Disabled</Button>
        <Button aria-busy={busy} disabled={busy} onClick={() => { setBusy(true); window.setTimeout(() => setBusy(false), 1500); }}>
          {busy ? "Saving…" : "Save changes"}</Button>
      </Row>
    </Section>

    <Section id="inputs" title="Inputs" description="Visible labels above controls; invalid state uses aria-invalid plus a text message.">
      <div className="grid max-w-form gap-4">
        <label data-slot="label" className="grid gap-1.5 text-body-strong text-fg">Project name<Input placeholder="Atlas platform"/></label>
        <label data-slot="label" className="grid gap-1.5 text-body-strong text-fg">Description <Textarea placeholder="Core web platform and shared UI packages."/></label>
        <label data-slot="label" className="grid gap-1.5 text-body-strong text-fg">GitHub URL
          <Input aria-invalid="true" aria-describedby="showcase-url-error" defaultValue="github.com/example"/>
          <span id="showcase-url-error" className="text-small font-normal text-danger">Enter a full https://github.com URL.</span></label>
        <label data-slot="label" className="grid gap-1.5 text-body-strong text-fg">Disabled<Input disabled defaultValue="Read only"/></label>
      </div>
    </Section>

    <Section id="badges" title="Badges and status" description="One status vocabulary for repositories, imports, analysis runs and graph jobs. Active states pulse (static under reduced motion).">
      <Row label="Tones">{(["neutral", "brand", "highlight", "success", "warning", "danger"] as const).map(v => <Badge key={v} variant={v}>{v}</Badge>)}
        <Badge variant="brand" mono>OWNER</Badge></Row>
      <Row label="Domain status">{(Object.keys(STATUS_TONE) as DomainStatus[]).map(s =>
        <StatusBadge key={s} status={s}>{STATUS_LABELS[s]}</StatusBadge>)}</Row>
    </Section>

    <Section id="cards" title="Cards" description="Level-1 surfaces. The title/description shorthand keeps the pre-AURA Card API.">
      <div className="grid gap-4 md:grid-cols-2">
        <Card title="Repository intake" description="Register public GitHub repositories or ZIP archives and import immutable source snapshots.">
          <Button variant="link">View repositories</Button></Card>
        <Card>
          <CardHeader><CardTitle>atlas-web</CardTitle><CardDescription>github.com/example/atlas-web</CardDescription></CardHeader>
          <CardContent className="flex gap-2"><StatusBadge status="READY">Ready</StatusBadge><Badge mono>eeeeeeee</Badge></CardContent>
          <CardFooter><Button size="sm">Open explorer</Button><Button size="sm" variant="ghost">Edit details</Button></CardFooter>
        </Card>
      </div>
    </Section>

    <Section id="alerts" title="Alerts" description="Inline callouts. Icon and title carry meaning in addition to colour.">
      <div className="grid gap-3 md:grid-cols-2">
        <Alert tone="info" title="Static dependency view">Relationships come from import and export declarations, not runtime calls.</Alert>
        <Alert tone="success" title="Import completed">Snapshot eeeeeeee is available.</Alert>
        <Alert tone="warning" title="Bounded view">Showing 48 of 120 nodes. Narrow the filters or focus on a node to see more.</Alert>
        <Alert tone="danger" title="Import failed" action={<Button size="sm" variant="secondary">Retry</Button>}>GitHub rate limited the request. Try again later.</Alert>
      </div>
    </Section>

    <Section id="tabs" title="Tabs" description="Radix tabs: arrow keys move between tabs, Tab moves into the panel. The underline is the violet→cyan trace line.">
      <Tabs defaultValue="inspector">
        <TabsList aria-label="Inspector panels"><TabsTrigger value="inspector">Inspector</TabsTrigger><TabsTrigger value="metrics">Metrics &amp; cycles</TabsTrigger>
          <TabsTrigger value="disabled" disabled>Disabled</TabsTrigger></TabsList>
        <TabsContent value="inspector" className="text-body text-fg-muted">Select a node or relationship to inspect it.</TabsContent>
        <TabsContent value="metrics" className="text-body text-fg-muted">16 nodes · 19 relationships · 1 cycle.</TabsContent>
      </Tabs>
      <Tabs defaultValue="dependencies">
        <TabsList variant="segmented" aria-label="Explorer view"><TabsTrigger variant="segmented" value="dependencies">Dependencies</TabsTrigger>
          <TabsTrigger variant="segmented" value="flow">Execution flow</TabsTrigger></TabsList>
      </Tabs>
    </Section>

    <Section id="overlays" title="Dialogs and sheets" description="Focus is trapped while open, Escape closes, and focus returns to the trigger.">
      <div className="flex flex-wrap gap-3">
        <Dialog><DialogTrigger asChild><Button variant="secondary">Open dialog</Button></DialogTrigger>
          <DialogContent><DialogHeader><DialogTitle>Edit repository</DialogTitle>
            <DialogDescription>Registration stores metadata only. Import a snapshot next.</DialogDescription></DialogHeader>
            <label data-slot="label" className="grid gap-1.5 text-body-strong text-fg">Repository name<Input defaultValue="atlas-web"/></label>
            <DialogFooter><DialogClose asChild><Button variant="secondary">Cancel</Button></DialogClose>
              <DialogClose asChild><Button>Save repository</Button></DialogClose></DialogFooter></DialogContent></Dialog>
        <AlertDialog><AlertDialogTrigger asChild><Button variant="destructive"><Trash2 aria-hidden/>Delete project</Button></AlertDialogTrigger>
          <AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Delete Atlas platform?</AlertDialogTitle>
            <AlertDialogDescription>Permanently delete this project and all its memberships.</AlertDialogDescription></AlertDialogHeader>
            <AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel><AlertDialogAction destructive>Delete project</AlertDialogAction></AlertDialogFooter>
          </AlertDialogContent></AlertDialog>
        {(["left", "right", "bottom"] as const).map(side => <Sheet key={side}><SheetTrigger asChild><Button variant="outline">Sheet: {side}</Button></SheetTrigger>
          <SheetContent side={side}><SheetHeader><SheetTitle>{side === "left" ? "Navigation" : side === "right" ? "Inspector" : "Controls"}</SheetTitle>
            <SheetDescription>{side}-anchored sheet for responsive layouts.</SheetDescription></SheetHeader>
            <p className="text-body text-fg-muted">Sheets reuse the dialog focus trap and scrim.</p></SheetContent></Sheet>)}
      </div>
    </Section>

    <Section id="menus" title="Dropdown menus and tooltips" description="Menus support arrow keys and typeahead. Tooltips appear on hover and keyboard focus after 400 ms.">
      <div className="flex flex-wrap items-center gap-3">
        <DropdownMenu><DropdownMenuTrigger asChild><Button variant="secondary" size="icon" aria-label="Repository actions"><MoreHorizontal aria-hidden/></Button></DropdownMenuTrigger>
          <DropdownMenuContent align="start"><DropdownMenuLabel>Repository</DropdownMenuLabel>
            <DropdownMenuItem><Settings aria-hidden/>Edit details</DropdownMenuItem>
            <DropdownMenuItem><Copy aria-hidden/>Copy repository ID<DropdownMenuShortcut>⌘C</DropdownMenuShortcut></DropdownMenuItem>
            <DropdownMenuSeparator/><DropdownMenuItem destructive><Trash2 aria-hidden/>Delete repository</DropdownMenuItem>
            <DropdownMenuItem disabled><LogOut aria-hidden/>Disabled item</DropdownMenuItem></DropdownMenuContent></DropdownMenu>
        <Tooltip><TooltipTrigger asChild><Button variant="ghost">Hover or focus me</Button></TooltipTrigger><TooltipContent>Fit graph to view (F)</TooltipContent></Tooltip>
      </div>
    </Section>

    <Section id="tables" title="Tables" description="Native table semantics with scope, caption and a sticky header; scrolls in its own region on small screens.">
      <Table>
        <TableCaption>Most coupled files (fixture data)</TableCaption>
        <TableHeader><TableRow><TableHead>File</TableHead><TableHead className="text-right">Ca</TableHead><TableHead className="text-right">Ce</TableHead>
          <TableHead className="text-right">Instability</TableHead><TableHead>Status</TableHead></TableRow></TableHeader>
        <TableBody>{[["src/app/App.tsx", 1, 4, 0.8, "completed"], ["src/api/client.ts", 3, 2, 0.4, "running"], ["src/lib/cn.ts", 3, 0, 0, "failed"]].map(([path, ca, ce, i, s]) =>
          <TableRow key={String(path)}><TableCell className="font-mono text-code-sm">{path}</TableCell>
            <TableCell className="text-right font-mono tabular-nums">{ca}</TableCell><TableCell className="text-right font-mono tabular-nums">{ce}</TableCell>
            <TableCell className="text-right font-mono tabular-nums">{Number(i).toFixed(2)}</TableCell>
            <TableCell><StatusBadge status={s as DomainStatus}>{STATUS_LABELS[s as DomainStatus]}</StatusBadge></TableCell></TableRow>)}</TableBody>
      </Table>
    </Section>

    <Section id="skeletons" title="Skeletons" description="In-place loading for lists, cards and tiles. Decorative; the region also announces its loading text.">
      <div className="grid gap-4 md:grid-cols-3" aria-busy="true">
        {[0, 1, 2].map(i => <div key={i} className="space-y-3 rounded-lg border border-border bg-surface-1 p-5">
          <Skeleton className="h-5 w-2/3"/><Skeleton className="h-4 w-full"/><Skeleton className="h-4 w-5/6"/>
          <div className="flex gap-2 pt-2"><Skeleton className="h-5 w-16 rounded-sm"/><Skeleton className="h-5 w-24 rounded-sm"/></div>
        </div>)}
        <p className="sr-only">Loading projects</p>
      </div>
    </Section>

    <Section id="notifications" title="Notifications" description="Sonner toasts for transient success and info. Errors stay inline next to their cause.">
      <div className="flex flex-wrap gap-3">
        <Button variant="secondary" onClick={() => toast.success("Project created.")}>Success toast</Button>
        <Button variant="secondary" onClick={() => toast.info("Import queued.", { description: "atlas-web · default branch" })}>Info toast</Button>
        <Button variant="secondary" onClick={() => toast.warning("Automatic status updates stopped.", { action: { label: "Refresh status", onClick: () => undefined } })}>Warning with action</Button>
        <Button variant="secondary" onClick={() => toast.error("Import status unavailable.")}>Error toast</Button>
      </div>
    </Section>

    <Section id="motion" title="Motion and focus" description="Durations come from tokens and drop to 0 ms when the OS requests reduced motion.">
      <div className="flex flex-wrap items-center gap-6">
        <div className="flex items-center gap-3"><span className="size-3 animate-pulse rounded-full bg-highlight" aria-hidden/>
          <span className="text-body text-fg-muted">Active pulse</span></div>
        <div className="group flex items-center gap-3"><span className="h-0.5 w-12 origin-left scale-x-50 bg-trace transition-transform duration-slow ease-emphasized group-hover:scale-x-100" aria-hidden/>
          <span className="text-body text-fg-muted">Trace line (hover)</span></div>
        <p className="text-body text-fg-muted" data-testid="duration-probe">
          <span className="font-mono text-code-sm">--dt-duration-base</span> is applied to overlays; reduced motion: <strong className="text-fg">{reduced ? "0 ms" : "180 ms"}</strong>.</p>
      </div>
    </Section>
  </div>;
}
