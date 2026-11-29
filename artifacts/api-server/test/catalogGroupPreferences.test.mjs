import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { createServer as createTcpServer } from "node:net";
import { mkdtemp, mkdir, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../../");

function run(command, args, env = process.env, timeout = 90_000) {
  const result = spawnSync(command, args, {
    cwd: projectRoot,
    env,
    encoding: "utf8",
    timeout,
  });
  assert.ifError(result.error);
  assert.equal(
    result.status,
    0,
    `${command} ${args.join(" ")} failed:\n${result.stdout}\n${result.stderr}`,
  );
}

async function freePort() {
  const server = createTcpServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const { port } = address;
  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  return port;
}

async function waitForPostgres(child, port) {
  const deadline = Date.now() + 30_000;
  let launchError;
  child.once("error", error => { launchError = error; });
  while (Date.now() < deadline) {
    assert.ifError(launchError);
    assert.equal(child.exitCode, null, "disposable PostgreSQL exited before becoming ready");
    assert.equal(child.signalCode, null, "disposable PostgreSQL stopped before becoming ready");
    const ready = spawnSync("pg_isready", [
      "-h", "127.0.0.1", "-p", String(port), "-U", "postgres", "-t", "1",
    ], { encoding: "utf8", timeout: 2_000, stdio: "ignore" });
    if (ready.status === 0) return;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.fail("disposable PostgreSQL did not become ready within 30 seconds");
}

async function stopPostgres(child) {
  if (!child.pid || child.exitCode !== null || child.signalCode !== null) return;
  const exitPromise = once(child, "exit").then(() => true);
  const waitForExit = async () => {
    let timer;
    const finished = await Promise.race([
      exitPromise,
      new Promise(resolve => { timer = setTimeout(() => resolve(false), 10_000); }),
    ]);
    if (timer) clearTimeout(timer);
    return finished;
  };
  child.kill("SIGTERM");
  if (await waitForExit()) return;
  child.kill("SIGKILL");
  assert.ok(await waitForExit(), "disposable PostgreSQL did not stop after bounded cleanup");
}

test("catalog group preferences persist per user and Yard without changing shared data", {
  timeout: 300_000,
}, async () => {
  const tempRoot = await mkdtemp(path.join("/tmp", "catalog-group-preferences-pg-"));
  const dataDir = path.join(tempRoot, "data");
  const socketDir = path.join(tempRoot, "socket");
  const port = await freePort();
  const databaseUrl = `postgresql://postgres@127.0.0.1:${port}/postgres`;
  const ignoredRuntimeUrl = `postgresql://ignored@127.0.0.1:${port}/unused`;
  const originalDatabaseUrl = process.env.DATABASE_URL;
  let pool;
  let server;
  let postgres;

  try {
    run("initdb", [
      "-D", dataDir, "-U", "postgres", "--auth=trust", "--no-locale",
      "--encoding=UTF8", "--no-instructions",
    ]);
    await mkdir(socketDir);
    postgres = spawn("postgres", [
      "-D", dataDir, "-h", "127.0.0.1", "-p", String(port), "-k", socketDir, "-F",
    ], { cwd: projectRoot, stdio: "ignore" });
    await waitForPostgres(postgres, port);

    const pushEnv = {
      ...process.env,
      DATABASE_URL: ignoredRuntimeUrl,
      DATABASE_SCHEMA_PUSH_URL: databaseUrl,
      DATABASE_SCHEMA_PUSH_TARGET: "development",
    };
    run("pnpm", ["--filter", "@workspace/db", "run", "push"], pushEnv);

    process.env.DATABASE_URL = databaseUrl;
    const [{ pool: isolatedPool }, { default: express }, { default: pipeyardRouter }] = await Promise.all([
      import("@workspace/db"),
      import("express"),
      import("../src/routes/pipeyard.ts"),
    ]);
    pool = isolatedPool;

    const owner = `preferences-owner-${randomUUID()}`;
    const member = `preferences-member-${randomUUID()}`;
    const outsider = `preferences-outsider-${randomUUID()}`;
    const workspaceA = randomUUID();
    const workspaceB = randomUUID();
    const customA = randomUUID();
    const customB = randomUUID();
    const itemId = randomUUID();
    const sessionId = randomUUID();
    await pool.query(
      "INSERT INTO yard_workspaces (id, name) VALUES ($1, 'Preference Yard A'), ($2, 'Preference Yard B')",
      [workspaceA, workspaceB],
    );
    await pool.query(
      `INSERT INTO yard_workspace_members (workspace_id, user_id, role)
       VALUES ($1, $3, 'owner'), ($1, $4, 'member'), ($2, $3, 'owner')`,
      [workspaceA, workspaceB, owner, member],
    );
    await pool.query(
      `INSERT INTO yard_items (id, user_id, workspace_id, vendor, sku, description, unit_length)
       VALUES ($1, $2, $3, 'Fixture', 'PREFERENCE-ITEM', 'Preserve catalog row', 10)`,
      [itemId, owner, workspaceA],
    );
    await pool.query(
      "INSERT INTO yard_personal_preferences (user_id, name, default_count_method) VALUES ($1, 'Owner Yard', 'sticks')",
      [owner],
    );
    await pool.query(
      `INSERT INTO yard_count_sessions (id, user_id, workspace_id, title, count_date)
       VALUES ($1, $2, $3, 'Unchanged count fixture', '2026-11-22')`,
      [sessionId, owner, workspaceA],
    );
    await pool.query(
      `INSERT INTO yard_count_lines (session_id, item_id, primary_singles, unit_length_snapshot, entry_note)
       VALUES ($1, $2, 17, 10, 'Keep count data unchanged')`,
      [sessionId, itemId],
    );

    let actor = owner;
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      const auth = Object.assign(
        () => ({ userId: actor, tokenType: "session_token" }),
        { [Symbol.for("@clerk/express.auth")]: true },
      );
      Object.assign(req, { auth });
      next();
    });
    app.use("/api", pipeyardRouter);
    server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const origin = `http://127.0.0.1:${address.port}`;
    const request = async (method = "GET", body, workspaceId = workspaceA, query = "") => {
      const response = await fetch(`${origin}/api/yard/catalog-group-preferences${query}`, {
        method,
        headers: {
          "content-type": "application/json",
          ...(workspaceId ? { "x-workspace-id": workspaceId } : {}),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(10_000),
      });
      const text = await response.text();
      return { status: response.status, body: text ? JSON.parse(text) : null };
    };
    const save = (groupId, expanded, workspaceId = workspaceA) =>
      request("PUT", { groupId, expanded }, workspaceId);
    const read = (workspaceId = workspaceA) => request("GET", undefined, workspaceId);
    const layout = {
      groups: [{ id: customA, name: "Special" }],
      assignments: [],
      groupOrderMode: "default",
      groupOrder: [],
      itemOrders: [],
    };
    const layoutResponse = await fetch(`${origin}/api/yard/catalog-layout`, {
      method: "PUT",
      headers: { "content-type": "application/json", "x-workspace-id": workspaceA },
      body: JSON.stringify({ expectedRevision: 0, layout }),
      signal: AbortSignal.timeout(10_000),
    });
    assert.equal(layoutResponse.status, 200);
    const layoutBResponse = await fetch(`${origin}/api/yard/catalog-layout`, {
      method: "PUT",
      headers: { "content-type": "application/json", "x-workspace-id": workspaceB },
      body: JSON.stringify({
        expectedRevision: 0,
        layout: { ...layout, groups: [{ id: customB, name: "Other special" }] },
      }),
      signal: AbortSignal.timeout(10_000),
    });
    assert.equal(layoutBResponse.status, 200);

    const layoutBefore = (await pool.query(
      "SELECT workspace_id, user_id, revision, layout FROM yard_catalog_layouts ORDER BY workspace_id",
    )).rows;
    const itemsBefore = (await pool.query(
      "SELECT id, user_id, workspace_id, vendor, sku, description, unit_length FROM yard_items WHERE id = $1",
      [itemId],
    )).rows;
    const personalSettingsBefore = (await pool.query(
      "SELECT user_id, name, default_count_method FROM yard_personal_preferences WHERE user_id = $1",
      [owner],
    )).rows;
    const countBefore = (await pool.query(
      `SELECT session_id, item_id, primary_singles, unit_length_snapshot, entry_note
       FROM yard_count_lines WHERE session_id = $1`,
      [sessionId],
    )).rows;

    assert.deepEqual(await read(), { status: 200, body: { expandedGroupIds: [] } },
      "absent preferences default to collapsed");
    assert.deepEqual(await save("auto:EMT", true), {
      status: 200, body: { groupId: "auto:EMT", expanded: true },
    });
    assert.deepEqual(await save(customA, true), {
      status: 200, body: { groupId: customA, expanded: true },
    }, "custom stable group IDs are accepted from the selected Yard layout");
    assert.deepEqual((await read()).body.expandedGroupIds.sort(), [customA, "auto:EMT"].sort());
    assert.equal((await save("auto:EMT", false)).status, 200);
    assert.deepEqual(await read(), { status: 200, body: { expandedGroupIds: [customA] } },
      "closing one group preserves the other saved choice");

    actor = member;
    assert.deepEqual(await read(), { status: 200, body: { expandedGroupIds: [] } },
      "a second member starts with independent choices in the same shared Yard");
    assert.equal((await save("auto:EMT", true)).status, 200);
    assert.deepEqual((await read()).body.expandedGroupIds, ["auto:EMT"]);
    actor = owner;
    assert.deepEqual(await read(), { status: 200, body: { expandedGroupIds: [customA] } },
      "one member's writes do not overwrite another member's choices");

    assert.deepEqual(await read(workspaceB), { status: 200, body: { expandedGroupIds: [] } },
      "the same account starts closed in a different Yard");
    assert.equal((await save(customA, true, workspaceB)).status, 400,
      "a group from another Yard is rejected");
    assert.equal((await save(customB, true, workspaceA)).status, 400,
      "a foreign custom group is rejected");
    assert.deepEqual((await read(workspaceB)).body.expandedGroupIds, []);

    assert.deepEqual(await read(null), { status: 200, body: { expandedGroupIds: [] } },
      "personal and shared Yard preferences are separate");
    assert.equal((await save("auto:IMC", true, null)).status, 200);
    assert.deepEqual((await read(null)).body.expandedGroupIds, ["auto:IMC"]);
    actor = member;
    assert.deepEqual(await read(null), { status: 200, body: { expandedGroupIds: [] } },
      "personal preferences are scoped to the account as well");

    actor = outsider;
    assert.equal((await read()).status, 404, "nonmembers cannot read another Yard's group preferences");
    assert.equal((await save("auto:EMT", true)).status, 404, "nonmembers cannot write another Yard's preferences");
    actor = null;
    assert.equal((await read()).status, 401, "anonymous preference reads are denied");
    assert.equal((await save("auto:EMT", true)).status, 401, "anonymous preference writes are denied");
    actor = owner;
    assert.equal((await save("auto:EMT", "yes")).status, 400, "malformed preference values are rejected");
    assert.equal((await request("GET", undefined, workspaceA, "?userId=member")).status, 400,
      "clients cannot target another account through query parameters");
    assert.equal((await request("PUT", { groupId: "auto:EMT", expanded: false, userId: member })).status, 200,
      "an extra target identity is ignored; the signed-in account remains authoritative");
    assert.deepEqual((await read()).body.expandedGroupIds, [customA],
      "rejected writes leave the owner's existing choice unchanged");
    actor = member;
    assert.deepEqual((await read()).body.expandedGroupIds, ["auto:EMT"],
      "a body-supplied target identity cannot change another member's choice");

    await pool.query("DELETE FROM yard_workspace_members WHERE workspace_id = $1 AND user_id = $2", [workspaceA, member]);
    actor = member;
    assert.equal((await read()).status, 404, "a removed member loses preference access");
    assert.equal((await save("auto:EMT", false)).status, 404, "a removed member cannot alter saved preferences");

    assert.deepEqual(
      (await pool.query("SELECT workspace_id, user_id, revision, layout FROM yard_catalog_layouts ORDER BY workspace_id")).rows,
      layoutBefore,
      "preference writes leave shared group layout and its revision untouched",
    );
    assert.deepEqual(
      (await pool.query(
        "SELECT id, user_id, workspace_id, vendor, sku, description, unit_length FROM yard_items WHERE id = $1",
        [itemId],
      )).rows,
      itemsBefore,
      "preference writes leave catalog records untouched",
    );
    assert.deepEqual(
      (await pool.query(
        "SELECT user_id, name, default_count_method FROM yard_personal_preferences WHERE user_id = $1",
        [owner],
      )).rows,
      personalSettingsBefore,
      "preference writes leave Yard names and counting defaults untouched",
    );
    assert.deepEqual(
      (await pool.query(
        `SELECT session_id, item_id, primary_singles, unit_length_snapshot, entry_note
         FROM yard_count_lines WHERE session_id = $1`,
        [sessionId],
      )).rows,
      countBefore,
      "preference writes leave saved count data untouched",
    );
    const stored = await pool.query(
      `SELECT user_id, workspace_id, group_id, expanded
       FROM yard_catalog_group_preferences
       ORDER BY user_id, workspace_id NULLS FIRST, group_id`,
    );
    assert.equal(stored.rows.length, 3, "writes remain isolated by account and selected Yard");
  } finally {
    if (server) {
      server.closeAllConnections();
      await new Promise(resolve => server.close(resolve));
    }
    await pool?.end();
    if (postgres) await stopPostgres(postgres);
    await rm(tempRoot, { recursive: true, force: true });
    if (originalDatabaseUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = originalDatabaseUrl;
  }
});
