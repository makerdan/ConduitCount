import { assertDevelopmentSchemaTarget } from "./schema-push-guard.mjs";

try {
  assertDevelopmentSchemaTarget();
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
