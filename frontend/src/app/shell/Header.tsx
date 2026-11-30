import { useState } from "react";
import { Link } from "react-router-dom";
import { ChevronRight, Github, Keyboard, LogOut, Menu, Search } from "lucide-react";
import { BrandLink } from "@/components/Brand";
import { ThemeMenu } from "@/components/ThemeMenu";
import { CopyButton, Kbd } from "@/components/patterns/Primitives";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuShortcut,
  DropdownMenuTrigger
} from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { auth } from "@/lib/api-client";
import { cn } from "@/lib/cn";
import { initials } from "@/lib/format";
import { MOD_LABEL } from "@/lib/hotkeys";
import { useAuth } from "@/features/auth/useAuth";
import { safeText } from "@/features/explorer/labels";
import { useShell, type Crumb } from "./context";
import { NavigationBody } from "./Navigation";
import { SOURCE_URL } from "@/lib/site";


/** Route-derived breadcrumbs; the last crumb is the current page and not a link (patterns/navigation.md). */
export function Breadcrumbs({ crumbs }: { crumbs: Crumb[] }) {
  if (!crumbs.length) return null;
  return <nav aria-label="Breadcrumb" className="min-w-0">
    <ol className="flex min-w-0 items-center gap-1 text-body">
      {crumbs.map((crumb, index) => {
        const last = index === crumbs.length - 1;
        // Middle crumbs collapse under md to keep the header on one line.
        const middle = index > 0 && !last;
        return <li key={index} className={cn("flex min-w-0 items-center gap-1", middle && "hidden md:flex", !last && "shrink-0")}>
          {index > 0 && <ChevronRight className={cn("size-3.5 shrink-0 text-fg-disabled", middle && "hidden md:block")} aria-hidden/>}
          {crumb.loading ? <Skeleton className="h-4 w-16"/> : last ?
            <span aria-current="page" className="truncate font-medium text-fg" title={crumb.label}>{crumb.label}</span> :
            crumb.to ? <Link to={crumb.to} className="max-w-48 truncate rounded-sm text-fg-muted transition-colors duration-fast hover:text-fg"
              title={crumb.label}>{crumb.label}</Link> :
              <span className="max-w-48 truncate text-fg-muted">{crumb.label}</span>}
        </li>;
      })}
    </ol>
  </nav>;
}

/** Account menu: name, email, copyable account ID (needed to be added to projects), shortcuts, source code, sign out. */
function AccountMenu() {
  const { user } = useAuth();
  const { shortcuts } = useShell();
  if (!user) return null;
  const name = safeText(user.display_name, 100);
  return <DropdownMenu>
    <DropdownMenuTrigger className="grid size-9 place-items-center rounded-md transition-colors duration-fast hover:bg-surface-3">
      <span className="sr-only">Account</span>
      <span aria-hidden className="grid size-7 place-items-center rounded-full border border-border-strong bg-surface-3 text-caption font-semibold text-fg">
        {initials(name)}</span>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end" className="w-72">
      <div className="px-2 py-2">
        <p className="truncate text-body-strong text-fg">{name}</p>
        <p className="truncate text-small text-fg-muted">{safeText(user.email, 254)}</p>
      </div>
      <div className="mx-2 mb-2 rounded-md border border-border bg-surface-1 px-2 py-1.5">
        <p className="font-mono text-overline uppercase text-fg-subtle">Account ID</p>
        <div className="flex items-center gap-1"><p className="uuid mt-0 min-w-0 flex-1">{user.id}</p>
          <CopyButton value={user.id} label="Copy account ID"/></div>
      </div>
      <DropdownMenuSeparator/>
      <DropdownMenuItem onSelect={() => shortcuts.setOpen(true)}><Keyboard aria-hidden/>Keyboard shortcuts
        <DropdownMenuShortcut>?</DropdownMenuShortcut></DropdownMenuItem>
      <DropdownMenuItem asChild><a href={SOURCE_URL} target="_blank" rel="noreferrer noopener"><Github aria-hidden/>Source code</a></DropdownMenuItem>
      <DropdownMenuSeparator/>
      <DropdownMenuLabel className="sr-only">Session</DropdownMenuLabel>
      <DropdownMenuItem onSelect={() => void auth.logout()}><LogOut aria-hidden/>Sign out</DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>;
}

/** Sticky header: menu (mobile), breadcrumbs, search / command palette trigger, theme and account. */
export function Header() {
  const { crumbs, palette } = useShell();
  const [menu, setMenu] = useState(false);
  return <header className="sticky top-0 z-header flex h-header shrink-0 items-center gap-3 border-b border-border bg-canvas/80 px-4 backdrop-blur-md supports-[backdrop-filter]:bg-canvas/70 sm:px-6">
    <button type="button" onClick={() => setMenu(true)} aria-label="Open navigation"
      className="grid size-9 shrink-0 place-items-center rounded-md text-fg-muted hover:bg-surface-3 hover:text-fg md:hidden">
      <Menu className="size-5" aria-hidden/></button>
    <Sheet open={menu} onOpenChange={setMenu}>
      <SheetContent side="left" className="gap-0 p-0">
        <div className="flex h-header items-center border-b border-border px-4"><BrandLink/></div>
        <SheetTitle className="sr-only">Navigation</SheetTitle>
        <SheetDescription className="sr-only">Projects and the sections of the current project.</SheetDescription>
        <NavigationBody collapsed={false} onNavigate={() => setMenu(false)}/>
      </SheetContent>
    </Sheet>
    <div className="min-w-0 flex-1"><Breadcrumbs crumbs={crumbs}/></div>
    <button type="button" onClick={() => palette.setOpen(true)}
      aria-keyshortcuts={(MOD_LABEL === "⌘" ? "Meta" : "Control") + "+K"}
      className="group flex h-9 shrink-0 items-center gap-2 rounded-md border border-border bg-surface-1 px-2.5 text-small text-fg-subtle transition-colors duration-fast hover:border-border-strong hover:text-fg sm:w-56 lg:w-64">
      <Search className="size-4" aria-hidden/>
      <span className="sr-only flex-1 text-left sm:not-sr-only">Search or jump to…</span>
      <span aria-hidden className="hidden gap-0.5 sm:flex"><Kbd>{MOD_LABEL}</Kbd><Kbd>K</Kbd></span>
    </button>
    <ThemeMenu/>
    <AccountMenu/>
  </header>;
}
