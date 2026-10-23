#!/usr/bin/env node
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GateError, provisionTask } from "./core.mjs";
import { RegressionGuardError, validateRegressionGuard } from "./regression-guard.mjs";

function parseArgs(args) {
  const values = {};
  const baselineDeclarations = [];
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === "--baseline") {
      const value = args[++i];
      if (!value) throw new GateError("--baseline requires a value.");
      baselineDeclarations.push(value);
      continue;
    }
    if (arg === "--regression-guard") {
      const value = args[++i];
      if (!value) throw new GateError("--regression-guard requires a JSON value.");
      try {
        values.regressionGuard = JSON.parse(value);
      } catch (error) {
        throw new GateError(`--regression-guard must be valid JSON: ${error.message}`);
      }
      continue;
    }
    if (!arg.startsWith("--")) {
      throw new GateError(`Unexpected argument: ${arg}`);
    }
    const key = arg.slice(2);
    if (!["title", "objective", "scope", "done", "tier", "why"].includes(key)) {
      throw new GateError(`Unknown option ${arg}.`);
    }
    const value = args[++i];
    if (!value) throw new GateError(`${arg} requires a value.`);
    values[key] = value;
  }
  return { ...values, baselineDeclarations };
}

async function main() {
  const root = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    "../..",
  );
  const input = parseArgs(process.argv.slice(2));
  try {
    input.regressionGuard = validateRegressionGuard(input.regressionGuard);
  } catch (error) {
    if (error instanceof RegressionGuardError) {
      throw new GateError(error.message);
    }
    throw error;
  }
  const result = await provisionTask(root, input, {
    beforePublish: ({ announcement }) => console.log(announcement),
  });
  console.log(`Admitted task ID: ${result.id}`);
  console.log(`Working plan: ${result.planPath}`);
  console.log(`Environment-local sealed plan: ${result.durablePlanPath}`);
  console.log(`Task record: ${result.recordPath}`);
  console.log(`Plan SHA-256: ${result.planSha256}`);
}

main().catch((error) => {
  console.error(`Failure Gate provisioning ${error.state ?? "FAILED"}: ${error.message}`);
  if (
    /\b(EACCES|EPERM|EROFS)\b|permission denied|read-only file system/i.test(
      `${error.code ?? ""} ${error.message ?? ""}`,
    )
  ) {
    console.error(
      "Plan Mode is read-only; this provisioner must run in Build mode. It writes only under .local/failure-gate and will not redirect the sealed plan elsewhere. If this already ran in Build mode, resolve the .local filesystem denial there. Check whether a reservation was created before retrying; consumed IDs must not be reused.",
    );
  }
  process.exitCode = 1;
});
