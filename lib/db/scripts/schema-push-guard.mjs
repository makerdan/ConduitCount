const productionMarkers = /(?:^|[-_.])(?:prod|production|live)(?:$|[-_.])/i;

function databaseUrlParts(databaseUrl) {
  let parsed;
  try {
    parsed = new URL(databaseUrl);
  } catch {
    throw new Error("DATABASE_URL is missing or is not a valid PostgreSQL URL.");
  }

  if (!["postgres:", "postgresql:"].includes(parsed.protocol)) {
    throw new Error("DATABASE_URL must use the PostgreSQL protocol for schema push.");
  }

  return [parsed.hostname, decodeURIComponent(parsed.pathname.slice(1))];
}

export function assertDevelopmentSchemaTarget(env = process.env) {
  if (!env.DATABASE_URL) {
    throw new Error("Database schema push refused: DATABASE_URL is not set.");
  }

  let parts;
  try {
    parts = databaseUrlParts(env.DATABASE_URL);
  } catch (error) {
    throw new Error(`Database schema push refused: ${error.message}`);
  }

  if (parts.some((part) => productionMarkers.test(part))) {
    throw new Error(
      "Database schema push refused: DATABASE_URL contains a production-marked host or database name.",
    );
  }

  const target = env.DATABASE_SCHEMA_PUSH_TARGET?.trim().toLowerCase();
  if (target !== "development") {
    const detail = target === "production"
      ? "the target is marked production"
      : "the target is not positively identified as development";
    throw new Error(
      `Database schema push refused: ${detail}. Set DATABASE_SCHEMA_PUSH_TARGET=development only after confirming DATABASE_URL points to the development database.`,
    );
  }
}
