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
  await writeFile(fakeDrizzle, `#!/bin/sh\nprintf '%s\\n' "$@" > "$DRIZZLE_STARTED_FILE"\n`);
  await chmod(fakeDrizzle, 0o755);
  t.after(() => rm(tempDir, { recursive: true, force: true }));
  return {
    binDir,
    startedFile,
    env: {
      ...process.env,
      PATH: `${binDir}${path.delimiter}${process.env.PATH ?? ""}`,
      DRIZZLE_STARTED_FILE: startedFile,
      DATABASE_URL: "postgres://user:pass@dev-db.example.test/yard_dev",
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

test("development opt-in cannot override a production-marked database URL", async (t) => {
  const { env, startedFile } = await setupFakeDrizzle(t);
  env.DATABASE_SCHEMA_PUSH_TARGET = "development";
  env.DATABASE_URL = "postgres://user:pass@prod-db.example.test/yard";

  const result = runSchemaPush(env);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /production-marked host or database name/);
  await assert.rejects(readFile(startedFile), { code: "ENOENT" });
});

test("confirmed development target reaches the existing Drizzle push command", async (t) => {
  const { env, startedFile } = await setupFakeDrizzle(t);
  env.DATABASE_SCHEMA_PUSH_TARGET = "development";

  const result = runSchemaPush(env);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(
    await readFile(startedFile, "utf8"),
    "push\n--config\n./drizzle.config.ts\n",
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
