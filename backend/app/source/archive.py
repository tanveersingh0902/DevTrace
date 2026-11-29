import hashlib
import json
import re
import stat
import time
import unicodedata
import zipfile
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path

from app.core.config import Settings
from app.core.errors import ApplicationError


def reject(code="unsafe_archive"):
    raise ApplicationError(422, code, "Source archive could not be accepted.")


@dataclass(frozen=True)
class Inventory:
    entries: list[dict]
    digest: str
    total_size: int


def framing(path: Path, settings: Settings):
    size = path.stat().st_size
    if size > settings.source_temp_max_bytes:
        reject("source_limit")
    with path.open("rb") as stream:
        if stream.read(4) not in (b"PK\x03\x04", b"PK\x05\x06"):
            reject("invalid_archive")
        stream.seek(max(0, size - 65557))
        tail = stream.read()
    end = tail.rfind(b"PK\x05\x06")
    if end < 0 or len(tail) - end < 22:
        reject("invalid_archive")
    record = tail[end:]
    if len(record) != 22 + int.from_bytes(record[20:22], "little"):
        reject("invalid_archive")
    count = int.from_bytes(record[10:12], "little")
    if (record[4:8] != bytes(4) or record[8:10] != record[10:12]
            or count == 65535 or count > settings.source_max_entries):
        reject("source_limit")


def safe_path(name: str, settings: Settings) -> str:
    if chr(92) in name:
        reject()
    parts = name.removesuffix("/").split("/")
    if (len(name) > settings.source_max_path or len(parts) > settings.source_max_depth
            or unicodedata.normalize("NFC", name) != name):
        reject("source_limit")
    for part in parts:
        stem = part.split(".")[0].upper()
        if (not part or part in {".", ".."} or part.endswith((" ", "."))
                or re.search(r'[<>:"\\|?*\x00-\x1f\x7f]', part)
                or stem in {"CON", "PRN", "AUX", "NUL", "CONIN$", "CONOUT$"}
                or re.fullmatch(r"(COM|LPT)[1-9¹²³]", stem)):
            reject()
    return "/".join(parts)


def extract(archive: Path, destination: Path, settings: Settings, github: bool = False,
            checkpoint: Callable[[], None] | None = None) -> Inventory:
    """Validate and expand an archive. The optional checkpoint may raise to stop work early."""
    deadline = time.monotonic() + settings.source_processing_seconds

    def check_time():
        if time.monotonic() > deadline:
            reject("processing_timeout")
        if checkpoint is not None:
            checkpoint()

    framing(archive, settings)
    inventory, total = [], 0
    try:
        with zipfile.ZipFile(archive) as source:
            infos = source.infolist()
            if len(infos) > settings.source_max_entries:
                reject("source_limit")
            names, types, paths = {}, {}, []
            for info in infos:
                check_time()
                if info.orig_filename != info.filename:
                    reject()
                path = safe_path(info.filename, settings)
                mode = stat.S_IFMT(info.external_attr >> 16)
                if (info.flag_bits & 1 or info.compress_type not in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED)
                        or mode not in (0, stat.S_IFREG, stat.S_IFDIR)
                        or mode == stat.S_IFDIR and not info.is_dir()
                        or mode == stat.S_IFREG and info.is_dir()):
                    reject()
                if info.is_dir() and info.file_size:
                    reject()
                key = path.casefold()
                if key in types:
                    reject()
                types[key] = info.is_dir()
                pieces = path.split("/")
                for index in range(1, len(pieces) + 1):
                    prefix = "/".join(pieces[:index])
                    folded = prefix.casefold()
                    if folded in names and names[folded] != prefix:
                        reject()
                    names[folded] = prefix
                paths.append((info, path))
            for key in types:
                if any(types.get("/".join(key.split("/")[:i])) is False
                       for i in range(1, len(key.split("/")))):
                    reject()
            roots = {path.split("/")[0] for _, path in paths}
            if github and (len(roots) != 1 or any("/" not in path and not info.is_dir() for info, path in paths)):
                reject()
            for info, path in paths:
                check_time()
                if info.is_dir():
                    continue
                if github:
                    path = path.split("/", 1)[1]
                if (info.file_size > settings.source_max_file_bytes
                        or info.file_size > max(1, info.compress_size) * settings.source_max_expansion):
                    reject("source_limit")
                target = destination.joinpath(*path.split("/"))
                target.parent.mkdir(parents=True, exist_ok=True)
                digest, size = hashlib.sha256(), 0
                with source.open(info) as incoming, target.open("xb") as output:
                    while chunk := incoming.read(65536):
                        check_time()
                        size += len(chunk)
                        total += len(chunk)
                        if (size > settings.source_max_file_bytes or total > settings.source_max_bytes
                                or total + archive.stat().st_size > settings.source_temp_max_bytes
                                or size > max(1, info.compress_size) * settings.source_max_expansion):
                            reject("source_limit")
                        output.write(chunk)
                        digest.update(chunk)
                if size != info.file_size:
                    reject("invalid_archive")
                inventory.append({"path": path, "size": size, "sha256": digest.hexdigest()})
        inventory.sort(key=lambda row: row["path"].encode("utf-8"))
        encoded = json.dumps({"version": 1, "files": inventory}, ensure_ascii=True,
                             sort_keys=True, separators=(",", ":")).encode("ascii")
        return Inventory(inventory, hashlib.sha256(encoded).hexdigest(), total)
    except (zipfile.BadZipFile, NotImplementedError, RuntimeError, EOFError, UnicodeError):
        reject("invalid_archive")
