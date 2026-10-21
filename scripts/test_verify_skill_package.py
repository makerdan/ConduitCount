from __future__ import annotations

import hashlib
import json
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
