import { useState, type FormEvent } from "react";
import { Button } from "../../components/Button";
import { Input } from "../../components/Input";
import type { Repository, RepositoryCreate, SourceType } from "../../lib/contracts";
import { errorMessage } from "../../lib/errors";

const NAME = "[A-Za-z0-9][A-Za-z0-9 ._\\-]{0,119}";
const GITHUB = "https://github\\.com/[A-Za-z0-9](?:[A-Za-z0-9\\-]{0,37}[A-Za-z0-9])?/[A-Za-z0-9._\\-]{1,104}/?";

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
  return <form className="form-stack" onSubmit={submit}>
    <label>Repository name<Input name="name" required maxLength={120} pattern={NAME} defaultValue={initial?.name}
      title="Letters, numbers, spaces, dots, dashes and underscores. Start with a letter or number."/></label>
    <label>Description <span className="muted">(optional)</span>
      <textarea name="description" rows={2} maxLength={2000} defaultValue={initial?.description ?? ""}/></label>
    {!initial && <fieldset className="choice-group"><legend>Source</legend>
      {(["GITHUB", "ZIP_UPLOAD"] as const).map(value => <label key={value} className="choice">
        <input type="radio" name="source_type" value={value} checked={type === value} onChange={() => setType(value)}/>
        {value === "GITHUB" ? "Public GitHub repository" : "ZIP archive upload"}</label>)}
    </fieldset>}
    {!initial && type === "GITHUB" && <>
      <label>GitHub URL<Input name="source_url" required type="url" pattern={GITHUB} maxLength={200}
        placeholder="https://github.com/owner/repository"/></label>
      <label>Default branch, tag or commit <span className="muted">(optional)</span>
        <Input name="requested_ref" maxLength={255} placeholder="Repository default branch"/></label>
    </>}
    {error && <p role="alert">{error}</p>}
    <div className="actions"><Button type="submit" disabled={busy}>
      {busy ? "Saving…" : initial ? "Save repository" : "Register repository"}</Button>
      {cancel && <Button variant="secondary" disabled={busy} onClick={cancel}>Cancel</Button>}</div>
  </form>;
}
