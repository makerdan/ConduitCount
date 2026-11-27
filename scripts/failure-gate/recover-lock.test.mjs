import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile, readdir, rm, copyFile, symlink } from "node:fs/promises";
import { randomUUID, createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { recoverGateLock } from "./recover-lock.mjs";
import { acquireTaskLock } from "./runner-state.mjs";
import { gateLockOwnerIdentity } from "./owner-identity.mjs";

const scripts = path.dirname(fileURLToPath(import.meta.url));

async function fixture(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), "gate-recovery-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const id = randomUUID();
  const lock = path.join(root, ".local/failure-gate/locks", `${id}.lock`);
  await mkdir(path.dirname(lock), { recursive: true });
  const current = await gateLockOwnerIdentity();
  assert.ok(current.bootId, "Linux boot identity must be observed in these fixtures");
  let oldBoot = randomUUID();
  while (oldBoot === current.bootId) oldBoot = randomUUID();
  const owner = { ...current, bootId: oldBoot, taskId: id, startedAt: new Date().toISOString() };
  const bytes = Buffer.from(JSON.stringify(owner));
  await writeFile(lock, bytes);
  const records = path.join(root, ".local/failure-gate/records");
  await mkdir(records);
  const record = path.join(records, `${id}.json`);
  await writeFile(record, '{"state":"unchanged-test-record"}');
  return { root, id, lock, current, owner, bytes, record };
}

async function installCli(root) {
  const directory = path.join(root, "scripts/failure-gate");
  await mkdir(directory, { recursive: true });
  for (const file of await readdir(scripts)) {
    if (file.endsWith(".mjs") && !file.endsWith(".test.mjs")) {
      await copyFile(path.join(scripts, file), path.join(directory, file));
    }
  }
  return path.join(directory, "run-tier.mjs");
}

test("recover CLI quarantines previous-boot bytes with audit proof; next acquire succeeds without record changes", async (t) => {
  const f = await fixture(t);
  const cli = await installCli(f.root);
  const before = await readFile(f.record);
  const result = spawnSync(process.execPath, [
    cli, "recover", "--lock", f.lock, "--reason", "Standing authorization: previous-boot fixture",
  ], { encoding: "utf8", timeout: 8000 });
  assert.equal(result.status, 0, result.stderr);
  assert.doesNotMatch(result.stdout, /\bPASS\b/);
  assert.match(result.stdout, /rerun the bound tier in full/);
  const base = path.join(f.root, ".local/failure-gate/lock-recovery");
  const names = await readdir(base);
  assert.equal(names.length, 1);
  assert.ok(names[0].endsWith(`-${f.id}.lock`));
  const destination = path.join(base, names[0]);
  assert.deepEqual(await readFile(path.join(destination, path.basename(f.lock))), f.bytes);
  const audit = JSON.parse(await readFile(path.join(destination, "recovery.json"), "utf8"));
  assert.equal(audit.reason, "Standing authorization: previous-boot fixture");
  assert.equal(audit.lockSha256, createHash("sha256").update(f.bytes).digest("hex"));
  assert.equal(audit.recordedBootId, f.owner.bootId);
  assert.equal(audit.currentBootId, f.current.bootId);
  await assert.rejects(readFile(f.lock), /ENOENT/);
  const release = await acquireTaskLock(f.root, f.id);
  assert.equal(JSON.parse(await readFile(f.lock)).bootId, f.current.bootId);
  await release();
  assert.deepEqual(await readFile(f.record), before);
});

test("same-boot, legacy, corrupt and unrecognized gate locks block without mutation", async (t) => {
  for (const kind of ["same-boot", "legacy", "corrupt", "unrecognized"]) {
    await t.test(kind, async (t) => {
      const f = await fixture(t);
      const owner = { ...f.owner };
      if (kind === "same-boot") owner.bootId = f.current.bootId;
      if (kind === "legacy") delete owner.bootId;
      if (kind === "unrecognized") owner.mode = "unknown-tool";
      const bytes = Buffer.from(kind === "corrupt" ? "{" : JSON.stringify(owner));
      await writeFile(f.lock, bytes);
      const record = await readFile(f.record);
      await assert.rejects(recoverGateLock(f.root, { lock: f.lock, reason: "Standing authorization fixture" }));
      assert.deepEqual(await readFile(f.lock), bytes);
      assert.deepEqual(await readFile(f.record), record);
      await assert.rejects(readdir(path.join(f.root, ".local/failure-gate/lock-recovery")), /ENOENT/);
    });
  }
});

test("recovery refuses non-task paths, symlinks and missing reasons", async (t) => {
  const f = await fixture(t);
  await assert.rejects(recoverGateLock(f.root, { lock: f.lock, reason: " " }), /requires/);
  const elsewhere = path.join(f.root, `${f.id}.lock`);
  await writeFile(elsewhere, f.bytes);
  await assert.rejects(recoverGateLock(f.root, { lock: elsewhere, reason: "fixture" }), /exact project task lock/);
  await rm(f.lock);
  await symlink(elsewhere, f.lock);
  await assert.rejects(recoverGateLock(f.root, { lock: f.lock, reason: "fixture" }));
  assert.deepEqual(await readFile(elsewhere), f.bytes);
});

test("concurrent recovery and acquisition preserve a new owner and produce exactly one quarantine", async (t) => {
  const f = await fixture(t);
  const attempts = await Promise.allSettled([
    recoverGateLock(f.root, { lock: f.lock, reason: "Standing authorization racer one" }),
    recoverGateLock(f.root, { lock: f.lock, reason: "Standing authorization racer two" }),
    acquireTaskLock(f.root, f.id),
  ]);
  assert.equal(attempts.slice(0, 2).filter(x => x.status === "fulfilled").length, 1);
  const release = attempts[2].status === "fulfilled"
    ? attempts[2].value : await acquireTaskLock(f.root, f.id);
  assert.equal(JSON.parse(await readFile(f.lock)).bootId, f.current.bootId);
  const dirs = await readdir(path.join(f.root, ".local/failure-gate/lock-recovery"));
  assert.equal(dirs.length, 1);
  const moved = await readFile(path.join(f.root, ".local/failure-gate/lock-recovery", dirs[0], path.basename(f.lock)));
  assert.deepEqual(moved, f.bytes);
  await release();
});

test("an uncertain transition guard blocks recovery without touching the original lock", async (t) => {
  const f = await fixture(t);
  await writeFile(`${f.lock}.transition`, "uncertain guard fixture");
  await assert.rejects(recoverGateLock(f.root, { lock: f.lock, reason: "fixture" }), /transition is blocked/);
  assert.deepEqual(await readFile(f.lock), f.bytes);
  assert.equal(await readFile(`${f.lock}.transition`, "utf8"), "uncertain guard fixture");
});

test("recover CLI rejects missing or duplicate arguments without dispatch", async (t) => {
  const f = await fixture(t);
  const cli = await installCli(f.root);
  for (const args of [
    ["recover", "--lock", f.lock],
    ["recover", "--lock", f.lock, "--lock", f.lock, "--reason", "fixture"],
  ]) {
    const result = spawnSync(process.execPath, [cli, ...args], { encoding: "utf8", timeout: 8000 });
    assert.notEqual(result.status, 0);
    assert.doesNotMatch(result.stdout, /\bPASS\b/);
    assert.deepEqual(await readFile(f.lock), f.bytes);
  }
});
