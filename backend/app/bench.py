"""Reproducible analysis pipeline benchmark: python -m app.bench --files 2000 [--files 5000].

Generates a deterministic synthetic repository (TypeScript and Python modules with imports
and calls), then times each stage in-process: structural extraction, import resolution,
graph build + metrics, flow extraction + resolution. Nothing from a real repository is read
or executed. Results are JSON so runs can be compared across commits.
"""
import argparse
import json
import platform
import random
import time

import psutil

from app.analysis.engine import discover, extract
from app.dependencies.graph import GraphLimits, build_graph, compute_metrics
from app.dependencies.resolver import resolve_structural_entries
from app.flows.engine import extract_file, resolve


def synthetic(files: int, seed: int = 9) -> dict[str, bytes]:
    rng = random.Random(seed)
    out = {}
    half = files // 2
    for i in range(half):
        deps = sorted({rng.randrange(half) for _ in range(3)} - {i})
        lines = [f'import {{ f{d} }} from "../m{d // 50}/f{d}";' for d in deps]
        lines += [f"export function f{i}(x: number): number {{"]
        lines += [f"  const v{k} = f{d}(x + {k});" for k, d in enumerate(deps)]
        lines += ["  return x * 2;", "}",
                  f"export class C{i} {{ run() {{ return this.step(); }} step() {{ return f{i}(1); }} }}"]
        lines += [f"export const K{i}_{k} = {k};" for k in range(20)]
        out[f"web/m{i // 50}/f{i}.ts"] = "\n".join(lines).encode()
    for i in range(files - half):
        deps = sorted({rng.randrange(files - half) for _ in range(3)} - {i})
        lines = [f"from pkg.p{d // 50}.g{d} import g{d}" for d in deps] + ["import os", ""]
        lines += [f"def g{i}(x):"] + [f"    y{k} = g{d}(x + {k})" for k, d in enumerate(deps)] + ["    return x", ""]
        lines += [f"class D{i}:", "    def run(self):", "        return self.step()", "",
                  "    def step(self):", f"        return g{i}(1)", ""]
        lines += [f"K{i}_{k} = {k}" for k in range(20)]
        out[f"src/pkg/p{i // 50}/g{i}.py"] = "\n".join(lines).encode()
        out.setdefault(f"src/pkg/p{i // 50}/__init__.py", b"")
    out["src/pkg/__init__.py"] = b""
    return out


def run(files: int) -> dict:
    sources = synthetic(files)
    timings, counts = {}, {}

    def stage(name, fn):
        start = time.perf_counter()
        value = fn()
        timings[name] = round(time.perf_counter() - start, 3)
        return value

    def structural():
        parsed = {}
        for path, body in sorted(sources.items()):
            language, status = discover(path, True)
            rows, status = extract(path, language, body, 1_000_000)
            for ordinal, row in enumerate(rows):
                row.update(path=path, ordinal=ordinal)
            parsed[path] = (language, status, rows, body)
        return parsed

    parsed = stage("structural_extract", structural)
    entries = [row for value in parsed.values() for row in value[2]]
    paths = frozenset(parsed)
    counts.update(files=len(parsed), bytes=sum(map(len, sources.values())), records=len(entries))
    relationships, _ = stage("resolve_imports", lambda: resolve_structural_entries(entries, paths))
    counts["relationships"] = len(relationships)
    metadata = {p: {"language": v[0]} for p, v in parsed.items()}
    limits = GraphLimits(max_nodes=200_000, max_edges=1_000_000)
    graph = stage("graph_build", lambda: build_graph(relationships, entries, paths, file_metadata=metadata, limits=limits))
    counts.update(graph_nodes=graph.node_count, graph_edges=graph.edge_count)
    stage("graph_metrics", lambda: compute_metrics(graph.graph))
    flows = stage("flow_extract", lambda: {p: extract_file(p, v[0], v[3], v[2], 1_000_000) for p, v in parsed.items()})
    nodes, edges = stage("flow_resolve", lambda: resolve(flows, None, inventory=paths, version="flow-2"))
    counts.update(flow_nodes=len(nodes), flow_edges=len(edges),
                  flow_resolved=sum(e["resolution"] == "resolved" for e in edges))
    memory = psutil.Process().memory_info()
    peak = getattr(memory, "peak_wset", memory.rss)  # peak working set on Windows, current RSS elsewhere
    timings["total"] = round(sum(timings.values()), 3)
    return dict(files=files, counts=counts, seconds=timings, process_peak_mb=round(peak / 2**20, 1),
                files_per_second=round(len(parsed) / timings["total"], 1))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--files", type=int, action="append", help="synthetic file count (repeatable)")
    args = parser.parse_args()
    results = [run(n) for n in (args.files or [500, 2000])]
    print(json.dumps(dict(python=platform.python_version(), machine=platform.machine(),
                          system=platform.system(), results=results), indent=2))


if __name__ == "__main__":
    main()
