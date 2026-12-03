"""Build and verify release artifacts (Phase 15). Packages only; it never tags, pushes or publishes.

    python scripts/release.py build --out release/      # after `npm ci && npm run build` in frontend/
    python scripts/release.py verify release/           # re-hash every artifact against SHA256SUMS

`build` checks that every version string agrees, then writes:
  devtrace-<version>-source.tar.gz        the files git tracks (plus new, unignored files), no build output
  devtrace-<version>-frontend-dist.tar.gz the production frontend build (frontend/dist)
  SHA256SUMS                              sha256sum-compatible checksums of the above
Archives are reproducible: sorted entries, owner 0:0, modes from git, and every timestamp set to the HEAD commit
time (or SOURCE_DATE_EPOCH), so the same tree always yields the same checksums.
"""
from __future__ import annotations

import argparse
import gzip
import hashlib
import io
import json
import os
import re
import subprocess
import sys
import tarfile
import tomllib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
# Never shipped, even if present and unignored: local state, credentials and build output.
EXCLUDED = re.compile(r"(^|/)(\.env|\.local|node_modules|\.venv|dist|__pycache__|\.pytest_cache)(/|$)")


def versions() -> dict[str, str]:
    package = json.loads((ROOT / "frontend/package.json").read_text(encoding="utf-8"))
    lock = json.loads((ROOT / "frontend/package-lock.json").read_text(encoding="utf-8"))
    init = (ROOT / "backend/app/__init__.py").read_text(encoding="utf-8")
    return {
        "backend/pyproject.toml": tomllib.loads((ROOT / "backend/pyproject.toml").read_text(encoding="utf-8"))["project"]["version"],
        "backend/app/__init__.py": re.search(r'__version__ = "([^"]+)"', init).group(1),
        "frontend/package.json": package["version"],
        "frontend/package-lock.json": lock["version"],
    }


def pep440(version: str) -> str:
    """0.9.0-rc.1 (npm/SemVer) and 0.9.0rc1 (Python) name the same release."""
    return re.sub(r"-?(a|b|rc)\.?(\d+)$", r"\1\2", version.replace("-alpha.", "a").replace("-beta.", "b"))


def check_versions() -> str:
    found = versions()
    normalized = {pep440(value) for value in found.values()}
    if len(normalized) != 1:
        raise SystemExit("Version mismatch: " + json.dumps(found, indent=2))
    return found["frontend/package.json"]


def git(*args: str) -> str:
    return subprocess.run(["git", *args], cwd=ROOT, capture_output=True, text=True, check=True).stdout


def index_eol() -> dict[str, str]:
    """git's stored line-ending class per tracked file ("lf", "crlf", "mixed", "-text" or "none")."""
    eol = {}
    for line in git("ls-files", "--eol", "-z").split("\0"):
        if line:
            meta, path = line.split("\t", 1)
            eol[path] = meta.split()[0].removeprefix("i/")
    return eol


def normalized(path: Path, stored: str | None) -> bytes:
    """Ship what git stores, not this checkout's line endings: core.autocrlf rewrites LF files to CRLF on Windows,
    and a CRLF shell script fails on Linux. Binary files (and anything git keeps as CRLF) are left byte for byte."""
    data = path.read_bytes()
    text = stored == "lf" or (stored is None and b"\0" not in data[:8192])
    return data.replace(b"\r\n", b"\n") if text else data


def source_files() -> list[tuple[str, int]]:
    modes = {}
    for line in git("ls-files", "-s", "-z").split("\0"):
        if line:
            meta, path = line.split("\t", 1)
            modes[path] = 0o755 if meta.split()[0] == "100755" else 0o644
    names = git("ls-files", "-z", "--cached", "--others", "--exclude-standard").split("\0")
    files = []
    for name in sorted(set(filter(None, names))):
        if EXCLUDED.search(name) or not (ROOT / name).is_file():
            continue  # deleted in the working tree, or excluded above
        files.append((name, modes.get(name, 0o755 if name.endswith((".sh",)) else 0o644)))
    return files


def archive(target: Path, prefix: str, entries: list[tuple[str, Path, int]], mtime: int,
            eol: dict[str, str] | None = None) -> None:
    raw = io.BytesIO()
    with tarfile.open(fileobj=raw, mode="w", format=tarfile.PAX_FORMAT) as tar:
        for name, path, mode in entries:
            data = normalized(path, eol.get(name)) if eol is not None else path.read_bytes()
            info = tarfile.TarInfo(prefix + "/" + name)
            info.size, info.mtime, info.mode = len(data), mtime, mode
            info.uid = info.gid = 0
            info.uname = info.gname = ""
            tar.addfile(info, io.BytesIO(data))
    with target.open("wb") as handle, gzip.GzipFile(filename="", fileobj=handle, mode="wb", mtime=mtime) as zipped:
        zipped.write(raw.getvalue())


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def build(out: Path) -> None:
    version = check_versions()
    dist = ROOT / "frontend/dist"
    if not (dist / "index.html").is_file():
        raise SystemExit("frontend/dist is missing: run `npm ci && npm run build` in frontend/ first")
    mtime = int(os.environ.get("SOURCE_DATE_EPOCH") or git("log", "-1", "--format=%ct").strip())
    out.mkdir(parents=True, exist_ok=True)
    name = "devtrace-" + version
    source = out / (name + "-source.tar.gz")
    archive(source, name, [(path, ROOT / path, mode) for path, mode in source_files()], mtime, index_eol())
    frontend = out / (name + "-frontend-dist.tar.gz")
    built = sorted(p for p in dist.rglob("*") if p.is_file() and not p.name.endswith(".map"))
    archive(frontend, name + "-frontend-dist", [(p.relative_to(dist).as_posix(), p, 0o644) for p in built], mtime)
    sums = [f"{sha256(path)}  {path.name}" for path in (source, frontend)]
    # LF on every platform: a Windows build would otherwise write CRLF, and `sha256sum -c` then looks for "name\r".
    (out / "SHA256SUMS").write_text("\n".join(sums) + "\n", encoding="utf-8", newline="\n")
    print(json.dumps({"version": version, "source_date_epoch": mtime, "artifacts": sums}, indent=2))


def verify(out: Path) -> None:
    failures = 0
    for line in (out / "SHA256SUMS").read_text(encoding="utf-8").splitlines():
        digest, name = line.split("  ", 1)
        ok = (out / name).is_file() and sha256(out / name) == digest
        failures += not ok
        print(("OK  " if ok else "FAIL") + "  " + name)
    sys.exit(1 if failures else 0)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("versions", help="print every version string and fail on a mismatch")
    sub.add_parser("build").add_argument("--out", type=Path, default=ROOT / "release")
    sub.add_parser("verify").add_argument("out", type=Path)
    args = parser.parse_args()
    if args.command == "versions":
        print(json.dumps(versions(), indent=2))
        check_versions()
    elif args.command == "build":
        build(args.out)
    else:
        verify(args.out)


if __name__ == "__main__":
    main()
