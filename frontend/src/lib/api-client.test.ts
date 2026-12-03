import { AxiosError, type AxiosAdapter } from "axios";
import { destination } from "../features/auth/useAuth";

const who = { id: "account", display_name: "Sam" };
const first = "first-memory-token";
const second = "rotated-memory-token";

async function setup() {
  vi.resetModules();
  localStorage.clear();
  const client = await import("./api-client");
  const calls: string[] = [];
  let refreshCount = 0;
  const transport: AxiosAdapter = async config => {
    const url = config.url!;
    calls.push(url);
    expect(config.withCredentials).toBe(true);
    expect(config.headers.get("X-Request-ID")).toBeTruthy();
    if (["/auth/login","/auth/refresh","/auth/logout"].includes(url))
      expect(config.headers.get("X-CSRF-Protection")).toBe("1");
    const data = url === "/auth/me" ? who : { access_token: ++refreshCount === 1 ? first : second };
    return { data, headers:{}, status:200, statusText:"OK", config };
  };
  client.authClient.defaults.adapter = transport;
  Object.defineProperty(navigator, "locks", {configurable:true,value:{request:vi.fn(async (_key, fn) => fn())}});
  return { ...client, calls };
}
const denied: AxiosAdapter = async config => {
  throw new AxiosError("Unauthorized", undefined, config, undefined, { data:{}, status:401, statusText:"", headers:{}, config });
};

it("restores once, checks the user, and keeps credentials out of persistent storage", async () => {
  const { auth, calls } = await setup();
  expect(auth.snapshot().pending).toBe(true);
  await Promise.all([auth.initialize(),auth.initialize()]);
  expect(calls).toEqual(["/auth/refresh","/auth/me"]);
  expect(auth.snapshot().user).toEqual(who);
  await auth.logout();
  expect(calls.at(-1)).toBe("/auth/logout");
  expect(auth.snapshot().user).toBeNull();
  expect(JSON.stringify(localStorage) + JSON.stringify(sessionStorage)).not.toContain(first);
});

it("uses the user returned with the refreshed token instead of a separate /auth/me request", async () => {
  const { auth, authClient } = await setup();
  const calls: string[] = [];
  authClient.defaults.adapter = async config => {
    calls.push(config.url!);
    return { data: { access_token: first, user: who }, headers: {}, status: 200, statusText: "OK", config };
  };
  await auth.initialize();
  expect(calls).toEqual(["/auth/refresh"]);
  expect(auth.snapshot()).toMatchObject({ pending: false, user: who, error: "" });
});

it("serializes parallel 401 responses and retries each protected request once", async () => {
  const { auth, apiClient, calls } = await setup();
  await auth.initialize();
  apiClient.defaults.adapter = async config => config.headers.get("Authorization") === "Bearer " + first ?
    denied(config) : { data:"ok",status:200,statusText:"",headers:{},config };
  const results = await Promise.all([apiClient.get("/projects"),apiClient.get("/projects")]);
  expect(results.map(r => r.data)).toEqual(["ok","ok"]);
  expect(calls.filter(s => s === "/auth/refresh")).toHaveLength(2);
  expect(navigator.locks.request).toHaveBeenCalledTimes(2);
});

it("stops after a retried request is rejected", async () => {
  const { auth, apiClient, calls } = await setup();
  await auth.initialize();
  apiClient.defaults.adapter = denied;
  await expect(apiClient.get("/projects")).rejects.toThrow();
  expect(calls.filter(s => s === "/auth/refresh")).toHaveLength(2);
  expect(auth.snapshot().user).toBeNull();
});

it("clears a failed refresh and prevents a further rotation after reload", async () => {
  const { auth, authClient, apiClient } = await setup();
  await auth.initialize();
  apiClient.defaults.adapter = denied;
  authClient.defaults.adapter = vi.fn(denied);
  await expect(apiClient.get("/projects")).rejects.toThrow();
  expect(auth.snapshot().user).toBeNull();
  await expect(apiClient.get("/projects")).rejects.toThrow();
  expect(authClient.defaults.adapter).toHaveBeenCalledTimes(1);
  vi.resetModules();
  const fresh = await import("./api-client");
  fresh.authClient.defaults.adapter = vi.fn(denied);
  await fresh.auth.initialize();
  expect(fresh.authClient.defaults.adapter).not.toHaveBeenCalled();
});

it("fails closed without cross-tab locking and rejects external redirect destinations", async () => {
  const { auth, calls } = await setup();
  Object.defineProperty(navigator,"locks",{ configurable:true,value:undefined });
  await auth.initialize();
  expect(calls).toEqual([]);
  expect(auth.snapshot().error).toMatch(/Web Locks/);
  for (const from of ["https://elsewhere.example","//elsewhere.example","/dashboard/../login"])
    expect(destination({ from })).toBe("/dashboard");
});

it("reports unconfirmed server logout and reacts to other tabs signing out", async () => {
  const { auth, authClient } = await setup();
  await auth.initialize();
  localStorage.setItem("devtrace.session-change","out.some-change");
  window.dispatchEvent(new StorageEvent("storage",{key:"devtrace.session-change"}));
  expect(auth.snapshot().user).toBeNull();
  await auth.login({ email:"sam@example.org",password:"a-test-password" });
  authClient.defaults.adapter = denied;
  await auth.logout();
  expect(auth.snapshot().error).toMatch(/could not be confirmed/);
});
