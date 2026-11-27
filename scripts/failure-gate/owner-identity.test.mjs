import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { gateLockOwnerIdentity, gateLockOwnerFromPreviousBoot } from "./owner-identity.mjs";
import { acquireTaskLock } from "./runner-state.mjs";

async function fixture(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), "gate-owner-identity-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const id = randomUUID();
  const release = await acquireTaskLock(root, id);
  const lock = path.join(root, ".local/failure-gate/locks", `${id}.lock`);
  const owner = JSON.parse(await readFile(lock, "utf8"));
  return { root, id, release, lock, owner };
}

test("new gate locks record current process boot and start time", async (t) => {
  const f = await fixture(t);
  assert.equal(f.owner.pid, process.pid);
  assert.equal(f.owner.taskId, f.id);
  assert.deepEqual(
    { pid: f.owner.pid, bootId: f.owner.bootId, startTime: f.owner.startTime },
    await gateLockOwnerIdentity(),
  );
  assert.match(f.owner.bootId, /^[0-9a-f-]{36}$/);
  assert.match(f.owner.startTime, /^\d+$/);
  await f.release();
});

test("previous-boot owner gives death proof even for a currently reused live PID; no automatic recovery", async (t) => {
  const f = await fixture(t);
  let previous = randomUUID();
  while (previous === f.owner.bootId) previous = randomUUID();
  const owner = { ...f.owner, bootId: previous };
  const bytes = JSON.stringify(owner);
  await writeFile(f.lock, bytes);
  assert.equal(await gateLockOwnerFromPreviousBoot(owner), true);
  // The proof does not add a reclaim route or change exclusive acquisition.
  await assert.rejects(acquireTaskLock(f.root, f.id), /already active|owner repair/);
  assert.equal(await readFile(f.lock, "utf8"), bytes);
  await f.release();
});

test("same-boot live owner still blocks and preserves its lock", async (t) => {
  const f = await fixture(t);
  const before = await readFile(f.lock);
  assert.equal(await gateLockOwnerFromPreviousBoot(f.owner), false);
  await assert.rejects(acquireTaskLock(f.root, f.id), /already active|owner repair/);
  assert.deepEqual(await readFile(f.lock), before);
  await f.release();
});

test("legacy record without bootId keeps existing blocking behavior and exact bytes", async (t) => {
  const f = await fixture(t);
  const legacy = { pid: process.pid, taskId: f.id, startedAt: f.owner.startedAt };
  const bytes = JSON.stringify(legacy);
  await writeFile(f.lock, bytes);
  assert.equal(await gateLockOwnerFromPreviousBoot(legacy), false);
  await assert.rejects(acquireTaskLock(f.root, f.id), /already active|owner repair/);
  assert.equal(await readFile(f.lock, "utf8"), bytes);
  assert.equal(await gateLockOwnerFromPreviousBoot({ bootId: "unknown" }), false);
  await f.release();
});
