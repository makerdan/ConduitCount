import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import {
  amendTask,
  provisionTask,
  readContract,
  readSealedTask,
  sealDigest,
  sha256,
  migrateLegacyTask,
  stateRoot,
  legacyStateRoot,
} from "./core.mjs";
import { runTaskTier, localExecutionRevisions } from "./run-tier.mjs";
import { admitNativeDraft } from "./native-draft.mjs";
import { createFixtureRoot, runFixtureTaskTier } from "./testing/fixture-runner.mjs";
import { acquireTaskLock, assertSameRevision, persistResult } from "./runner-state.mjs";
import { validatePlanText } from "./core.mjs";
import { snapshotRevision } from "./contracts.mjs";
import {
  validateRegressionGuard,
  renderRegressionGuardSection,
} from "./regression-guard.mjs";

const projectRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);
const execFileAsync = promisify(execFile);

test("native draft preparation succeeds with ledger writes denied; admission stops", async t => {
  const root = await fixture(t);
  const candidate = path.join(root, "candidate.json");
  await writeFile(candidate, JSON.stringify(provisionInput()));
  const monitor = path.join(projectRoot, "scripts/failure-gate/testing/write-boundary.mjs");
  const env = { ...process.env, FG_TEST_DENY_LOCAL_WRITES: "1" };
  delete env.NODE_TEST_CONTEXT;
  const args = ["--import", monitor, "scripts/failure-gate/native-draft.mjs"];
  const before = await fileSnapshot(root);
  const prepared = await execFileAsync(process.execPath, [...args, "prepare", candidate], { cwd: root, env });
  assert.equal(JSON.parse(prepared.stdout).status, "UNADMITTED_NATIVE_DRAFT");
  assert.deepEqual(await fileSnapshot(root), before);
  await assert.rejects(readFile(path.join(root, ".local/failure-gate/native-drafts/901.json")), /ENOENT/);
  await assert.rejects(execFileAsync(process.execPath, [...args, "admit", candidate, "901"], { cwd: root, env }), /Execution must stop/);
  await assert.rejects(readdir(path.join(root, ".local/failure-gate/records")), /ENOENT/);
  const admitted = await admitNativeDraft(root, "901", provisionInput());
  assert.equal(admitted.record.state, "SEALED");
});

test("native draft retries and concurrent admission never duplicate identities", async t => {
  const root = await fixture(t);
  const input = provisionInput();
  const attempts = await Promise.allSettled([
    admitNativeDraft(root, "902", input),
    admitNativeDraft(root, "#902", input),
  ]);
  assert.ok(attempts.some(a => a.status === "fulfilled"));
  const first = attempts.find(a => a.status === "fulfilled").value;
  const before = await readFile(first.recordPath);
  const retry = await admitNativeDraft(root, "902", input);
  assert.equal(retry.record.id, first.record.id);
  assert.deepEqual(await readFile(first.recordPath), before);
  assert.equal((await readdir(path.join(root, ".local/failure-gate/records"))).length, 1);
  await assert.rejects(admitNativeDraft(root, "902", { ...input, scope: "different work" }), /supported amendment/);
});

test("interrupted native admission fails closed without replacement or historical writes", async t => {
  const root = await fixture(t);
  const dir = path.join(root, ".local/failure-gate/native-drafts");
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, "903.json"), "{");
  await assert.rejects(admitNativeDraft(root, "903", provisionInput()), /Interrupted native admission/);
  assert.equal(await readFile(path.join(dir, "903.json"), "utf8"), "{");
  await assert.rejects(readdir(path.join(root, ".local/failure-gate/records")), /ENOENT/);
});

test("draft policy cutover preserves prior cooperative admissions byte for byte", async t => {
  const root = await fixture(t);
  const skillPath = ".agents/skills/failure-gate-unified/SKILL.md";
  const pinPath = "docs/validation/failure-gate/contract-pin.json";
  const currentSkill = await readFile(path.join(root, skillPath));
  const currentPin = await readFile(path.join(root, pinPath));
  const oldHash = "1a2662cf30285873f21b8e994dad4a7559e989bc924bdb3665c8d2ac844b7b52";
  const oldSkill = await readFile(path.join(projectRoot, `docs/validation/failure-gate/contracts/${oldHash}.md`));
  assert.equal(sha256(oldSkill), oldHash);
  const pin = JSON.parse(currentPin);
  pin.format = "single-file";
  pin.revision = oldHash;
  await writeFile(path.join(root, skillPath), oldSkill);
  await writeFile(path.join(root, pinPath), JSON.stringify(pin));
  const old = await provisionTask(root, provisionInput());
  const original = await readSealedTask(root, old.id);
  const bytes = await readFile(original.recordPath);
  await writeFile(path.join(root, skillPath), currentSkill);
  await writeFile(path.join(root, pinPath), currentPin);
  const restored = await readSealedTask(root, old.id);
  assert.equal(restored.record.skillRevision, oldHash);
  assert.ok(localExecutionRevisions.includes(oldHash));
  assert.deepEqual(await readFile(original.recordPath), bytes);
});

async function fixture(t, { productionOnly = false } = {}) {
  const root = productionOnly
    ? await mkdtemp(path.join(os.tmpdir(), "gate-production-"))
    : await createFixtureRoot();
  const requiredFiles = [
    ".agents/skills/failure-gate-unified/SKILL.md",
    ".agents/skills/failure-gate-unified/PACKAGE-MANIFEST.json",
    ".agents/skills/failure-gate-unified/references/gate-maintenance.md",
    ".agents/skills/failure-gate-unified/references/planning-and-publication.md",
    ".agents/skills/failure-gate-unified/references/resumable-validation.md",
    "docs/validation/failure-gate/contract-pin.json",
    "docs/validation/tiers.json",
    "docs/validation/failure-baseline.json",
    ".agents/skills/regression-guard/SKILL.md",
    ".agents/skills/regression-guard/PACKAGE-MANIFEST.json",
    ".agents/skills/regression-guard/reference/enforcement-contract.md",
    ".agents/skills/regression-guard/reference/delivery-handoff.md",
    "docs/validation/regression-guard/contracts/6ae83efa7b986e684debd120a4c7f816379a8584cbe8b700ed5716e45993b7a1.md",
    "docs/validation/regression-guard/cutover.json",
    "docs/validation/failure-gate/contracts/ed01c90cae90320e726da858c4cb9203545906e056ebfa4cc0fa34faef09a08b.md",
  ];
  for (const file of requiredFiles) {
    const target = path.join(root, file);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(
      target,
      await readFile(path.join(projectRoot, file), "utf8"),
    );
  }
  const gateScripts = [
    "core.mjs",
    "owner-identity.mjs",
    "task-lock.mjs",
    "recover-lock.mjs",
    "contracts.mjs",
    "new-plan.mjs",
    "native-draft.mjs",
    "amend-plan.mjs",
    "guard-plan.mjs",
    "run-tier.mjs",
    "runner-state.mjs",
    "workload.mjs",
    "regression-guard.mjs",
    "migrate-legacy.mjs",
  ];
  const scriptDir = path.join(root, "scripts/failure-gate");
  await mkdir(scriptDir, { recursive: true });
  for (const file of gateScripts) {
    await copyFile(
      path.join(projectRoot, "scripts/failure-gate", file),
      path.join(scriptDir, file),
    );
  }
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}

const fixtureGuard = {
  form: "self-satisfying",
  classification: ["pure-test-only"],
  rationale: "Only disposable gate fixtures are prepared; no application behavior is changed.",
  testLocation: "scripts/failure-gate/tests.test.mjs",
  case: "Isolated provisioning and bounded sentinel workload assertions",
  assertion: "A sealed UUID retains its single tier and fixture evidence is explicitly labeled.",
};

const materialGuard = {
  form: "normal",
  classification: ["behavior", "compatibility"],
  rationale: "Admission rejects invalid declarations without changing existing sealed revisions.",
  risks: [{
    categories: ["behavior", "compatibility"],
    covers: "A malformed or mixed declaration must not be admitted as valid coverage.",
    testLocation: "scripts/failure-gate/tests.test.mjs — strict declarations",
    whatItChecks: "Reject the candidate and assert the previous seal and plan bytes remain unchanged.",
  }],
};

function provisionInput(overrides = {}) {
  return {
    title: "Test a task gate",
    objective: "Verify the project task gate works.",
    scope: "Only the isolated fixture.",
    done: "The bounded gate workload records its outcome.",
    tier: "test-standard",
    why: "The full workspace typecheck is the registered standard workload.",
    baselineDeclarations: ["none-known"],
    regressionGuard: fixtureGuard,
    ...overrides,
  };
}

// Constructs old-format state only in a disposable root. No live history is
// copied, edited or migrated to exercise compatibility.
async function legacyFixture(root, { amended = false, withEvidence = false } = {}) {
  const created = await provisionTask(root, provisionInput());
  if (amended) await amendTask(root, created.id, { reason: "Fixture second revision." });
  const local = await readSealedTask(root, created.id);
  const record = {
    ...local.record,
    planPath: local.record.planPath.replace(stateRoot, legacyStateRoot),
  };
  if (withEvidence) {
    const evidencePath = `${legacyStateRoot}/evidence/${record.id}/preserved-fixture-run.json`;
    await mkdir(path.dirname(path.join(root, evidencePath)), { recursive: true });
    await writeFile(path.join(root, evidencePath), JSON.stringify({
      taskId: record.id,
      taskRevision: record.revision,
      completionState: "FAIL",
      fixtureOnly: true,
      marker: "preserved historical evidence",
    }));
    record.runs = [{
      evidencePath,
      revision: record.revision,
      completionState: "FAIL",
      tier: record.validation.tier,
      fixtureOnly: true,
    }];
    record.latestCompletionState = "FAIL";
  }
  record.sealSha256 = sealDigest(record);
  const recordPath = path.join(root, legacyStateRoot, "records", `${record.id}.json`);
  const planPath = path.join(root, record.planPath);
  const contractPath = path.join(root, legacyStateRoot, "contracts", `${record.skillRevision}.md`);
  const rgName = `${record.regressionGuardRevision}.md`;
  const rgTarget = path.join(root, legacyStateRoot, "regression-guard-contracts", rgName);
  await mkdir(path.dirname(rgTarget), { recursive: true });
  await copyFile(path.join(root, stateRoot, "regression-guard-contracts", rgName), rgTarget);
  for (const file of [recordPath, planPath, contractPath]) {
    await mkdir(path.dirname(file), { recursive: true });
  }
  await writeFile(recordPath, `${JSON.stringify(record, null, 2)}\n`);
  await writeFile(planPath, local.plan);
  await copyFile(path.join(root, stateRoot, "contracts", `${record.skillRevision}.md`), contractPath);
  await rm(local.recordPath);
  return { id: record.id, record, recordPath, planPath, contractPath, plan: local.plan };
}

async function fileSnapshot(root, relative = "") {
  const entries = await readdir(path.join(root, relative), { withFileTypes: true });
  const snapshot = {};
  for (const entry of entries) {
    const name = path.join(relative, entry.name);
    if (entry.isDirectory()) Object.assign(snapshot, await fileSnapshot(root, name));
    else snapshot[name] = sha256(await readFile(path.join(root, name)));
  }
  return snapshot;
}

test("supported CLI provisioning, guard, amendment and runner write only inside .local", async (t) => {
  const root = await fixture(t, { productionOnly: true });
  await mkdir(path.join(root, ".local"), { recursive: true });
  const tiersFile = path.join(root, "docs/validation/tiers.json");
  const tiers = JSON.parse(await readFile(tiersFile, "utf8"));
  tiers.tiers["test-standard"].command = [process.execPath, "-e", "process.exit(0)"];
  await writeFile(tiersFile, JSON.stringify(tiers));
  const before = await fileSnapshot(root);
  // A fixture-only preload checks filesystem mutations before module imports.
  // Handle writes must originate from checked writable opens; fsync remains real.
  // The fixed no-write child sentinel is not an arbitrary workload sandbox.
  const permissions = [
    "--import", path.join(projectRoot, "scripts/failure-gate/testing/write-boundary.mjs"),
  ];
  const restricted = (script, args = [], extra = {}) => execFileAsync(
    process.execPath,
    [...permissions, path.join(root, "scripts/failure-gate", script), ...args],
    { cwd: root, timeout: 10_000, ...extra },
  );
  // Negative controls prove transient writes outside the boundary cannot pass.
  for (const code of [
    "require('node:fs').writeFileSync('unexpected.json','bad')",
    "require('node:fs/promises').mkdir('docs/unexpected').catch(e=>{throw e})",
    "require('node:fs/promises').open('docs/validation/tiers.json','r').then(h=>h.chmod(0o600)).catch(e=>{throw e})",
  ]) {
    await assert.rejects(execFileAsync(process.execPath, [...permissions, "-e", code], {
      cwd: root, timeout: 10_000,
    }), /WRITE_BOUNDARY: nonlocal write rejected/);
  }
  const { stdout } = await restricted("new-plan.mjs", [
    "--title", "Local boundary fixture",
    "--objective", "Admit a plan in a local-write-only environment.",
    "--scope", "Disposable gate fixture.",
    "--done", "The local lifecycle completes without external writes.",
    "--tier", "test-standard", "--why", "Fixed disposable sentinel.",
    "--baseline", "none-known", "--regression-guard", JSON.stringify(fixtureGuard),
  ]);
  const id = stdout.match(/Admitted task ID: ([0-9a-f-]+)/)?.[1];
  assert.ok(id, stdout);
  assert.match((await restricted("guard-plan.mjs", [id])).stdout, /PLAN GUARD PASS/);
  const original = await readSealedTask(root, id);
  await restricted("amend-plan.mjs", [id, "--reason", "Exercise immutable local history."]);
  await restricted("guard-plan.mjs", [id]);
  await execFileAsync(process.execPath, [
    ...permissions,
    path.join(root, "scripts/failure-gate/run-tier.mjs"), id, "--tier", "test-standard",
  ], {
    cwd: root, timeout: 10_000,
    env: { ...process.env, TASK_ID: id, TASK_PLAN_FILE: `.local/tasks/${id}.md` },
  });
  const admitted = await readSealedTask(root, id);
  assert.equal(admitted.record.revision, 2);
  assert.equal(admitted.record.latestCompletionState, "PASS");
  assert.equal(await readFile(original.planPath, "utf8"), original.plan);
  const historyPath = path.join(root, stateRoot, "records/history", id, "revision-1.json");
  assert.deepEqual(JSON.parse(await readFile(historyPath, "utf8")), original.record);
  assert.equal(admitted.record.runs.length, 1);
  for (const file of [admitted.record.planPath, admitted.record.localPlanPath, admitted.record.runs[0].evidencePath]) {
    assert.ok(file.startsWith(".local/"), file);
  }
  const evidence = JSON.parse(await readFile(path.join(root, admitted.record.runs[0].evidencePath), "utf8"));
  assert.equal(evidence.planRevision, 2);
  assert.equal(evidence.planSha256, admitted.record.planSha256);
  const after = await fileSnapshot(root);
  assert.deepEqual(
    Object.fromEntries(Object.entries(after).filter(([file]) => !file.startsWith(".local/"))),
    before,
  );
});

test("a read-only provisioner failure blocks execution but permits native draft proposals", async (t) => {
  const root = await fixture(t, { productionOnly: true });
  const before = await fileSnapshot(root);
  const result = await execFileAsync(
    process.execPath,
    [
      "--import",
      path.join(projectRoot, "scripts/failure-gate/testing/write-boundary.mjs"),
      path.join(root, "scripts/failure-gate/new-plan.mjs"),
      "--title", "Read-only mode fixture",
      "--objective", "Prove permission failures do not redirect sealed state.",
      "--scope", "Disposable write-error fixture.",
      "--done", "The error explains that provisioning must run in Build mode.",
      "--tier", "test-standard",
      "--why", "The fixture forces a read-only local filesystem before reservation.",
      "--baseline", "none-known",
      "--regression-guard", JSON.stringify(fixtureGuard),
    ],
    {
      cwd: root,
      timeout: 10_000,
      env: { ...process.env, FG_TEST_DENY_LOCAL_WRITES: "1" },
    },
  ).catch((error) => error);
  assert.equal(result.code, 1);
  assert.match(String(result.stderr), /EROFS: read-only file system/);
  assert.match(String(result.stderr), /Execution admission requires writable local storage/);
  assert.match(String(result.stderr), /unadmitted native draft/);
  assert.match(String(result.stderr), /Do not redirect ledger writes/);
  assert.deepEqual(await fileSnapshot(root), before);
});

test("legacy migration preserves source bytes, identity, governing policy and historical evidence", async (t) => {
  const root = await fixture(t);
  for (const amended of [false, true]) {
    const old = await legacyFixture(root, { amended, withEvidence: true });
    const before = await fileSnapshot(root);
    const read = await readSealedTask(root, old.id);
    assert.equal(read.recordPath, old.recordPath);
    assert.equal(read.planPath, old.planPath);
    assert.equal(read.record.revision, amended ? 2 : 1);
    assert.equal(read.record.sealSha256, old.record.sealSha256);
    assert.equal(read.plan, old.plan);
    assert.deepEqual(await fileSnapshot(root), before);
    await rm(path.join(root, old.record.localPlanPath));
    await assert.rejects(readSealedTask(root, old.id), /Validation is read-only/);
    const migration = await migrateLegacyTask(root, old.id);
    assert.equal(migration.migrated, true);
    const local = await readSealedTask(root, old.id);
    assert.equal(local.storageRoot, stateRoot);
    assert.equal(local.record.id, old.record.id);
    assert.equal(local.record.revision, old.record.revision);
    assert.equal(local.record.skillRevision, old.record.skillRevision);
    assert.equal(local.record.planSha256, old.record.planSha256);
    assert.deepEqual(local.record.validation, old.record.validation);
    assert.deepEqual(local.record.regressionGuard, old.record.regressionGuard);
    assert.deepEqual(local.record.runs, old.record.runs);
    assert.equal(local.plan, old.plan);
    assert.equal(await readFile(path.join(root, old.record.localPlanPath), "utf8"), old.plan);
    assert.equal(await readFile(old.recordPath, "utf8"), await readFile(
      path.join(root, local.record.legacyMigration.originPaths.record), "utf8",
    ));
    const nonlocal = (snapshot) => Object.fromEntries(
      Object.entries(snapshot).filter(([file]) => !file.startsWith(".local/")),
    );
    assert.deepEqual(nonlocal(await fileSnapshot(root)), nonlocal(before));
    const localBytes = await readFile(local.recordPath, "utf8");
    assert.equal((await migrateLegacyTask(root, old.id)).migrated, false);
    assert.equal(await readFile(local.recordPath, "utf8"), localBytes);
    await rm(old.contractPath);
    // A local snapshot cannot conceal source drift in the retained legacy pair.
    await assert.rejects(readSealedTask(root, old.id), /source .* is unavailable/);
    await copyFile(path.join(root, stateRoot, "contracts", `${old.record.skillRevision}.md`), old.contractPath);
  }
});

test("previous task-history migration proof requires exact legacy and local archive bytes", async (t) => {
  const root = await fixture(t);
  const old = await legacyFixture(root);
  const legacyRecordBytes = await readFile(old.recordPath, "utf8");
  const legacyPlanBytes = await readFile(old.planPath);
  const legacyContractBytes = await readFile(old.contractPath);
  const nextRevision = old.record.revision + 1;
  const localPlanPath = `${stateRoot}/plans/${old.id}-r${nextRevision}.md`;
  const localHistoryPath = path.join(
    root,
    stateRoot,
    "records/history",
    old.id,
    `revision-${old.record.revision}.json`,
  );
  const localContractPath = path.join(
    root,
    stateRoot,
    "contracts",
    `${old.record.skillRevision}.md`,
  );
  const migration = {
    fromStorageRoot: legacyStateRoot,
    legacyRecordPath: path.relative(root, old.recordPath),
    fromRevision: old.record.revision,
    sourceRecordSha256: sha256(legacyRecordBytes),
    sourceSealSha256: old.record.sealSha256,
    sourcePlanPath: old.record.planPath,
    sourcePlanSha256: old.record.planSha256,
  };
  const historyEntry = {
    fromRevision: old.record.revision,
    toRevision: nextRevision,
    oldTier: old.record.validation.tier,
    newTier: old.record.validation.tier,
    rationale: "Fixture for the prior sealed task-history migration format.",
    oldPlanSha256: old.record.planSha256,
    newPlanSha256: old.record.planSha256,
    oldSkillRevision: old.record.skillRevision,
    newSkillRevision: old.record.skillRevision,
    oldRegressionGuardRevision: old.record.regressionGuardRevision,
    newRegressionGuardRevision: old.record.regressionGuardRevision,
    oldRegressionGuard: old.record.regressionGuard,
    newRegressionGuard: old.record.regressionGuard,
    oldWorkload: old.record.validation,
    newWorkload: old.record.validation,
    oldBaselineEntries: old.record.baselineEntries,
    newBaselineEntries: old.record.baselineEntries,
    oldDraft: old.record.draft,
    newDraft: old.record.draft,
    legacyMigration: migration,
    changedAt: "2026-10-23T00:00:00.000Z",
  };
  const localRecord = {
    ...old.record,
    revision: nextRevision,
    planPath: localPlanPath,
    amendmentHistory: [...(old.record.amendmentHistory ?? []), historyEntry],
  };
  localRecord.sealSha256 = sealDigest(localRecord);
  await mkdir(path.dirname(localHistoryPath), { recursive: true });
  await mkdir(path.dirname(path.join(root, localPlanPath)), { recursive: true });
  await writeFile(localHistoryPath, legacyRecordBytes);
  await writeFile(path.join(root, localPlanPath), legacyPlanBytes);
  await writeFile(localContractPath, legacyContractBytes);
  await writeFile(
    path.join(root, stateRoot, "records", `${old.id}.json`),
    `${JSON.stringify(localRecord, null, 2)}\n`,
  );

  const legacyBefore = await fileSnapshot(root, legacyStateRoot);
  const verified = await readSealedTask(root, old.id);
  assert.equal(verified.storageRoot, stateRoot);
  assert.equal(verified.record.revision, nextRevision);
  assert.equal(verified.record.planSha256, old.record.planSha256);
  assert.deepEqual(await fileSnapshot(root, legacyStateRoot), legacyBefore);

  await writeFile(old.recordPath, `${JSON.stringify({ ...old.record, state: "RESERVED" })}\n`);
  await assert.rejects(readSealedTask(root, old.id), /Conflicting local\/legacy records/);
});

test("production legacy run and amendment restore missing working copies and write only inside .local", async (t) => {
  const root = await fixture(t, { productionOnly: true });
  const tiersPath = path.join(root, "docs/validation/tiers.json");
  const tiers = JSON.parse(await readFile(tiersPath, "utf8"));
  tiers.tiers["test-standard"].command = [process.execPath, "-e", "process.exit(0)"];
  await writeFile(tiersPath, JSON.stringify(tiers));
  const old = await legacyFixture(root, { withEvidence: true });
  await rm(path.join(root, old.record.localPlanPath));
  const before = await fileSnapshot(root);
  const restricted = (script, args = []) => execFileAsync(process.execPath, [
    "--import", path.join(projectRoot, "scripts/failure-gate/testing/write-boundary.mjs"),
    path.join(root, "scripts/failure-gate", script), ...args,
  ], {
    cwd: root, timeout: 10_000,
    env: { ...process.env, TASK_ID: old.id, TASK_PLAN_FILE: old.record.localPlanPath },
  });
  assert.match((await restricted("run-tier.mjs", [
    old.id, "--tier", "test-standard",
  ])).stdout, /execution PASS/);
  const executed = await readSealedTask(root, old.id);
  assert.equal(executed.record.latestCompletionState, "PASS");
  assert.equal(executed.record.runs.length, 2);
  assert.deepEqual(executed.record.runs[0], old.record.runs[0]);
  assert.ok(executed.record.runs[1].evidencePath.startsWith(".local/"));
  await restricted("amend-plan.mjs", [old.id, "--reason", "Continue the preserved task locally."]);
  const amended = await readSealedTask(root, old.id);
  assert.equal(amended.record.revision, 2);
  assert.equal(amended.record.runs.length, 2);
  assert.deepEqual(JSON.parse(await readFile(
    path.join(root, stateRoot, "records/history", old.id, "revision-1.json"), "utf8",
  )), executed.record);
  const recordBytes = await readFile(amended.recordPath, "utf8");
  assert.match((await restricted("migrate-legacy.mjs", [old.id])).stdout, /already local/);
  assert.equal(await readFile(amended.recordPath, "utf8"), recordBytes);
  assert.deepEqual(
    Object.fromEntries(Object.entries(await fileSnapshot(root)).filter(([file]) => !file.startsWith(".local/"))),
    Object.fromEntries(Object.entries(before).filter(([file]) => !file.startsWith(".local/"))),
  );
});

test("legacy migration resumes matching preparation but refuses active locks and mismatched working copies", async (t) => {
  const root = await fixture(t);
  const old = await legacyFixture(root);
  const origin = path.join(root, stateRoot, "origins", old.id, "record.json");
  await mkdir(path.dirname(origin), { recursive: true });
  await copyFile(old.recordPath, origin); // A completed stage from an interrupted attempt.
  const release = await acquireTaskLock(root, old.id);
  try {
    await assert.rejects(migrateLegacyTask(root, old.id), /lifecycle is active/);
    await assert.rejects(readFile(path.join(root, stateRoot, "records", `${old.id}.json`)), { code: "ENOENT" });
  } finally {
    await release();
  }
  const working = path.join(root, old.record.localPlanPath);
  await writeFile(working, "unrelated local draft");
  await assert.rejects(migrateLegacyTask(root, old.id), /Local task plan differs/);
  assert.equal(await readFile(working, "utf8"), "unrelated local draft");
  await writeFile(working, old.plan);
  await migrateLegacyTask(root, old.id);
  assert.equal((await readSealedTask(root, old.id)).storageRoot, stateRoot);
});

test("a migrated legacy source or immutable origin cannot drift silently", async (t) => {
  const root = await fixture(t);
  const old = await legacyFixture(root);
  await migrateLegacyTask(root, old.id);
  const local = await readSealedTask(root, old.id);
  const bytes = await readFile(local.recordPath, "utf8");
  await writeFile(old.planPath, `${old.plan}\nsource drift`);
  await assert.rejects(readSealedTask(root, old.id), /source\/archive mismatch/);
  await assert.rejects(amendTask(root, old.id, { reason: "Must not overwrite source drift." }), /source\/archive mismatch/);
  assert.equal(await readFile(local.recordPath, "utf8"), bytes);
  await writeFile(old.planPath, old.plan);
  await writeFile(path.join(root, local.record.legacyMigration.originPaths.record), "{}");
  await assert.rejects(readSealedTask(root, old.id), /source\/archive mismatch/);
  assert.equal(await readFile(local.recordPath, "utf8"), bytes);
});

test("conflicting local and legacy IDs fail closed even for malformed or reserved records", async (t) => {
  const root = await fixture(t);
  const created = await provisionTask(root, provisionInput());
  const admitted = await readSealedTask(root, created.id);
  const duplicate = path.join(root, legacyStateRoot, "records", `${created.id}.json`);
  await mkdir(path.dirname(duplicate), { recursive: true });
  for (const bytes of ["{", JSON.stringify({ id: created.id, state: "RESERVED" }), JSON.stringify(admitted.record)]) {
    await writeFile(duplicate, bytes);
    const before = await fileSnapshot(root);
    await assert.rejects(readSealedTask(root, created.id), /Conflicting local\/legacy records/);
    await assert.rejects(amendTask(root, created.id, { reason: "Must not select either." }), /Conflicting local\/legacy records/);
    await assert.rejects(runTaskTier(root, created.id, "test-standard"), /Conflicting local\/legacy records/);
    await assert.rejects(persistResult(root, admitted.record, {}), /Conflicting local\/legacy records/);
    assert.deepEqual(await fileSnapshot(root), before);
  }
  await rm(duplicate);
  const wrong = { ...admitted.record, planPath: admitted.record.planPath.replace(stateRoot, legacyStateRoot) };
  wrong.sealSha256 = sealDigest(wrong);
  await writeFile(admitted.recordPath, JSON.stringify(wrong));
  await assert.rejects(readSealedTask(root, created.id), /paths inconsistent with its recorded ledger/);
});

test("Regression Guard forms represent concrete coverage, factual exceptions and genuine exclusions", () => {
  const na = {
    form: "not-applicable",
    classification: ["visual"],
    rationale: "Only visual alignment changes; DOM state and behavior remain unchanged.",
    naBasis: "pure-visual-no-automation",
    whyNA: "The fixture host has no renderer or screenshot comparator for the affected visual surface.",
    evidence: "This isolated host supplies only Node assertions, not visual rendering.",
    alternatives: "DOM assertions cannot detect the visual alignment; no narrower pixel harness exists in this fixture.",
    residualRisk: "Manual visual confirmation is still required; no automated visual PASS is claimed.",
  };
  for (const guard of [
    materialGuard, na, fixtureGuard,
    {
      form: "excluded", classification: ["purely-additive"],
      rationale: "An independent capability leaves every existing behavior and contract unchanged.",
    },
  ]) {
    assert.deepEqual(validateRegressionGuard(guard), guard);
  }
  assert.equal(renderRegressionGuardSection({
    form: "excluded", classification: ["cosmetic-copy-only"], rationale: "Only punctuation changes.",
  }), "");
  for (const guard of [
    { ...materialGuard, classification: ["behavior", "purely-additive"] },
    { ...materialGuard, risks: [{ ...materialGuard.risks[0], categories: ["behavior"] }] },
    { ...materialGuard, risks: [{ ...materialGuard.risks[0], whatItChecks: "TODO" }] },
    { ...fixtureGuard, classification: ["behavior"] },
    { ...na, evidence: "" },
    { ...na, naBasis: "hard-to-test" },
    { form: "excluded", classification: ["security-privacy"], rationale: "The title calls it cleanup." },
  ]) {
    assert.throws(() => validateRegressionGuard(guard));
  }
  assert.throws(() => validateRegressionGuard({
    ...materialGuard,
    form: "deferred",
    followUp: {
      reference: "owner-described-follow-up", reason: "The guard needs another boundary.",
      owner: "Project owner", dependency: "Deliver before affected release.",
      risk: "The recurrence remains unguarded.", approvalEvidence: "Caller claims approval.",
    },
  }), /Deferral admission is unsupported/);
});

test("Regression Guard rejects mixed or duplicated plan sections without changing sealed bytes", async (t) => {
  const root = await fixture(t);
  const created = await provisionTask(root, provisionInput({ regressionGuard: materialGuard }));
  const original = await readSealedTask(root, created.id);
  const before = await readFile(original.recordPath, "utf8");
  for (const plan of [
    original.plan.replace("\n## Execution boundary", "\n**N/A**\n\n## Execution boundary"),
    `${original.plan}\n${renderRegressionGuardSection(materialGuard)}\n`,
    original.plan.replace("**Classification rationale:**", "**Classification rationale:** extra\n**Classification rationale:**"),
  ]) {
    assert.throws(() => validatePlanText({
      id: created.id, plan, contract: original.contract,
      expectedTier: "test-standard", record: original.record,
    }), /Regression Guard/);
  }
  assert.equal(await readFile(original.recordPath, "utf8"), before);
  assert.equal(await readFile(original.planPath, "utf8"), original.plan);
});

test("changed scope requires explicit guard reassessment and preserves the last admitted revision on rejection", async (t) => {
  const root = await fixture(t);
  const created = await provisionTask(root, provisionInput());
  const original = await readSealedTask(root, created.id);
  const before = await readFile(original.recordPath, "utf8");
  await assert.rejects(amendTask(root, created.id, {
    reason: "Expand to admission behavior.", scope: "Material admission behavior changes.",
  }), /explicit reassessed Regression Guard/);
  assert.equal(await readFile(original.recordPath, "utf8"), before);
  assert.equal(await readFile(original.planPath, "utf8"), original.plan);
  await amendTask(root, created.id, {
    reason: "Expand to admission behavior with recurrence coverage.",
    scope: "Material admission behavior changes.", regressionGuard: materialGuard,
  });
  const current = await readSealedTask(root, created.id);
  assert.equal(current.record.revision, 2);
  assert.deepEqual(current.record.regressionGuard, materialGuard);
  assert.equal(await readFile(original.planPath, "utf8"), original.plan);
});

test("N/A and excluded declarations round-trip through the same sealed admission route", async (t) => {
  const root = await fixture(t);
  for (const guard of [{
    form: "not-applicable", classification: ["visual"],
    rationale: "The fixture models a purely visual defect, not a state change.",
    naBasis: "pure-visual-no-automation",
    whyNA: "This isolated fixture has no renderer for pixel alignment.",
    evidence: "Only Node assertions are installed in the disposable fixture.",
    alternatives: "A DOM-state assertion cannot detect the modeled pixel defect.",
    residualRisk: "Manual visual review remains necessary; this is not automated visual coverage.",
  }, {
    form: "excluded", classification: ["cosmetic-copy-only"],
    rationale: "Punctuation changes only, with no changed behavior or protected content.",
  }]) {
    const created = await provisionTask(root, provisionInput({ regressionGuard: guard }));
    const admitted = await readSealedTask(root, created.id);
    assert.deepEqual(admitted.record.regressionGuard, guard);
    assert.equal(
      [...admitted.plan.matchAll(/^## Regression Guard$/gm)].length,
      guard.form === "excluded" ? 0 : 1,
    );
  }
});

async function withTaskContext(root, id, tier, overrides = {}) {
  const previousTaskId = process.env.TASK_ID;
  const previousPlan = process.env.TASK_PLAN_FILE;
  process.env.TASK_ID = overrides.taskId ?? id;
  process.env.TASK_PLAN_FILE =
    overrides.planFile ?? `.local/tasks/${id}.md`;
  try {
    return overrides.hooks || overrides.fixture
      ? await runFixtureTaskTier(root, id, tier, overrides.hooks)
      : await runTaskTier(root, id, tier);
  } finally {
    if (previousTaskId === undefined) delete process.env.TASK_ID;
    else process.env.TASK_ID = previousTaskId;
    if (previousPlan === undefined) delete process.env.TASK_PLAN_FILE;
    else process.env.TASK_PLAN_FILE = previousPlan;
  }
}

test("canonical pin and baseline catalog load as project-owned inputs", async (t) => {
  const root = await fixture(t);
  const contract = await readContract(root);
  assert.equal(
    contract.skillHash,
    "93b7acdb815b3a486751ee9999db60e0b50204982ba2ebcee0af24f793b9f525",
  );
  assert.deepEqual(contract.baseline.entries, []);
  assert.equal(contract.tiers.tiers["test-heavy"].status, "unavailable");
  const oldContract = await readFile(
    path.join(
      projectRoot,
      "docs/validation/failure-gate/contracts/2025d914d570b364dea2e7b8bd9dda35881a9b60ccaca67d9d904060b37f6c22.md",
    ),
    "utf8",
  );
  assert.equal(
    createHash("sha256").update(oldContract).digest("hex"),
    "2025d914d570b364dea2e7b8bd9dda35881a9b60ccaca67d9d904060b37f6c22",
  );
});

test("modular admission preserves exact core and references for both contracts", async (t) => {
  const root = await fixture(t);
  const contract = await readContract(root);
  const prepared = await provisionTask(root, provisionInput());
  const admitted = await readSealedTask(root, prepared.id);
  for (const [folder, revision, expected] of [
    ["contracts", contract.skillHash, contract.skill],
    ["regression-guard-contracts", contract.regressionGuardHash, contract.regressionGuardSkill],
  ]) {
    const snapshot = await readFile(path.join(root, stateRoot, folder, `${revision}.md`), "utf8");
    assert.equal(snapshotRevision(snapshot), revision);
    assert.equal(snapshot, expected);
    const parsed = JSON.parse(snapshot);
    const expectedFiles = folder === "contracts" ? 4 : 3;
    assert.equal(parsed.files.length, expectedFiles);
    const skillDir = `.agents/skills/${parsed.skill}`;
    for (const file of parsed.files) {
      assert.equal(file.content, await readFile(path.join(root, skillDir, file.path), "utf8"));
    }
  }
  assert.equal(admitted.record.skillRevision, contract.skillHash);
  assert.equal(admitted.record.regressionGuardRevision, contract.regressionGuardHash);
});

test("resumable definition install preserves an in-flight prior modular seal and mappings", async (t) => {
  const root = await fixture(t);
  const oldRevision = "5ea3dd706f5b8ab94ab7d9a2ce95365ed678d8acccb7f64cc7b78e178bd0323b";
  const history = path.join(projectRoot, "docs/validation/failure-gate/package-history", oldRevision);
  const base = ".agents/skills/failure-gate-unified";
  const pin = "docs/validation/failure-gate/contract-pin.json";
  const currentManifest = JSON.parse(await readFile(path.join(root, base, "PACKAGE-MANIFEST.json"), "utf8"));
  const files = [...currentManifest.normativeFiles.map((file) => `${base}/${file}`),
    `${base}/PACKAGE-MANIFEST.json`, pin];
  const current = new Map(await Promise.all(files.map(async (file) =>
    [file, await readFile(path.join(root, file))])));
  const oldPin = await readFile(path.join(history, "contract-pin.json"));
  const oldManifest = JSON.parse(await readFile(path.join(history, "package/PACKAGE-MANIFEST.json"), "utf8"));
  for (const file of [...oldManifest.files.map((entry) => entry.path), "PACKAGE-MANIFEST.json"]) {
    await copyFile(path.join(history, "package", file), path.join(root, base, file));
  }
  await writeFile(path.join(root, pin), oldPin);
  const created = await provisionTask(root, provisionInput());
  const original = await readSealedTask(root, created.id);
  const before = await fileSnapshot(root, stateRoot);
  for (const [file, content] of current) await writeFile(path.join(root, file), content);
  const preserved = await readSealedTask(root, created.id);
  assert.equal(preserved.record.skillRevision, oldRevision);
  assert.equal(preserved.record.sealSha256, original.record.sealSha256);
  assert.equal(preserved.plan, original.plan);
  assert.deepEqual(await fileSnapshot(root, stateRoot), before);
  assert.ok(localExecutionRevisions.includes(oldRevision));
  assert.ok(localExecutionRevisions.includes(currentManifest.normativeContractSha256));
  assert.deepEqual(await readFile(path.join(history, "contract-pin.json")), oldPin);
});

test("reference-only drift and self-updated package manifests cannot replace project adoption", async (t) => {
  for (const [skill, reference] of [
    ["failure-gate-unified", "references/gate-maintenance.md"],
    ["failure-gate-unified", "references/planning-and-publication.md"],
    ["failure-gate-unified", "references/resumable-validation.md"],
    ["regression-guard", "reference/enforcement-contract.md"],
    ["regression-guard", "reference/delivery-handoff.md"],
  ]) {
    const root = await fixture(t);
    await installSentinel(root);
    const prepared = await provisionTask(root, provisionInput());
    const recordPath = path.join(root, stateRoot, "records", `${prepared.id}.json`);
    const before = await readFile(recordPath);
    const corePath = path.join(root, ".agents/skills", skill, "SKILL.md");
    const coreBefore = await readFile(corePath);
    const refPath = path.join(root, ".agents/skills", skill, reference);
    await writeFile(refPath, `${await readFile(refPath, "utf8")}\nChanged reference.\n`);
    await assert.rejects(readContract(root), /pin mismatch/);
    const manifestPath = path.join(root, ".agents/skills", skill, "PACKAGE-MANIFEST.json");
    const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
    const content = await readFile(refPath);
    Object.assign(manifest.files.find((entry) => entry.path === reference), {
      sha256: sha256(content), bytes: content.length,
    });
    manifest.normativeContractSha256 = sha256([...manifest.normativeFiles].sort()
      .map((name) => `${name}\0${manifest.files.find((file) => file.path === name).sha256}\n`).join(""));
    await writeFile(manifestPath, JSON.stringify(manifest));
    await assert.rejects(provisionTask(root, provisionInput()), /pin mismatch/);
    await assert.rejects(amendTask(root, prepared.id, { reason: "Changed package is not adopted." }), /pin mismatch/);
    await assert.rejects(withTaskContext(root, prepared.id, "test-standard"), /pin mismatch/);
    assert.notEqual((await cli(root, prepared.id)).code, 0);
    assert.deepEqual(await readFile(recordPath), before);
    assert.deepEqual(await readFile(corePath), coreBefore);
    assert.equal((await readdir(path.dirname(recordPath))).length, 1);
    await assertNoSentinel(root);
  }
});

test("missing normative reference and corrupt task snapshots block before execution without mutation", async (t) => {
  for (const target of ["reference", "gate-snapshot", "guard-snapshot"]) {
    const root = await fixture(t);
    await installSentinel(root);
    const prepared = await provisionTask(root, provisionInput());
    const admitted = await readSealedTask(root, prepared.id);
    const before = await readFile(admitted.recordPath);
    if (target === "reference") {
      await rm(path.join(root, ".agents/skills/regression-guard/reference/delivery-handoff.md"));
    } else {
      const folder = target === "gate-snapshot" ? "contracts" : "regression-guard-contracts";
      const revision = target === "gate-snapshot" ? admitted.record.skillRevision : admitted.record.regressionGuardRevision;
      const snapshotPath = path.join(root, stateRoot, folder, `${revision}.md`);
      const snapshot = JSON.parse(await readFile(snapshotPath, "utf8"));
      snapshot.files[1].content += "\nCorrupted preserved reference.\n";
      await writeFile(snapshotPath, JSON.stringify(snapshot) + "\n");
    }
    await assert.rejects(withTaskContext(root, prepared.id, "test-standard"));
    await assertNoSentinel(root);
    assert.deepEqual(await readFile(admitted.recordPath), before);
  }
});

test("prospective modular cutover leaves historical guard and gate seals unchanged", async (t) => {
  const root = await fixture(t);
  const gatePinPath = path.join(root, "docs/validation/failure-gate/contract-pin.json");
  const cutoverPath = path.join(root, "docs/validation/regression-guard/cutover.json");
  const gateSource = path.join(root, ".agents/skills/failure-gate-unified/SKILL.md");
  const guardSource = path.join(root, ".agents/skills/regression-guard/SKILL.md");
  const originals = await Promise.all([gatePinPath, cutoverPath, gateSource, guardSource].map((file) => readFile(file)));
  const oldGateHash = "97685ec9ff0d9767436b850244e4c6cc2bfcaf07f9c1459a429acc65aca349dd";
  const oldGuardHash = "6ae83efa7b986e684debd120a4c7f816379a8584cbe8b700ed5716e45993b7a1";
  const oldGate = await readFile(path.join(projectRoot, `docs/validation/failure-gate/contracts/${oldGateHash}.md`));
  const oldGuard = await readFile(path.join(projectRoot, `docs/validation/regression-guard/contracts/${oldGuardHash}.md`));
  await installSentinel(root);
  await writeFile(gateSource, oldGate);
  await writeFile(guardSource, oldGuard);
  await writeFile(gatePinPath, JSON.stringify({ ...JSON.parse(originals[0]), format: "single-file", revision: oldGateHash }));
  await writeFile(cutoverPath, JSON.stringify({ ...JSON.parse(originals[1]), format: "single-file", adoptedRevision: oldGuardHash }));
  const created = await provisionTask(root, provisionInput());
  const prior = await readSealedTask(root, created.id);
  const before = await readFile(prior.recordPath);
  for (const [index, filename] of [gatePinPath, cutoverPath, gateSource, guardSource].entries()) {
    await writeFile(filename, originals[index]);
  }
  const restored = await readSealedTask(root, created.id);
  assert.equal(restored.record.skillRevision, oldGateHash);
  assert.equal(restored.record.regressionGuardRevision, oldGuardHash);
  assert.deepEqual(await readFile(prior.recordPath), before);
  assert.equal((await cli(root, created.id)).code, 0);
  const beforeAmendment = await readFile(prior.recordPath);
  await amendTask(root, created.id, { reason: "Owner-authorized prospective adoption.", regressionGuard: fixtureGuard });
  const amended = await readSealedTask(root, created.id);
  const current = await readContract(root);
  assert.equal(amended.record.skillRevision, current.skillHash);
  assert.equal(amended.record.regressionGuardRevision, current.regressionGuardHash);
  assert.deepEqual(await readFile(path.join(root, stateRoot, "records/history", created.id, "revision-1.json")), beforeAmendment);
});

test("a later canonical pin update does not invalidate a sealed historical contract", async (t) => {
  const root = await fixture(t);
  const created = await provisionTask(root, provisionInput());
  const skillPath = path.join(
    root,
    ".agents/skills/failure-gate-unified/SKILL.md",
  );
  const manifestPath = path.join(root, "docs/validation/failure-gate/contract-pin.json");
  const updatedSkill = `${await readFile(skillPath, "utf8")}\nUpdated canonical contract revision.\n`;
  await writeFile(skillPath, updatedSkill);
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  manifest.format = "single-file";
  manifest.revision = sha256(updatedSkill);
  await writeFile(manifestPath, JSON.stringify(manifest));
  const { record } = await readSealedTask(root, created.id);
  assert.notEqual(record.skillRevision, manifest.revision);
  assert.equal(record.state, "SEALED");
});

test("a broken canonical pin fails with a repair direction", async (t) => {
  const root = await fixture(t);
  const manifestPath = path.join(root, "docs/validation/failure-gate/contract-pin.json");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  manifest.revision = "0".repeat(64);
  await writeFile(manifestPath, JSON.stringify(manifest));
  await assert.rejects(readContract(root), /Canonical skill pin mismatch.*Update the canonical source and pin together/);
});

test("a missing or malformed baseline never passes as an empty catalog", async (t) => {
  const root = await fixture(t);
  const baseline = path.join(root, "docs/validation/failure-baseline.json");
  await rm(baseline);
  await assert.rejects(readContract(root), /failure baseline catalog unavailable/);
  await writeFile(baseline, "{");
  await assert.rejects(readContract(root), /failure baseline catalog is malformed/);
  await writeFile(
    baseline,
    JSON.stringify({
      schemaVersion: 1,
      entries: [
        {
          id: " ",
          suite: "example suite",
          test: "example test",
          signature: "example failure",
          status: "ignored",
        },
      ],
    }),
  );
  await assert.rejects(readContract(root), /non-empty id, suite, test, signature/);
});

test("provisioning atomically reserves a UUID and seals one bound tier", async (t) => {
  const root = await fixture(t);
  const created = await provisionTask(root, provisionInput());
  assert.match(
    created.id,
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
  );
  const { record, plan } = await readSealedTask(root, created.id);
  assert.equal(record.state, "SEALED");
  assert.equal(record.validation.tier, "test-standard");
  assert.match(plan, /\*\*Command:\*\* `test-standard`/);
  assert.match(plan, /\*\*Do not switch tiers:\*\*/);
  assert.match(plan, /None known at plan time/);
});

test("concurrent provisioning reserves distinct task IDs", async (t) => {
  const root = await fixture(t);
  const tasks = await Promise.all(Array.from({ length: 12 }, (_, index) =>
    provisionTask(root, provisionInput({ title: `Concurrent task ${index}` })),
  ));
  assert.equal(new Set(tasks.map((task) => task.id)).size, 12);
  for (const task of tasks) {
    const { record, contract } = await readSealedTask(root, task.id);
    const snapshot = await readFile(path.join(root, stateRoot, "contracts", `${record.skillRevision}.md`), "utf8");
    assert.equal(snapshot, contract.skill);
  }
});

for (const ledger of [stateRoot, legacyStateRoot]) {
test(`an interrupted reservation in ${ledger} remains consumed after a fresh provisioning process`, async (t) => {
  const root = await fixture(t);
  const reservedId = "123e4567-e89b-42d3-a456-426614174000";
  const recordsDir = path.join(root, ledger, "records");
  await mkdir(recordsDir, { recursive: true });
  const reservation = {
    id: reservedId,
    state: "RESERVED",
    reservedAt: "2026-10-22T00:00:00.000Z",
    skillRevision: "ed01c90cae90320e726da858c4cb9203545906e056ebfa4cc0fa34faef09a08b",
    tier: "test-standard",
  };
  const reservationPath = path.join(recordsDir, `${reservedId}.json`);
  await writeFile(reservationPath, `${JSON.stringify(reservation, null, 2)}\n`);

  const { stdout } = await execFileAsync(
    process.execPath,
    [
      path.join(root, "scripts/failure-gate/new-plan.mjs"),
      "--title",
      "After restart",
      "--objective",
      "Confirm prior reservations remain consumed.",
      "--scope",
      "Isolated maintenance fixture.",
      "--done",
      "The new reservation is distinct from the interrupted one.",
      "--tier",
      "test-standard",
      "--why",
      "The registered standard workload covers this isolated fixture.",
      "--baseline",
      "none-known",
      "--regression-guard",
      JSON.stringify(fixtureGuard),
    ],
    { cwd: root, timeout: 10_000 },
  );
  const newId = stdout.match(/Admitted task ID: ([0-9a-f-]+)/)?.[1];
  assert.ok(newId, stdout);
  assert.notEqual(newId, reservedId);
  assert.deepEqual(
    JSON.parse(await readFile(reservationPath, "utf8")),
    reservation,
  );
  await assert.rejects(readSealedTask(root, reservedId), /RESERVED, not admitted/);
});
}

test("production CLI provisions, guards and dispatches across fresh processes without host integration", async (t) => {
  const root = await fixture(t);
  const tiersPath = path.join(root, "docs/validation/tiers.json");
  const tiers = JSON.parse(await readFile(tiersPath, "utf8"));
  tiers.tiers["test-standard"].command = [
    process.execPath,
    "-e",
    "require('node:fs').writeFileSync('workload.sentinel', 'fixture only')",
  ];
  await writeFile(tiersPath, JSON.stringify(tiers));
  const scriptDir = path.join(root, "scripts/failure-gate");
  const { stdout: provisionOutput } = await execFileAsync(
    process.execPath,
    [
      path.join(scriptDir, "new-plan.mjs"),
      "--title",
      "CLI gate integration",
      "--objective",
      "Confirm the supported task-planning command.",
      "--scope",
      "Isolated maintenance fixture.",
      "--done",
      "The validation result is durably recorded.",
      "--tier",
      "test-standard",
      "--why",
      "The registered standard workload covers this fixture.",
      "--baseline",
      "none-known",
      "--regression-guard",
      JSON.stringify(fixtureGuard),
    ],
    { cwd: root, timeout: 10_000 },
  );
  const id = provisionOutput.match(/Admitted task ID: ([0-9a-f-]+)/)?.[1];
  assert.ok(id, provisionOutput);
  const { stdout: guardOutput } = await execFileAsync(
    process.execPath,
    [path.join(scriptDir, "guard-plan.mjs"), id],
    { cwd: root, timeout: 10_000 },
  );
  assert.match(guardOutput, /PLAN GUARD PASS/);
  const { stdout: executionOutput } = await execFileAsync(
      process.execPath,
      [path.join(scriptDir, "run-tier.mjs"), id, "--tier", "test-standard"],
      {
        cwd: root,
        timeout: 10_000,
        env: {
          ...process.env,
          TASK_ID: id,
          TASK_PLAN_FILE: `.local/tasks/${id}.md`,
        },
      },
    );
  assert.match(executionOutput, /execution PASS/);
  assert.equal(await readFile(path.join(root, "workload.sentinel"), "utf8"), "fixture only");
  const cliRecord = await readSealedTask(root, id);
  assert.equal(cliRecord.record.latestCompletionState, "PASS");
  const cliEvidence = JSON.parse(await readFile(path.join(root, cliRecord.record.runs[0].evidencePath), "utf8"));
  assert.equal(cliEvidence.outcome, "PASSED");
  assert.equal(cliEvidence.executed, true);
  assert.equal(cliEvidence.fixtureOnly, undefined);
  const localHarnessResult = await withTaskContext(
    root,
    id,
    "test-standard",
  );
  assert.equal(localHarnessResult.result.completionState, "PASS");
  assert.equal(localHarnessResult.result.fixtureOnly, undefined);
  assert.equal(await readFile(path.join(root, "workload.sentinel"), "utf8"), "fixture only");
  const { stdout: amendOutput } = await execFileAsync(
    process.execPath,
    [
      path.join(scriptDir, "amend-plan.mjs"),
      id,
      "--reason",
      "The approved scope now includes production-build verification.",
      "--tier",
      "test-standard-plus",
      "--why",
      "The package build workload covers the newly included build output.",
    ],
    { cwd: root, timeout: 10_000 },
  );
  assert.match(amendOutput, /New sealed revision: 2/);
  const { stdout: amendedGuard } = await execFileAsync(
    process.execPath,
    [path.join(scriptDir, "guard-plan.mjs"), id],
    { cwd: root, timeout: 10_000 },
  );
  assert.match(amendedGuard, /bound tier test-standard-plus/);
});

test("unavailable tiers and missing baseline decisions are rejected", async (t) => {
  const root = await fixture(t);
  await assert.rejects(
    provisionTask(root, provisionInput({ tier: "test-heavy" })),
    /test-heavy is not runnable/,
  );
  const baselinePath = path.join(root, "docs/validation/failure-baseline.json");
  await writeFile(
    baselinePath,
    JSON.stringify({
      schemaVersion: 1,
      entries: [
        {
          id: "known-1",
          suite: "example suite",
          test: "example test",
          signature: "example failure",
          status: "ignored",
        },
      ],
    }),
  );
  await assert.rejects(
    provisionTask(
      root,
      provisionInput({ baselineDeclarations: ["ignored:missing-id"] }),
    ),
    /does not exist/,
  );
  await assert.rejects(
    provisionTask(root, provisionInput({ baselineDeclarations: [] })),
    /catalog contains 1 record/,
  );
});

test("exact baseline declarations are sealed and stale catalog identity is rejected", async (t) => {
  const root = await fixture(t);
  const baselinePath = path.join(root, "docs/validation/failure-baseline.json");
  const entry = {
    id: "known-1",
    suite: "example suite",
    test: "example test",
    signature: "example failure",
    status: "ignored",
  };
  await writeFile(
    baselinePath,
    JSON.stringify({ schemaVersion: 1, entries: [entry] }),
  );
  const created = await provisionTask(
    root,
    provisionInput({ baselineDeclarations: ["ignored:known-1"] }),
  );
  const { plan } = await readSealedTask(root, created.id);
  assert.match(plan, /\*\*Ignored baseline:\*\*/);
  entry.signature = "changed failure";
  await writeFile(
    baselinePath,
    JSON.stringify({ schemaVersion: 1, entries: [entry] }),
  );
  await assert.rejects(
    readSealedTask(root, created.id),
    /exact suite, test, and signature|changed after task/,
  );
  await assert.rejects(
    amendTask(root, created.id, {
      reason: "Reinspect the changed failure signature.",
    }),
    /changed or disappeared.*explicit --baseline decisions/,
  );
  const amendment = await amendTask(root, created.id, {
    reason: "Reinspect and accept the updated failure signature.",
    baselineDeclarations: ["ignored:known-1"],
  });
  assert.equal(amendment.revision, 2);
  const amended = await readSealedTask(root, created.id);
  assert.match(amended.plan, /signature: `changed failure`/);
});

test("edited sealed plans are blocked before execution", async (t) => {
  const root = await fixture(t);
  const created = await provisionTask(root, provisionInput());
  const durablePath = path.join(
    root,
    `${stateRoot}/plans`,
    `${created.id}.md`,
  );
  await writeFile(durablePath, `${await readFile(durablePath, "utf8")}\nEdited`);
  await assert.rejects(readSealedTask(root, created.id), /Sealed plan digest mismatch/);
});

test("edited task bindings fail the sealed-record integrity guard", async (t) => {
  const root = await fixture(t);
  const created = await provisionTask(root, provisionInput());
  const recordPath = path.join(
    root,
    `${stateRoot}/records`,
    `${created.id}.json`,
  );
  const record = JSON.parse(await readFile(recordPath, "utf8"));
  record.validation.tier = "test-fast";
  await writeFile(recordPath, JSON.stringify(record));
  await assert.rejects(
    readSealedTask(root, created.id),
    /Sealed task record integrity mismatch/,
  );
});

test("missing local plan copies require explicit exact restoration; validation never rewrites them", async (t) => {
  const root = await fixture(t);
  const created = await provisionTask(root, provisionInput());
  const admitted = await readSealedTask(root, created.id);
  const localPath = path.join(root, ".local/tasks", `${created.id}.md`);
  const original = await readFile(localPath, "utf8");
  await rm(localPath);
  await assert.rejects(readSealedTask(root, created.id), /Validation is read-only/);
  await assert.rejects(readFile(localPath), { code: "ENOENT" });
  const durable = await readFile(admitted.planPath, "utf8");
  assert.equal(durable, original);
  // Explicit caller restoration, not a validation side effect.
  await writeFile(localPath, durable);
  await readSealedTask(root, created.id);
  assert.equal(await readFile(localPath, "utf8"), original);
});

test("wrong-tier execution is blocked and records a state without running a workload", async (t) => {
  const root = await fixture(t);
  const tiersPath = path.join(root, "docs/validation/tiers.json");
  const tiers = JSON.parse(await readFile(tiersPath, "utf8"));
  tiers.tiers["test-standard"].command = [
    process.execPath,
    "-e",
    "process.exit(91)",
  ];
  await writeFile(tiersPath, JSON.stringify(tiers));
  const created = await provisionTask(root, provisionInput());
  const { result, evidencePath } = await withTaskContext(
    root,
    created.id,
    "test-fast",
  );
  assert.equal(result.completionState, "BLOCKED");
  assert.equal(result.executed, false);
  const evidence = JSON.parse(await readFile(evidencePath, "utf8"));
  assert.equal(evidence.completionState, "BLOCKED");
  assert.equal(evidence.executed, false);
});

test("stale task identity or plan context is blocked before workload execution", async (t) => {
  const root = await fixture(t);
  const created = await provisionTask(root, provisionInput());
  const { result, evidencePath } = await withTaskContext(
    root,
    created.id,
    "test-standard",
    { taskId: "stale-task-id" },
  );
  assert.equal(result.completionState, "BLOCKED");
  assert.equal(result.outcome, "PLAN_CONTEXT_MISMATCH");
  assert.equal(result.executed, false);
  const evidence = JSON.parse(await readFile(evidencePath, "utf8"));
  assert.equal(evidence.executed, false);
  const stalePlan = await withTaskContext(
    root,
    created.id,
    "test-standard",
    { planFile: `.local/tasks/${created.id}-stale.md` },
  );
  assert.equal(stalePlan.result.completionState, "BLOCKED");
  assert.equal(stalePlan.result.outcome, "PLAN_CONTEXT_MISMATCH");
  assert.equal(stalePlan.result.executed, false);
});

test("a second simultaneous run is blocked without changing the active run state", async (t) => {
  const root = await fixture(t);
  const tiersPath = path.join(root, "docs/validation/tiers.json");
  const tiers = JSON.parse(await readFile(tiersPath, "utf8"));
  tiers.tiers["test-standard"].command = [
    process.execPath,
    "-e",
    "process.exit(91)",
  ];
  await writeFile(tiersPath, JSON.stringify(tiers));
  const created = await provisionTask(root, provisionInput());
  const lockDir = path.join(root, ".local/failure-gate/locks");
  await mkdir(lockDir, { recursive: true });
  await writeFile(
    path.join(lockDir, `${created.id}.lock`),
    JSON.stringify({ pid: 99999999, taskId: created.id }),
  );
  const result = await withTaskContext(root, created.id, "test-standard");
  assert.equal(result.result.completionState, "BLOCKED");
  assert.equal(result.result.executed, false);
  assert.match(result.result.message, /already active or its lock needs owner repair/);
});

test("amendments preserve old plan, binding, evidence, and rationale", async (t) => {
  const root = await fixture(t);
  const tiersPath = path.join(root, "docs/validation/tiers.json");
  const tiers = JSON.parse(await readFile(tiersPath, "utf8"));
  tiers.tiers["test-standard"].command = [
    process.execPath,
    "-e",
    "process.exit(0)",
  ];
  tiers.tiers["test-standard-plus"].command = [
    process.execPath,
    "-e",
    "process.exit(0)",
  ];
  await writeFile(tiersPath, JSON.stringify(tiers));
  const created = await provisionTask(root, provisionInput());
  const first = await readSealedTask(root, created.id);
  const oldEvidence = await withTaskContext(root, created.id, "test-standard");
  assert.equal(oldEvidence.result.completionState, "PASS");

  const amendment = await amendTask(root, created.id, {
    reason: "The task now includes package build output.",
    tier: "test-standard-plus",
    why: "The production build workload adds the required package build coverage.",
  });
  assert.equal(amendment.revision, 2);
  assert.equal(amendment.tier, "test-standard-plus");
  assert.notEqual(amendment.planSha256, first.record.planSha256);
  const historyPath = path.join(
    root,
    `${stateRoot}/records/history`,
    created.id,
    "revision-1.json",
  );
  const history = JSON.parse(await readFile(historyPath, "utf8"));
  assert.equal(history.planSha256, first.record.planSha256);
  assert.equal(history.validation.tier, "test-standard");

  const current = await readSealedTask(root, created.id);
  assert.equal(current.record.revision, 2);
  assert.equal(current.record.validation.tier, "test-standard-plus");
  assert.equal(current.record.runs.length, 1);
  assert.equal(current.record.runs[0].revision, 1);
  assert.equal(current.record.latestCompletionState, "INCOMPLETE");
  assert.equal(
    current.record.amendmentHistory[0].rationale,
    "The task now includes package build output.",
  );
  const wrongTier = await withTaskContext(root, created.id, "test-standard");
  assert.equal(wrongTier.result.completionState, "BLOCKED");
  const amendedRun = await withTaskContext(
    root,
    created.id,
    "test-standard-plus",
  );
  assert.equal(amendedRun.result.completionState, "PASS");
});

test("a changed bound workload blocks use until it is amended with fresh rationale", async (t) => {
  const root = await fixture(t);
  const created = await provisionTask(root, provisionInput());
  const tiersPath = path.join(root, "docs/validation/tiers.json");
  const tiers = JSON.parse(await readFile(tiersPath, "utf8"));
  tiers.tiers["test-standard"].coverage =
    "Updated standard coverage requires a new plan assessment.";
  await writeFile(tiersPath, JSON.stringify(tiers));

  await assert.rejects(
    readSealedTask(root, created.id),
    /bound tier workload.*differs from the current tier catalog/,
  );
  await assert.rejects(
    amendTask(root, created.id, {
      reason: "Reassess the registered standard workload.",
    }),
    /requires a new --why rationale/,
  );

  const amendment = await amendTask(root, created.id, {
    reason: "Reassess and bind the revised standard workload.",
    why: "The current full-workspace typecheck still covers the task's changed scope.",
  });
  assert.equal(amendment.revision, 2);
  const current = await readSealedTask(root, created.id);
  assert.equal(current.record.revision, 2);
  assert.equal(
    current.record.validation.coverage,
    tiers.tiers["test-standard"].coverage,
  );
});

test("an amendment cannot change a task while its validation lock is active", async (t) => {
  const root = await fixture(t);
  const created = await provisionTask(root, provisionInput());
  const lockDir = path.join(root, ".local/failure-gate/locks");
  await mkdir(lockDir, { recursive: true });
  await writeFile(
    path.join(lockDir, `${created.id}.lock`),
    JSON.stringify({ pid: 99999999, taskId: created.id }),
  );
  await assert.rejects(
    amendTask(root, created.id, {
      reason: "Scope adjustment",
      scope: "Expanded scope.",
    }),
    /Cannot amend task .* while a validation run is active/,
  );
  const { record } = await readSealedTask(root, created.id);
  assert.equal(record.revision, 1);
});

test("bound workload results map to explicit PASS and FAIL states", async (t) => {
  const root = await fixture(t);
  const tiersPath = path.join(root, "docs/validation/tiers.json");
  const tiers = JSON.parse(await readFile(tiersPath, "utf8"));
  tiers.tiers["test-standard"].command = [
    process.execPath,
    "-e",
    "process.exit(0)",
  ];
  await writeFile(tiersPath, JSON.stringify(tiers));
  const passed = await provisionTask(root, provisionInput());
  const passResult = await withTaskContext(root, passed.id, "test-standard");
  assert.equal(passResult.result.completionState, "PASS");
  assert.equal(passResult.result.outcome, "PASSED");

  tiers.tiers["test-standard"].command = [
    process.execPath,
    "-e",
    "process.exit(7)",
  ];
  await writeFile(tiersPath, JSON.stringify(tiers));
  const failed = await provisionTask(root, provisionInput());
  const failResult = await withTaskContext(root, failed.id, "test-standard");
  assert.equal(failResult.result.completionState, "FAIL");
  assert.equal(failResult.result.exitCode, 7);
});

test("workload timeout is bounded and cannot be reported as PASS", async (t) => {
  const root = await fixture(t);
  const tiersPath = path.join(root, "docs/validation/tiers.json");
  const tiers = JSON.parse(await readFile(tiersPath, "utf8"));
  tiers.tiers["test-standard"].command = [
    process.execPath,
    "-e",
    "setTimeout(() => {}, 10000)",
  ];
  tiers.tiers["test-standard"].timeoutMs = 1000;
  await writeFile(tiersPath, JSON.stringify(tiers));
  const created = await provisionTask(root, provisionInput());
  const result = await withTaskContext(root, created.id, "test-standard");
  assert.equal(result.result.completionState, "FAIL");
  assert.equal(result.result.outcome, "TIMED_OUT");
});

async function installSentinel(root) {
  const file = path.join(root, "docs/validation/tiers.json");
  const tiers = JSON.parse(await readFile(file, "utf8"));
  for (const tier of ["test-standard", "test-standard-plus"]) {
    tiers.tiers[tier].command = [
      process.execPath, "-e",
      "require('node:fs').writeFileSync('workload.sentinel', 'fixture only')",
    ];
  }
  await writeFile(file, JSON.stringify(tiers));
}

async function assertNoSentinel(root) {
  await assert.rejects(readFile(path.join(root, "workload.sentinel")), { code: "ENOENT" });
}

test("actual repository contract has explicit canonical adoption and no invented legacy IDs", async () => {
  const contract = await readContract(projectRoot);
  assert.equal(contract.regressionGuardHash, contract.regressionGuardCutover.adoptedRevision);
  assert.deepEqual(contract.regressionGuardCutover.legacyTaskIds, []);
});

test("missing, malformed or mismatched adoption blocks only preparation depending on that contract", async (t) => {
  const root = await fixture(t);
  const file = path.join(root, "docs/validation/regression-guard/cutover.json");
  const original = await readFile(file, "utf8");
  await rm(file);
  await assert.rejects(readContract(root), /cutover record unavailable/);
  await assert.rejects(provisionTask(root, provisionInput()), /cutover record unavailable/);
  await writeFile(file, "{");
  await assert.rejects(readContract(root), /cutover record is malformed/);
  const metadata = JSON.parse(original);
  metadata.adoptedRevision = "0".repeat(64);
  await writeFile(file, JSON.stringify(metadata));
  await assert.rejects(readContract(root), /adopted revision does not match/);
  metadata.adoptedRevision = JSON.parse(original).adoptedRevision;
  metadata.legacyTaskIds = ["78"];
  await writeFile(file, JSON.stringify(metadata));
  await assert.rejects(readContract(root), /explicit legacy task-ID mappings/);
  await writeFile(file, original);
  const created = await provisionTask(root, provisionInput());
  assert.equal((await readSealedTask(root, created.id)).record.revision, 1);
});

test("programmatic and CLI candidates reject missing or invalid guards before reservation", async (t) => {
  const root = await fixture(t);
  for (const guard of [undefined, {}, { ...fixtureGuard, case: "TODO" }]) {
    await assert.rejects(provisionTask(root, provisionInput({ regressionGuard: guard })), /Regression Guard|must be|Self-satisfying/);
  }
  for (const guardArgs of [[], ["--regression-guard", "{"], ["--regression-guard", "{}"]]) {
    await assert.rejects(execFileAsync(process.execPath, [
      path.join(root, "scripts/failure-gate/new-plan.mjs"),
      "--title", "Invalid candidate", "--objective", "Reject incomplete declarations.",
      "--scope", "Disposable fixture only.", "--done", "No admission.",
      "--tier", "test-standard", "--why", "Isolated fixture coverage.",
      "--baseline", "none-known", ...guardArgs,
    ], { cwd: root, timeout: 10_000 }), (error) => {
      assert.match(error.stderr, /Regression Guard|regression-guard/);
      return true;
    });
  }
  const records = await readdir(path.join(root, stateRoot, "records"))
    .catch((error) => {
      if (error.code === "ENOENT") return [];
      throw error;
    });
  assert.deepEqual(records, []);
});

test("unknown historical mapping is scoped and explicit fixture legacy mappings preserve old bytes", async (t) => {
  const root = await fixture(t);
  const legacy = await provisionTask(root, provisionInput());
  const old = await readSealedTask(root, legacy.id);
  const historicalPlan = old.plan
    .replace(/^\*\*Regression Guard revision:\*\*.*\n/gm, "")
    .replace(/^\*\*Regression Guard classification:\*\*.*\n/gm, "")
    .replace(/^\*\*Classification rationale:\*\*.*\n/gm, "")
    .replace(/\n## Regression Guard\n[\s\S]*?(?=\n## Execution boundary)/, "");
  const record = old.record;
  delete record.regressionGuard;
  delete record.regressionGuardRevision;
  delete record.draft.regressionGuard;
  record.planSha256 = sha256(historicalPlan);
  record.sealSha256 = sealDigest(record);
  const historicalRecord = `${JSON.stringify(record, null, 2)}\n`;
  await writeFile(old.planPath, historicalPlan);
  await writeFile(path.join(root, record.localPlanPath), historicalPlan);
  await writeFile(old.recordPath, historicalRecord);
  await assert.rejects(readSealedTask(root, legacy.id), /not listed in the explicit cutover record/);
  const current = await provisionTask(root, provisionInput());
  await readSealedTask(root, current.id);
  const metadataPath = path.join(root, "docs/validation/regression-guard/cutover.json");
  const metadata = JSON.parse(await readFile(metadataPath, "utf8"));
  metadata.legacyTaskIds = [legacy.id]; // Synthetic historical mapping, fixture only.
  await writeFile(metadataPath, JSON.stringify(metadata));
  await readSealedTask(root, legacy.id);
  assert.equal(await readFile(old.recordPath, "utf8"), historicalRecord);
  assert.equal(await readFile(old.planPath, "utf8"), historicalPlan);
});

test("guard amendments carry declarations and failed candidates preserve admitted bytes and history", async (t) => {
  const root = await fixture(t);
  const created = await provisionTask(root, provisionInput());
  const first = await readSealedTask(root, created.id);
  const before = await readFile(first.recordPath, "utf8");
  await assert.rejects(amendTask(root, created.id, {
    reason: "Inspect an invalid declaration candidate.",
    regressionGuard: { ...fixtureGuard, case: "TODO" },
  }), /placeholder/);
  assert.equal(await readFile(first.recordPath, "utf8"), before);
  const normal = {
    form: "normal",
    classification: ["behavior", "concurrency-lifecycle"],
    rationale: "The fixture models material admission and stale revision changes.",
    risks: [{
      categories: ["behavior", "concurrency-lifecycle"],
      covers: "A stale dispatch must not start a sentinel or overwrite an amendment.",
      testLocation: "scripts/failure-gate/tests.test.mjs",
      whatItChecks: "An amendment in the inspection gap rejects the old runner and preserves revision two.",
    }],
  };
  const announcements = [];
  await amendTask(root, created.id, {
    reason: "The modeled scope now changes admission behavior.",
    regressionGuard: normal,
  }, { beforePublish: ({ announcement }) => announcements.push(announcement) });
  const current = await readSealedTask(root, created.id);
  assert.deepEqual(current.record.regressionGuard, normal);
  assert.equal(current.record.regressionGuardRevision, first.record.regressionGuardRevision);
  assert.deepEqual(current.record.amendmentHistory[0].oldRegressionGuard, fixtureGuard);
  assert.match(current.plan, /## Regression Guard\n\*\*Covers:/);
  assert.equal(announcements.length, 1);
});

test("exported production dispatch needs no receipts, flags, adapter or fixture allocation", async (t) => {
  const root = await fixture(t, { productionOnly: true });
  await installSentinel(root);
  const created = await provisionTask(root, provisionInput());
  const previous = { ...process.env };
  let fakeHostCalled = false;
  try {
    process.env.TASK_ID = created.id;
    process.env.TASK_PLAN_FILE = `.local/tasks/${created.id}.md`;
    delete process.env.FAILURE_GATE_FIXTURE;
    delete process.env.FAILURE_GATE_HOST_ADMITTED;
    const output = await runTaskTier(root, created.id, "test-standard", {
      host: { authorize: () => { fakeHostCalled = true; return true; } },
      fixtureOnly: true,
    });
    assert.equal(output.result.executed, true);
    assert.equal(output.result.completionState, "PASS");
    assert.equal(output.result.outcome, "PASSED");
    assert.equal(fakeHostCalled, false);
    const evidence = JSON.parse(await readFile(output.evidencePath, "utf8"));
    assert.equal(evidence.executed, true);
    assert.equal(evidence.fixtureOnly, undefined);
    assert.equal((await readSealedTask(root, created.id)).record.runs.length, 1);
    assert.equal(await readFile(path.join(root, "workload.sentinel"), "utf8"), "fixture only");
  } finally {
    for (const key of Object.keys(process.env)) if (!(key in previous)) delete process.env[key];
    Object.assign(process.env, previous);
  }
});

test("fixture execution cannot adopt project paths or manufacture production admission", async (t) => {
  const root = await fixture(t);
  await installSentinel(root);
  const created = await provisionTask(root, provisionInput());
  await assert.rejects(runFixtureTaskTier(projectRoot, created.id, "test-standard"), /disposable fixture root/);
  const output = await withTaskContext(root, created.id, "test-standard", { fixture: true });
  assert.equal(output.result.fixtureOnly, true);
  assert.equal(JSON.parse(await readFile(output.evidencePath, "utf8")).fixtureOnly, true);
  const current = await readSealedTask(root, created.id);
  assert.equal(current.record.runs[0].fixtureOnly, true);
  // Production executes on its own local guards, never by adopting fixture evidence.
  const previousId = process.env.TASK_ID;
  const previousPlan = process.env.TASK_PLAN_FILE;
  try {
    process.env.TASK_ID = created.id;
    process.env.TASK_PLAN_FILE = `.local/tasks/${created.id}.md`;
    const production = await runTaskTier(root, created.id, "test-standard");
    assert.equal(production.result.outcome, "PASSED");
    assert.equal(production.result.fixtureOnly, undefined);
  } finally {
    if (previousId === undefined) delete process.env.TASK_ID;
    else process.env.TASK_ID = previousId;
    if (previousPlan === undefined) delete process.env.TASK_PLAN_FILE;
    else process.env.TASK_PLAN_FILE = previousPlan;
  }
});

test("amendment between inspection and lock acquisition rejects stale dispatch without overwriting history", async (t) => {
  const root = await fixture(t);
  await installSentinel(root);
  const created = await provisionTask(root, provisionInput());
  let amendedBytes;
  let historyBytes;
  const historyPath = path.join(root, stateRoot, "records/history", created.id, "revision-1.json");
  const recordPath = path.join(root, created.recordPath);
  await assert.rejects(withTaskContext(root, created.id, "test-standard", {
    hooks: { afterInspection: async () => {
      await amendTask(root, created.id, {
        reason: "Controlled competing amendment in the pre-lock coordination gap.",
        tier: "test-standard-plus",
        why: "The fixture requires the amended build coverage binding.",
      });
      amendedBytes = await readFile(recordPath, "utf8");
      historyBytes = await readFile(historyPath, "utf8");
    } },
  }), /Stale sealed revision.*expected revision 1, current revision 2/);
  await assertNoSentinel(root);
  assert.equal(await readFile(recordPath, "utf8"), amendedBytes);
  assert.equal(await readFile(historyPath, "utf8"), historyBytes);
  const current = await readSealedTask(root, created.id);
  assert.equal(current.record.validation.tier, "test-standard-plus");
  assert.equal(current.record.amendmentHistory.length, 1);
  const release = await acquireTaskLock(root, created.id);
  await release(); // The rejected run released its lock.
});

test("final pre-dispatch admission detects a changed plan and context, leaving sentinel absent", async (t) => {
  const root = await fixture(t);
  await installSentinel(root);
  const created = await provisionTask(root, provisionInput());
  const original = await readSealedTask(root, created.id);
  const localPath = path.join(root, original.record.localPlanPath);
  const bytes = await readFile(original.recordPath, "utf8");
  await assert.rejects(withTaskContext(root, created.id, "test-standard", {
    hooks: { beforeDispatch: () => writeFile(localPath, `${original.plan}\nchanged`) },
  }), /Local task plan differs/);
  await assertNoSentinel(root);
  assert.equal(await readFile(original.recordPath, "utf8"), bytes);
  await writeFile(localPath, original.plan);
  const contextResult = await withTaskContext(root, created.id, "test-standard", {
    hooks: { beforeDispatch: () => { process.env.TASK_ID = "stale-context"; } },
  });
  assert.equal(contextResult.result.outcome, "PLAN_CONTEXT_MISMATCH");
  await assertNoSentinel(root);
});

test("stale result persistence cannot overwrite a newer sealed record or its run history", async (t) => {
  const root = await fixture(t);
  const created = await provisionTask(root, provisionInput());
  const old = await readSealedTask(root, created.id);
  await amendTask(root, created.id, { reason: "A newer revision exists before stale evidence is persisted." });
  const before = await readFile(old.recordPath, "utf8");
  const release = await acquireTaskLock(root, created.id);
  try {
    await assert.rejects(persistResult(root, old.record, {
      startedAt: new Date().toISOString(), durationMs: 0, exitCode: 0,
      outcome: "PASSED", completionState: "PASS", message: "Stale fixture result",
      executed: true, fixtureOnly: true,
    }, { updateRecord: true }), /Stale sealed revision/);
  } finally {
    await release();
  }
  assert.equal(await readFile(old.recordPath, "utf8"), before);
  const [staleEvidence] = await evidenceFor(root, created.id);
  assert.equal(staleEvidence.outcome, "STALE_RESULT_BLOCKED");
  assert.equal(staleEvidence.completionState, "INCOMPLETE");
  assert.equal(staleEvidence.workloadOutcome, "PASSED");
});

test("safe negative controls show sentinel and revision assertions detect the audited failures", async (t) => {
  const root = await fixture(t);
  await installSentinel(root);
  const created = await provisionTask(root, provisionInput());
  const inspected = await readSealedTask(root, created.id);
  // Model the audited hostless execution with only the harmless sentinel.
  await execFileAsync(process.execPath, [
    "-e", "require('node:fs').writeFileSync('workload.sentinel', 'negative control')",
  ], { cwd: root, timeout: 5000 });
  await assert.rejects(assertNoSentinel(root), assert.AssertionError);
  await amendTask(root, created.id, { reason: "Negative control for stale record replacement." });
  const current = await readSealedTask(root, created.id);
  // Model stale snapshot use, without corrupting even the fixture's new record.
  assert.throws(() => assertSameRevision(inspected.record, current.record), /Stale sealed revision/);
  assert.throws(() => assert.equal(inspected.record.revision, current.record.revision), assert.AssertionError);
});

async function setWorkload(root, code, { command = process.execPath, timeoutMs = 2000 } = {}) {
  const file = path.join(root, "docs/validation/tiers.json");
  const tiers = JSON.parse(await readFile(file, "utf8"));
  tiers.tiers["test-standard"].command = [command, "-e", code];
  tiers.tiers["test-standard"].timeoutMs = timeoutMs;
  await writeFile(file, JSON.stringify(tiers));
}

async function cli(root, id, tier = "test-standard", env = {}) {
  try {
    const output = await execFileAsync(process.execPath, [
      path.join(root, "scripts/failure-gate/run-tier.mjs"), id, "--tier", tier,
    ], {
      cwd: root, timeout: 8000,
      env: { ...process.env, TASK_ID: id, TASK_PLAN_FILE: `.local/tasks/${id}.md`, ...env },
    });
    return { code: 0, ...output };
  } catch (error) {
    assert.equal(typeof error.code, "number", error.message);
    return error;
  }
}

async function evidenceFor(root, id) {
  const dir = path.join(root, stateRoot, "evidence", id);
  const files = (await readdir(dir)).sort();
  return Promise.all(files.map(async (file) => JSON.parse(await readFile(path.join(dir, file), "utf8"))));
}

async function waitForFile(file) {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    try { return await readFile(file, "utf8"); } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.fail(`Workload did not create ${file} within 5 seconds`);
}

async function assertDead(pid) {
  // Linux may retain an orphan as a zombie until init reaps it; it cannot run.
  const stat = await readFile(`/proc/${pid}/stat`, "utf8").catch((error) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  if (stat) assert.match(stat.slice(stat.lastIndexOf(")") + 2), /^[ZX] /);
}

test("policy cutover maps only the new revision and preserves old seals, attempts and snapshots", async (t) => {
  const root = await fixture(t, { productionOnly: true });
  const oldHash = "ed01c90cae90320e726da858c4cb9203545906e056ebfa4cc0fa34faef09a08b";
  const skillFile = path.join(root, ".agents/skills/failure-gate-unified/SKILL.md");
  const pinFile = path.join(root, "docs/validation/failure-gate/contract-pin.json");
  const newSkill = await readFile(skillFile, "utf8");
  const newPin = await readFile(pinFile, "utf8");
  const oldSkill = await readFile(path.join(root, "docs/validation/failure-gate/contracts", `${oldHash}.md`), "utf8");
  assert.equal(sha256(oldSkill), oldHash);
  const pin = JSON.parse(newPin);
  await writeFile(skillFile, oldSkill);
  pin.format = "single-file";
  pin.revision = oldHash;
  await writeFile(pinFile, JSON.stringify(pin));
  await installSentinel(root);
  const historical = await provisionTask(root, provisionInput());
  const original = await readSealedTask(root, historical.id);
  const attemptPath = path.join(root, stateRoot, "evidence", historical.id, "prior-attempt.json");
  await mkdir(path.dirname(attemptPath), { recursive: true });
  const priorAttempt = '{"outcome":"HOST_ADMISSION_UNAVAILABLE","completionState":"BLOCKED"}\n';
  await writeFile(attemptPath, priorAttempt);
  const before = await readFile(original.recordPath, "utf8");

  await writeFile(skillFile, newSkill);
  await writeFile(pinFile, newPin);
  const contract = await readContract(root);
  assert.ok(localExecutionRevisions.includes(contract.skillHash));
  assert.ok(!localExecutionRevisions.includes(oldHash));
  const blocked = await withTaskContext(root, historical.id, "test-standard");
  assert.equal(blocked.result.outcome, "HISTORICAL_POLICY_BLOCKED");
  assert.equal((await cli(root, historical.id)).code, 1);
  await assertNoSentinel(root);
  assert.equal(await readFile(original.recordPath, "utf8"), before);
  assert.equal(await readFile(original.planPath, "utf8"), original.plan);
  assert.equal(await readFile(attemptPath, "utf8"), priorAttempt);
  assert.equal(await readFile(path.join(root, "docs/validation/failure-gate/contracts", `${oldHash}.md`), "utf8"), oldSkill);

  await amendTask(root, historical.id, {
    reason: "Owner-authorized fixture policy adoption, preserving the historical seal.",
  });
  const adopted = await readSealedTask(root, historical.id);
  assert.equal(adopted.record.skillRevision, contract.skillHash);
  assert.equal((await cli(root, historical.id)).code, 0);
  const history = path.join(root, stateRoot, "records/history", historical.id, "revision-1.json");
  assert.equal(await readFile(history, "utf8"), before);
  assert.equal(await readFile(attemptPath, "utf8"), priorAttempt);
});

test("production routes reject invalid local contexts without launching the workload", async (t) => {
  for (const invalidity of ["wrong-tier", "stale-context", "seal", "workload", "unavailable", "plan"]) {
    const root = await fixture(t, { productionOnly: true });
    await installSentinel(root);
    const created = await provisionTask(root, provisionInput());
    const admitted = await readSealedTask(root, created.id);
    let tier = "test-standard";
    let overrides = {};
    let env = {};
    if (invalidity === "wrong-tier") tier = "test-fast";
    if (invalidity === "stale-context") {
      overrides = { taskId: "stale" }; env = { TASK_ID: "stale" };
    }
    if (invalidity === "seal") {
      const changed = { ...admitted.record, sealSha256: "0".repeat(64) };
      await writeFile(admitted.recordPath, JSON.stringify(changed));
    }
    if (invalidity === "plan") await writeFile(path.join(root, admitted.record.localPlanPath), `${admitted.plan}\nEdited`);
    if (invalidity === "workload") await setWorkload(root, "process.exit(0)");
    if (invalidity === "unavailable") {
      const file = path.join(root, "docs/validation/tiers.json");
      const tiers = JSON.parse(await readFile(file, "utf8"));
      tiers.tiers["test-standard"].status = "unavailable";
      await writeFile(file, JSON.stringify(tiers));
    }
    const recordBytes = await readFile(admitted.recordPath, "utf8");
    if (["wrong-tier", "stale-context"].includes(invalidity)) {
      const output = await withTaskContext(root, created.id, tier, overrides);
      assert.equal(output.result.executed, false, invalidity);
      assert.equal(output.result.completionState, "BLOCKED", invalidity);
      assert.equal(JSON.parse(await readFile(output.evidencePath, "utf8")).executed, false);
    } else {
      await assert.rejects(withTaskContext(root, created.id, tier), /mismatch|differs|not runnable/);
    }
    const output = await cli(root, created.id, tier, env);
    assert.equal(output.code, 1, invalidity);
    await assertNoSentinel(root);
    assert.equal(await readFile(admitted.recordPath, "utf8"), recordBytes, invalidity);
  }
});

test("both production routes persist failure, spawn-error and signal outcomes with nonzero CLI status", async (t) => {
  for (const route of ["export", "cli"]) {
    for (const scenario of [
      { code: "process.exit(7)", outcome: "FAILED", state: "FAIL", exit: 7 },
      { code: "void 0", command: "/nonexistent/gate-workload", outcome: "SPAWN_ERROR", state: "BLOCKED", exit: null },
      { code: "process.kill(process.pid,'SIGTERM')", outcome: "SIGNAL_SIGTERM", state: "INCOMPLETE", exit: null },
    ]) {
      const root = await fixture(t, { productionOnly: true });
      await setWorkload(root, scenario.code, scenario);
      const created = await provisionTask(root, provisionInput());
      if (route === "cli") assert.equal((await cli(root, created.id)).code, 1);
      else {
        const output = await withTaskContext(root, created.id, "test-standard");
        assert.equal(output.result.outcome, scenario.outcome);
      }
      const [evidence] = await evidenceFor(root, created.id);
      assert.equal(evidence.outcome, scenario.outcome, route);
      assert.equal(evidence.completionState, scenario.state);
      assert.equal(evidence.exitCode, scenario.exit);
      assert.equal(evidence.executed, scenario.outcome !== "SPAWN_ERROR");
      assert.equal(evidence.fixtureOnly, undefined);
      const { record } = await readSealedTask(root, created.id);
      assert.equal(record.latestCompletionState, scenario.state);
      const release = await acquireTaskLock(root, created.id);
      await release();
    }
  }
});

test("production timeout and exited-parent cleanup terminate TERM-resistant descendants before returning", async (t) => {
  for (const route of ["export", "cli"]) {
    for (const parentExits of [false, true]) {
      const root = await fixture(t, { productionOnly: true });
      const childCode = "process.on('SIGTERM',()=>{});require('node:fs').writeFileSync('descendant.pid',String(process.pid));setInterval(()=>{},100)";
      const code = `
        const fs = require('node:fs');
        fs.writeFileSync('parent.pid', String(process.pid));
        require('node:child_process').spawn(process.execPath, ['-e', ${JSON.stringify(childCode)}], {stdio:'ignore'});
        const poll = setInterval(() => {
          if(fs.existsSync('descendant.pid')) {
            clearInterval(poll);
            ${parentExits ? "process.exit(0)" : "process.on('SIGTERM',()=>{});setInterval(()=>{},100)"}
          }
        }, 10);
      `;
      await setWorkload(root, code, { timeoutMs: 1000 });
      const created = await provisionTask(root, provisionInput());
      if (route === "cli") assert.equal((await cli(root, created.id)).code, 1);
      else await withTaskContext(root, created.id, "test-standard");
      const [evidence] = await evidenceFor(root, created.id);
      assert.equal(evidence.outcome, parentExits ? "DESCENDANTS_CLEANED" : "TIMED_OUT", route);
      assert.equal(evidence.completionState, parentExits ? "INCOMPLETE" : "FAIL");
      assert.equal(evidence.cleanupConfirmed, true);
      assert.ok(evidence.durationMs < 4500);
      await assertDead(Number(await readFile(path.join(root, "descendant.pid"), "utf8")));
      await assertDead(Number(await readFile(path.join(root, "parent.pid"), "utf8")));
      const release = await acquireTaskLock(root, created.id);
      await release();
    }
  }
});

test("concurrent production CLI runs launch exactly one workload and reject active amendments", async (t) => {
  const root = await fixture(t, { productionOnly: true });
  await setWorkload(root, `
    const fs=require('node:fs');
    fs.appendFileSync('launches','launch\\n');
    fs.writeFileSync('ready','yes');
    const timer=setInterval(()=>{if(fs.existsSync('finish')){clearInterval(timer)}},10);
  `, { timeoutMs: 5000 });
  const created = await provisionTask(root, provisionInput());
  const active = cli(root, created.id);
  await waitForFile(path.join(root, "ready"));
  const before = await readFile(path.join(root, created.recordPath), "utf8");
  const second = await cli(root, created.id);
  assert.equal(second.code, 1);
  assert.match(second.stdout, /already active/);
  await assert.rejects(amendTask(root, created.id, { reason: "Competing amendment." }), /validation run is active/);
  assert.equal(await readFile(path.join(root, created.recordPath), "utf8"), before);
  await writeFile(path.join(root, "finish"), "yes");
  assert.equal((await active).code, 0);
  assert.equal(await readFile(path.join(root, "launches"), "utf8"), "launch\n");
  const evidence = await evidenceFor(root, created.id);
  assert.ok(evidence.some((entry) => entry.outcome === "SINGLE_FLIGHT_BLOCKED" && !entry.executed));
  assert.ok(evidence.some((entry) => entry.outcome === "PASSED" && entry.executed));
});

test("CLI parent interruption cleans descendants, persists INCOMPLETE and exits nonzero", async (t) => {
  const root = await fixture(t, { productionOnly: true });
  await setWorkload(root, "require('node:fs').writeFileSync('ready',String(process.pid));process.on('SIGTERM',()=>{});setInterval(()=>{},100)", { timeoutMs: 5000 });
  const created = await provisionTask(root, provisionInput());
  const runner = spawn(process.execPath, [
    path.join(root, "scripts/failure-gate/run-tier.mjs"), created.id, "--tier", "test-standard",
  ], {
    cwd: root, stdio: "ignore",
    env: { ...process.env, TASK_ID: created.id, TASK_PLAN_FILE: `.local/tasks/${created.id}.md` },
  });
  const exited = new Promise((resolve, reject) => {
    runner.on("error", reject);
    runner.on("exit", (code, signal) => resolve({ code, signal }));
  });
  const watchdog = setTimeout(() => runner.kill("SIGKILL"), 7000);
  t.after(() => clearTimeout(watchdog));
  const pid = Number(await waitForFile(path.join(root, "ready")));
  runner.kill("SIGINT");
  assert.deepEqual(await exited, { code: 1, signal: null });
  const [evidence] = await evidenceFor(root, created.id);
  assert.equal(evidence.outcome, "SIGNAL_SIGINT");
  assert.equal(evidence.completionState, "INCOMPLETE");
  assert.equal(evidence.cleanupConfirmed, true);
  await assertDead(pid);
});

test("production CLI preserves an actually observed workload outcome without PASS when local context changes during execution", async (t) => {
  const root = await fixture(t, { productionOnly: true });
  await setWorkload(root, `
    const fs=require('node:fs');fs.writeFileSync('ready','yes');
    const timer=setInterval(()=>{if(fs.existsSync('finish'))clearInterval(timer)},10);
  `, { timeoutMs: 5000 });
  const created = await provisionTask(root, provisionInput());
  const original = await readSealedTask(root, created.id);
  const before = await readFile(original.recordPath, "utf8");
  const active = cli(root, created.id);
  await waitForFile(path.join(root, "ready"));
  await writeFile(path.join(root, original.record.localPlanPath), `${original.plan}\nchanged externally`);
  await writeFile(path.join(root, "finish"), "yes");
  const output = await active;
  assert.equal(output.code, 1);
  assert.match(output.stderr, /INCOMPLETE.*Local task plan differs/);
  const [evidence] = await evidenceFor(root, created.id);
  assert.equal(evidence.executed, true);
  assert.equal(evidence.workloadOutcome, "PASSED");
  assert.equal(evidence.outcome, "STALE_RESULT_BLOCKED");
  assert.equal(evidence.completionState, "INCOMPLETE");
  assert.equal(await readFile(original.recordPath, "utf8"), before);
  const release = await acquireTaskLock(root, created.id);
  await release();
});
