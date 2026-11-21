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
      DATABASE_URL: "postgres://runtime:pass@runtime-db.example.test/yard",
      DATABASE_SCHEMA_PUSH_URL: "postgres://dev:pass@dev-db.example.test/yard_dev",
    },
  };
}

function runSchemaPush(env) {
  return spawnSync(process.execPath, [runner], {
    cwd: packageRoot,
    env,
    encoding: "utf8",
  });
}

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
