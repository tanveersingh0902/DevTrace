import { AlertTriangle, Brain, Braces, Cloud, Server } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { safeText } from "@/features/explorer/labels";
import { connectionLabel, unavailableReason, type ModelInfo } from "./api";

const tokens = (n: number) => n >= 1_000_000 && n % 1_048_576 === 0 ? `${n / 1_048_576}M` : n >= 1000 ? `${Math.round(n / 1000)}K` : String(n);

function optionText(m: ModelInfo, defaultKey: string | null | undefined) {
  const tags = [m.key === defaultKey ? "default" : "", m.status === "preview" ? "preview" : "",
    m.status === "deprecated" && m.shutdown && !m.retired ? `retiring ${m.shutdown}` : ""].filter(Boolean);
  const suffix = m.available ? "" : ` — ${unavailableReason(m.unavailable_reason)}`;
  return `${safeText(m.label, 60)} · ${tokens(m.context_window)} context${tags.length ? ` · ${tags.join(", ")}` : ""}${suffix}`;
}

/**
 * Accessible model selector. A native select keeps keyboard and screen-reader behaviour; unavailable
 * models stay listed (disabled) with their reason, so nothing disappears or changes without the user.
 */
export function ModelPicker({ models, value, defaultKey, previous, disabled, onChange }: {
  models: ModelInfo[]; value: string; defaultKey?: string | null; previous?: ModelInfo; disabled?: boolean;
  onChange: (key: string) => void;
}) {
  const selected = models.find(m => m.key === value);
  const groups = [...new Set(models.map(m => m.provider_label))];
  const connection = connectionLabel(selected?.connection.state);
  const switching = selected && previous && previous.provider !== selected.provider;
  return <div className="space-y-2">
    <label htmlFor="ai-model" className="block text-caption text-fg-muted">Model</label>
    <select id="ai-model" value={value} disabled={disabled} aria-describedby="ai-model-details"
      aria-invalid={selected ? !selected.available : undefined} onChange={e => onChange(e.target.value)}
      className="block h-9 w-full rounded-md border border-input bg-surface-2 px-2 text-small text-fg">
      {!selected && <option value="" disabled>Choose a model</option>}
      {groups.map(group => <optgroup key={group} label={group}>
        {models.filter(m => m.provider_label === group).map(m =>
          <option key={m.key} value={m.key} disabled={!m.available && m.key !== value}>{optionText(m, defaultKey)}</option>)}
      </optgroup>)}
    </select>
    {selected && <div id="ai-model-details" className="space-y-2">
      <ul aria-label="Model capabilities" className="flex flex-wrap gap-1.5">
        <li><Badge variant={selected.status === "stable" ? "success" : "warning"}>
          {selected.status === "stable" ? "Stable" : selected.status === "preview" ? "Preview" : "Deprecated"}</Badge></li>
        <li><Badge variant="neutral"><Braces className="mr-1 size-3" aria-hidden/>
          {selected.structured_output === "json_schema" ? "Structured output" : "JSON mode"}</Badge></li>
        {selected.reasoning !== "none" && <li><Badge variant="neutral"><Brain className="mr-1 size-3" aria-hidden/>
          {selected.reasoning === "reasoning_effort" ? "Reasoning" : "Thinking"}{selected.reasoning_value != null ? ` (${safeText(String(selected.reasoning_value), 12)})` : ""}</Badge></li>}
        <li><Badge variant="neutral">{selected.kind === "local" ? <Server className="mr-1 size-3" aria-hidden/> : <Cloud className="mr-1 size-3" aria-hidden/>}
          {selected.kind === "local" ? "Local" : "Hosted"}</Badge></li>
        <li><Badge variant={selected.available ? connection.tone : "danger"} dot>
          {selected.available ? connection.text : `Unavailable: ${unavailableReason(selected.unavailable_reason)}`}</Badge></li>
      </ul>
      <p className="text-caption text-fg-subtle">
        {selected.context_window.toLocaleString()}-token context · answers up to {selected.output_limit.toLocaleString()} tokens
        {selected.output_limit < selected.max_output_tokens && <> (model maximum {selected.max_output_tokens.toLocaleString()})</>}
      </p>
      <p className="text-caption text-fg-subtle">{selected.kind === "local"
        ? "Runs on this server; no code leaves it."
        : <>Your question and cited excerpts are sent only to {safeText(selected.provider_label, 32)}.</>}</p>
      {selected.status === "deprecated" && selected.shutdown && <p className="flex items-start gap-1 text-caption text-warning">
        <AlertTriangle className="mt-0.5 size-3 shrink-0" aria-hidden/>The provider has announced a shutdown on {safeText(selected.shutdown, 10)}.</p>}
      {selected.note && <p className="text-caption text-fg-subtle">{safeText(selected.note, 400)}</p>}
      <p aria-live="polite" className="text-caption text-warning">{switching
        ? `This conversation last used ${safeText(previous!.provider_label, 32)}. Your next question will go to ${safeText(selected.provider_label, 32)}.`
        : ""}</p>
    </div>}
  </div>;
}
