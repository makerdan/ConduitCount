// Local coordination and evidence only, not native authorization authentication.
import { randomUUID } from "node:crypto";
import { mkdir, open, unlink } from "node:fs/promises";
import path from "node:path";
import { gateLockOwnerIdentity } from "./owner-identity.mjs";
import { atomicWrite, GateError, readSealedTask, requireLocalTaskLocation } from "./core.mjs";

export function blockedResult(outcome, message) {
  return {
    startedAt: new Date().toISOString(),
    durationMs: 0,
    exitCode: null,
    outcome,
    completionState: "BLOCKED",
    message,
    executed: false,
  };
}

export function assertSameRevision(expected, current) {
  if (
    expected.id !== current.id ||
    expected.revision !== current.revision ||
    expected.sealSha256 !== current.sealSha256
  ) {
    throw new GateError(
      `Stale sealed revision for ${expected.id}: expected revision ${expected.revision}, current revision ${current.revision}. Re-establish admission; no stale workload may start or overwrite the current record.`,
    );
  }
}

export async function acquireTaskLock(root, id) {
  // Validate identity before constructing the lock path.
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
    throw new GateError("A task lock requires a provisioned UUID.");
  }
  const lockDir = path.join(root, ".local/failure-gate/locks");
  await mkdir(lockDir, { recursive: true });
  const lockPath = path.join(lockDir, `${id}.lock`);
  let lock;
  try {
    lock = await open(lockPath, "wx", 0o600);
    await lock.writeFile(JSON.stringify({
      ...await gateLockOwnerIdentity(), taskId: id, startedAt: new Date().toISOString(),
    }));
    await lock.sync();
  } catch (error) {
    await lock?.close();
    // If creation succeeded but initialization failed, this is our lock.
    if (lock) await unlink(lockPath).catch(() => {});
    throw new GateError(
      `A validation run is already active or its lock needs owner repair: ${error.message}`,
    );
  }
  return async () => {
    await lock.close();
    await unlink(lockPath);
  };
}

export function checkTaskContext(root, id, tier, record) {
  const expectedPlan = path.resolve(root, record.localPlanPath);
  const suppliedPlan = process.env.TASK_PLAN_FILE
    ? path.resolve(root, process.env.TASK_PLAN_FILE)
    : null;
  if (process.env.TASK_ID !== id || suppliedPlan !== expectedPlan) {
    return blockedResult(
      "PLAN_CONTEXT_MISMATCH",
      `Task context must name TASK_ID=${id} and TASK_PLAN_FILE=${expectedPlan}; supplied TASK_ID=${process.env.TASK_ID ?? "missing"} and TASK_PLAN_FILE=${suppliedPlan ?? "missing"}.`,
    );
  }
  if (tier !== record.validation.tier) {
    return blockedResult(
      "WRONG_TIER_BLOCKED",
      `Task ${id} is bound to ${record.validation.tier}; requested ${tier}. Use the bound tier or a supported amendment.`,
    );
  }
  return null;
}

// Call with updateRecord only while holding the task's coordination lock.
// A stale completion may retain evidence, but cannot write over a newer record.
export async function persistResult(root, record, result, { updateRecord = false } = {}) {
  const { storageRoot } = await requireLocalTaskLocation(root, record.id);
  const evidenceDir = path.join(root, storageRoot, "evidence", record.id);
  await mkdir(evidenceDir, { recursive: true });
  const evidencePath = path.join(evidenceDir, `${Date.now()}-${randomUUID()}.json`);
  let current;
  let revisionError;
  if (updateRecord) {
    try {
      current = await readSealedTask(root, record.id);
      assertSameRevision(record, current.record);
    } catch (error) {
      revisionError = error;
    }
  }
  const observed = revisionError ? {
    ...result,
    workloadOutcome: result.outcome,
    outcome: "STALE_RESULT_BLOCKED",
    completionState: "INCOMPLETE",
    message: `Workload outcome ${result.outcome} cannot complete this task: ${revisionError.message}`,
  } : result;
  const evidence = {
    taskId: record.id,
    planRevision: record.revision,
    planPath: record.planPath,
    planSha256: record.planSha256,
    skillRevision: record.skillRevision,
    tier: record.validation.tier,
    workloadDefinition: record.validation.definition,
    command: record.validation.command,
    ...observed,
    finishedAt: new Date().toISOString(),
  };
  await atomicWrite(evidencePath, `${JSON.stringify(evidence, null, 2)}\n`);
  if (revisionError) {
    revisionError.evidencePath = evidencePath;
    revisionError.state = "INCOMPLETE";
    throw revisionError;
  }
  if (updateRecord) {
    const nextRecord = {
      ...current.record,
      latestCompletionState: result.completionState,
      runs: [
        ...(current.record.runs ?? []),
        {
          evidencePath: path.relative(root, evidencePath),
          revision: record.revision,
          completionState: result.completionState,
          tier: record.validation.tier,
          fixtureOnly: result.fixtureOnly === true,
        },
      ],
    };
    await atomicWrite(current.recordPath, `${JSON.stringify(nextRecord, null, 2)}\n`);
  }
  return evidencePath;
}
