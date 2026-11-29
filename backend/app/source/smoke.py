"""Operator-only import into an explicitly selected project and repository."""

import argparse
import asyncio
import json
from pathlib import Path
from uuid import UUID

from app.acquisition.github import GitHubProvider
from app.acquisition.zip import ZipProvider
from app.core.config import get_settings
from app.core.database import database
from app.services.projects import Projects
from app.source.service import SnapshotProcessor


async def run(args):
    settings = get_settings()
    async def chunks():
        with Path(args.zip).open("rb") as source:
            while chunk := source.read(65536):
                yield chunk
    provider = ZipProvider(settings, chunks()) if args.zip else GitHubProvider(settings)
    with database.session_factory() as db:
        result = await SnapshotProcessor(Projects(db, args.actor, "operator-import"), settings).process(
            args.project, args.repository, provider,
        )
        print(json.dumps({"snapshot_id": str(result.id), "content_digest": result.content_digest,
                          "file_count": result.file_count, "total_size": result.total_size}))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--project", type=UUID, required=True)
    parser.add_argument("--repository", type=UUID, required=True)
    parser.add_argument("--actor", type=UUID, required=True)
    parser.add_argument("--zip", help="Operator-controlled local ZIP. Omit for GitHub.")
    asyncio.run(run(parser.parse_args()))
