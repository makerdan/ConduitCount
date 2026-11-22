import { spawnSync } from "node:child_process";
import { assertDevelopmentSchemaTarget } from "./schema-push-guard.mjs";

let target;
const managed = process.env.DATABASE_SCHEMA_PUSH_URL === undefined;
const args = process.argv.slice(2);
try {
  target = assertDevelopmentSchemaTarget();
  if (managed && args.length > 0) {
    throw new Error("Database schema push refused: extra Drizzle arguments, including --force, are not allowed on the managed Replit development path.");
  }
} catch (error) {
  console.error(error.message);
  process.exit(1);
}

const drizzleEnv = { ...process.env, DATABASE_SCHEMA_PUSH_URL: target };
delete drizzleEnv.DATABASE_URL;
if (managed) {
  for (const key of Object.keys(drizzleEnv)) {
    if (key.startsWith("PG")) delete drizzleEnv[key];
  }
}

const result = spawnSync(
  "drizzle-kit",
  ["push", ...args, "--config", "./drizzle.config.ts"],
  // Pass only the selected schema URL, not an additional runtime fallback.
  { stdio: "inherit", env: drizzleEnv },
);

if (result.error) {
  console.error(`Unable to start Drizzle schema push: ${result.error.message}`);
  process.exit(1);
}
process.exit(result.status ?? 1);
