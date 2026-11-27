import { mkdir, open, lstat, unlink } from "node:fs/promises";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { gateLockOwnerIdentity } from "./owner-identity.mjs";

export const taskIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function taskLockPath(root, id) {
  if (!taskIdPattern.test(id)) throw new Error("A task lock requires a provisioned UUID.");
  return path.join(path.resolve(root), ".local/failure-gate/locks", `${id}.lock`);
}

export async function assertLocalDirectories(root, directory) {
  const relative = path.relative(path.resolve(root), directory);
  if (relative.startsWith("..") || path.isAbsolute(relative)) throw new Error("Lock path escapes the project.");
  let current = path.resolve(root);
  for (const part of relative.split(path.sep).filter(Boolean)) {
    current = path.join(current, part);
    const stat = await lstat(current);
    if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error(`Unsafe gate directory: ${current}`);
  }
}

// Same exclusive-file mechanism as the task lock, held only over create,
// release, or recovery. Never reclaim this guard by age or guessed ownership.
export async function withTaskLockTransition(lockPath, action) {
  const guardPath = `${lockPath}.transition`;
  let guard;
  const deadline = performance.now() + 1000;
  while (!guard) {
    try {
      guard = await open(guardPath, "wx", 0o600);
    } catch (error) {
      if (error.code !== "EEXIST" || performance.now() >= deadline) {
        throw new Error(`Gate lock transition is blocked at ${guardPath}: ${error.message}`);
      }
      await delay(10);
    }
  }
  try {
    await guard.writeFile(JSON.stringify(await gateLockOwnerIdentity()));
    await guard.sync();
    return await action();
  } finally {
    await guard.close();
    await unlink(guardPath);
  }
}

export async function acquireGateTaskLock(root, id, mode) {
  const lockPath = taskLockPath(root, id);
  await mkdir(path.dirname(lockPath), { recursive: true });
  await assertLocalDirectories(root, path.dirname(lockPath));
  let lock;
  await withTaskLockTransition(lockPath, async () => {
    try {
      lock = await open(lockPath, "wx", 0o600);
      await lock.writeFile(JSON.stringify({
        ...await gateLockOwnerIdentity(), taskId: id,
        ...(mode ? { mode } : {}), startedAt: new Date().toISOString(),
      }));
      await lock.sync();
    } catch (error) {
      if (lock) {
        await lock.close();
        await unlink(lockPath);
      }
      throw error;
    }
  });
  return async () => {
    try {
      await withTaskLockTransition(lockPath, async () => {
        const held = await lock.stat();
        const current = await lstat(lockPath);
        if (held.ino !== current.ino || held.dev !== current.dev || !current.isFile()) {
          throw new Error("Gate lock identity changed; refusing to remove another owner's lock.");
        }
        await unlink(lockPath);
      });
    } finally {
      await lock.close();
    }
  };
}
