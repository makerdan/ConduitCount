#!/usr/bin/env node
// Native references are retry keys, never Unified identities or approval evidence.
import { mkdir, open, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GateError, atomicWrite, prepareDraft, provisionTask, readSealedTask, sha256 } from "./core.mjs";

export async function admitNativeDraft(root, nativeRef, input) {
  if (typeof nativeRef !== "string" || !/^#?[1-9]\d*$/.test(nativeRef)) {
    throw new GateError("Supply the actual native task reference, not a title or a Unified ID.");
  }
  nativeRef = nativeRef.replace(/^#/, "");
  await prepareDraft(root, input);
  const claimPath = path.join(root, ".local/failure-gate/native-drafts", `${nativeRef}.json`);
  const candidateHash = sha256(JSON.stringify(input));
  await mkdir(path.dirname(claimPath), { recursive: true });
  let handle;
  try {
    handle = await open(claimPath, "wx");
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
    let claim;
    try { claim = JSON.parse(await readFile(claimPath, "utf8")); }
    catch { throw new GateError(`Interrupted native admission at ${claimPath}. Preserve the claim and reservations; reconcile this task before retrying. Do not delete it or mint a replacement.`); }
    if (claim.candidateHash !== candidateHash || !claim.id) {
      throw new GateError(`Native draft ${nativeRef} has an existing or interrupted admission. Preserve ${claimPath}; inspect its identity and use a supported amendment for changes. No replacement was provisioned.`);
    }
    const sealed = await readSealedTask(root, claim.id);
    // Never silently reuse a later amendment for an old candidate.
    if (sealed.record.revision !== 1) {
      throw new GateError(`Task ${claim.id} has been amended. Use its current sealed revision and execution preflight, not the original draft.`);
    }
    return sealed;
  }
  try {
    await handle.writeFile(JSON.stringify({ nativeRef, candidateHash, state: "PREPARING" }));
    await handle.sync();
  } finally { await handle.close(); }
  const result = await provisionTask(root, input, {
    onReserved: id => atomicWrite(claimPath, JSON.stringify({ nativeRef, candidateHash, id, state: "RESERVED" })),
  });
  // A crash here is recoverable by reading the recorded ID, not re-provisioning.
  return readSealedTask(root, result.id);
}

async function main() {
  const [mode, file, nativeRef] = process.argv.slice(2);
  if (!["prepare", "admit"].includes(mode) || !file || (mode === "admit" && !nativeRef)) {
    throw new GateError("Usage: native-draft.mjs prepare <candidate.json> | admit <candidate.json> <native-ref>");
  }
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
  const input = JSON.parse(await readFile(file, "utf8"));
  if (mode === "prepare") {
    const prepared = await prepareDraft(root, input);
    console.log(JSON.stringify({ status: "UNADMITTED_NATIVE_DRAFT", candidate: input,
      skillRevision: prepared.skillHash, tierDefinition: prepared.tier,
      baselineEntries: prepared.declarations, execution: "First-action preflight and local admission required; no implementation or workloads authorized." }, null, 2));
  } else {
    const { record } = await admitNativeDraft(root, nativeRef, input);
    console.log(JSON.stringify({ id: record.id, revision: record.revision, plan: record.localPlanPath, tier: record.validation.tier }));
  }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    console.error(`Native draft ${error.state ?? "BLOCKED"}: ${error.message}\nExecution must stop. Resolve write capability in the execution environment; inspect existing claims/reservations before retrying. Planning may use supported native task-file/publication tools without ledger writes.`);
    process.exitCode = 1;
  });
}
