import { forwardRef, type ComponentPropsWithoutRef, type ElementRef } from "react";
import * as SheetPrimitive from "@radix-ui/react-dialog";
import { cva, type VariantProps } from "class-variance-authority";
import { X } from "lucide-react";
import { cn } from "@/lib/cn";
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle, overlayClass } from "./dialog";

/** Edge-anchored dialog: mobile navigation (left), inspector (right), mobile explorer panels (bottom). */
export const Sheet = SheetPrimitive.Root;
export const SheetTrigger = SheetPrimitive.Trigger;
export const SheetClose = SheetPrimitive.Close;
export const SheetHeader = DialogHeader;
export const SheetFooter = DialogFooter;
export const SheetTitle = DialogTitle;
export const SheetDescription = DialogDescription;

const sheetVariants = cva(
  "fixed z-modal flex flex-col gap-4 overflow-y-auto border-border-strong bg-surface-2 p-6 text-fg shadow-lg duration-slow " +
  "ease-emphasized data-[state=open]:animate-in data-[state=closed]:animate-out",
  {
    variants: {
      side: {
        left: "inset-y-0 left-0 w-[min(20rem,calc(100vw-3rem))] border-r data-[state=open]:slide-in-from-left data-[state=closed]:slide-out-to-left",
        right: "inset-y-0 right-0 w-[min(24rem,calc(100vw-3rem))] border-l data-[state=open]:slide-in-from-right data-[state=closed]:slide-out-to-right",
        bottom: "inset-x-0 bottom-0 max-h-[90dvh] rounded-t-xl border-t data-[state=open]:slide-in-from-bottom data-[state=closed]:slide-out-to-bottom"
      }
    },
    defaultVariants: { side: "right" }
  }
);

export const SheetContent = forwardRef<ElementRef<typeof SheetPrimitive.Content>,
  ComponentPropsWithoutRef<typeof SheetPrimitive.Content> & VariantProps<typeof sheetVariants>>(
  ({ className, side, children, ...props }, ref) => <SheetPrimitive.Portal>
    <SheetPrimitive.Overlay data-slot="sheet-overlay" className={overlayClass}/>
    <SheetPrimitive.Content ref={ref} data-slot="sheet-content" className={cn(sheetVariants({ side }), className)} {...props}>
      {children}
      <SheetPrimitive.Close data-slot="sheet-close" className="absolute right-4 top-4 grid size-11 place-items-center rounded-md text-fg-muted transition-colors duration-fast hover:bg-surface-3 hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
        <X className="size-4" aria-hidden/><span className="sr-only">Close</span>
      </SheetPrimitive.Close>
    </SheetPrimitive.Content>
  </SheetPrimitive.Portal>);
SheetContent.displayName = "SheetContent";
