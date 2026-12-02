import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { TooltipProvider } from "@/components/ui/tooltip";
import { consumeSSE, type Message, type ModelInfo, type Status } from "./api";
import { Markdown } from "./Markdown";

// Deterministic test double for the HTTP layer only. Production code never renders canned answers.
const mocks = vi.hoisted(() => ({ status: vi.fn(), list: vi.fn(), create: vi.fn(), history: vi.fn(), ask: vi.fn(), cancel: vi.fn(), stream: vi.fn() }));
vi.mock("./api", async original => ({ ...(await original<typeof import("./api")>()), ai: mocks }));
import AIWorkspace from "./Workspace";

const pid = "aaaaaaaa-aaaa-4aaa-baaa-aaaaaaaaaaaa", run = "11111111-1111-4111-b111-111111111111";
const cid = "22222222-2222-4222-b222-222222222222";
const status = (fields: Partial<Status> = {}): Status => ({ enabled: true, reason: null, provider: "openai", model: "gpt-4o-mini",
  request_reservation: 51000, user: { reserved: 0, limit: 500000 }, project: { reserved: 0, limit: 2000000 },
  remaining_requests: 9, reported_usage: { input_tokens: 0, output_tokens: 0 }, ...fields });
const citation = { id: "E1", repository_id: "r", snapshot_id: "s", run_id: run, revision: "abc123", path: "src/math.ts",
  symbol_id: null, start_line: 3, end_line: 5, kind: "dependency", excerpt: "export function add() {}",
  relationship: { relationship_id: "edge-1", version: "depgraph-1", confidence: "high", resolution: "resolved" } };
const message = (fields: Partial<Message> = {}): Message => ({ id: "m1", conversation_id: cid, question: "What does math do?",
  status: "completed", error_code: null, provider: "openai", model: "gpt-4o-mini",
  usage: { input_tokens: 120, output_tokens: 40, reserved_tokens: 51000 },
  answer: { abstained: false, uncertainty: ["Static evidence only."], context: {},
    claims: [{ kind: "inference", text: "`add` is **imported** by callers.", citations: [citation] }] }, ...fields });

function stream(chunks: (string | Uint8Array)[]) {
  const encoder = new TextEncoder();
  return new ReadableStream<Uint8Array>({ start(c) { chunks.forEach(x => c.enqueue(typeof x === "string" ? encoder.encode(x) : x)); c.close(); } });
}

function mount(url = `/?view=ai`) {
  return render(<TooltipProvider><MemoryRouter initialEntries={[url]}>
    <AIWorkspace projectId={pid} runId={run} revision="abc123def456"/></MemoryRouter></TooltipProvider>);
}

beforeEach(() => {
  Object.values(mocks).forEach(m => m.mockReset());
  mocks.status.mockResolvedValue(status());
  mocks.list.mockResolvedValue({ items: [], next_cursor: null });
  mocks.stream.mockReturnValue(new Promise(() => undefined));
});

describe("SSE parsing", () => {
  it("reassembles events and UTF-8 split across network chunks", async () => {
    const bytes = new TextEncoder().encode('event: claim\r\ndata: {"text":"é"}\r\n\r\nevent: done\ndata: {"status":"completed"}\n\n');
    const split = bytes.indexOf(0xc3) + 1;  // inside the two-byte é
    const events: [string, unknown][] = [];
    await consumeSSE(stream([bytes.slice(0, split), bytes.slice(split)]), (k, v) => events.push([k, v]), new AbortController().signal);
    expect(events).toEqual([["claim", { text: "é" }], ["done", { status: "completed" }]]);
  });
  it("reports a connection that ends before a terminal event", async () => {
    await expect(consumeSSE(stream(['event: status\ndata: {"status":"running"}\n\n']), () => undefined,
      new AbortController().signal)).rejects.toThrow(/Reconnect/);
  });
  it("refuses unbounded events", async () => {
    await expect(consumeSSE(stream(["data: " + "x".repeat(210_000)]), () => undefined,
      new AbortController().signal)).rejects.toThrow(/limit/);
  });
});

describe("inert Markdown", () => {
  it("never renders links, images or HTML from generated text", () => {
    const { container } = render(<Markdown text={'[click](https://evil.example) ![x](https://evil.example/a.png) <img src=x onerror="alert(1)"> **bold** `code`'}/>);
    expect(container.querySelector("a, img, script")).toBeNull();
    expect(container.textContent).toContain("<img src=x");  // shown as text, not parsed
    expect(container.querySelector("strong")?.textContent).toBe("bold");
    expect(container.querySelector("code")?.textContent).toBe("code");
  });
});

describe("AI workspace", () => {
  it("explains provider unavailability and blocks submission without hiding the explorer", async () => {
    mocks.status.mockResolvedValue(status({ enabled: false, reason: "ai_disabled", model: null }));
    mount();
    expect(await screen.findByText("AI answers are unavailable")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Your question"), { target: { value: "Explain" } });
    expect(screen.getByRole("button", { name: /Ask assistant/ })).toBeDisabled();
    expect(mocks.ask).not.toHaveBeenCalled();
  });

  it("shows history, usage and clickable verified citations", async () => {
    mocks.list.mockResolvedValue({ items: [{ id: cid, title: "Math", run_id: run, created_at: "2026-11-30T00:00:00Z" }], next_cursor: null });
    mocks.history.mockResolvedValue({ id: cid, title: "Math", run_id: run, created_at: "2026-11-30T00:00:00Z", messages: [message()] });
    mount(`/?view=ai&conversation=${cid}`);
    expect(await screen.findByText("Inference")).toBeInTheDocument();
    expect(screen.getByText(/120 input \/ 40 output tokens/)).toBeInTheDocument();
    expect(await screen.findByText(/9 requests left/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "src/math.ts:3–5" }));
    const evidence = await screen.findByText("Verified source");
    const panel = evidence.closest("div")!;
    expect(within(panel).getByText("Lines 3–5 · dependency")).toBeInTheDocument();
    expect(within(panel).getByText("abc123")).toBeInTheDocument();
  });

  it("asks with the contextual file selection and chosen question type", async () => {
    mocks.create.mockResolvedValue({ id: cid, title: "q", run_id: run, created_at: "2026-11-30T00:00:00Z" });
    mocks.ask.mockResolvedValue(message({ status: "queued", answer: null }));
    mocks.history.mockResolvedValue({ id: cid, title: "q", run_id: run, created_at: "x", messages: [] });
    mount(`/?view=ai&ai_path=src/math.ts`);
    await screen.findByText(/9 requests left/);
    expect(screen.getByLabelText("Question type")).toHaveValue("explain");
    expect(screen.getAllByRole("option").map(o => o.textContent)).toEqual(["File or symbol", "Architecture", "Execution flow", "Potential impact"]);
    fireEvent.change(screen.getByLabelText("Question type"), { target: { value: "impact" } });
    fireEvent.change(screen.getByLabelText("Your question"), { target: { value: "What could break?" } });
    fireEvent.click(screen.getByRole("button", { name: /Ask assistant/ }));
    await waitFor(() => expect(mocks.ask).toHaveBeenCalled());
    const [, conversation, content, selection, mode] = mocks.ask.mock.calls[0];
    expect([conversation, content, selection, mode]).toEqual([cid, "What could break?", { path: "src/math.ts" }, "impact"]);
  });

  it("shows the active provider, model, connection state and where code is sent", async () => {
    mocks.status.mockResolvedValue(status({ provider: "gemini", model: "gemini-2.5-flash",
      providers: [{ id: "openai", label: "OpenAI", kind: "hosted", configured: true, active: false },
        { id: "gemini", label: "Google Gemini", kind: "hosted", configured: true, active: true },
        { id: "groq", label: "Groq", kind: "hosted", configured: false, active: false },
        { id: "ollama", label: "Ollama", kind: "local", configured: true, active: false }],
      connection: { state: "connected", code: null, checked_at: "2026-12-01T09:00:00Z" } }));
    mount();
    const panel = await screen.findByLabelText("AI provider status");
    expect(within(panel).getByText("Google Gemini")).toBeInTheDocument();
    expect(within(panel).getByText("gemini-2.5-flash")).toBeInTheDocument();
    expect(within(panel).getByRole("status")).toHaveTextContent("Connected");
    expect(within(panel).getByText(/sent only to Google Gemini/)).toBeInTheDocument();
    expect(panel.textContent).not.toMatch(/Groq/);
  });

  it.each([["quota_exhausted", "Quota exhausted"], ["credentials_rejected", "Credential rejected"],
    ["rate_limited", "Rate limited"], ["unreachable", "Unreachable"], ["unverified", "Not yet verified"]] as const)(
    "reports a %s provider connection", async (state, text) => {
      mocks.status.mockResolvedValue(status({ provider: "groq", model: "llama-3.3-70b-versatile",
        providers: [{ id: "groq", label: "Groq", kind: "hosted", configured: true, active: true }],
        connection: { state, code: null, checked_at: null } }));
      mount();
      const panel = await screen.findByLabelText("AI provider status");
      expect(within(panel).getByRole("status")).toHaveTextContent(text);
      expect(within(panel).getByText("Groq")).toBeInTheDocument();
    });

  it("tells users a local provider keeps code on the server", async () => {
    mocks.status.mockResolvedValue(status({ provider: "ollama", model: "qwen2.5-coder:7b",
      providers: [{ id: "ollama", label: "Ollama", kind: "local", configured: true, active: true }],
      connection: { state: "unverified", code: null, checked_at: null } }));
    mount();
    expect(await screen.findByText(/no code leaves it/)).toBeInTheDocument();
  });

  describe("model registry selector", () => {
    const model = (fields: Partial<ModelInfo> & Pick<ModelInfo, "key">): ModelInfo => {
      const [provider, ...rest] = fields.key.split(":");
      const labels: Record<string, string> = { gemini: "Google Gemini", groq: "Groq", openai: "OpenAI" };
      return { provider, id: rest.join(":"), provider_label: labels[provider], kind: "hosted", label: rest.join(":"), family: "x",
        status: "stable", context_window: 131072, max_output_tokens: 65536, output_limit: 1500, structured_output: "json_schema",
        reasoning: "none", reasoning_value: null, shutdown: null, retired: false, note: "", source: "https://example.test", verified: "2026-12-01",
        available: true, unavailable_reason: null, connection: { state: "unverified", code: null, checked_at: null }, ...fields };
    };
    const catalogue = [
      model({ key: "gemini:gemini-3.8-flash", label: "Gemini 3.8 Flash", context_window: 1048576, reasoning: "thinking_level", reasoning_value: "low",
        connection: { state: "connected", code: null, checked_at: "2026-12-01T09:00:00Z" } }),
      model({ key: "gemini:gemini-3.1-pro-preview", label: "Gemini 3.1 Pro (preview)", status: "preview", context_window: 1048576 }),
      model({ key: "groq:openai/gpt-oss-20b", label: "GPT-OSS 20B", reasoning: "reasoning_effort", reasoning_value: "low" }),
      model({ key: "groq:llama-3.3-70b-versatile", label: "Llama 3.3 70B", status: "deprecated", structured_output: "json_object",
        shutdown: "2026-08-16", retired: true, available: false, unavailable_reason: "retired" }),
      model({ key: "openai:gpt-4o-mini", label: "GPT-4o mini", status: "deprecated", shutdown: "2027-01-14", context_window: 128000, max_output_tokens: 16384 }),
    ];
    const withModels = (fields: Partial<Status> = {}) => status({ provider: "gemini", model: "gemini-3.8-flash",
      default_model: "gemini:gemini-3.8-flash", models: catalogue, ...fields });

    it("offers every registry model, grouped by provider, with the default preselected", async () => {
      mocks.status.mockResolvedValue(withModels());
      mount();
      const select = await screen.findByLabelText("Model");
      expect(select).toHaveValue("gemini:gemini-3.8-flash");
      expect(select).toHaveAttribute("aria-describedby", "ai-model-details");
      expect([...select.querySelectorAll("optgroup")].map(g => g.getAttribute("label"))).toEqual(["Google Gemini", "Groq", "OpenAI"]);
      const llama = screen.getByRole("option", { name: /Llama 3.3 70B/ });
      expect(llama).toBeDisabled();
      expect(llama.textContent).toMatch(/retired by the provider/);
      expect(screen.getByRole("option", { name: /Gemini 3.8 Flash/ }).textContent).toMatch(/1M context · default/);
      expect(screen.getByRole("option", { name: /Gemini 3.1 Pro/ }).textContent).toMatch(/preview/);
      expect(screen.getByRole("option", { name: /GPT-4o mini/ }).textContent).toMatch(/retiring 2027-01-14/);
      const capabilities = screen.getByRole("list", { name: "Model capabilities" });
      expect(capabilities).toHaveTextContent("Stable");
      expect(capabilities).toHaveTextContent("Structured output");
      expect(capabilities).toHaveTextContent("Thinking (low)");
      expect(capabilities).toHaveTextContent("Connected");
      const n = (x: number) => x.toLocaleString();  // locale-aware, as users see it
      expect(screen.getByText(`${n(1048576)}-token context · answers up to ${n(1500)} tokens`, { exact: false })).toBeInTheDocument();
      expect(screen.getByText(/sent only to Google Gemini/)).toBeInTheDocument();
    });

    it("sends exactly the chosen model and explains the change of provider", async () => {
      mocks.status.mockResolvedValue(withModels());
      mocks.create.mockResolvedValue({ id: cid, title: "q", run_id: run, created_at: "x" });
      mocks.ask.mockResolvedValue(message({ status: "queued", answer: null }));
      mocks.history.mockResolvedValue({ id: cid, title: "q", run_id: run, created_at: "x", messages: [] });
      mount();
      fireEvent.change(await screen.findByLabelText("Model"), { target: { value: "groq:openai/gpt-oss-20b" } });
      expect(screen.getByRole("list", { name: "Model capabilities" })).toHaveTextContent("Reasoning (low)");
      expect(screen.getByText(/sent only to Groq/)).toBeInTheDocument();
      fireEvent.change(screen.getByLabelText("Your question"), { target: { value: "Explain" } });
      fireEvent.click(screen.getByRole("button", { name: /Ask assistant/ }));
      await waitFor(() => expect(mocks.ask).toHaveBeenCalled());
      expect(mocks.ask.mock.calls[0][6]).toEqual({ provider: "groq", model: "openai/gpt-oss-20b" });
    });

    it("keeps a conversation on its last model instead of the default, and warns before switching", async () => {
      mocks.status.mockResolvedValue(withModels());
      mocks.history.mockResolvedValue({ id: cid, title: "q", run_id: run, created_at: "x",
        messages: [message({ provider: "groq", model: "openai/gpt-oss-20b" })] });
      mount(`/?view=ai&conversation=${cid}`);
      await screen.findByText("Inference");
      await waitFor(() => expect(screen.getByLabelText("Model")).toHaveValue("groq:openai/gpt-oss-20b"));
      fireEvent.change(screen.getByLabelText("Model"), { target: { value: "gemini:gemini-3.8-flash" } });
      expect(screen.getByText(/last used Groq. Your next question will go to Google Gemini/)).toBeInTheDocument();
    });

    it("never replaces an unavailable conversation model; the user must choose", async () => {
      mocks.status.mockResolvedValue(withModels());
      mocks.history.mockResolvedValue({ id: cid, title: "q", run_id: run, created_at: "x",
        messages: [message({ provider: "groq", model: "llama-3.3-70b-versatile" })] });
      mount(`/?view=ai&conversation=${cid}`);
      await screen.findByText("Inference");
      await waitFor(() => expect(screen.getByLabelText("Model")).toHaveValue("groq:llama-3.3-70b-versatile"));
      expect(screen.getByLabelText("Model")).toHaveAttribute("aria-invalid", "true");
      expect(screen.getByRole("list", { name: "Model capabilities" })).toHaveTextContent("Unavailable: retired by the provider");
      expect(screen.getByText(/announced a shutdown on 2026-08-16/)).toBeInTheDocument();
      fireEvent.change(screen.getByLabelText("Your question"), { target: { value: "Explain" } });
      expect(screen.getByRole("button", { name: /Ask assistant/ })).toBeDisabled();
      fireEvent.change(screen.getByLabelText("Model"), { target: { value: "groq:openai/gpt-oss-20b" } });
      expect(screen.getByRole("button", { name: /Ask assistant/ })).toBeEnabled();
    });
  });

  it("shows reported usage on a rejected completion without rendering an answer", async () => {
    mocks.history.mockResolvedValue({ id: cid, run_id: run, messages: [
      message({ status: "failed", answer: null, error_code: "ai_invalid_citations" })
    ] });
    mount(`/?view=ai&conversation=${cid}`);
    expect(await screen.findByRole("alert")).toHaveTextContent("failed evidence validation");
    expect(screen.getByText(/120 input \/ 40 output tokens/)).toBeInTheDocument();
    expect(screen.queryByText("Source fact")).not.toBeInTheDocument();
  });

  it("surfaces provider rate limiting as a calm, specific failure", async () => {
    mocks.list.mockResolvedValue({ items: [], next_cursor: null });
    mocks.history.mockResolvedValue({ id: cid, title: "q", run_id: run, created_at: "x",
      messages: [message({ status: "failed", answer: null, error_code: "ai_provider_rate_limited" })] });
    mount(`/?view=ai&conversation=${cid}`);
    expect(await screen.findByRole("alert")).toHaveTextContent("The provider is rate limited");
  });
});
import "../../test/desktop";
