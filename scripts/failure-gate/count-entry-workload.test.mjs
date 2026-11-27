import assert from "node:assert/strict";
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile, chmod } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { provisionTask } from "./core.mjs";
import { discoverSuites, requiredSuites, portAuthoritySuites, portAuthorityPackage } from "./count-entry-workload.mjs";

const project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

async function fixture(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), "count-workload-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const files = [
    ".agents/skills/failure-gate-unified/SKILL.md",
    ".agents/skills/failure-gate-unified/PACKAGE-MANIFEST.json",
    ".agents/skills/failure-gate-unified/references/gate-maintenance.md",
    ".agents/skills/failure-gate-unified/references/planning-and-publication.md",
    ".agents/skills/failure-gate-unified/references/resumable-validation.md",
    "docs/validation/failure-gate/contract-pin.json",
    ".agents/skills/regression-guard/SKILL.md",
    ".agents/skills/regression-guard/PACKAGE-MANIFEST.json",
    ".agents/skills/regression-guard/reference/enforcement-contract.md",
    ".agents/skills/regression-guard/reference/delivery-handoff.md",
    "docs/validation/regression-guard/cutover.json",
    "docs/validation/failure-baseline.json",
    "docs/validation/tiers.json",
    ...["core", "contracts", "new-plan", "amend-plan", "guard-plan", "run-tier",
      "runner-state", "owner-identity", "task-lock", "recover-lock", "workload", "regression-guard", "count-entry-workload"]
      .map((name) => `scripts/failure-gate/${name}.mjs`),
  ];
  for (const file of files) {
    await mkdir(path.dirname(path.join(root, file)), { recursive: true });
    await copyFile(path.join(project, file), path.join(root, file));
  }
  for (const file of [...requiredSuites, ...portAuthoritySuites, portAuthorityPackage,
    ".agents/skills/port-authority/tests/core.test.mjs"]) {
    await mkdir(path.dirname(path.join(root, file)), { recursive: true });
    await writeFile(path.join(root, file), "import test from 'node:test'; test('fixture anchor', () => {});\n");
  }
  // Disposable build/package-manager substitute only. Production runner and
  // workload are unmodified; no project runner injection or environment bypass.
  const bin = path.join(root, "bin");
  await mkdir(bin);
  await writeFile(path.join(bin, "pnpm"), `#!${process.execPath}
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const args = process.argv.slice(2);
fs.appendFileSync('steps.txt', args.join(' ') + '\\n');
if (args.join(' ') === 'run validate:count-entry') {
  const result = spawnSync(process.execPath, ['scripts/failure-gate/count-entry-workload.mjs'], {stdio:'inherit'});
  process.exit(result.status ?? 1);
}
if (args.join(' ') === 'run build') process.exit(0);
if (args.join(' ') === 'run test:db-schema-push') process.exit(0);
if (args.join(' ') === 'exec node ${portAuthorityPackage} --supervised') {
  const result = spawnSync(process.execPath, [args[2], args[3]], {stdio:'inherit'});
  process.exit(result.status ?? 1);
}
if (args.slice(0, 5).join(' ') !== '--filter @workspace/api-server exec tsx --test') process.exit(2);
const result = spawnSync(process.execPath, ['--test', ...args.slice(5)], {stdio:'inherit'});
process.exit(result.status ?? 1);
`);
  await chmod(path.join(bin, "pnpm"), 0o755);
  const admitted = await provisionTask(root, {
    title: "Disposable count workload negative controls",
    objective: "Observe suite discovery and failure propagation in disposable fixtures.",
    scope: "Temporary build and test fixtures, not product validation.",
    done: "Missing and failing suites cannot pass the unmodified production runner.",
    tier: "test-standard-plus",
    why: "Uses the registered command and unmodified workload with temporary sentinel suites.",
    baselineDeclarations: ["none-known"],
    regressionGuard: {
      form: "self-satisfying", classification: ["pure-test-only"],
      rationale: "Only disposable validation fixtures are tested.",
      testLocation: "scripts/failure-gate/count-entry-workload.test.mjs",
      case: "Missing and failing suites", assertion: "Production runner returns nonzero and persists non-PASS evidence.",
    },
  });
  function run() {
    const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`,
      TASK_ID: admitted.id, TASK_PLAN_FILE: `.local/tasks/${admitted.id}.md` };
    // A nested Node test runner inherits child-v8 context unless cleared.
    // That context suppresses normal standalone --test execution in sentinels.
    delete env.NODE_TEST_CONTEXT;
    const result = spawnSync(process.execPath, [
      "scripts/failure-gate/run-tier.mjs", admitted.id, "--tier", "test-standard-plus",
    ], {
      cwd: root, encoding: "utf8", timeout: 20000,
      env,
    });
    assert.ifError(result.error);
    return result;
  }
  return { root, run, id: admitted.id };
}

test("recursive discovery includes future API/UI focused regressions", async (t) => {
  const { root, run } = await fixture(t);
  for (const prefix of ["artifacts/api-server/test", "artifacts/pipeyard-count/tests"]) {
    await mkdir(path.join(root, prefix, "entry"), { recursive: true });
    await writeFile(path.join(root, prefix, "entry/focused.test.mjs"),
      "import test from 'node:test'; test('future focused entry sentinel', () => {});");
  }
  const suites = await discoverSuites(root);
  assert.ok(suites.api.some((name) => name.endsWith("entry/focused.test.mjs")));
  assert.ok(suites.ui.some((name) => name.endsWith("entry/focused.test.mjs")));
  assert.deepEqual(suites.runtime, [
    "scripts/port-authority/tests/health.test.mjs",
    "scripts/port-authority/tests/runtime.test.mjs",
  ]);
  const result = run();
  assert.equal(result.status, 0, result.stdout + result.stderr);
  const steps = await readFile(path.join(root, "steps.txt"), "utf8");
  assert.match(steps, /run build/);
  assert.match(steps, /^run test:db-schema-push$/m);
  assert.match(steps, /--test .*pipeyardCountTotals.test.ts/);
  assert.match(steps, /--test .*supplied-catalog.test.mjs/);
  assert.match(steps, /--test .*scripts\/port-authority\/tests\/health.test.mjs/);
  assert.match(steps, /--test .*scripts\/port-authority\/tests\/runtime.test.mjs/);
  assert.match(steps, /--test .*port-authority\/tests\/health.test.mjs .*runtime.test.mjs/);
  assert.match(steps, /hardening.test.mjs --supervised/);
  const uiCommand = steps.split("\n").find((line) => line.includes("supplied-catalog.test.mjs"));
  assert.ok(uiCommand, "the discovered UI test group is executed");
  assert.match(uiCommand, /exec tsx --test --test-concurrency=1 /,
    "the resource-intensive UI test files run sequentially");
  for (const file of suites.ui) {
    assert.ok(uiCommand.includes(path.join(root, file)), `UI suite remains included: ${file}`);
  }
});

for (const file of [...portAuthoritySuites, portAuthorityPackage,
  ".agents/skills/port-authority/tests/core.test.mjs"]) {
  test(`missing Port Authority anchor cannot pass: ${file}`, async t => {
    const { root, run } = await fixture(t);
    await rm(path.join(root, file));
    const result = run();
    assert.notEqual(result.status, 0);
    assert.match(result.stdout + result.stderr,
      portAuthoritySuites.includes(file) ? /Required regression suite is absent/ : /ENOENT/);
  });
}

for (const file of [...portAuthoritySuites, portAuthorityPackage]) {
  test(`Port Authority failure propagates through bound dispatch: ${file}`, async t => {
    const { root, run, id } = await fixture(t);
    await writeFile(path.join(root, file), "throw Error('Port Authority failure sentinel');");
    const result = run();
    assert.notEqual(result.status, 0);
    assert.match(result.stdout + result.stderr, /Port Authority failure sentinel/);
    const record = JSON.parse(await readFile(path.join(root,
      `.local/failure-gate/records/${id}.json`), "utf8"));
    assert.equal(record.latestCompletionState, "FAIL");
  });
}

test("missing anchor, empty root and absent root are non-passing", async (t) => {
  const { root, run } = await fixture(t);
  await rm(path.join(root, requiredSuites[0]));
  let result = run();
  assert.notEqual(result.status, 0);
  assert.match(result.stdout + result.stderr, /Required regression suite is absent/);
  await rm(path.join(root, "artifacts/pipeyard-count/tests"), { recursive: true });
  await mkdir(path.join(root, "artifacts/pipeyard-count/tests"));
  result = run();
  assert.notEqual(result.status, 0);
  assert.match(result.stdout + result.stderr, /has no suites/);
  await rm(path.join(root, "artifacts/pipeyard-count/tests"), { recursive: true });
  result = run();
  assert.notEqual(result.status, 0);
  assert.match(result.stdout + result.stderr, /ENOENT/);
});

for (const [side, prefix] of [
  ["api-server/test", "artifacts/api-server/test"],
  ["pipeyard-count/tests", "artifacts/pipeyard-count/tests"],
  ["port-authority/tests", "scripts/port-authority/tests"],
]) {
  test(`failing future ${side} suite persists FAIL through production dispatch`, async (t) => {
    const { root, run, id } = await fixture(t);
    await writeFile(path.join(root, prefix, "focused.test.mjs"),
      "import test from 'node:test'; test('focused failure sentinel', () => { throw Error('expected negative control'); });");
    const result = run();
    assert.notEqual(result.status, 0);
    assert.match(result.stdout + result.stderr, /focused failure sentinel/);
    const record = JSON.parse(await readFile(path.join(root,
      `.local/failure-gate/records/${id}.json`), "utf8"));
    assert.equal(record.latestCompletionState, "FAIL");
    const evidence = JSON.parse(await readFile(path.join(root, record.runs.at(-1).evidencePath), "utf8"));
    assert.equal(evidence.completionState, "FAIL");
  });
}
