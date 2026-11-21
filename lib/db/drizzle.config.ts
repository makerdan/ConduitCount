import { defineConfig } from "drizzle-kit";
import path from "path";
import { assertDevelopmentSchemaTarget } from "./scripts/schema-push-guard.mjs";

assertDevelopmentSchemaTarget();

export default defineConfig({
  schema: path.join(__dirname, "./src/schema/index.ts"),
  dialect: "postgresql",
  dbCredentials: {
    url: process.env.DATABASE_SCHEMA_PUSH_URL,
  },
});
