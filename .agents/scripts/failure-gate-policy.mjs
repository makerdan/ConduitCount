const FAILURE_CLASSIFICATIONS = Object.freeze({
  ignoredBaseline: "ignored-baseline",
  ownedBaselineRepair: "owned-baseline-repair",
  potentialRegression: "potential-regression",
});

const COMPLETION_STATES = Object.freeze({
  pass: "PASS",
  fail: "FAIL",
  incomplete: "INCOMPLETE",
});

function hasText(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function hasFailureIdentity(value) {
  return (
    value !== null &&
    typeof value === "object" &&
    hasText(value.suite) &&
    hasText(value.test) &&
    hasText(value.signature)
  );
}

/**
 * Classify a normalized test failure against normalized baseline records.
 * Baseline identity is exact: suite, test, and failure signature must match.
 */
export function classifyFailure(failure, baselineEntries) {
  if (!hasFailureIdentity(failure)) {
    throw new TypeError("failure must include suite, test, and signature");
  }
  if (!Array.isArray(baselineEntries)) {
    throw new TypeError("baselineEntries must be an array");
  }

  const match = baselineEntries.find(
    (entry) =>
      hasFailureIdentity(entry) &&
      entry.active === true &&
      entry.suite === failure.suite &&
      entry.test === failure.test &&
      entry.signature === failure.signature,
  );

  if (match?.disposition === "ignored") {
    return FAILURE_CLASSIFICATIONS.ignoredBaseline;
  }
  if (match?.disposition === "owned-repair") {
    return FAILURE_CLASSIFICATIONS.ownedBaselineRepair;
  }
  return FAILURE_CLASSIFICATIONS.potentialRegression;
}

/**
 * Derive a completion state from a finished run and every required check.
 * Non-completed runs and missing, skipped, or unverified checks fail closed.
 */
export function deriveCompletionState({
  runStatus,
  requiredChecks,
  checkResults,
} = {}) {
  if (
    runStatus !== "completed" ||
    !Array.isArray(requiredChecks) ||
    requiredChecks.length === 0 ||
    checkResults === null ||
    typeof checkResults !== "object" ||
    Array.isArray(checkResults)
  ) {
    return COMPLETION_STATES.incomplete;
  }

  const results = requiredChecks.map((name) => checkResults[name]);
  if (results.some((result) => result === undefined || result === null)) {
    return COMPLETION_STATES.incomplete;
  }

  if (results.some((result) => result.status === "failed")) {
    return COMPLETION_STATES.fail;
  }

  if (results.some((result) => result.status !== "passed")) {
    return COMPLETION_STATES.incomplete;
  }

  return COMPLETION_STATES.pass;
}

/**
 * Enforce the task's existing tier binding. Tier amendments are handled
 * elsewhere; a mismatch must never be accepted as an implicit tier change.
 */
export function assertBoundTier(boundTier, requestedTier) {
  if (!hasText(boundTier) || !hasText(requestedTier)) {
    throw new TypeError("boundTier and requestedTier must be non-empty strings");
  }
  if (requestedTier !== boundTier) {
    const error = new Error(
      `Validation tier ${requestedTier} is not authorized; this task is bound to ${boundTier}`,
    );
    error.code = "ERR_VALIDATION_TIER_MISMATCH";
    throw error;
  }
  return boundTier;
}
