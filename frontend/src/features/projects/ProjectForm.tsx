import { useState, type FormEvent } from "react";
import { Button } from "../../components/Button";
import { Input } from "../../components/Input";
import type { ProjectFields } from "../../lib/contracts";
import { errorMessage } from "../../lib/errors";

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
  return <form className="form-stack" onSubmit={submit}>
    <label>Project name<Input name="name" required maxLength={120} defaultValue={initial?.name} /></label>
    <label>Description <span className="muted">(optional)</span><textarea name="description" rows={3} maxLength={2000} defaultValue={initial?.description ?? ""}/></label>
    {error && <p role="alert">{error}</p>}
    <div className="actions"><Button type="submit" disabled={busy}>{busy ? "Saving…" : initial ? "Save changes" : "Create project"}</Button>
      {cancel && <Button variant="secondary" disabled={busy} onClick={cancel}>Cancel</Button>}</div>
  </form>;
}
