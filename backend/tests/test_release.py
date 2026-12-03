"""Phase 15: every published version string names the same release (scripts/release.py enforces this too)."""
import json
import re
import tomllib
from pathlib import Path

from packaging.version import Version

from app import __version__

# The newest version published on GitHub (tag v0.8.0, 2026-11-30). Update it after each release is published.
LATEST_PUBLISHED = "0.8.0"
ROOT = Path(__file__).resolve().parents[2]


def pep440(version: str) -> str:
    return re.sub(r"-?(a|b|rc)\.?(\d+)$", r"\1\2", version.replace("-alpha.", "a").replace("-beta.", "b"))


def test_release_versions_agree():
    project = tomllib.loads((ROOT / "backend/pyproject.toml").read_text(encoding="utf-8"))["project"]["version"]
    package = json.loads((ROOT / "frontend/package.json").read_text(encoding="utf-8"))["version"]
    lock = json.loads((ROOT / "frontend/package-lock.json").read_text(encoding="utf-8"))["version"]
    assert __version__ == project
    assert {pep440(project), pep440(package), pep440(lock)} == {project}


def test_release_version_follows_published_history():
    # A candidate numbered below a published release (as 0.2.0-rc.1 was, after v0.8.0) sorts before it.
    assert Version(__version__) > Version(LATEST_PUBLISHED)


def test_changelog_and_release_notes_name_the_release():
    package = json.loads((ROOT / "frontend/package.json").read_text(encoding="utf-8"))["version"]
    changelog = (ROOT / "CHANGELOG.md").read_text(encoding="utf-8")
    first = re.search(r"^## \[([^\]]+)\]", changelog, re.M)
    assert first and first.group(1) == package
    assert f"[{LATEST_PUBLISHED}]" in changelog  # published history is kept, not rewritten
    notes = (ROOT / "docs/RELEASE_NOTES.md").read_text(encoding="utf-8").splitlines()[0]
    assert notes.startswith(f"# DevTrace {package} ")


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
