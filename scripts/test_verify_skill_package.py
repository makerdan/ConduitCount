from __future__ import annotations

import hashlib
import json
import struct
import tempfile
import unittest
import zipfile
from pathlib import Path

from verify_skill_package import PackageValidationError, verify_package


class VerifySkillPackageTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp_dir = tempfile.TemporaryDirectory()
        self.root = Path(self.temp_dir.name)
        self.identity = "sample-skill"
        self.payload = {
            "SKILL.md": b"skill content\n",
            "references/guide.md": b"reference content\n",
        }
        self.manifest = {
            "schemaVersion": 1,
            "skillIdentity": self.identity,
            "revisionLabel": "test-revision",
            "files": [
                {
                    "path": name,
                    "bytes": len(content),
                    "sha256": hashlib.sha256(content).hexdigest(),
                }
                for name, content in self.payload.items()
            ],
        }
        self.manifest_path = self.root / "trusted-manifest.json"
        self.archive_path = self.root / "package.zip"
        self.write_manifest(self.manifest)
        self.write_archive(self.payload)

    def tearDown(self) -> None:
        self.temp_dir.cleanup()

    def write_manifest(self, manifest: dict) -> None:
        self.manifest_path.write_text(json.dumps(manifest), encoding="utf-8")

    def write_archive(
        self,
        payload: dict[str, bytes],
        *,
        embedded_manifest: dict | None = None,
        extra_entries: dict[str, bytes] | None = None,
    ) -> None:
        with zipfile.ZipFile(self.archive_path, "w") as archive:
            archive.writestr(
                "PACKAGE-MANIFEST.json",
                json.dumps(embedded_manifest or self.manifest),
            )
            for name, content in payload.items():
                archive.writestr(name, content)
            for name, content in (extra_entries or {}).items():
                archive.writestr(name, content)

    def assert_rejected(self, message: str) -> None:
        with self.assertRaisesRegex(PackageValidationError, message):
            verify_package(
                str(self.archive_path),
                str(self.manifest_path),
                self.identity,
            )

    def archive_data_offset(self, info: zipfile.ZipInfo) -> int:
        with self.archive_path.open("rb") as archive_file:
            archive_file.seek(info.header_offset + 26)
            name_length, extra_length = struct.unpack("<HH", archive_file.read(4))
        return info.header_offset + 30 + name_length + extra_length

    def truncate_compressed_payload(self, filename: str, truncated_bytes: int) -> None:
        with zipfile.ZipFile(self.archive_path) as archive:
            info = archive.getinfo(filename)
            data_offset = self.archive_data_offset(info)
            central_directory_offset = archive.start_dir
            archive_bytes = self.archive_path.read_bytes()
        entry_offset = central_directory_offset
        central_entry_offset = None
        while archive_bytes[entry_offset : entry_offset + 4] == b"PK\x01\x02":
            name_length, extra_length, comment_length = struct.unpack(
                "<HHH", archive_bytes[entry_offset + 28 : entry_offset + 34]
            )
            name_start = entry_offset + 46
            name = archive_bytes[name_start : name_start + name_length].decode()
            if name == info.filename:
                central_entry_offset = entry_offset
                break
            entry_offset += 46 + name_length + extra_length + comment_length
        self.assertIsNotNone(central_entry_offset)

        new_compressed_size = info.compress_size - truncated_bytes
        cut_offset = data_offset + new_compressed_size
        original_compressed_end = data_offset + info.compress_size
        truncated_archive = (
            archive_bytes[:cut_offset] + archive_bytes[original_compressed_end:]
        )
        mutable_archive = bytearray(truncated_archive)
        struct.pack_into(
            "<I", mutable_archive, info.header_offset + 18, new_compressed_size
        )
        struct.pack_into(
            "<I",
            mutable_archive,
            central_entry_offset - truncated_bytes + 20,
            new_compressed_size,
        )
        eocd_offset = archive_bytes.rfind(b"PK\x05\x06") - truncated_bytes
        struct.pack_into(
            "<I",
            mutable_archive,
            eocd_offset + 16,
            central_directory_offset - truncated_bytes,
        )
        self.archive_path.write_bytes(mutable_archive)

    def test_rejects_payload_corruption_with_bad_crc(self) -> None:
        with zipfile.ZipFile(
            self.archive_path, "w", compression=zipfile.ZIP_STORED
        ) as archive:
            archive.writestr("PACKAGE-MANIFEST.json", json.dumps(self.manifest))
            for name, content in self.payload.items():
                archive.writestr(name, content)

        with zipfile.ZipFile(self.archive_path) as archive:
            info = archive.getinfo("SKILL.md")
            data_offset = self.archive_data_offset(info)
        with self.archive_path.open("r+b") as archive_file:
            archive_file.seek(data_offset + info.file_size // 2)
            original_byte = archive_file.read(1)
            archive_file.seek(data_offset + info.file_size // 2)
            archive_file.write(bytes([original_byte[0] ^ 0xFF]))

        self.assert_rejected("cannot read archive file SKILL.md")

    def test_rejects_truncated_compressed_payload(self) -> None:
        long_payload = b"".join(
            hashlib.sha256(index.to_bytes(4, "big")).digest()
            for index in range(256)
        )
        payload = dict(self.payload)
        payload["references/guide.md"] = long_payload
        self.manifest["files"][1]["bytes"] = len(long_payload)
        self.manifest["files"][1]["sha256"] = hashlib.sha256(long_payload).hexdigest()
        self.write_manifest(self.manifest)
        self.write_archive(payload)

        with zipfile.ZipFile(self.archive_path) as archive:
            info = archive.getinfo("references/guide.md")
            truncated_bytes = max(1, info.compress_size // 2)
        self.truncate_compressed_payload("references/guide.md", truncated_bytes)

        with self.assertRaisesRegex(
            PackageValidationError,
            "cannot read archive file references/guide.md|byte count mismatch",
        ):
            verify_package(
                str(self.archive_path),
                str(self.manifest_path),
                self.identity,
            )

    def test_rejects_truncated_final_compressed_byte(self) -> None:
        with zipfile.ZipFile(self.archive_path) as archive:
            info = archive.getinfo("references/guide.md")
        self.truncate_compressed_payload(info.filename, 1)

        with self.assertRaisesRegex(
            PackageValidationError,
            "cannot read archive file references/guide.md|"
            "truncated compressed payload for references/guide.md|"
            "byte count mismatch",
        ):
            verify_package(
                str(self.archive_path),
                str(self.manifest_path),
                self.identity,
            )

    def test_accepts_valid_nested_package(self) -> None:
        self.assertEqual(
            verify_package(
                str(self.archive_path),
                str(self.manifest_path),
                self.identity,
            ),
            2,
        )

    def test_rejects_missing_manifest_declared_file(self) -> None:
        self.write_archive({"SKILL.md": self.payload["SKILL.md"]})
        self.assert_rejected("missing manifest-declared")

    def test_rejects_extra_file(self) -> None:
        self.write_archive(
            self.payload,
            extra_entries={"unexpected.txt": b"not declared"},
        )
        self.assert_rejected("undeclared file")

    def test_rejects_hash_mismatch(self) -> None:
        altered = dict(self.payload)
        altered["SKILL.md"] = b"bad content!!\n"
        self.write_archive(altered)
        self.assert_rejected("SHA-256 mismatch")

    def test_rejects_unsafe_manifest_path(self) -> None:
        unsafe_manifest = dict(self.manifest)
        unsafe_manifest["files"] = [dict(self.manifest["files"][0], path="../escape")]
        self.write_manifest(unsafe_manifest)
        self.write_archive(self.payload, embedded_manifest=unsafe_manifest)
        self.assert_rejected("unsafe archive path")

    def test_rejects_unsafe_archive_entry(self) -> None:
        self.write_archive(
            self.payload,
            extra_entries={"../escape": b"outside"},
        )
        self.assert_rejected("unsafe archive path")

    def test_rejects_wrong_expected_identity(self) -> None:
        with self.assertRaisesRegex(PackageValidationError, "expected identity"):
            verify_package(
                str(self.archive_path),
                str(self.manifest_path),
                "another-skill",
            )

    def test_rejects_embedded_manifest_mismatch(self) -> None:
        altered_manifest = dict(self.manifest, revisionLabel="altered")
        self.write_archive(self.payload, embedded_manifest=altered_manifest)
        self.assert_rejected("embedded manifest does not match")

    def test_rejects_duplicate_archive_entry(self) -> None:
        with zipfile.ZipFile(self.archive_path, "w") as archive:
            archive.writestr("PACKAGE-MANIFEST.json", json.dumps(self.manifest))
            archive.writestr("SKILL.md", self.payload["SKILL.md"])
            archive.writestr("SKILL.md", self.payload["SKILL.md"])
            archive.writestr("references/guide.md", self.payload["references/guide.md"])
        self.assert_rejected("duplicate archive path")

    def test_rejects_symlink_entry(self) -> None:
        with zipfile.ZipFile(self.archive_path, "w") as archive:
            archive.writestr("PACKAGE-MANIFEST.json", json.dumps(self.manifest))
            for name, content in self.payload.items():
                if name == "SKILL.md":
                    info = zipfile.ZipInfo(name)
                    info.create_system = 3
                    info.external_attr = (0o120777 << 16)
                    archive.writestr(info, content)
                else:
                    archive.writestr(name, content)
        self.assert_rejected("link or special file")


if __name__ == "__main__":
    unittest.main()
