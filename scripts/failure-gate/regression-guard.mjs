const MATERIAL_CLASSIFICATIONS = new Set([
  "behavior",
  "security-privacy",
  "data-integrity",
  "concurrency-lifecycle",
  "performance-reliability",
  "compatibility",
  "visual",
]);

const EXCLUDED_CLASSIFICATIONS = new Set([
  "purely-additive",
  "cosmetic-copy-only",
  "non-material-internal",
  "deletion-marked",
]);

const NA_BASIS = {
  "genuine-real-timing-concurrency": new Set(["concurrency-lifecycle"]),
  "unmockable-external-service": new Set([
    "behavior",
    "security-privacy",
    "data-integrity",
    "performance-reliability",
    "compatibility",
  ]),
  "pure-visual-no-automation": new Set(["visual"]),
  "entirely-removed-feature": new Set(["behavior", "compatibility"]),
};

export class RegressionGuardError extends Error {
  constructor(message) {
    super(message);
    this.name = "RegressionGuardError";
  }
}

function assertKeys(value, allowed, label) {
  const unknown = Object.keys(value).filter((key) => !allowed.includes(key));
  if (unknown.length) {
    throw new RegressionGuardError(
      `${label} contains unsupported field(s): ${unknown.join(", ")}.`,
    );
  }
}

function assertText(value, label) {
  if (typeof value !== "string" || !value.trim()) {
    throw new RegressionGuardError(`${label} must be non-empty text.`);
  }
  if (
    /^\s*<[^>]+>\s*$/.test(value) ||
    /(^|\b)(TODO|TBD|PLACEHOLDER)(\b|$)/i.test(value)
  ) {
    throw new RegressionGuardError(
      `${label} must contain concrete content, not a placeholder.`,
    );
  }
}

function assertUniqueClassifications(classification, label) {
  if (!Array.isArray(classification) || classification.length === 0) {
    throw new RegressionGuardError(
      `${label} must list at least one scope classification.`,
    );
  }
  if (new Set(classification).size !== classification.length) {
    throw new RegressionGuardError(`${label} contains duplicate classifications.`);
  }
}

function validateRisks(risks, classification) {
  if (!Array.isArray(risks) || risks.length === 0) {
    throw new RegressionGuardError(
      "A normal guard needs at least one concrete recurrence risk.",
    );
  }
  const covered = new Set();
  risks.forEach((risk, index) => {
    const label = `Regression Guard risk ${index + 1}`;
    if (!risk || typeof risk !== "object" || Array.isArray(risk)) {
      throw new RegressionGuardError(`${label} must be an object.`);
    }
    assertKeys(risk, ["categories", "covers", "testLocation", "whatItChecks"], label);
    assertUniqueClassifications(risk.categories, `${label} categories`);
    for (const category of risk.categories) {
      if (!MATERIAL_CLASSIFICATIONS.has(category)) {
        throw new RegressionGuardError(
          `${label} has unsupported material classification ${category}.`,
        );
      }
      if (!classification.includes(category)) {
        throw new RegressionGuardError(
          `${label} names ${category}, which is missing from the plan classification.`,
        );
      }
      covered.add(category);
    }
    assertText(risk.covers, `${label} recurrence`);
    assertText(risk.testLocation, `${label} test location`);
    assertText(risk.whatItChecks, `${label} assertion`);
  });
  const uncovered = classification.filter((category) => !covered.has(category));
  if (uncovered.length) {
    throw new RegressionGuardError(
      `The guard does not map every material classification to a risk: ${uncovered.join(", ")}.`,
    );
  }
}

export function validateRegressionGuard(guard) {
  if (!guard || typeof guard !== "object" || Array.isArray(guard)) {
    throw new RegressionGuardError(
      "A Regression Guard declaration object is required.",
    );
  }

  const commonKeys = ["form", "classification", "rationale"];
  assertText(guard.rationale, "Regression Guard classification rationale");
  assertUniqueClassifications(
    guard.classification,
    "Regression Guard classification",
  );

  if (guard.form === "normal") {
    assertKeys(guard, [...commonKeys, "risks"], "Normal Regression Guard");
    if (guard.classification.some((item) => !MATERIAL_CLASSIFICATIONS.has(item))) {
      throw new RegressionGuardError(
        "A normal guard must classify only material behavior or contract categories.",
      );
    }
    validateRisks(guard.risks, guard.classification);
  } else if (guard.form === "not-applicable") {
    assertKeys(
      guard,
      [
        ...commonKeys,
        "naBasis",
        "whyNA",
        "evidence",
        "alternatives",
        "residualRisk",
      ],
      "N/A Regression Guard",
    );
    const allowed = NA_BASIS[guard.naBasis];
    if (!allowed || guard.classification.some((item) => !allowed.has(item))) {
      throw new RegressionGuardError(
        "N/A needs a permitted factual basis that covers every classified risk.",
      );
    }
    for (const field of ["whyNA", "evidence", "alternatives", "residualRisk"]) {
      assertText(guard[field], `N/A ${field}`);
    }
  } else if (guard.form === "self-satisfying") {
    assertKeys(
      guard,
      [...commonKeys, "testLocation", "case", "assertion"],
      "Self-satisfying Regression Guard",
    );
    if (
      guard.classification.length !== 1 ||
      guard.classification[0] !== "pure-test-only"
    ) {
      throw new RegressionGuardError(
        "Self-satisfaction is valid only when the whole scope is pure test/check work.",
      );
    }
    for (const field of ["testLocation", "case", "assertion"]) {
      assertText(guard[field], `Self-satisfying ${field}`);
    }
  } else if (guard.form === "excluded") {
    assertKeys(guard, commonKeys, "Excluded Regression Guard");
    if (guard.classification.some((item) => !EXCLUDED_CLASSIFICATIONS.has(item))) {
      throw new RegressionGuardError(
        "Excluded work must use only a permitted wholly excluded classification.",
      );
    }
  } else if (guard.form === "deferred") {
    assertKeys(
      guard,
      [...commonKeys, "risks", "followUp"],
      "Deferred Regression Guard",
    );
    if (guard.classification.some((item) => !MATERIAL_CLASSIFICATIONS.has(item))) {
      throw new RegressionGuardError(
        "Deferred work must classify its material risks.",
      );
    }
    validateRisks(guard.risks, guard.classification);
    if (
      !guard.followUp ||
      typeof guard.followUp !== "object" ||
      Array.isArray(guard.followUp)
    ) {
      throw new RegressionGuardError(
        "A deferral needs verified follow-up details.",
      );
    }
    assertKeys(
      guard.followUp,
      ["reference", "reason", "owner", "dependency", "risk", "approvalEvidence"],
      "Deferred follow-up",
    );
    for (const field of [
      "reference",
      "reason",
      "owner",
      "dependency",
      "risk",
      "approvalEvidence",
    ]) {
      assertText(guard.followUp[field], `Deferred follow-up ${field}`);
    }
    throw new RegressionGuardError(
      "Deferral admission is unsupported by this local declaration format: strings alone cannot establish an actual committed follow-up owning the recurrence and an applicable approved deferral. Deliver concrete coverage here or implement a separately authorized supported deferral route. No custom host integration is required for ordinary plans.",
    );
  } else {
    throw new RegressionGuardError(
      "Regression Guard form must be normal, not-applicable, self-satisfying, excluded, or deferred.",
    );
  }

  return JSON.parse(JSON.stringify(guard));
}

function line(value) {
  return value.replace(/\r?\n/g, " ").trim();
}

export function renderRegressionGuardSection(guard) {
  if (guard.form === "excluded") return "";
  if (guard.form === "normal" || guard.form === "deferred") {
    const risks = guard.risks
      .map(
        (risk) =>
          `**Covers:** ${risk.categories.join(", ")} — ${line(risk.covers)}\n**Test location:** ${line(risk.testLocation)}\n**What it checks:** ${line(risk.whatItChecks)}`,
      )
      .join("\n\n");
    return `## Regression Guard\n${risks}`;
  }
  if (guard.form === "not-applicable") {
    return `## Regression Guard\n**N/A**\n**Why N/A:** ${line(guard.whyNA)} Basis: ${guard.naBasis}. Evidence: ${line(guard.evidence)} Alternatives considered: ${line(guard.alternatives)} Residual risk: ${line(guard.residualRisk)}`;
  }
  return `## Regression Guard\n**Self-satisfying** — The entire implementation scope is the test/check itself: ${line(guard.testLocation)} — ${line(guard.case)}. Assertion: ${line(guard.assertion)}`;
}

export function renderRegressionGuardAnnouncement(guard) {
  const classification = guard.classification.join(", ");
  let disposition;
  if (guard.form === "normal") {
    disposition = `covered — ${guard.risks
      .map((risk) => `${line(risk.covers)} at ${line(risk.testLocation)}`)
      .join("; ")}`;
  } else if (guard.form === "not-applicable") {
    disposition = `N/A — ${line(guard.whyNA)}`;
  } else if (guard.form === "self-satisfying") {
    disposition = `self-satisfying — ${line(guard.testLocation)}: ${line(guard.case)}`;
  } else if (guard.form === "excluded") {
    disposition = `excluded — ${line(guard.rationale)}`;
  } else {
    disposition = "deferred — unsupported by the current local declaration format";
  }
  return `[REGRESSION-GUARD] Classification: ${classification}. Guard: ${disposition}.`;
}
