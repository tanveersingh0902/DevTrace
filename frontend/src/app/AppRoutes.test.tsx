import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { AxiosError, type AxiosAdapter } from "axios";
import { auth, authClient, apiClient } from "../lib/api-client";
import { AppRoutes } from "./AppRoutes";
import { answerConfirm, signOut } from "../test/confirm";

const uid = "aaaaaaaa-aaaa-4aaa-baaa-aaaaaaaaaaaa";
const other = "bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb";
const user = { id: uid, display_name: "Sam", email: "sam@example.org" };
const baseProject = { id: uid, name: "Test project", description: "Test description", role: "OWNER",
  created_at: "2026-11-28T00:00:00Z", updated_at: "2026-11-28T00:00:00Z" };
type Handler = (url: string, method: string, body: Record<string,string>) => [number, unknown];
function adapter(handler: Handler): AxiosAdapter {
  return async config => {
    const [status, data] = handler(config.url!, config.method!, JSON.parse(config.data || "{}") ?? {});
    const response = { data, status, statusText: "", headers: {}, config };
    if (status >= 400) throw new AxiosError("HTTP error", undefined, config, undefined, response);
    return response;
  };
}
function display(path: string) {
  return render(<MemoryRouter initialEntries={[path]}><AppRoutes/></MemoryRouter>);
}
function fill(name: string, value: string) { fireEvent.change(screen.getByLabelText(name, { exact: true }), { target: { value } }); }
function click(name: string) { fireEvent.click(screen.getByRole("button", { name })); }
const credentials = { email: user.email, password: "example-test-password" };

beforeAll(() => {
  Object.defineProperty(navigator, "locks", { configurable: true, value: { request: (_: string, fn: () => unknown) => fn() } });
});
beforeEach(async () => {
  authClient.defaults.adapter = adapter(url => url === "/auth/me" ? [200,user] :
    url === "/auth/refresh" ? [401,{}] : [200, { access_token: "memory-only" }]);
  apiClient.defaults.adapter = adapter(() => [200, { items: [], next_cursor: null }]);
  await auth.initialize();
  await auth.logout();
});

it("shows the public landing page at / and protects the dashboard", async () => {
  display("/");
  expect(await screen.findByRole("heading", { level: 1, name: /Understand your code\.\s*Trace every connection\./ })).toBeInTheDocument();
  expect(screen.getAllByRole("link", { name: /^devtrace$/i })[0]).toHaveAttribute("href", "/");
  expect(screen.getAllByRole("link", { name: "Get started" })[0]).toHaveAttribute("href", "/register");
  expect(screen.queryByText("No projects yet")).toBeNull();
});

it("redirects signed-out visitors from the dashboard to sign-in", async () => {
  display("/dashboard");
  expect(await screen.findByRole("heading", { name: "Sign in to DevTrace" })).toBeInTheDocument();
  expect(screen.getAllByRole("link", { name: /^devtrace$/i }).length).toBeGreaterThan(0);
  expect(screen.queryByText("No projects yet")).toBeNull();
});

it("renders the main dashboard route and its empty state", async () => {
  await auth.login(credentials);
  display("/");
  expect(await screen.findByText("No projects yet")).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "Projects" })).toBeInTheDocument();
});

it("validates registration and sends only backend fields before returning to login", async () => {
  const handler = vi.fn<Handler>(() => [201,user]);
  authClient.defaults.adapter = adapter(handler);
  display("/register");
  fill("Display name", "Sam"); fill("Email", user.email); fill("Password", credentials.password);
  fill("Confirm password", "different password"); click("Create account");
  expect(await screen.findByRole("alert")).toHaveTextContent("Passwords must match");
  expect(handler).not.toHaveBeenCalled();
  fill("Confirm password", credentials.password); click("Create account");
  expect(await screen.findByText("Account created. Sign in to continue.")).toBeInTheDocument();
  expect(handler).toHaveBeenCalledWith("/auth/register","post",{ ...credentials, display_name: "Sam" });
});

it("shows a generic login failure then returns to the intended project and signs out", async () => {
  let valid = false;
  authClient.defaults.adapter = adapter(url => url === "/auth/login" && !valid ? [401,{}] :
    url === "/auth/me" ? [200,user] : [200,{ access_token: "memory-only" }]);
  apiClient.defaults.adapter = adapter(() => [200,baseProject]);
  display("/projects/" + uid);
  fill("Email", user.email); fill("Password", credentials.password); click("Sign in");
  expect(await screen.findByRole("alert")).toHaveTextContent("Sign-in failed");
  valid = true; click("Sign in");
  expect(await screen.findByRole("heading", { name: "Test project" })).toBeInTheDocument();
  await signOut();
  expect(await screen.findByRole("heading", { name: "Sign in to DevTrace" })).toBeInTheDocument();
});

it("shows project loading, handles a create error, then navigates to the new project", async () => {
  await auth.login(credentials);
  let fail = true;
  apiClient.defaults.adapter = adapter((url,method,body) => {
    if (method === "post") return fail ? [500,{}] : [201,{ ...baseProject, name: body.name }];
    return url === "/projects" ? [200,{ items: [], next_cursor: null }] : [200,baseProject];
  });
  display("/dashboard");
  expect(screen.getByText("Loading projects")).toBeInTheDocument();
  await screen.findByText("No projects yet");
  click("New project"); fill("Project name", "Test project"); click("Create project");
  expect(await screen.findByRole("alert")).toBeInTheDocument();
  fail = false; click("Create project");
  expect(await screen.findByText("Project created.")).toBeInTheDocument();
});

it("handles a concealed project and retries a transient error", async () => {
  await auth.login(credentials);
  apiClient.defaults.adapter = adapter(() => [404,{}]);
  display("/projects/" + uid);
  expect(await screen.findByText("Project unavailable")).toBeInTheDocument();
  apiClient.defaults.adapter = adapter(() => [200,{ ...baseProject, role: "VIEWER" }]);
  click("Try again");
  await screen.findByText("Test description");
  expect(screen.queryByRole("link", { name: "Settings" })).toBeNull();
});

it("saves owner settings and requires confirmation before deletion", async () => {
  await auth.login(credentials);
  let project = { ...baseProject };
  const handler = vi.fn<Handler>((url, method, body) => {
    if (method === "patch") project = { ...project, name: body.name };
    return url === "/projects" ? [200, { items: [], next_cursor: null }] : [200, project];
  });
  apiClient.defaults.adapter = adapter(handler);
  display("/projects/" + uid + "/settings");
  await screen.findByLabelText("Project name");
  fill("Project name", "New title"); click("Save changes");
  await screen.findByRole("heading", { name: "New title" });
  click("Delete project");
  await answerConfirm(false);
  expect(handler.mock.calls.some(([,method]) => method === "delete")).toBe(false);
  click("Delete project"); await answerConfirm(true);
  await screen.findByText("No projects yet");
  expect(handler.mock.calls.some(([,method]) => method === "delete")).toBe(true);
});

it("adds, changes and removes regular memberships using only their user IDs", async () => {
  await auth.login(credentials);
  let role: string | null = null;
  const handler = vi.fn<Handler>((url, method, body) => {
    if (!url.includes("/members")) return [200, { ...baseProject, role: "ADMIN" }];
    if (method === "post" || method === "patch") role = body.role;
    if (method === "delete") role = null;
    return [200, { items: role ? [{ user_id: other, role }] : [], next_cursor: null }];
  });
  apiClient.defaults.adapter = adapter(handler);
  display("/projects/" + uid + "/members");
  await screen.findByLabelText("User ID");
  fill("User ID", other); click("Add member");
  await screen.findByText(other);
  fireEvent.change(screen.getByLabelText("Role for " + other), { target: { value: "MEMBER" } });
  await screen.findByText("Role updated.");
  await screen.findByText(other);
  click("Remove"); await answerConfirm(true); await screen.findByText("Member removed.");
  expect(role).toBeNull();
});

it.each(["VIEWER","MEMBER","ADMIN","OWNER"])("enforces %s membership controls", async role => {
  await auth.login(credentials);
  let changed = false;
  const handler = vi.fn<Handler>((url,method) => {
    if (method === "post") { changed = true; return [200,{}]; }
    return url.endsWith("/members") ? [200,{ items: [{user_id:other,role:"MEMBER"}],next_cursor:null }] :
      [200,{ ...baseProject,role: changed ? "ADMIN" : role }];
  });
  apiClient.defaults.adapter = adapter(handler);
  display("/projects/" + uid + "/members");
  await screen.findByText(other);
  expect(!!screen.queryByRole("button",{name:"Add member"})).toBe(["OWNER","ADMIN"].includes(role));
  expect(!!screen.queryByRole("button",{name:"Transfer ownership"})).toBe(role === "OWNER");
  if (role === "OWNER") {
    click("Transfer ownership"); await answerConfirm(false); expect(changed).toBe(false);
    click("Transfer ownership"); await answerConfirm(true);
    await waitFor(() => expect(changed).toBe(true));
    expect(await screen.findByText("Ownership transferred. Your role is now ADMIN.")).toBeInTheDocument();
  }
});
