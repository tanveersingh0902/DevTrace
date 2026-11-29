import asyncio
import hashlib
import io
import json
import socket
import zipfile
from contextlib import asynccontextmanager
from pathlib import Path

import httpx
import pytest
from pydantic import ValidationError

from app.acquisition import network
from app.acquisition.contracts import AcquisitionError
from app.acquisition.github import GitHubProvider
from app.core.config import Settings
from app.models.repository import Repository

SHA = "ab" * 20
TAG = "cd" * 20
BASE = "https://api.github.com/repos/test/repo"
DOWNLOAD = f"https://codeload.github.com/test/repo/legacy.zip/{SHA}"
META = {"id": 12, "full_name": "Test/Repo", "private": False, "visibility": "public", "default_branch": "main"}


class Chunks(httpx.AsyncByteStream):
    def __init__(self, *chunks):
        self.chunks = chunks

    async def __aiter__(self):
        for chunk in self.chunks:
            if isinstance(chunk, Exception):
                raise chunk
            yield chunk


def response(status=200, body=None, headers=None, chunks=None):
    if chunks is None:
        chunks = (json.dumps(body).encode(),)
        headers = {"Content-Type": "application/json", **(headers or {})}
    return httpx.Response(status, headers=headers, stream=Chunks(*chunks))


def ref(kind, name, obj_type="commit", sha=SHA):
    return response(body={"ref": f"refs/{kind}/{name}", "object": {"type": obj_type, "sha": sha}})


class Upstream:
    def __init__(self, root):
        self.root = root
        self.record = Repository(name="test", source_type="GITHUB", source_url="https://github.com/test/repo")
        self.settings = Settings(_env_file=None, acquisition_temp_dir=root)
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w") as fixture:
            fixture.writestr("demo/source.txt", "test data")
        self.content = buf.getvalue()
        self.routes = {
            BASE: lambda: response(body=META),
            BASE + "/git/ref/heads/main": lambda: ref("heads", "main"),
            BASE + "/git/commits/" + SHA: lambda: response(body={"sha": SHA}),
            BASE + "/zipball/" + SHA: lambda: response(302, headers={"Location": DOWNLOAD}),
            DOWNLOAD: lambda: response(headers={"content-type": "application/zip"},
                                       chunks=(self.content[:15], self.content[15:])),
        }
        self.calls = []

    @asynccontextmanager
    async def request(self, url, timeout):
        self.calls.append(url)
        yield self.routes.get(url, lambda: response(404))()

    def run(self):
        async def acquire():
            async with GitHubProvider(self.settings, self.request).acquire(self.record) as result:
                assert result.artifact.path.read_bytes() == self.content
                return result
        return asyncio.run(acquire())

    def failure(self, code, retryable=False):
        with pytest.raises(AcquisitionError) as caught:
            self.run()
        assert (str(caught.value), caught.value.retryable) == (code, retryable)
        if self.root.is_dir():
            assert list(self.root.iterdir()) == []


@pytest.fixture
def hub(tmp_path):
    return Upstream(tmp_path / "artifacts")


@pytest.mark.parametrize("kind", ["default_branch", "branch", "tag", "annotated", "commit"])
def test_resolve_pin_and_download(hub, kind):
    if kind == "commit":
        hub.record.requested_ref = SHA.upper()
    elif kind != "default_branch":
        hub.record.requested_ref = "feature/v1"
        if kind == "branch":
            hub.routes[BASE + "/git/ref/heads/feature/v1"] = lambda: ref("heads", "feature/v1")
        hub.routes[BASE + "/git/ref/tags/feature/v1"] = lambda: ref(
            "tags", "feature/v1", "tag" if kind == "annotated" else "commit", TAG if kind == "annotated" else SHA,
        )
        hub.routes[BASE + "/git/tags/" + TAG] = lambda: response(body={"sha": TAG, "object": {"type": "commit", "sha": SHA}})
    result = hub.run()
    assert result.metadata.identity == "test/repo" and result.metadata.provider_id == 12
    assert result.revision.commit_sha == SHA
    assert result.revision.kind == ("tag" if kind == "annotated" else kind)
    if kind == "branch":
        assert BASE + "/git/ref/tags/feature/v1" not in hub.calls
    assert hub.calls[-2:] == [BASE + "/zipball/" + SHA, DOWNLOAD]
    assert result.artifact.archive_sha256 == hashlib.sha256(hub.content).hexdigest()
    assert result.artifact.byte_count == len(hub.content)
    assert not result.artifact.path.parent.exists()


@pytest.mark.parametrize("status,changes,headers,code,retryable", [
    (404, {}, {}, "repository_not_found", False),
    (200, {"private": True}, {}, "repository_not_public", False),
    (200, {"visibility": "internal"}, {}, "repository_not_public", False),
    (200, {"full_name": "other/repo"}, {}, "identity_changed", False),
    (301, {}, {"location": BASE + "2"}, "identity_changed", False),
    (200, {"default_branch": "../bad"}, {}, "invalid_source_ref", False),
    (200, {"id": True}, {}, "invalid_upstream_response", False),
    (403, {}, {"x-ratelimit-remaining": "0"}, "rate_limited", True),
    (403, {}, {"retry-after": "60"}, "rate_limited", True),
    (403, {"message": "secondary rate limit"}, {}, "rate_limited", True),
    (429, {}, {}, "rate_limited", True),
    (503, {}, {}, "upstream_unavailable", True),
])
def test_metadata_failures(hub, status, changes, headers, code, retryable):
    hub.routes[BASE] = lambda: response(status, META | changes, headers)
    hub.failure(code, retryable)
    assert hub.calls == [BASE]


@pytest.mark.parametrize("variant", ["missing", "wrong_ref", "wrong_sha", "invalid_sha", "tag_cycle"])
def test_unverified_revisions(hub, variant):
    hub.record.requested_ref = "missing"
    if variant == "wrong_ref":
        hub.routes[BASE + "/git/ref/heads/missing"] = lambda: ref("heads", "missing-prefix")
    elif variant in {"wrong_sha", "invalid_sha"}:
        hub.record.requested_ref = SHA
        hub.routes[BASE + "/git/commits/" + SHA] = lambda: response(body={"sha": TAG if variant == "wrong_sha" else "abc"})
    elif variant == "tag_cycle":
        hub.routes[BASE + "/git/ref/tags/missing"] = lambda: ref("tags", "missing", "tag", TAG)
        hub.routes[BASE + "/git/tags/" + TAG] = lambda: response(body={"sha": TAG, "object": {"type": "tag", "sha": TAG}})
    hub.failure("unresolved_revision" if variant == "missing" else "invalid_upstream_response")


@pytest.mark.parametrize("variant,code,retryable", [
    ("oversized", "download_size_exceeded", False), ("declared_large", "download_size_exceeded", False),
    ("short", "incomplete_download", True), ("long", "incomplete_download", True),
    ("truncated", "incomplete_download", True), ("type", "invalid_upstream_response", False),
    ("encoding", "invalid_upstream_response", False), ("status", "invalid_upstream_response", False),
    ("bad_length", "invalid_upstream_response", False), ("bad_magic", "invalid_upstream_response", False),
])
def test_archive_failures(hub, variant, code, retryable):
    headers = {"content-type": "application/zip"}
    body = hub.content
    if variant == "oversized":
        hub.settings.acquisition_max_bytes = len(body) - 1
    elif variant in {"short", "long", "declared_large", "bad_length"}:
        headers["content-length"] = {"short": str(len(body) + 1), "long": str(len(body) - 1),
                                     "declared_large": str(2**30), "bad_length": "-1"}[variant]
    elif variant == "truncated":
        body = body[:-1]
    elif variant == "type":
        headers["content-type"] = "text/html"
    elif variant == "encoding":
        headers["content-encoding"] = "gzip"
    elif variant == "bad_magic":
        body = b"not a zip"
    hub.routes[DOWNLOAD] = lambda: response(206 if variant == "status" else 200, headers=headers, chunks=(body,))
    hub.failure(code, retryable)


@pytest.mark.parametrize("location", [
    "http://codeload.github.com/test/repo/legacy.zip/" + SHA, DOWNLOAD + "?x=y", DOWNLOAD + "#",
    DOWNLOAD.replace("codeload.", "user@codeload."), DOWNLOAD.replace(".com/", ".com:443/"),
    DOWNLOAD.replace("test/repo", "other/repo"), DOWNLOAD.replace(SHA, "main"),
    DOWNLOAD.replace("codeload.github.com", "127.0.0.1"),
])
def test_redirect_policy(hub, location):
    hub.routes[BASE + "/zipball/" + SHA] = lambda: response(302, headers={"location": location})
    hub.failure("prohibited_destination")
    assert location not in hub.calls


def test_redirect_budget(hub):
    hub.routes[DOWNLOAD] = lambda: response(302, headers={"location": DOWNLOAD})
    hub.failure("prohibited_destination")
    assert hub.calls.count(DOWNLOAD) == 1


def test_isolation_and_consumer_cleanup(hub):
    async def verify():
        provider = GitHubProvider(hub.settings, hub.request)
        with pytest.raises(RuntimeError):
            async with provider.acquire(hub.record) as first, provider.acquire(hub.record) as second:
                assert first.artifact.path.parent != second.artifact.path.parent
                assert first.artifact.path.exists() and second.artifact.path.exists()
                raise RuntimeError("consumer failed")
        assert list(hub.root.iterdir()) == []
    asyncio.run(verify())


def test_storage_failure(hub):
    hub.root.write_text("occupied")
    hub.failure("temporary_storage_failure", True)


def test_deadline_and_cancellation(hub):
    async def verify():
        started = asyncio.Event()

        @asynccontextmanager
        async def stalled(url, timeout):
            started.set()
            await asyncio.Event().wait()
            yield

        provider = GitHubProvider(hub.settings, stalled)
        async def run():
            async with provider.acquire(hub.record):
                pytest.fail("unexpected artifact")
        task = asyncio.create_task(run())
        await started.wait()
        task.cancel()
        with pytest.raises(asyncio.CancelledError):
            await task
        hub.settings.acquisition_timeout_seconds = 0.01
        with pytest.raises(AcquisitionError, match="network_timeout"):
            await run()
        assert list(hub.root.iterdir()) == []
    asyncio.run(verify())


@pytest.mark.parametrize("address", ["127.0.0.1", "10.0.0.1", "169.254.1.1", "100.64.0.3", "224.0.0.1", "0.0.0.0"])
def test_reject_mixed_dns_answers(monkeypatch, address):
    async def verify():
        async def resolve(*args, **kwargs):
            return [(socket.AF_INET, 1, 6, "", (ip, 443)) for ip in ("140.82.112.5", address)]
        monkeypatch.setattr(asyncio.get_running_loop(), "getaddrinfo", resolve)
        with pytest.raises(AcquisitionError, match="prohibited_destination"):
            await network.public_address("api.github.com")
    asyncio.run(verify())


@pytest.mark.parametrize("mode", ["success", "interrupted", "timeout"])
def test_pinned_transport(monkeypatch, hub, mode):
    real_client = httpx.AsyncClient
    requests = []

    async def resolve(host):
        return "140.82.112.5"

    def handle(request):
        host = request.headers["host"]
        assert request.url.host == "140.82.112.5"
        assert request.extensions["sni_hostname"] == host
        assert "authorization" not in request.headers and "cookie" not in request.headers
        assert ("x-github-api-version" in request.headers) == (host == "api.github.com")
        url = str(request.url.copy_with(host=host))
        requests.append(url)
        if url == DOWNLOAD and mode != "success":
            error = httpx.ReadTimeout("private details") if mode == "timeout" else httpx.RemoteProtocolError("private details")
            return response(headers={"content-type": "application/zip"}, chunks=(b"PK", error))
        return hub.routes[url]()

    def client(**kwargs):
        assert kwargs["verify"] and not kwargs["trust_env"] and not kwargs["follow_redirects"]
        return real_client(transport=httpx.MockTransport(handle), **kwargs)

    monkeypatch.setattr(network, "public_address", resolve)
    monkeypatch.setattr(httpx, "AsyncClient", client)
    hub.request = network.github_request
    if mode == "success":
        hub.run()
    else:
        hub.failure("network_timeout" if mode == "timeout" else "incomplete_download", True)
    assert requests[-1] == DOWNLOAD


@pytest.mark.parametrize("field,value", [
    ("github_api_timeout_seconds", 0), ("github_download_timeout_seconds", -1),
    ("acquisition_timeout_seconds", float("nan")), ("github_max_redirects", 4),
    ("acquisition_max_bytes", 0), ("acquisition_temp_dir", Path("relative")),
])
def test_configuration_bounds(field, value):
    with pytest.raises(ValidationError):
        Settings(_env_file=None, **{field: value})


@pytest.mark.parametrize("field,value,code", [
    ("source_type", "ZIP_UPLOAD", "invalid_source"),
    ("source_url", "https://example.org/test/repo", "invalid_source"),
    ("requested_ref", "../main", "invalid_source_ref"),
])
def test_revalidate_registration_before_network(hub, field, value, code):
    setattr(hub.record, field, value)
    hub.failure(code)
    assert not hub.calls
