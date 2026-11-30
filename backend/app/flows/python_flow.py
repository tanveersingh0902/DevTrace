"""Static Python call-site extraction with conservative LEGB binding (Phase 9.1).

Nothing is imported or executed. Any name that could be rebound, shadowed, star-imported or
dispatched at runtime resolves to unknown/ambiguous/dynamic rather than a guessed target.
"""
from collections import defaultdict

from tree_sitter import Language, Parser

from app.analysis.engine import GRAMMARS, label, location
from app.workers.errors import WorkerError

HTTP_VERBS = {"get", "post", "put", "delete", "patch", "options", "head", "trace"}
# Framework constructors whose instances register routes, keyed by import source.
ROUTERS = {"fastapi": {"FastAPI", "APIRouter"}, "flask": {"Flask", "Blueprint"}}
DJANGO_URLS = {("django.urls", "path"), ("django.urls", "re_path"), ("django.conf.urls", "url")}


def _join(module, name):
    return module + name if module.endswith(".") else f"{module}.{name}"


def _string(node):
    """Plain string literal value, or None for f-strings, concatenations and other expressions."""
    if node is None or node.type != "string":
        return None
    if any(c.type == "interpolation" for c in node.named_children):
        return None
    content = [c for c in node.named_children if c.type == "string_content"]
    return label(content[0]) if len(content) == 1 else "" if not content else None


def extract_python_file(path, body, entries, budget, identity):
    root = Parser(Language(GRAMMARS["python"]())).parse(body).root_node
    symbols = {(r["start_byte"], r["end_byte"]): r for r in entries if r["category"] == "symbol"}
    imports = {(r["start_byte"], r["end_byte"]): r for r in entries if r["category"] == "import"}
    module = identity(path, "module")
    nodes = {module: dict(id=module, label=path, path=path, kind="module", **location(root))}
    scopes, parents, kinds = [], [], []
    calls, decorators = [], []
    methods = defaultdict(list)        # (class sid, name) -> method sids
    decorated = {}                     # function sid -> decorator source text
    invalid = defaultdict(set)         # scope -> names declared global/nonlocal/deleted
    exports = defaultdict(list)

    def open_scope(parent, kind):
        scopes.append({})
        parents.append(parent)
        kinds.append(kind)
        return len(scopes) - 1

    def bind(scope, name, value):
        scopes[scope].setdefault(name, []).append(value)

    def bind_targets(scope, target):
        """Every identifier in an assignment/loop/with target becomes an unknown binding."""
        pending = [target]
        while pending:
            node = pending.pop()
            if node is None:
                continue
            if node.type == "identifier":
                bind(scope, label(node), ("unknown",))
            elif node.type in {"pattern_list", "tuple_pattern", "list_pattern", "list_splat_pattern",
                               "expression_list", "tuple", "list", "parenthesized_expression", "as_pattern_target"}:
                pending.extend(node.named_children)

    open_scope(None, "module")
    stack = [(root, 0, module, None)]
    while stack:
        node, scope, caller, owner = stack.pop()
        typ = node.type
        field = node.child_by_field_name
        child_scope, child_caller, child_owner = scope, caller, owner
        if typ in {"function_definition", "class_definition"}:
            symbol = symbols.get((node.start_byte, node.end_byte))
            name = label(field("name"))
            if symbol is None:
                bind(scope, name, ("unknown",))
            else:
                sid = symbol["stable_id"]
                nodes[sid] = dict(id=sid, label=symbol["qualified_name"], path=path, kind=symbol["kind"], **location(node))
                if node.parent.type == "decorated_definition":
                    texts = [label(d)[:160] for d in node.parent.named_children if d.type == "decorator"]
                    decorated[sid] = ", ".join(texts)
                    decorators.extend((d, scope, sid) for d in node.parent.named_children if d.type == "decorator")
                bind(scope, name, ("symbol", sid))
                if scope == 0:
                    exports[name].append(("symbol", sid))
                if typ == "class_definition":
                    child_owner = sid
                elif kinds[scope] == "class" and owner:
                    methods[(owner, name)].append(sid)
                child_caller = sid if typ == "function_definition" else caller
            child_scope = open_scope(scope, "class" if typ == "class_definition" else "function")
            if typ == "function_definition":
                params = field("parameters")
                for param in params.named_children if params else []:
                    ident = param if param.type == "identifier" else (
                        param.child_by_field_name("name") or next(
                            (c for c in param.named_children if c.type == "identifier"), None))
                    if ident is not None and ident.type == "identifier":
                        bind(child_scope, label(ident), ("unknown",))
            # Decorators and default values evaluate in the enclosing scope, not the new one.
            for child in reversed(node.children):
                if child.is_named:
                    inner = child in (field("body"),)
                    stack.append((child, child_scope if inner else scope,
                                   child_caller if inner else caller, child_owner if inner else owner))
            continue
        if typ == "lambda":
            callback = identity(path, "callback", node.start_byte, node.end_byte)
            nodes[callback] = dict(id=callback, label=f"lambda at line {node.start_point.row + 1}",
                                   path=path, kind="callback", **location(node))
            child_scope, child_caller = open_scope(scope, "function"), callback
            params = field("parameters")
            for param in params.named_children if params else []:
                bind_targets(child_scope, param if param.type == "identifier" else param.child_by_field_name("name"))
        # A one-word dotted_name shares its span with its identifier child; bind exactly once.
        record = imports.get((node.start_byte, node.end_byte)) if typ in {
            "dotted_name", "aliased_import", "wildcard_import"} else None
        if record and record["name"] and record["name"] != "*":
            if record["kind"] == "type_only":
                bind(scope, record["name"], ("unknown",))
            elif record["kind"] == "namespace":
                aliased = typ == "aliased_import"
                bind(scope, record["name"], ("module", record["specifier"] if aliased else record["name"]))
            else:
                bind(scope, record["name"], ("import", record["specifier"], record["original"]))
                if scope == 0:  # module-level names are importable: `from .impl import f` re-exports f
                    exports[record["name"]].append(("import", record["specifier"], record["original"]))
        elif record and record["name"] == "*":
            invalid[scope].add(None)  # star import: any free name could come from it
        if typ == "if_statement" and scope == 0:
            condition = field("condition")
            if condition is not None and label(condition).replace("'", '"') in {
                    '__name__ == "__main__"', '"__main__" == __name__'}:
                main = identity(path, "main", node.start_byte)
                nodes[main] = dict(id=main, label='if __name__ == "__main__"', path=path, kind="callback",
                                   entry=True, **location(node))
                consequence = field("consequence")
                for child in reversed(node.children):
                    if child.is_named:
                        stack.append((child, scope, main if child == consequence else caller, owner))
                continue
        if typ in {"assignment", "augmented_assignment"}:
            target, value = field("left"), field("right")
            if typ == "augmented_assignment" or target is None or target.type != "identifier":
                bind_targets(scope, target)
            elif value is not None and value.type == "call" and (fn := value.child_by_field_name("function")) is not None \
                    and fn.type in {"identifier", "attribute"}:
                bind(scope, label(target), ("factory", fn, scope))
            else:
                bind(scope, label(target), ("unknown",))
        elif typ in {"for_statement", "for_in_clause"}:
            bind_targets(scope, field("left"))
        elif typ == "as_pattern":
            bind_targets(scope, field("alias"))
        elif typ == "named_expression":
            bind_targets(scope, field("name"))
        elif typ in {"global_statement", "nonlocal_statement"}:
            invalid[scope].update(label(c) for c in node.named_children if c.type == "identifier")
        elif typ == "delete_statement":
            invalid[0].update(label(c) for c in node.named_children if c.type == "identifier")
        elif typ == "call":
            calls.append((node, scope, caller, owner))
        if len(calls) + len(nodes) > budget:
            raise WorkerError("flow_record_limit")
        stack.extend((c, child_scope, child_caller, child_owner) for c in reversed(node.named_children))

    def lookup(name, scope):
        start = scope
        while scope is not None:
            # Class bodies are not enclosing scopes for the functions defined inside them.
            if kinds[scope] != "class" or scope == start:
                if name in invalid[scope] or None in invalid[scope]:
                    return ("unknown",)
                matches = scopes[scope].get(name)
                if matches:
                    return ("ambiguous",) if len(matches) > 1 else matches[0]
            scope = parents[scope]
        return ("unknown",)

    def resolve_module(binding, attributes):
        """`pkg.sub.fn` through an import binding -> ('import', 'pkg.sub', 'fn')."""
        if binding[0] == "module":
            module = binding[1]
        elif binding[0] == "import":
            module = _join(binding[1], binding[2])  # `from . import util` -> '.util'
        else:
            return None
        for part in attributes[:-1]:
            module = _join(module, part)
        return ("import", module, attributes[-1])

    def chain(node):
        """`a.b.c` -> ['a', 'b', 'c'] for plain identifier/attribute chains only."""
        parts = []
        while node is not None and node.type == "attribute":
            parts.append(label(node.child_by_field_name("attribute")))
            node = node.child_by_field_name("object")
        if node is None or node.type != "identifier":
            return None
        return [label(node), *reversed(parts)]

    def note(ref):
        if ref[0] == "symbol" and ref[1] in decorated and len(ref) == 2:
            return ("symbol", ref[1], "medium", f"decorated by {decorated[ref[1]]}; the decorator may wrap or replace it")
        return ref

    def reference(fn, scope, owner):
        parts = chain(fn)
        if parts is None:
            return ("dynamic",)
        base = lookup(parts[0], scope)
        if len(parts) == 1:
            if base[0] == "symbol" and nodes[base[1]]["kind"] == "class":
                init = methods.get((base[1], "__init__"), [])
                if len(init) == 1:
                    return ("symbol", init[0], "medium", "constructor call resolves to __init__; metaclasses may intervene")
            return note(base) if base[0] in {"symbol", "import", "ambiguous", "unknown"} else ("unknown",)
        if parts[0] in {"self", "cls"} and len(parts) == 2 and owner:
            choices = methods.get((owner, parts[1]), [])
            if len(choices) == 1:
                return ("symbol", choices[0], "medium",
                        f"{parts[0]}.{parts[1]} resolves to the enclosing class; subclasses may override it")
            return ("ambiguous",) if choices else ("dynamic",)
        if base[0] == "symbol" and nodes[base[1]]["kind"] == "class" and len(parts) == 2:
            choices = methods.get((base[1], parts[1]), [])
            if len(choices) == 1:
                return ("symbol", choices[0], "medium", "class attribute call; assignments elsewhere may replace it")
            return ("ambiguous",) if choices else ("dynamic",)
        resolved = resolve_module(base, parts[1:])
        return resolved or ("dynamic",)

    def origin(binding_node, scope):
        """Return (module, name) that a factory callee was imported from, if statically known."""
        parts = chain(binding_node)
        if not parts:
            return None
        base = lookup(parts[0], scope)
        if base[0] == "import" and len(parts) == 1:
            return base[1], base[2]
        if base[0] == "module" and len(parts) == 2:
            return base[1], parts[1]
        return None

    edges = []

    def emit(kind, node, caller, ref, expression):
        edges.append(dict(id=identity(path, kind, node.start_byte, node.end_byte), source=caller,
                          kind=kind, ref=ref, path=path, expression=expression, **location(node)))
        if len(nodes) + len(edges) > budget:
            raise WorkerError("flow_record_limit")

    def router_framework(obj, scope):
        if obj is None or obj.type != "identifier":
            return None
        factory = lookup(label(obj), scope)
        if factory[0] != "factory":
            return None
        source = origin(factory[1], factory[2])
        if source is None:
            return None
        module, name = source
        return module if name in ROUTERS.get(module, ()) else None

    for decorator, scope, handler in decorators:
        call = next((c for c in decorator.named_children if c.type == "call"), None)
        fn = call.child_by_field_name("function") if call else None
        if fn is None or fn.type != "attribute":
            continue
        verb = label(fn.child_by_field_name("attribute"))
        framework = router_framework(fn.child_by_field_name("object"), scope)
        if framework is None or verb not in HTTP_VERBS | {"route", "api_route", "websocket"}:
            continue
        args = call.child_by_field_name("arguments")
        positional = [a for a in args.named_children if a.type != "keyword_argument"] if args else []
        route_path = _string(positional[0]) if positional else None
        if route_path is None:
            continue
        method = verb.upper()
        if verb in {"route", "api_route"}:
            method = "GET" if framework == "flask" else "ANY"
            for kw in (a for a in args.named_children if a.type == "keyword_argument"):
                if label(kw.child_by_field_name("name")) == "methods":
                    values = [_string(v) for v in kw.child_by_field_name("value").named_children]
                    method = "|".join(v.upper() for v in values) if values and None not in values else "DYNAMIC"
        route = identity(path, "route", decorator.start_byte)
        nodes[route] = dict(id=route, label=f"{method} {route_path}", path=path, kind="route", entry=True,
                            framework=framework, **location(decorator))
        stacked = sum(d.type == "decorator" for d in decorator.parent.named_children) > 1
        emit("route", decorator, route, note(("symbol", handler)) if stacked else ("symbol", handler), label(fn)[:160])

    for node, scope, caller, owner in calls:
        fn = node.child_by_field_name("function")
        if fn is None:
            continue
        expression = body[fn.start_byte:min(fn.end_byte, fn.start_byte + 160)].decode("utf-8", "replace")
        emit("call", node, caller, reference(fn, scope, owner), expression)
        source = origin(fn, scope)
        args = node.child_by_field_name("arguments")
        if source not in DJANGO_URLS or args is None:
            continue
        positional = [a for a in args.named_children if a.type != "keyword_argument"]
        route_path = _string(positional[0]) if len(positional) >= 2 else None
        if route_path is None:
            continue
        route = identity(path, "route", node.start_byte)
        nodes[route] = dict(id=route, label=f"ANY {route_path}", path=path, kind="route", entry=True,
                            framework="django", **location(node))
        emit("route", positional[1], route, reference(positional[1], scope, owner), expression)
    return dict(nodes=nodes, edges=edges, exports=dict(exports))
