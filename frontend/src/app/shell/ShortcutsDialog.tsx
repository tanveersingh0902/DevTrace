import { Kbd } from "@/components/patterns/Primitives";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { MOD_LABEL } from "@/lib/hotkeys";
import { useShell } from "./context";

/** Every shortcut DevTrace binds (standards/interaction.md#keyboard-shortcuts). */
export const SHORTCUTS: { scope: string; items: { keys: string[]; label: string }[] }[] = [
  { scope: "Global", items: [
    { keys: [MOD_LABEL, "K"], label: "Open the command palette and search" },
    { keys: [MOD_LABEL, "B"], label: "Collapse or expand the navigation" },
    { keys: ["?"], label: "Show keyboard shortcuts" },
    { keys: ["Esc"], label: "Close the topmost overlay" }
  ] },
  { scope: "Explorer", items: [
    { keys: [MOD_LABEL, "F"], label: "Focus “Search nodes” (while the explorer has focus)" },
    { keys: ["F"], label: "Fit graph to view (canvas focused)" },
    { keys: ["L"], label: "Toggle layout direction (canvas focused)" },
    { keys: ["Shift", "F"], label: "Toggle fullscreen (canvas focused)" },
    { keys: ["Z"], label: "Toggle focus mode (canvas focused)" },
    { keys: ["["], label: "Collapse or expand the controls panel (canvas focused)" },
    { keys: ["]"], label: "Collapse or expand the inspector panel (canvas focused)" },
    { keys: ["."], label: "Show or hide the analysis panel (canvas focused)" },
    { keys: ["Esc"], label: "Clear the selection, or leave focus mode" }
  ] }
];

export function ShortcutsDialog() {
  const { shortcuts } = useShell();
  return <Dialog open={shortcuts.open} onOpenChange={shortcuts.setOpen}>
    <DialogContent className="max-w-xl">
      <DialogHeader>
        <DialogTitle>Keyboard shortcuts</DialogTitle>
        <DialogDescription>Single-key shortcuts work only while the graph canvas has focus, so they never interfere with typing.</DialogDescription>
      </DialogHeader>
      <div className="grid gap-5">
        {SHORTCUTS.map(group => <section key={group.scope} aria-label={group.scope + " shortcuts"}>
          <h3 data-slot="shortcut-scope" className="mb-2 font-mono text-overline uppercase text-fg-subtle">{group.scope}</h3>
          <dl className="divide-y divide-border rounded-lg border border-border">
            {group.items.map(item => <div key={item.label} className="flex items-center justify-between gap-4 px-3 py-2">
              <dt className="text-small text-fg-muted">{item.label}</dt>
              <dd className="m-0 flex shrink-0 gap-1">{item.keys.map(key => <Kbd key={key}>{key}</Kbd>)}</dd>
            </div>)}
          </dl>
        </section>)}
      </div>
    </DialogContent>
  </Dialog>;
}
