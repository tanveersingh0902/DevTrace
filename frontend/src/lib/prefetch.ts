/**
 * Start explorer requests in parallel with the project request on a deep link, then hand each response to its
 * first consumer. Same endpoints, same bearer token and same authorization as an ordinary load; a prefetched
 * response is used at most once and only while fresh, and a failed or stale prefetch falls back to a new request.
 */
const TTL_MS = 5000;
const early = new Map<string, { at: number; promise: Promise<{ data: unknown } | undefined> }>();

export function prefetch<T>(key: string, load: () => Promise<{ data: T } | undefined>) {
  const entry = early.get(key);
  if (entry && Date.now() - entry.at < TTL_MS) return entry.promise as Promise<{ data: T } | undefined>;
  const promise = load().catch(() => undefined);
  early.set(key, { at: Date.now(), promise });
  return promise;
}

export async function first<T>(key: string, load: () => Promise<{ data: T }>): Promise<{ data: T }> {
  const entry = early.get(key);
  early.delete(key);
  const ready = entry && Date.now() - entry.at < TTL_MS ? (await entry.promise) as { data: T } | undefined : undefined;
  return ready ?? load();
}

/** Drop unconsumed prefetches (sign-out, tests). */
export function clearPrefetch() {
  early.clear();
}
