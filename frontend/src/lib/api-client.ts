import axios, { AxiosError, type InternalAxiosRequestConfig } from "axios";
import type { Credentials, Registration, User } from "./contracts";
import { errorCode, errorMessage } from "./errors";
import { clearPrefetch } from "./prefetch";

const options = {
  baseURL: (import.meta.env.VITE_API_BASE_URL ?? window.location.origin) + "/api/v1",
  timeout: 10_000,
  withCredentials: true,
  headers: { Accept: "application/json" }
};
export const authClient = axios.create(options);
export const apiClient = axios.create(options);
const csrf = { headers: { "X-CSRF-Protection": "1" } };
const markerKey = "devtrace.session-change";
const lockName = "devtrace.auth-cookie";
const listeners = new Set<() => void>();
type Snapshot = { pending: boolean; user: User | null; error: string };
let snapshot: Snapshot = { pending: true, user: null, error: "" };
let token: string | null = null;
let epoch = 0;
let initialized: Promise<void> | undefined;
let rotating: Promise<string> | undefined;
let marker: string | null = null;

function publish(state: Snapshot) {
  snapshot = state;
  listeners.forEach(listener => listener());
}

function clear(error = "") {
  epoch++;
  // Responses prefetched with the previous session's token must never reach the next one.
  clearPrefetch();
  token = null;
  publish({ pending: false, user: null, error });
}

// Only a random change notification and signed-out status cross tabs.
function signal(state: "in" | "out") {
  marker = state + "." + crypto.randomUUID();
  localStorage.setItem(markerKey, marker);
}

function checkMarker() {
  if (localStorage.getItem(markerKey) !== marker) {
    marker = localStorage.getItem(markerKey);
    clear();
  }
}
window.addEventListener("storage", event => {
  if (event.key === markerKey || event.key === null) checkMarker();
});
window.addEventListener("pageshow", checkMarker);

function locked<T>(work: () => Promise<T>): Promise<T> {
  if (!navigator.locks) return Promise.reject(new Error("coordination_unavailable"));
  return navigator.locks.request(lockName, work);
}

// Login and refresh return the signed-in user (Phase 14); older APIs omit it and /auth/me is used instead.
type Issued = { access_token: string; user?: User | null };
let refreshedUser: User | null = null;

function refresh(): Promise<string> {
  if (rotating) return rotating;
  const generation = epoch;
  rotating = locked(async () => {
    checkMarker();
    if (generation !== epoch || marker?.startsWith("out.")) throw new Error("session_changed");
    try {
      const { data } = await authClient.post<Issued>("/auth/refresh", null, csrf);
      if (generation !== epoch) throw new Error("session_changed");
      refreshedUser = data.user ?? null;
      return (token = data.access_token);
    } catch (error) {
      if (generation === epoch) {
        signal("out");
        clear(axios.isAxiosError(error) && error.response?.status === 401 ? "" :
          errorCode(error) === "csrf_failed" || (axios.isAxiosError(error) && !error.response) ? errorMessage(error) :
          "Session restoration failed. Sign in again.");
      }
      throw error;
    }
  }).finally(() => { rotating = undefined; });
  return rotating;
}

async function identify(access: string, generation: number, known?: User | null) {
  const data = known ?? (await authClient.get<User>("/auth/me", { headers: { Authorization: "Bearer " + access } })).data;
  checkMarker();
  if (generation !== epoch) throw new Error("session_changed");
  publish({ pending: false, user: data, error: "" });
}

export const auth = {
  subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
  snapshot: () => snapshot,
  initialize() {
    initialized ??= (async () => {
      const generation = epoch;
      try {
        marker = localStorage.getItem(markerKey);
        if (!navigator.locks) return clear("Open DevTrace in a secure browser with Web Locks to sign in.");
        if (marker?.startsWith("out.")) return clear();
        const access = await refresh();
        await identify(access, generation, refreshedUser);
      } catch {
        if (generation === epoch) clear("Session unavailable. Sign in again.");
      }
    })();
    return initialized;
  },
  register: (body: Registration) => authClient.post<User>("/auth/register", body),
  async login(body: Credentials) {
    await locked(async () => {
      checkMarker();
      const { data } = await authClient.post<Issued>("/auth/login", body, csrf);
      clear();
      signal("in");
      token = data.access_token;
      try { await identify(data.access_token, epoch, data.user); }
      catch (error) { clear(errorMessage(error)); throw error; }
    });
  },
  async logout() {
    const previous = marker;
    clear();
    try {
      await locked(async () => {
        if (localStorage.getItem(markerKey) !== previous) return;
        signal("out");
        await authClient.post("/auth/logout", null, csrf);
      });
    } catch {
      clear("Signed out of this browser. Server revocation could not be confirmed.");
    }
  }
};

type Attempt = InternalAxiosRequestConfig & { generation?: number; retried?: boolean };
for (const client of [authClient, apiClient]) {
  client.interceptors.request.use(config => {
    config.headers.set("X-Request-ID", crypto.randomUUID());
    return config;
  });
}

apiClient.interceptors.request.use((config: Attempt) => {
  checkMarker();
  if (!token || (config.generation !== undefined && config.generation !== epoch)) throw new Error("session_changed");
  config.generation = epoch;
  config.headers.set("Authorization", "Bearer " + token);
  return config;
});

apiClient.interceptors.response.use(response => {
  checkMarker();
  if ((response.config as Attempt).generation !== epoch) throw new Error("session_changed");
  return response;
}, async (error: AxiosError) => {
  const request = error.config as Attempt | undefined;
  checkMarker();
  if (error.response?.status !== 401 || !request || request.generation !== epoch || !token) throw error;
  if (request.retried) {
    clear("Session expired. Sign in again.");
    throw error;
  }
  request.retried = true;
  if (request.headers.get("Authorization") === "Bearer " + token) await refresh();
  return apiClient.request(request);
});
