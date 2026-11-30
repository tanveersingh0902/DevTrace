"""Python structural extraction (Phase 9.1). Imported code is parsed, never imported or executed.

Records use the same schema as the ECMAScript adapter: zero-based points, UTF-8 byte spans and
stable symbol identities derived from (path, parent, kind, name, ordinal).
"""
import hashlib
import json
from collections import Counter

from app.workers.errors import WorkerError

DEFINITIONS = {"function_definition", "class_definition"}


def relative_specifier(node, label):
    """`from ..pkg.mod import x` -> '..pkg.mod'; `from . import x` -> '.'."""
    if node.type == "relative_import":
        prefix = next((c for c in node.named_children if c.type == "import_prefix"), None)
        dotted = next((c for c in node.named_children if c.type == "dotted_name"), None)
        return (label(prefix) if prefix else "") + (label(dotted) if dotted else "")
    return label(node)


def type_checking_only(node, label):
    """Imports guarded by `if TYPE_CHECKING:` never execute at runtime."""
    while node.parent is not None:
        parent = node.parent
        if parent.type == "if_statement" and node == parent.child_by_field_name("consequence"):
            condition = parent.child_by_field_name("condition")
            if condition is not None and label(condition) in {"TYPE_CHECKING", "typing.TYPE_CHECKING"}:
                return True
        node = parent
    return False


def extract_python(path, body, budget, root, location, label):
    records = []
    occurrences = Counter()
    stub = path.endswith(".pyi")

    def emit(category, kind, name, node, **fields):
        if len(records) >= budget:
            raise WorkerError("analysis_record_limit")
        records.append(dict(category=category, kind=kind, name=name, **location(node), **fields))

    def symbol(kind, name, node, parent, scope):
        qualified = scope + "." + name if scope else name
        if len(qualified) > 4096:
            raise WorkerError("analysis_name_limit")
        key = (parent, kind, name)
        ordinal = occurrences[key]
        occurrences[key] += 1
        identity = hashlib.sha256(json.dumps([path, *key, ordinal]).encode()).hexdigest()
        emit("symbol", kind, name, node, stable_id=identity, parent_id=parent, qualified_name=qualified)
        return identity, qualified

    emit("module", "python", path, root)
    # (node, parent symbol, qualified scope, container kind: module | class | function)
    stack = [(root, None, "", "module")]
    while stack:
        node, parent, scope, container = stack.pop()
        typ = node.type
        field = node.child_by_field_name
        if node.is_error or node.is_missing:
            emit("diagnostic", "missing_token" if node.is_missing else "syntax_error", None, node)
        child_parent, child_scope, child_container = parent, scope, container
        if typ == "import_statement":
            for item in node.named_children:
                if item.type == "aliased_import":
                    dotted = label(item.child_by_field_name("name"))
                    emit("import", "namespace", label(item.child_by_field_name("alias")), item,
                         original="*", specifier=dotted)
                elif item.type == "dotted_name":
                    dotted = label(item)
                    # `import a.b` binds the top-level name `a`.
                    emit("import", "namespace", dotted.split(".")[0], item, original="*", specifier=dotted)
        elif typ == "import_from_statement":
            module = field("module_name")
            specifier = relative_specifier(module, label) if module else None
            named = "type_only" if stub or type_checking_only(node, label) else "named"
            for index, item in enumerate(node.children):
                if node.field_name_for_child(index) != "name":
                    continue
                if item.type == "aliased_import":
                    original = label(item.child_by_field_name("name"))
                    emit("import", named, label(item.child_by_field_name("alias")), item,
                         original=original, specifier=specifier)
                elif item.type == "dotted_name":
                    emit("import", named, label(item), item, original=label(item), specifier=specifier)
            wildcard = next((c for c in node.named_children if c.type == "wildcard_import"), None)
            if wildcard is not None:
                emit("import", "namespace", "*", wildcard, original="*", specifier=specifier)
        elif typ in DEFINITIONS:
            name = label(field("name"))
            kind = "class" if typ == "class_definition" else "method" if container == "class" else "function"
            child_parent, child_scope = symbol(kind, name, node, parent, scope)
            child_container = "class" if kind == "class" else "function"
        elif typ == "assignment" and container in {"module", "class"}:
            # Module and class attributes are declarations; function locals are not.
            target = field("left")
            if target is not None and target.type == "identifier" and node.parent.type == "expression_statement":
                symbol("variable", label(target), node, parent, scope)
        for child in reversed(node.children):
            if child.is_named or child.is_missing:
                stack.append((child, child_parent, child_scope, child_container))
    return records
