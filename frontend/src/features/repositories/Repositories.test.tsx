import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { AxiosError, type AxiosAdapter, type InternalAxiosRequestConfig } from "axios";
import { auth, authClient, apiClient } from "../../lib/api-client";
import { AppRoutes } from "../../app/AppRoutes";
import { polling } from "./useJobPolling";

const pid = "aaaaaaaa-aaaa-4aaa-baaa-aaaaaaaaaaaa";
const rid = "cccccccc-cccc-4ccc-bccc-cccccccccccc";
const jid = "dddddddd-dddd-4ddd-bddd-dddddddddddd";
const sid = "eeeeeeee-eeee-4eee-beee-eeeeeeeeeeee";
const user = { id: pid, display_name: "Sam", email: "sam@example.org" };
const stamp = "2026-11-29T00:00:00Z";
const project = (role: string) => ({ id: pid, name: "Atlas", description: null, role, created_at: stamp, updated_at: stamp });
const github = { id: rid, project_id: pid, created_by: pid, name: "Tools", description: null, source_type: "GITHUB",
  source_url: "https://github.com/octo/tools", requested_ref: "main", status: "REGISTERED", created_at: stamp, updated_at: stamp };
const zip = { ...github, name: "Archive", source_type: "ZIP_UPLOAD", source_url: null, requested_ref: null };
const job = (fields: Record<string, unknown> = {}) => ({ id: jid, project_id: pid, repository_id: rid, requested_by: pid,
  retry_of_id: null, kind: "GITHUB_IMPORT", status: "QUEUED", stage: "QUEUED", requested_ref: "main", upload_id: null,
  attempt_count: 0, max_attempts: 3, available_at: stamp, cancel_requested: false, error_code: null, error_retryable: null,
  snapshot_id: null, resolved_revision: null, started_at: null, finished_at: null, created_at: stamp, updated_at: stamp,
  attempts: [], ...fields });
const snapshot = { id: sid, repository_id: rid, source_revision: "ab".repeat(20), content_digest: "f".repeat(64),
  file_count: 3, total_size: 2048, created_at: stamp };
const empty = { items: [], next_cursor: null };

type Call = { url: string; method: string; body: unknown; config: InternalAxiosRequestConfig };
type Handler = (call: Call) => [number, unknown];
function adapter(handler: Handler, calls: Call[] = []): AxiosAdapter {
  return async config => {
    const body = config.data instanceof FormData ? config.data : JSON.parse(config.data || "{}");
    const call = { url: config.url!, method: config.method!, body, config };
    calls.push(call);
    // Phase 6: repository pages also list the repository's analysis runs.
    const [status, data] = call.url.endsWith("/analysis-runs") ? [200, empty] : handler(call);
    // The real API sets X-Request-ID on every response, including errors.
    const response = { data, status, statusText: "", headers: { "x-request-id": "test" }, config };
    if (status >= 400) throw new AxiosError("HTTP error", undefined, config, undefined, response);
    return response;
  };
}
const base = "/projects/" + pid;
const item = base + "/repositories/" + rid;
function display(path: string) { return render(<MemoryRouter initialEntries={[path]}><AppRoutes/></MemoryRouter>); }
function click(name: string) { fireEvent.click(screen.getByRole("button", { name })); }

beforeAll(() => {
  Object.defineProperty(navigator, "locks", { configurable: true, value: { request: (_: string, fn: () => unknown) => fn() } });
  Object.assign(polling, { initialMs: 5, maxMs: 5, maxPolls: 50 });
});
beforeEach(async () => {
  authClient.defaults.adapter = adapter(({ url }) => url === "/auth/me" ? [200, user] : [200, { access_token: "memory-only" }]);
  await auth.login({ email: user.email, password: "example-test-password" });
});
afterEach(async () => { await auth.logout(); });

it("shows a read-only empty repository list to viewers", async () => {
  apiClient.defaults.adapter = adapter(({ url }) => url.endsWith("/repositories") ? [200, empty] : [200, project("VIEWER")]);
  display(base + "/repositories");
  expect(await screen.findByText("No repositories yet")).toBeInTheDocument();
  expect(screen.getByText("A project owner or administrator can register repositories.")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /New repository/ })).toBeNull();
});

it("registers a GitHub repository and opens it", async () => {
  const calls: Call[] = [];
  let created = false;
  apiClient.defaults.adapter = adapter(({ url, method }) => {
    if (method === "post") { created = true; return [201, github]; }
    if (url.endsWith("/repositories")) return [200, created ? { items: [github], next_cursor: null } : empty];
    if (url.endsWith("/jobs") || url.endsWith("/snapshots")) return [200, empty];
    return url === item ? [200, github] : [200, project("ADMIN")];
  }, calls);
  display(base + "/repositories");
  fireEvent.click(await screen.findByRole("button", { name: "New repository" }));
  fireEvent.change(screen.getByLabelText("Repository name"), { target: { value: "Tools" } });
  fireEvent.change(screen.getByLabelText("GitHub URL"), { target: { value: "https://github.com/Octo/Tools" } });
  click("Register repository");
  expect(await screen.findByText("Repository registered. Import a snapshot next.")).toBeInTheDocument();
  expect(calls.find(c => c.method === "post")!.body).toEqual(
    { name: "Tools", description: null, source_type: "GITHUB", source_url: "https://github.com/Octo/Tools" });
  expect(screen.getByRole("heading", { name: "Import from GitHub" })).toBeInTheDocument();
  expect(screen.getByText("No snapshots yet")).toBeInTheDocument();
  expect(screen.queryByText("Project created.")).toBeNull();
});

it("imports a GitHub ref, follows worker stages and stops polling when finished", async () => {
  const calls: Call[] = [];
  const states = [job({ status: "RUNNING", stage: "EXTRACTING", attempt_count: 1 }),
    job({ status: "SUCCEEDED", stage: "COMPLETE", attempt_count: 1, snapshot_id: sid, resolved_revision: "ab".repeat(20),
      finished_at: stamp })];
  let submitted = false;
  apiClient.defaults.adapter = adapter(({ url, method }) => {
    if (method === "post") { submitted = true; return [201, job({ requested_ref: "v1.0" })]; }
    if (url === base + "/jobs/" + jid) return [200, states.length > 1 ? states.shift() : states[0]];
    if (url.endsWith("/jobs")) return [200, submitted ? { items: [states[0]], next_cursor: null } : empty];
    if (url.endsWith("/snapshots")) return [200, states.length === 1 && states[0].status === "SUCCEEDED"
      ? { items: [snapshot], next_cursor: null } : empty];
    return url === item ? [200, github] : [200, project("OWNER")];
  }, calls);
  display(item);
  await screen.findByRole("heading", { name: "Import from GitHub" });
  fireEvent.change(screen.getByLabelText(/Branch, tag or commit/), { target: { value: "v1.0" } });
  click("Start import");
  expect(await screen.findByText(/Import completed\. Snapshot eeeeeeee is available\./)).toBeInTheDocument();
  const post = calls.find(c => c.method === "post")!;
  expect(post.body).toEqual({ requested_ref: "v1.0" });
  expect(post.config.headers["Idempotency-Key"]).toMatch(/^[0-9a-f-]{36}$/);
  expect(within(await screen.findByRole("list", { name: "Snapshots" })).getByText(/3 files/)).toBeInTheDocument();
  const polls = calls.filter(c => c.url === base + "/jobs/" + jid).length;
  await new Promise(resolve => setTimeout(resolve, 50));
  expect(calls.filter(c => c.url === base + "/jobs/" + jid).length).toBe(polls);
  fireEvent.click(within(screen.getByRole("list", { name: "Snapshots" })).getByText("eeeeeeee"));
  expect(screen.getByText("f".repeat(64))).toBeInTheDocument();
});

it("uploads a ZIP with measured progress and reuses the receipt after a failed submission", async () => {
  const calls: Call[] = [];
  let fail = true;
  apiClient.defaults.adapter = adapter(({ url, method, config }) => {
    if (url.endsWith("/upload")) {
      config.onUploadProgress?.({ loaded: 5, total: 10, bytes: 5, lengthComputable: true });
      return [201, { upload_id: sid, repository_id: rid, status: "STAGED" }];
    }
    if (method === "post") {
      if (fail) { fail = false; return [503, {}]; }
      return [201, job({ kind: "ZIP_IMPORT", upload_id: sid, requested_ref: null })];
    }
    if (url === base + "/jobs/" + jid) return [200, job({ kind: "ZIP_IMPORT", status: "RUNNING", stage: "ACQUIRING" })];
    if (url.endsWith("/jobs") || url.endsWith("/snapshots")) return [200, empty];
    return url === item ? [200, zip] : [200, project("OWNER")];
  }, calls);
  display(item);
  const input = await screen.findByLabelText("ZIP archive");
  fireEvent.change(input, { target: { files: [new File(["0123456789"], "source.zip", { type: "application/zip" })] } });
  click("Upload and import");
  expect(await screen.findByRole("alert")).toHaveTextContent("could not be completed");
  expect(screen.getByText(/Upload received and staged/)).toBeInTheDocument();
  click("Queue import");
  expect(await screen.findByRole("list", { name: "Import progress" })).toBeInTheDocument();
  expect(screen.getByText("Acquiring source").closest("li")).toHaveAttribute("aria-current", "step");
  const uploads = calls.filter(c => c.url.endsWith("/upload"));
  const submits = calls.filter(c => c.method === "post" && c.url.endsWith("/jobs"));
  expect(uploads).toHaveLength(1);
  expect(submits.map(c => c.body)).toEqual([{ upload_id: sid }, { upload_id: sid }]);
  expect(submits[0].config.headers["Idempotency-Key"]).toBe(submits[1].config.headers["Idempotency-Key"]);
});

it("shows real upload progress while the transfer is in flight", async () => {
  let finish: (() => void) | undefined;
  apiClient.defaults.adapter = async config => {
    if (config.url!.endsWith("/upload")) {
      config.onUploadProgress?.({ loaded: 3, total: 10, bytes: 3, lengthComputable: true });
      await new Promise<void>(resolve => { finish = resolve; });
      throw new AxiosError("canceled", "ERR_CANCELED", config);
    }
    const data = config.url!.endsWith("/jobs") || config.url!.endsWith("/snapshots") || config.url!.endsWith("/analysis-runs") ? empty
      : config.url === item ? zip : project("ADMIN");
    return { data, status: 200, statusText: "", headers: {}, config };
  };
  display(item);
  fireEvent.change(await screen.findByLabelText("ZIP archive"),
    { target: { files: [new File(["0123456789"], "source.zip")] } });
  click("Upload and import");
  expect(await screen.findByText("3 B of 10 B uploaded (30%)")).toBeInTheDocument();
  expect(screen.getByRole("progressbar", { name: "Upload progress" })).toHaveAttribute("value", "30");
  click("Cancel upload");
  finish!();
  expect(await screen.findByRole("alert")).toBeInTheDocument();
});

it("cancels a running import after confirmation", async () => {
  const calls: Call[] = [];
  let cancelled = false;
  apiClient.defaults.adapter = adapter(({ url, method }) => {
    if (method === "post") { cancelled = true; return [202, job({ status: "RUNNING", cancel_requested: true })]; }
    if (url === base + "/jobs/" + jid) return [200, cancelled
      ? job({ status: "CANCELLED", error_code: "cancelled", finished_at: stamp })
      : job({ status: "RUNNING", stage: "ACQUIRING", attempt_count: 1 })];
    if (url.endsWith("/jobs")) return [200, { items: [job({ status: "RUNNING" })], next_cursor: null }]; // Deliberately stale.
    if (url.endsWith("/snapshots")) return [200, empty];
    return url === item ? [200, { ...github, status: "FETCHING" }] : [200, project("ADMIN")];
  }, calls);
  display(item);
  await screen.findByRole("list", { name: "Import progress" });
  expect(screen.queryByRole("heading", { name: "Import from GitHub" })).toBeNull();
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
  click("Cancel import");
  expect(calls.some(c => c.method === "post")).toBe(false);
  await waitFor(() => expect(screen.getByRole("button", { name: "Cancel import" })).toBeEnabled());
  confirm.mockReturnValue(true);
  click("Cancel import");
  expect(await screen.findByText("Import cancelled.")).toBeInTheDocument();
  expect(calls.find(c => c.method === "post")!.url).toBe(base + "/jobs/" + jid + "/cancel");
  const settledPolls = calls.length;
  await new Promise(resolve => setTimeout(resolve, 60));
  expect(calls.length - settledPolls).toBeLessThan(5); // A stale history read does not restart polling.
  confirm.mockRestore();
});

it("retries a failed import and explains the stored failure", async () => {
  const calls: Call[] = [];
  const failed = job({ status: "FAILED", error_code: "repository_not_found", attempt_count: 1, finished_at: stamp });
  apiClient.defaults.adapter = adapter(({ url, method }) => {
    if (method === "post") return [201, job({ id: sid, retry_of_id: jid })];
    if (url === base + "/jobs/" + sid) return [200, job({ id: sid, status: "RUNNING", stage: "PUBLISHING" })];
    if (url.endsWith("/jobs")) return [200, { items: [failed], next_cursor: null }];
    if (url.endsWith("/snapshots")) return [200, empty];
    return url === item ? [200, { ...github, status: "FAILED" }] : [200, project("OWNER")];
  }, calls);
  display(item);
  const history = await screen.findByRole("list", { name: "Import history" });
  expect(within(history).getByText("The GitHub repository was not found or is private.")).toBeInTheDocument();
  expect(screen.getByText("Last import failed")).toBeInTheDocument();
  click("Retry import dddddddd");
  expect(await screen.findByText("Publishing snapshot")).toBeInTheDocument();
  const post = calls.find(c => c.method === "post")!;
  expect(post.url).toBe(base + "/jobs/" + jid + "/retry");
  expect(post.config.headers["Idempotency-Key"]).toBeTruthy();
});

it.each(["MEMBER", "VIEWER"])("hides import, retry and edit controls from %s", async role => {
  const failed = job({ status: "FAILED", error_code: "network_timeout", finished_at: stamp });
  apiClient.defaults.adapter = adapter(({ url }) => url.endsWith("/jobs") ? [200, { items: [failed], next_cursor: null }]
    : url.endsWith("/snapshots") ? [200, { items: [snapshot], next_cursor: null }]
    : url === item ? [200, github] : [200, project(role)]);
  display(item);
  await screen.findByText("The source host did not respond in time.");
  expect(screen.queryByRole("heading", { name: "Import from GitHub" })).toBeNull();
  expect(screen.queryByRole("button", { name: /Retry/ })).toBeNull();
  expect(screen.queryByRole("button", { name: "Edit details" })).toBeNull();
  expect(within(screen.getByRole("list", { name: "Snapshots" })).getByText(/3 files/)).toBeInTheDocument();
});

it("explains conflicts and pauses polling after repeated failures", async () => {
  let submit = 0;
  apiClient.defaults.adapter = adapter(({ url, method }) => {
    if (method === "post") return submit++ === 0 ? [409, { code: "import_in_progress" }] : [201, job()];
    if (url === base + "/jobs/" + jid) return [500, {}];
    if (url.endsWith("/jobs") || url.endsWith("/snapshots")) return [200, empty];
    return url === item ? [200, github] : [200, project("OWNER")];
  });
  display(item);
  await screen.findByRole("heading", { name: "Import from GitHub" });
  click("Start import");
  expect(await screen.findByRole("alert")).toHaveTextContent("An import is already queued or running");
  click("Start import");
  expect(await screen.findByText("Import status unavailable")).toBeInTheDocument();
  await waitFor(() => expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument());
});

it("paginates repositories and links to details", async () => {
  const second = { ...zip, id: sid, name: "Second" };
  apiClient.defaults.adapter = adapter(({ url, config }) => {
    if (url.endsWith("/repositories")) return [200, config.params?.cursor
      ? { items: [second], next_cursor: null } : { items: [github], next_cursor: rid }];
    return [200, project("MEMBER")];
  });
  display(base + "/repositories");
  expect(await screen.findByRole("link", { name: /Tools/ })).toHaveAttribute("href", item);
  expect(screen.getByText("Not imported")).toBeInTheDocument();
  click("More repositories");
  expect(await screen.findByRole("link", { name: /Second/ })).toBeInTheDocument();
  click("Previous repositories");
  expect(await screen.findByRole("link", { name: /Tools/ })).toBeInTheDocument();
});
