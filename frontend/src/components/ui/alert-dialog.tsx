import { forwardRef, type ComponentPropsWithoutRef, type ElementRef } from "react";
import * as AlertDialogPrimitive from "@radix-ui/react-alert-dialog";
import { cn } from "@/lib/cn";
import { buttonVariants } from "./button";
import { DialogFooter, DialogHeader, overlayClass } from "./dialog";

/**
 * Confirmation for destructive or irreversible actions (design-system/standards/interaction.md#confirmation).
 * Not dismissed by clicking outside; Escape and Cancel both cancel. Put initial focus on Cancel.
 */
export const AlertDialog = AlertDialogPrimitive.Root;
export const AlertDialogTrigger = AlertDialogPrimitive.Trigger;
export const AlertDialogHeader = DialogHeader;
export const AlertDialogFooter = DialogFooter;

export const AlertDialogContent = forwardRef<ElementRef<typeof AlertDialogPrimitive.Content>, ComponentPropsWithoutRef<typeof AlertDialogPrimitive.Content>>(
  ({ className, ...props }, ref) => <AlertDialogPrimitive.Portal>
    <AlertDialogPrimitive.Overlay data-slot="alert-dialog-overlay" className={overlayClass}/>
    <AlertDialogPrimitive.Content ref={ref} data-slot="alert-dialog-content" className={cn(
      "fixed left-1/2 top-1/2 z-modal grid w-[calc(100vw-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 gap-4 rounded-xl " +
      "border border-border-strong bg-surface-2 p-6 text-fg shadow-lg duration-slow ease-emphasized data-[state=open]:animate-in " +
      "data-[state=closed]:animate-out data-[state=open]:fade-in-0 data-[state=closed]:fade-out-0 data-[state=open]:zoom-in-[0.98]",
      className)} {...props}/>
  </AlertDialogPrimitive.Portal>);
AlertDialogContent.displayName = "AlertDialogContent";

export const AlertDialogTitle = forwardRef<ElementRef<typeof AlertDialogPrimitive.Title>, ComponentPropsWithoutRef<typeof AlertDialogPrimitive.Title>>(
  ({ className, ...props }, ref) => <AlertDialogPrimitive.Title ref={ref} data-slot="alert-dialog-title" className={cn("text-h3 text-fg", className)} {...props}/>);
AlertDialogTitle.displayName = "AlertDialogTitle";

export const AlertDialogDescription = forwardRef<ElementRef<typeof AlertDialogPrimitive.Description>, ComponentPropsWithoutRef<typeof AlertDialogPrimitive.Description>>(
  ({ className, ...props }, ref) => <AlertDialogPrimitive.Description ref={ref} data-slot="alert-dialog-description" className={cn("text-body text-fg-muted", className)} {...props}/>);
AlertDialogDescription.displayName = "AlertDialogDescription";

export const AlertDialogCancel = forwardRef<ElementRef<typeof AlertDialogPrimitive.Cancel>, ComponentPropsWithoutRef<typeof AlertDialogPrimitive.Cancel>>(
  ({ className, ...props }, ref) => <AlertDialogPrimitive.Cancel ref={ref} data-slot="alert-dialog-cancel" className={cn(buttonVariants({ variant: "secondary" }), className)} {...props}/>);
AlertDialogCancel.displayName = "AlertDialogCancel";

export const AlertDialogAction = forwardRef<ElementRef<typeof AlertDialogPrimitive.Action>,
  ComponentPropsWithoutRef<typeof AlertDialogPrimitive.Action> & { destructive?: boolean }>(
  ({ className, destructive, ...props }, ref) => <AlertDialogPrimitive.Action ref={ref} data-slot="alert-dialog-action"
    className={cn(buttonVariants({ variant: destructive ? "destructive" : "primary" }), className)} {...props}/>);
AlertDialogAction.displayName = "AlertDialogAction";
