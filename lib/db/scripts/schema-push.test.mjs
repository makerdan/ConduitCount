import assert from "node:assert/strict";
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { fileURLToPath } from "node:url";

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const runner = path.join(packageRoot, "scripts/push-schema.mjs");

async function setupFakeDrizzle(t) {
  const tempDir = await mkdtemp(path.join(os.tmpdir(), "db-schema-push-"));
  const binDir = path.join(tempDir, "bin");
  const startedFile = path.join(tempDir, "drizzle-started");
  const fakeDrizzle = path.join(binDir, "drizzle-kit");
  await mkdir(binDir);
  await writeFile(
    fakeDrizzle,
    `#!/bin/sh\nprintf '%s\\n' "$@" > "$DRIZZLE_STARTED_FILE"\nprintf 'DATABASE_URL=%s\\nDATABASE_SCHEMA_PUSH_URL=%s\\n' "\${DATABASE_URL-<unset>}" "\${DATABASE_SCHEMA_PUSH_URL-<unset>}" >> "$DRIZZLE_STARTED_FILE"\n`,
  );
  await chmod(fakeDrizzle, 0o755);
  t.after(() => rm(tempDir, { recursive: true, force: true }));
  return {
    binDir,
    startedFile,
    env: {
      ...process.env,
      PATH: `${binDir}${path.delimiter}${process.env.PATH ?? ""}`,
      DRIZZLE_STARTED_FILE: startedFile,
      NODE_ENV: "test",
      REPLIT_DEPLOYMENT: "",
      DATABASE_URL: "postgres://runtime:pass@runtime-db.example.test/yard",
      DATABASE_SCHEMA_PUSH_URL: "postgres://dev:pass@dev-db.example.test/yard_dev",
    },
  };
}

function runSchemaPush(env, ...args) {
  return spawnSync(process.execPath, [runner, ...args], {
    cwd: packageRoot,
    env,
    encoding: "utf8",
  });
}

function managedEnv(env) {
  const managed = {
    ...env,
    DATABASE_SCHEMA_PUSH_TARGET: "development",
    DATABASE_URL: "postgresql://workspace:fixture@helium/heliumdb?sslmode=disable",
    REPLIT_DEV_DOMAIN: "fixture.janeway.replit.dev",
    REPLIT_ENVIRONMENT: "production",
    PGHOST: "helium",
    PGPORT: "5432",
    PGDATABASE: "heliumdb",
    PGUSER: "workspace",
  };
  delete managed.DATABASE_SCHEMA_PUSH_URL;
  return managed;
}

test("managed preview uses the exact local development target without a separate secret", async (t) => {
  const { env, startedFile } = await setupFakeDrizzle(t);
  const managed = managedEnv(env);
  const result = runSchemaPush(managed);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(await readFile(startedFile, "utf8"),
    `push\n--config\n./drizzle.config.ts\nDATABASE_URL=<unset>\nDATABASE_SCHEMA_PUSH_URL=${managed.DATABASE_URL}\n`);
});

test("managed preview rejects deployment, remote and ambiguous settings before Drizzle", async (t) => {
  const { env, startedFile } = await setupFakeDrizzle(t);
  const managed = managedEnv(env);
  for (const overrides of [
    { REPLIT_DEPLOYMENT: "1" },
    { NODE_ENV: "production" },
    { REPLIT_DEV_DOMAIN: "fixture.replit.app" },
    { REPLIT_DEV_DOMAIN: "" },
    { PGHOST: "remote.example.test" },
    { PGDATABASE: "other" },
    { PGUSER: "other" },
    { PGPORT: "5555" },
    { DATABASE_URL: managed.DATABASE_URL.replace("@helium/", "@helium.example.test/") },
    { DATABASE_URL: managed.DATABASE_URL.replace("@helium/", "@helium:5555/") },
    { DATABASE_URL: managed.DATABASE_URL.replace("/heliumdb", "/other") },
    { DATABASE_URL: managed.DATABASE_URL + "&host=remote.example.test" },
    { DATABASE_SCHEMA_PUSH_URL: "" },
    { DATABASE_SCHEMA_PUSH_URL: managed.DATABASE_URL },
  ]) {
    const result = runSchemaPush({ ...managed, ...overrides });
    assert.notEqual(result.status, 0, JSON.stringify(Object.keys(overrides)));
    assert.match(result.stderr, /schema push refused/);
    assert.doesNotMatch(result.stderr, /workspace:fixture/);
    await assert.rejects(readFile(startedFile), { code: "ENOENT" });
  }
  for (const args of [["--force"], ["--url", "postgres://other.invalid/db"]]) {
    assert.match(runSchemaPush(managed, ...args).stderr, /extra Drizzle arguments/);
    await assert.rejects(readFile(startedFile), { code: "ENOENT" });
  }
});

test("post-merge setup proceeds on the managed development target only", async (t) => {
  const { binDir, env, startedFile } = await setupFakeDrizzle(t);
  const fakePnpm = path.join(binDir, "pnpm");
  await writeFile(fakePnpm, `#!/bin/sh\nprintf '%s\\n' "$*" >> "$DRIZZLE_STARTED_FILE"\n`);
  await chmod(fakePnpm, 0o755);
  const runMerge = (env) => spawnSync("bash", ["scripts/post-merge.sh"], {
    cwd: path.resolve(packageRoot, "../.."), env, encoding: "utf8",
  });
  const managed = managedEnv(env);
  assert.notEqual(runMerge({ ...managed, REPLIT_DEPLOYMENT: "1" }).status, 0);
  await assert.rejects(readFile(startedFile), { code: "ENOENT" });
  const result = runMerge(managed);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(await readFile(startedFile, "utf8"),
    "install --no-frozen-lockfile\n--filter @workspace/db run push\n");
});

test("unclassified targets are refused before Drizzle starts", async (t) => {
  const { env, startedFile } = await setupFakeDrizzle(t);
  delete env.DATABASE_SCHEMA_PUSH_TARGET;

  const result = runSchemaPush(env);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /not positively identified as development/);
  await assert.rejects(readFile(startedFile), { code: "ENOENT" });
});

test("production-marked targets are refused before Drizzle starts", async (t) => {
  const { env, startedFile } = await setupFakeDrizzle(t);
  env.DATABASE_SCHEMA_PUSH_TARGET = "production";

  const result = runSchemaPush(env);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /marked production/);
  await assert.rejects(readFile(startedFile), { code: "ENOENT" });
});

test("development opt-in cannot override a production-marked schema-push credential", async (t) => {
  const { env, startedFile } = await setupFakeDrizzle(t);
  env.DATABASE_SCHEMA_PUSH_TARGET = "development";
  env.DATABASE_SCHEMA_PUSH_URL = "postgres://user:pass@prod-db.example.test/yard";

  const result = runSchemaPush(env);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /production-marked host or database name/);
  await assert.rejects(readFile(startedFile), { code: "ENOENT" });
});

test("missing development credential is refused even when DATABASE_URL exists", async (t) => {
  const { env, startedFile } = await setupFakeDrizzle(t);
  env.DATABASE_SCHEMA_PUSH_TARGET = "development";
  delete env.DATABASE_SCHEMA_PUSH_URL;

  const result = runSchemaPush(env);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /DATABASE_SCHEMA_PUSH_URL is not set/);
  await assert.rejects(readFile(startedFile), { code: "ENOENT" });
});

test("identical runtime and schema-push credentials are refused as ambiguous", async (t) => {
  const { env, startedFile } = await setupFakeDrizzle(t);
  env.DATABASE_SCHEMA_PUSH_TARGET = "development";
  env.DATABASE_SCHEMA_PUSH_URL = env.DATABASE_URL;

  const result = runSchemaPush(env);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /development credential is ambiguous/);
  await assert.rejects(readFile(startedFile), { code: "ENOENT" });
});

test("invalid and non-PostgreSQL schema-push URLs are refused without exposing connection details", async (t) => {
  const { env, startedFile } = await setupFakeDrizzle(t);
  const cases = [
    {
      url: "postgres://schema-push-secret:password-marker@[",
      message: /not a valid PostgreSQL URL/,
    },
    {
      url: "mysql://schema-push-secret:password-marker@dev-db.example.test/yard_dev",
      message: /must use the PostgreSQL protocol/,
    },
  ];

  env.DATABASE_SCHEMA_PUSH_TARGET = "development";
  for (const { url, message } of cases) {
    env.DATABASE_SCHEMA_PUSH_URL = url;

    const result = runSchemaPush(env);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, message);
    assert.doesNotMatch(result.stderr, /schema-push-secret|password-marker/);
    await assert.rejects(readFile(startedFile), { code: "ENOENT" });
  }
});

test("confirmed development credential reaches Drizzle without DATABASE_URL", async (t) => {
  const { env, startedFile } = await setupFakeDrizzle(t);
  env.DATABASE_SCHEMA_PUSH_TARGET = "development";
  env.DATABASE_URL = "postgres://runtime:pass@prod-db.example.test/yard";

  const result = runSchemaPush(env);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(
    await readFile(startedFile, "utf8"),
    "push\n--config\n./drizzle.config.ts\nDATABASE_URL=<unset>\nDATABASE_SCHEMA_PUSH_URL=postgres://dev:pass@dev-db.example.test/yard_dev\n",
  );
});

test("post-merge hook refuses an unclassified target before package installation", async (t) => {
  const { binDir, env, startedFile } = await setupFakeDrizzle(t);
  const fakePnpm = path.join(binDir, "pnpm");
  await writeFile(fakePnpm, `#!/bin/sh\nprintf '%s\\n' "$@" > "$DRIZZLE_STARTED_FILE"\n`);
  await chmod(fakePnpm, 0o755);
  delete env.DATABASE_SCHEMA_PUSH_TARGET;

  const result = spawnSync("bash", ["scripts/post-merge.sh"], {
    cwd: path.resolve(packageRoot, "../.."),
    env,
    encoding: "utf8",
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /not positively identified as development/);
  await assert.rejects(readFile(startedFile), { code: "ENOENT" });
});

test("post-merge hook refuses a missing development credential before package installation", async (t) => {
  const { binDir, env, startedFile } = await setupFakeDrizzle(t);
  const fakePnpm = path.join(binDir, "pnpm");
  await writeFile(fakePnpm, `#!/bin/sh\nprintf '%s\\n' "$@" > "$DRIZZLE_STARTED_FILE"\n`);
  await chmod(fakePnpm, 0o755);
  env.DATABASE_SCHEMA_PUSH_TARGET = "development";
  delete env.DATABASE_SCHEMA_PUSH_URL;

  const result = spawnSync("bash", ["scripts/post-merge.sh"], {
    cwd: path.resolve(packageRoot, "../.."),
    env,
    encoding: "utf8",
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /DATABASE_SCHEMA_PUSH_URL is not set/);
  await assert.rejects(readFile(startedFile), { code: "ENOENT" });
});
