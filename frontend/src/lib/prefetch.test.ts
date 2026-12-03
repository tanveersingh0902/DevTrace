import { clearPrefetch, first, prefetch } from "./prefetch";

afterEach(() => { clearPrefetch(); vi.useRealTimers(); });

it("hands a prefetched response to its first consumer only", async () => {
  const early = vi.fn(async () => ({ data: "early" }));
  const fresh = vi.fn(async () => ({ data: "fresh" }));
  prefetch("k", early);
  prefetch("k", early);
  expect(early).toHaveBeenCalledTimes(1);
  expect((await first("k", fresh)).data).toBe("early");
  expect((await first("k", fresh)).data).toBe("fresh");
});

it("falls back to a new request when the prefetch failed, went stale or the session was cleared", async () => {
  const fresh = vi.fn(async () => ({ data: "fresh" }));
  prefetch("failed", async () => { throw new Error("offline"); });
  expect((await first("failed", fresh)).data).toBe("fresh");

  vi.useFakeTimers();
  prefetch("stale", async () => ({ data: "old" }));
  vi.advanceTimersByTime(6000);
  expect((await first("stale", fresh)).data).toBe("fresh");

  prefetch("other-user", async () => ({ data: "previous session" }));
  clearPrefetch();
  expect((await first("other-user", fresh)).data).toBe("fresh");
});
