import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

// A real bounded foreground child; never borrows or mutates the workspace DB.
export async function isolatedPostgres() {
  const directory = await mkdtemp(path.join(tmpdir(), "account-lifecycle-pg-"));
  const socket = createServer().listen(0, "127.0.0.1");
  await once(socket, "listening");
  const address = socket.address();
  assert.ok(address && typeof address !== "string");
  const port = address.port;
  await new Promise<void>(resolve => socket.close(() => resolve()));
  const run = (command: string, args: string[], env = process.env) => {
    const result = spawnSync(command, args, { env, encoding: "utf8", timeout: 90000 });
    assert.ifError(result.error);
    assert.equal(result.status, 0, `${command}: ${result.stdout}\n${result.stderr}`);
  };
  run("initdb", ["-D", `${directory}/data`, "-U", "postgres", "--auth=trust", "--no-locale", "--encoding=UTF8", "--no-instructions"]);
  await mkdir(`${directory}/socket`);
  const child = spawn("postgres", ["-D", `${directory}/data`, "-h", "127.0.0.1", "-p", String(port), "-k", `${directory}/socket`, "-F"], { stdio: "ignore" });
  const exit = once(child, "exit");
  const stop = async () => {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill("SIGTERM");
      let timer: ReturnType<typeof setTimeout> | undefined;
      const stopped = await Promise.race([exit.then(() => true), new Promise<boolean>(resolve => { timer = setTimeout(() => resolve(false), 10000); })]);
      clearTimeout(timer);
      if (!stopped) { child.kill("SIGKILL"); await exit; }
    }
    await rm(directory, { recursive: true, force: true });
  };
  try {
    let ready = false;
    for (let attempt = 0; attempt < 150; attempt++) {
      assert.equal(child.exitCode, null);
      if (spawnSync("pg_isready", ["-h", "127.0.0.1", "-p", String(port), "-t", "1"], { timeout: 2000, stdio: "ignore" }).status === 0) { ready = true; break; }
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    assert.ok(ready, "PostgreSQL must become ready within a bounded interval");
    const url = `postgresql://postgres@127.0.0.1:${port}/postgres`;
    const pushSchema = () => run("pnpm", ["--filter", "@workspace/db", "run", "push"], {
      ...process.env, DATABASE_URL: `postgresql://ignored@127.0.0.1:${port}/unused`,
      DATABASE_SCHEMA_PUSH_URL: url, DATABASE_SCHEMA_PUSH_TARGET: "development",
    });
    pushSchema();
    return { url, stop, pushSchema };
  } catch (error) { await stop(); throw error; }
}
