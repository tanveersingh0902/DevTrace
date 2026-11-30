"""Static call-site extraction and conservative binding resolution."""
from collections import defaultdict
import hashlib
import json

import networkx as nx
from tree_sitter import Language, Parser

from app.analysis.engine import GRAMMARS, binding_names, label, location
from app.dependencies.resolver import ResolverContext, resolve_specifier
from app.workers.errors import WorkerError

VERSION = "flow-2"
# flow-1 reproduces the original JS/TS behaviour; flow-2 adds Python and bounded re-export following.
SUPPORTED = ("flow-1", "flow-2")
REEXPORT_HOPS = 4
FUNCTIONS = {"function_declaration", "generator_function_declaration", "function_expression",
             "generator_function", "arrow_function", "method_definition"}
SCOPES = FUNCTIONS | {"program", "statement_block", "catch_clause", "for_statement", "for_in_statement"}
VERBS = {"get", "put", "post", "delete", "patch", "options", "head", "all"}


def identity(*parts):
    return hashlib.sha256(json.dumps(parts, separators=(",", ":")).encode()).hexdigest()


def extract_file(path, language, body, entries, budget):
    if language == "python":
        from app.flows.python_flow import extract_python_file
        return extract_python_file(path, body, entries, budget, identity)
    root = Parser(Language(GRAMMARS[language]())).parse(body).root_node
    symbols = {(r["start_byte"], r["end_byte"]): r for r in entries if r["category"] == "symbol"}
    export_spans = {(r["start_byte"], r["end_byte"]) for r in entries if r["category"] == "export"}
    type_exports = set()
    imports = {(r["start_byte"], r["end_byte"]): r for r in entries if r["category"] == "import"}
    module = identity(path, "module")
    nodes = {module: dict(id=module, label=path, path=path, kind="module", **location(root))}
    scopes = []
    parents = []
    calls = []
    exports = defaultdict(list)
    methods = defaultdict(list)
    invalid = set()
    property_writes = set()
    stack = [(root, None, module, None)]
    while stack:
        node, scope, caller, owner = stack.pop()
        typ = node.type
        field = node.child_by_field_name
        span = (node.start_byte, node.end_byte)
        symbol = symbols.get(span)
        value = field("value")
        binding = None
        # Wrapper nodes can have the same byte span as their only child.
        if symbol and typ in FUNCTIONS | {"class_declaration", "abstract_class_declaration", "variable_declarator",
                                          "function_signature", "method_signature", "identifier",
                                          "shorthand_property_identifier_pattern"}:
            sid = symbol["stable_id"]
            if symbol["kind"] in {"class", "method", "function"} and not typ.endswith("_signature"):
                nodes[sid] = dict(id=sid, label=symbol["qualified_name"], path=path,
                                  kind=symbol["kind"], **location(node))
                binding = ("symbol", sid)
                if symbol["kind"] == "class":
                    owner = sid
                if typ == "method_definition" and node.parent.type == "class_body":
                    modifiers = {c.type for c in node.children}
                    if not modifiers.intersection({"get", "set"}):
                        methods[(owner, symbol["name"], "static" in modifiers)].append(sid)
                if value and value.type in FUNCTIONS:
                    caller = sid
            if typ not in {"method_definition", "function_expression", "generator_function"}:
                table = scopes[scope]
                table.setdefault(symbol["name"], []).append(binding or ("unknown",))
                const = node.parent.type == "lexical_declaration" and node.parent.children[0].type == "const"
                if const and value and value.type == "call_expression":
                    factory = value.child_by_field_name("function")
                    if factory and factory.type == "identifier":
                        table[symbol["name"]][-1] = ("factory", label(factory), scope)
                    elif factory and factory.type == "member_expression":
                        receiver, member = factory.child_by_field_name("object"), factory.child_by_field_name("property")
                        if receiver and receiver.type == "identifier" and member and label(member) == "Router":
                            table[symbol["name"]][-1] = ("router_factory", label(receiver), scope)
                elif const and value and value.type == "identifier":
                    table[symbol["name"]][-1] = ("alias", label(value), scope)
            if typ == "variable_declarator" and node.parent.type == "variable_declaration":
                invalid.add(symbol["name"])
        if span in export_spans and typ == "export_specifier":
            declaration = node.parent.parent
            if any(c.type == "type" for c in (*declaration.children, *node.children)):
                type_exports.add(span)
        imported = imports.get(span)
        import_nodes = {"named": "import_specifier", "namespace": "namespace_import", "default": "identifier"}
        if imported and imported["name"] and typ == import_nodes.get(imported["kind"]):
            ancestor = node
            while ancestor.parent and ancestor.type != "import_statement":
                ancestor = ancestor.parent
            type_only = any(c.type == "type" for c in (*ancestor.children, *node.children))
            scopes[scope].setdefault(imported["name"], []).append(
                ("unknown",) if type_only else ("import", imported["specifier"], imported["original"]))
        if typ in SCOPES:
            parents.append(scope)
            scope = len(scopes)
            scopes.append({})
        if typ in FUNCTIONS:
            declarator = node.parent if node.parent and node.parent.type == "variable_declarator" else None
            assigned = symbols.get((declarator.start_byte, declarator.end_byte)) if declarator else None
            if assigned and assigned["kind"] == "function":
                caller = assigned["stable_id"]
            elif symbol:
                caller = symbol["stable_id"]
            else:
                caller = identity(path, "callback", *span)
                nodes[caller] = dict(id=caller, label=f"callback at line {node.start_point.row + 1}",
                                     path=path, kind="callback", **location(node))
            if symbol and typ in {"function_expression", "generator_function"}:
                scopes[scope].setdefault(symbol["name"], []).append(("symbol", caller))
        if typ in FUNCTIONS or typ == "catch_clause":
            params = field("parameters") or field("parameter")
            for param in (params.named_children if params and params.type == "formal_parameters" else [params]):
                if param:
                    for ident in binding_names(param.child_by_field_name("pattern") or param):
                        scopes[scope].setdefault(label(ident), []).append(("unknown",))
        if typ in {"assignment_expression", "augmented_assignment_expression", "update_expression"}:
            target = field("left") or field("argument")
            if target and target.type == "identifier":
                invalid.add(label(target))
            elif target and target.type == "member_expression":
                member = target.child_by_field_name("property")
                if member:
                    property_writes.add(label(member))
            elif target:
                invalid.update(label(i) for i in binding_names(target))
        if typ == "with_statement":
            # Unqualified names can refer to runtime properties.
            invalid.add(None)
        if typ == "call_expression":
            calls.append((node, scope, caller))
        if len(calls) + len(nodes) > budget:
            raise WorkerError("flow_record_limit")
        stack.extend((c, scope, caller, owner) for c in reversed(node.named_children))

    def lookup(name, scope):
        seen = set()
        while scope is not None:
            if (scope, name) in seen or len(seen) >= 64:
                return ("unknown",)
            seen.add((scope, name))
            matches = scopes[scope].get(name)
            if matches:
                if len(matches) > 1:
                    return ("ambiguous",)
                binding = matches[0]
                if name in invalid or None in invalid:
                    return ("unknown",)
                if binding[0] == "alias":
                    _, name, scope = binding
                    continue
                return binding
            scope = parents[scope]
        return ("unknown",)

    def reference(node, scope):
        if node and node.type == "identifier":
            return lookup(label(node), scope)
        if node and node.type == "member_expression":
            obj, prop = node.child_by_field_name("object"), node.child_by_field_name("property")
            if obj and obj.type == "identifier" and prop and prop.type == "property_identifier":
                base = lookup(label(obj), scope)
                if base[0] == "import" and base[2] == "*":
                    return ("import", base[1], label(prop))
                if base[0] == "symbol" and label(prop) not in property_writes:
                    choices = methods.get((base[1], label(prop), True), [])
                    if choices:
                        return ("symbol", choices[0]) if len(choices) == 1 else ("ambiguous",)
        return ("dynamic",)

    for entry in entries:
        if (entry["category"] == "export" and not entry.get("specifier")
                and (entry["start_byte"], entry["end_byte"]) not in type_exports):
            ref = lookup(entry.get("original") or entry["name"], 0)
            exports[entry["name"]].append(ref)
            if ref[0] == "symbol" and nodes[ref[1]]["kind"] == "function":
                nodes[ref[1]]["entry"] = True

    edges = []
    def emit(kind, node, caller, ref, expression):
        edges.append(dict(id=identity(path, kind, node.start_byte, node.end_byte), source=caller,
                          kind=kind, ref=ref, path=path, expression=expression, **location(node)))
        if len(nodes) + len(edges) > budget:
            raise WorkerError("flow_record_limit")

    for node, scope, caller in calls:
        fn = node.child_by_field_name("function")
        if fn is None:
            continue
        expression = body[fn.start_byte:min(fn.end_byte, fn.start_byte + 160)].decode("utf-8", "replace")
        emit("call", node, caller, reference(fn, scope), expression)
        if fn.type != "member_expression":
            continue
        obj, prop = fn.child_by_field_name("object"), fn.child_by_field_name("property")
        args = node.child_by_field_name("arguments")
        if not (obj and obj.type == "identifier" and prop and prop.type == "property_identifier"
                and label(prop) in VERBS and args and len(args.named_children) >= 2):
            continue
        factory = lookup(label(obj), scope)
        if factory[0] not in {"factory", "router_factory"}:
            continue
        origin = lookup(factory[1], factory[2])
        allowed = {"default", "Router"} if factory[0] == "factory" else {"default", "*"}
        if origin[0] != "import" or origin[1] != "express" or origin[2] not in allowed:
            continue
        literal, *handlers = args.named_children
        if literal.type != "string":
            continue
        route = identity(path, "route", node.start_byte)
        nodes[route] = dict(id=route, label=f"{label(prop).upper()} {label(literal)[1:-1]}",
                            path=path, kind="route", entry=True, **location(node))
        for handler in handlers:
            if handler.type == "comment":
                continue
            ref = reference(handler, scope)
            if handler.type in FUNCTIONS:
                handler_symbol = symbols.get((handler.start_byte, handler.end_byte))
                callback = (handler_symbol["stable_id"] if handler_symbol else
                            identity(path, "callback", handler.start_byte, handler.end_byte))
                if callback in nodes:
                    ref = ("symbol", callback)
            emit("route", handler, route, ref, expression)
    return dict(nodes=nodes, edges=edges, exports=dict(exports))


def resolve(files, aliases, checkpoint=lambda: None, inventory=None, version="flow-1"):
    ctx = ResolverContext(frozenset(files if inventory is None else inventory), aliases)
    nodes = {k: v for file in files.values() for k, v in file["nodes"].items()}
    edges = []
    topology = nx.DiGraph()
    resolutions = {}
    for path, file in sorted(files.items()):
        for site in file["edges"]:
            checkpoint()
            ref = site["ref"]
            confidence = "high"
            reason = "lexical declaration"
            if ref[0] == "symbol" and len(ref) == 4:
                # Language adapters may qualify a lexical match (decorators, self dispatch, constructors).
                ref, confidence, reason = ref[:2], ref[2], ref[3]
            origin_path, hops = path, 0
            while ref[0] == "import":
                key = (origin_path, ref[1])
                if key not in resolutions:
                    resolutions[key] = resolve_specifier(ref[1], origin_path, ctx)
                result = resolutions[key]
                rank = ("none", "low", "medium", "high")
                hop_confidence = result.confidence.value
                confidence = hop_confidence if hops == 0 or rank.index(hop_confidence) < rank.index(confidence) else confidence
                step = f"import {ref[2]} from {ref[1]}: {result.evidence}"
                reason = step if hops == 0 else f"{reason}; re-exported via {step}"
                choices = files.get(result.resolved_path, {}).get("exports", {}).get(ref[2], [])
                ref = choices[0] if len(choices) == 1 else (
                    "ambiguous" if len(choices) > 1 or result.kind == "ambiguous" else "unknown",)
                hops += 1
                if version == "flow-1" or hops > REEXPORT_HOPS:
                    break
                origin_path = result.resolved_path
            if ref[0] == "import":
                ref = ("unknown",)
            target = ref[1] if ref[0] == "symbol" and nodes[ref[1]]["kind"] in {"function", "callback", "method"} else None
            resolution = "resolved" if target else ref[0] if ref[0] in {"ambiguous", "dynamic"} else "unresolved"
            edge = {k: v for k, v in site.items() if k != "ref"}
            edge.update(target=target, resolution=resolution, confidence=confidence if target else "none",
                        evidence=reason if target or reason.startswith("import") else f"{resolution} callee binding")
            edges.append(edge)
            if target:
                if site["kind"] == "call":
                    topology.add_edge(site["source"], target)
                else:
                    nodes[target]["entry"] = True
    for component in nx.strongly_connected_components(topology):
        if len(component) > 1 or topology.has_edge(next(iter(component)), next(iter(component))):
            component_id = min(component)
            for sid in component:
                nodes[sid]["cycle"] = component_id
    return nodes, edges
