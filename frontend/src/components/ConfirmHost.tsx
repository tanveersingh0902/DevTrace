import { useSyncExternalStore } from "react";
import { TriangleAlert } from "lucide-react";
import { confirmStore } from "@/lib/confirm";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle
} from "./ui/alert-dialog";

/** Renders the pending `confirm()` request as an accessible AlertDialog. Initial focus is on Cancel. */
export function ConfirmHost() {
  const request = useSyncExternalStore(confirmStore.subscribe, confirmStore.snapshot, confirmStore.snapshot);
  return <AlertDialog open={!!request} onOpenChange={open => { if (!open && request) confirmStore.settle(request.id, false); }}>
    {request && <AlertDialogContent onOpenAutoFocus={event => {
      // Cancel is the safe default (design-system/standards/interaction.md#confirmation).
      event.preventDefault();
      (event.currentTarget as HTMLElement).querySelector<HTMLElement>("[data-slot=alert-dialog-cancel]")?.focus();
    }}>
      <AlertDialogHeader>
        <div className="flex items-start gap-3">
          {request.destructive && <span className="grid size-9 shrink-0 place-items-center rounded-md bg-danger-soft text-danger">
            <TriangleAlert className="size-4" aria-hidden/></span>}
          <div className="min-w-0 space-y-1.5">
            <AlertDialogTitle className="break-words">{request.title}</AlertDialogTitle>
            {request.description && <AlertDialogDescription className="break-words">{request.description}</AlertDialogDescription>}
          </div>
        </div>
      </AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogCancel onClick={() => confirmStore.settle(request.id, false)}>{request.cancelLabel ?? "Cancel"}</AlertDialogCancel>
        <AlertDialogAction destructive={request.destructive} onClick={() => confirmStore.settle(request.id, true)}>
          {request.confirmLabel}</AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>}
  </AlertDialog>;
}
