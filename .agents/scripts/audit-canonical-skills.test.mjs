import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { formatInventory, inventorySkills } from "./audit-canonical-skills.mjs";

async function createPackage(root, directory, manifest, files) {
  const packageDirectory = path.join(root, directory);
  await mkdir(packageDirectory, { recursive: true });

  for (const [relativePath, content] of Object.entries(files)) {
    const destination = path.join(packageDirectory, relativePath);
    await mkdir(path.dirname(destination), { recursive: true });
    await writeFile(destination, content);
  }

  await writeFile(
    path.join(packageDirectory, "PACKAGE-MANIFEST.json"),
    JSON.stringify(manifest, null, 2),
  );
}

function fileManifest(filePath, content) {
  const bytes = Buffer.byteLength(content);
  return {
    path: filePath,
    bytes,
    sha256: createHash("sha256").update(content).digest("hex"),
  };
}

test("reports identity and revision for clean canonical packages", async (context) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "canonical-skills-"));
  context.after(() => rm(root, { recursive: true, force: true }));
  const content = "expected guidance\n";

  await createPackage(
    root,
    "sample-skill",
    {
      skillIdentity: "sample-skill",
      revisionLabel: "revision-one",
      files: [fileManifest("nested/SKILL.md", content)],
    },
    { "nested/SKILL.md": content },
  );

  const packages = await inventorySkills(root);
  assert.equal(packages.length, 1);
  assert.equal(packages[0].identity, "sample-skill");
  assert.equal(packages[0].revisionLabel, "revision-one");
  assert.deepEqual(packages[0].issues, []);
  assert.match(formatInventory(packages), /sample-skill @ revision-one — PASS/);
});

test("reports hash and byte mismatches, missing files, and unexpected files", async (context) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "canonical-skills-"));
  context.after(() => rm(root, { recursive: true, force: true }));
  const original = "before\n";

  await createPackage(
    root,
    "changed-skill",
    {
      skillId: "changed-skill",
      revisionLabel: "revision-two",
      files: [
        fileManifest("changed.md", original),
        fileManifest("deleted.md", "gone\n"),
      ],
    },
    {
      "changed.md": "after, longer\n",
      "extra.md": "not listed\n",
    },
  );

  const packages = await inventorySkills(root);
  const issues = packages[0].issues;
  assert.ok(issues.some((issue) => issue.type === "hash-mismatch"));
  assert.ok(issues.some((issue) => issue.type === "byte-count-mismatch"));
  assert.ok(issues.some((issue) => issue.type === "file-missing"));
  assert.ok(issues.some((issue) => issue.type === "unexpected-file"));

  const report = formatInventory(packages);
  assert.match(report, /HASH MISMATCH changed\.md/);
  assert.match(report, /BYTE COUNT MISMATCH changed\.md/);
  assert.match(report, /MISSING FILE deleted\.md/);
  assert.match(report, /UNEXPECTED FILE extra\.md/);
});

test("flags missing manifests and skips package symlinks", async (context) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "canonical-skills-"));
  context.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(path.join(root, "missing-manifest"));
  await writeFile(path.join(root, "missing-manifest", "SKILL.md"), "untracked\n");
  const outsideDirectory = await mkdtemp(path.join(os.tmpdir(), "canonical-skill-outside-"));
  context.after(() => rm(outsideDirectory, { recursive: true, force: true }));
  await symlink(outsideDirectory, path.join(root, "linked-package"), "dir");

  const packages = await inventorySkills(root);
  assert.equal(packages.length, 2);
  const missingManifest = packages.find((skill) => skill.identity === "missing-manifest");
  const linkedPackage = packages.find((skill) => skill.identity === "linked-package");
  assert.ok(missingManifest.issues.some((issue) => issue.type === "manifest-missing"));
  assert.ok(linkedPackage.issues.some((issue) => issue.type === "package-symlink"));
  assert.equal(
    await readFile(path.join(root, "missing-manifest", "SKILL.md"), "utf8"),
    "untracked\n",
  );
});

test("rejects unsafe manifest paths without reading outside the package", async (context) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "canonical-skills-"));
  context.after(() => rm(root, { recursive: true, force: true }));
  await createPackage(
    root,
    "unsafe-skill",
    {
      skillIdentity: "unsafe-skill",
      revisionLabel: "revision-three",
      files: [
        {
          path: "../outside.txt",
          bytes: 7,
          sha256: createHash("sha256").update("outside").digest("hex"),
        },
      ],
    },
    {},
  );

  const packages = await inventorySkills(root);
  assert.ok(packages[0].issues.some((issue) => issue.type === "manifest-invalid"));
});

test("does not follow a package manifest symlink", async (context) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "canonical-skills-"));
  context.after(() => rm(root, { recursive: true, force: true }));
  const outsideDirectory = await mkdtemp(path.join(os.tmpdir(), "canonical-skill-manifest-"));
  context.after(() => rm(outsideDirectory, { recursive: true, force: true }));
  const outsideManifest = path.join(outsideDirectory, "manifest.json");
  await writeFile(
    outsideManifest,
    JSON.stringify({
      skillIdentity: "external-skill",
      revisionLabel: "external-revision",
      files: [],
    }),
  );
  const packageDirectory = path.join(root, "linked-manifest");
  await mkdir(packageDirectory);
  await symlink(outsideManifest, path.join(packageDirectory, "PACKAGE-MANIFEST.json"));

  const packages = await inventorySkills(root);
  assert.equal(packages[0].identity, "linked-manifest");
  assert.equal(packages[0].revisionLabel, "unknown");
  assert.ok(packages[0].issues.some((issue) => issue.type === "manifest-invalid"));
});
