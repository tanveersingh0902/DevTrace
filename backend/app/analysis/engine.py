"""Deterministic syntax extraction. Locations are UTF-8 bytes and zero-based points."""
import hashlib
import json
from collections import Counter
from pathlib import PurePosixPath

import tree_sitter_javascript as javascript
import tree_sitter_python as python
import tree_sitter_typescript as typescript
from tree_sitter import Language, Parser

from app.analysis.python_adapter import extract_python
from app.workers.errors import WorkerError

# Language adapters. A run's analyzer version pins its language set and ignore rules, so
# retrying a structural-1 run reproduces JS/TS-only output even after languages are added.
VERSION = "structural-2"
GRAMMARS = {"javascript": javascript.language, "jsx": javascript.language,
            "typescript": typescript.language_typescript, "tsx": typescript.language_tsx,
            "python": python.language}
FAMILIES = {"javascript": "ecmascript", "jsx": "ecmascript", "typescript": "ecmascript", "tsx": "ecmascript",
            "python": "python"}
EXTENSIONS = {".js": "javascript", ".mjs": "javascript", ".cjs": "javascript", ".jsx": "jsx",
              ".ts": "typescript", ".mts": "typescript", ".cts": "typescript", ".tsx": "tsx"}
PYTHON_EXTENSIONS = {".py": "python", ".pyi": "python"}
IGNORE = {".git", "node_modules", "dist", "build", "coverage"}
PYTHON_IGNORE = {"__pycache__", ".venv", "venv", ".tox", ".nox", ".mypy_cache", ".pytest_cache",
                 "site-packages", ".eggs"}
PROFILES = {"structural-1": (EXTENSIONS, IGNORE),
            "structural-2": (EXTENSIONS | PYTHON_EXTENSIONS, IGNORE | PYTHON_IGNORE)}
KINDS = {"function_declaration": "function", "generator_function_declaration": "function",
         "function_signature": "function", "class_declaration": "class", "abstract_class_declaration": "class",
         "method_definition": "method", "method_signature": "method", "abstract_method_signature": "method",
         "interface_declaration": "interface", "type_alias_declaration": "type", "variable_declarator": "variable"}


def configuration(settings):
    return {name: getattr(settings, "analysis_" + name) for name in
            ("max_files", "file_bytes", "max_records", "memory_mb", "parse_seconds")} | {
                "execution_seconds": settings.job_timeout_seconds}


def discover(path, has_body, version=VERSION):
    extensions, ignore = PROFILES[version]
    parts = PurePosixPath(path)
    language = extensions.get(parts.suffix.lower())
    if ignore.intersection(parts.parts[:-1]):
        return language, "ignored"
    if language is None:
        return None, "unsupported"
    return language, "parsed" if has_body else "oversized"


def location(node):
    return dict(start_byte=node.start_byte, end_byte=node.end_byte, start_line=node.start_point.row,
                start_column=node.start_point.column, end_line=node.end_point.row, end_column=node.end_point.column)


def label(node):
    if node is None:
        return None
    if node.end_byte - node.start_byte > 2048:
        raise WorkerError("analysis_name_limit")
    return node.text.decode("utf-8")


def binding_names(pattern):
    """Walk only the binding side of destructuring, skipping keys and default expressions."""
    pending = [pattern]
    while pending:
        node = pending.pop()
        if node.type in {"identifier", "shorthand_property_identifier_pattern"}:
            yield node
        elif node.type in {"pair_pattern", "assignment_pattern", "object_assignment_pattern"}:
            target = node.child_by_field_name("value" if node.type == "pair_pattern" else "left")
            if target:
                pending.append(target)
        elif node.type in {"array_pattern", "object_pattern", "rest_pattern"}:
            pending.extend(reversed(node.named_children))


def extract(path, language, body, budget):
    parser = Parser(Language(GRAMMARS[language]()))
    records = []
    occurrences = Counter()

    def emit(category, kind, name, node, **fields):
        if len(records) >= budget:
            raise WorkerError("analysis_record_limit")
        records.append(dict(category=category, kind=kind, name=name, **location(node), **fields))

    def symbol(kind, name, node, parent, scope, exporting):
        qualified = scope + "." + name if scope else name
        if len(qualified) > 4096:
            raise WorkerError("analysis_name_limit")
        key = (parent, kind, name)
        ordinal = occurrences[key]
        occurrences[key] += 1
        identity = hashlib.sha256(json.dumps([path, *key, ordinal]).encode()).hexdigest()
        emit("symbol", kind, name, node, stable_id=identity, parent_id=parent, qualified_name=qualified)
        if exporting:
            emit("export", exporting, "default" if exporting == "default" else name, node, original=name)
        return identity, qualified

    try:
        body.decode("utf-8")
        bad = body.find(b"\x00")
        code = "binary_content"
    except UnicodeDecodeError as exc:
        bad = exc.start
        code = "invalid_utf8"
    if bad >= 0:
        line = body.count(b"\n", 0, bad)
        column = bad - body.rfind(b"\n", 0, bad) - 1
        records.append(dict(category="diagnostic", kind=code, name=None, start_byte=bad, end_byte=bad + 1,
                            start_line=line, end_line=line, start_column=column, end_column=column + 1))
        if budget < 1:
            raise WorkerError("analysis_record_limit")
        return records, "malformed"

    root = parser.parse(body).root_node
    if language == "python":
        return extract_python(path, body, budget, root, location, label), "partial" if root.has_error else "parsed"
    emit("module", language, path, root)
    stack = [(root, None, "", None)]
    while stack:
        node, parent, scope, exporting = stack.pop()
        typ = node.type
        field = node.child_by_field_name
        if node.is_error or node.is_missing:
            emit("diagnostic", "missing_token" if node.is_missing else "syntax_error", None, node)
        if typ == "export_statement":
            declaration = field("declaration")
            exporting = "default" if any(c.type == "default" for c in node.children) else "named"
            source = field("source")
            specifier = label(source)[1:-1] if source else None
            clause = next((c for c in node.named_children if c.type == "export_clause"), None)
            if clause:
                for item in clause.named_children:
                    if item.type == "export_specifier":
                        emit("export", "named", label(item.child_by_field_name("alias") or item.child_by_field_name("name")),
                             item, original=label(item.child_by_field_name("name")), specifier=specifier)
            elif declaration is None:
                namespace = next((c for c in node.named_children if c.type == "namespace_export"), None)
                name = label(namespace.named_children[-1]) if namespace and namespace.named_children else "*"
                emit("export", exporting, "default" if exporting == "default" else name, node, specifier=specifier)
        elif typ == "import_statement":
            source = field("source")
            require = next((c for c in node.named_children if c.type == "import_require_clause"), None)
            if require and require.child_by_field_name("source"):
                emit("import", "require", label(require.named_children[0]), require,
                     specifier=label(require.child_by_field_name("source"))[1:-1])
            if source:
                specifier = label(source)[1:-1]
                clause = next((c for c in node.named_children if c.type == "import_clause"), None)
                if clause is None:
                    emit("import", "side_effect", None, node, specifier=specifier)
                else:
                    for binding in clause.named_children:
                        if binding.type == "identifier":
                            emit("import", "default", label(binding), binding, original="default", specifier=specifier)
                        elif binding.type == "namespace_import":
                            emit("import", "namespace", label(binding.named_children[-1]), binding, original="*", specifier=specifier)
                        elif binding.type == "named_imports":
                            for item in binding.named_children:
                                if item.type == "import_specifier":
                                    original = item.child_by_field_name("name")
                                    emit("import", "named", label(item.child_by_field_name("alias") or original),
                                         item, original=label(original), specifier=specifier)
        kind = KINDS.get(typ)
        binding = field("name")
        if typ == "variable_declarator" and binding and binding.type in {"object_pattern", "array_pattern"}:
            for target in binding_names(binding):
                symbol("variable", label(target), target, parent, scope, exporting)
        elif kind and binding:
            name = label(binding)
            value = field("value")
            if value and value.type in {"arrow_function", "function_expression", "generator_function"}:
                kind = "function"
            elif value and value.type == "class":
                kind = "class"
            parent, scope = symbol(kind, name, node, parent, scope, exporting)
        elif typ in {"function_expression", "generator_function", "class", "arrow_function"}:
            default_value = node.parent and node.parent.type == "export_statement"
            if binding or default_value:
                parent, scope = symbol("class" if typ == "class" else "function",
                                       label(binding) or "default", node, parent, scope, None)
        for child in reversed(node.children):
            if child.is_named or child.is_missing:
                forwarded = exporting if (typ == "export_statement" and child == field("declaration")
                                          or typ in {"lexical_declaration", "variable_declaration", "ambient_declaration"}) else None
                stack.append((child, parent, scope, forwarded))
    return records, "partial" if root.has_error else "parsed"
