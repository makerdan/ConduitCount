#!/usr/bin/env node
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readSealedTask } from "./core.mjs";

async function main() {
  const id = process.argv[2];
  if (!id || process.argv.length !== 3) {
    throw new Error("Usage: node scripts/failure-gate/guard-plan.mjs <task-id>");
  }
  const root = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    "../..",
  );
  const { record } = await readSealedTask(root, id);
  console.log(
    `PLAN GUARD PASS ${id}: sealed revision ${record.planSha256}; bound tier ${record.validation.tier}.`,
  );
}

main().catch((error) => {
  console.error(`Failure Gate plan guard ${error.state ?? "BLOCKED"}: ${error.message}`);
  process.exitCode = 1;
});
