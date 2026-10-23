#!/usr/bin/env node
import path from "node:path";
import { fileURLToPath } from "node:url";
import { migrateLegacyTask, readSealedTask } from "./core.mjs";

async function main() {
  const [id, ...extra] = process.argv.slice(2);
  if (!id || extra.length) {
    throw new Error("Usage: node scripts/failure-gate/migrate-legacy.mjs <task-id>");
  }
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
  const result = await migrateLegacyTask(root, id);
  const { record } = await readSealedTask(root, id, { allowCatalogDrift: true });
  console.log(
    `${result.migrated ? "Migrated legacy task" : "Task already local"} ${id}: revision ${record.revision}; tier ${record.validation.tier}.`,
  );
  console.log("Original legacy files were preserved. Scope, tier and governing contract are unchanged; normal guard and authorization checks still apply.");
}

main().catch((error) => {
  console.error(`Failure Gate migration ${error.state ?? "BLOCKED"}: ${error.message}`);
  process.exitCode = 1;
});
