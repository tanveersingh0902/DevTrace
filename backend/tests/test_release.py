"""Phase 15: every published version string names the same release (scripts/release.py enforces this too)."""
import json
import re
import tomllib
from pathlib import Path

from app import __version__

ROOT = Path(__file__).resolve().parents[2]


def pep440(version: str) -> str:
    return re.sub(r"-?(a|b|rc)\.?(\d+)$", r"\1\2", version.replace("-alpha.", "a").replace("-beta.", "b"))


def test_release_versions_agree():
    project = tomllib.loads((ROOT / "backend/pyproject.toml").read_text(encoding="utf-8"))["project"]["version"]
    package = json.loads((ROOT / "frontend/package.json").read_text(encoding="utf-8"))["version"]
    lock = json.loads((ROOT / "frontend/package-lock.json").read_text(encoding="utf-8"))["version"]
    assert __version__ == project
    assert {pep440(project), pep440(package), pep440(lock)} == {project}


def test_hashed_locks_cover_every_runtime_dependency():
    # A dependency added to pyproject.toml without regenerating the lock would install unhashed in production.
    declared = tomllib.loads((ROOT / "backend/pyproject.toml").read_text(encoding="utf-8"))["project"]["dependencies"]
    names = {re.split(r"[<>=\[;! ]", item, maxsplit=1)[0].lower().replace("_", "-") for item in declared}
    for lock in ("requirements.lock", "requirements-dev.lock"):
        text = (ROOT / "backend" / lock).read_text(encoding="utf-8")
        locked = {line.split("==")[0].lower() for line in text.splitlines() if re.match(r"^[A-Za-z0-9]", line)}
        assert names <= locked, (lock, sorted(names - locked))
        entries = re.split(r"\n(?=[A-Za-z0-9])", text.split("\n", 1)[1])
        unhashed = [entry.split()[0] for entry in entries if re.match(r"[A-Za-z0-9]", entry) and "--hash=sha256:" not in entry]
        assert not unhashed, (lock, unhashed)
