import { apiClient } from "@/lib/api-client";

export type Citation = {
  id: string; repository_id: string; snapshot_id: string; run_id: string; revision: string;
  path: string; symbol_id: string | null; start_line: number; end_line: number;
  kind: string; excerpt: string; relationship: { relationship_id: string; version: string; confidence: string; resolution: string } | null;
};
export type Claim = { kind: "fact" | "inference"; text: string; citations: Citation[] };
export type Answer = { abstained: boolean; claims: Claim[]; uncertainty: string[]; context: Record<string, unknown> };
export type Message = {
  id: string; conversation_id: string; question: string; status: "queued" | "running" | "completed" | "failed" | "cancelled";
  answer: Answer | null; error_code: string | null; provider: string; model: string;
  usage: { input_tokens: number | null; output_tokens: number | null; reserved_tokens: number };
};
export type Thread = { id: string; title: string; run_id: string; created_at: string };
export type Selection = { path?: string; symbol_id?: string };
export type Mode = "explain" | "architecture" | "flow" | "impact";
export const modes: { value: Mode; label: string; hint: string }[] = [
  { value: "explain", label: "File or symbol", hint: "Explain the selected file, symbol or named code." },
  { value: "architecture", label: "Architecture", hint: "Responsibilities of central files and how areas relate." },
  { value: "flow", label: "Execution flow", hint: "Possible static call paths, including unresolved calls." },
  { value: "impact", label: "Potential impact", hint: "Reverse relationship witnesses for a change." },
];
export type Status = {
  enabled: boolean; reason: string | null; provider: string; model: string | null; request_reservation: number;
  user: { reserved: number; limit: number }; project: { reserved: number; limit: number };
  remaining_requests: number; reported_usage: { input_tokens: number; output_tokens: number };
  /** Availability only. Credentials never leave the server. */
  providers?: ProviderInfo[];
  connection?: { state: ConnectionState; code: string | null; checked_at: string | null };
  response_format?: "json_object" | "json_schema";
};
export type ProviderInfo = { id: string; label: string; kind: "hosted" | "local"; configured: boolean; active: boolean };
export type ConnectionState = "connected" | "unverified" | "not_configured" | "rate_limited" | "quota_exhausted"
  | "credentials_rejected" | "request_rejected" | "unreachable";

/** Coarse, project-scoped state from the most recent provider outcome. Tone maps to Aurora badge variants. */
export function connectionLabel(state: ConnectionState | undefined): { text: string; tone: "success" | "warning" | "danger" | "neutral" } {
  switch (state) {
    case "connected": return { text: "Connected", tone: "success" };
    case "unverified": return { text: "Not yet verified", tone: "neutral" };
    case "rate_limited": return { text: "Rate limited", tone: "warning" };
    case "quota_exhausted": return { text: "Quota exhausted", tone: "danger" };
    case "credentials_rejected": return { text: "Credential rejected", tone: "danger" };
    case "request_rejected": return { text: "Request rejected", tone: "warning" };
    case "unreachable": return { text: "Unreachable", tone: "danger" };
    case "not_configured": return { text: "Not configured", tone: "neutral" };
    default: return { text: "Checking…", tone: "neutral" };
  }
}
const base = (p: string) => `/projects/${p}`;
const thread = (p: string, c: string) => `${base(p)}/ai/conversations/${c}`;

export const ai = {
  status: async (p: string, signal?: AbortSignal) =>
    (await apiClient.get<Status>(`${base(p)}/ai/status`, { signal })).data,
  list: async (p: string, r: string, signal?: AbortSignal, before?: string) =>
    (await apiClient.get<{ items: Thread[]; next_cursor: string | null }>(`${base(p)}/analysis-runs/${r}/ai/conversations`, { signal, params: { before } })).data,
  create: async (p: string, r: string, title: string) =>
    (await apiClient.post<Thread>(`${base(p)}/analysis-runs/${r}/ai/conversations`, { title })).data,
  history: async (p: string, c: string, signal?: AbortSignal) =>
    (await apiClient.get<Thread & { messages: Message[] }>(thread(p, c), { signal })).data,
  ask: async (p: string, c: string, content: string, selection: Selection, mode: Mode, key: string) =>
    (await apiClient.post<Message>(`${thread(p, c)}/messages`, { content, selection, mode, request_key: key })).data,
  cancel: async (p: string, c: string, m: string) =>
    (await apiClient.post<Message>(`${thread(p, c)}/messages/${m}/cancel`)).data,
  stream: async (p: string, c: string, m: string, signal: AbortSignal, receive: (event: string, value: unknown) => void) => {
    const { data } = await apiClient.get<ReadableStream<Uint8Array>>(`${thread(p, c)}/messages/${m}/events`,
      { adapter: "fetch", responseType: "stream", timeout: 0, signal, headers: { Accept: "text/event-stream" } });
    await consumeSSE(data, receive, signal);
  }
};

/** UTF-8 and event boundaries may cross network chunks. Only bounded JSON events are accepted. */
export async function consumeSSE(stream: ReadableStream<Uint8Array>, receive: (event: string, value: unknown) => void, signal: AbortSignal) {
  const reader = stream.getReader(), decoder = new TextDecoder();
  let buffer = "", terminal = false, total = 0;
  try {
    while (!signal.aborted) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > 2_000_000) throw new Error("AI stream exceeded its limit.");
      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, "\n");
      let boundary: number;
      while ((boundary = buffer.indexOf("\n\n")) >= 0) {
        const event = buffer.slice(0, boundary); buffer = buffer.slice(boundary + 2);
        const kind = event.split("\n").find(line => line.startsWith("event: "))?.slice(7);
        const raw = event.split("\n").filter(line => line.startsWith("data: ")).map(line => line.slice(6)).join("\n");
        if (kind && raw) {
          receive(kind, JSON.parse(raw));
          terminal ||= kind === "done" || kind === "error";
        }
      }
      if (buffer.length > 200_000) throw new Error("AI event exceeded its limit.");
    }
    if (!terminal && !signal.aborted) throw new Error("Connection ended. Reconnect to check the saved answer.");
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

export function aiFailure(code: string | null) {
  const messages: Record<string, string> = {
    ai_provider_rate_limited: "The provider is rate limited. Wait before sending a new request.",
    ai_provider_quota_exhausted: "The provider account has no available quota. Ask an administrator to check it.",
    ai_credentials_rejected: "The provider rejected its credential. Ask an administrator to update it.",
    ai_disabled: "AI is not configured. Your repository explorer is still available.",
    ai_timeout: "The provider timed out. You can send a new request.",
    ai_invalid_citations: "The answer failed evidence validation and was not published.",
    ai_invalid_output: "The provider returned an invalid answer and it was not published.",
    ai_transport_error: "The provider could not be reached. An administrator can check its network connection or local Ollama service.",
    ai_provider_unavailable: "The provider is temporarily unavailable. Try again shortly.",
    ai_provider_rejected: "The provider rejected the request. No answer was published.",
    ai_credentials_missing: "The AI provider credential is unavailable. Ask an administrator to configure it.",
    ai_rate_limited: "Too many AI requests are in progress. Try again shortly.",
    ai_input_limit: "The question and evidence exceeded the provider input limit. Ask a narrower question.",
    ai_output_limit: "The answer exceeded its output limit and was not published.",
    ai_configuration_changed: "The AI configuration changed before this request ran. Send it again.",
    ai_source_unavailable: "The pinned snapshot could not be verified, so no source was sent.",
    ai_retrieval_timeout: "Evidence retrieval took too long. Ask a narrower question.",
    ai_cancelled: "Generation cancelled. No answer was published.",
    ai_access_revoked: "Your access changed. Reload the workspace to continue.",
    ai_worker_expired: "The worker did not finish in time. This request was not automatically retried.",
    ai_stream_timeout: "Updates paused. Reconnect to check the saved request.",
  };
  return messages[code ?? ""] ?? "The answer could not be generated. You can send a new request.";
}
