#!/usr/bin/env node
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GateError, readSealedTask } from "./core.mjs";
import {
  acquireTaskLock,
  assertSameRevision,
  blockedResult,
  checkTaskContext,
  persistResult,
} from "./runner-state.mjs";

// The exported route and CLI have exactly the same admission. There is no
// injected adapter, environment override, local receipt, or fixture flag.
// No production workload primitive is reachable until a genuine supported
// host interface is implemented and reviewed in separately authorized work.
export async function runTaskTier(root, id, tier) {
  const inspected = await readSealedTask(root, id);
  let release;
  try {
    release = await acquireTaskLock(root, id);
  } catch (error) {
    const result = blockedResult("SINGLE_FLIGHT_BLOCKED", error.message);
    return { result, evidencePath: await persistResult(root, inspected.record, result) };
  }
  try {
    const current = await readSealedTask(root, id);
    assertSameRevision(inspected.record, current.record);
    let result = checkTaskContext(root, id, tier, current.record);
    if (!result) {
      // Re-establish local admission immediately at the dispatch boundary.
      const dispatch = await readSealedTask(root, id);
      assertSameRevision(current.record, dispatch.record);
      result = blockedResult(
        "HOST_ADMISSION_UNAVAILABLE",
        `Host task dispatch BLOCKED for ${id}: no verified host interface is available to confirm the current task lifecycle, authorization, native revision, or association. The local sealed-plan checks do not provide that evidence; no validation workload was started.`,
      );
    }
    // Admission denial is evidence, not a new task completion or tier result.
    return { result, evidencePath: await persistResult(root, current.record, result) };
  } finally {
    await release();
  }
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length !== 3 || args[1] !== "--tier") {
    throw new GateError(
      "Usage: node scripts/failure-gate/run-tier.mjs <task-id> --tier <registered-tier>",
    );
  }
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
  const { result } = await runTaskTier(root, args[0], args[2]);
  throw new GateError(result.message);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(`Failure Gate execution ${error.state ?? "BLOCKED"}: ${error.message}`);
    process.exitCode = 1;
  });
}
