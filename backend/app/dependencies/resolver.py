"""Deterministic JavaScript/TypeScript module and symbol resolution.

Resolves static import and export specifiers against the analysed file set without
executing source code, loading executable configuration, or installing imported
dependencies.

Supported:
  - Relative imports (./x, ../x, ., ..) with exact, extension and index probing.
  - Named, default, namespace, side-effect and TypeScript import-require clauses.
  - Aliased imports, local exports, named re-exports, namespace/wildcard re-exports.
  - Type-only versus value relationships backed by structural/syntax evidence.
  - Internal modules, external packages (scoped/unscoped/Node built-ins),
    unresolved and ambiguous references with explicit candidates and confidence.
  - Bounded static alias resolution from tsconfig.json / jsconfig.json
    (compilerOptions.baseUrl and compilerOptions.paths, JSON/JSONC only).

Unsupported (documented):
  - Dynamic import(expr) expressions and computed/non-literal specifiers.
  - Runtime CommonJS require(expr) and module.exports assignments
    (Phase 4 captures only TypeScript `import x = require("...")` clauses).
  - Runtime-conditional imports, loader plugins, webpack/vite executable configs.
  - node_modules installation or traversal (external packages are classified
    deterministically as package nodes without resolving package internals).
  - Package.json conditional "exports"/"imports" subpath maps.

Cycles, missing targets and conflicting candidates are handled safely with explicit
confidence levels and preserved source provenance. Relationships are never fabricated.
"""
from __future__ import annotations

import hashlib
import json
import posixpath
import sys
from functools import lru_cache
from collections import defaultdict
from dataclasses import dataclass, field
from enum import StrEnum
from typing import Any


class ResolutionKind(StrEnum):
    RESOLVED = "resolved"
    EXTERNAL = "external"
    UNRESOLVED = "unresolved"
    AMBIGUOUS = "ambiguous"


class Confidence(StrEnum):
    HIGH = "high"        # Exact file or exact structural match
    MEDIUM = "medium"    # Extension or directory index probe match
    LOW = "low"          # Bounded alias match or ambiguous candidate set
    NONE = "none"        # Unresolved reference


class ImportKind(StrEnum):
    NAMED = "named"
    DEFAULT = "default"
    NAMESPACE = "namespace"
    SIDE_EFFECT = "side_effect"
    TYPE_ONLY = "type_only"
    REQUIRE = "require"


class RelationshipType(StrEnum):
    IMPORT = "import"
    EXPORT = "export"
    RE_EXPORT = "re_export"
    CONTAINMENT = "containment"
    DEPENDENCY = "dependency"


# Primary extension/index probing order (evaluated collectively to detect ambiguity)
PRIMARY_PROBE_EXTENSIONS: tuple[str, ...] = (
    ".ts", ".tsx", ".mts", ".cts",
    ".js", ".jsx", ".mjs", ".cjs",
    "/index.ts", "/index.tsx", "/index.mts", "/index.cts",
    "/index.js", "/index.jsx", "/index.mjs", "/index.cjs",
)

# Declaration-only fallback extensions when no runtime/source module exists
DECLARATION_PROBE_EXTENSIONS: tuple[str, ...] = (
    ".d.ts", ".d.mts", ".d.cts",
    "/index.d.ts", "/index.d.mts", "/index.d.cts",
)

# Kept exported for compatibility/inspection
PROBE_EXTENSIONS: list[str] = ["", *PRIMARY_PROBE_EXTENSIONS, *DECLARATION_PROBE_EXTENSIONS]

NODE_BUILTINS: frozenset[str] = frozenset({
    "assert", "async_hooks", "buffer", "child_process", "cluster", "console",
    "constants", "crypto", "dgram", "diagnostics_channel", "dns", "domain",
    "events", "fs", "http", "http2", "https", "inspector", "module", "net",
    "os", "path", "perf_hooks", "process", "punycode", "querystring",
    "readline", "repl", "stream", "string_decoder", "sys", "test", "timers",
    "tls", "trace_events", "tty", "url", "util", "v8", "vm", "wasi",
    "worker_threads", "zlib",
})


@dataclass(frozen=True)
class SourceSpan:
    """Zero-based line/column and UTF-8 byte offsets from Phase 4 structural output."""
    start_byte: int = 0
    end_byte: int = 0
    start_line: int = 0
    start_column: int = 0
    end_line: int = 0
    end_column: int = 0


@dataclass(frozen=True)
class Resolution:
    """Result of resolving a single module specifier."""
    kind: ResolutionKind
    specifier: str
    source_path: str
    resolved_path: str | None = None
    external_package: str | None = None
    confidence: Confidence = Confidence.NONE
    evidence: str = ""
    candidates: tuple[str, ...] = ()
    is_builtin: bool = False


@dataclass(frozen=True)
class ResolvedRelationship:
    """A resolved static relationship with source provenance and explicit confidence."""
    source_path: str
    target_path: str | None
    relationship_type: RelationshipType
    import_kind: ImportKind | None = None
    imported_name: str | None = None
    local_name: str | None = None
    original_name: str | None = None
    specifier: str | None = None
    external_package: str | None = None
    resolution: ResolutionKind = ResolutionKind.RESOLVED
    confidence: Confidence = Confidence.HIGH
    is_type_only: bool = False
    relationship_mode: str = "value"  # "value" | "type_only" | "side_effect" | "structural"
    evidence: str = ""
    candidates: tuple[str, ...] = ()
    target_symbol_id: str | None = None
    is_builtin: bool = False
    span: SourceSpan | None = None

    @property
    def stable_id(self) -> str:
        span_key = (
            [self.span.start_byte, self.span.end_byte]
            if self.span is not None
            else None
        )
        key = json.dumps([
            self.source_path,
            self.target_path,
            self.relationship_type,
            self.import_kind,
            self.imported_name,
            self.local_name,
            self.original_name,
            self.specifier,
            self.target_symbol_id,
            span_key,
        ], sort_keys=True, separators=(",", ":"))
        return hashlib.sha256(key.encode()).hexdigest()


@dataclass
class PathAliasConfig:
    """Bounded representation of static tsconfig/jsconfig path aliases."""
    base_url: str = ""
    paths: dict[str, list[str]] = field(default_factory=dict)
    config_path: str | None = None


@dataclass
class ResolverContext:
    """Context for dependency resolution scoped to an analysis run."""
    file_paths: frozenset[str]
    path_aliases: PathAliasConfig | None = None
    max_probe_depth: int = 10
    max_alias_expansions: int = 50


def _strip_jsonc(text: str) -> str:
    """Strip // line comments, /* block */ comments, and trailing commas outside JSON strings."""
    out: list[str] = []
    i = 0
    n = len(text)
    in_string = False
    escape = False

    while i < n:
        ch = text[i]
        if in_string:
            out.append(ch)
            if escape:
                escape = False
            elif ch == "\\":
                escape = True
            elif ch == '"':
                in_string = False
            i += 1
            continue

        if ch == '"':
            in_string = True
            out.append(ch)
            i += 1
        elif ch == "/" and i + 1 < n and text[i + 1] == "/":
            i += 2
            while i < n and text[i] not in ("\r", "\n"):
                i += 1
        elif ch == "/" and i + 1 < n and text[i + 1] == "*":
            i += 2
            while i + 1 < n and not (text[i] == "*" and text[i + 1] == "/"):
                i += 1
            i += 2
        else:
            out.append(ch)
            i += 1

    # Remove trailing commas before } or ] (again preserving string literals)
    no_comments = "".join(out)
    cleaned: list[str] = []
    in_string = False
    escape = False
    i = 0
    m = len(no_comments)
    while i < m:
        ch = no_comments[i]
        if in_string:
            cleaned.append(ch)
            if escape:
                escape = False
            elif ch == "\\":
                escape = True
            elif ch == '"':
                in_string = False
            i += 1
            continue
        if ch == '"':
            in_string = True
            cleaned.append(ch)
            i += 1
        elif ch == ",":
            j = i + 1
            while j < m and no_comments[j] in " \t\r\n":
                j += 1
            if j < m and no_comments[j] in ("}", "]"):
                i += 1
                continue
            cleaned.append(ch)
            i += 1
        else:
            cleaned.append(ch)
            i += 1
    return "".join(cleaned)


def parse_tsconfig_aliases(
    raw_bytes: bytes,
    config_path: str = "tsconfig.json",
    *,
    max_bytes: int = 262_144,
    max_rules: int = 200,
) -> tuple[PathAliasConfig | None, str | None]:
    """Parse compilerOptions.baseUrl and paths from tsconfig.json/jsconfig.json without executing code.

    Returns (PathAliasConfig | None, diagnostic_message | None).
    """
    if len(raw_bytes) > max_bytes:
        return None, f"{config_path} exceeds {max_bytes} byte config limit"
    try:
        decoded = raw_bytes.decode("utf-8")
        data = json.loads(_strip_jsonc(decoded))
    except (UnicodeDecodeError, json.JSONDecodeError, ValueError):
        return None, f"{config_path} could not be parsed as static JSON/JSONC"

    if not isinstance(data, dict):
        return None, f"{config_path} root is not a JSON object"

    diagnostic: str | None = None
    if "extends" in data:
        diagnostic = f"{config_path} 'extends' inheritance skipped under bounded resolution"

    opts = data.get("compilerOptions")
    if not isinstance(opts, dict):
        return None, diagnostic

    config_dir = posixpath.dirname(config_path)
    raw_base = opts.get("baseUrl")
    base_url = config_dir
    if isinstance(raw_base, str) and raw_base.strip():
        joined = posixpath.join(config_dir, raw_base.strip()) if config_dir else raw_base.strip()
        norm_base = _normalise_path(joined)
        if norm_base == ".":
            base_url = ""
        elif not _escapes_root(norm_base):
            base_url = norm_base
        else:
            return None, f"{config_path} baseUrl escapes repository root"

    raw_paths = opts.get("paths")
    parsed_paths: dict[str, list[str]] = {}
    if isinstance(raw_paths, dict):
        for idx, (pattern, targets) in enumerate(raw_paths.items()):
            if idx >= max_rules:
                diagnostic = f"{config_path} paths truncated at {max_rules} rules"
                break
            if isinstance(pattern, str) and isinstance(targets, list):
                valid_targets = [t.strip() for t in targets if isinstance(t, str) and t.strip()]
                if valid_targets:
                    parsed_paths[pattern] = valid_targets[:10]

    if not parsed_paths and not base_url:
        return None, diagnostic

    return PathAliasConfig(base_url=base_url, paths=parsed_paths, config_path=config_path), diagnostic


def _is_relative(specifier: str) -> bool:
    return specifier in (".", "..") or specifier.startswith("./") or specifier.startswith("../")


def _escapes_root(normalised: str) -> bool:
    return normalised == ".." or normalised.startswith("../") or normalised.startswith("/")


def _is_alias_like_unmatched(specifier: str) -> bool:
    """Detect specifiers that are path-alias or subpath prefixes rather than npm packages."""
    return (
        specifier.startswith("@/")
        or specifier.startswith("~/")
        or specifier.startswith("#")
        or specifier.startswith("/")
    )


def _is_scoped_package(specifier: str) -> bool:
    if not specifier.startswith("@") or "/" not in specifier:
        return False
    scope = specifier.split("/", 1)[0]
    return len(scope) > 1


def _extract_package_name(specifier: str) -> tuple[str, bool]:
    """Extract canonical package name and Node.js built-in flag."""
    if specifier.startswith("node:"):
        core = specifier[5:].split("/")[0]
        return f"node:{core}" if core else specifier, True
    if _is_scoped_package(specifier):
        parts = specifier.split("/")
        return "/".join(parts[:2]), False
    pkg = specifier.split("/")[0]
    return pkg, pkg in NODE_BUILTINS


def _normalise_path(path: str) -> str:
    """Normalise a POSIX path, collapsing .. and . segments."""
    if not path:
        return ""
    return posixpath.normpath(path)


def _probe_candidates(base: str, file_paths: frozenset[str]) -> tuple[list[str], bool]:
    """Probe candidates in deterministic priority groups.

    Returns (candidates, exact_match).
    Exact path match wins immediately without ambiguity.
    Otherwise checks primary JS/TS extensions & index files collectively so conflicting
    targets (e.g. foo.ts vs foo.tsx, or foo.ts vs foo/index.ts) are surfaced as AMBIGUOUS.
    """
    normalised_base = _normalise_path(base)
    if _escapes_root(normalised_base):
        return [], False

    if normalised_base in file_paths:
        return [normalised_base], True

    primary: list[str] = []
    for ext in PRIMARY_PROBE_EXTENSIONS:
        candidate = _normalise_path(base + ext)
        if not _escapes_root(candidate) and candidate in file_paths and candidate not in primary:
            primary.append(candidate)

    if primary:
        return primary, False

    declaration: list[str] = []
    for ext in DECLARATION_PROBE_EXTENSIONS:
        candidate = _normalise_path(base + ext)
        if not _escapes_root(candidate) and candidate in file_paths and candidate not in declaration:
            declaration.append(candidate)

    return declaration, False


def _matches_alias_pattern(pattern: str, specifier: str) -> tuple[bool, str]:
    """Match a tsconfig paths pattern (exact or single '*' wildcard)."""
    if "*" in pattern:
        prefix, suffix_pat = pattern.split("*", 1)
        if (
            len(specifier) >= len(prefix) + len(suffix_pat)
            and specifier.startswith(prefix)
            and specifier.endswith(suffix_pat)
        ):
            captured = specifier[len(prefix): len(specifier) - len(suffix_pat) if suffix_pat else None]
            return True, captured
        return False, ""
    return specifier == pattern, ""


def _apply_alias_replacement(replacement: str, captured: str) -> str:
    if "*" in replacement:
        return replacement.replace("*", captured, 1)
    if captured:
        return posixpath.join(replacement, captured)
    return replacement


def _resolve_relative(specifier: str, source_path: str, ctx: ResolverContext) -> Resolution:
    """Resolve a relative import specifier using extension and index probing."""
    source_dir = posixpath.dirname(source_path)
    raw_base = posixpath.join(source_dir, specifier) if source_dir else specifier
    base = _normalise_path(raw_base)

    if _escapes_root(base):
        return Resolution(
            kind=ResolutionKind.UNRESOLVED,
            specifier=specifier,
            source_path=source_path,
            confidence=Confidence.NONE,
            evidence="resolved path escapes project root",
        )

    candidates, exact = _probe_candidates(base, ctx.file_paths)

    if len(candidates) == 1:
        return Resolution(
            kind=ResolutionKind.RESOLVED,
            specifier=specifier,
            source_path=source_path,
            resolved_path=candidates[0],
            confidence=Confidence.HIGH if exact else Confidence.MEDIUM,
            evidence=f"{'exact' if exact else 'probe'} matched '{candidates[0]}'",
            candidates=tuple(candidates),
        )
    if len(candidates) > 1:
        return Resolution(
            kind=ResolutionKind.AMBIGUOUS,
            specifier=specifier,
            source_path=source_path,
            resolved_path=None,  # Never fabricate a single resolved edge on conflict
            confidence=Confidence.LOW,
            evidence=f"ambiguous candidates: {', '.join(candidates)}",
            candidates=tuple(candidates),
        )
    return Resolution(
        kind=ResolutionKind.UNRESOLVED,
        specifier=specifier,
        source_path=source_path,
        confidence=Confidence.NONE,
        evidence=f"no probe matched for '{base}' in {len(ctx.file_paths)} files",
    )


def _resolve_alias(specifier: str, source_path: str, ctx: ResolverContext) -> Resolution:
    """Resolve an import specifier using bounded static tsconfig/jsconfig path aliases."""
    aliases = ctx.path_aliases
    if not aliases:
        return Resolution(
            kind=ResolutionKind.UNRESOLVED,
            specifier=specifier,
            source_path=source_path,
            evidence="no alias configuration",
        )

    # Order rules deterministically like TypeScript: exact matches first, then longest non-wildcard prefix.
    ordered_patterns = sorted(
        aliases.paths.keys(),
        key=lambda p: ("*" in p, -len(p.split("*", 1)[0]), p),
    )

    expansions = 0
    matched_any_rule = False
    for pattern in ordered_patterns:
        if expansions >= ctx.max_alias_expansions:
            break
        matched, captured = _matches_alias_pattern(pattern, specifier)
        if not matched:
            continue

        matched_any_rule = True
        candidates: list[str] = []
        exact_hit = False
        for replacement in aliases.paths[pattern]:
            if expansions >= ctx.max_alias_expansions:
                break
            expansions += 1
            mapped = _apply_alias_replacement(replacement, captured)
            raw_full = posixpath.join(aliases.base_url, mapped) if aliases.base_url else mapped
            full = _normalise_path(raw_full)
            if _escapes_root(full):
                continue
            found, exact = _probe_candidates(full, ctx.file_paths)
            if exact:
                exact_hit = True
            for cand in found:
                if cand not in candidates:
                    candidates.append(cand)

        if len(candidates) == 1:
            return Resolution(
                kind=ResolutionKind.RESOLVED,
                specifier=specifier,
                source_path=source_path,
                resolved_path=candidates[0],
                confidence=Confidence.LOW,
                evidence=(
                    f"alias '{pattern}' matched '{candidates[0]}'"
                    + (" (exact)" if exact_hit else " (probe)")
                ),
                candidates=tuple(candidates),
            )
        if len(candidates) > 1:
            return Resolution(
                kind=ResolutionKind.AMBIGUOUS,
                specifier=specifier,
                source_path=source_path,
                resolved_path=None,
                confidence=Confidence.LOW,
                evidence=f"alias '{pattern}' produced ambiguous candidates: {', '.join(candidates)}",
                candidates=tuple(candidates),
            )

    if matched_any_rule:
        return Resolution(
            kind=ResolutionKind.UNRESOLVED,
            specifier=specifier,
            source_path=source_path,
            confidence=Confidence.NONE,
            evidence=f"alias rule matched specifier '{specifier}' after {expansions} expansions, target missing",
        )

    # Also support bare resolution from explicit baseUrl when configured (e.g. "src/config")
    if aliases.base_url:
        full = _normalise_path(posixpath.join(aliases.base_url, specifier))
        if not _escapes_root(full):
            found, exact = _probe_candidates(full, ctx.file_paths)
            if len(found) == 1:
                return Resolution(
                    kind=ResolutionKind.RESOLVED,
                    specifier=specifier,
                    source_path=source_path,
                    resolved_path=found[0],
                    confidence=Confidence.LOW,
                    evidence=f"baseUrl '{aliases.base_url}' matched '{found[0]}'",
                    candidates=tuple(found),
                )
            if len(found) > 1:
                return Resolution(
                    kind=ResolutionKind.AMBIGUOUS,
                    specifier=specifier,
                    source_path=source_path,
                    resolved_path=None,
                    confidence=Confidence.LOW,
                    evidence=f"baseUrl '{aliases.base_url}' ambiguous: {', '.join(found)}",
                    candidates=tuple(found),
                )

    return Resolution(
        kind=ResolutionKind.UNRESOLVED,
        specifier=specifier,
        source_path=source_path,
        evidence=f"no alias matched after {expansions} expansions",
    )


def resolve_specifier(specifier: str, source_path: str, ctx: ResolverContext) -> Resolution:
    """Resolve an import/re-export specifier against the analysed file set.

    Never fabricates resolved relationships. Ambiguous candidates return AMBIGUOUS
    with resolved_path=None; missing targets return UNRESOLVED.
    """
    if is_python_path(source_path):
        return resolve_python_module(specifier, source_path, ctx)

    if not specifier:
        return Resolution(
            kind=ResolutionKind.UNRESOLVED,
            specifier=specifier,
            source_path=source_path,
            confidence=Confidence.NONE,
            evidence="empty specifier",
        )

    if _is_relative(specifier):
        return _resolve_relative(specifier, source_path, ctx)

    if ctx.path_aliases:
        alias_result = _resolve_alias(specifier, source_path, ctx)
        if alias_result.kind in (ResolutionKind.RESOLVED, ResolutionKind.AMBIGUOUS):
            return alias_result
        if "alias rule matched" in alias_result.evidence:
            return alias_result

    if _is_alias_like_unmatched(specifier):
        return Resolution(
            kind=ResolutionKind.UNRESOLVED,
            specifier=specifier,
            source_path=source_path,
            confidence=Confidence.NONE,
            evidence=f"unmatched alias-style or subpath specifier '{specifier}'",
        )

    package, is_builtin = _extract_package_name(specifier)
    return Resolution(
        kind=ResolutionKind.EXTERNAL,
        specifier=specifier,
        source_path=source_path,
        external_package=package,
        confidence=Confidence.HIGH,
        evidence=(
            f"Node.js built-in module '{package}'"
            if is_builtin
            else f"bare specifier classified as external package '{package}'"
        ),
        is_builtin=is_builtin,
    )


# ---------------------------------------------------------------------------
# Python module resolution (Phase 9.1). Static only: no sys.path, site-packages or imports.
# ---------------------------------------------------------------------------

PYTHON_SUFFIXES = (".py", ".pyi")
PYTHON_STDLIB: frozenset[str] = frozenset(sys.stdlib_module_names)


def is_python_path(path: str) -> bool:
    return path.endswith(PYTHON_SUFFIXES)


def _python_candidates(module_path: str, package_only: bool = False) -> list[str]:
    """CPython FileFinder order: a regular package wins over a same-named module; .py over .pyi."""
    stem = module_path.strip("/")
    package = [f"{stem}/__init__.py", f"{stem}/__init__.pyi"] if stem else ["__init__.py", "__init__.pyi"]
    return package if package_only else package + [f"{stem}.py", f"{stem}.pyi"]


def _first_python_match(module_path: str, files: frozenset[str], package_only: bool = False) -> str | None:
    return next((c for c in _python_candidates(module_path, package_only) if c in files), None)


@lru_cache(maxsize=8)
def _python_module_index(files: frozenset[str]) -> dict[str, tuple[str, ...]]:
    """Map every trailing module path ('core/x', 'app/core/x') to the source roots that provide it."""
    index: dict[str, set[str]] = defaultdict(set)
    for path in files:
        if not is_python_path(path):
            continue
        stem = path.rsplit(".", 1)[0]
        if stem.endswith("/__init__") or stem == "__init__":
            stem = stem[: -len("__init__")].rstrip("/")
        parts = stem.split("/") if stem else []
        for i in range(len(parts)):
            index["/".join(parts[i:])].add("/".join(parts[:i]))
    return {key: tuple(sorted(roots)) for key, roots in index.items()}


def resolve_python_module(specifier: str, source_path: str, ctx: ResolverContext) -> Resolution:
    """Resolve an absolute or relative Python module name against analysed repository files."""
    def result(kind, confidence, evidence, resolved=None, **extra):
        return Resolution(kind=kind, specifier=specifier, source_path=source_path, resolved_path=resolved,
                          confidence=confidence, evidence=evidence, **extra)

    dots = len(specifier) - len(specifier.lstrip("."))
    rest = specifier[dots:]
    if (not dots and not rest) or (rest and not all(part.isidentifier() for part in rest.split("."))):
        return result(ResolutionKind.UNRESOLVED, Confidence.NONE, f"invalid Python module name '{specifier}'")
    module_path = rest.replace(".", "/")
    files = ctx.file_paths

    if dots:
        base = posixpath.dirname(source_path)
        for _ in range(dots - 1):
            if not base:
                return result(ResolutionKind.UNRESOLVED, Confidence.NONE,
                              f"relative import '{specifier}' goes beyond the repository root")
            base = posixpath.dirname(base)
        target = posixpath.join(base, module_path) if module_path else base
        match = _first_python_match(target, files, package_only=not module_path)
        if match:
            return result(ResolutionKind.RESOLVED, Confidence.HIGH, f"relative module '{specifier}' -> {match}", match)
        return result(ResolutionKind.UNRESOLVED, Confidence.NONE,
                      f"relative module '{specifier}' has no matching file"
                      + (" (namespace package without __init__.py)" if not module_path else ""))

    roots = _python_module_index(files).get(module_path, ())
    # Conventional roots are exact; any other root is inferred from repository layout.
    for root, where in (("", "repository root"), ("src", "src layout")):
        if root in roots:
            match = _first_python_match(posixpath.join(root, module_path), files)
            return result(ResolutionKind.RESOLVED, Confidence.HIGH, f"module '{rest}' from {where} -> {match}", match)
    if roots:
        enclosing = [r for r in roots if source_path.startswith(r + "/")]
        if len(enclosing) == 1 or len(roots) == 1:
            root = enclosing[0] if enclosing else roots[0]
            match = _first_python_match(posixpath.join(root, module_path), files)
            reason = "contains the importing file" if enclosing else "is the only candidate"
            return result(ResolutionKind.RESOLVED, Confidence.MEDIUM,
                          f"module '{rest}' from inferred source root '{root}/' ({reason}) -> {match}", match)
        candidates = tuple(_first_python_match(posixpath.join(r, module_path), files) for r in roots[:10])
        return result(ResolutionKind.AMBIGUOUS, Confidence.LOW,
                      f"module '{rest}' exists under {len(roots)} possible source roots", candidates=candidates)

    top = rest.split(".")[0]
    if top in PYTHON_STDLIB:
        return result(ResolutionKind.EXTERNAL, Confidence.HIGH, f"Python standard library module '{top}'",
                      external_package=top, is_builtin=True)
    if top in _python_module_index(files):
        return result(ResolutionKind.UNRESOLVED, Confidence.NONE,
                      f"local package '{top}' exists but '{rest}' was not found in it")
    return result(ResolutionKind.EXTERNAL, Confidence.MEDIUM,
                  f"'{top}' is not in the repository; classified as a third-party distribution",
                  external_package=top)


def resolve_python_import(specifier: str, name: str | None, source_path: str, ctx: ResolverContext) -> Resolution:
    """`from pkg import name`: `name` is a submodule when such a file exists, else a package attribute."""
    if name and name != "*" and name.isidentifier():
        sub = specifier + name if specifier.endswith(".") else f"{specifier}.{name}"
        submodule = resolve_python_module(sub, source_path, ctx)
        if submodule.kind == ResolutionKind.RESOLVED:
            return Resolution(kind=submodule.kind, specifier=specifier, source_path=source_path,
                              resolved_path=submodule.resolved_path, confidence=submodule.confidence,
                              evidence=f"imported name '{name}' is a submodule; {submodule.evidence}")
    return resolve_python_module(specifier, source_path, ctx)


def detect_type_only_in_source(source_bytes: bytes, start_byte: int, end_byte: int) -> bool:
    """Inspect static import/export declaration text around a span for `type` modifiers.

    Reads UTF-8 source slices passively; never executes code.
    """
    if start_byte < 0 or end_byte > len(source_bytes) or start_byte > end_byte:
        return False

    try:
        item_text = source_bytes[start_byte:end_byte].decode("utf-8", errors="ignore").strip()
        if item_text.startswith("type ") or item_text.startswith("type\t"):
            return True
        line_start = source_bytes.rfind(b"\n", 0, start_byte) + 1
        stmt_start = max(line_start, source_bytes.rfind(b";", 0, start_byte) + 1)
        prefix = source_bytes[stmt_start:start_byte].decode("utf-8", errors="ignore").lstrip()
        if prefix.startswith("import type ") or prefix.startswith("import type\t"):
            return True
        if prefix.startswith("export type ") or prefix.startswith("export type\t"):
            return True
    except Exception:
        return False
    return False


def _entry_span(entry: dict[str, Any]) -> SourceSpan | None:
    if "start_line" not in entry:
        return None
    return SourceSpan(
        start_byte=int(entry.get("start_byte", 0)),
        end_byte=int(entry.get("end_byte", 0)),
        start_line=int(entry.get("start_line", 0)),
        start_column=int(entry.get("start_column", 0)),
        end_line=int(entry.get("end_line", 0)),
        end_column=int(entry.get("end_column", 0)),
    )


def resolve_structural_entries(
    entries: list[dict[str, Any]],
    file_paths: frozenset[str],
    path_aliases: PathAliasConfig | None = None,
    *,
    source_bodies: dict[str, bytes] | None = None,
    max_relationships: int = 100_000,
) -> tuple[list[ResolvedRelationship], list[dict[str, Any]]]:
    """Resolve all import, export, re-export and structural entries for an analysis run.

    Returns (relationships, diagnostics).
    Preserves provenance spans, confidence levels and explicit ambiguity/unresolved
    diagnostics without fabricating target links.
    """
    ctx = ResolverContext(file_paths=file_paths, path_aliases=path_aliases)
    relationships: list[ResolvedRelationship] = []
    diagnostics: list[dict[str, Any]] = []
    source_bodies = source_bodies or {}

    # Index symbols per file so imports, exports, and re-exports can cite target symbols
    # and distinguish type-only declarations (interface / type alias) structurally.
    symbols_by_file_and_name: dict[tuple[str, str], list[dict[str, Any]]] = defaultdict(list)
    for entry in entries:
        if entry.get("category") == "symbol":
            path = entry.get("path", "")
            name = entry.get("name")
            if path and name:
                symbols_by_file_and_name[(path, name)].append(entry)

    def _infer_type_only(
        entry: dict[str, Any],
        target_path: str | None,
        lookup_name: str | None,
        kind_str: str,
    ) -> tuple[bool, str | None, str]:
        if kind_str == "type_only":
            return True, None, "structural entry marked type_only"
        if is_python_path(entry.get("path", "")):
            return False, None, ""  # TYPE_CHECKING and .pyi imports arrive already marked type_only

        body = source_bodies.get(entry.get("path", ""))
        if body is not None:
            sb = entry.get("start_byte", -1)
            eb = entry.get("end_byte", -1)
            if detect_type_only_in_source(body, sb, eb):
                target_sid = None
                if target_path and lookup_name:
                    matches = symbols_by_file_and_name.get((target_path, lookup_name), [])
                    if len(matches) == 1 and matches[0].get("stable_id"):
                        target_sid = matches[0]["stable_id"]
                return True, target_sid, "syntax type modifier in import/export declaration"

        if target_path and lookup_name:
            matches = symbols_by_file_and_name.get((target_path, lookup_name), [])
            if matches:
                target_sid = matches[0].get("stable_id") if len(matches) == 1 else None
                kinds = {m.get("kind") for m in matches}
                if kinds.issubset({"interface", "type"}):
                    kind_label = "/".join(sorted(k for k in kinds if k))
                    return True, target_sid, f"target symbol '{lookup_name}' is structural {kind_label}"
                return False, target_sid, ""

        return False, None, ""

    for entry in entries:
        if len(relationships) >= max_relationships:
            diagnostics.append({
                "kind": "relationship_limit",
                "detail": f"stopped at {max_relationships} relationships",
            })
            break

        category = entry.get("category")
        path = entry.get("path", "")
        specifier = entry.get("specifier")
        name = entry.get("name")
        original = entry.get("original")
        kind_str = entry.get("kind", "")
        span = _entry_span(entry)

        if category == "import" and specifier is not None:
            import_kind = _classify_import_kind(kind_str)
            resolution = (resolve_python_import(specifier, original, path, ctx) if is_python_path(path)
                          else resolve_specifier(specifier, path, ctx))

            lookup = original or name
            is_type_only, target_sid, type_note = _infer_type_only(
                entry, resolution.resolved_path, lookup, kind_str,
            )
            if is_type_only and import_kind == ImportKind.NAMED and kind_str == "type_only":
                import_kind = ImportKind.TYPE_ONLY

            evidence = resolution.evidence
            if type_note:
                evidence = f"{evidence}; {type_note}" if evidence else type_note

            mode = (
                "side_effect" if import_kind == ImportKind.SIDE_EFFECT
                else "type_only" if is_type_only
                else "value"
            )

            if resolution.kind == ResolutionKind.AMBIGUOUS:
                diagnostics.append({
                    "kind": "ambiguous_reference",
                    "source_path": path,
                    "specifier": specifier,
                    "candidates": list(resolution.candidates),
                    "line": span.start_line if span else None,
                })
            elif resolution.kind == ResolutionKind.UNRESOLVED:
                diagnostics.append({
                    "kind": "unresolved_reference",
                    "source_path": path,
                    "specifier": specifier,
                    "reason": resolution.evidence,
                    "line": span.start_line if span else None,
                })

            relationships.append(ResolvedRelationship(
                source_path=path,
                target_path=resolution.resolved_path,
                relationship_type=RelationshipType.IMPORT,
                import_kind=import_kind,
                imported_name=name,
                local_name=name,
                original_name=original,
                specifier=specifier,
                external_package=resolution.external_package,
                resolution=resolution.kind,
                confidence=resolution.confidence,
                is_type_only=is_type_only,
                relationship_mode=mode,
                evidence=evidence,
                candidates=resolution.candidates,
                target_symbol_id=target_sid,
                is_builtin=resolution.is_builtin,
                span=span,
            ))

        elif category == "export" and specifier is not None:
            resolution = resolve_specifier(specifier, path, ctx)
            lookup = original or (name if name != "*" else None)
            is_type_only, target_sid, type_note = _infer_type_only(
                entry, resolution.resolved_path, lookup, kind_str,
            )
            evidence = resolution.evidence
            if type_note:
                evidence = f"{evidence}; {type_note}" if evidence else type_note

            if resolution.kind == ResolutionKind.AMBIGUOUS:
                diagnostics.append({
                    "kind": "ambiguous_reference",
                    "source_path": path,
                    "specifier": specifier,
                    "candidates": list(resolution.candidates),
                    "line": span.start_line if span else None,
                })
            elif resolution.kind == ResolutionKind.UNRESOLVED:
                diagnostics.append({
                    "kind": "unresolved_reference",
                    "source_path": path,
                    "specifier": specifier,
                    "reason": resolution.evidence,
                    "line": span.start_line if span else None,
                })

            relationships.append(ResolvedRelationship(
                source_path=path,
                target_path=resolution.resolved_path,
                relationship_type=RelationshipType.RE_EXPORT,
                imported_name=name,
                local_name=name,
                original_name=original,
                specifier=specifier,
                external_package=resolution.external_package,
                resolution=resolution.kind,
                confidence=resolution.confidence,
                is_type_only=is_type_only,
                relationship_mode="type_only" if is_type_only else "value",
                evidence=evidence,
                candidates=resolution.candidates,
                target_symbol_id=target_sid,
                is_builtin=resolution.is_builtin,
                span=span,
            ))

        elif category == "export" and specifier is None:
            lookup = original or name
            matches = symbols_by_file_and_name.get((path, lookup or ""), []) if lookup else []
            target_sid = None
            is_type_only = False
            confidence = Confidence.MEDIUM
            evidence = "local export binding"

            if len(matches) == 1 and matches[0].get("stable_id"):
                target_sid = matches[0]["stable_id"]
                confidence = Confidence.HIGH
                sym_kind = matches[0].get("kind")
                if sym_kind in {"interface", "type"}:
                    is_type_only = True
                    evidence = f"exports local {sym_kind} '{lookup}'"
                else:
                    evidence = f"exports local symbol '{lookup}'"
            elif not matches and path in source_bodies and span is not None:
                is_type_only = detect_type_only_in_source(
                    source_bodies[path], span.start_byte, span.end_byte
                )

            if kind_str == "type_only":
                is_type_only = True

            relationships.append(ResolvedRelationship(
                source_path=path,
                target_path=path,
                relationship_type=RelationshipType.EXPORT,
                imported_name=name,
                local_name=name,
                original_name=original,
                resolution=ResolutionKind.RESOLVED,
                confidence=confidence,
                is_type_only=is_type_only,
                relationship_mode="type_only" if is_type_only else "value",
                evidence=evidence,
                target_symbol_id=target_sid,
                span=span,
            ))

        elif category == "symbol" and entry.get("parent_id"):
            relationships.append(ResolvedRelationship(
                source_path=path,
                target_path=path,
                relationship_type=RelationshipType.CONTAINMENT,
                imported_name=name,
                resolution=ResolutionKind.RESOLVED,
                confidence=Confidence.HIGH,
                relationship_mode="structural",
                evidence=f"parent_id={entry['parent_id']}",
                span=span,
            ))

    return relationships, diagnostics


def _classify_import_kind(kind_str: str) -> ImportKind:
    mapping = {
        "named": ImportKind.NAMED,
        "default": ImportKind.DEFAULT,
        "namespace": ImportKind.NAMESPACE,
        "side_effect": ImportKind.SIDE_EFFECT,
        "type_only": ImportKind.TYPE_ONLY,
        "require": ImportKind.REQUIRE,
    }
    return mapping.get(kind_str, ImportKind.NAMED)
