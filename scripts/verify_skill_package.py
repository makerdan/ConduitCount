#!/usr/bin/env python3
"""Validate a skill package ZIP without extracting or installing its contents."""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import stat
import sys
import zipfile
import zlib
from pathlib import PurePosixPath
from typing import Any


MANIFEST_NAME = "PACKAGE-MANIFEST.json"
MAX_MANIFEST_BYTES = 1_048_576
HASH_CHUNK_BYTES = 64 * 1024
SHA256_PATTERN = re.compile(r"^[0-9a-f]{64}$")


class PackageValidationError(ValueError):
    """Raised when a package does not match its trusted manifest."""


def _safe_archive_path(name: str, *, directory: bool = False) -> str:
    """Return a normalized archive path, rejecting platform-specific traversal."""
    if not name or "\x00" in name or "\\" in name:
        raise PackageValidationError(f"unsafe archive path: {name!r}")

    candidate = name[:-1] if directory and name.endswith("/") else name
    path = PurePosixPath(candidate)
    if (
        not candidate
        or path.is_absolute()
        or any(part in ("", ".", "..") for part in candidate.split("/"))
        or re.match(r"^[A-Za-z]:", candidate)
    ):
        raise PackageValidationError(f"unsafe archive path: {name!r}")
    return path.as_posix()


def _load_manifest(raw: bytes, label: str) -> dict[str, Any]:
    try:
        manifest = json.loads(raw)
    except (UnicodeDecodeError, json.JSONDecodeError) as error:
        raise PackageValidationError(f"{label} is not valid JSON: {error}") from error
    if not isinstance(manifest, dict):
        raise PackageValidationError(f"{label} must be a JSON object")
    return manifest


def _manifest_files(manifest: dict[str, Any]) -> dict[str, dict[str, Any]]:
    if manifest.get("schemaVersion") != 1:
        raise PackageValidationError("manifest schemaVersion must be 1")

    entries = manifest.get("files")
    if not isinstance(entries, list) or not entries:
        raise PackageValidationError("manifest files must be a non-empty list")

    expected: dict[str, dict[str, Any]] = {}
    for entry in entries:
        if not isinstance(entry, dict):
            raise PackageValidationError("each manifest file entry must be an object")
        name = entry.get("path")
        if not isinstance(name, str):
            raise PackageValidationError("each manifest file entry needs a string path")
        safe_name = _safe_archive_path(name)
        if safe_name == MANIFEST_NAME:
            raise PackageValidationError(
                f"{MANIFEST_NAME} cannot be listed as a payload file"
            )
        if safe_name in expected:
            raise PackageValidationError(f"duplicate path in manifest: {safe_name}")

        size = entry.get("bytes")
        digest = entry.get("sha256")
        if isinstance(size, bool) or not isinstance(size, int) or size < 0:
            raise PackageValidationError(f"invalid byte count for {safe_name}")
        if not isinstance(digest, str) or not SHA256_PATTERN.fullmatch(digest):
            raise PackageValidationError(f"invalid SHA-256 digest for {safe_name}")
        expected[safe_name] = entry
    return expected


def _is_symlink_or_special(info: zipfile.ZipInfo) -> bool:
    unix_mode = info.external_attr >> 16
    file_type = stat.S_IFMT(unix_mode)
    return file_type not in (0, stat.S_IFREG, stat.S_IFDIR)


def verify_package(
    archive_path: str,
    manifest_path: str,
    expected_identity: str,
) -> int:
    """Validate an archive against its trusted manifest; return payload file count."""
    if not expected_identity.strip():
        raise PackageValidationError("expected skill identity cannot be empty")

    try:
        with open(manifest_path, "rb") as manifest_file:
            trusted_manifest_bytes = manifest_file.read(MAX_MANIFEST_BYTES + 1)
    except OSError as error:
        raise PackageValidationError(f"cannot read trusted manifest: {error}") from error
    if len(trusted_manifest_bytes) > MAX_MANIFEST_BYTES:
        raise PackageValidationError("trusted manifest exceeds the size limit")
    trusted_manifest = _load_manifest(trusted_manifest_bytes, "trusted manifest")

    identity = trusted_manifest.get("skillIdentity")
    if identity != expected_identity:
        raise PackageValidationError(
            f"trusted manifest identity {identity!r} does not match "
            f"expected identity {expected_identity!r}"
        )
    expected_files = _manifest_files(trusted_manifest)

    try:
        with zipfile.ZipFile(archive_path) as archive:
            infos = archive.infolist()
            seen: set[str] = set()
            files: dict[str, zipfile.ZipInfo] = {}
            directories: set[str] = set()

            for info in infos:
                is_directory = info.is_dir()
                name = _safe_archive_path(info.filename, directory=is_directory)
                if name in seen:
                    raise PackageValidationError(f"duplicate archive path: {name}")
                seen.add(name)
                if _is_symlink_or_special(info):
                    raise PackageValidationError(
                        f"archive contains a link or special file: {name}"
                    )
                if is_directory:
                    directories.add(name)
                else:
                    files[name] = info

            manifest_info = files.pop(MANIFEST_NAME, None)
            if manifest_info is None:
                raise PackageValidationError(
                    f"archive is missing {MANIFEST_NAME}"
                )
            if manifest_info.file_size > MAX_MANIFEST_BYTES:
                raise PackageValidationError("embedded manifest exceeds the size limit")
            try:
                with archive.open(manifest_info) as embedded_file:
                    embedded_bytes = embedded_file.read(MAX_MANIFEST_BYTES + 1)
            except (
                OSError,
                EOFError,
                zipfile.BadZipFile,
                RuntimeError,
                zlib.error,
            ) as error:
                raise PackageValidationError(
                    f"cannot read embedded manifest: {error}"
                ) from error
            if len(embedded_bytes) > MAX_MANIFEST_BYTES:
                raise PackageValidationError("embedded manifest exceeds the size limit")
            embedded_manifest = _load_manifest(embedded_bytes, "embedded manifest")
            if embedded_manifest != trusted_manifest:
                raise PackageValidationError(
                    "embedded manifest does not match the trusted manifest"
                )

            actual_names = set(files)
            expected_names = set(expected_files)
            missing = sorted(expected_names - actual_names)
            extra = sorted(actual_names - expected_names)
            if missing:
                raise PackageValidationError(
                    "archive is missing manifest-declared file(s): "
                    + ", ".join(missing)
                )
            if extra:
                raise PackageValidationError(
                    "archive contains undeclared file(s): " + ", ".join(extra)
                )

            # Explicit directory entries are permitted only when they contain a
            # declared file. This prevents empty or unmanifested archive content.
            required_directories = {
                parent.as_posix()
                for name in expected_names
                for parent in PurePosixPath(name).parents
                if parent.as_posix() != "."
            }
            unexpected_directories = sorted(directories - required_directories)
            if unexpected_directories:
                raise PackageValidationError(
                    "archive contains undeclared directory entry(s): "
                    + ", ".join(unexpected_directories)
                )

            for name, expected in expected_files.items():
                info = files[name]
                if info.file_size != expected["bytes"]:
                    raise PackageValidationError(
                        f"byte count mismatch for {name}: expected "
                        f"{expected['bytes']}, got {info.file_size}"
                    )
                digest = hashlib.sha256()
                total_bytes = 0
                try:
                    with archive.open(info) as payload:
                        while chunk := payload.read(HASH_CHUNK_BYTES):
                            total_bytes += len(chunk)
                            if total_bytes > expected["bytes"]:
                                raise PackageValidationError(
                                    f"byte count mismatch for {name}"
                                )
                            digest.update(chunk)
                        decompressor = getattr(payload, "_decompressor", None)
                        if (
                            getattr(payload, "_compress_left", 0) != 0
                            or getattr(decompressor, "eof", True) is False
                        ):
                            raise PackageValidationError(
                                f"truncated compressed payload for {name}"
                            )
                except (
                    OSError,
                    EOFError,
                    zipfile.BadZipFile,
                    RuntimeError,
                    zlib.error,
                ) as error:
                    raise PackageValidationError(
                        f"cannot read archive file {name}: {error}"
                    ) from error
                if total_bytes != expected["bytes"]:
                    raise PackageValidationError(
                        f"byte count mismatch for {name}: expected "
                        f"{expected['bytes']}, got {total_bytes}"
                    )
                if digest.hexdigest() != expected["sha256"]:
                    raise PackageValidationError(f"SHA-256 mismatch for {name}")
    except (OSError, zipfile.BadZipFile) as error:
        raise PackageValidationError(f"cannot read package archive: {error}") from error

    return len(expected_files)


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Check a skill package ZIP against its trusted manifest."
    )
    parser.add_argument("archive", help="package ZIP to inspect")
    parser.add_argument("--manifest", required=True, help="trusted manifest JSON")
    parser.add_argument(
        "--identity",
        required=True,
        help="expected skill identity, for example ci-validation-parity",
    )
    args = parser.parse_args()

    try:
        count = verify_package(args.archive, args.manifest, args.identity)
    except PackageValidationError as error:
        print(f"Package verification failed: {error}", file=sys.stderr)
        return 1
    print(
        f"Package verified: {args.identity} "
        f"({count} manifest-declared files; no files extracted)"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
