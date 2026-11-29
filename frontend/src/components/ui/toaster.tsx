import type { CSSProperties } from "react";
import { Toaster as Sonner, toast } from "sonner";
import { useTheme } from "@/lib/theme";

/**
 * Transient notifications (Sonner). Success and info only; errors stay inline next to their cause
 * (design-system/standards/interaction.md#feedback). Mounted once in main.tsx.
 */
export function Toaster() {
  const { resolved } = useTheme();
  return <Sonner theme={resolved} position="bottom-right" closeButton duration={4000} gap={8}
    style={{ zIndex: "var(--dt-z-toast)" } as CSSProperties}
    toastOptions={{
      classNames: {
        toast: "!rounded-lg !border !border-border-strong !bg-surface-2 !text-fg !shadow-md !font-sans",
        title: "!text-body-strong !text-fg",
        description: "!text-small !text-fg-muted",
        actionButton: "!bg-brand-solid !text-fg-on-solid",
        cancelButton: "!bg-surface-3 !text-fg",
        closeButton: "!border-border-strong !bg-surface-2 !text-fg-muted hover:!text-fg",
        success: "[&_[data-icon]]:!text-success",
        info: "[&_[data-icon]]:!text-highlight-fg",
        warning: "[&_[data-icon]]:!text-warning",
        error: "[&_[data-icon]]:!text-danger"
      }
    }}/>;
}

/** Re-exported so features import notifications from one place. */
export { toast };
