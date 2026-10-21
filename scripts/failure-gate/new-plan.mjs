#!/usr/bin/env node
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GateError, provisionTask } from "./core.mjs";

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
  const result = await provisionTask(root, parseArgs(process.argv.slice(2)));
  console.log(`Admitted task ID: ${result.id}`);
  console.log(`Working plan: ${result.planPath}`);
  console.log(`Durable sealed plan: ${result.durablePlanPath}`);
  console.log(`Task record: ${result.recordPath}`);
  console.log(`Plan SHA-256: ${result.planSha256}`);
}

main().catch((error) => {
  console.error(`Failure Gate provisioning ${error.state ?? "FAILED"}: ${error.message}`);
  process.exitCode = 1;
});
