import { useRef, useState, type FormEvent } from "react";
import { Upload } from "lucide-react";
import { Button } from "../../components/Button";
import { Card } from "../../components/Card";
import { Input } from "../../components/Input";
import type { JobDetail, Repository, UploadReceipt } from "../../lib/contracts";
import { errorMessage } from "../../lib/errors";
import { jobs, repositories } from "./api";
import { bytes } from "./labels";

type Progress = { loaded: number; total: number };

/**
 * Starts an import. One idempotency key covers a submission until it succeeds, so
 * resubmitting after a network failure cannot queue a duplicate job.
 */
export function ImportPanel({ repository, disabled, queued }: {
  repository: Repository; disabled: boolean; queued: (job: JobDetail) => void
}) {
  const key = useRef<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [progress, setProgress] = useState<Progress>();
  const [receipt, setReceipt] = useState<UploadReceipt>();
  const [file, setFile] = useState<File>();
  const abort = useRef<AbortController>();

  async function enqueue(body: { upload_id?: string; requested_ref?: string }) {
    key.current ??= crypto.randomUUID();
    const { data } = await jobs.submit(repository.project_id, repository.id, body, key.current);
    key.current = undefined;
    setReceipt(undefined); setProgress(undefined); setFile(undefined);
    queued(data);
  }

  async function run(work: () => Promise<void>) {
    if (busy) return;
    setBusy(true); setError("");
    try { await work(); }
    catch (cause) { setError(errorMessage(cause)); }
    finally { setBusy(false); abort.current = undefined; }
  }

  function github(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const ref = String(new FormData(event.currentTarget).get("requested_ref") ?? "").trim();
    void run(() => enqueue(ref ? { requested_ref: ref } : {}));
  }

  function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file) return setError("Choose a ZIP archive.");
    void run(async () => {
      let staged = receipt;
      if (!staged) {
        abort.current = new AbortController();
        setProgress({ loaded: 0, total: file.size });
        const { data } = await repositories.upload(repository.project_id, repository.id, file,
          (loaded, total) => setProgress({ loaded, total }), abort.current.signal);
        staged = data;
        setReceipt(data);
        key.current = undefined; // A new receipt is a new submission.
      }
      await enqueue({ upload_id: staged.upload_id });
    });
  }

  const percent = progress && progress.total ? Math.min(100, Math.round(progress.loaded / progress.total * 100)) : 0;
  if (repository.source_type === "GITHUB") {
    return <Card title="Import from GitHub" description={"Imports a pinned snapshot of " + repository.source_url + "."}>
      <form className="import-form" onSubmit={github}>
        <label>Branch, tag or commit <span className="muted">(optional)</span>
          <Input name="requested_ref" maxLength={255} disabled={disabled || busy}
            placeholder={repository.requested_ref ?? "Repository default branch"}/></label>
        <Button type="submit" disabled={disabled || busy}>{busy ? "Queuing…" : "Start import"}</Button>
      </form>
      {error && <p role="alert">{error}</p>}
    </Card>;
  }
  return <Card title="Upload a ZIP archive" description="The archive is staged, then validated and published by a worker.">
    <form className="import-form" onSubmit={upload}>
      <label>ZIP archive<input type="file" name="file" accept=".zip,application/zip" disabled={disabled || busy || !!receipt}
        onChange={event => { setFile(event.target.files?.[0]); setReceipt(undefined); setError(""); }}/></label>
      <div className="actions">
        <Button type="submit" disabled={disabled || busy || !file}><Upload size={16}/>
          {busy ? (receipt ? "Queuing…" : "Uploading…") : receipt ? "Queue import" : "Upload and import"}</Button>
        {busy && !receipt && <Button variant="secondary" onClick={() => abort.current?.abort()}>Cancel upload</Button>}
        {receipt && !busy && <Button variant="ghost" onClick={() => {
          setReceipt(undefined); setProgress(undefined); setFile(undefined); key.current = undefined;
        }}>Choose another file</Button>}
      </div>
    </form>
    {progress && !receipt && <div className="mt-4" aria-live="polite">
      <progress className="upload-progress" max={100} value={percent} aria-label="Upload progress"/>
      <p className="muted text-sm">{bytes(progress.loaded)} of {bytes(progress.total)} uploaded ({percent}%)</p></div>}
    {receipt && <p role="status">Upload received and staged. {busy ? "Queuing the import…" : "Queue the import to continue."}</p>}
    {error && <p role="alert">{error}</p>}
  </Card>;
}
