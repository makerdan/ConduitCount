import assert from "node:assert/strict";
import test from "node:test";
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
