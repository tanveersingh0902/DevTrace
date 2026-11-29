"""Opt-in operator smoke test using one small, public fixture and no database writes."""

import asyncio
import json

from app.acquisition.contracts import AcquisitionError
from app.acquisition.github import GitHubProvider
from app.core.config import get_settings
from app.schemas.repositories import RepositoryCreate


async def main() -> int:
    source = RepositoryCreate(name="GitHub smoke", source_type="GITHUB",
                              source_url="https://github.com/octocat/Hello-World")
    try:
        async with GitHubProvider(get_settings()).acquire(source) as result:
            print(json.dumps({"repository": result.metadata.identity, "ref": result.revision.reference,
                              "commit": result.revision.commit_sha, "bytes": result.artifact.byte_count,
                              "archive_sha256": result.artifact.archive_sha256}))
    except AcquisitionError as exc:
        print(json.dumps({"code": exc.code, "retryable": exc.retryable}))
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
