import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { BookOpen, CheckCheck, CornerDownLeft, Cpu, MessageSquare, Plus, Sparkles, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CodeBlock } from "@/components/CodeBlock";
import { Badge } from "@/components/ui/badge";
import { LoadingState } from "@/components/PageState";
import { IdeLayout } from "@/features/explorer/IdeLayout";
import { safeText } from "@/features/explorer/labels";
import { errorMessage } from "@/lib/errors";
import { cn } from "@/lib/cn";
import { ai, aiFailure, connectionLabel, modes, type Citation, type Claim, type Message, type Mode, type ModelInfo, type Status, type Thread } from "./api";
import { Markdown } from "./Markdown";
import { ModelPicker } from "./ModelPicker";

const active = (m: Message) => m.status === "queued" || m.status === "running";
const starters: [string, string, Mode][] = [
  ["Architecture", "Explain this repository's architecture and its main responsibilities.", "architecture"],
  ["Dependencies", "Explain the dependency relationships of this code.", "explain"],
  ["Execution flow", "Explain the possible execution flows and unresolved calls.", "flow"],
  ["Potential impact", "What could be affected by a change here? Show relationship evidence and uncertainty.", "impact"],
];

/** Selected (or default) model's provider, ID and last observed connection state. Never credentials. */
function ProviderStatus({ status, selected }: { status: Status; selected?: ModelInfo }) {
  const fallback = status.providers?.find(x => x.active);
  const label = selected?.provider_label ?? fallback?.label ?? (status.provider === "disabled" ? "AI disabled" : status.provider);
  const state = selected ? (selected.available ? selected.connection : { state: "model_unavailable" as const, checked_at: null })
    : status.connection;
  const connection = connectionLabel(state?.state);
  const checked = state?.checked_at ? new Date(state.checked_at).toLocaleString() : null;
  const model = selected?.id ?? status.model;
  return <div className="flex min-w-0 flex-col items-end gap-1 text-right" aria-label="AI provider status">
    <div className="flex flex-wrap items-center justify-end gap-2">
      <Badge variant="brand"><Cpu className="mr-1 size-3" aria-hidden/>{safeText(label, 32)}</Badge>
      <Badge variant={connection.tone} dot title={checked ? `Last provider response ${checked}` : undefined}>
        <span role="status">{connection.text}</span></Badge>
    </div>
    {model && <p className="max-w-56 truncate font-mono text-caption text-fg-subtle" title={model}>{safeText(model, 120)}</p>}
    {!selected && fallback?.kind === "hosted" && status.enabled && <p className="max-w-64 text-caption text-fg-subtle">Questions and cited excerpts are sent only to {safeText(fallback.label, 32)}.</p>}
    {!selected && fallback?.kind === "local" && status.enabled && <p className="max-w-64 text-caption text-fg-subtle">Runs on this server; no code leaves it.</p>}
  </div>;
}

export default function AIWorkspace({ projectId: p, runId: run, revision }: { projectId: string; runId: string; revision: string }) {
  const [params, setParams] = useSearchParams();
  const [threads, setThreads] = useState<Thread[]>([]), [more, setMore] = useState<string | null>(null);
  const [cid, setCid] = useState(params.get("conversation") ?? "");
  const [messages, setMessages] = useState<Message[]>([]);
  const [question, setQuestion] = useState("");
  const [path, setPath] = useState(params.get("ai_path") ?? "");
  const [symbol, setSymbol] = useState(params.get("ai_symbol") ?? "");
  const [mode, setMode] = useState<Mode>(params.get("ai_symbol") || params.get("ai_path") ? "explain" : "architecture");
  const [status, setStatus] = useState<Status>();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false), [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0), [connection, setConnection] = useState(0);
  const [citation, setCitation] = useState<Citation>();
  const [streamError, setStreamError] = useState("");
  // The model for the next question. Starts from the conversation's last model (or the server
  // default) and changes only when the user picks another one: never automatically.
  const [modelKey, setModelKey] = useState(""), picked = useRef(false);
  const input = useRef<HTMLTextAreaElement>(null), errorRef = useRef<HTMLDivElement>(null);
  const identity = useRef({ p, run });
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const pending = messages.find(active);
  const catalogue = status?.models ?? [];
  const selectedModel = catalogue.find(m => m.key === modelKey);
  const lastMessage = [...messages].reverse().find(m => m.provider && m.model);
  const lastModel = lastMessage ? catalogue.find(m => m.key === `${lastMessage.provider}:${lastMessage.model}`) : undefined;
  const modelBlocked = catalogue.length > 0 && !selectedModel?.available;
  const unavailable = status ? !status.enabled : false;
  const choose = (id: string) => {
    if (id !== cid) { picked.current = false; setModelKey(""); }
    setCid(id); setMessages([]); setCitation(undefined); setError(""); setStreamError("");
    setParams(previous => { const next = new URLSearchParams(previous); if (id) next.set("conversation", id); else next.delete("conversation"); return next; });
  };
  useEffect(() => {
    const controller = new AbortController();
    ai.list(p, run, controller.signal).then(data => { setThreads(data.items); setMore(data.next_cursor); },
      e => { if (!controller.signal.aborted) setError(errorMessage(e)); });
    return () => controller.abort();
  }, [p, run, refresh]);
  useEffect(() => {
    const controller = new AbortController();
    ai.status(p, controller.signal).then(setStatus, () => undefined);
    return () => controller.abort();
  }, [p, refresh, pending?.status]);
  useEffect(() => {
    if (!cid) return;
    const controller = new AbortController();
    setLoading(true);
    ai.history(p, cid, controller.signal).then(data => {
      if (controller.signal.aborted) return;
      if (data.run_id !== run) { setCid(""); setError("This conversation belongs to a different analysis run."); setMessages([]); return; }
      setMessages(data.messages);
    }, e => { if (!controller.signal.aborted) setError(errorMessage(e)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [p, run, cid, refresh]);
  useEffect(() => {
    if (!pending) return;
    const controller = new AbortController();
    setStreamError("");
    ai.stream(p, cid, pending.id, controller.signal, (event, value) => {
      if (controller.signal.aborted) return;
      if (event === "done") setMessages(old => old.map(m => m.id === pending.id ? value as Message : m));
      if (event === "status" && ["queued", "running"].includes((value as Message).status))
        setMessages(old => old.map(m => m.id === pending.id ? { ...m, status: (value as Message).status } : m));
      if (event === "claim") setMessages(old => old.map(m => m.id === pending.id ? { ...m, answer: {
        abstained: false, uncertainty: [], context: {}, claims: [...(m.answer?.claims ?? []), value as Claim] } } : m));
      if (event === "error") setStreamError(aiFailure((value as { code: string }).code));
    }).catch(e => { if (!controller.signal.aborted) setStreamError(errorMessage(e)); });
    return () => controller.abort();
    // A status update must not restart the connection. Reconnect explicitly or when ID changes.
  }, [p, cid, pending?.id, connection]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (error) errorRef.current?.focus(); }, [error]);
  useEffect(() => {
    if (picked.current || !status || (cid && loading)) return;
    const initial = lastModel?.key ?? status.default_model ?? "";
    if (initial !== modelKey) setModelKey(initial);
  }, [status, cid, loading, lastModel?.key]); // eslint-disable-line react-hooks/exhaustive-deps

  async function submit() {
    if (!question.trim() || busy || pending || loading || unavailable || modelBlocked) return;
    setBusy(true); setError("");
    try {
      const current = cid || (await ai.create(p, run, question.slice(0, 100))).id;
      if (!mounted.current || identity.current.p !== p || identity.current.run !== run) return;
      if (!cid) choose(current);
      await ai.ask(p, current, question, { ...(path ? { path } : {}), ...(symbol ? { symbol_id: symbol } : {}) }, mode, crypto.randomUUID(),
        selectedModel ? { provider: selectedModel.provider, model: selectedModel.id } : undefined);
      if (!mounted.current) return;
      setQuestion(""); setRefresh(n => n + 1);
    } catch (e) { if (mounted.current) setError(errorMessage(e)); }
    finally { if (mounted.current) setBusy(false); }
  }
  async function cancel() {
    if (!pending) return;
    try { const row = await ai.cancel(p, cid, pending.id); if (mounted.current) setMessages(old => old.map(m => m.id === row.id ? row : m)); }
    catch (e) { if (mounted.current) setError(errorMessage(e)); }
  }
  const history = <div className="space-y-4">
    <Button variant="secondary" className="w-full" disabled={busy} onClick={() => { choose(""); input.current?.focus(); }}><Plus aria-hidden/>New conversation</Button>
    <p className="text-caption text-fg-subtle">Private to you. Pinned to this analysis run.</p>
    <ul className="space-y-1">{threads.map(t => <li key={t.id}><button type="button" aria-current={cid === t.id || undefined}
      disabled={busy} onClick={() => choose(t.id)} className={cn("flex min-h-11 w-full items-start gap-2 rounded-md p-2 text-left text-small hover:bg-surface-3",
        cid === t.id ? "bg-brand-soft text-brand-fg" : "text-fg-muted")}><MessageSquare className="mt-0.5 size-4 shrink-0" aria-hidden/>
      <span className="line-clamp-2 break-all">{safeText(t.title, 120)}</span></button></li>)}</ul>
    {!threads.length && <p className="text-small text-fg-subtle">Your conversations will appear here.</p>}
    {more && <Button variant="ghost" onClick={async () => { try { const data = await ai.list(p, run, undefined, more); if (mounted.current) { setThreads(old => [...old, ...data.items]); setMore(data.next_cursor); } } catch (e) { setError(errorMessage(e)); } }}>Load older conversations</Button>}
  </div>;
  const evidence = citation ? <div className="space-y-4">
    <Badge variant="highlight"><CheckCheck className="mr-1 size-3" aria-hidden/>Verified source</Badge>
    <h3 className="break-all font-mono text-small text-fg">{safeText(citation.path, 240)}</h3>
    <p className="text-caption text-fg-muted">Lines {citation.start_line}–{citation.end_line} · {safeText(citation.kind, 32)}</p>
    <CodeBlock code={safeText(citation.excerpt, 4000)} path={citation.path} startLine={citation.start_line} label="Cited source"/>
    <dl className="space-y-2 break-all text-caption text-fg-muted"><dt>Revision</dt><dd className="font-mono">{safeText(citation.revision, 80)}</dd>
      <dt>Snapshot</dt><dd className="font-mono">{citation.snapshot_id}</dd>
      {citation.symbol_id && <><dt>Symbol</dt><dd className="font-mono">{citation.symbol_id}</dd></>}</dl>
    {citation.relationship && <p className="text-small text-fg-muted">{safeText(citation.relationship.version, 40)} · {safeText(citation.relationship.confidence, 16)} confidence · {safeText(citation.relationship.resolution, 24)}</p>}
    <Button variant="secondary" onClick={() => { setPath(citation.path); setSymbol(citation.symbol_id ?? ""); input.current?.focus(); }}>Ask about this source</Button>
    {citation.relationship && <Button variant="ghost" onClick={() => setParams(citation.kind === "flow" ?
      { view: "flow", relationship: citation.relationship!.relationship_id } : { edge: citation.relationship!.relationship_id })}>Open relationship in graph</Button>}
  </div> : <div className="space-y-3 text-small text-fg-muted"><BookOpen className="size-6 text-highlight-fg" aria-hidden/>
    <p>Select a citation to inspect the verified source, line range and pinned revision.</p>
    <p>Facts describe source declarations. Inferences describe possibilities, including potential change impact.</p></div>;
  const center = <section aria-label="Grounded assistant" className="flex h-full min-h-[32rem] min-w-0 flex-col rounded-lg border border-border bg-surface-1">
    <header className="flex items-center gap-3 border-b border-border p-4"><Sparkles className="size-5 text-brand-fg" aria-hidden/>
      <div className="min-w-0 flex-1"><h2 className="text-body-strong text-fg">Grounded assistant</h2><p className="font-mono text-caption text-fg-subtle">Revision {safeText(revision, 12)} · source-backed answers</p></div>
      {status && <ProviderStatus status={status} selected={selectedModel}/>}</header>
    <div className="min-h-0 flex-1 space-y-6 overflow-y-auto p-4 lg:p-6">
      {loading && <LoadingState title="Loading conversation" lines={3}/>}
      {!loading && !messages.length && <div className="mx-auto max-w-xl space-y-5 py-6"><p className="font-mono text-overline uppercase text-brand-fg">Understand before you change</p>
        <h3 className="text-h3 text-fg">Follow the evidence through your code.</h3><p className="text-body text-fg-muted">Ask about architecture, symbols, dependencies or possible execution paths. Every published claim links to this snapshot.</p>
        <div className="grid gap-2 sm:grid-cols-2">{starters.map(([label, q, m]) => <button key={label} type="button" onClick={() => { setQuestion(q); setMode(m); input.current?.focus(); }}
          className="min-h-11 rounded-md border border-border-strong bg-surface-2 p-3 text-left text-small text-fg hover:bg-surface-3">{label}<CornerDownLeft className="float-right size-4 text-fg-subtle" aria-hidden/></button>)}</div></div>}
      {messages.map(m => <article key={m.id} className="space-y-4"><div className="ml-6 rounded-lg border border-border bg-surface-2 p-4"><p className="mb-2 text-caption text-fg-subtle">You</p><p className="whitespace-pre-wrap break-words text-body text-fg">{safeText(m.question, 4000)}</p></div>
        {m.answer?.abstained && <p className="text-body text-warning">There isn’t enough verified evidence to answer confidently.</p>}
        {m.answer?.claims.map((claim, i) => <section key={i} className="space-y-2 border-l-2 border-highlight/40 pl-4"><Badge variant={claim.kind === "fact" ? "success" : "warning"}>{claim.kind === "fact" ? "Source fact" : "Inference"}</Badge>
          <Markdown text={claim.text}/><div className="flex flex-wrap gap-2">{claim.citations.map(c => <button key={c.id} type="button" onClick={() => setCitation(c)} className="min-h-8 max-w-full break-all rounded-md border border-border-strong bg-surface-2 px-2 py-1 text-left font-mono text-caption text-highlight-fg hover:bg-surface-3">{safeText(c.path, 240)}:{c.start_line}–{c.end_line}</button>)}</div></section>)}
        {!!m.answer?.uncertainty.length && <details className="text-small text-fg-muted" open={m.answer.abstained}><summary className="cursor-pointer">Uncertainty & retrieval limits</summary><ul className="mt-2 list-disc space-y-1 pl-5">{m.answer.uncertainty.map((s, i) => <li key={i}>{safeText(s, 1500)}</li>)}</ul></details>}
        {m.status === "failed" && <p role="alert" className="text-small text-danger">{aiFailure(m.error_code)}</p>}
        {m.status === "cancelled" && <p className="text-small text-fg-muted">Generation cancelled. No answer was published.</p>}
        {m.usage.input_tokens != null && m.usage.output_tokens != null && <p className="text-caption text-fg-subtle">{safeText(m.provider, 24)} · {safeText(m.model, 120)} · {m.usage.input_tokens} input / {m.usage.output_tokens} output tokens</p>}
      </article>)}
      {pending && <p role="status" aria-live="polite" className="text-small text-highlight-fg">{pending.status === "queued" ? "Waiting for an analysis worker…" : "Reading evidence and validating the answer…"}</p>}
      {streamError && <div role="alert" className="space-y-2 text-small text-warning"><p>{streamError}</p><Button variant="secondary" onClick={() => { setMessages(old => old.map(m => active(m) ? { ...m, answer: null } : m)); setConnection(n => n + 1); }}>Reconnect</Button></div>}
    </div>
    <form className="space-y-3 border-t border-border p-4" onSubmit={e => { e.preventDefault(); void submit(); }}>
      {unavailable && <div role="status" className="rounded-md border border-warning/40 bg-surface-2 p-3 text-small text-warning">
        <p className="text-body-strong">AI answers are unavailable</p>
        <p className="text-fg-muted">{aiFailure(status!.reason)} The dependency and flow explorers still work.</p></div>}
      {error && <div ref={errorRef} role="alert" tabIndex={-1} className="text-small text-danger">{error}</div>}
      <div className="flex flex-wrap items-end gap-3"><label className="min-w-0 flex-1 text-caption text-fg-muted">File context (optional)<Input value={path} maxLength={240} placeholder="src/example.ts" onChange={e => { setPath(e.target.value); setSymbol(""); }}/></label>
        <label className="text-caption text-fg-muted">Question type<select value={mode} onChange={e => setMode(e.target.value as Mode)} className="block h-9 rounded-md border border-input bg-surface-2 px-2 text-small text-fg">{modes.map(m => <option key={m.value} value={m.value}>{m.label}</option>)}</select></label></div>
      <p className="text-caption text-fg-subtle">{modes.find(m => m.value === mode)!.hint}</p>
      {catalogue.length > 0 && !unavailable && <ModelPicker models={catalogue} value={modelKey} defaultKey={status?.default_model}
        previous={lastModel} disabled={busy || !!pending} onChange={key => { picked.current = true; setModelKey(key); }}/>}
      {symbol && <p className="flex items-center gap-2 font-mono text-caption text-fg-subtle"><span className="truncate">Selected symbol {safeText(symbol, 64)}</span>
        <Button variant="ghost" size="sm" onClick={() => setSymbol("")}>Clear symbol</Button></p>}
      <label className="block text-small text-fg" htmlFor="ai-question">Your question</label>
      <textarea id="ai-question" ref={input} value={question} maxLength={3000} rows={3} onChange={e => setQuestion(e.target.value)} onKeyDown={e => { if ((e.ctrlKey || e.metaKey) && e.key === "Enter") { e.preventDefault(); void submit(); } }}
        className="w-full resize-y rounded-md border border-input bg-canvas p-3 text-body text-fg outline-ring" placeholder="What does this code do, and what evidence supports that?"/>
      <div className="flex items-center justify-between gap-3"><p className="text-caption text-fg-subtle">Static evidence only. Answers can be incomplete.{status?.enabled &&
          <> · {status.remaining_requests} {status.remaining_requests === 1 ? "request" : "requests"} left in the rolling 24-hour budget</>}</p>
        {pending ? <Button variant="secondary" onClick={() => void cancel()}><Square aria-hidden/>Stop generation</Button> :
          <Button type="submit" disabled={busy || loading || unavailable || modelBlocked || !question.trim()}><Sparkles aria-hidden/>{busy ? "Submitting…" : "Ask assistant"}</Button>}</div>
    </form>
  </section>;
  return <IdeLayout id="ai" left={{ title: "Conversations", content: history }} center={center}
    right={{ title: "Source evidence", content: evidence }} status={<span>Answers are verified before streaming. Each question retrieves fresh evidence from this pinned snapshot.</span>}/>;
}
