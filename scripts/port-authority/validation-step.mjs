/**
 * STAGED integration for the existing authorized runner; NOT another runner.
 * This module describes steps but cannot dispatch them or grant approval.
 * No public validation alias, task ID, env token or reentry mechanism is added.
 */
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = fileURLToPath(new URL("../../", import.meta.url));
export const LEASE = path.join(ROOT, ".local/port-authority/validation.lock");
const ENGINE = path.join(ROOT, ".agents/skills/port-authority/scripts/validation-lock.mjs");
const PACKAGE = path.join(ROOT, ".agents/skills/port-authority");
const SHARED = new Map([
  ["workspace:libs", { cwd: ROOT, command: ["pnpm", "run", "typecheck:libs"] }],
  ["workspace:typecheck", { cwd: ROOT, command: ["pnpm", "run", "typecheck"] }],
  ["workspace:build", { cwd: ROOT, command: ["pnpm", "run", "build"] }],
  ["api:typecheck", { cwd: path.join(ROOT, "artifacts/api-server"), command: ["pnpm", "exec", "tsc", "-p", "tsconfig.json", "--noEmit"] }],
  ["web:typecheck", { cwd: path.join(ROOT, "artifacts/pipeyard-count"), command: ["pnpm", "exec", "tsc", "-p", "tsconfig.json", "--noEmit"] }],
  ["scripts:typecheck", { cwd: path.join(ROOT, "scripts"), command: ["pnpm", "exec", "tsc", "-p", "tsconfig.json", "--noEmit"] }],
  ["api:build", { cwd: path.join(ROOT, "artifacts/api-server"), command: [process.execPath, "build.mjs"] }],
  ["web:build", { cwd: path.join(ROOT, "artifacts/pipeyard-count"), command: ["pnpm", "exec", "vite", "build", "--config", "vite.config.ts"] }],
  ["api-spec:codegen", { cwd: path.join(ROOT, "lib/api-spec"), command: ["pnpm", "run", "codegen"] }],
]);
const INDEPENDENT = new Map([
  ["api:health", { cwd: ROOT, command: [process.execPath, "scripts/port-authority/api-health.mjs"], timeoutMs: 7000 }],
  ["ports:inventory", { cwd: ROOT, command: [process.execPath, path.join(PACKAGE, "scripts/free-ports.mjs"), "8080", "19299"], timeoutMs: 5000 }],
  ["runtime:regressions", { cwd: ROOT, command: [process.execPath, "--experimental-strip-types", "--test", "scripts/port-authority/tests/health.test.mjs", "scripts/port-authority/tests/runtime.test.mjs"], timeoutMs: 30000 }],
  ["package:regressions", { cwd: ROOT, command: [process.execPath, path.join(PACKAGE, "tests/hardening.test.mjs"), "--supervised"], timeoutMs: 210000 }],
]);
const QUEUE_MS = 10000, GRACE_MS = 3000, KILL_MS = 5000, SETTLE_MS = 4000;

export function validationStep(caller, remainingMs) {
  // An inherited remaining allowance, not a fresh budget for each inner step.
  if (!Number.isSafeInteger(remainingMs) || remainingMs < 1 || remainingMs > 600000) {
    throw new Error("A finite remaining parent allowance in 1..600000 ms is required.");
  }
  const independent = INDEPENDENT.get(caller);
  if (independent) {
    if (remainingMs < independent.timeoutMs) throw new Error("Remaining parent allowance cannot cover the independent step.");
    return { ...independent, command: [...independent.command], caller, sharedLease: null, requiresOuterSupervision: true };
  }
  const shared = SHARED.get(caller);
  if (!shared) throw new Error("Unknown runtime caller; arbitrary commands are not admitted.");
  const executionMs = remainingMs - QUEUE_MS - GRACE_MS - KILL_MS - SETTLE_MS;
  if (executionMs < 1) throw new Error("Remaining parent allowance cannot cover queue, execution and termination.");
  return {
    caller, cwd: shared.cwd,
    command: [process.execPath, ENGINE, "--", ...shared.command],
    sharedLease: LEASE,
    // Merge these settings without removing NODE_ENV/REPLIT production markers
    // or inherited context. The canonical engine must reject recursive entry.
    env: {
      VALIDATION_LOCK_FILE: LEASE,
      VALIDATION_LOCK_WAITERS_DIR: `${LEASE}.waiters`,
      VALIDATION_LOCK_TIMEOUT_MS: String(QUEUE_MS),
      VALIDATION_LOCK_MAX_HOLD_MS: String(executionMs),
      VALIDATION_LOCK_STOP_GRACE_MS: String(GRACE_MS),
      VALIDATION_LOCK_STOP_KILL_MS: String(KILL_MS),
    },
    timeoutMs: remainingMs, queueMs: QUEUE_MS, executionMs,
    stopGraceMs: GRACE_MS, stopVerificationMs: KILL_MS, settleReserveMs: SETTLE_MS,
    requiresOuterSupervision: true,
  };
}

export const sharedCallers = Object.freeze([...SHARED.keys()]);

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.error("BLOCKED: staged descriptors only; use the existing authorized validation route. No workload was dispatched.");
  process.exitCode = 2;
}
