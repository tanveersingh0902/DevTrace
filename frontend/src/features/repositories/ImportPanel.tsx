import { useId, useRef, useState, type DragEvent, type FormEvent } from "react";
import { FileArchive, Github, LoaderCircle, Upload, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/cn";
import type { JobDetail, Repository, UploadReceipt } from "../../lib/contracts";
import { errorMessage } from "../../lib/errors";
import { safeText } from "../explorer/labels";
import { FormError, fieldClass } from "../projects/ProjectForm";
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
  const [dragging, setDragging] = useState(false);
  const abort = useRef<AbortController>();
  const inputId = useId();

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

  function choose(next: File | undefined) { setFile(next); setReceipt(undefined); setError(""); }
  const locked = disabled || busy || !!receipt;
  function drop(event: DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    setDragging(false);
    if (locked) return;
    const dropped = event.dataTransfer.files?.[0];
    if (!dropped) return;
    if (!/\.zip$/i.test(dropped.name)) return setError("Choose a ZIP archive.");
    choose(dropped);
  }

  const percent = progress && progress.total ? Math.min(100, Math.round(progress.loaded / progress.total * 100)) : 0;
  if (repository.source_type === "GITHUB") {
    return <Card title="Import from GitHub" description={"Imports a pinned snapshot of " + safeText(repository.source_url, 200) + "."}>
      <form className="grid items-end gap-3 sm:grid-cols-[minmax(0,1fr)_auto]" onSubmit={github}>
        <label className={fieldClass}>Branch, tag or commit <span className="sr-only">(optional)</span>
          <Input name="requested_ref" maxLength={255} disabled={disabled || busy} className="font-mono"
            placeholder={repository.requested_ref ?? "Repository default branch"}/></label>
        <Button type="submit" disabled={disabled || busy}>{busy ? <LoaderCircle className="animate-spin" aria-hidden/> : <Github aria-hidden/>}
          {busy ? "Queuing…" : "Start import"}</Button>
      </form>
      {error && <div className="mt-3"><FormError>{error}</FormError></div>}
    </Card>;
  }
  return <Card title="Upload a ZIP archive" description="The archive is staged, then validated and published by a worker.">
    <form className="space-y-4" onSubmit={upload}>
      <label htmlFor={inputId} onDragOver={event => { event.preventDefault(); if (!locked) setDragging(true); }}
        onDragLeave={() => setDragging(false)} onDrop={drop} className={cn(
        "flex cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border border-dashed px-6 py-8 text-center transition-colors duration-fast " +
        "focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ring",
        dragging ? "border-highlight bg-highlight-soft" : "border-border-strong bg-surface-2/40 hover:border-fg-subtle",
        locked && "cursor-not-allowed opacity-60")}>
        <span className="grid size-10 place-items-center rounded-lg border border-border bg-surface-1 text-brand-fg">
          {file ? <FileArchive className="size-5" aria-hidden/> : <Upload className="size-5" aria-hidden/>}</span>
        {file ? <span className="min-w-0"><span className="block truncate font-mono text-body text-fg">{safeText(file.name, 120)}</span>
          <span className="text-small text-fg-subtle">{bytes(file.size)}</span></span>
          : <span><span className="block text-body-strong text-fg">Drop a .zip archive here, or browse</span>
            <span className="text-small text-fg-subtle">Archives are validated before publishing; nothing is executed.</span></span>}
        <input id={inputId} type="file" name="file" accept=".zip,application/zip" disabled={locked} aria-label="ZIP archive" className="sr-only"
          onChange={event => choose(event.target.files?.[0])}/>
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" disabled={disabled || busy || !file}>{busy ? <LoaderCircle className="animate-spin" aria-hidden/> : <Upload size={16} aria-hidden/>}
          {busy ? (receipt ? "Queuing…" : "Uploading…") : receipt ? "Queue import" : "Upload and import"}</Button>
        {busy && !receipt && <Button variant="secondary" onClick={() => abort.current?.abort()}><X aria-hidden/>Cancel upload</Button>}
        {receipt && !busy && <Button variant="ghost" onClick={() => {
          setReceipt(undefined); setProgress(undefined); setFile(undefined); key.current = undefined;
        }}>Choose another file</Button>}
      </div>
    </form>
    {progress && !receipt && <div className="mt-4 space-y-1.5" aria-live="polite">
      <progress className="upload-progress" max={100} value={percent} aria-label="Upload progress"/>
      <p className="text-small text-fg-muted">{bytes(progress.loaded)} of {bytes(progress.total)} uploaded ({percent}%)</p></div>}
    {receipt && <p role="status" className="mt-4 text-body text-highlight-fg">Upload received and staged. {busy ? "Queuing the import…" : "Queue the import to continue."}</p>}
    {error && <div className="mt-3"><FormError>{error}</FormError></div>}
  </Card>;
}
