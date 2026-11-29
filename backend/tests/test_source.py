import asyncio
import hashlib
import io
import zipfile
from concurrent.futures import ThreadPoolExecutor
from uuid import UUID

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.acquisition.zip import ZipProvider
from app.core.config import Settings
from app.core.errors import ApplicationError
from app.models import RepositorySnapshot
from app.schemas.repositories import RepositoryCreate
from app.services.projects import Projects
from app.source.archive import extract
from app.source.service import SnapshotProcessor
from app.source.storage import LocalStorage


def archive(entries, compression=zipfile.ZIP_STORED):
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", compression=compression) as output:
        for name, value in entries:
            output.writestr(name, value)
    return buffer.getvalue()


async def chunks(data):
    for offset in range(0, len(data), 7):
        yield data[offset:offset + 7]


@pytest.fixture
def settings(tmp_path):
    return Settings(_env_file=None, acquisition_temp_dir=tmp_path / "tmp",
                    snapshot_storage_root=tmp_path / "storage")


@pytest.mark.parametrize("name", ["../x", "/x", "a/../../x", "a\\b", "CON", "a/NUL.txt",
                                 "a:x", "a.", "a ", "a//b", "LPT1.txt", "a/./b"])
def test_unsafe_paths(settings, tmp_path, name):
    path = tmp_path / "archive.zip"
    encoded = archive([(name, "data")])
    if chr(92) in name:
        encoded = encoded.replace(name.replace(chr(92), "/").encode(), name.encode())
    path.write_bytes(encoded)
    with pytest.raises(ApplicationError):
        extract(path, tmp_path / "out", settings)


@pytest.mark.parametrize("entries", [
    [("x", "a"), ("X", "b")], [("x", "a"), ("x/a", "b")],
    [("A/x", "a"), ("a/y", "b")], [("x", "a"), ("x", "b")],
])
def test_conflicts(settings, tmp_path, entries):
    path = tmp_path / "archive.zip"
    path.write_bytes(archive(entries))
    with pytest.raises(ApplicationError):
        extract(path, tmp_path / "out", settings)


def test_digest_and_normalization(settings, tmp_path):
    results = []
    for index, (entries, compression, github) in enumerate([
        ([("a.txt", "a"), (".hidden", "b")], 0, False),
        ([(".hidden", "b"), ("a.txt", "a")], 8, False),
        ([("root/.hidden", "b"), ("root/a.txt", "a")], 8, True),
    ]):
        path = tmp_path / f"{index}.zip"
        path.write_bytes(archive(entries, compression))
        results.append(extract(path, tmp_path / f"out{index}", settings, github))
    assert len({result.digest for result in results}) == 1
    assert results[0].total_size == 2
    assert results[0].entries[0]["path"] == ".hidden"


@pytest.mark.parametrize("field,value", [("source_max_bytes", 1), ("source_max_file_bytes", 1),
                                       ("source_max_entries", 1), ("source_max_depth", 1),
                                       ("source_max_path", 2), ("source_temp_max_bytes", 1)])
def test_limits(settings, tmp_path, field, value):
    setattr(settings, field, value)
    path = tmp_path / "archive.zip"
    path.write_bytes(archive([("folder/a", "abc"), ("b", "abc")]))
    with pytest.raises(ApplicationError):
        extract(path, tmp_path / "out", settings)


def test_zip_provider_cleanup(settings):
    data = archive([("a", "content")])
    source = RepositoryCreate(name="ZIP", source_type="ZIP_UPLOAD")
    async def verify():
        async with ZipProvider(settings, chunks(data)).acquire(source) as acquired:
            assert acquired.artifact.byte_count == len(data)
            assert acquired.artifact.archive_sha256 == hashlib.sha256(data).hexdigest()
            path = acquired.artifact.path
        assert not path.exists()
    asyncio.run(verify())


@pytest.mark.postgres
def test_upload_publish_and_scope(workspace, pg_engine, settings):
    api, project, ids, headers = workspace
    api.app.state.settings.snapshot_storage_root = settings.snapshot_storage_root
    api.app.state.settings.acquisition_temp_dir = settings.acquisition_temp_dir
    url = project + "/repositories"
    row = api.post(url, headers=headers["OWNER"], json={"name": "ZIP", "source_type": "ZIP_UPLOAD"}).json()
    item = url + "/" + row["id"]
    data = archive([("a.txt", "content")])
    for role, status in [("MEMBER", 403), ("VIEWER", 403), ("outside", 404)]:
        assert api.post(item + "/upload", headers=headers[role], files={"file": ("source.zip", data)}).status_code == status
    uploaded = api.post(item + "/upload", headers=headers["OWNER"], files={"file": ("source.zip", data)})
    assert uploaded.status_code == 201, uploaded.text
    assert uploaded.json()["status"] == "STAGED"
    assert api.get(item + "/snapshots", headers=headers["VIEWER"]).json()["items"] == []
    with Session(pg_engine, expire_on_commit=False) as db:
        service = SnapshotProcessor(Projects(db, UUID(ids["OWNER"]), "snapshot-test"), settings)
        first = asyncio.run(service.process(UUID(row["project_id"]), UUID(row["id"]), ZipProvider(settings, chunks(data))))
        second = asyncio.run(service.process(UUID(row["project_id"]), UUID(row["id"]), ZipProvider(settings, chunks(data))))
        assert first.id == second.id
        assert first.source_revision is None
        assert len(db.scalars(select(RepositorySnapshot)).all()) == 1
        target = settings.snapshot_storage_root / first.storage_ref
        assert (target / "tree" / "a.txt").read_text() == "content"
    listed = api.get(item + "/snapshots", headers=headers["VIEWER"])
    assert listed.status_code == 200 and len(listed.json()["items"]) == 1
    assert "storage_ref" not in listed.text
    assert api.get(item + "/snapshots/" + str(first.id), headers=headers["outside"]).status_code == 404


@pytest.mark.parametrize("kind", ["link", "encrypted", "truncated", "crc"])
def test_invalid_entries(settings, tmp_path, kind):
    info = zipfile.ZipInfo("file")
    if kind == "link":
        info.create_system = 3
        info.external_attr = 0o120777 << 16
    data = archive([(info, "content")])
    if kind == "encrypted":
        data = bytearray(data)
        data[6] |= 1
        central = data.index(b"PK\x01\x02")
        data[central + 8] |= 1
    elif kind == "truncated":
        data = data[:-10]
    elif kind == "crc":
        data = data.replace(b"content", b"changed")
    path = tmp_path / "bad.zip"
    path.write_bytes(data)
    with pytest.raises(ApplicationError):
        extract(path, tmp_path / "out", settings)


def test_upload_interruption_and_limits(settings):
    source = RepositoryCreate(name="ZIP", source_type="ZIP_UPLOAD")
    async def interrupted():
        yield b"PK"
        raise RuntimeError("disconnected")
    async def verify():
        with pytest.raises(RuntimeError):
            async with ZipProvider(settings, interrupted()).acquire(source):
                pytest.fail("accepted")
        settings.zip_upload_max_bytes = 2
        with pytest.raises(ApplicationError):
            async with ZipProvider(settings, chunks(b"large")).acquire(source):
                pytest.fail("accepted")
        assert list(settings.acquisition_temp_dir.iterdir()) == []
    asyncio.run(verify())


@pytest.mark.postgres
@pytest.mark.parametrize("failure", ["audit", "filesystem"])
def test_publication_failure_cleanup(workspace, pg_engine, settings, monkeypatch, failure):
    api, project, ids, headers = workspace
    row = api.post(project + "/repositories", headers=headers["OWNER"],
                   json={"name": "ZIP", "source_type": "ZIP_UPLOAD"}).json()
    def fail(*args, **kwargs):
        raise OSError("injected failure")
    if failure == "filesystem":
        monkeypatch.setattr(LocalStorage, "publish", fail)
    else:
        monkeypatch.setattr("app.source.service.record_repository_event", fail)
    with Session(pg_engine, expire_on_commit=False) as db:
        processor = SnapshotProcessor(Projects(db, UUID(ids["OWNER"]), "failure-test"), settings)
        with pytest.raises(OSError):
            asyncio.run(processor.process(UUID(row["project_id"]), UUID(row["id"]),
                                          ZipProvider(settings, chunks(archive([("a", "content")])))))
        assert db.scalar(select(RepositorySnapshot.id)) is None
    assert list(settings.snapshot_storage_root.iterdir()) == []


@pytest.mark.postgres
def test_concurrent_publication(workspace, pg_engine, settings):
    api, project, ids, headers = workspace
    row = api.post(project + "/repositories", headers=headers["OWNER"],
                   json={"name": "ZIP", "source_type": "ZIP_UPLOAD"}).json()
    data = archive([("a", "same")])
    def publish():
        with Session(pg_engine, expire_on_commit=False) as db:
            service = SnapshotProcessor(Projects(db, UUID(ids["OWNER"]), "concurrent"), settings)
            result = asyncio.run(service.process(UUID(row["project_id"]), UUID(row["id"]),
                                                 ZipProvider(settings, chunks(data))))
            return result.id
    with ThreadPoolExecutor(max_workers=2) as executor:
        results = list(executor.map(lambda _: publish(), range(2)))
    assert results[0] == results[1]
    assert len(list(settings.snapshot_storage_root.iterdir())) == 1
