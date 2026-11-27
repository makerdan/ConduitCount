import { createHash, randomUUID } from "node:crypto";
import {
  link,
  lstat,
  mkdir,
  open,
  readFile,
  rename,
  unlink,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import { gateLockOwnerIdentity } from "./owner-identity.mjs";
import { loadPinnedPackage, snapshotRevision, verifyRegressionSnapshot } from "./contracts.mjs";
import {
  RegressionGuardError,
  renderRegressionGuardAnnouncement,
  renderRegressionGuardSection,
  validateRegressionGuard,
} from "./regression-guard.mjs";

export const TIERS = [
  "test-fast",
  "test-standard",
  "test-standard-plus",
  "test-heavy",
];

export const canonicalSkillPath = ".agents/skills/failure-gate-unified/SKILL.md";
export const pinPath =
  "docs/validation/failure-gate/contract-pin.json";
export const tiersPath = "docs/validation/tiers.json";
export const baselinePath = "docs/validation/failure-baseline.json";
export const stateRoot = ".local/failure-gate";
export const legacyStateRoot = "docs/validation/failure-gate";
export const regressionGuardPath = ".agents/skills/regression-guard/SKILL.md";
export const regressionGuardCutoverPath =
  "docs/validation/regression-guard/cutover.json";

export class GateError extends Error {
  constructor(message, state = "BLOCKED") {
    super(message);
    this.name = "GateError";
    this.state = state;
  }
}

function validateTaskId(id) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
    throw new GateError(`Invalid Unified task ID ${id}; expected a provisioned UUID.`);
  }
}

async function verifyMigratedLegacyPair(root, id, localRecordPath, legacyRecordPath) {
  let localRecord;
  let originalRecord;
  let originalRecordBytes;
  try {
    originalRecordBytes = await readFile(legacyRecordPath, "utf8");
    originalRecord = JSON.parse(originalRecordBytes);
    localRecord = JSON.parse(await readFile(localRecordPath, "utf8"));
  } catch (error) {
    throw new GateError(
      `Conflicting local/legacy records for ${id}. Preserve both records; owner repair is required. Migration pair cannot be read: ${error.message}`,
    );
  }
  if (!localRecord.legacyMigration) {
    if (await verifyTaskHistoryMigration(
      root,
      id,
      localRecordPath,
      legacyRecordPath,
      localRecord,
      originalRecord,
      originalRecordBytes,
    )) return true;
    throw new GateError(
      `Conflicting local/legacy records for ${id}. The local copy does not prove an exact supported migration from the preserved legacy revision.`,
    );
  }
  const migration = localRecord.legacyMigration;
  const sourcePlanPath =
    `${legacyStateRoot}/plans/${id}${originalRecord.revision > 1 ? `-r${originalRecord.revision}` : ""}.md`;
  const sourceContractPath =
    `${legacyStateRoot}/contracts/${originalRecord.skillRevision}.md`;
  const originRoot = `${stateRoot}/origins/${id}`;
  const expectedOrigins = {
    record: `${originRoot}/record.json`,
    plan: `${originRoot}/plan.md`,
    contract: `${originRoot}/contract.md`,
  };
  if (
    localRecord.id !== id ||
    localRecord.state !== "SEALED" ||
    localRecord.sealSha256 !== sealDigest(localRecord) ||
    !migration ||
    migration.schemaVersion !== 1 ||
    migration.sourceRecordPath !== `${legacyStateRoot}/records/${id}.json` ||
    migration.sourcePlanPath !== originalRecord.planPath ||
    migration.sourceContractPath !== sourceContractPath ||
    migration.sourceSealSha256 !== originalRecord.sealSha256 ||
    originalRecord.id !== id ||
    originalRecord.state !== "SEALED" ||
    originalRecord.sealSha256 !== sealDigest(originalRecord) ||
    originalRecord.planPath !== sourcePlanPath ||
    migration.sourceRecordSha256 !== sha256(originalRecordBytes) ||
    migration.sourcePlanSha256 !== originalRecord.planSha256 ||
    !/^[a-f0-9]{64}$/.test(migration.sourceContractSha256 ?? "") ||
    !Number.isInteger(localRecord.revision) ||
    localRecord.revision < originalRecord.revision ||
    Object.keys(migration.originPaths ?? {}).length !== 3 ||
    Object.entries(expectedOrigins).some(
      ([key, value]) => migration.originPaths?.[key] !== value,
    )
  ) {
    throw new GateError(
      `Conflicting local/legacy records for ${id}. The local copy does not prove an exact supported migration from the preserved legacy revision.`,
    );
  }
  for (const [key, sourcePath, expectedHash] of [
    ["record", legacyRecordPath, migration.sourceRecordSha256],
    ["plan", path.join(root, sourcePlanPath), migration.sourcePlanSha256],
    ["contract", path.join(root, sourceContractPath), migration.sourceContractSha256],
  ]) {
    const [source, archived] = await Promise.all([
      readFile(sourcePath).catch((error) => {
        throw new GateError(
          `Migrated task ${id} source ${sourcePath} is unavailable: ${error.message}. Preserve its archive and resolve source drift before use.`,
        );
      }),
      readFile(path.join(root, expectedOrigins[key])).catch((error) => {
        throw new GateError(
          `Migrated task ${id} immutable origin ${expectedOrigins[key]} is unavailable: ${error.message}. Restore its exact archive before use.`,
        );
      }),
    ]);
    if (
      sha256(source) !== expectedHash ||
      sha256(archived) !== expectedHash ||
      (key === "contract" && snapshotRevision(source.toString("utf8")) !== originalRecord.skillRevision) ||
      !source.equals(archived)
    ) {
      throw new GateError(
        `Migrated task ${id} source/archive mismatch for ${key}. Preserve both revisions; no ledger is preferred.`,
      );
    }
  }
  return true;
}

// Read-only compatibility for sealed revision-preserving migration records
// created before the current origin-archive format. New migrations use the
// top-level legacyMigration record and immutable origins verified above.
async function verifyTaskHistoryMigration(
  root,
  id,
  localRecordPath,
  legacyRecordPath,
  localRecord,
  originalRecord,
  originalRecordBytes,
) {
  try {
    const historyPath = path.join(
      root,
      stateRoot,
      "records/history",
      id,
      `revision-${originalRecord.revision}.json`,
    );
    const sourcePlanPath = path.join(root, originalRecord.planPath);
    const sourceContractPath = path.join(
      root,
      legacyStateRoot,
      "contracts",
      `${originalRecord.skillRevision}.md`,
    );
    const candidates = (localRecord.amendmentHistory ?? []).filter(entry =>
      entry.legacyMigration?.fromStorageRoot === legacyStateRoot &&
      entry.legacyMigration.legacyRecordPath === path.relative(root, legacyRecordPath) &&
      entry.legacyMigration.fromRevision === originalRecord.revision &&
      entry.legacyMigration.sourceRecordSha256 === sha256(originalRecordBytes) &&
      entry.legacyMigration.sourceSealSha256 === originalRecord.sealSha256 &&
      entry.legacyMigration.sourcePlanPath === originalRecord.planPath &&
      entry.legacyMigration.sourcePlanSha256 === originalRecord.planSha256 &&
      entry.fromRevision === originalRecord.revision &&
      entry.toRevision === originalRecord.revision + 1 &&
      entry.oldTier === originalRecord.validation?.tier &&
      entry.newTier === originalRecord.validation?.tier &&
      entry.oldPlanSha256 === originalRecord.planSha256 &&
      entry.newPlanSha256 === originalRecord.planSha256 &&
      entry.oldSkillRevision === originalRecord.skillRevision &&
      entry.newSkillRevision === originalRecord.skillRevision
    );
    if (
      localRecord.id !== id ||
      localRecord.state !== "SEALED" ||
      localRecord.sealSha256 !== sealDigest(localRecord) ||
      !Number.isInteger(localRecord.revision) ||
      localRecord.revision < originalRecord.revision + 1 ||
      localRecord.planPath !== `${stateRoot}/plans/${id}${localRecord.revision > 1 ? `-r${localRecord.revision}` : ""}.md` ||
      localRecord.localPlanPath !== `.local/tasks/${id}.md` ||
      originalRecord.id !== id ||
      originalRecord.state !== "SEALED" ||
      originalRecord.sealSha256 !== sealDigest(originalRecord) ||
      sha256(originalRecordBytes) !== candidates[0]?.legacyMigration?.sourceRecordSha256 ||
      candidates.length === 0
    ) return false;

    const migration = candidates[0].legacyMigration;
    const firstLocalRevision = candidates[0].toRevision;
    const migrationPlanPath = path.join(
      root,
      stateRoot,
      "plans",
      `${id}${firstLocalRevision > 1 ? `-r${firstLocalRevision}` : ""}.md`,
    );
    const migrationContractPath = path.join(
      root,
      stateRoot,
      "contracts",
      `${originalRecord.skillRevision}.md`,
    );
    const [legacyBytes, archivedRecord, sourcePlan, archivedPlan, sourceContract, archivedContract] =
      await Promise.all([
        readFile(legacyRecordPath),
        readFile(historyPath),
        readFile(sourcePlanPath),
        readFile(migrationPlanPath),
        readFile(sourceContractPath),
        readFile(migrationContractPath),
      ]);
    return (
      legacyBytes.equals(Buffer.from(originalRecordBytes)) &&
      archivedRecord.equals(legacyBytes) &&
      sha256(sourcePlan) === originalRecord.planSha256 &&
      sourcePlan.equals(archivedPlan) &&
      snapshotRevision(sourceContract.toString("utf8")) === originalRecord.skillRevision &&
      sourceContract.equals(archivedContract)
    );
  } catch {
    return false;
  }
}

// Probe existence, not JSON validity: unreadable, reserved or malformed records
// must never cause fallback to another ledger.
export async function resolveTaskLocation(root, id) {
  validateTaskId(id);
  const locations = [];
  for (const storageRoot of [stateRoot, legacyStateRoot]) {
    const recordPath = path.join(root, storageRoot, "records", `${id}.json`);
    try {
      await lstat(recordPath);
      locations.push({ storageRoot, recordPath });
    } catch (error) {
      if (error.code !== "ENOENT") {
        throw new GateError(`Cannot inspect task record ${recordPath}: ${error.message}`);
      }
    }
  }
  if (locations.length > 1) {
    const local = locations.find(({ storageRoot }) => storageRoot === stateRoot);
    const legacy = locations.find(({ storageRoot }) => storageRoot === legacyStateRoot);
    if (local && legacy) {
      await verifyMigratedLegacyPair(root, id, local.recordPath, legacy.recordPath);
      return local;
    }
    throw new GateError(`Conflicting local/legacy records for ${id}. Preserve both records; owner repair is required. No ledger is preferred.`);
  }
  if (!locations.length) {
    throw new GateError(`No readable provisioned task record for ${id}. Provision the task through new-plan.mjs.`);
  }
  return locations[0];
}

export async function requireLocalTaskLocation(root, id) {
  const location = await resolveTaskLocation(root, id);
  if (location.storageRoot === stateRoot) return location;
  await migrateLegacyTask(root, id);
  return resolveTaskLocation(root, id);
}

export function sha256(content) {
  return createHash("sha256").update(content).digest("hex");
}

function sameTierWorkload(tier, validation) {
  return (
    Boolean(tier) &&
    Boolean(validation) &&
    tier.definition === validation.definition &&
    tier.coverage === validation.coverage &&
    tier.timeoutMs === validation.timeoutMs &&
    Array.isArray(tier.command) &&
    Array.isArray(validation.command) &&
    JSON.stringify(tier.command) === JSON.stringify(validation.command)
  );
}

function declaredBaselinesStillMatch(record, baseline) {
  return (record.baselineEntries ?? []).every((declared) => {
    const current = baseline.entries.find((entry) => entry.id === declared.id);
    return (
      current &&
      current.suite === declared.suite &&
      current.test === declared.test &&
      current.signature === declared.signature
    );
  });
}

async function readJson(root, relativePath, label) {
  let text;
  try {
    text = await readFile(path.join(root, relativePath), "utf8");
  } catch (error) {
    throw new GateError(
      `${label} unavailable at ${relativePath}: ${error.message}. Restore or create the valid project-owned ${label} file.`,
    );
  }
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new GateError(
      `${label} is malformed at ${relativePath}: ${error.message}. Repair its JSON before planning or execution.`,
    );
  }
}

export async function readContract(root) {
  const [skill, pin, tiers, baseline, regressionGuardSkill, regressionGuardCutover] =
    await Promise.all([
    readFile(path.join(root, canonicalSkillPath), "utf8").catch((error) => {
      throw new GateError(
        `Canonical Failure Gate source missing at ${canonicalSkillPath}: ${error.message}. Restore the installed canonical source.`,
      );
    }),
    readJson(root, pinPath, "canonical skill pin"),
    readJson(root, tiersPath, "validation tier catalog"),
    readJson(root, baselinePath, "failure baseline catalog"),
    readFile(path.join(root, regressionGuardPath), "utf8").catch((error) => {
      throw new GateError(
        `Canonical Regression Guard source missing at ${regressionGuardPath}: ${error.message}. Restore the installed canonical source.`,
      );
    }),
    readJson(root, regressionGuardCutoverPath, "Regression Guard cutover record"),
  ]);

  let gatePackage;
  let regressionPackage;
  try {
    gatePackage = await loadPinnedPackage(root, canonicalSkillPath, pin, "failure-gate-unified");
    regressionPackage = await loadPinnedPackage(root, regressionGuardPath, regressionGuardCutover, "regression-guard");
  } catch (error) {
    throw new GateError(
      `Canonical skill pin mismatch or adopted revision does not match: ${error.message} Update the canonical source and pin together through owner-directed gate maintenance.`,
    );
  }

  if (
    tiers?.schemaVersion !== 1 ||
    !tiers.tiers ||
    typeof tiers.tiers !== "object"
  ) {
    throw new GateError(
      `${tiersPath} must contain schemaVersion 1 and a tier catalog. Repair this catalog from actual workspace checks.`,
    );
  }
  for (const name of TIERS) {
    if (!Object.hasOwn(tiers.tiers, name)) {
      throw new GateError(
        `${tiersPath} is missing required tier entry ${name}. Restore its registered or unavailable status from actual workloads.`,
      );
    }
  }
  if (
    baseline?.schemaVersion !== 1 ||
    !Array.isArray(baseline.entries) ||
    baseline.entries.some(
      (entry) =>
        !entry ||
        typeof entry.id !== "string" ||
        !entry.id.trim() ||
        typeof entry.suite !== "string" ||
        !entry.suite.trim() ||
        typeof entry.test !== "string" ||
        !entry.test.trim() ||
        typeof entry.signature !== "string" ||
        !entry.signature.trim() ||
        !["ignored", "owned"].includes(entry.status),
    )
  ) {
    throw new GateError(
      `${baselinePath} must contain schemaVersion 1 and entries with non-empty id, suite, test, signature, and ignored/owned status. Repair the catalog; it is not an empty baseline.`,
    );
  }
  const ids = baseline.entries.map((entry) => entry.id);
  if (new Set(ids).size !== ids.length) {
    throw new GateError(
      `${baselinePath} contains duplicate entry IDs. Make each baseline record uniquely addressable.`,
    );
  }
  if (
    regressionGuardCutover?.schemaVersion !== 1 ||
    regressionGuardCutover.skill !== "regression-guard" ||
    regressionGuardCutover.source !== regressionGuardPath ||
    !/^[a-f0-9]{64}$/.test(regressionGuardCutover.adoptedRevision ?? "") ||
    typeof regressionGuardCutover.adoptedAt !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(regressionGuardCutover.adoptedAt) ||
    !Array.isArray(regressionGuardCutover.legacyTaskIds) ||
    regressionGuardCutover.legacyTaskIds.some(
      (id) =>
        typeof id !== "string" ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id),
    ) ||
    new Set(regressionGuardCutover.legacyTaskIds).size !==
      regressionGuardCutover.legacyTaskIds.length
  ) {
    throw new GateError(
      `${regressionGuardCutoverPath} must contain a valid schemaVersion 1 adoption record and explicit legacy task-ID mappings. Missing metadata is not treated as proof of historical applicability.`,
    );
  }
  if (regressionGuardCutover.adoptedRevision !== regressionPackage.revision) {
    throw new GateError(
      `${regressionGuardCutoverPath} adopted revision does not match the installed canonical Regression Guard source. Reconcile adoption through owner-directed gate maintenance; do not infer a new cutover.`,
    );
  }
  return {
    skill: gatePackage.snapshot,
    skillHash: gatePackage.revision,
    tiers,
    baseline,
    regressionGuardSkill: regressionPackage.snapshot,
    regressionGuardHash: regressionPackage.revision,
    regressionGuardCutover,
  };
}

export function getRegisteredTier(tierCatalog, name) {
  if (!TIERS.includes(name)) {
    throw new GateError(
      `Unknown validation tier ${name}. Use one of: ${TIERS.join(", ")}.`,
    );
  }
  const definition = tierCatalog.tiers[name];
  if (
    definition?.status !== "registered" ||
    !Array.isArray(definition.command) ||
    definition.command.length < 2 ||
    !definition.command.every(
      (part) => typeof part === "string" && part.trim().length > 0,
    ) ||
    !Number.isInteger(definition.timeoutMs) ||
    definition.timeoutMs < 1000 ||
    typeof definition.definition !== "string" ||
    !definition.definition.trim() ||
    typeof definition.coverage !== "string" ||
    !definition.coverage.trim()
  ) {
    throw new GateError(
      `Validation tier ${name} is not runnable: ${definition?.definition ?? "no workload definition"}. Register a meaningful workload from actual checks before selecting it.`,
    );
  }
  return definition;
}

function escapeMarkdown(value) {
  return value.replace(/\r?\n/g, " ").trim();
}

function sortKeys(value) {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, sortKeys(value[key])]),
    );
  }
  return value;
}

function sealedPayload(record) {
  return sortKeys({
    id: record.id,
    state: record.state,
    revision: record.revision,
    sealedAt: record.sealedAt,
    skillRevision: record.skillRevision,
    tier: record.tier,
    planPath: record.planPath,
    localPlanPath: record.localPlanPath,
    planSha256: record.planSha256,
    validation: record.validation,
    baselineEntries: record.baselineEntries,
    draft: record.draft,
    regressionGuardRevision: record.regressionGuardRevision,
    regressionGuard: record.regressionGuard,
    legacyMigration: record.legacyMigration,
    amendmentHistory: record.amendmentHistory,
  });
}

export function sealDigest(record) {
  return sha256(JSON.stringify(sealedPayload(record)));
}

function resolveBaselineDeclarations(baseline, declarations) {
  if (!Array.isArray(declarations) || declarations.length === 0) {
    if (baseline.entries.length > 0) {
      throw new GateError(
        `The inspected baseline catalog contains ${baseline.entries.length} record(s). Decide applicability for each exact record with --baseline ignored:<id>, --baseline owned:<id>, or --baseline none-known after scope review.`,
      );
    }
    return [];
  }
  if (declarations.length === 1 && declarations[0] === "none-known") {
    return [];
  }
  const resolved = [];
  for (const declaration of declarations) {
    const match = /^(ignored|owned):(.+)$/.exec(declaration);
    if (!match) {
      throw new GateError(
        `Invalid baseline declaration ${declaration}. Use none-known, ignored:<entry-id>, or owned:<entry-id>.`,
      );
    }
    const entry = baseline.entries.find((candidate) => candidate.id === match[2]);
    if (!entry) {
      throw new GateError(
        `Baseline entry ${match[2]} does not exist in ${baselinePath}. Use an exact catalog record or repair the catalog.`,
      );
    }
    resolved.push({ entry, ownership: match[1] });
  }
  if (new Set(resolved.map(({ entry }) => entry.id)).size !== resolved.length) {
    throw new GateError("A baseline entry was declared more than once.");
  }
  return resolved;
}

export function renderPlan({
  id,
  title,
  objective,
  scope,
  done,
  tierName,
  tier,
  why,
  baselineDeclarations,
  regressionGuard,
  regressionGuardRevision,
}) {
  const baselineSection =
    baselineDeclarations.length === 0
      ? "None known at plan time. Treat every failure as a potential regression.\n\n**Flaky-test rule:** A passing retry establishes intermittency, not pre-existing provenance."
      : baselineDeclarations
          .map(
            ({ entry, ownership }) =>
              `**${ownership === "ignored" ? "Ignored baseline" : "Owned baseline repair"}:** \`${entry.id}\` — suite: \`${entry.suite}\`; test: \`${entry.test}\`; signature: \`${entry.signature}\`.`,
          )
          .join("\n\n") +
        "\n\n**Flaky-test rule:** A passing retry establishes intermittency, not pre-existing provenance.";
  const invocation = `node scripts/failure-gate/run-tier.mjs ${id} --tier ${tierName}`;
  const regressionGuardSection =
    renderRegressionGuardSection(regressionGuard);
  const regressionGuardClassification = [
    regressionGuard.form,
    ...regressionGuard.classification,
  ].join("; ");

  return `# ${escapeMarkdown(title)}

**Unified task ID:** \`${id}\`
**Canonical skill revision:** \`${"sha256:"}${"(sealed by the provisioner)"}\`
**Regression Guard revision:** \`sha256:${regressionGuardRevision}\`
**Regression Guard classification:** \`${escapeMarkdown(regressionGuardClassification)}\`
**Classification rationale:** ${escapeMarkdown(regressionGuard.rationale)}

## What & Why
${escapeMarkdown(objective)}

## Scope
${escapeMarkdown(scope)}

## Done looks like
- ${escapeMarkdown(done)}

## Pre-existing failures to ignore
${baselineSection}

## Validation
**Command:** \`${tierName}\`
**Why:** ${escapeMarkdown(why)}
**Coverage evidence:** \`${tier.definition}\`; ${escapeMarkdown(tier.coverage)} Supported invocation: \`${invocation}\`.
**Do not switch tiers:** This task ID is strictly bound to this tier. Other tiers will block execution; use \`node scripts/failure-gate/amend-plan.mjs ${id} --reason "..." --tier <registered-tier> --why "coverage rationale"\` for an authorized tier change. The amendment creates a new sealed revision and preserves the old binding and evidence.
${regressionGuardSection ? `\n${regressionGuardSection}\n` : ""}

## Execution boundary
Run only after the relevant work is authorized through the project's normal task workflow. The local gate guards its own plans and runner; it does not intercept Replit's native Start button or arbitrary Agent edits.
`;
}

export async function atomicWrite(filePath, content, mode = 0o644) {
  await mkdir(path.dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.${process.pid}.${randomUUID()}.tmp`;
  await writeFile(tempPath, content, { encoding: "utf8", mode, flag: "wx" });
  await rename(tempPath, filePath);
}

async function writeImmutable(filePath, content, mode = 0o644) {
  await mkdir(path.dirname(filePath), { recursive: true });
  let handle;
  try {
    handle = await open(filePath, "wx", mode);
    await handle.writeFile(content);
    await handle.sync();
  } catch (error) {
    throw new GateError(
      `Could not create immutable record ${filePath}: ${error.message}. Do not overwrite or reuse this revision; restore from source history or provision new work.`,
    );
  } finally {
    await handle?.close();
  }
}

async function writeImmutableOrVerify(filePath, content, mode = 0o644) {
  try {
    await writeImmutable(filePath, content, mode);
  } catch (error) {
    if (!error.message.includes("EEXIST")) throw error;
    const existing = await readFile(filePath, "utf8").catch((readError) => {
      throw new GateError(
        `Existing immutable revision is unreadable at ${filePath}: ${readError.message}. Restore it from history.`,
      );
    });
    if (existing !== content) {
      throw new GateError(
        `An immutable revision already exists with different content at ${filePath}. Preserve history and choose the supported recovery route.`,
      );
    }
  }
}

// Migration preparation must be restart-safe: publish complete bytes exclusively,
// never expose partially written origin snapshots or replace another task record.
async function publishMigrationFile(filePath, content, { verifyExisting = true } = {}) {
  await mkdir(path.dirname(filePath), { recursive: true });
  const stagingPath = `${filePath}.${process.pid}.${randomUUID()}.tmp`;
  let handle;
  try {
    handle = await open(stagingPath, "wx", 0o644);
    await handle.writeFile(content);
    await handle.sync();
    await handle.close();
    handle = undefined;
    try {
      await link(stagingPath, filePath);
    } catch (error) {
      if (error.code !== "EEXIST" || !verifyExisting) throw error;
      const existing = await readFile(filePath);
      if (!existing.equals(Buffer.from(content))) {
        throw new GateError(
          `Legacy migration preparation conflicts with existing bytes at ${filePath}. Preserve them and reconcile this exact file; no source or active record was replaced.`,
        );
      }
    }
  } finally {
    await handle?.close();
    await unlink(stagingPath).catch((error) => {
      if (error.code !== "ENOENT") throw error;
    });
  }
}

async function persistContractSnapshot(root, skillHash, skill, folder = "contracts") {
  const contractDir = path.join(root, stateRoot, folder);
  await mkdir(contractDir, { recursive: true });
  const contractPath = path.join(contractDir, `${skillHash}.md`);
  // Publish complete bytes atomically without replacing any existing snapshot.
  // An exclusive destination open exposes an empty/partial file to concurrent
  // provisioners, which can otherwise misclassify it as a historical collision.
  const temporaryPath = `${contractPath}.${process.pid}.${randomUUID()}.tmp`;
  try {
    const handle = await open(temporaryPath, "wx", 0o644);
    try {
      await handle.writeFile(skill);
      await handle.sync();
    } finally {
      await handle.close();
    }
    await link(temporaryPath, contractPath);
  } catch (error) {
    if (error.code !== "EEXIST") {
      throw new GateError(
        `Could not preserve canonical skill revision at ${contractPath}: ${error.message}. Restore project storage before provisioning.`,
      );
    }
    const existing = await readFile(contractPath, "utf8").catch((readError) => {
      throw new GateError(
        `Historical skill revision is unreadable at ${contractPath}: ${readError.message}. Restore it before provisioning.`,
      );
    });
    if (snapshotRevision(existing) !== skillHash || existing !== skill) {
      throw new GateError(
        `Historical skill revision collision at ${contractPath}. Restore the exact canonical content; do not overwrite the recorded revision.`,
      );
    }
  } finally {
    await unlink(temporaryPath).catch((error) => {
      if (error.code !== "ENOENT") throw error;
    });
  }
}

// Shared read-only preparation: no snapshots, reservations or bindings.
export async function prepareDraft(root, input) {
  const {
    skill,
    skillHash,
    tiers,
    baseline,
    regressionGuardHash,
    regressionGuardSkill,
  } = await readContract(root);
  const tier = getRegisteredTier(tiers, input.tier);
  const declarations = resolveBaselineDeclarations(
    baseline,
    input.baselineDeclarations,
  );
  let regressionGuard;
  try {
    regressionGuard = validateRegressionGuard(input.regressionGuard);
  } catch (error) {
    if (error instanceof RegressionGuardError) {
      throw new GateError(error.message);
    }
    throw error;
  }
  for (const [key, label] of [
    ["title", "title"],
    ["objective", "objective"],
    ["scope", "scope"],
    ["done", "observable Done looks like"],
    ["why", "tier coverage rationale"],
  ]) {
    if (typeof input[key] !== "string" || !input[key].trim()) {
      throw new GateError(`Missing required ${label}.`);
    }
  }

  return { skill, skillHash, tiers, baseline, regressionGuardHash, regressionGuardSkill, tier, declarations, regressionGuard };
}

export async function provisionTask(root, input, { beforePublish, onReserved } = {}) {
  const { skill, skillHash, tiers, baseline, regressionGuardHash, regressionGuardSkill, tier, declarations, regressionGuard } =
    await prepareDraft(root, input);
  await persistContractSnapshot(root, skillHash, skill);
  await persistContractSnapshot(root, regressionGuardHash, regressionGuardSkill, "regression-guard-contracts");
  const id = randomUUID();
  const recordsDir = path.join(root, stateRoot, "records");
  const planDir = path.join(root, stateRoot, "plans");
  const localTaskDir = path.join(root, ".local/tasks");
  await Promise.all([
    mkdir(recordsDir, { recursive: true }),
    mkdir(planDir, { recursive: true }),
    mkdir(localTaskDir, { recursive: true }),
  ]);
  const recordPath = path.join(recordsDir, `${id}.json`);
  // Never reserve an ID already consumed by either ledger, even an interrupted
  // legacy reservation. Exclusive local creation handles concurrent new writers.
  try {
    await lstat(path.join(root, legacyStateRoot, "records", `${id}.json`));
    throw new GateError(`Task ID ${id} is already consumed in the legacy ledger; provision a new UUID.`);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  const reservation = {
    id,
    state: "RESERVED",
    reservedAt: new Date().toISOString(),
    skillRevision: skillHash,
    regressionGuardRevision: regressionGuardHash,
    tier: input.tier,
  };
  let handle;
  try {
    handle = await open(recordPath, "wx", 0o644);
    await handle.writeFile(`${JSON.stringify(reservation, null, 2)}\n`);
    await handle.sync();
  } catch (error) {
    await handle?.close();
    throw new GateError(
      `Could not reserve a unique task identity at ${recordPath}: ${error.message}. Do not reuse a manually chosen ID; retry provisioning to mint a new UUID.`,
    );
  } finally {
    await handle?.close();
  }

  try {
    await onReserved?.(id);
    let plan = renderPlan({
      id,
      ...input,
      tierName: input.tier,
      tier,
      baselineDeclarations: declarations,
      regressionGuard,
      regressionGuardRevision: regressionGuardHash,
    });
    plan = plan.replace(
      "**Canonical skill revision:** `sha256:(sealed by the provisioner)`",
      `**Canonical skill revision:** \`sha256:${skillHash}\``,
    );
    const localPlanPath = path.join(localTaskDir, `${id}.md`);
    const durablePlanPath = path.join(planDir, `${id}.md`);
    const planHash = sha256(plan);
    validatePlanText({
      id,
      plan,
      contract: { skillHash, tiers, baseline },
      expectedTier: input.tier,
      regressionGuard,
      regressionGuardRevision: regressionGuardHash,
    });
    await beforePublish?.({
      id,
      regressionGuard,
      announcement: renderRegressionGuardAnnouncement(regressionGuard),
    });
    await atomicWrite(localPlanPath, plan);
    await writeImmutable(durablePlanPath, plan);
    const admitted = {
      ...reservation,
      state: "SEALED",
      revision: 1,
      sealedAt: new Date().toISOString(),
      planPath: `${stateRoot}/plans/${id}.md`,
      localPlanPath: `.local/tasks/${id}.md`,
      planSha256: planHash,
      validation: {
        tier: input.tier,
        definition: tier.definition,
        coverage: tier.coverage,
        command: tier.command,
        timeoutMs: tier.timeoutMs,
        rationale: escapeMarkdown(input.why),
      },
      regressionGuardRevision: regressionGuardHash,
      regressionGuard,
      baselineEntries: declarations.map(({ entry, ownership }) => ({
        id: entry.id,
        ownership,
        suite: entry.suite,
        test: entry.test,
        signature: entry.signature,
      })),
      draft: {
        title: input.title,
        objective: input.objective,
        scope: input.scope,
        done: input.done,
        why: input.why,
        regressionGuard,
        baselineDeclarations: declarations.map(
          ({ entry, ownership }) => `${ownership}:${entry.id}`,
        ),
      },
      amendmentHistory: [],
      latestCompletionState: "INCOMPLETE",
      runs: [],
    };
    admitted.sealSha256 = sealDigest(admitted);
    await atomicWrite(recordPath, `${JSON.stringify(admitted, null, 2)}\n`);
    return {
      id,
      planPath: localPlanPath,
      durablePlanPath,
      recordPath: path.relative(root, recordPath),
      planSha256: planHash,
    };
  } catch (error) {
    await Promise.all(
      [
        path.join(localTaskDir, `${id}.md`),
        path.join(planDir, `${id}.md`),
      ].map((candidate) => unlink(candidate).catch(() => {})),
    );
    throw new GateError(
      `Task ID ${id} remains permanently RESERVED; no implementation plan was admitted. Repair the reported provisioner/plan issue and provision new work with a new ID. Cause: ${error.message}`,
    );
  }
}

export function validatePlanText({
  id,
  plan,
  contract,
  expectedTier,
  record,
  regressionGuard,
  regressionGuardRevision,
  requireRegressionGuard = true,
}) {
  const matches = [...plan.matchAll(/^## Validation\s*$/gm)];
  if (matches.length !== 1) {
    throw new GateError(
      `Plan ${id} must contain exactly one ## Validation section.`,
    );
  }
  if (!plan.includes(`**Unified task ID:** \`${id}\``)) {
    throw new GateError(`Plan identity does not match reserved ID ${id}.`);
  }
  const baseSection = plan.match(
    /^## Pre-existing failures to ignore\s*\n([\s\S]*?)(?=^## |\s*$)/m,
  )?.[1];
  if (!baseSection) {
    throw new GateError(
      `Plan ${id} is missing its pre-existing failure declaration section.`,
    );
  }
  if (
    !baseSection.includes("**Ignored baseline:**") &&
    !baseSection.includes("**Owned baseline repair:**") &&
    !baseSection.includes("None known at plan time.")
  ) {
    throw new GateError(
      `Plan ${id} must declare exact applicable baselines or state None known after catalog inspection.`,
    );
  }
  const declaredSkillRevision = plan.match(
    /^\*\*Canonical skill revision:\*\*\s+`sha256:([a-f0-9]{64})`$/m,
  )?.[1];
  if (record && declaredSkillRevision !== record.skillRevision) {
    throw new GateError(
      `Plan ${id} names canonical revision ${declaredSkillRevision ?? "none"}, but its sealed record names ${record.skillRevision}. Restore the exact sealed plan or use the supported amendment command.`,
    );
  }
  const selectedTier = plan.match(/^\*\*Command:\*\*\s+`([^`]+)`/m)?.[1];
  const boundTier = expectedTier ?? record?.validation?.tier;
  if (!boundTier || selectedTier !== boundTier) {
    throw new GateError(
      `Plan ${id} declares tier ${selectedTier ?? "none"}, but its binding is ${boundTier ?? "missing"}. Restore the sealed tier or use amend-plan.mjs after confirming authorization and rationale.`,
    );
  }
  getRegisteredTier(contract.tiers, boundTier);
  const declarations = [
    ...baseSection.matchAll(
      /\*\*(Ignored baseline|Owned baseline repair):\*\*\s+`([^`]+)`/g,
    ),
  ];
  const baselineIds = declarations.map((match) => match[2]);
  const expectedIds = (record?.baselineEntries ?? [])
    .map((entry) => entry.id)
    .sort();
  if (record && JSON.stringify([...baselineIds].sort()) !== JSON.stringify(expectedIds)) {
    throw new GateError(
      `Plan ${id} baseline declarations differ from its sealed record. Restore the exact sealed plan or use amend-plan.mjs after confirming authorization and exact catalog matches.`,
    );
  }
  for (const match of declarations) {
    const entry = contract.baseline.entries.find(
      (candidate) => candidate.id === match[2],
    );
    if (!entry) {
      throw new GateError(
        `Plan ${id} references missing baseline ${match[2]}; repair the catalog or use the supported plan amendment route.`,
      );
    }
    const requiredLabel =
      match[1] === "Ignored baseline" ? "ignored" : "owned";
    const boundEntry = record?.baselineEntries.find(
      (item) => item.id === entry.id,
    );
    if (record && boundEntry?.ownership !== requiredLabel) {
      throw new GateError(
        `Plan ${id} has a changed ownership label for baseline ${entry.id}. Restore the exact sealed plan or use amend-plan.mjs after confirming authorization.`,
      );
    }
    const exactDeclaration =
      `\`${entry.id}\` — suite: \`${entry.suite}\`; test: \`${entry.test}\`; signature: \`${entry.signature}\`.`;
    if (!baseSection.includes(exactDeclaration)) {
      throw new GateError(
        `Plan ${id} does not match the exact suite, test, and signature for baseline ${entry.id}. Restore the catalog entry or use amend-plan.mjs after confirming authorization and exact catalog matches.`,
      );
    }
    if (
      record &&
      (boundEntry.suite !== entry.suite ||
        boundEntry.test !== entry.test ||
        boundEntry.signature !== entry.signature)
    ) {
      throw new GateError(
        `Baseline ${entry.id} changed after task ${id} was sealed. Preserve the historical record and use amend-plan.mjs only after the catalog history and task authorization are reconciled.`,
      );
    }
  }
  if (
    !plan.includes("**Flaky-test rule:** A passing retry establishes intermittency, not pre-existing provenance.")
  ) {
    throw new GateError(`Plan ${id} is missing the required flaky-test rule.`);
  }
  if (!plan.includes("**Do not switch tiers:**")) {
    throw new GateError(
      `Plan ${id} is missing its wrong-tier rejection declaration.`,
    );
  }
  const guard = regressionGuard ?? record?.regressionGuard;
  const guardRevision =
    regressionGuardRevision ?? record?.regressionGuardRevision;
  if (!guard && !guardRevision && !requireRegressionGuard) return;
  if (!guard || !/^[a-f0-9]{64}$/.test(guardRevision ?? "")) {
    throw new GateError(
      `Plan ${id} is missing a revision-bound Regression Guard declaration.`,
    );
  }
  let validGuard;
  try {
    validGuard = validateRegressionGuard(guard);
  } catch (error) {
    if (error instanceof RegressionGuardError) {
      throw new GateError(
        `Plan ${id} has an invalid Regression Guard declaration: ${error.message}`,
      );
    }
    throw error;
  }
  const declaredGuardRevision = plan.match(
    /^\*\*Regression Guard revision:\*\*\s+`sha256:([a-f0-9]{64})`$/m,
  )?.[1];
  const expectedClassification = [
    validGuard.form,
    ...validGuard.classification,
  ].join("; ");
  const metadataUnique = [
    "Regression Guard revision",
    "Regression Guard classification",
    "Classification rationale",
  ].every((label) =>
    plan.split("\n").filter((line) => line.startsWith(`**${label}:**`)).length === 1,
  );
  if (
    !metadataUnique ||
    declaredGuardRevision !== guardRevision ||
    !plan.includes(
      `**Regression Guard classification:** \`${expectedClassification}\``,
    ) ||
    !plan.includes(
      `**Classification rationale:** ${escapeMarkdown(validGuard.rationale)}`,
    )
  ) {
    throw new GateError(
      `Plan ${id} has a Regression Guard metadata/revision mismatch. Restore the sealed plan or use the supported amendment route.`,
    );
  }
  const guardHeadings = [
    ...plan.matchAll(/^## Regression Guard\s*$/gm),
  ];
  const expectedSection = renderRegressionGuardSection(validGuard);
  const sectionTail = guardHeadings.length === 1
    ? plan.slice(guardHeadings[0].index)
    : "";
  const nextHeading = sectionTail.indexOf("\n## ");
  const actualSection = (nextHeading < 0
    ? sectionTail
    : sectionTail.slice(0, nextHeading)).trim();
  if (validGuard.form === "excluded") {
    if (guardHeadings.length !== 0) {
      throw new GateError(
        `Plan ${id} declares excluded work but also contains a Regression Guard section. Resolve the contradictory classification.`,
      );
    }
  } else if (
    guardHeadings.length !== 1 ||
    actualSection !== expectedSection.trim()
  ) {
    throw new GateError(
      `Plan ${id} must contain exactly one complete Regression Guard section matching its sealed declaration.`,
    );
  }
}

export async function readSealedTask(
  root,
  id,
  { allowCatalogDrift = false, allowMissingLocalPlan = false } = {},
) {
  const { recordPath, storageRoot } = await resolveTaskLocation(root, id);
  let record;
  try {
    record = JSON.parse(await readFile(recordPath, "utf8"));
  } catch (error) {
    throw new GateError(
      `No readable provisioned task record for ${id} at ${path.relative(root, recordPath)}: ${error.message}. Provision the task through new-plan.mjs.`,
    );
  }
  if (record.id !== id || record.state !== "SEALED") {
    throw new GateError(
      `Task ${id} is ${record.state ?? "unrecognized"}, not admitted. Do not run validation; repair the plan guard or provision a new task.`,
    );
  }
  if (record.sealSha256 !== sealDigest(record)) {
    throw new GateError(
      `Sealed task record integrity mismatch for ${id}; its admission metadata or tier binding was edited. Restore the sealed record from source history or repair the gate through its owner-directed route.`,
    );
  }
  const expectedPlanPath = `${storageRoot}/plans/${id}${record.revision > 1 ? `-r${record.revision}` : ""}.md`;
  if (
    !Number.isInteger(record.revision) || record.revision < 1 ||
    record.planPath !== expectedPlanPath ||
    record.localPlanPath !== `.local/tasks/${id}.md`
  ) {
    throw new GateError(`Task ${id} has paths inconsistent with its recorded ledger/revision. Preserve its seal; do not migrate or rebind it by path fallback.`);
  }
  const contract = await readContract(root);
  const legacyRegressionGuardRecord =
    !record.regressionGuardRevision &&
    contract.regressionGuardCutover.legacyTaskIds.includes(id);
  if (!record.regressionGuardRevision && !legacyRegressionGuardRecord) {
    throw new GateError(
      `Task ${id} has no Regression Guard revision and is not listed in the explicit cutover record. Preserve the record and reconcile its governing revision; missing metadata alone is not historical evidence.`,
    );
  }
  if (record.regressionGuardRevision) {
    if (
      !/^[a-f0-9]{64}$/.test(record.regressionGuardRevision) ||
      !record.regressionGuard
    ) {
      throw new GateError(
        `Task ${id} has incomplete Regression Guard revision metadata. Preserve its history and reconcile the record through owner-directed maintenance.`,
      );
    }
  }
  if (!allowCatalogDrift) {
    const currentTier = getRegisteredTier(
      contract.tiers,
      record.validation?.tier,
    );
    if (!sameTierWorkload(currentTier, record.validation)) {
      throw new GateError(
        `The bound tier workload for ${id} differs from the current tier catalog. Do not execute this revision; reassess coverage and use amend-plan.mjs with a new --why rationale after confirming approval.`,
      );
    }
  }
  if (!/^[a-f0-9]{64}$/.test(record.skillRevision ?? "")) {
    throw new GateError(
      `Task ${id} has an invalid canonical skill revision ${record.skillRevision}. Restore its recorded contract revision from history.`,
    );
  }
  const historicalContractPath = path.join(
    root,
    storageRoot,
    "contracts",
    `${record.skillRevision}.md`,
  );
  const historicalContract = await readFile(historicalContractPath, "utf8").catch(
    (error) => {
      throw new GateError(
        `Task ${id} requires canonical skill revision ${record.skillRevision}, but its preserved contract is unavailable at ${path.relative(root, historicalContractPath)}: ${error.message}. Restore that exact revision from project history; do not rebind the task.`,
      );
    },
  );
  if (snapshotRevision(historicalContract) !== record.skillRevision) {
    throw new GateError(
      `Preserved canonical skill revision for task ${id} does not match its recorded digest. Restore the exact revision from project history.`,
    );
  }
  if (record.regressionGuardRevision) {
    try {
      await verifyRegressionSnapshot(root, storageRoot, record.regressionGuardRevision, contract.regressionGuardCutover);
    } catch (error) {
      throw new GateError(`Task ${id} governing Regression Guard contract unavailable: ${error.message}`);
    }
  }
  const planPath = path.join(root, record.planPath);
  let plan;
  try {
    plan = await readFile(planPath, "utf8");
  } catch (error) {
    throw new GateError(
      `Sealed plan unavailable for ${id} at ${record.planPath}: ${error.message}. Restore the durable plan from its admitted revision.`,
    );
  }
  const actualHash = sha256(plan);
  if (actualHash !== record.planSha256) {
    throw new GateError(
      `Sealed plan digest mismatch for ${id}: expected ${record.planSha256}, observed ${actualHash}. Do not execute; restore the exact sealed plan or prepare an authorized amendment with amend-plan.mjs.`,
    );
  }
  const localPlanPath = path.join(root, record.localPlanPath);
  try {
    const localPlan = await readFile(localPlanPath, "utf8");
    if (sha256(localPlan) !== record.planSha256) {
      throw new GateError(
        `Local task plan differs from sealed plan ${id} at ${record.localPlanPath}. Restore it from the durable sealed revision or use amend-plan.mjs after confirming authorization.`,
      );
    }
  } catch (error) {
    if (error instanceof GateError) throw error;
    if (error.code !== "ENOENT") {
      throw new GateError(
        `Local task plan cannot be read at ${record.localPlanPath}: ${error.message}. Restore it from the durable sealed revision.`,
      );
    }
    if (!allowMissingLocalPlan || storageRoot !== legacyStateRoot) {
      throw new GateError(
        `Local task plan is missing at ${record.localPlanPath}. Validation is read-only; explicitly restore the exact durable sealed revision before retrying.`,
      );
    }
  }
  let planContract = contract;
  if (allowCatalogDrift) {
    if (!Array.isArray(record.baselineEntries)) {
      throw new GateError(
        `Task ${id} has no preserved baseline declarations to validate for amendment. Preserve its history and repair the record through owner-directed gate maintenance.`,
      );
    }
    planContract = {
      ...contract,
      tiers: {
        ...contract.tiers,
        tiers: {
          ...contract.tiers.tiers,
          [record.validation?.tier]: {
            status: "registered",
            command: record.validation?.command,
            timeoutMs: record.validation?.timeoutMs,
            definition: record.validation?.definition,
            coverage: record.validation?.coverage,
          },
        },
      },
      baseline: {
        ...contract.baseline,
        entries: record.baselineEntries.map((entry) => ({
          id: entry.id,
          suite: entry.suite,
          test: entry.test,
          signature: entry.signature,
          status: entry.ownership === "ignored" ? "ignored" : "owned",
        })),
      },
    };
  }
  validatePlanText({
    id,
    plan,
    contract: planContract,
    expectedTier: record.validation?.tier,
    record,
    requireRegressionGuard: !legacyRegressionGuardRecord,
  });
  return { record, contract, plan, recordPath, planPath, storageRoot };
}

export async function migrateLegacyTask(root, id) {
  const initial = await resolveTaskLocation(root, id);
  if (initial.storageRoot === stateRoot) return { ...initial, migrated: false };
  const lockDir = path.join(root, stateRoot, "locks");
  const lockPath = path.join(lockDir, `${id}.lock`);
  await mkdir(lockDir, { recursive: true });
  let lock;
  try {
    lock = await open(lockPath, "wx", 0o600);
    await lock.writeFile(JSON.stringify({
      ...await gateLockOwnerIdentity(),
      taskId: id,
      mode: "legacy-local-migration",
      startedAt: new Date().toISOString(),
    }));
    await lock.sync();
  } catch (error) {
    if (lock) {
      await lock.close();
      await unlink(lockPath).catch(() => {});
    }
    throw new GateError(
      `Cannot migrate legacy task ${id} while its lifecycle is active or its lock needs owner repair: ${error.message}.`,
    );
  }

  try {
    const currentLocation = await resolveTaskLocation(root, id);
    if (currentLocation.storageRoot === stateRoot) {
      return { ...currentLocation, migrated: false };
    }
    const source = await readSealedTask(root, id, {
      allowCatalogDrift: true,
      allowMissingLocalPlan: true,
    });
    if (source.storageRoot !== legacyStateRoot) {
      throw new GateError(
        `Task ${id} changed storage roots during migration. Retry after inspecting its current record.`,
      );
    }
    const recordBytes = await readFile(source.recordPath);
    const planBytes = Buffer.from(source.plan, "utf8");
    const sourceContractPath = path.join(
      root,
      legacyStateRoot,
      "contracts",
      `${source.record.skillRevision}.md`,
    );
    const contractBytes = await readFile(sourceContractPath);
    if (JSON.stringify(JSON.parse(recordBytes)) !== JSON.stringify(source.record)) {
      throw new GateError(
        `Legacy task ${id} changed while its migration source was being read.`,
      );
    }
    if (
      sha256(planBytes) !== source.record.planSha256 ||
      snapshotRevision(contractBytes.toString("utf8")) !== source.record.skillRevision
    ) {
      throw new GateError(
        `Legacy task ${id} plan or governing contract bytes do not match the sealed digests; migration stopped without changing its source.`,
      );
    }

    const originRoot = `${stateRoot}/origins/${id}`;
    const originPaths = {
      record: `${originRoot}/record.json`,
      plan: `${originRoot}/plan.md`,
      contract: `${originRoot}/contract.md`,
    };
    await publishMigrationFile(
      path.join(root, originPaths.record),
      recordBytes,
    );
    await publishMigrationFile(
      path.join(root, originPaths.plan),
      planBytes,
    );
    await publishMigrationFile(
      path.join(root, originPaths.contract),
      contractBytes,
    );

    const localPlanPath =
      `${stateRoot}/plans/${id}${source.record.revision > 1 ? `-r${source.record.revision}` : ""}.md`;
    const localContractPath =
      `${stateRoot}/contracts/${source.record.skillRevision}.md`;
    await publishMigrationFile(
      path.join(root, localPlanPath),
      planBytes,
    );
    await publishMigrationFile(
      path.join(root, localContractPath),
      contractBytes,
    );
    if (source.record.regressionGuardRevision === source.contract.regressionGuardHash) {
      const preserved = await verifyRegressionSnapshot(
        root, legacyStateRoot, source.record.regressionGuardRevision,
        source.contract.regressionGuardCutover,
      );
      await publishMigrationFile(
        path.join(root, stateRoot, "regression-guard-contracts", `${source.record.regressionGuardRevision}.md`),
        Buffer.from(preserved.snapshot),
      );
    }
    const workingCopyPath = path.join(root, source.record.localPlanPath);
    try {
      const existingWorkingCopy = await readFile(workingCopyPath);
      if (!existingWorkingCopy.equals(planBytes)) {
        throw new GateError(
          `Legacy task ${id} has a mismatched local working plan. It was not overwritten; restore or reconcile it explicitly before migration.`,
        );
      }
    } catch (error) {
      if (error instanceof GateError) throw error;
      if (error.code !== "ENOENT") {
        throw new GateError(
          `Cannot inspect the local working plan for ${id}: ${error.message}.`,
        );
      }
      await publishMigrationFile(workingCopyPath, planBytes);
    }

    const currentRecordBytes = await readFile(source.recordPath);
    const currentPlanBytes = await readFile(source.planPath);
    const currentContractBytes = await readFile(sourceContractPath);
    if (
      !currentRecordBytes.equals(recordBytes) ||
      !currentPlanBytes.equals(planBytes) ||
      !currentContractBytes.equals(contractBytes)
    ) {
      throw new GateError(
        `Legacy task ${id} changed during migration. Its source files were left untouched; inspect the local preparation before retrying.`,
      );
    }
    const localRecordPath = path.join(
      root,
      stateRoot,
      "records",
      `${id}.json`,
    );
    const migrated = {
      ...source.record,
      planPath: localPlanPath,
      legacyMigration: {
        schemaVersion: 1,
        sourceRecordPath: `${legacyStateRoot}/records/${id}.json`,
        sourceRecordSha256: sha256(recordBytes),
        sourcePlanPath: source.record.planPath,
        sourcePlanSha256: sha256(planBytes),
        sourceContractPath: `${legacyStateRoot}/contracts/${source.record.skillRevision}.md`,
        sourceContractSha256: sha256(contractBytes),
        sourceSealSha256: source.record.sealSha256,
        originPaths,
        migratedAt: new Date().toISOString(),
      },
    };
    migrated.sealSha256 = sealDigest(migrated);
    await publishMigrationFile(
      localRecordPath,
      `${JSON.stringify(migrated, null, 2)}\n`,
      { verifyExisting: false },
    );
    await resolveTaskLocation(root, id);
    return { storageRoot: stateRoot, recordPath: localRecordPath, migrated: true };
  } finally {
    await lock?.close();
    await unlink(lockPath).catch(() => {});
  }
}

export async function amendTask(root, id, input, { beforePublish } = {}) {
  if (!input.reason?.trim()) {
    throw new GateError("An amendment requires a concrete rationale.");
  }
  await requireLocalTaskLocation(root, id);
  const lockDir = path.join(root, ".local/failure-gate/locks");
  await mkdir(lockDir, { recursive: true });
  const lockPath = path.join(lockDir, `${id}.lock`);
  let lock;
  try {
    lock = await open(lockPath, "wx", 0o600);
    await lock.writeFile(
      JSON.stringify({
        ...await gateLockOwnerIdentity(),
        taskId: id,
        mode: "amendment",
        startedAt: new Date().toISOString(),
      }),
    );
    await lock.sync();
  } catch (error) {
    throw new GateError(
      `Cannot amend task ${id} while a validation run is active or its lock needs owner repair at ${path.relative(root, lockPath)}: ${error.message}. Wait for the run to finish. This checkout has no supported gate lock recovery command; do not delete or edit the lock.`,
    );
  }

  try {
    const { record, contract, plan, recordPath } = await readSealedTask(
      root,
      id,
      { allowCatalogDrift: true },
    );
    if (!record.draft || !Number.isInteger(record.revision)) {
      throw new GateError(
        `Task ${id} lacks amendment-ready sealed metadata. Preserve its historical plan; do not retrofit it in place.`,
      );
    }
    const nextTierName = input.tier ?? record.validation.tier;
    const tier = getRegisteredTier(contract.tiers, nextTierName);
    const workloadChanged =
      nextTierName !== record.validation.tier ||
      !sameTierWorkload(
        contract.tiers.tiers[record.validation.tier],
        record.validation,
      );
    if (workloadChanged && !input.why?.trim()) {
      throw new GateError(
        `A tier or workload change for ${id} requires a new --why rationale naming the changed coverage and workload evidence.`,
      );
    }
    if (
      !declaredBaselinesStillMatch(record, contract.baseline) &&
      !(input.baselineDeclarations?.length > 0)
    ) {
      throw new GateError(
        `A declared baseline for ${id} changed or disappeared from the current catalog. Reinspect it and pass explicit --baseline decisions for the amended plan; do not silently reuse the old declaration.`,
      );
    }
    const declarationsInput =
      (input.baselineDeclarations?.length ?? 0) > 0
        ? input.baselineDeclarations
        : record.draft.baselineDeclarations;
    const declarations = resolveBaselineDeclarations(
      contract.baseline,
      declarationsInput,
    );
    const scopeChanged = ["title", "objective", "scope", "done"].some(
      (field) => input[field] !== undefined && input[field] !== record.draft[field],
    );
    if (scopeChanged && input.regressionGuard === undefined) {
      throw new GateError(
        "A scope-changing amendment requires an explicit reassessed Regression Guard declaration; do not silently carry coverage into changed work.",
      );
    }
    let regressionGuard;
    try {
      regressionGuard = validateRegressionGuard(
        input.regressionGuard ?? record.regressionGuard,
      );
    } catch (error) {
      if (error instanceof RegressionGuardError) throw new GateError(error.message);
      throw error;
    }
    const regressionGuardRevision = input.regressionGuard === undefined
      ? record.regressionGuardRevision
      : contract.regressionGuardHash;
    const draft = {
      title: input.title ?? record.draft.title,
      objective: input.objective ?? record.draft.objective,
      scope: input.scope ?? record.draft.scope,
      done: input.done ?? record.draft.done,
      why: input.why ?? record.draft.why,
      regressionGuard,
      baselineDeclarations:
        declarations.length === 0
          ? ["none-known"]
          : declarations.map(({ entry, ownership }) => `${ownership}:${entry.id}`),
    };
    const nextRevision = record.revision + 1;
    const nextPlanPath = `${stateRoot}/plans/${id}-r${nextRevision}.md`;
    const nextPlanFile = path.join(root, nextPlanPath);
    const planText = renderPlan({
      id,
      ...draft,
      tierName: nextTierName,
      tier,
      baselineDeclarations: declarations,
      regressionGuard,
      regressionGuardRevision,
    }).replace(
      "**Canonical skill revision:** `sha256:(sealed by the provisioner)`",
      `**Canonical skill revision:** \`sha256:${contract.skillHash}\``,
    );
    validatePlanText({
      id,
      plan: planText,
      contract,
      expectedTier: nextTierName,
      regressionGuard,
      regressionGuardRevision,
    });
    await beforePublish?.({
      announcement: renderRegressionGuardAnnouncement(regressionGuard),
    });
    const planHash = sha256(planText);
    const historyPath = path.join(
      root,
      stateRoot,
      "records/history",
      id,
      `revision-${record.revision}.json`,
    );
    await persistContractSnapshot(root, contract.skillHash, contract.skill);
    if (regressionGuardRevision === contract.regressionGuardHash) {
      await persistContractSnapshot(root, contract.regressionGuardHash, contract.regressionGuardSkill, "regression-guard-contracts");
    }
    await writeImmutableOrVerify(nextPlanFile, planText);
    await writeImmutableOrVerify(
      historyPath,
      `${JSON.stringify(record, null, 2)}\n`,
    );

    const oldLocalPlan = plan;
    const amended = {
      ...record,
      revision: nextRevision,
      sealedAt: new Date().toISOString(),
      skillRevision: contract.skillHash,
      regressionGuard,
      regressionGuardRevision,
      tier: nextTierName,
      planPath: nextPlanPath,
      planSha256: planHash,
      validation: {
        tier: nextTierName,
        definition: tier.definition,
        coverage: tier.coverage,
        command: tier.command,
        timeoutMs: tier.timeoutMs,
        rationale: escapeMarkdown(draft.why),
      },
      baselineEntries: declarations.map(({ entry, ownership }) => ({
        id: entry.id,
        ownership,
        suite: entry.suite,
        test: entry.test,
        signature: entry.signature,
      })),
      draft,
      amendmentHistory: [
        ...(record.amendmentHistory ?? []),
        {
          fromRevision: record.revision,
          toRevision: nextRevision,
          oldTier: record.validation.tier,
          newTier: nextTierName,
          rationale: escapeMarkdown(input.reason),
          oldPlanSha256: record.planSha256,
          newPlanSha256: planHash,
          oldSkillRevision: record.skillRevision,
          newSkillRevision: contract.skillHash,
          oldRegressionGuardRevision: record.regressionGuardRevision,
          newRegressionGuardRevision: regressionGuardRevision,
          oldRegressionGuard: record.regressionGuard,
          newRegressionGuard: regressionGuard,
          oldWorkload: record.validation,
          newWorkload: {
            definition: tier.definition,
            coverage: tier.coverage,
            command: tier.command,
            timeoutMs: tier.timeoutMs,
          },
          oldBaselineEntries: record.baselineEntries,
          newBaselineEntries: declarations.map(({ entry, ownership }) => ({
            id: entry.id,
            ownership,
            suite: entry.suite,
            test: entry.test,
            signature: entry.signature,
          })),
          oldDraft: record.draft,
          newDraft: draft,
          changedAt: new Date().toISOString(),
        },
      ],
      latestCompletionState: "INCOMPLETE",
    };
    amended.sealSha256 = sealDigest(amended);
    const localPlanPath = path.join(root, record.localPlanPath);
    try {
      await atomicWrite(localPlanPath, planText);
      await atomicWrite(recordPath, `${JSON.stringify(amended, null, 2)}\n`);
    } catch (error) {
      await atomicWrite(localPlanPath, oldLocalPlan).catch(() => {});
      throw error;
    }
    return {
      id,
      revision: nextRevision,
      tier: nextTierName,
      planPath: nextPlanPath,
      planSha256: planHash,
      amendment: amended.amendmentHistory.at(-1),
    };
  } finally {
    await lock?.close();
    await unlink(lockPath).catch(() => {});
  }
}
