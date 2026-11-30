import type { GraphEdge, GraphNode } from "../../lib/contracts";
import { encodePath, projectionParams } from "./api";
import { displayLine, safeText } from "./labels";
import { layoutGraph, parallelIndex, topologyKey } from "./layout";
import { readQuery } from "./Workspace";

const node = (id: string): GraphNode => ({ id, kind: "file", path: id, label: id, name: null, qualified_name: null,
  symbol_kind: null, language: null, fan_in: 0, fan_out: 0, metadata: null });
const edge = (id: string, source: string, target: string) => ({ id, source, target }) as GraphEdge;

it("clamps every projection request to the server caps", () => {
  const params = projectionParams({ center: "x", depth: 50, direction: "in", kinds: ["file"], edgeKinds: ["import"],
    excludeTypeOnly: true, maxNodes: 10_000, maxEdges: 99_999 });
  expect(params).toEqual({ center_node_id: "x", depth: 10, direction: "in", kind: ["file"], edge_kind: ["import"],
    exclude_type_only: true, max_nodes: 500, max_edges: 2000 });
  const overview = projectionParams({ depth: 4, direction: "out", kinds: [], edgeKinds: ["import", "re_export", "export",
    "dependency", "containment"], excludeTypeOnly: false, maxNodes: 0, maxEdges: -5 });
  expect(overview).toEqual({ center_node_id: undefined, depth: undefined, direction: undefined, kind: undefined,
    edge_kind: undefined, exclude_type_only: undefined, max_nodes: 1, max_edges: 1 });
});

it("parses deep links defensively", () => {
  const query = readQuery(new URLSearchParams("center=abc&depth=99&dir=sideways&kinds=file,bogus,symbol&edges=nope&n=9000&e=0&types=hide"));
  expect(query).toEqual({ center: "abc", depth: 10, direction: "both", kinds: ["file", "symbol"],
    edgeKinds: ["import", "re_export", "export", "dependency", "containment"], excludeTypeOnly: true, maxNodes: 500, maxEdges: 500 });
  expect(readQuery(new URLSearchParams("")).kinds).toEqual(["file", "external", "unresolved"]);
  expect(readQuery(new URLSearchParams("center=" + "x".repeat(200))).center).toBeUndefined();
});

it("keeps parallel and antiparallel edges distinct with multiplicity", () => {
  const index = parallelIndex([edge("1", "a", "b"), edge("2", "a", "b"), edge("3", "b", "a"), edge("4", "a", "c")]);
  expect(index.get("1")).toEqual({ index: 0, count: 3, sign: 1, multiplicity: 2 });
  expect(index.get("2")).toEqual({ index: 1, count: 3, sign: 1, multiplicity: 2 });
  expect(index.get("3")).toEqual({ index: 2, count: 3, sign: -1, multiplicity: 1 });
  expect(index.get("4")).toEqual({ index: 0, count: 1, sign: 1, multiplicity: 1 });
});

it("lays out every node and keys layout on topology only", () => {
  const nodes = [node("a"), node("b"), node("c")];
  const edges = [edge("1", "a", "b"), edge("2", "a", "b"), edge("3", "b", "c"), edge("4", "c", "c"), edge("5", "a", "zzz")];
  const positions = layoutGraph(nodes, edges, "LR");
  expect([...positions.keys()]).toEqual(["a", "b", "c"]);
  expect(positions.get("a")!.x).toBeLessThan(positions.get("b")!.x);
  expect(positions.get("b")!.x).toBeLessThan(positions.get("c")!.x);
  expect(topologyKey(nodes, edges, "LR")).toBe(topologyKey([...nodes], [...edges], "LR"));
  expect(topologyKey(nodes, edges, "LR")).not.toBe(topologyKey(nodes, edges, "TB"));
});

it("neutralizes control and bidi characters and bounds length", () => {
  expect(safeText("a‮b\u0000c⁦d")).toBe("a�b�c�d");
  expect(safeText("x".repeat(20), 10)).toBe("x".repeat(9) + "…");
  expect(safeText(null)).toBe("");
  expect([displayLine(0), displayLine(41), displayLine(-1), displayLine(null)]).toEqual([1, 42, null, null]);
  expect(encodePath("src/a b/c#d.ts")).toBe("src/a%20b/c%23d.ts");
});

it("keeps explorer deep links through sign-in but rejects unsafe destinations", async () => {
  const { destination } = await import("../auth/useAuth");
  const link = "/projects/p1/repositories/r1/runs/x1?center=abc&depth=2&kinds=file,module";
  expect(destination({ from: link })).toBe(link);
  expect(destination({ from: "/projects/p1/repositories/r1?tab=x" })).toBe("/projects/p1/repositories/r1");
  expect(destination({ from: "/projects/p1/repositories/r1/runs/x1?next=//evil.example" })).toBe("/dashboard");
  expect(destination({ from: "/projects/p1/repositories/r1/runs/x1?q=<script>" })).toBe("/dashboard");
  expect(destination({ from: "https://evil.example/projects/p1" })).toBe("/dashboard");
});

import { niceMax } from "./Analytics";

describe("analytics axis", () => {
  it("rounds the bar scale up to a readable 1/2/5 x 10^n bound", () => {
    expect([0, 3, 7, 12, 48, 51, 180, 2600].map(niceMax)).toEqual([1, 3, 10, 20, 50, 100, 200, 5000]);
  });
});
