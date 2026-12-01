import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { AxiosError, type AxiosAdapter } from "axios";
import { auth, authClient, apiClient } from "../../lib/api-client";
import { PREFIX, resetPreferences } from "../../lib/preferences";
import { AppRoutes } from "../AppRoutes";

const uid = "aaaaaaaa-aaaa-4aaa-baaa-aaaaaaaaaaaa";
const user = { id: uid, display_name: "Sam Rivera", email: "sam@example.org" };
const project = { id: uid, name: "Atlas platform", description: "Core", role: "OWNER",
  created_at: "2026-11-28T00:00:00Z", updated_at: "2026-11-28T00:00:00Z" };
const repository = { id: "cccccccc-cccc-4ccc-bccc-cccccccccccc", project_id: uid, created_by: uid, name: "atlas-web", description: null,
  source_type: "GITHUB", source_url: "https://github.com/example/atlas-web", requested_ref: null, status: "READY",
  created_at: project.created_at, updated_at: project.updated_at };

function adapter(handler: (url: string) => [number, unknown]): AxiosAdapter {
  return async config => {
    const [status, data] = handler(config.url!);
    const response = { data, status, statusText: "", headers: {}, config };
    if (status >= 400) throw new AxiosError("HTTP error", undefined, config, undefined, response);
    return response;
  };
}
const display = (path: string) => render(<MemoryRouter initialEntries={[path]}><AppRoutes/></MemoryRouter>);

beforeAll(() => {
  Object.defineProperty(navigator, "locks", { configurable: true, value: { request: (_: string, fn: () => unknown) => fn() } });
});
beforeEach(async () => {
  localStorage.clear(); resetPreferences();
  authClient.defaults.adapter = adapter(url => url === "/auth/me" ? [200, user] : url === "/auth/refresh" ? [401, {}] : [200, { access_token: "t" }]);
  apiClient.defaults.adapter = adapter(url => url === "/projects" ? [200, { items: [project], next_cursor: null }]
    : url.endsWith("/repositories") ? [200, { items: [repository], next_cursor: null }]
    : url.endsWith("/repositories/" + repository.id) ? [200, repository]
    : /\/(jobs|snapshots|analysis-runs)$/.test(url) || url.endsWith("/analysis-runs") ? [200, { items: [], next_cursor: null }] : [200, project]);
  await auth.initialize();
  await auth.login({ email: user.email, password: "example-test-password" });
});
afterEach(async () => { await auth.logout(); });

describe("application shell", () => {
  it("derives breadcrumbs and the document title from loaded names", async () => {
    display("/projects/" + uid + "/members");
    const crumbs = await screen.findByRole("navigation", { name: "Breadcrumb" });
    await waitFor(() => expect(within(crumbs).getByText("Members")).toHaveAttribute("aria-current", "page"));
    expect(within(crumbs).getByRole("link", { name: "Atlas platform" })).toHaveAttribute("href", "/projects/" + uid);
    expect(within(crumbs).getByRole("link", { name: "Projects" })).toHaveAttribute("href", "/dashboard");
    expect(document.title).toBe("Members · Atlas platform · Projects · DevTrace");
    // The rail shows the project's sections; Settings only for owners and admins.
    const rail = screen.getByRole("navigation", { name: "Primary" });
    expect(within(rail).getByRole("link", { name: "Members" })).toHaveClass("bg-surface-3");
    expect(within(rail).getByRole("link", { name: "Members" }).className).not.toContain("=>");
    expect(within(rail).getByRole("link", { name: "Settings" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Skip to content" })).toHaveAttribute("href", "#main-content");
  });

  it("collapses the navigation with Ctrl+B and remembers the preference", async () => {
    display("/dashboard");
    await screen.findByRole("heading", { level: 1, name: "Projects" });
    // jsdom reports no desktop media match, so the rail starts as the collapsed md rail; the preference still persists.
    fireEvent.keyDown(window, { key: "b", ctrlKey: true });
    expect(localStorage.getItem(PREFIX + "rail.collapsed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: /^(Collapse|Expand) navigation$/ }));
    expect(localStorage.getItem(PREFIX + "rail.collapsed")).toBe("false");
  });

  it("opens the command palette with Ctrl+K and navigates to a repository from existing endpoints", async () => {
    display("/projects/" + uid);
    await screen.findByRole("heading", { level: 1, name: "Atlas platform" });
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    const palette = await screen.findByRole("dialog", { name: "Command palette" });
    const option = await within(palette).findByRole("option", { name: /atlas-web/ });
    expect(within(palette).getByRole("option", { name: "Theme: Light" })).toBeInTheDocument();
    fireEvent.click(option);
    expect(await screen.findByRole("heading", { level: 1, name: "atlas-web" })).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Command palette" })).toBeNull());
  });

  it("filters palette commands as the user types", async () => {
    display("/dashboard");
    await screen.findByRole("heading", { level: 1, name: "Projects" });
    fireEvent.click(screen.getByRole("button", { name: "Search or jump to…" }));
    const palette = await screen.findByRole("dialog", { name: "Command palette" });
    fireEvent.change(within(palette).getByRole("combobox"), { target: { value: "keyboard" } });
    await waitFor(() => expect(within(palette).getAllByRole("option").map(o => o.textContent)).toEqual([expect.stringContaining("Keyboard shortcuts")]));
    fireEvent.click(within(palette).getByRole("option", { name: /Keyboard shortcuts/ }));
    expect(await screen.findByRole("dialog", { name: "Keyboard shortcuts" })).toBeInTheDocument();
  });

  it("opens the create dialog from the dashboard and exposes the account ID in the account menu", async () => {
    display("/dashboard");
    fireEvent.click(await screen.findByRole("button", { name: "New project" }));
    expect(await screen.findByRole("dialog", { name: "New project" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.keyDown(screen.getByRole("button", { name: "Account" }), { key: "Enter" });
    expect(await screen.findByText(uid)).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Source code" })).toHaveAttribute("href", "https://github.com/tanveersingh0902/DevTrace");
  });
});

describe("public pages", () => {
  beforeEach(async () => { await auth.logout(); });
  it("cycles the theme from the lightweight public toggle", async () => {
    display("/login");
    const toggle = await screen.findByRole("button", { name: "Theme: Dark" });
    fireEvent.click(toggle);
    expect(screen.getByRole("button", { name: "Theme: Light" })).toBeInTheDocument();
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");
    fireEvent.click(screen.getByRole("button", { name: "Theme: Light" }));
    expect(screen.getByRole("button", { name: "Theme: System" })).toBeInTheDocument();
  });

  it("renders the landing product preview with keyboard-reachable nodes and only real claims", async () => {
    display("/");
    const preview = await screen.findByRole("group", { name: "Dependency graph preview" });
    const node = within(preview).getByRole("button", { name: "File FlowWorkspace.tsx" });
    fireEvent.focus(node);
    expect(node).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText(/Illustrative preview of DevTrace's own frontend imports, not a live analysis/)).toBeInTheDocument();
    expect(screen.getByText(/AI explanations that cite a revision are on the public roadmap, not in the product yet/)).toBeInTheDocument();
  });
});
