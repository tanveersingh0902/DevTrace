import pytest
from pydantic import ValidationError

from app.schemas.repositories import RepositoryCreate, RepositoryUpdate

GITHUB = {"name": "API", "source_type": "GITHUB", "source_url": "https://github.com/octo/demo"}


@pytest.mark.parametrize("value", [
    "https://a:secret@github.com/o/r", "https://github.com.evil.example/o/r",
    "https://github.com:443/o/r", "http://github.com/o/r", "ssh://github.com/o/r",
    "https://github.com/o/r?token=hidden", "https://github.com/o/r#", "https://github.com/o",
    "https://github.com/-o/r", "https://github.com/a--b/r", "https://github.com/o/..",
    "https://github.com/o/%2F", "https://github.com/o/r/tree/main", "https://github.com/o/.git",
    "https://github.com/o/r\n", "https://github.com/o/r.git.git",
])
def test_invalid_github_url(value):
    with pytest.raises(ValidationError):
        RepositoryCreate(**(GITHUB | {"source_url": value}))


@pytest.mark.parametrize("ref", ["", "../main", "-x", "a//b", "a/.b", "x.lock", "a@{1}", "a b", "x/"])
def test_invalid_ref(ref):
    with pytest.raises(ValidationError):
        RepositoryCreate(**GITHUB, requested_ref=ref)


@pytest.mark.parametrize("fields", [
    {"source_type": "ZIP_UPLOAD"}, {"source_type": "ZIP_UPLOAD", "source_url": None, "requested_ref": "main"},
    {"source_url": None}, {"source_type": "OTHER"}, {"status": "READY"}, {"name": " "}, {"name": "../path"},
])
def test_invalid_metadata(fields):
    with pytest.raises(ValidationError):
        RepositoryCreate(**(GITHUB | fields))


@pytest.mark.parametrize("fields", [{}, {"status": "READY"}, {"created_by": "x"}, {"name": None},
                                    {"source_type": "ZIP_UPLOAD"}, {"requested_ref": "other"}])
def test_invalid_patch(fields):
    with pytest.raises(ValidationError):
        RepositoryUpdate(**fields)


def test_canonical_metadata():
    data = RepositoryCreate(**(GITHUB | {"source_url": "HTTPS://GitHub.com/Octo/Demo.Git/"}),
                            requested_ref="feature/v1.2")
    assert data.source_url == GITHUB["source_url"]
    assert data.requested_ref == "feature/v1.2"
    assert RepositoryCreate(name="ZIP", source_type="ZIP_UPLOAD").source_url is None
