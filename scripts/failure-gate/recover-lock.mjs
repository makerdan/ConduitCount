import { constants } from "node:fs";
import { open, mkdir, rename } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
import { gateLockOwnerIdentity } from "./owner-identity.mjs";
import { assertLocalDirectories, taskLockPath, withTaskLockTransition } from "./task-lock.mjs";

const bootPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

async function readRecognizedLock(lockPath, taskId, currentBootId) {
  const handle = await open(lockPath, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size < 1 || stat.size > 16384 || stat.nlink !== 1 ||
        (process.getuid && stat.uid !== process.getuid())) {
      throw new Error("Unrecognized gate lock file; recovery blocked.");
    }
    const bytes = await handle.readFile();
    if (bytes.length > 16384) throw new Error("Oversized gate lock; recovery blocked.");
    const owner = JSON.parse(bytes.toString("utf8"));
    const allowed = ["pid", "bootId", "startTime", "taskId", "startedAt", "mode"];
    if (!owner || Array.isArray(owner) || typeof owner !== "object" ||
        Object.keys(owner).some(key => !allowed.includes(key)) ||
        !Number.isSafeInteger(owner.pid) || owner.pid < 1 ||
        owner.taskId !== taskId || typeof owner.bootId !== "string" ||
        !bootPattern.test(owner.bootId) ||
        !(owner.startTime === null || (typeof owner.startTime === "string" && /^\d+$/.test(owner.startTime))) ||
        typeof owner.startedAt !== "string" || !Number.isFinite(Date.parse(owner.startedAt)) ||
        (owner.mode !== undefined && !["amendment", "legacy-local-migration"].includes(owner.mode))) {
      throw new Error("Corrupt, legacy or unrecognized gate owner record; recovery blocked.");
    }
    if (owner.bootId.toLowerCase() === currentBootId) {
      throw new Error("Same-boot gate lock: recovery remains owner-directed and is blocked by this command.");
    }
    return { bytes, owner };
  } finally {
    await handle.close();
  }
}

async function syncDirectory(directory) {
  const handle = await open(directory, "r");
  try { await handle.sync(); } finally { await handle.close(); }
}

export async function recoverGateLock(root, { lock, reason }) {
  if (typeof lock !== "string" || typeof reason !== "string" || !reason.trim() || reason.length > 4096) {
    throw new Error("Recovery requires --lock <exact task lock> and --reason <text>.");
  }
  const lockPath = path.resolve(root, lock);
  const name = path.basename(lockPath);
  const id = name.endsWith(".lock") ? name.slice(0, -5) : "";
  if (lockPath !== taskLockPath(root, id)) throw new Error("Recovery accepts only an exact project task lock.");
  await assertLocalDirectories(root, path.dirname(lockPath));
  const { bootId: currentBootId } = await gateLockOwnerIdentity();
  if (!currentBootId) throw new Error("Current host boot ID unavailable; recovery blocked.");
  // Reject common blocked cases without competing with a live owner's release.
  await readRecognizedLock(lockPath, id, currentBootId);
  return withTaskLockTransition(lockPath, async () => {
    // Re-read under the same transition guard used by every lock writer.
    const { bytes, owner } = await readRecognizedLock(lockPath, id, currentBootId);
    const base = path.join(path.resolve(root), ".local/failure-gate/lock-recovery");
    await mkdir(base, { recursive: true, mode: 0o700 });
    await assertLocalDirectories(root, base);
    const timestamp = new Date().toISOString();
    const directory = path.join(base, `${timestamp.replace(/[:.]/g, "-")}-${name}`);
    await mkdir(directory, { mode: 0o700 }); // exclusive; never overwrite an earlier quarantine
    const report = {
      reason: reason.trim(),
      lockSha256: createHash("sha256").update(bytes).digest("hex"),
      recordedBootId: owner.bootId,
      currentBootId,
      taskId: id,
      recoveredAt: timestamp,
    };
    // Durable audit intent precedes the move. A completed quarantine has BOTH
    // this record and the unchanged lock; partial directories are not success.
    const audit = await open(path.join(directory, "recovery.json"), "wx", 0o600);
    try { await audit.writeFile(`${JSON.stringify(report, null, 2)}\n`); await audit.sync(); }
    finally { await audit.close(); }
    await syncDirectory(directory);
    await syncDirectory(base);
    await rename(lockPath, path.join(directory, name));
    await syncDirectory(directory);
    await syncDirectory(path.dirname(lockPath));
    return { directory, ...report };
  });
}
