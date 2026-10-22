#!/usr/bin/env node
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, open, unlink } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  atomicWrite,
  GateError,
  readSealedTask,
  stateRoot,
} from "./core.mjs";

function parseArgs(args) {
  if (args.length !== 3 || args[1] !== "--tier") {
    throw new GateError(
      "Usage: node scripts/failure-gate/run-tier.mjs <task-id> --tier <registered-tier>",
    );
  }
  return { id: args[0], tier: args[2] };
}

async function persistResult(root, recordPath, record, result, updateRecord = true) {
  const evidenceDir = path.join(root, stateRoot, "evidence", record.id);
  await mkdir(evidenceDir, { recursive: true });
  const evidencePath = path.join(
    evidenceDir,
    `${Date.now()}-${randomUUID()}.json`,
  );
  const evidence = {
    taskId: record.id,
    planRevision: record.revision,
    planPath: record.planPath,
    planSha256: record.planSha256,
    skillRevision: record.skillRevision,
    tier: record.validation.tier,
    workloadDefinition: record.validation.definition,
    command: record.validation.command,
    startedAt: result.startedAt,
    finishedAt: new Date().toISOString(),
    durationMs: result.durationMs,
    exitCode: result.exitCode,
    outcome: result.outcome,
    completionState: result.completionState,
    message: result.message,
    executed: result.executed,
  };
  await atomicWrite(evidencePath, `${JSON.stringify(evidence, null, 2)}\n`);
  if (updateRecord) {
    const nextRecord = {
      ...record,
      latestCompletionState: result.completionState,
      runs: [
        ...(record.runs ?? []),
        {
          evidencePath: path.relative(root, evidencePath),
        revision: record.revision,
          completionState: result.completionState,
          tier: record.validation.tier,
        },
      ],
    };
    await atomicWrite(recordPath, `${JSON.stringify(nextRecord, null, 2)}\n`);
  }
  return evidencePath;
}

function runCommand(root, record) {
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
        ...result,
      });
    };
    const timer = setTimeout(() => {
      timedOut = true;
      try {
        process.kill(-child.pid, "SIGTERM");
      } catch {}
      setTimeout(() => {
        try {
          process.kill(-child.pid, "SIGKILL");
        } catch {}
      }, 2000).unref();
    }, record.validation.timeoutMs);
    child.once("error", (error) =>
      finish({
        exitCode: null,
        outcome: "ERROR",
        completionState: "BLOCKED",
        message: `Could not start the registered workload: ${error.message}`,
      }),
    );
    child.once("close", (code, signal) => {
      if (timedOut) {
        finish({
          exitCode: code,
          outcome: "TIMED_OUT",
          completionState: "FAIL",
          message: `Bounded workload exceeded ${record.validation.timeoutMs}ms and was terminated.`,
        });
      } else if (signal) {
        finish({
          exitCode: code,
          outcome: `SIGNAL_${signal}`,
          completionState: "INCOMPLETE",
          message: `Workload was interrupted by ${signal}; it is not a passing check.`,
        });
      } else {
        finish({
          exitCode: code,
          outcome: code === 0 ? "PASSED" : "FAILED",
          completionState: code === 0 ? "PASS" : "FAIL",
          message:
            code === 0
              ? "The bound workload exited successfully."
              : `The bound workload exited with code ${code}; classify failures against the exact baseline catalog before closure.`,
        });
      }
    });
  });
}

export async function runTaskTier(root, id, tier) {
  const { record, recordPath } = await readSealedTask(root, id);
  const lockDir = path.join(root, ".local/failure-gate/locks");
  await mkdir(lockDir, { recursive: true });
  const lockPath = path.join(lockDir, `${id}.lock`);
  let lock;
  try {
    lock = await open(lockPath, "wx", 0o600);
    await lock.writeFile(
      JSON.stringify({ pid: process.pid, taskId: id, startedAt: new Date().toISOString() }),
    );
    await lock.sync();
  } catch (error) {
    const result = {
      startedAt: new Date().toISOString(),
      durationMs: 0,
      exitCode: null,
      outcome: "SINGLE_FLIGHT_BLOCKED",
      completionState: "BLOCKED",
      message: `A validation run is already active or its lock needs owner repair: ${error.message}`,
      executed: false,
    };
    const evidencePath = await persistResult(
      root,
      recordPath,
      record,
      result,
      false,
    );
    return { result, evidencePath };
  }
  try {
    const expectedPlan = path.resolve(root, record.localPlanPath);
    const suppliedPlan = process.env.TASK_PLAN_FILE
      ? path.resolve(root, process.env.TASK_PLAN_FILE)
      : null;
    if (process.env.TASK_ID !== id || suppliedPlan !== expectedPlan) {
      const result = {
        startedAt: new Date().toISOString(),
        durationMs: 0,
        exitCode: null,
        outcome: "PLAN_CONTEXT_MISMATCH",
        completionState: "BLOCKED",
        message: `Task context must name TASK_ID=${id} and TASK_PLAN_FILE=${expectedPlan}; supplied TASK_ID=${process.env.TASK_ID ?? "missing"} and TASK_PLAN_FILE=${suppliedPlan ?? "missing"}.`,
        executed: false,
      };
      const evidencePath = await persistResult(root, recordPath, record, result);
      return { result, evidencePath };
    }
    if (tier !== record.validation.tier) {
      const result = {
        startedAt: new Date().toISOString(),
        durationMs: 0,
        exitCode: null,
        outcome: "WRONG_TIER_BLOCKED",
        completionState: "BLOCKED",
        message: `Task ${id} is bound to ${record.validation.tier}; requested ${tier}. Use the bound tier or a supported amendment.`,
        executed: false,
      };
      const evidencePath = await persistResult(root, recordPath, record, result);
      return { result, evidencePath };
    }
    const result = await runCommand(root, record);
    const evidencePath = await persistResult(root, recordPath, record, result);
    return { result, evidencePath };
  } finally {
    await lock?.close();
    await unlink(lockPath).catch(() => {});
  }
}

async function main() {
  const { id, tier } = parseArgs(process.argv.slice(2));
  const root = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    "../..",
  );
  await readSealedTask(root, id);
  const expectedPlan = path.resolve(root, `.local/tasks/${id}.md`);
  const suppliedPlan = process.env.TASK_PLAN_FILE
    ? path.resolve(root, process.env.TASK_PLAN_FILE)
    : null;
  if (process.env.TASK_ID !== id || suppliedPlan !== expectedPlan) {
    throw new GateError(
      `Task context mismatch: expected TASK_ID=${id} and TASK_PLAN_FILE=${expectedPlan}; supplied TASK_ID=${process.env.TASK_ID ?? "missing"} and TASK_PLAN_FILE=${suppliedPlan ?? "missing"}.`,
    );
  }
  throw new GateError(
    `Host task dispatch BLOCKED for ${id}: no verified host interface is available to confirm the current task lifecycle, authorization, native revision, or association. The local sealed-plan checks do not provide that evidence; no validation workload was started.`,
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(`Failure Gate execution ${error.state ?? "BLOCKED"}: ${error.message}`);
    process.exitCode = 1;
  });
}
