// Production process supervision. No admission hooks, adapters or fixture flags.
// Scope: Linux process groups; not containment of hostile setsid descendants.
import { spawn } from "node:child_process";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

async function liveGroup(pgid) {
  if (!pgid) return false;
  const entries = await readdir("/proc");
  for (const pid of entries.filter((entry) => /^\d+$/.test(entry))) {
    const stat = await readFile(`/proc/${pid}/stat`, "utf8").catch((error) => {
      if (error.code === "ENOENT" || error.code === "ESRCH") return "";
      throw error;
    });
    const fields = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
    if (Number(fields[2]) === pgid && !["Z", "X"].includes(fields[0])) return true;
  }
  return false;
}

function signalGroup(pid, signal) {
  if (!pid) return;
  try { process.kill(-pid, signal); } catch (error) {
    if (error.code !== "ESRCH") throw error;
  }
}

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function runBoundWorkload(root, record) {
  const startedAt = new Date().toISOString();
  const startedMs = Date.now();
  const [command, ...args] = record.validation.command;
  let child;
  let timedOut = false;
  let interrupted;
  let timer;
  const handlers = new Map();
  let raw;
  try {
    raw = await new Promise((resolve) => {
      child = spawn(command, args, {
        cwd: root, detached: true, stdio: "inherit",
        env: {
          ...process.env, TASK_ID: record.id,
          TASK_PLAN_FILE: path.resolve(root, record.localPlanPath),
        },
      });
      // Record interruption and let the same bounded finalizer reap the tree.
      for (const signal of ["SIGTERM", "SIGINT"]) {
        const handler = () => {
          interrupted = signal;
          resolve({ code: null, signal });
        };
        handlers.set(signal, handler);
        process.on(signal, handler);
      }
      timer = setTimeout(() => {
        timedOut = true;
        resolve({ code: null });
      }, record.validation.timeoutMs);
      child.once("error", (error) => resolve({ error }));
      // Do not await stdio close: descendants may retain inherited descriptors.
      child.once("exit", (code, signal) => resolve({ code, signal }));
    });
    clearTimeout(timer);
    const descendants = await liveGroup(child.pid);
    signalGroup(child.pid, "SIGTERM");
    if (descendants) await delay(200);
    signalGroup(child.pid, "SIGKILL");
    // Wait a finite interval for live descendants, excluding unreapable zombies.
    for (let attempt = 0; attempt < 20 && await liveGroup(child.pid); attempt++) {
      await delay(50);
    }
    const cleanupFailed = await liveGroup(child.pid);
    // The direct child is ours to reap, even after a timeout or parent signal.
    if (child.pid && child.exitCode === null && child.signalCode === null) {
      await Promise.race([
        new Promise((resolve) => child.once("exit", resolve)),
        delay(500),
      ]);
    }
    let outcome, completionState, message;
    if (cleanupFailed) {
      outcome = "CLEANUP_INCOMPLETE"; completionState = "INCOMPLETE";
      message = "Process-group cleanup could not be confirmed; not a passing check.";
    } else if (timedOut) {
      outcome = "TIMED_OUT"; completionState = "FAIL";
      message = `Workload exceeded ${record.validation.timeoutMs}ms; process group terminated.`;
    } else if (raw.error) {
      outcome = "SPAWN_ERROR"; completionState = "BLOCKED";
      message = `Could not start the bound workload: ${raw.error.message}`;
    } else if (interrupted || raw.signal) {
      outcome = `SIGNAL_${interrupted ?? raw.signal}`; completionState = "INCOMPLETE";
      message = `Workload interrupted by ${interrupted ?? raw.signal}; not a passing check.`;
    } else if (descendants) {
      outcome = "DESCENDANTS_CLEANED"; completionState = "INCOMPLETE";
      message = "Workload parent exited leaving live descendants; cleaned up, not a passing check.";
    } else {
      outcome = raw.code === 0 ? "PASSED" : "FAILED";
      completionState = raw.code === 0 ? "PASS" : "FAIL";
      message = `Bound workload exited with code ${raw.code}.`;
    }
    return {
      startedAt, durationMs: Date.now() - startedMs,
      exitCode: raw.code ?? null, outcome, completionState, message,
      executed: !raw.error, cleanupConfirmed: !cleanupFailed,
    };
  } catch (error) {
    return {
      startedAt, durationMs: Date.now() - startedMs, exitCode: null,
      outcome: "SUPERVISION_ERROR", completionState: "INCOMPLETE",
      message: `Workload supervision could not be observed to completion: ${error.message}. Group termination attempted; cleanup is unverified.`,
      executed: Boolean(child?.pid), cleanupConfirmed: false,
    };
  } finally {
    clearTimeout(timer);
    // Even observation/I/O errors must not leave our known process group running.
    signalGroup(child?.pid, "SIGKILL");
    for (const [signal, handler] of handlers) process.removeListener(signal, handler);
  }
}
