import { forwardRef, type ComponentPropsWithoutRef, type ElementRef, type HTMLAttributes } from "react";
import * as MenuPrimitive from "@radix-ui/react-context-menu";
import { cn } from "@/lib/cn";

/**
 * Right-click / long-press / Shift+F10 menu (Radix). Every action in a context menu must also be reachable without it
 * (toolbar, inspector or command palette), since context menus are not discoverable.
 */
export const ContextMenu = MenuPrimitive.Root;
export const ContextMenuTrigger = MenuPrimitive.Trigger;
export const ContextMenuGroup = MenuPrimitive.Group;

export const ContextMenuContent = forwardRef<ElementRef<typeof MenuPrimitive.Content>, ComponentPropsWithoutRef<typeof MenuPrimitive.Content>>(
  ({ className, ...props }, ref) => <MenuPrimitive.Portal>
    <MenuPrimitive.Content ref={ref} data-slot="context-menu-content" className={cn(
      "z-popover min-w-52 overflow-hidden rounded-lg border border-border-strong bg-surface-2 p-1 text-fg shadow-md duration-fast " +
      "data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=open]:fade-in-0 data-[state=closed]:fade-out-0 " +
      "data-[state=open]:zoom-in-[0.98]", className)} {...props}/>
  </MenuPrimitive.Portal>);
ContextMenuContent.displayName = "ContextMenuContent";

export const ContextMenuItem = forwardRef<ElementRef<typeof MenuPrimitive.Item>,
  ComponentPropsWithoutRef<typeof MenuPrimitive.Item> & { destructive?: boolean }>(
  ({ className, destructive, ...props }, ref) => <MenuPrimitive.Item ref={ref} data-slot="context-menu-item" className={cn(
    "relative flex min-h-8 cursor-default select-none items-center gap-2 rounded-sm px-2 py-1.5 text-body outline-none transition-colors " +
    "duration-fast data-[highlighted]:bg-surface-3 data-[highlighted]:text-fg data-[disabled]:pointer-events-none data-[disabled]:opacity-50 " +
    "[&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-fg-muted", destructive && "text-danger [&_svg]:text-danger", className)} {...props}/>);
ContextMenuItem.displayName = "ContextMenuItem";

export const ContextMenuLabel = forwardRef<ElementRef<typeof MenuPrimitive.Label>, ComponentPropsWithoutRef<typeof MenuPrimitive.Label>>(
  ({ className, ...props }, ref) => <MenuPrimitive.Label ref={ref} data-slot="context-menu-label"
    className={cn("max-w-64 truncate px-2 py-1.5 font-mono text-overline uppercase text-fg-subtle", className)} {...props}/>);
ContextMenuLabel.displayName = "ContextMenuLabel";

export const ContextMenuSeparator = forwardRef<ElementRef<typeof MenuPrimitive.Separator>, ComponentPropsWithoutRef<typeof MenuPrimitive.Separator>>(
  ({ className, ...props }, ref) => <MenuPrimitive.Separator ref={ref} data-slot="context-menu-separator" className={cn("-mx-1 my-1 h-px bg-border", className)} {...props}/>);
ContextMenuSeparator.displayName = "ContextMenuSeparator";

export function ContextMenuShortcut({ className, ...props }: HTMLAttributes<HTMLSpanElement>) {
  return <span data-slot="context-menu-shortcut" className={cn("ml-auto pl-4 font-mono text-code-sm text-fg-subtle", className)} {...props}/>;
}
