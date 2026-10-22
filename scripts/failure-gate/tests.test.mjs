import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFile,
  mkdtemp,
  mkdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import {
  amendTask,
  provisionTask,
  readContract,
  readSealedTask,
} from "./core.mjs";
import { runTaskTier } from "./run-tier.mjs";

const projectRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);
const execFileAsync = promisify(execFile);

async function fixture(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), "failure-gate-test-"));
  const requiredFiles = [
    ".agents/skills/failure-gate-unified/SKILL.md",
    ".agents/skills/failure-gate-unified/PACKAGE-MANIFEST.json",
    "docs/validation/tiers.json",
    "docs/validation/failure-baseline.json",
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

function provisionInput(overrides = {}) {
  return {
    title: "Test a task gate",
    objective: "Verify the project task gate works.",
    scope: "Only the isolated fixture.",
    done: "The bounded gate workload records its outcome.",
    tier: "test-standard",
    why: "The full workspace typecheck is the registered standard workload.",
    baselineDeclarations: ["none-known"],
    ...overrides,
  };
}

async function withTaskContext(root, id, tier, overrides = {}) {
  const previousTaskId = process.env.TASK_ID;
  const previousPlan = process.env.TASK_PLAN_FILE;
  process.env.TASK_ID = overrides.taskId ?? id;
  process.env.TASK_PLAN_FILE =
    overrides.planFile ?? `.local/tasks/${id}.md`;
  try {
    return await runTaskTier(root, id, tier);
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
    "process.exit(0)",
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
  const localHarnessResult = await withTaskContext(
    root,
    id,
    "test-standard",
  );
  assert.equal(localHarnessResult.result.completionState, "PASS");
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

test("missing local plan copies are recovered only from the sealed revision", async (t) => {
  const root = await fixture(t);
  const created = await provisionTask(root, provisionInput());
  const localPath = path.join(root, ".local/tasks", `${created.id}.md`);
  const original = await readFile(localPath, "utf8");
  await rm(localPath);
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
