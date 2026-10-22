// Maintenance fixtures only. Never imported by production dispatch.
import { spawn } from "node:child_process";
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

function runFixtureCommand(root, record) {
  return new Promise((resolve) => {
    const [command, ...args] = record.validation.command;
    const startedAt = new Date().toISOString();
    const startedMs = Date.now();
    let finished = false;
    let timedOut = false;
    const child = spawn(command, args, {
      cwd: root,
      detached: true,
      env: {
        ...process.env,
        TASK_ID: record.id,
        TASK_PLAN_FILE: path.resolve(root, record.localPlanPath),
      },
      stdio: "inherit",
    });
    const finish = (result) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      resolve({
        startedAt,
        durationMs: Date.now() - startedMs,
        executed: true,
        fixtureOnly: true,
        ...result,
      });
    };
    const timer = setTimeout(() => {
      timedOut = true;
      try { process.kill(-child.pid, "SIGTERM"); } catch {}
      setTimeout(() => {
        try { process.kill(-child.pid, "SIGKILL"); } catch {}
      }, 2000).unref();
    }, record.validation.timeoutMs);
    child.once("error", (error) => finish({
      exitCode: null,
      outcome: "ERROR",
      completionState: "BLOCKED",
      message: `Could not start the fixture workload: ${error.message}`,
    }));
    child.once("close", (code, signal) => {
      if (timedOut) {
        finish({
          exitCode: code,
          outcome: "TIMED_OUT",
          completionState: "FAIL",
          message: `Bounded fixture workload exceeded ${record.validation.timeoutMs}ms and was terminated.`,
        });
      } else if (signal) {
        finish({
          exitCode: code,
          outcome: `SIGNAL_${signal}`,
          completionState: "INCOMPLETE",
          message: `Fixture interrupted by ${signal}; not a passing check.`,
        });
      } else {
        finish({
          exitCode: code,
          outcome: code === 0 ? "PASSED" : "FAILED",
          completionState: code === 0 ? "PASS" : "FAIL",
          message: `Disposable fixture exited with code ${code}; not host enforcement or a live tier result.`,
        });
      }
    });
  });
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
      if (!result) result = await runFixtureCommand(root, dispatch.record);
    }
    result = { ...result, fixtureOnly: true };
    await beforePersist?.();
    const evidencePath = await persistResult(root, current.record, result, { updateRecord: true });
    return { result, evidencePath };
  } finally {
    await release();
  }
}
