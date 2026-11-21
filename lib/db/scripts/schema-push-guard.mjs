const productionMarkers = /(?:^|[-_.])(?:prod|production|live)(?:$|[-_.])/i;

function databaseUrlParts(databaseUrl) {
  let parsed;
  try {
    parsed = new URL(databaseUrl);
  } catch {
    throw new Error(
      "DATABASE_SCHEMA_PUSH_URL is missing or is not a valid PostgreSQL URL.",
    );
  }

  if (!["postgres:", "postgresql:"].includes(parsed.protocol)) {
    throw new Error(
      "DATABASE_SCHEMA_PUSH_URL must use the PostgreSQL protocol for schema push.",
    );
  }

  return [parsed.hostname, decodeURIComponent(parsed.pathname.slice(1))];
}

export function assertDevelopmentSchemaTarget(env = process.env) {
  const schemaPushUrl = env.DATABASE_SCHEMA_PUSH_URL;
  if (!schemaPushUrl) {
    throw new Error(
      "Database schema push refused: DATABASE_SCHEMA_PUSH_URL is not set.",
    );
  }

  if (env.DATABASE_URL && env.DATABASE_URL === schemaPushUrl) {
    throw new Error(
      "Database schema push refused: DATABASE_SCHEMA_PUSH_URL is identical to DATABASE_URL, so the development credential is ambiguous.",
    );
  }

  let parts;
  try {
    parts = databaseUrlParts(schemaPushUrl);
  } catch (error) {
    throw new Error(`Database schema push refused: ${error.message}`);
  }

  if (parts.some((part) => productionMarkers.test(part))) {
    throw new Error(
      "Database schema push refused: DATABASE_SCHEMA_PUSH_URL contains a production-marked host or database name.",
    );
  }

  const target = env.DATABASE_SCHEMA_PUSH_TARGET?.trim().toLowerCase();
  if (target !== "development") {
    const detail = target === "production"
      ? "the target is marked production"
      : "the target is not positively identified as development";
    throw new Error(
      `Database schema push refused: ${detail}. Set DATABASE_SCHEMA_PUSH_TARGET=development only after confirming DATABASE_SCHEMA_PUSH_URL is the development database credential.`,
    );
  }
}
