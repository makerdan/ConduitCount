#!/usr/bin/env node
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GateError, readSealedTask, requireLocalTaskLocation } from "./core.mjs";
import { runBoundWorkload } from "./workload.mjs";
import { recoverGateLock } from "./recover-lock.mjs";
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
  "93b7acdb815b3a486751ee9999db60e0b50204982ba2ebcee0af24f793b9f525",
  "245b83ec2337539cf64a702f29c79886f70c60431910172090e7be94007f995f",
  "5ea3dd706f5b8ab94ab7d9a2ce95365ed678d8acccb7f64cc7b78e178bd0323b",
  "97685ec9ff0d9767436b850244e4c6cc2bfcaf07f9c1459a429acc65aca349dd",
  "1a2662cf30285873f21b8e994dad4a7559e989bc924bdb3665c8d2ac844b7b52",
]);

// The exported route and CLI have identical local guards, with no injection API.
export async function runTaskTier(root, id, tier) {
  await requireLocalTaskLocation(root, id);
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
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
  if (args[0] === "recover") {
    const options = {};
    for (let i = 1; i < args.length; i += 2) {
      const key = args[i] === "--lock" ? "lock" : args[i] === "--reason" ? "reason" : null;
      if (!key || options[key] !== undefined || !args[i + 1] || args[i + 1].startsWith("--")) {
        throw new GateError("Usage: run-tier.mjs recover --lock <exact task lock> --reason <text>");
      }
      options[key] = args[i + 1];
    }
    const recovered = await recoverGateLock(root, options);
    console.log(`Gate lock recovered to ${recovered.directory}. No task result changed; rerun the bound tier in full.`);
    return;
  }
  if (args.length !== 3 || args[1] !== "--tier") {
    throw new GateError(
      "Usage: node scripts/failure-gate/run-tier.mjs <task-id> --tier <registered-tier>",
    );
  }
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
