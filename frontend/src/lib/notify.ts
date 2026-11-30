/**
 * Transient success / info notifications (Sonner). Loaded on first use so Sonner never sits in the first-paint bundle;
 * the Toaster itself is mounted lazily by main.tsx. Errors are never toasts: they stay inline next to their cause
 * (design-system/standards/interaction.md#feedback).
 */
export const notify = {
  success: (message: string) => { void import("sonner").then(({ toast }) => toast.success(message)); },
  info: (message: string) => { void import("sonner").then(({ toast }) => toast.info(message)); }
};
