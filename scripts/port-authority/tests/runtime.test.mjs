import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { spawnSync } from "node:child_process";
import { classifyRuntimeEnvironment } from "../../../.agents/skills/port-authority/scripts/runtime-environment.mjs";
import { probeApiHealth } from "../api-health.mjs";
import { runtimePort as apiPort } from "../../../artifacts/api-server/src/lib/runtimePort.ts";
import { runtimePort as webPort } from "../../../artifacts/pipeyard-count/runtimePort.ts";
import { LEASE, ROOT, sharedCallers, validationStep } from "../validation-step.mjs";

test("API and Vite reject missing, fractional, infinite and out-of-range bind ports", () => {
  for (const parse of [apiPort, webPort]) {
    for (const value of [undefined, "", "0", "-1", "65536", "Infinity", "NaN", "1.5",
      " 8080", "8080 ", "+8080", "0x1F90", "1e4", "999999999999999999999999"]) {
      assert.throws(() => parse(value), /PORT/);
    }
    for (const value of ["1", "8080", "19299", "65535"]) assert.equal(parse(value), Number(value));
  }
});

test("managed bind and preview routing stay exact without custom proxy or fallback", () => {
  const api = readFileSync(new URL("../../../artifacts/api-server/src/index.ts", import.meta.url), "utf8");
  const vite = readFileSync(new URL("../../../artifacts/pipeyard-count/vite.config.ts", import.meta.url), "utf8");
  assert.match(api, /runtimePort\(process\.env\["PORT"\]\)/);
  assert.match(api, /app\.listen\(\{ port, host: "0\.0\.0\.0" \}/);
  assert.match(vite, /server:\s*\{\s*port,\s*strictPort: true/);
  assert.match(vite, /preview:\s*\{\s*port,\s*strictPort: true/);
  assert(!vite.includes("proxy:"));
});

test("all staged output-conflicting caller descriptors resolve one exact canonical lease", () => {
  assert(sharedCallers.includes("workspace:build"));
  assert(sharedCallers.includes("workspace:typecheck"));
  assert(sharedCallers.includes("workspace:libs"));
  for (const caller of ["api:typecheck", "web:typecheck", "scripts:typecheck"]) {
    assert(sharedCallers.includes(caller), "noEmit still writes incremental state shared with the workspace typecheck");
  }
  assert(sharedCallers.includes("api:build"));
  assert(sharedCallers.includes("web:build"));
  assert(sharedCallers.includes("api-spec:codegen"));
  for (const caller of sharedCallers) {
    const step = validationStep(caller, 120000);
    assert.equal(step.sharedLease, LEASE);
    assert.equal(step.env.VALIDATION_LOCK_FILE, LEASE);
    assert.equal(step.command[1], `${ROOT}.agents/skills/port-authority/scripts/validation-lock.mjs`);
    assert.equal(step.command[2], "--");
    assert.equal(step.command.filter(value => value.endsWith("/validation-lock.mjs")).length, 1);
    assert.equal(step.requiresOuterSupervision, true);
    assert(!step.command.includes("--advanced"));
    assert(!step.command.includes("--resource"));
    assert(!step.command.includes("--priority"));
    assert(!Object.keys(step.env).some(key => key.startsWith("VALIDATION_LOCK_CONTEXT_")));
    assert(!Object.hasOwn(step.env, "REPLIT_ENVIRONMENT"), "never clear the production marker");
  }
});

test("independent health, inventory and private fixture steps are not globally serialized", () => {
  for (const caller of ["api:health", "ports:inventory", "runtime:regressions", "package:regressions"]) {
    const step = validationStep(caller, 600000);
    assert.equal(step.sharedLease, null);
    assert(!step.command.some(value => value.endsWith("/validation-lock.mjs")));
    assert.equal(step.requiresOuterSupervision, true);
  }
});

test("remaining parent allowance covers separate queue, execution and verified termination", () => {
  const a = validationStep("workspace:build", 600000);
  const b = validationStep("workspace:build", 90000);
  assert(b.executionMs < a.executionMs, "an inner step cannot reset the parent budget");
  assert.equal(b.executionMs + b.queueMs + b.stopGraceMs + b.stopVerificationMs + b.settleReserveMs, b.timeoutMs);
  assert.equal(b.env.VALIDATION_LOCK_TIMEOUT_MS, "10000");
  assert.equal(b.env.VALIDATION_LOCK_MAX_HOLD_MS, String(b.executionMs));
  for (const invalid of [undefined, 0, -1, 1.5, Infinity, 600001, "120000"]) {
    assert.throws(() => validationStep("workspace:build", invalid), /finite remaining/);
  }
  assert.throws(() => validationStep("workspace:build", 22000), /queue, execution and termination/);
  assert.throws(() => validationStep("package:regressions", 209999), /independent step/);
  assert.throws(() => validationStep("arbitrary-command", 120000), /Unknown runtime caller/);
});

test("host observation separates real production denial from fixture success and activation", { timeout: 15000 }, async () => {
  // Only read-only inventory/health and a confirmed production-denied command.
  // Unmarked hosts do not authorize live cutover or a successful activation claim.
  const admission = await classifyRuntimeEnvironment(process.env);
  const inventory = spawnSync(process.execPath, [
    `${ROOT}.agents/skills/port-authority/scripts/free-ports.mjs`, "8080", "19299",
  ], { cwd: ROOT, encoding: "utf8", timeout: 5000, maxBuffer: 262144 });
  let health;
  try { health = { rawExit: 0, result: await probeApiHealth() }; }
  catch (error) { health = { rawExit: 1, code: error.code, reason: error.message }; }
  let leaseAdmission = { executed: false, reason: "Live caller cutover remains staged; no host work authorized by this observation." };
  if (!admission.allowed) {
    const denied = spawnSync(process.execPath, [
      `${ROOT}.agents/skills/port-authority/scripts/validation-lock.mjs`,
      "--", process.execPath, "-e", "console.log('UNAUTHORIZED_HOST_DISPATCH')",
    ], { cwd: ROOT, encoding: "utf8", timeout: 5000, maxBuffer: 262144,
      env: { ...process.env, VALIDATION_LOCK_FILE: LEASE,
        VALIDATION_LOCK_TIMEOUT_MS: "1000", VALIDATION_LOCK_MAX_HOLD_MS: "1000" } });
    leaseAdmission = { executed: true, rawExit: denied.status, signal: denied.signal,
      error: denied.error?.message ?? null, stdout: denied.stdout, stderr: denied.stderr };
    assert.ifError(denied.error);
    assert.equal(denied.status, 2, denied.stdout + denied.stderr);
    assert(!denied.stdout.includes("UNAUTHORIZED_HOST_DISPATCH"));
    assert.equal(inventory.status, 2, inventory.stdout + inventory.stderr);
  }
  console.log(JSON.stringify({
    kind: "port-authority-host-observation", taskId: process.env.TASK_ID ?? null,
    admission, inventory: { rawExit: inventory.status, signal: inventory.signal,
      error: inventory.error?.message ?? null, stdout: inventory.stdout, stderr: inventory.stderr },
    health, leaseAdmission, activation: "BLOCKED", coreVerified: false,
    reason: !admission.allowed ? admission.reason :
      "Coordinated caller cutover and detached-work outer containment are not verified.",
  }));
  // This test proves honest negative reporting, not successful host acceptance.
  assert.ifError(inventory.error);
});
