"""Public GitHub REST adapter. All upstream-derived values are checked before reuse."""

import asyncio
import hashlib
import json
import re
from collections.abc import Callable
from contextlib import AbstractAsyncContextManager, asynccontextmanager
from pathlib import Path

import httpx
from pydantic import ValidationError

from app.acquisition.contracts import Acquisition, AcquisitionError, Artifact, Metadata, Revision, temporary_artifact
from app.acquisition.network import github_request
from app.core.config import Settings
from app.models.repository import Repository, SourceType
from app.schemas.repositories import RepositoryCreate

API = "https://api.github.com/repos/"
SHA = re.compile(r"[0-9a-fA-F]{40}")
Request = Callable[[str, float], AbstractAsyncContextManager[httpx.Response]]


def checked_sha(value: object) -> str:
    if not isinstance(value, str) or not SHA.fullmatch(value):
        raise AcquisitionError("invalid_upstream_response")
    return value.lower()


async def check_status(response: httpx.Response, missing: str):
    status = response.status_code
    if status == 404:
        raise AcquisitionError(missing)
    if status == 429 or (status == 403 and ("retry-after" in response.headers
                                            or response.headers.get("x-ratelimit-remaining") == "0")):
        raise AcquisitionError("rate_limited")
    if status == 403:
        # Secondary limits may only be identified in the response message.
        prefix = bytearray()
        async for chunk in response.aiter_raw():
            prefix.extend(chunk[:4096 - len(prefix)])
            if len(prefix) == 4096:
                break
        if b"rate limit" in prefix.lower():
            raise AcquisitionError("rate_limited")
    if status >= 500:
        raise AcquisitionError("upstream_unavailable")
    if status != 200:
        raise AcquisitionError("invalid_upstream_response")
    if response.headers.get("content-encoding", "identity").lower() != "identity":
        raise AcquisitionError("invalid_upstream_response")


def length_hint(response: httpx.Response, limit: int) -> int | None:
    value = response.headers.get("content-length")
    if value is None:
        return None
    if not re.fullmatch(r"[0-9]{1,19}", value):
        raise AcquisitionError("invalid_upstream_response")
    size = int(value)
    if size > limit:
        raise AcquisitionError("download_size_exceeded")
    return size


class GitHubProvider:
    def __init__(self, settings: Settings, request: Request = github_request):
        self.settings = settings
        self.request = request

    async def _json(self, path: str, missing: str) -> dict:
        async with self.request(API + path, self.settings.github_api_timeout_seconds) as response:
            if response.is_redirect:
                raise AcquisitionError("identity_changed")
            await check_status(response, missing)
            if response.headers.get("content-type", "").split(";")[0] != "application/json":
                raise AcquisitionError("invalid_upstream_response")
            limit = 1024 * 1024
            expected = length_hint(response, limit)
            data = bytearray()
            async for chunk in response.aiter_raw():
                if len(data) + len(chunk) > limit:
                    raise AcquisitionError("invalid_upstream_response")
                data.extend(chunk)
            if expected is not None and len(data) != expected:
                raise AcquisitionError("incomplete_download")
        try:
            value = json.loads(data)
        except (ValueError, UnicodeError, RecursionError):
            raise AcquisitionError("invalid_upstream_response") from None
        if not isinstance(value, dict):
            raise AcquisitionError("invalid_upstream_response")
        return value

    async def _metadata(self, identity: str) -> Metadata:
        data = await self._json(identity, "repository_not_found")
        if data.get("private") is True or data.get("visibility") in ("private", "internal"):
            raise AcquisitionError("repository_not_public")
        if data.get("private") is not False or data.get("visibility") != "public":
            raise AcquisitionError("invalid_upstream_response")
        name = data.get("full_name")
        if not isinstance(name, str) or not name.isascii() or name.lower() != identity:
            raise AcquisitionError("identity_changed")
        branch, identifier = data.get("default_branch"), data.get("id")
        if type(identifier) is not int or identifier <= 0 or not isinstance(branch, str) or not branch:
            raise AcquisitionError("invalid_upstream_response")
        return Metadata(identity, identifier, branch)

    async def _reference(self, identity: str, kind: str, ref: str) -> str:
        label = f"{kind}/{ref}"
        data = await self._json(f"{identity}/git/ref/{label}", "unresolved_revision")
        if data.get("ref") != "refs/" + label:
            raise AcquisitionError("invalid_upstream_response")
        obj = data.get("object")
        seen = set()
        while isinstance(obj, dict):
            sha = checked_sha(obj.get("sha"))
            if obj.get("type") == "commit":
                return sha
            if kind != "tags" or obj.get("type") != "tag" or sha in seen or len(seen) >= 8:
                break
            seen.add(sha)
            tag = await self._json(f"{identity}/git/tags/{sha}", "unresolved_revision")
            if checked_sha(tag.get("sha")) != sha:
                raise AcquisitionError("invalid_upstream_response")
            obj = tag.get("object")
        raise AcquisitionError("invalid_upstream_response")

    async def _revision(self, metadata: Metadata, requested: str | None) -> Revision:
        ref = requested or metadata.default_branch
        try:
            RepositoryCreate.valid_ref(ref)
        except ValueError:
            raise AcquisitionError("invalid_source_ref") from None
        if requested and SHA.fullmatch(ref):
            kind, sha = "commit", ref.lower()
        else:
            kind = "branch" if requested else "default_branch"
            try:
                sha = await self._reference(metadata.identity, "heads", ref)
            except AcquisitionError as exc:
                if not requested or exc.code != "unresolved_revision":
                    raise
                kind = "tag"
                sha = await self._reference(metadata.identity, "tags", ref)
        commit = await self._json(f"{metadata.identity}/git/commits/{sha}", "unresolved_revision")
        if checked_sha(commit.get("sha")) != sha:
            raise AcquisitionError("invalid_upstream_response")
        return Revision(kind, ref, sha)

    async def _archive(self, identity: str, sha: str, path: Path) -> Artifact:
        url = f"{API}{identity}/zipball/{sha}"
        destination = f"https://codeload.github.com/{identity}/legacy.zip/{sha}"
        for hop in range(self.settings.github_max_redirects + 1):
            async with self.request(url, self.settings.github_download_timeout_seconds) as response:
                if response.is_redirect:
                    location = response.headers.get("location", "")
                    # Exact wire format excludes credentials, queries, ports and path manipulation.
                    if (hop == self.settings.github_max_redirects or not location.isascii()
                            or location.lower() != destination):
                        raise AcquisitionError("prohibited_destination")
                    url = destination
                    continue
                await check_status(response, "unresolved_revision")
                return await self._write_archive(response, path)
        raise AcquisitionError("prohibited_destination")

    async def _write_archive(self, response: httpx.Response, path: Path) -> Artifact:
        media = response.headers.get("content-type", "").split(";")[0].lower()
        if media not in {"application/zip", "application/x-zip-compressed", "application/octet-stream"}:
            raise AcquisitionError("invalid_upstream_response")
        limit = self.settings.acquisition_max_bytes
        expected = length_hint(response, limit)
        size, digest = 0, hashlib.sha256()
        try:
            with path.open("xb+") as output:
                async for chunk in response.aiter_raw():
                    size += len(chunk)
                    if size > limit:
                        raise AcquisitionError("download_size_exceeded")
                    if expected is not None and size > expected:
                        raise AcquisitionError("incomplete_download")
                    output.write(chunk)
                    digest.update(chunk)
                if expected is not None and size != expected:
                    raise AcquisitionError("incomplete_download")
                # GitHub ZIPs have a local header and an end record with optional commit comment.
                # Inspect only framing. Entry validation and expansion belong to M3.
                output.seek(0)
                if output.read(4) != b"PK\x03\x04":
                    raise AcquisitionError("invalid_upstream_response")
                output.seek(max(0, size - 65557))
                tail = output.read()
                end = tail.rfind(b"PK\x05\x06")
                if end < 0 or len(tail) - end < 22 or len(tail) - end != 22 + int.from_bytes(
                    tail[end + 20:end + 22], "little"
                ):
                    raise AcquisitionError("incomplete_download")
        except OSError:
            raise AcquisitionError("temporary_storage_failure") from None
        return Artifact(path, digest.hexdigest(), size)

    @asynccontextmanager
    async def acquire(self, source: Repository | RepositoryCreate):
        # Revalidate even DB-derived fields before using them in an outbound path.
        try:
            fields = source.model_dump() if isinstance(source, RepositoryCreate) else source
            data = RepositoryCreate.model_validate(fields, from_attributes=True)
        except ValidationError as exc:
            invalid_ref = any(error["loc"] == ("requested_ref",) for error in exc.errors())
            raise AcquisitionError("invalid_source_ref" if invalid_ref else "invalid_source") from None
        if data.source_type != SourceType.GITHUB or data.source_url is None:
            raise AcquisitionError("invalid_source")
        identity = data.source_url.removeprefix("https://github.com/")
        with temporary_artifact(self.settings.acquisition_temp_dir) as path:
            try:
                async with asyncio.timeout(self.settings.acquisition_timeout_seconds):
                    metadata = await self._metadata(identity)
                    revision = await self._revision(metadata, data.requested_ref)
                    artifact = await self._archive(identity, revision.commit_sha, path)
            except TimeoutError:
                raise AcquisitionError("network_timeout") from None
            yield Acquisition(artifact, metadata, revision)
