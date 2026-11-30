import { useState, type FormEvent } from "react";
import { CircleAlert, LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import type { ProjectFields } from "../../lib/contracts";
import { errorMessage } from "../../lib/errors";

export const fieldClass = "grid gap-1.5 text-body-strong text-fg";

/** Inline form error next to its cause (errors are never toasts: standards/interaction.md#feedback). */
export function FormError({ children }: { children: string }) {
  return <p role="alert" className="flex items-start gap-2 rounded-md border border-danger/30 bg-danger-soft px-3 py-2 text-body text-danger">
    <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden/><span className="[overflow-wrap:anywhere]">{children}</span></p>;
}

export function ProjectForm({ initial, save, cancel }: {
  initial?: ProjectFields; save: (body: ProjectFields) => Promise<void>; cancel?: () => void
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    const name = String(form.get("name")).trim();
    const description = String(form.get("description")) || null;
    if (!name || name.includes("\0") || description?.includes("\0")) return setError("Enter valid project details.");
    setBusy(true);
    setError("");
    try { await save({ name, description }); }
    catch (cause) { setError(errorMessage(cause)); }
    finally { setBusy(false); }
  }
  return <form className="grid max-w-form gap-4" onSubmit={submit}>
    <label className={fieldClass}>Project name<Input name="name" required maxLength={120} defaultValue={initial?.name} /></label>
    <label className={fieldClass}>Description <span className="sr-only">(optional)</span>
      <Textarea name="description" rows={3} maxLength={2000} defaultValue={initial?.description ?? ""} placeholder="Optional"/></label>
    {error && <FormError>{error}</FormError>}
    <div className="flex flex-wrap items-center gap-2 pt-1">
      <Button type="submit" disabled={busy}>{busy && <LoaderCircle className="animate-spin" aria-hidden/>}
        {busy ? "Saving…" : initial ? "Save changes" : "Create project"}</Button>
      {cancel && <Button variant="secondary" disabled={busy} onClick={cancel}>Cancel</Button>}</div>
  </form>;
}
