import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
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
