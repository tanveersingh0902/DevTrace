import asyncio
import hashlib
from contextlib import asynccontextmanager

from app.acquisition.contracts import Acquisition, Artifact, temporary_artifact
from app.core.errors import ApplicationError
from app.source.archive import framing


class ZipProvider:
    def __init__(self, settings, chunks):
        self.settings = settings
        self.chunks = chunks

    @asynccontextmanager
    async def acquire(self, source):
        if source.source_type != "ZIP_UPLOAD":
            raise ApplicationError(409, "source_type_mismatch", "A ZIP repository is required.")
        with temporary_artifact(self.settings.acquisition_temp_dir) as path:
            size, digest = 0, hashlib.sha256()
            try:
                async with asyncio.timeout(self.settings.acquisition_timeout_seconds):
                    with path.open("xb") as output:
                        async for chunk in self.chunks:
                            size += len(chunk)
                            if size > min(self.settings.zip_upload_max_bytes, self.settings.source_temp_max_bytes):
                                raise ApplicationError(413, "upload_limit", "Upload is too large.")
                            output.write(chunk)
                            digest.update(chunk)
                framing(path, self.settings)
                yield Acquisition(Artifact(path, digest.hexdigest(), size))
            except TimeoutError:
                raise ApplicationError(408, "upload_timeout", "Upload timed out.") from None
