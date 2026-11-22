const productionMarkers = /(?:^|[-_.])(?:prod|production|live)(?:$|[-_.])/i;

function resolveManagedDevelopmentTarget(env) {
  const refuse = () => {
    throw new Error(
      "Database schema push refused: DATABASE_SCHEMA_PUSH_URL is not set and DATABASE_URL does not match the managed Replit development database.",
    );
  };
  let url, user;
  try {
    url = new URL(env.DATABASE_URL);
    user = decodeURIComponent(url.username);
  } catch {
    return refuse();
  }
  // Match the workspace-local Helium endpoint, not just a development label.
  // Reject URL options that could override the selected connection or schema.
  const parameters = [...url.searchParams];
  if (
    !/^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.replit\.dev$/i.test(env.REPLIT_DEV_DOMAIN ?? "") ||
    !["postgres:", "postgresql:"].includes(url.protocol) ||
    url.hostname !== "helium" ||
    !["", "5432"].includes(url.port) ||
    url.pathname !== "/heliumdb" ||
    url.hash ||
    !user || !url.password ||
    env.PGHOST !== "helium" ||
    env.PGDATABASE !== "heliumdb" ||
    env.PGUSER !== user ||
    (env.PGPORT && env.PGPORT !== "5432") ||
    (parameters.length > 0 &&
      !(parameters.length === 1 && parameters[0][0] === "sslmode" && parameters[0][1] === "disable"))
  ) return refuse();

  return url.href;
}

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
  // REPLIT_ENVIRONMENT labels the platform and can be "production" in the
  // development editor. REPLIT_DEPLOYMENT identifies a published runtime.
  if (env.REPLIT_DEPLOYMENT || env.NODE_ENV?.trim().toLowerCase() === "production") {
    throw new Error(
      "Database schema push refused: published or production runtime.",
    );
  }

  const target = env.DATABASE_SCHEMA_PUSH_TARGET?.trim().toLowerCase();
  if (target !== "development") {
    const detail = target === "production"
      ? "the target is marked production"
      : "the target is not positively identified as development";
    throw new Error(
      `Database schema push refused: ${detail}. Set DATABASE_SCHEMA_PUSH_TARGET=development only after confirming the development database target.`,
    );
  }

  const schemaPushUrl = env.DATABASE_SCHEMA_PUSH_URL;
  if (schemaPushUrl === undefined) return resolveManagedDevelopmentTarget(env);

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

  return schemaPushUrl;
}
