// Maintenance fixtures only. Never imported by production dispatch.
import { runBoundWorkload } from "../workload.mjs";
import { mkdtemp, realpath } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { GateError, readSealedTask } from "../core.mjs";
import {
  acquireTaskLock,
  assertSameRevision,
  blockedResult,
  checkTaskContext,
  persistResult,
} from "../runner-state.mjs";

// Roots must be newly allocated here, in this process, not adopted from a
// caller's project path, local JSON, CLI option or environment variable.
const roots = new Set();
export async function createFixtureRoot() {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), "failure-gate-fixture-")));
  roots.add(root);
  return root;
}

async function requireFixtureRoot(root) {
  if (!roots.has(root) || await realpath(root) !== root) {
    throw new GateError("Fixture execution requires a newly allocated disposable fixture root; it is not production authorization.");
  }
}

export async function runFixtureTaskTier(root, id, tier, {
  afterInspection,
  beforeDispatch,
  beforePersist,
} = {}) {
  await requireFixtureRoot(root);
  const inspected = await readSealedTask(root, id);
  // Deterministic interleaving hooks exist only in this disposable harness.
  await afterInspection?.();
  let release;
  try {
    release = await acquireTaskLock(root, id);
  } catch (error) {
    const result = { ...blockedResult("SINGLE_FLIGHT_BLOCKED", error.message), fixtureOnly: true };
    return { result, evidencePath: await persistResult(root, inspected.record, result) };
  }
  try {
    const current = await readSealedTask(root, id);
    assertSameRevision(inspected.record, current.record);
    let result = checkTaskContext(root, id, tier, current.record);
    if (!result) {
      await beforeDispatch?.();
      // No asynchronous callback between this final check and spawn.
      await requireFixtureRoot(root);
      const dispatch = await readSealedTask(root, id);
      assertSameRevision(current.record, dispatch.record);
      result = checkTaskContext(root, id, tier, dispatch.record);
      if (!result) result = await runBoundWorkload(root, dispatch.record);
    }
    result = { ...result, fixtureOnly: true };
    await beforePersist?.();
    const evidencePath = await persistResult(root, current.record, result, { updateRecord: true });
    return { result, evidencePath };
  } finally {
    await release();
  }
}
