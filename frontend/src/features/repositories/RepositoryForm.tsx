import { useState, type FormEvent } from "react";
import { Archive, Github, LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { cn } from "@/lib/cn";
import type { Repository, RepositoryCreate, SourceType } from "../../lib/contracts";
import { errorMessage } from "../../lib/errors";
import { FormError, fieldClass } from "../projects/ProjectForm";

const NAME = "[A-Za-z0-9][A-Za-z0-9 ._\\-]{0,119}";
const GITHUB = "https://github\\.com/[A-Za-z0-9](?:[A-Za-z0-9\\-]{0,37}[A-Za-z0-9])?/[A-Za-z0-9._\\-]{1,104}/?";
const SOURCES: { value: SourceType; label: string; hint: string; icon: typeof Github }[] = [
  { value: "GITHUB", label: "Public GitHub repository", hint: "Imports a pinned snapshot of a branch, tag or commit.", icon: Github },
  { value: "ZIP_UPLOAD", label: "ZIP archive upload", hint: "Upload an archive after registering.", icon: Archive }
];

/** Creates a registration, or edits name and description of an existing one. */
export function RepositoryForm({ initial, save, cancel }: {
  initial?: Repository; save: (body: RepositoryCreate) => Promise<void>; cancel?: () => void
}) {
  const [type, setType] = useState<SourceType>(initial?.source_type ?? "GITHUB");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    const text = (key: string) => String(form.get(key) ?? "").trim();
    const body: RepositoryCreate = { name: text("name"), description: text("description") || null, source_type: type };
    if (!initial && type === "GITHUB") {
      body.source_url = text("source_url");
      if (text("requested_ref")) body.requested_ref = text("requested_ref");
    }
    if (!body.name || body.description?.includes("\0")) return setError("Enter valid repository details.");
    setBusy(true); setError("");
    try { await save(body); }
    catch (cause) { setError(errorMessage(cause)); }
    finally { setBusy(false); }
  }
  return <form className="grid max-w-form gap-4" onSubmit={submit}>
    {!initial && <fieldset className="grid gap-2 border-0 p-0"><legend className="mb-2 text-body-strong text-fg">Source</legend>
      <div className="grid gap-2 sm:grid-cols-2">
        {SOURCES.map(({ value, label, hint, icon: Icon }) => <label key={value} className={cn(
          "relative flex cursor-pointer gap-3 rounded-lg border p-3 text-body font-normal transition-colors duration-fast " +
          "focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ring",
          type === value ? "border-brand/50 bg-brand-soft" : "border-border bg-surface-1 hover:border-border-strong")}>
          <input type="radio" name="source_type" value={value} checked={type === value} onChange={() => setType(value)}
            className="sr-only"/>
          <Icon className={cn("mt-0.5 size-4 shrink-0", type === value ? "text-brand-fg" : "text-fg-subtle")} aria-hidden/>
          <span className="min-w-0"><span className="block text-body-strong text-fg">{label}</span>
            <span className="block text-small text-fg-muted">{hint}</span></span>
        </label>)}
      </div>
    </fieldset>}
    <label className={fieldClass}>Repository name<Input name="name" required maxLength={120} pattern={NAME} defaultValue={initial?.name}
      title="Letters, numbers, spaces, dots, dashes and underscores. Start with a letter or number."/></label>
    <label className={fieldClass}>Description <span className="sr-only">(optional)</span>
      <Textarea name="description" rows={2} maxLength={2000} defaultValue={initial?.description ?? ""} placeholder="Optional"/></label>
    {!initial && type === "GITHUB" && <>
      <label className={fieldClass}>GitHub URL<Input name="source_url" required type="url" pattern={GITHUB} maxLength={200}
        placeholder="https://github.com/owner/repository" className="font-mono"/></label>
      <label className={fieldClass}>Default branch, tag or commit <span className="sr-only">(optional)</span>
        <Input name="requested_ref" maxLength={255} placeholder="Repository default branch" className="font-mono"/></label>
    </>}
    {error && <FormError>{error}</FormError>}
    <div className="flex flex-wrap items-center gap-2 pt-1"><Button type="submit" disabled={busy}>
      {busy && <LoaderCircle className="animate-spin" aria-hidden/>}
      {busy ? "Saving…" : initial ? "Save repository" : "Register repository"}</Button>
      {cancel && <Button variant="secondary" disabled={busy} onClick={cancel}>Cancel</Button>}</div>
  </form>;
}
