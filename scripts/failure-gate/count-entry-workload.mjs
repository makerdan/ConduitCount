import { access, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";

export const suiteRoots = [
  "artifacts/api-server/test",
  "artifacts/api-server/src/routes",
  "artifacts/pipeyard-count/tests",
  "artifacts/pipeyard-count/src/lib",
  "scripts/port-authority/tests",
];
export const requiredSuites = [
  "artifacts/api-server/src/routes/pipeyard.test.ts",
  "artifacts/api-server/src/routes/pipeyardCountTotals.test.ts",
  "artifacts/api-server/test/pipeyardPrivateCopy.test.mjs",
  "artifacts/pipeyard-count/tests/supplied-catalog.test.mjs",
  "artifacts/pipeyard-count/tests/catalog-card.test.mjs",
  "artifacts/pipeyard-count/src/lib/catalog-import.test.ts",
  "scripts/port-authority/tests/health.test.mjs",
  "scripts/port-authority/tests/runtime.test.mjs",
];
export const portAuthoritySuites = [
  "scripts/port-authority/tests/health.test.mjs",
  "scripts/port-authority/tests/runtime.test.mjs",
];
export const portAuthorityPackage = ".agents/skills/port-authority/tests/hardening.test.mjs";

export async function discoverSuites(root) {
  async function walk(relative) {
    const entries = await readdir(path.join(root, relative), { withFileTypes: true });
    const files = await Promise.all(entries.map(async (entry) => {
      const name = path.posix.join(relative, entry.name);
      if (entry.isDirectory() && entry.name !== "node_modules") return walk(name);
      return entry.isFile() && /\.test\.(mjs|ts|tsx)$/.test(entry.name) ? [name] : [];
    }));
    return files.flat().sort();
  }
  const groups = await Promise.all(suiteRoots.map(async (directory) => {
    const files = await walk(directory);
    if (!files.length) throw new Error(`Required regression root has no suites: ${directory}`);
    return files;
  }));
  const files = groups.flat();
  for (const required of requiredSuites) {
    if (!files.includes(required)) throw new Error(`Required regression suite is absent: ${required}`);
  }
  return {
    api: groups.slice(0, 2).flat(),
    ui: groups.slice(2, 4).flat(),
    runtime: groups[4],
  };
}

function command(root, args) {
  console.log(`[count-entry] pnpm ${args.join(" ")}`);
  return new Promise((resolve, reject) => {
    // Inherit the Failure Gate process group: its sealed timeout and cleanup
    // supervise the build and every test child, without detached processes.
    const child = spawn("pnpm", args, {
      cwd: root, stdio: "inherit",
      // Build/SSR metadata only: no listening server or managed-service change.
      env: { ...process.env, PORT: process.env.PORT ?? "5001",
        BASE_PATH: process.env.BASE_PATH ?? "/" },
    });
    child.once("error", reject);
    child.once("exit", (code, signal) => {
      if (code === 0 && !signal) resolve();
      else reject(new Error(`Workload step failed (exit ${code}, signal ${signal})`));
    });
  });
}

export async function runCountEntryWorkload(root) {
  // Discover before building so a deleted suite cannot turn into build-only PASS.
  const suites = await discoverSuites(root);
  for (const file of [...portAuthoritySuites, portAuthorityPackage,
    ".agents/skills/port-authority/tests/core.test.mjs"]) {
    await access(path.join(root, file));
  }
  await command(root, ["run", "build"]);
  await command(root, ["run", "test:db-schema-push"]);
  for (const [label, files] of Object.entries(suites)) {
    console.log(`[count-entry] ${label}: ${files.length} discovered suites\n${files.join("\n")}`);
    // Use the API package's existing tsx dependency for both TS and MJS suites.
    // The UI group owns multiple Chromium/Vite fixtures; run those test files
    // sequentially to avoid multiplying their browser and server resource use.
    await command(root, ["--filter", "@workspace/api-server", "exec", "tsx", "--test",
      ...(label === "ui" ? ["--test-concurrency=1"] : []),
      ...files.map((file) => path.join(root, file))]);
  }
  // The canonical package owns its private fixture supervisor and includes core
  // and stage-specific clock-reversal cases. Do not filter or wrap it in the
  // application's shared lease: its temporary resources are independent.
  await command(root, ["exec", "node", portAuthorityPackage, "--supervised"]);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
  runCountEntryWorkload(root).catch((error) => {
    console.error(`[count-entry] FAIL: ${error.message}`);
    process.exitCode = 1;
  });
}
