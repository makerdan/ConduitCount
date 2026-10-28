import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";

const hash = (text) => createHash("sha256").update(text).digest("hex");
const digestPattern = /^[a-f0-9]{64}$/;
const safePath = (name) => typeof name === "string" &&
  /^(SKILL\.md|references?\/[a-z0-9-]+\.md)$/.test(name);

// Single-file historical identities remain hashes of their original bytes.
// Modular identities hash the manifest-specified path/hash encoding, not JSON.
export function snapshotRevision(snapshot, expectedPaths) {
  if (!snapshot.startsWith('{"format":"normative-package-v1",')) return hash(snapshot);
  const parsed = JSON.parse(snapshot);
  if (!Array.isArray(parsed.files) || parsed.files.length === 0 ||
      parsed.files.some((file) => !safePath(file.path) || typeof file.content !== "string")) {
    throw new Error("Malformed normative contract snapshot.");
  }
  const names = parsed.files.map((file) => file.path);
  if (new Set(names).size !== names.length || !names.includes("SKILL.md") ||
      (expectedPaths && JSON.stringify([...names].sort()) !== JSON.stringify([...expectedPaths].sort()))) {
    throw new Error("Normative contract file set does not match the project pin.");
  }
  return hash([...parsed.files].sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0)
    .map((file) => `${file.path}\0${hash(file.content)}\n`).join(""));
}

export async function loadPinnedPackage(root, source, pin, skill) {
  const sourceText = await readFile(path.join(root, source), "utf8");
  const revision = pin.revision ?? pin.adoptedRevision;
  if (pin.schemaVersion !== 1 || pin.skill !== skill || pin.source !== source || !digestPattern.test(revision ?? "")) {
    throw new Error(`Invalid project contract pin for ${skill}.`);
  }
  if (pin.format === "single-file") {
    if (hash(sourceText) !== revision) throw new Error(`Canonical skill pin mismatch for ${skill}.`);
    return { snapshot: sourceText, revision };
  }
  if (pin.format !== "normative-package-v1" || !Array.isArray(pin.normativeFiles) ||
      pin.normativeFiles.some((name) => !safePath(name))) {
    throw new Error(`Missing full-contract pin for ${skill}.`);
  }
  const manifest = JSON.parse(await readFile(
    path.join(root, path.dirname(source), "PACKAGE-MANIFEST.json"), "utf8"));
  if (manifest.skill !== skill || manifest.schemaVersion !== 1 ||
      manifest.normativeContractSha256 !== revision ||
      !Array.isArray(manifest.normativeFiles) ||
      JSON.stringify([...manifest.normativeFiles].sort()) !== JSON.stringify([...pin.normativeFiles].sort()) ||
      !Array.isArray(manifest.files)) {
    throw new Error(`Canonical skill pin mismatch for ${skill}: manifest differs from independent project pin.`);
  }
  const files = [];
  for (const name of [...pin.normativeFiles].sort()) {
    const content = name === "SKILL.md" ? sourceText :
      await readFile(path.join(root, path.dirname(source), name), "utf8");
    const entries = manifest.files.filter((file) => file.path === name);
    if (entries.length !== 1 || entries[0].role !== "normative" ||
        entries[0].bytes !== Buffer.byteLength(content) || entries[0].sha256 !== hash(content)) {
      throw new Error(`Canonical skill pin mismatch for ${skill}: ${name} content changed.`);
    }
    files.push({ path: name, content });
  }
  if (manifest.canonicalSkillSha256 !== hash(sourceText)) {
    throw new Error(`Canonical skill pin mismatch for ${skill}: core content changed.`);
  }
  const snapshot = JSON.stringify({ format: "normative-package-v1", skill, files }) + "\n";
  if (snapshotRevision(snapshot, pin.normativeFiles) !== revision) {
    throw new Error(`Canonical skill pin mismatch for ${skill}: full contract changed.`);
  }
  return { snapshot, revision };
}

export async function verifyRegressionSnapshot(root, storageRoot, revision, cutover) {
  const historical = cutover.historicalRevisions?.[revision];
  const filename = historical?.snapshot ??
    `${storageRoot}/regression-guard-contracts/${revision}.md`;
  if (revision !== cutover.adoptedRevision && !historical) {
    throw new Error(`Unknown Regression Guard contract mapping ${revision}; preserve the affected record.`);
  }
  const snapshot = await readFile(path.join(root, filename), "utf8");
  if (snapshotRevision(snapshot) !== revision ||
      (historical?.format === "single-file" && hash(snapshot) !== revision)) {
    throw new Error(`Regression Guard historical snapshot mismatch for ${revision}.`);
  }
  return { snapshot, filename };
}
