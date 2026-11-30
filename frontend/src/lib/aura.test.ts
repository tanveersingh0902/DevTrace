import { confirm, confirmStore } from "./confirm";
import { absoluteTime, compactNumber, initials, relativeTime } from "./format";
import { matches } from "./hotkeys";
import { PREFIX, getPreference, isBoolean, resetPreferences, setPreference } from "./preferences";
import { nodeInsights, runFindings } from "../features/explorer/insights";
import type { CircularDependencyResponse, GraphNode, GraphSummary } from "./contracts";

describe("confirm()", () => {
  it("resolves with the user's answer and supersedes an older request", async () => {
    const first = confirm({ title: "First?", confirmLabel: "Yes" });
    const second = confirm({ title: "Second?", confirmLabel: "Delete", destructive: true });
    await expect(first).resolves.toBe(false);
    const pending = confirmStore.snapshot()!;
    expect(pending.title).toBe("Second?");
    confirmStore.settle(pending.id, true);
    await expect(second).resolves.toBe(true);
    expect(confirmStore.snapshot()).toBeUndefined();
  });
});

describe("preferences", () => {
  beforeEach(() => { localStorage.clear(); resetPreferences(); });
  it("persists under the devtrace.ui prefix and rejects malformed values", () => {
    setPreference("rail.collapsed", true);
    expect(localStorage.getItem(PREFIX + "rail.collapsed")).toBe("true");
    resetPreferences();
    expect(getPreference("rail.collapsed", false, isBoolean)).toBe(true);
    localStorage.setItem(PREFIX + "rail.collapsed", "\"yes\"");
    resetPreferences();
    expect(getPreference("rail.collapsed", false, isBoolean)).toBe(false);
  });
});

describe("hotkeys", () => {
  const key = (init: KeyboardEventInit) => new KeyboardEvent("keydown", init);
  it("matches modifiers exactly and treats shift as significant only for letters", () => {
    expect(matches(key({ key: "k", ctrlKey: true }), { key: "k", mod: true, handler: () => {} })).toBe(true);
    expect(matches(key({ key: "k" }), { key: "k", mod: true, handler: () => {} })).toBe(false);
    expect(matches(key({ key: "f", shiftKey: true }), { key: "f", handler: () => {} })).toBe(false);
    expect(matches(key({ key: "F", shiftKey: true }), { key: "f", shift: true, handler: () => {} })).toBe(true);
    expect(matches(key({ key: "?", shiftKey: true }), { key: "?", handler: () => {} })).toBe(true);
    expect(matches(key({ key: "[", altKey: true }), { key: "[", handler: () => {} })).toBe(false);
  });
});

describe("format", () => {
  it("formats relative and absolute times, numbers and initials", () => {
    const now = Date.parse("2026-11-30T12:00:00Z");
    expect(relativeTime("2026-11-30T11:59:50Z", now)).toBe("just now");
    expect(relativeTime("2026-11-30T09:00:00Z", now)).toMatch(/3 hours ago/);
    expect(relativeTime(null, now)).toBe("—");
    expect(absoluteTime(null)).toBe("—");
    expect(compactNumber(1234)).toBe((1234).toLocaleString());
    expect(initials("Sam Rivera")).toBe("SR");
    expect(initials("")).toBe("?");
  });
});

describe("derived insights", () => {
  const node = (id: string, over: Partial<GraphNode> = {}): GraphNode => ({ id, kind: "file", path: "src/" + id + ".ts", label: id + ".ts",
    name: null, qualified_name: null, symbol_kind: null, language: "typescript", fan_in: 0, fan_out: 0, metadata: null, ...over } as GraphNode);
  const summary = { node_count: 10, edge_count: 12, unresolved_count: 2, truncated: false, metrics: {
    avg_fan_in: 1, avg_fan_out: 1, max_fan_in: 9, max_fan_out: 4, value_edges: 6, type_only_edges: 6,
    coupling: { top_coupled_nodes: [{ node_id: "core", path: "src/core.ts", afferent_coupling: 9, efferent_coupling: 0, instability: 0 }] }
  } } as unknown as GraphSummary;
  const cycles = { count: 1, truncated: false, cycles: [{ size: 2, nodes: [{ node_id: "a", kind: "file", path: "src/a.ts", label: "a.ts" },
    { node_id: "b", kind: "file", path: "src/b.ts", label: "b.ts" }], edges: [] }] } as unknown as CircularDependencyResponse;

  it("explains a node with the numbers it is based on", () => {
    const list = nodeInsights(node("a", { fan_in: 9, fan_out: 1 }), summary, cycles);
    expect(list.map(item => item.id)).toEqual(["fan-in", "instability", "cycle"]);
    expect(list[0].detail).toContain("9.0× the run average of 1.00");
    expect(list[2].cycleIndex).toBe(0);
  });

  it("orders run findings by severity and only reports what the data shows", () => {
    const findings = runFindings(summary, cycles, { nodes: [node("x", { kind: "unresolved" })], edges: [], truncated: false });
    expect(findings.map(item => item.severity)).toEqual(["high", "medium", "info", "info"]);
    expect(findings[1].title).toBe("2 unresolved references");
    expect(findings.find(item => item.id === "type-only")?.title).toBe("50% type-only relationships");
    expect(runFindings(undefined, undefined, { nodes: [], edges: [] })).toEqual([]);
  });
});
