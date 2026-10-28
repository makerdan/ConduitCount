import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { localExecutionRevisions } from "../../scripts/failure-gate/run-tier.mjs";
import {
  assertBoundTier,
  classifyFailure,
  deriveCompletionState,
} from "./failure-gate-policy.mjs";

const knownFailure = {
  suite: "unit",
  test: "catalog parser rejects empty input",
  signature: "AssertionError: expected false to be true",
};

const ignoredBaseline = [
  {
    ...knownFailure,
    active: true,
    disposition: "ignored",
  },
];

test("classifies an exact active ignored baseline separately", () => {
  assert.equal(
    classifyFailure(knownFailure, ignoredBaseline),
    "ignored-baseline",
  );
});

test("does not accept a new failure as baseline debt", () => {
  const newFailure = {
    ...knownFailure,
    test: "catalog parser accepts valid input",
  };
  assert.equal(
    classifyFailure(newFailure, ignoredBaseline),
    "potential-regression",
  );
});

test("requires the exact failure signature and an active ignored record", () => {
  assert.equal(
    classifyFailure(
      { ...knownFailure, signature: "TypeError: unexpected value" },
      ignoredBaseline,
    ),
    "potential-regression",
  );
  assert.equal(
    classifyFailure(
      knownFailure,
      [{ ...ignoredBaseline[0], active: false }],
    ),
    "potential-regression",
  );
});

test("keeps an owned baseline repair distinct from an ignored baseline", () => {
  assert.equal(
    classifyFailure(
      knownFailure,
      [{ ...knownFailure, active: true, disposition: "owned-repair" }],
    ),
    "owned-baseline-repair",
  );
});

test("rejects malformed failure identity instead of matching loosely", () => {
  assert.throws(
    () => classifyFailure({ suite: "unit", test: "case" }, ignoredBaseline),
    /suite, test, and signature/,
  );
});

test("a fully completed run passes only when every required check passed", () => {
  assert.equal(
    deriveCompletionState({
      runStatus: "completed",
      requiredChecks: ["unit", "typecheck"],
      checkResults: {
        unit: { status: "passed" },
        typecheck: { status: "passed" },
      },
    }),
    "PASS",
  );
});

test("failed checks do not pass a completed run", () => {
  assert.equal(
    deriveCompletionState({
      runStatus: "completed",
      requiredChecks: ["unit", "typecheck"],
      checkResults: {
        unit: { status: "passed" },
        typecheck: { status: "failed" },
      },
    }),
    "FAIL",
  );
});

test("interrupted, timed-out, and incomplete runs cannot pass", () => {
  for (const runStatus of ["interrupted", "timed-out", "incomplete"]) {
    assert.equal(
      deriveCompletionState({
        runStatus,
        requiredChecks: ["unit"],
        checkResults: { unit: { status: "passed" } },
      }),
      "INCOMPLETE",
      `${runStatus} run must not pass`,
    );
  }
});

test("missing, skipped, or unverified required checks cannot pass", () => {
  const requiredChecks = ["unit", "typecheck"];
  assert.equal(
    deriveCompletionState({
      runStatus: "completed",
      requiredChecks,
      checkResults: { unit: { status: "passed" } },
    }),
    "INCOMPLETE",
  );
  for (const status of ["skipped", "unverified"]) {
    assert.equal(
      deriveCompletionState({
        runStatus: "completed",
        requiredChecks: ["unit"],
        checkResults: { unit: { status } },
      }),
      "INCOMPLETE",
    );
  }
});

test("an empty required-check set cannot produce a passing completion", () => {
  assert.equal(
    deriveCompletionState({
      runStatus: "completed",
      requiredChecks: [],
      checkResults: {},
    }),
    "INCOMPLETE",
  );
});

test("allows only the task's bound validation tier", () => {
  assert.equal(assertBoundTier("test-standard", "test-standard"), "test-standard");
  assert.throws(
    () => assertBoundTier("test-standard", "test-heavy"),
    (error) =>
      error.code === "ERR_VALIDATION_TIER_MISMATCH" &&
      /not authorized/.test(error.message),
  );
  assert.throws(
    () => assertBoundTier("test-standard", "test-fast"),
    { code: "ERR_VALIDATION_TIER_MISMATCH" },
  );
});

test("current package pin, project guidance and dispatch compatibility agree without changing prior snapshots", async () => {
  const root = new URL("../../", import.meta.url);
  const source = async (file) => readFile(new URL(file, root), "utf8");
  const hash = (text) => createHash("sha256").update(text).digest("hex");
  const base = ".agents/skills/failure-gate-unified/";
  const manifest = JSON.parse(await source(`${base}PACKAGE-MANIFEST.json`));
  for (const metadata of manifest.files) {
    const file = metadata.path;
    const text = await source(`${base}${file}`);
    assert.equal(hash(text), metadata.sha256, file);
    assert.equal(Buffer.byteLength(text), metadata.bytes, file);
  }
  const current = manifest.normativeContractSha256;
  const pin = JSON.parse(await source("docs/validation/failure-gate/contract-pin.json"));
  assert.equal(pin.revision, current);
  assert.ok(localExecutionRevisions.includes(current));
  for (const old of [
    "2025d914d570b364dea2e7b8bd9dda35881a9b60ccaca67d9d904060b37f6c22",
    "ed01c90cae90320e726da858c4cb9203545906e056ebfa4cc0fa34faef09a08b",
  ]) {
    assert.equal(hash(await source(`docs/validation/failure-gate/contracts/${old}.md`)), old);
    assert.ok(!localExecutionRevisions.includes(old), "pin update must not migrate historical execution policy");
  }
  for (const file of ["replit.md", "docs/validation/failure-gate/README.md"]) {
    assert.ok((await source(file)).includes(current), file);
  }
  const skill = await source(`${base}SKILL.md`);
  assert.match(skill, /Ordinary applicable task approval authorizes/);
  assert.match(skill, /Under no circumstances install, integrate, add, restore or enable custom native-host/);
  const planning = await source(`${base}references/planning-and-publication.md`);
  assert.match(planning, /Missing custom native integration alone blocks neither publication nor/);
});
