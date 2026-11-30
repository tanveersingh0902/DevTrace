/**
 * Promise-based confirmation that replaces `window.confirm` (AURA roadmap §4, standards/interaction.md#confirmation).
 * Callers keep their existing control flow: `if (!(await confirm({...}))) return;`. The dialog itself is rendered by
 * `<ConfirmHost/>`, mounted once by the app routes. One request is shown at a time; a new request cancels the previous one.
 */
export type ConfirmRequest = {
  title: string;
  description?: string;
  /** Label of the confirming action. Keep it specific ("Delete project"), never "OK". */
  confirmLabel: string;
  cancelLabel?: string;
  destructive?: boolean;
};

type Pending = ConfirmRequest & { id: number; resolve: (value: boolean) => void };

let pending: Pending | undefined;
let sequence = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach(listener => listener());

export function confirm(request: ConfirmRequest): Promise<boolean> {
  pending?.resolve(false);
  return new Promise(resolve => {
    pending = { ...request, id: ++sequence, resolve };
    emit();
  });
}

export const confirmStore = {
  snapshot: () => pending,
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  },
  settle(id: number, value: boolean) {
    if (!pending || pending.id !== id) return;
    const { resolve } = pending;
    pending = undefined;
    emit();
    resolve(value);
  }
};
