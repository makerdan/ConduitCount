// Recovery identity only. Never task admission or permission to remove a lock.
import { readFile } from "node:fs/promises";

const bootPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

async function currentBootId() {
  const value = await readFile("/proc/sys/kernel/random/boot_id", "utf8").catch(() => "");
  return bootPattern.test(value.trim()) ? value.trim().toLowerCase() : null;
}

export async function gateLockOwnerIdentity() {
  const stat = await readFile(`/proc/${process.pid}/stat`, "utf8").catch(() => "");
  const start = stat.slice(stat.lastIndexOf(")") + 2).split(" ")[19];
  return {
    pid: process.pid,
    bootId: await currentBootId(),
    startTime: /^\d+$/.test(start ?? "") ? start : null,
  };
}

// This checkout has no stopped-lock recovery command. Expose only the narrow
// read-only proof; acquisition still rejects ALL existing locks. Legacy,
// same-boot, malformed and unavailable identities provide no new death proof.
export async function gateLockOwnerFromPreviousBoot(owner) {
  if (typeof owner?.bootId !== "string" || !bootPattern.test(owner.bootId)) return false;
  const bootId = await currentBootId();
  return bootId !== null && owner.bootId.toLowerCase() !== bootId;
}
