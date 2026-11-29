import { forwardRef, type ComponentPropsWithoutRef, type ElementRef, type HTMLAttributes } from "react";
import * as MenuPrimitive from "@radix-ui/react-dropdown-menu";
import { Check } from "lucide-react";
import { cn } from "@/lib/cn";

/** Action menu with keyboard navigation and typeahead from Radix. */
export const DropdownMenu = MenuPrimitive.Root;
export const DropdownMenuTrigger = MenuPrimitive.Trigger;
export const DropdownMenuGroup = MenuPrimitive.Group;
export const DropdownMenuRadioGroup = MenuPrimitive.RadioGroup;

export const DropdownMenuContent = forwardRef<ElementRef<typeof MenuPrimitive.Content>, ComponentPropsWithoutRef<typeof MenuPrimitive.Content>>(
  ({ className, sideOffset = 6, ...props }, ref) => <MenuPrimitive.Portal>
    <MenuPrimitive.Content ref={ref} sideOffset={sideOffset} data-slot="dropdown-menu-content" className={cn(
      "z-popover min-w-44 overflow-hidden rounded-lg border border-border-strong bg-surface-2 p-1 text-fg shadow-md duration-base " +
      "data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=open]:fade-in-0 data-[state=closed]:fade-out-0 " +
      "data-[side=bottom]:slide-in-from-top-1 data-[side=top]:slide-in-from-bottom-1", className)} {...props}/>
  </MenuPrimitive.Portal>);
DropdownMenuContent.displayName = "DropdownMenuContent";

const itemClass =
  "relative flex min-h-8 cursor-default select-none items-center gap-2 rounded-sm px-2 py-1.5 text-body outline-none " +
  "transition-colors duration-fast data-[highlighted]:bg-surface-3 data-[highlighted]:text-fg data-[disabled]:pointer-events-none " +
  "data-[disabled]:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-fg-muted";

export const DropdownMenuItem = forwardRef<ElementRef<typeof MenuPrimitive.Item>,
  ComponentPropsWithoutRef<typeof MenuPrimitive.Item> & { destructive?: boolean }>(
  ({ className, destructive, ...props }, ref) => <MenuPrimitive.Item ref={ref} data-slot="dropdown-menu-item"
    className={cn(itemClass, destructive && "text-danger [&_svg]:text-danger", className)} {...props}/>);
DropdownMenuItem.displayName = "DropdownMenuItem";

export const DropdownMenuRadioItem = forwardRef<ElementRef<typeof MenuPrimitive.RadioItem>, ComponentPropsWithoutRef<typeof MenuPrimitive.RadioItem>>(
  ({ className, children, ...props }, ref) => <MenuPrimitive.RadioItem ref={ref} data-slot="dropdown-menu-radio-item" className={cn(itemClass, "pr-8", className)} {...props}>
    {children}
    <span className="absolute right-2 flex size-4 items-center justify-center">
      <MenuPrimitive.ItemIndicator><Check className="!text-brand-fg" aria-hidden/></MenuPrimitive.ItemIndicator>
    </span>
  </MenuPrimitive.RadioItem>);
DropdownMenuRadioItem.displayName = "DropdownMenuRadioItem";

export const DropdownMenuLabel = forwardRef<ElementRef<typeof MenuPrimitive.Label>, ComponentPropsWithoutRef<typeof MenuPrimitive.Label>>(
  ({ className, ...props }, ref) => <MenuPrimitive.Label ref={ref} data-slot="dropdown-menu-label" className={cn("px-2 py-1.5 font-mono text-overline uppercase text-fg-subtle", className)} {...props}/>);
DropdownMenuLabel.displayName = "DropdownMenuLabel";

export const DropdownMenuSeparator = forwardRef<ElementRef<typeof MenuPrimitive.Separator>, ComponentPropsWithoutRef<typeof MenuPrimitive.Separator>>(
  ({ className, ...props }, ref) => <MenuPrimitive.Separator ref={ref} data-slot="dropdown-menu-separator" className={cn("-mx-1 my-1 h-px bg-border", className)} {...props}/>);
DropdownMenuSeparator.displayName = "DropdownMenuSeparator";

export function DropdownMenuShortcut({ className, ...props }: HTMLAttributes<HTMLSpanElement>) {
  return <span data-slot="dropdown-menu-shortcut" className={cn("ml-auto font-mono text-code-sm text-fg-subtle", className)} {...props}/>;
}
