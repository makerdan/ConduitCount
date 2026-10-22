import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFile,
  mkdir,
  readFile,
  readdir,
  rm,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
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
} from "./core.mjs";
import { runTaskTier } from "./run-tier.mjs";
import { createFixtureRoot, runFixtureTaskTier } from "./testing/fixture-runner.mjs";
import { acquireTaskLock, assertSameRevision, persistResult } from "./runner-state.mjs";
import { validatePlanText } from "./core.mjs";
import {
  validateRegressionGuard,
  renderRegressionGuardSection,
} from "./regression-guard.mjs";

const projectRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);
const execFileAsync = promisify(execFile);

async function fixture(t) {
  const root = await createFixtureRoot();
  const requiredFiles = [
    ".agents/skills/failure-gate-unified/SKILL.md",
    ".agents/skills/failure-gate-unified/PACKAGE-MANIFEST.json",
    "docs/validation/tiers.json",
    "docs/validation/failure-baseline.json",
    ".agents/skills/regression-guard/SKILL.md",
    "docs/validation/regression-guard/cutover.json",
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
    "new-plan.mjs",
    "amend-plan.mjs",
    "guard-plan.mjs",
    "run-tier.mjs",
    "runner-state.mjs",
    "regression-guard.mjs",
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
  }), /no verified host route/);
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
    return await runFixtureTaskTier(root, id, tier, overrides.hooks);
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
    "ed01c90cae90320e726da858c4cb9203545906e056ebfa4cc0fa34faef09a08b",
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

test("a later canonical pin update does not invalidate a sealed historical contract", async (t) => {
  const root = await fixture(t);
  const created = await provisionTask(root, provisionInput());
  const skillPath = path.join(
    root,
    ".agents/skills/failure-gate-unified/SKILL.md",
  );
  const manifestPath = path.join(
    root,
    ".agents/skills/failure-gate-unified/PACKAGE-MANIFEST.json",
  );
  const updatedSkill = `${await readFile(skillPath, "utf8")}\nUpdated canonical contract revision.\n`;
  await writeFile(skillPath, updatedSkill);
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  manifest.files["SKILL.md"].bytes = Buffer.byteLength(updatedSkill);
  manifest.files["SKILL.md"].sha256 = createHash("sha256")
    .update(updatedSkill)
    .digest("hex");
  await writeFile(manifestPath, JSON.stringify(manifest));
  const { record } = await readSealedTask(root, created.id);
  assert.notEqual(record.skillRevision, manifest.files["SKILL.md"].sha256);
  assert.equal(record.state, "SEALED");
});

test("a broken canonical pin fails with a repair direction", async (t) => {
  const root = await fixture(t);
  const manifestPath = path.join(
    root,
    ".agents/skills/failure-gate-unified/PACKAGE-MANIFEST.json",
  );
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  manifest.files["SKILL.md"].sha256 = "0".repeat(64);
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
  const [first, second] = await Promise.all([
    provisionTask(root, provisionInput({ title: "First task" })),
    provisionTask(root, provisionInput({ title: "Second task" })),
  ]);
  assert.notEqual(first.id, second.id);
  await readSealedTask(root, first.id);
  await readSealedTask(root, second.id);
});

test("an interrupted reservation remains consumed after a fresh provisioning process", async (t) => {
  const root = await fixture(t);
  const reservedId = "123e4567-e89b-42d3-a456-426614174000";
  const recordsDir = path.join(root, "docs/validation/failure-gate/records");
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

test("provisioning and guards work across processes, while host dispatch refuses unsupported access", async (t) => {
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
  await assert.rejects(
    execFileAsync(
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
    ),
    (error) => {
      assert.match(error.stderr, /Host task dispatch BLOCKED/);
      assert.match(error.stderr, /no validation workload was started/);
      return true;
    },
  );
  await assert.rejects(readFile(path.join(root, "workload.sentinel")), { code: "ENOENT" });
  const localHarnessResult = await withTaskContext(
    root,
    id,
    "test-standard",
  );
  assert.equal(localHarnessResult.result.completionState, "PASS");
  assert.equal(localHarnessResult.result.fixtureOnly, true);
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
    "docs/validation/failure-gate/plans",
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
    "docs/validation/failure-gate/records",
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
    "docs/validation/failure-gate/records/history",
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
  const records = await readdir(path.join(root, "docs/validation/failure-gate/records"))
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

test("hostless exported dispatch refuses even with local flags and caller-supplied fake evidence", async (t) => {
  const root = await fixture(t);
  await installSentinel(root);
  const created = await provisionTask(root, provisionInput());
  const before = await readSealedTask(root, created.id);
  const beforeBytes = await readFile(before.recordPath, "utf8");
  const previous = { ...process.env };
  let fakeHostCalled = false;
  try {
    process.env.TASK_ID = created.id;
    process.env.TASK_PLAN_FILE = `.local/tasks/${created.id}.md`;
    process.env.FAILURE_GATE_FIXTURE = "1";
    process.env.FAILURE_GATE_HOST_ADMITTED = "true";
    const output = await runTaskTier(root, created.id, "test-standard", {
      host: { authorize: () => { fakeHostCalled = true; return true; } },
      fixtureOnly: true,
    });
    assert.equal(output.result.executed, false);
    assert.equal(output.result.completionState, "BLOCKED");
    assert.equal(output.result.outcome, "HOST_ADMISSION_UNAVAILABLE");
    assert.equal(fakeHostCalled, false);
    const evidence = JSON.parse(await readFile(output.evidencePath, "utf8"));
    assert.equal(evidence.executed, false);
    assert.equal(evidence.fixtureOnly, undefined);
    assert.equal(await readFile(before.recordPath, "utf8"), beforeBytes);
    await assertNoSentinel(root);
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
  const output = await withTaskContext(root, created.id, "test-standard");
  assert.equal(output.result.fixtureOnly, true);
  assert.equal(JSON.parse(await readFile(output.evidencePath, "utf8")).fixtureOnly, true);
  const current = await readSealedTask(root, created.id);
  assert.equal(current.record.runs[0].fixtureOnly, true);
  // A fixture result never makes the production route eligible.
  const previousId = process.env.TASK_ID;
  const previousPlan = process.env.TASK_PLAN_FILE;
  try {
    process.env.TASK_ID = created.id;
    process.env.TASK_PLAN_FILE = `.local/tasks/${created.id}.md`;
    assert.equal((await runTaskTier(root, created.id, "test-standard")).result.outcome, "HOST_ADMISSION_UNAVAILABLE");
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
  const historyPath = path.join(root, "docs/validation/failure-gate/records/history", created.id, "revision-1.json");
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
