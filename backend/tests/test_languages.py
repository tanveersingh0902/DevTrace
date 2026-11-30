"""Phase 9.1/9.2 language adapters: Python structure, imports, graph, static calls and routes."""
from pathlib import Path
from uuid import UUID

import pytest
from sqlalchemy import select

from app.analysis.engine import discover, extract
from app.dependencies.processor import resolution_quality
from app.dependencies.resolver import ResolverContext, resolve_python_import, resolve_python_module, resolve_structural_entries
from app.flows.engine import extract_file, resolve
from app.models.flow import FlowEdge, FlowNode
from app.models.graph import GraphNode
from test_jobs import archive, env  # noqa: F401  (pytest fixture)

FIXTURE = Path(__file__).parent / "fixtures" / "python_project"
JS_FLOW = Path(__file__).parent / "fixtures" / "execution_flow"


def analyse(root, version="structural-2"):
    files = {}
    for p in sorted(root.rglob("*")):
        if not p.is_file():
            continue
        rel = p.relative_to(root).as_posix()
        language, status = discover(rel, True, version)
        if status != "parsed":
            continue
        body = p.read_bytes()
        rows, status = extract(rel, language, body, 100_000)
        for ordinal, row in enumerate(rows):
            row.update(path=rel, ordinal=ordinal)
        files[rel] = dict(language=language, status=status, rows=rows, body=body)
    return files


def flows(files, version="flow-2"):
    extracted = {p: extract_file(p, f["language"], f["body"], f["rows"], 100_000)
                 for p, f in files.items() if f["status"] == "parsed"}
    return resolve(extracted, None, inventory=frozenset(files), version=version)


@pytest.fixture(scope="module")
def project():
    return analyse(FIXTURE)


def test_language_profiles_keep_old_runs_reproducible():
    assert discover("pkg/a.py", True, "structural-1") == (None, "unsupported")
    assert discover("pkg/a.py", True) == ("python", "parsed")
    assert discover("pkg/a.pyi", False) == ("python", "oversized")
    assert discover(".venv/lib/x.py", True) == ("python", "ignored")
    assert discover("src/__pycache__/x.py", True)[1] == "ignored"
    assert discover("src/app.ts", True, "structural-1") == discover("src/app.ts", True) == ("typescript", "parsed")


def test_python_structure(project):
    assert project["scripts/broken.py"]["status"] == "partial"
    rows = project["src/shop/services.py"]["rows"]
    symbols = {r["qualified_name"]: r["kind"] for r in rows if r["category"] == "symbol"}
    assert symbols == {"load": "function", "price": "function", "Checkout": "class", "Checkout.TAX": "variable",
                       "Checkout.__init__": "method", "Checkout.total": "method", "Checkout.subtotal": "method",
                       "checkout": "function"}
    assert len({r["stable_id"] for r in rows if r["category"] == "symbol"}) == 8
    imports = {(r["specifier"], r["name"], r["kind"]) for r in rows if r["category"] == "import"}
    assert imports == {("functools", "functools", "namespace"), ("typing", "TYPE_CHECKING", "named"),
                       (".models", "Cart", "type_only")}
    stub = [r for r in project["src/shop/stubs.pyi"]["rows"] if r["category"] == "symbol"]
    assert [s["name"] for s in stub] == ["price"]
    dynamic = {(r["specifier"], r["name"]) for r in project["src/shop/dynamic.py"]["rows"] if r["category"] == "import"}
    assert ("os.path", "*") in dynamic and ("importlib", "importlib") in dynamic
    module = project["src/shop/api.py"]["rows"][0]
    assert (module["category"], module["kind"]) == ("module", "python")


CASES = [
    # (files, specifier, name, source, kind, confidence, resolved)
    ({"src/pkg/__init__.py", "src/pkg/a.py"}, "pkg.a", None, "scripts/x.py", "resolved", "high", "src/pkg/a.py"),
    ({"pkg/__init__.py", "pkg/a.py", "pkg/a/__init__.py"}, "pkg.a", None, "x.py", "resolved", "high", "pkg/a/__init__.py"),
    ({"backend/app/__init__.py", "backend/app/core.py"}, "app.core", None, "backend/app/main.py",
     "resolved", "medium", "backend/app/core.py"),
    ({"one/app/core.py", "two/app/core.py"}, "app.core", None, "three/x.py", "ambiguous", "low", None),
    ({"one/app/core.py", "two/app/core.py"}, "app.core", None, "two/app/x.py", "resolved", "medium", "two/app/core.py"),
    ({"pkg/__init__.py"}, "..x", None, "pkg/a.py", "unresolved", "none", None),
    ({"pkg/__init__.py", "pkg/sub/__init__.py", "pkg/b.py"}, "..b", None, "pkg/sub/a.py", "resolved", "high", "pkg/b.py"),
    ({"pkg/__init__.py", "pkg/util.py"}, ".", "util", "pkg/a.py", "resolved", "high", "pkg/util.py"),
    ({"pkg/__init__.py", "pkg/util.py"}, ".", "helper", "pkg/a.py", "resolved", "high", "pkg/__init__.py"),
    ({"ns/util.py"}, ".", None, "ns/a.py", "unresolved", "none", None),
    ({"pkg/__init__.py"}, "pkg.missing", None, "x.py", "unresolved", "none", None),
    (set(), "json.decoder", None, "x.py", "external", "high", None),
    (set(), "requests", None, "x.py", "external", "medium", None),
    (set(), "a..b", None, "x.py", "unresolved", "none", None),
]


@pytest.mark.parametrize("files,specifier,name,source,kind,confidence,resolved", CASES)
def test_python_resolution(files, specifier, name, source, kind, confidence, resolved):
    ctx = ResolverContext(frozenset(files | {source}))
    result = resolve_python_import(specifier, name, source, ctx) if name else resolve_python_module(specifier, source, ctx)
    assert (result.kind.value, result.confidence.value, result.resolved_path) == (kind, confidence, resolved), result.evidence
    if kind == "ambiguous":
        assert set(result.candidates) == {"one/app/core.py", "two/app/core.py"}


def test_python_graph_relationships_are_never_fabricated(project):
    entries = [r for f in project.values() for r in f["rows"]]
    rels, diagnostics = resolve_structural_entries(entries, frozenset(project))
    imports = {(r.source_path, r.specifier, r.original_name): r for r in rels if r.relationship_type.value == "import"}
    assert imports[("scripts/run.py", "shop", "checkout")].target_path == "src/shop/__init__.py"
    assert imports[("scripts/run.py", "shop.missing", "*")].resolution.value == "unresolved"
    assert imports[("scripts/run.py", "requests", "*")].external_package == "requests"
    assert imports[("src/shop/services.py", ".models", "Cart")].is_type_only
    assert imports[("src/shop/api.py", ".", "services")].target_path == "src/shop/services.py"
    assert any(d["kind"] == "unresolved_reference" and d["specifier"] == "shop.missing" for d in diagnostics)
    quality = resolution_quality(rels, {p: {"language": f["language"]} for p, f in project.items()})
    python = quality["by_language"]["python"]
    assert python["total"] == sum(python["resolution"].values()) and python["resolution"]["unresolved"] == 1
    assert quality["cross_language_boundaries"] == []


def test_python_static_calls_and_routes(project):
    nodes, edges = flows(project)
    found = {(nodes[e["source"]]["label"], e["expression"]): e for e in edges}

    def target(source, expression):
        edge = found[(source, expression)]
        return (nodes[edge["target"]]["label"] if edge["target"] else None), edge["resolution"], edge["confidence"]

    assert target('if __name__ == "__main__"', "checkout") == ("checkout", "resolved", "high")
    assert "re-exported via" in found[('if __name__ == "__main__"', "checkout")]["evidence"]
    assert target("get_item", "services.load") == ("load", "resolved", "high")
    assert target("Checkout.total", "self.subtotal") == ("Checkout.subtotal", "resolved", "medium")
    assert target("Checkout.subtotal", "price") == ("price", "resolved", "medium")  # lru_cache wrapper
    assert target("checkout", "Checkout") == ("Checkout.__init__", "resolved", "medium")
    assert target("index", "render") == ("render", "resolved", "high")
    for expression in ("handler", "join"):  # star import makes free names unknowable
        assert target("run", expression)[0] is None
    assert target("run", 'getattr(module, "go")') == (None, "dynamic", "none")
    routes = {n["label"]: n for n in nodes.values() if n["kind"] == "route"}
    assert set(routes) == {"GET /items/{item_id}", "GET|HEAD /health", "GET|POST /", "ANY home/"}
    assert {routes[k]["framework"] for k in routes} == {"fastapi", "flask", "django"}
    handled = {nodes[e["source"]]["label"]: nodes[e["target"]]["label"] for e in edges if e["kind"] == "route"}
    assert handled == {"GET /items/{item_id}": "get_item", "GET|HEAD /health": "health",
                       "GET|POST /": "index", "ANY home/": "home"}
    assert all(nodes[n]["entry"] for n in nodes if nodes[n]["label"] in {"get_item", "home", "index"})


def test_flow_versions_are_identical_for_javascript():
    files = analyse(JS_FLOW, "structural-1")
    assert flows(files, "flow-1") == flows(files, "flow-2")


@pytest.mark.postgres
def test_python_pipeline_through_workers(env):  # noqa: F811
    entries = [(p.relative_to(FIXTURE).as_posix(), p.read_bytes()) for p in sorted(FIXTURE.rglob("*")) if p.is_file()]
    item = env.repository()
    imported = env.submit(item, {"upload_id": env.upload(item, archive(entries))})
    worker = env.worker()
    assert worker.run(drain=True) == 1
    member, viewer = env.headers["MEMBER"], env.headers["VIEWER"]
    runs = env.project + "/analysis-runs"
    run = env.api.post(runs, json={"snapshot_id": env.job(imported["id"])["snapshot_id"]},
                       headers=member | {"Idempotency-Key": "py"}).json()
    assert worker.run(drain=True) == 1
    summary = env.api.get(f"{runs}/{run['id']}", headers=viewer).json()
    assert summary["status"] == "completed" and summary["analyzer_version"] == "structural-2"
    assert summary["counts"]["files"] == len(entries)
    assert env.api.post(f"{runs}/{run['id']}/graph", headers=member).status_code == 202
    assert worker.run(drain=True) == 1
    assert env.api.post(f"{runs}/{run['id']}/flow", headers=member | {"Idempotency-Key": "pyflow"}).status_code == 202
    assert worker.run(drain=True) == 1
    graph = env.api.get(f"{runs}/{run['id']}/graph/summary", headers=viewer)
    assert graph.status_code == 200, graph.text
    assert graph.json()["version"] == "depgraph-2"
    quality = graph.json()["metrics"]["resolution_quality"]["by_language"]
    assert set(quality) == {"python"} and quality["python"]["resolution"]["resolved"] >= 4
    with env.sessions() as db:
        languages = set(db.scalars(select(GraphNode.language).where(GraphNode.kind == "file")))
        assert {"python", "typescript"} <= languages
        routes = set(db.scalars(select(FlowNode.detail["label"].astext).where(FlowNode.kind == "route")))
        assert routes == {"GET /items/{item_id}", "GET|HEAD /health", "GET|POST /", "ANY home/"}
        resolved = db.scalars(select(FlowEdge).where(FlowEdge.kind == "route", FlowEdge.target.is_not(None))).all()
        assert len(resolved) == 4
    flow_status = env.api.get(f"{runs}/{run['id']}/flow/status", headers=viewer).json()
    assert flow_status["status"] == "completed" and flow_status["version"] == "flow-2"
    _ = UUID(run["id"])
