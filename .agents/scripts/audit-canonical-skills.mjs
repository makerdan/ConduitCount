#!/usr/bin/env node

import { createHash } from "node:crypto";
import { readdir, readFile, lstat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const MANIFEST_NAME = "PACKAGE-MANIFEST.json";

function safeManifestPath(value) {
  if (typeof value !== "string" || value.length === 0 || value.includes("\\")) {
    return false;
  }

  return (
    !path.posix.isAbsolute(value) &&
    value.split("/").every((part) => part !== "" && part !== "." && part !== "..")
  );
}

async function listPackageFiles(directory, relative = "") {
  const files = new Map();
  const entries = await readdir(directory, { withFileTypes: true });

  for (const entry of entries) {
    const relativePath = relative
      ? `${relative}/${entry.name}`
      : entry.name;
    const absolutePath = path.join(directory, entry.name);

    if (!relative && entry.name === MANIFEST_NAME) {
      continue;
    }

    if (entry.isDirectory()) {
      const nestedFiles = await listPackageFiles(absolutePath, relativePath);
      for (const [nestedPath, metadata] of nestedFiles) {
        files.set(nestedPath, metadata);
      }
    } else if (entry.isFile()) {
      files.set(relativePath, { type: "file", absolutePath });
    } else if (entry.isSymbolicLink()) {
      // Never follow links: they may point outside the canonical package tree.
      files.set(relativePath, { type: "symlink", absolutePath });
    }
  }

  return files;
}

function addIssue(issues, type, details = {}) {
  issues.push({
    type,
    severity: type === "manifest-missing" ? "warning" : "error",
    ...details,
  });
}

async function inspectPackage(skillsRoot, directoryName) {
  const packageDirectory = path.join(skillsRoot, directoryName);
  const manifestPath = path.join(packageDirectory, MANIFEST_NAME);
  const issues = [];
  let manifest;

  try {
    const manifestStat = await lstat(manifestPath);
    if (!manifestStat.isFile() || manifestStat.isSymbolicLink()) {
      addIssue(issues, "manifest-invalid", {
        message: `${MANIFEST_NAME} is not a regular file; it was not followed`,
      });
      return {
        identity: directoryName,
        revisionLabel: "unknown",
        issues,
      };
    }
    manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  } catch (error) {
    addIssue(issues, error.code === "ENOENT" ? "manifest-missing" : "manifest-invalid", {
      message:
        error.code === "ENOENT"
          ? `${MANIFEST_NAME} is missing`
          : `Cannot read or parse ${MANIFEST_NAME}: ${error.message}`,
    });
    return {
      identity: directoryName,
      revisionLabel: "unknown",
      issues,
    };
  }

  if (!manifest || typeof manifest !== "object" || Array.isArray(manifest)) {
    addIssue(issues, "manifest-invalid", {
      message: "Manifest must contain a JSON object",
    });
    return {
      identity: directoryName,
      revisionLabel: "unknown",
      issues,
    };
  }

  const identity =
    typeof manifest.skillIdentity === "string" && manifest.skillIdentity.trim()
      ? manifest.skillIdentity.trim()
      : typeof manifest.skillId === "string" && manifest.skillId.trim()
        ? manifest.skillId.trim()
        : directoryName;
  const revisionLabel =
    typeof manifest.revisionLabel === "string" && manifest.revisionLabel.trim()
      ? manifest.revisionLabel.trim()
      : "unknown";

  if (identity === directoryName && !manifest.skillIdentity && !manifest.skillId) {
    addIssue(issues, "manifest-invalid", {
      message: "Manifest is missing skillIdentity or skillId; using folder name",
    });
  }
  if (revisionLabel === "unknown") {
    addIssue(issues, "manifest-invalid", {
      message: "Manifest is missing revisionLabel",
    });
  }
  if (!Array.isArray(manifest.files)) {
    addIssue(issues, "manifest-invalid", {
      message: "Manifest files must be an array",
    });
    return { identity, revisionLabel, issues };
  }

  const expected = new Map();
  for (const entry of manifest.files) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      addIssue(issues, "manifest-invalid", {
        message: "Manifest contains a file entry that is not an object",
      });
      continue;
    }
    if (!safeManifestPath(entry.path)) {
      addIssue(issues, "manifest-invalid", {
        message: `Manifest contains an unsafe or invalid path: ${String(entry.path)}`,
      });
      continue;
    }
    if (expected.has(entry.path)) {
      addIssue(issues, "manifest-invalid", {
        message: `Manifest lists ${entry.path} more than once`,
      });
      continue;
    }
    if (
      !Number.isInteger(entry.bytes) ||
      entry.bytes < 0 ||
      typeof entry.sha256 !== "string" ||
      !/^[a-f0-9]{64}$/i.test(entry.sha256)
    ) {
      addIssue(issues, "manifest-invalid", {
        message: `Manifest entry for ${entry.path} must have a non-negative byte count and SHA-256 hash`,
      });
      continue;
    }
    expected.set(entry.path, entry);
  }

  const actual = await listPackageFiles(packageDirectory);
  for (const [relativePath, entry] of expected) {
    const actualEntry = actual.get(relativePath);
    if (!actualEntry) {
      addIssue(issues, "file-missing", { path: relativePath });
      continue;
    }
    if (actualEntry.type !== "file") {
      addIssue(issues, "file-not-regular", {
        path: relativePath,
        actualType: actualEntry.type,
      });
      continue;
    }

    try {
      const content = await readFile(actualEntry.absolutePath);
      const actualBytes = content.byteLength;
      const actualHash = createHash("sha256").update(content).digest("hex");
      if (actualBytes !== entry.bytes) {
        addIssue(issues, "byte-count-mismatch", {
          path: relativePath,
          expected: entry.bytes,
          actual: actualBytes,
        });
      }
      if (actualHash !== entry.sha256.toLowerCase()) {
        addIssue(issues, "hash-mismatch", {
          path: relativePath,
          expected: entry.sha256.toLowerCase(),
          actual: actualHash,
        });
      }
    } catch (error) {
      addIssue(issues, "file-unreadable", {
        path: relativePath,
        message: error.message,
      });
    }
  }

  for (const [relativePath] of actual) {
    if (!expected.has(relativePath)) {
      addIssue(issues, "unexpected-file", { path: relativePath });
    }
  }

  return { identity, revisionLabel, issues };
}

/**
 * Read-only inventory of package folders directly inside the supplied skills
 * root. The CLI always supplies the project's .agents/skills directory.
 * Exported for isolated fixture testing.
 */
export async function inventorySkills(skillsRoot) {
  const entries = await readdir(skillsRoot, { withFileTypes: true });
  const packages = [];

  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.isSymbolicLink()) {
      packages.push({
        identity: entry.name,
        revisionLabel: "unknown",
        issues: [
          {
            type: "package-symlink",
            severity: "error",
            message: "Package directory is a symbolic link and was not followed",
          },
        ],
      });
    } else if (entry.isDirectory()) {
      packages.push(await inspectPackage(skillsRoot, entry.name));
    }
  }

  return packages;
}

function formatIssue(issue) {
  switch (issue.type) {
    case "hash-mismatch":
      return `HASH MISMATCH ${issue.path} (expected ${issue.expected}, found ${issue.actual})`;
    case "byte-count-mismatch":
      return `BYTE COUNT MISMATCH ${issue.path} (expected ${issue.expected}, found ${issue.actual})`;
    case "file-missing":
      return `MISSING FILE ${issue.path}`;
    case "file-not-regular":
      return `NOT A REGULAR FILE ${issue.path} (${issue.actualType})`;
    case "unexpected-file":
      return `UNEXPECTED FILE ${issue.path}`;
    case "file-unreadable":
      return `UNREADABLE FILE ${issue.path}: ${issue.message}`;
    case "manifest-missing":
    case "manifest-invalid":
    case "package-symlink":
      return issue.message;
    default:
      return `${issue.type}: ${issue.message ?? issue.path ?? "unknown issue"}`;
  }
}

export function formatInventory(packages) {
  const lines = [
    "Canonical skill package inventory (.agents/skills)",
    "Informational only — findings do not block tasks. PASS means recorded file integrity only, not skill correctness or implementation.",
  ];
  let issueCount = 0;
  let warningCount = 0;

  if (packages.length === 0) {
    lines.push("No canonical skill package folders found.");
  }

  for (const skill of packages) {
    const errors = skill.issues.filter((issue) => issue.severity !== "warning");
    const state = skill.issues.length === 0
      ? "PASS"
      : errors.length === 0
        ? "UNVERIFIED (warning)"
        : `ERRORS: ${errors.length}`;
    lines.push(`- ${skill.identity} @ ${skill.revisionLabel} — ${state}`);
    for (const issue of skill.issues) {
      const warning = issue.severity === "warning";
      lines.push(`  - ${warning ? "WARNING" : "ERROR"}: ${formatIssue(issue)}`);
      if (warning) warningCount += 1;
      issueCount += 1;
    }
  }

  const passedCount = packages.filter((skill) => skill.issues.length === 0).length;
  lines.push(
    `Summary: ${packages.length} package(s), ${passedCount} clean, ${issueCount - warningCount} error(s), ${warningCount} warning(s).`,
  );
  return lines.join("\n");
}

async function main() {
  const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
  const skillsRoot = path.resolve(scriptDirectory, "../skills");
  const rootStat = await lstat(skillsRoot);
  if (!rootStat.isDirectory() || rootStat.isSymbolicLink()) {
    throw new Error("The canonical .agents/skills path must be a real directory");
  }

  const packages = await inventorySkills(skillsRoot);
  console.log(formatInventory(packages));
  // This is a diagnostic, never task admission or a validation gate.
  // Integrity errors remain visible above without failing the command.
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(`ERROR: Canonical skill audit could not complete: ${error.message}`);
    console.error("Integrity remains unverified. Informational only — this audit does not block tasks.");
  });
}
