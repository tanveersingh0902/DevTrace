import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { TooltipProvider } from "@/components/ui/tooltip";
import { consumeSSE, type Message, type Status } from "./api";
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
    expect(within(panel).getByText(/Available: OpenAI · Google Gemini · Ollama/)).toBeInTheDocument();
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

  it("surfaces provider rate limiting as a calm, specific failure", async () => {
    mocks.list.mockResolvedValue({ items: [], next_cursor: null });
    mocks.history.mockResolvedValue({ id: cid, title: "q", run_id: run, created_at: "x",
      messages: [message({ status: "failed", answer: null, error_code: "ai_provider_rate_limited" })] });
    mount(`/?view=ai&conversation=${cid}`);
    expect(await screen.findByRole("alert")).toHaveTextContent("The provider is rate limited");
  });
});
import "../../test/desktop";
