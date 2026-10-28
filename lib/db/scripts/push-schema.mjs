import { spawnSync } from "node:child_process";
import { assertDevelopmentSchemaTarget } from "./schema-push-guard.mjs";

try {
  assertDevelopmentSchemaTarget();
} catch (error) {
  console.error(error.message);
  process.exit(1);
}

const result = spawnSync(
  "drizzle-kit",
  ["push", ...process.argv.slice(2), "--config", "./drizzle.config.ts"],
  { stdio: "inherit", env: process.env },
);

if (result.error) {
  console.error(`Unable to start Drizzle schema push: ${result.error.message}`);
  process.exit(1);
}
process.exit(result.status ?? 1);
