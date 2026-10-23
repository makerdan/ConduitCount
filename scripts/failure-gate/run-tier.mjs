#!/usr/bin/env node
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GateError, readSealedTask, requireLocalTaskLocation } from "./core.mjs";
import { runBoundWorkload } from "./workload.mjs";
import {
  acquireTaskLock,
  assertSameRevision,
  blockedResult,
  checkTaskContext,
  persistResult,
} from "./runner-state.mjs";

// Compatibility mapping, not approval evidence. Historical seals are not
// silently migrated when the canonical pin changes.
export const localExecutionRevisions = Object.freeze([
  "1a2662cf30285873f21b8e994dad4a7559e989bc924bdb3665c8d2ac844b7b52",
]);

// The exported route and CLI have identical local guards, with no injection API.
export async function runTaskTier(root, id, tier) {
  const inspected = await readSealedTask(root, id);
  await requireLocalTaskLocation(root, id);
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
      result = checkTaskContext(root, id, tier, dispatch.record);
      if (!result && !localExecutionRevisions.includes(dispatch.record.skillRevision)) {
        result = blockedResult(
          "HISTORICAL_POLICY_BLOCKED",
          `Revision ${dispatch.record.skillRevision} retains its original governing rules, not the cooperative local execution policy. Use a supported authorized skill-revision amendment before dispatch under the new policy.`,
        );
      }
      if (!result) result = await runBoundWorkload(root, dispatch.record);
    }
    return {
      result,
      evidencePath: await persistResult(root, current.record, result, {
        updateRecord: result.cleanupConfirmed !== undefined,
      }),
    };
  } catch (error) {
    if (!error.evidencePath) {
      const result = blockedResult("LOCAL_ADMISSION_BLOCKED", error.message);
      await persistResult(root, inspected.record, result);
    }
    throw error;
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
  console.log(`Failure Gate execution ${result.completionState}: ${result.message}`);
  if (result.completionState !== "PASS") process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(`Failure Gate execution ${error.state ?? "BLOCKED"}: ${error.message}`);
    process.exitCode = 1;
  });
}
