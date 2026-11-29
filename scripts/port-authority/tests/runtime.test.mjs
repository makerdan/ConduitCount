import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { spawnSync } from "node:child_process";
import { classifyRuntimeEnvironment } from "../../../.agents/skills/port-authority/scripts/runtime-environment.mjs";
import { probeApiHealth } from "../api-health.mjs";
import { runtimePort as apiPort } from "../../../artifacts/api-server/src/lib/runtimePort.ts";
import { runtimePort as webPort } from "../../../artifacts/pipeyard-count/runtimePort.ts";
import { LEASE, ROOT, sharedCallers, validationStep } from "../validation-step.mjs";

// Cooperative static caller audit, not shell analysis or arbitrary write detection.
// Compare ALL scripts in these audited manifests, not just build-like names.
// New/renamed/deleted aliases and changed commands require an explicit review.
// Descriptors remain STAGED: this test never dispatches them or activates leases.
// null means outside this finite descriptor inventory, NOT proven read-only.
const reviewedScripts = {
  "package.json": {
    preinstall: ["sh -c 'rm -f package-lock.json yarn.lock; case \"$npm_config_user_agent\" in pnpm/*) ;; *) echo \"Use pnpm instead\" >&2; exit 1 ;; esac'", null],
    build: ["pnpm run typecheck && pnpm -r --if-present run build", "workspace:build"],
    "validate:count-entry": ["pnpm run failure-gate:maintenance-check && node scripts/failure-gate/count-entry-workload.mjs", "workspace:build"],
    "failure-gate:maintenance-check": ["node --test scripts/failure-gate/*.test.mjs", null],
    "failure-gate:recover": ["node scripts/failure-gate/run-tier.mjs recover", null],
    "test:db-schema-push": ["node --test lib/db/scripts/schema-push.test.mjs", null],
    "typecheck:libs": ["tsc --build", "workspace:libs"],
    typecheck: ['pnpm run typecheck:libs && pnpm -r --filter "./artifacts/**" --filter "./scripts" --if-present run typecheck', "workspace:typecheck"],
    "failure-gate:test": ["node --test .agents/scripts/failure-gate-policy.test.mjs", null],
    "skills:audit": ["node .agents/scripts/audit-canonical-skills.mjs", null],
    "skills:audit:test": ["node --test .agents/scripts/audit-canonical-skills.test.mjs", null],
    "runtime:ports": ["node .agents/skills/port-authority/scripts/free-ports.mjs 8080 19299", "ports:inventory"],
    "runtime:health": ["node scripts/port-authority/api-health.mjs", "api:health"],
  },
  "artifacts/api-server/package.json": {
    // Persistent dev includes the finite conflicting build phase; not a lease
    // around the persistent service. start itself is outside the finite audit.
    dev: ["export NODE_ENV=development && pnpm run build && pnpm run start", "api:build"],
    build: ["node ./build.mjs", "api:build"],
    start: ["node --enable-source-maps ./dist/index.mjs", null],
    test: ["node --experimental-strip-types --test test/*.test.mjs && tsx --test src/routes/pipeyard.test.ts src/routes/pipeyardInvitations.test.ts src/routes/pipeyardCountTotals.test.ts src/routes/__tests__/pipeyard-admin-defaults.test.ts src/routes/__tests__/workspace-authorization.test.ts ../../artifacts/pipeyard-count/src/lib/catalog-import.test.ts", null],
    typecheck: ["tsc -p tsconfig.json --noEmit", "api:typecheck"],
  },
  "artifacts/pipeyard-count/package.json": {
    dev: ["vite --config vite.config.ts --host 0.0.0.0", null],
    build: ["vite build --config vite.config.ts", "web:build"],
    serve: ["vite preview --config vite.config.ts --host 0.0.0.0", null],
    typecheck: ["tsc -p tsconfig.json --noEmit", "web:typecheck"],
    "test:branding": ["node --test tests/branding.test.mjs", null],
    "test:catalog-ui": ["node --test tests/catalog-card.test.mjs", null],
    "test:photo-pile": ["node --test tests/photo-pile-counter.test.mjs", null],
    "test:hosted-account-controls": ["node --test tests/hosted-clerk-profile.test.mjs", null],
    "test:supplied-catalog": ["node --experimental-strip-types --test tests/supplied-catalog.test.mjs", null],
  },
  "lib/api-spec/package.json": {
    codegen: ["orval --config ./orval.config.ts && pnpm -w run typecheck:libs", "api-spec:codegen"],
  },
  "scripts/package.json": {
    hello: ["tsx ./src/hello.ts", null],
    typecheck: ["tsc -p tsconfig.json --noEmit", "scripts:typecheck"],
    "ports:inventory": ["node ../.agents/skills/port-authority/scripts/free-ports.mjs 8080 19299", "ports:inventory"],
    "health:api": ["node ./port-authority/api-health.mjs", "api:health"],
  },
};
const reviewedConflicting = [
  "workspace:libs", "workspace:typecheck", "workspace:build", "api:typecheck",
  "web:typecheck", "scripts:typecheck", "api:build", "web:build", "api-spec:codegen",
];
const reviewedIndependent = ["ports:inventory", "api:health"];

function assertReviewedScriptInventory(root) {
  const seen = new Set();
  for (const [file, reviewed] of Object.entries(reviewedScripts)) {
    const { scripts } = JSON.parse(readFileSync(path.join(root, file), "utf8"));
    const expected = Object.fromEntries(Object.entries(reviewed).map(([alias, [command]]) => [alias, command]));
    assert.deepEqual(scripts, expected, `Package-script inventory drift: ${file}; review commands and caller classifications`);
    for (const [, caller] of Object.values(reviewed)) {
      if (caller === null) continue;
      const shared = reviewedConflicting.includes(caller);
      assert(shared || reviewedIndependent.includes(caller), `Unreviewed caller classification: ${caller}`);
      const step = validationStep(caller, 600000);
      assert.equal(step.sharedLease, shared ? LEASE : null, `Lease classification drift: ${caller}`);
      assert.equal(step.command.some(value => value.endsWith("/validation-lock.mjs")), shared);
      seen.add(caller);
    }
  }
  assert.deepEqual([...seen].sort(), [...reviewedConflicting, ...reviewedIndependent].sort());
  assert.deepEqual([...sharedCallers].sort(), [...reviewedConflicting].sort(), "Staged conflicting descriptor inventory drift");
}

function assertInventoryDriftDetected(root, file) {
  assert.throws(
    () => assertReviewedScriptInventory(root),
    error => error.code === "ERR_ASSERTION" &&
      error.message.startsWith(`Package-script inventory drift: ${file}; review commands and caller classifications`),
    `Expected package-script drift to be detected in ${file}`,
  );
}

function withInventoryFixture(run) {
  // Only private synthetic manifests are written; no aliases are executed.
  const root = mkdtempSync(path.join(tmpdir(), "caller-inventory-"));
  try {
    for (const [file, reviewed] of Object.entries(reviewedScripts)) {
      mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
      writeFileSync(path.join(root, file), JSON.stringify({
        scripts: Object.fromEntries(Object.entries(reviewed).map(([alias, [command]]) => [alias, command])),
      }));
    }
    run(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test("package-script inventory matches reviewed conflicting and read-only independent callers (static, staged only)", () => {
  assertReviewedScriptInventory(ROOT);
  withInventoryFixture(root => assertReviewedScriptInventory(root));
});

test("private manifests with unknown build/typecheck/codegen aliases fail the same inventory assertion", () => {
  for (const file of Object.keys(reviewedScripts)) {
    for (const [alias, command] of [
      ["build:extra", "vite build"], ["typecheck:extra", "tsc --build"],
      ["codegen:extra", "orval --config ./orval.config.ts"],
      ["innocent-name", "pnpm run build"],
    ]) {
      withInventoryFixture(root => {
        assertReviewedScriptInventory(root);
        const target = path.join(root, file);
        const manifest = JSON.parse(readFileSync(target, "utf8"));
        manifest.scripts[alias] = command;
        writeFileSync(target, JSON.stringify(manifest));
        assertInventoryDriftDetected(root, file);
      });
    }
  }
});

test("mutating an audited command, including a read-only alias becoming a writer, fails inventory review", () => {
  for (const [file, alias, command] of [
    ["package.json", "build", "pnpm -r run build"],
    ["package.json", "failure-gate:recover", "node scripts/failure-gate/run-tier.mjs recover --unsafe"],
    ["artifacts/api-server/package.json", "typecheck", "tsc --build"],
    ["lib/api-spec/package.json", "codegen", "orval --config other.config.ts"],
    ["scripts/package.json", "health:api", "pnpm run typecheck"],
  ]) {
    withInventoryFixture(root => {
      assertReviewedScriptInventory(root);
      const target = path.join(root, file);
      const manifest = JSON.parse(readFileSync(target, "utf8"));
      manifest.scripts[alias] = command;
      writeFileSync(target, JSON.stringify(manifest));
      assertInventoryDriftDetected(root, file);
    });
  }
});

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
