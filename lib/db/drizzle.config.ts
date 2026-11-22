import { defineConfig } from "drizzle-kit";
import path from "path";
import { assertDevelopmentSchemaTarget } from "./scripts/schema-push-guard.mjs";

const schemaPushUrl = assertDevelopmentSchemaTarget({
  ...process.env,
  // The guarded runner must supply the selected URL to Drizzle.
  DATABASE_SCHEMA_PUSH_URL: process.env.DATABASE_SCHEMA_PUSH_URL ?? "",
});

export default defineConfig({
  schema: path.join(__dirname, "./src/schema/index.ts"),
  dialect: "postgresql",
  dbCredentials: {
    url: schemaPushUrl,
  },
});
