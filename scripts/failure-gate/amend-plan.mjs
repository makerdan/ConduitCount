#!/usr/bin/env node
import path from "node:path";
import { fileURLToPath } from "node:url";
import { amendTask, GateError } from "./core.mjs";
import {
  RegressionGuardError,
  validateRegressionGuard,
} from "./regression-guard.mjs";

function parseArgs(args) {
  const [id, ...options] = args;
  if (!id) throw new GateError("Usage: amend-plan.mjs <task-id> --reason \"...\" [options]");
  const values = { id, baselineDeclarations: [] };
  const allowed = [
    "reason",
    "title",
    "objective",
    "scope",
    "done",
    "tier",
    "why",
  ];
  for (let i = 0; i < options.length; i += 1) {
    const arg = options[i];
    if (!arg.startsWith("--")) {
      throw new GateError(`Unexpected argument: ${arg}`);
    }
    const key = arg.slice(2);
    const value = options[++i];
    if (!value) throw new GateError(`${arg} requires a value.`);
    if (key === "baseline") {
      values.baselineDeclarations.push(value);
    } else if (key === "regression-guard") {
      try {
        values.regressionGuard = JSON.parse(value);
      } catch (error) {
        throw new GateError(`--regression-guard must be valid JSON: ${error.message}`);
      }
    } else if (allowed.includes(key)) {
      values[key] = value;
    } else {
      throw new GateError(`Unknown option ${arg}.`);
    }
  }
  return values;
}

async function main() {
  const root = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    "../..",
  );
  const { id, ...input } = parseArgs(process.argv.slice(2));
  if (input.regressionGuard) {
    try {
      input.regressionGuard = validateRegressionGuard(input.regressionGuard);
    } catch (error) {
      if (error instanceof RegressionGuardError) {
        throw new GateError(error.message);
      }
      throw error;
    }
  }
  const result = await amendTask(root, id, input, {
    beforePublish: ({ announcement }) => console.log(announcement),
  });
  console.log(`Amended task ID: ${result.id}`);
  console.log(`New sealed revision: ${result.revision}`);
  console.log(`Bound tier: ${result.tier}`);
  console.log(`Environment-local sealed plan: ${result.planPath}`);
  console.log(`Plan SHA-256: ${result.planSha256}`);
  console.log(
    `Recorded amendment: ${result.amendment.oldTier} → ${result.amendment.newTier}; ${result.amendment.rationale}`,
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(`Failure Gate amendment ${error.state ?? "BLOCKED"}: ${error.message}`);
    process.exitCode = 1;
  });
}
