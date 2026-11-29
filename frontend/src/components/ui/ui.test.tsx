import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Link } from "react-router-dom";
import { Button } from "./button";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogTitle, AlertDialogTrigger
} from "./alert-dialog";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "./dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "./dropdown-menu";
import { Sheet, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from "./sheet";
import { STATUS_TONE, StatusBadge, type DomainStatus } from "./status-badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./tabs";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "./tooltip";
import { Card } from "./card";
import { cn } from "@/lib/cn";

describe("Button", () => {
  it("defaults to type=button, keeps variant names and renders a child link with asChild", () => {
    render(<MemoryRouter><Button>Save</Button><Button variant="destructive" type="submit">Delete</Button>
      <Button asChild variant="link"><Link to="/dashboard">Projects</Link></Button></MemoryRouter>);
    expect(screen.getByRole("button", { name: "Save" })).toHaveAttribute("type", "button");
    expect(screen.getByRole("button", { name: "Delete" })).toHaveAttribute("type", "submit");
    expect(screen.getByRole("button", { name: "Delete" }).className).toContain("bg-destructive");
    const link = screen.getByRole("link", { name: "Projects" });
    expect(link).not.toHaveAttribute("type");
    expect(link.className).toContain("text-brand-fg");
  });

  it("keeps a visible focus ring class on every variant", () => {
    for (const variant of ["primary", "secondary", "outline", "ghost", "destructive", "link"] as const) {
      const { unmount } = render(<Button variant={variant}>{variant}</Button>);
      expect(screen.getByRole("button").className).toContain("focus-visible:outline-ring");
      unmount();
    }
  });
});

describe("cn", () => {
  it("merges conflicts but keeps DevTrace font-size and colour classes together", () => {
    expect(cn("px-2", "px-4")).toBe("px-4");
    expect(cn("text-h1 text-fg")).toBe("text-h1 text-fg");
    expect(cn("text-body", "text-h3")).toBe("text-h3");
    expect(cn("shadow-xs", "shadow-glow")).toBe("shadow-glow");
  });
});

describe("Card", () => {
  it("keeps the pre-AURA title/description API with an h2 title", () => {
    render(<Card title="Project overview" description="About">Body</Card>);
    expect(screen.getByRole("heading", { level: 2, name: "Project overview" })).toBeInTheDocument();
    expect(screen.getByText("Body")).toBeInTheDocument();
  });
});

describe("Dialog", () => {
  it("traps focus inside, closes on Escape and returns focus to the trigger", async () => {
    render(<Dialog><DialogTrigger asChild><Button>Open dialog</Button></DialogTrigger>
      <DialogContent><DialogTitle>Edit repository</DialogTitle><DialogDescription>Details</DialogDescription>
        <input aria-label="Repository name"/></DialogContent></Dialog>);
    const trigger = screen.getByRole("button", { name: "Open dialog" });
    trigger.focus();
    fireEvent.click(trigger);
    const dialog = await screen.findByRole("dialog", { name: "Edit repository" });
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
    expect(within(dialog).getByRole("button", { name: "Close" })).toBeInTheDocument();
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(document.activeElement).toBe(trigger);
  });
});

describe("AlertDialog", () => {
  it("puts initial focus on Cancel and cancels on Escape", async () => {
    const confirmed = vi.fn();
    render(<AlertDialog><AlertDialogTrigger asChild><Button variant="destructive">Delete project</Button></AlertDialogTrigger>
      <AlertDialogContent><AlertDialogTitle>Delete Atlas platform?</AlertDialogTitle>
        <AlertDialogDescription>Permanently delete this project.</AlertDialogDescription>
        <AlertDialogCancel>Cancel</AlertDialogCancel><AlertDialogAction destructive onClick={confirmed}>Delete project</AlertDialogAction>
      </AlertDialogContent></AlertDialog>);
    fireEvent.click(screen.getByRole("button", { name: "Delete project" }));
    const dialog = await screen.findByRole("alertdialog", { name: "Delete Atlas platform?" });
    await waitFor(() => expect(document.activeElement).toBe(within(dialog).getByRole("button", { name: "Cancel" })));
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(confirmed).not.toHaveBeenCalled();
  });
});

describe("Sheet", () => {
  it("opens as a labelled modal dialog from its side and closes on Escape", async () => {
    render(<Sheet><SheetTrigger asChild><Button>Controls</Button></SheetTrigger>
      <SheetContent side="bottom"><SheetTitle>Controls</SheetTitle><SheetDescription>Filters</SheetDescription></SheetContent></Sheet>);
    fireEvent.click(screen.getByRole("button", { name: "Controls" }));
    const sheet = await screen.findByRole("dialog", { name: "Controls" });
    expect(sheet.className).toContain("slide-in-from-bottom");
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
});

describe("Tabs", () => {
  it("moves selection with arrow keys, skips disabled tabs and links panels", async () => {
    render(<Tabs defaultValue="inspector"><TabsList aria-label="Panels">
      <TabsTrigger value="inspector">Inspector</TabsTrigger><TabsTrigger value="off" disabled>Off</TabsTrigger>
      <TabsTrigger value="metrics">Metrics &amp; cycles</TabsTrigger></TabsList>
      <TabsContent value="inspector">Inspector panel</TabsContent><TabsContent value="metrics">Metrics panel</TabsContent></Tabs>);
    const first = screen.getByRole("tab", { name: "Inspector" });
    const metrics = screen.getByRole("tab", { name: "Metrics & cycles" });
    expect(first).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tabpanel")).toHaveAttribute("aria-labelledby", first.id);
    first.focus();
    fireEvent.keyDown(first, { key: "ArrowRight" });
    // Radix roving focus moves focus on the next tick; the disabled tab is skipped.
    await waitFor(() => expect(document.activeElement).toBe(metrics));
    fireEvent.mouseDown(metrics); fireEvent.focus(metrics);
    expect(metrics).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tabpanel")).toHaveTextContent("Metrics panel");
  });
});

describe("DropdownMenu", () => {
  it("opens from the keyboard, focuses items with arrows and returns focus on Escape", async () => {
    const edit = vi.fn();
    render(<DropdownMenu><DropdownMenuTrigger asChild><Button aria-label="Repository actions">⋯</Button></DropdownMenuTrigger>
      <DropdownMenuContent><DropdownMenuItem onSelect={edit}>Edit details</DropdownMenuItem>
        <DropdownMenuItem>Delete repository</DropdownMenuItem></DropdownMenuContent></DropdownMenu>);
    const trigger = screen.getByRole("button", { name: "Repository actions" });
    trigger.focus();
    fireEvent.keyDown(trigger, { key: "Enter" });
    const menu = await screen.findByRole("menu");
    const items = within(menu).getAllByRole("menuitem");
    await waitFor(() => expect(document.activeElement).toBe(items[0]));
    fireEvent.keyDown(items[0], { key: "ArrowDown" });
    await waitFor(() => expect(document.activeElement).toBe(items[1]));
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    expect(document.activeElement).toBe(trigger);
    expect(edit).not.toHaveBeenCalled();
  });
});

describe("Tooltip", () => {
  it("appears on keyboard focus", async () => {
    render(<TooltipProvider><Tooltip><TooltipTrigger asChild><Button aria-label="Fit graph to view">F</Button></TooltipTrigger>
      <TooltipContent>Fit view</TooltipContent></Tooltip></TooltipProvider>);
    fireEvent.focus(screen.getByRole("button", { name: "Fit graph to view" }));
    expect(await screen.findByRole("tooltip")).toHaveTextContent("Fit view");
  });
});

describe("StatusBadge", () => {
  const domain: DomainStatus[] = ["REGISTERED", "PENDING", "FETCHING", "READY", "FAILED", "QUEUED", "RUNNING", "SUCCEEDED",
    "CANCELLED", "queued", "running", "completed", "failed", "cancelled", "not_started"];

  it("maps every repository, job and run status to a tone with literal classes", () => {
    expect(Object.keys(STATUS_TONE).sort()).toEqual([...domain].sort());
    render(<>{domain.map(status => <StatusBadge key={status} status={status}>{status}</StatusBadge>)}</>);
    expect(screen.getByText("SUCCEEDED").className).toContain("text-success");
    expect(screen.getByText("completed").className).toContain("text-success");
    expect(screen.getByText("FAILED").className).toContain("text-danger");
    expect(screen.getByText("RUNNING").className).toContain("text-highlight-fg");
    expect(screen.getByText("REGISTERED").className).toContain("text-fg-muted");
  });
});
