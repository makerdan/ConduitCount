import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { createServer as createTcpServer } from "node:net";
import type { Server } from "node:http";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../../");

function run(command: string, args: string[], env = process.env, timeout = 90000, stdio: "pipe" | "ignore" = "pipe") {
  const result = spawnSync(command, args, {
    cwd: projectRoot,
    env,
    encoding: "utf8",
    timeout,
    stdio,
  });
  assert.ifError(result.error);
  assert.equal(
    result.status,
    0,
    `${command} ${args.join(" ")} failed:\n${result.stdout}\n${result.stderr}`,
  );
  return `${result.stdout}\n${result.stderr}`;
}

async function freePort() {
  const server = createTcpServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const { port } = address;
  await new Promise<void>((resolve, reject) =>
    server.close((error) => error ? reject(error) : resolve()));
  return port;
}

async function waitForPostgres(child: ReturnType<typeof spawn>, port: number) {
  const deadline = Date.now() + 30000;
  let launchError: Error | undefined;
  child.once("error", (error) => { launchError = error; });
  while (Date.now() < deadline) {
    assert.ifError(launchError);
    assert.equal(child.exitCode, null, "disposable PostgreSQL exited before becoming ready");
    assert.equal(child.signalCode, null, "disposable PostgreSQL stopped before becoming ready");
    const ready = spawnSync("pg_isready", [
      "-h", "127.0.0.1", "-p", String(port), "-U", "postgres", "-t", "1",
    ], { encoding: "utf8", timeout: 2000, stdio: "ignore" });
    if (ready.status === 0) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.fail("disposable PostgreSQL did not become ready within 30 seconds");
}

async function stopPostgres(child: ReturnType<typeof spawn>) {
  if (!child.pid || child.exitCode !== null || child.signalCode !== null) return;
  const exitPromise = once(child, "exit").then(() => true);
  const waitForExit = async () => {
    let timer: NodeJS.Timeout | undefined;
    const finished = await Promise.race([
      exitPromise,
      new Promise<boolean>((resolve) => { timer = setTimeout(() => resolve(false), 10000); }),
    ]);
    if (timer) clearTimeout(timer);
    return finished;
  };
  child.kill("SIGTERM");
  if (await waitForExit()) return;
  child.kill("SIGKILL");
  assert.ok(await waitForExit(), "disposable PostgreSQL process did not stop after bounded cleanup");
}

test("shared catalog layouts are scoped, conflict-safe, and additive over existing inventory", {
  timeout: 240000,
}, async (t) => {
  const tempRoot = await mkdtemp(path.join("/tmp", "catalog-layout-pg-"));
  const dataDir = path.join(tempRoot, "data");
  const socketDir = path.join(tempRoot, "socket");
  const port = await freePort();
  const databaseUrl = `postgresql://postgres@127.0.0.1:${port}/postgres`;
  const ignoredRuntimeUrl = `postgresql://ignored@127.0.0.1:${port}/unused`;
  const originalDatabaseUrl = process.env.DATABASE_URL;
  let pool: typeof import("@workspace/db").pool | undefined;
  let server: Server | undefined;
  let postgres: ReturnType<typeof spawn> | undefined;

  try {
    run("initdb", ["-D", dataDir, "-U", "postgres", "--auth=trust", "--no-locale", "--encoding=UTF8", "--no-instructions"]);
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
    run("pnpm", ["--filter", "@workspace/db", "run", "push"], pushEnv, 90000);

    process.env.DATABASE_URL = databaseUrl;
    const [{ pool: isolatedPool }, { default: express }, { default: pipeyardRouter }] = await Promise.all([
      import("@workspace/db"),
      import("express"),
      import("./pipeyard"),
    ]);
    pool = isolatedPool;

    // Recreate a pre-layout schema state with real catalog and count rows.
    await pool.query("DROP TABLE yard_catalog_layouts");
    const owner = `layout-owner-${randomUUID()}`;
    const member = `layout-member-${randomUUID()}`;
    const removedMember = `layout-removed-${randomUUID()}`;
    const outsider = `layout-outsider-${randomUUID()}`;
    const workspaceA = randomUUID();
    const workspaceB = randomUUID();
    const sharedItemId = randomUUID();
    const otherYardItemId = randomUUID();
    const privateItemId = randomUUID();
    const removedItemId = randomUUID();
    const newItemId = randomUUID();
    const sessionId = randomUUID();
    await pool.query("INSERT INTO yard_workspaces (id, name) VALUES ($1, 'Layout Yard A'), ($2, 'Layout Yard B')", [workspaceA, workspaceB]);
    await pool.query(
      `INSERT INTO yard_workspace_members (workspace_id, user_id, role)
       VALUES ($1, $3, 'owner'), ($1, $4, 'member'), ($1, $5, 'member'), ($2, $3, 'owner')`,
      [workspaceA, workspaceB, owner, member, removedMember],
    );
    await pool.query(
      `INSERT INTO yard_items (id, user_id, workspace_id, vendor, sku, description, unit_length)
       VALUES ($1, $3, $4, 'Fixture', 'EMT34RED', '3/4" EMT conduit', 10),
              ($2, $3, $5, 'Fixture', 'FOREIGN', 'Other Yard item', 20),
              ($6, $3, NULL, 'Fixture', 'PRIVATE', 'Personal item', 16),
              ($7, $3, $4, 'Fixture', 'REMOVED', 'Item removed during reconciliation', 10)`,
      [sharedItemId, otherYardItemId, owner, workspaceA, workspaceB, privateItemId, removedItemId],
    );
    await pool.query(
      `INSERT INTO yard_count_sessions (id, user_id, workspace_id, title, count_date)
       VALUES ($1, $2, $3, 'Existing layout test count', '2026-11-22')`,
      [sessionId, owner, workspaceA],
    );
    await pool.query(
      `INSERT INTO yard_count_lines
         (session_id, item_id, primary_singles, unit_length_snapshot, entry_note)
       VALUES ($1, $2, 17, 10, 'Keep existing count data')`,
      [sessionId, sharedItemId],
    );
    const itemBefore = await pool.query("SELECT id, sku, description, unit_length, lift_sizes FROM yard_items WHERE id = $1", [sharedItemId]);
    const countBefore = await pool.query(
      "SELECT session_id, item_id, primary_singles, unit_length_snapshot, entry_note FROM yard_count_lines WHERE session_id = $1 AND item_id = $2",
      [sessionId, sharedItemId],
    );

    // The guarded schema push targets only this disposable local cluster.
    run("pnpm", ["--filter", "@workspace/db", "run", "push"], pushEnv, 90000);
    const layoutTable = await pool.query(
      "SELECT to_regclass('public.yard_catalog_layouts') AS table_name",
    );
    assert.equal(layoutTable.rows[0].table_name, "yard_catalog_layouts");
    assert.deepEqual(
      (await pool.query("SELECT id, sku, description, unit_length, lift_sizes FROM yard_items WHERE id = $1", [sharedItemId])).rows,
      itemBefore.rows,
      "additive layout schema push leaves catalog rows unchanged",
    );
    assert.deepEqual(
      (await pool.query(
        "SELECT session_id, item_id, primary_singles, unit_length_snapshot, entry_note FROM yard_count_lines WHERE session_id = $1 AND item_id = $2",
        [sessionId, sharedItemId],
      )).rows,
      countBefore.rows,
      "additive layout schema push leaves saved count rows unchanged",
    );

    let actor: string | null = owner;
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
    const request = async (
      pathName: string,
      method = "GET",
      body?: unknown,
      workspaceId: string | null = workspaceA,
    ) => {
      const response = await fetch(`${origin}/api${pathName}`, {
        method,
        headers: {
          "content-type": "application/json",
          ...(workspaceId ? { "x-workspace-id": workspaceId } : {}),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(10000),
      });
      const text = await response.text();
      return { status: response.status, body: text ? JSON.parse(text) as any : null };
    };
    const readShared = () => request("/yard/catalog-layout");
    const groupId = randomUUID();
    const layout = {
      groups: [{ id: groupId, name: "Special" }],
      assignments: [{ itemId: sharedItemId, groupId }],
      groupOrderMode: "default",
      groupOrder: [],
      itemOrders: [],
    };

    assert.deepEqual(await readShared(), {
      status: 200,
      body: {
        revision: 0,
        layout: { groups: [], assignments: [], groupOrderMode: "default", groupOrder: [], itemOrders: [] },
      },
    });
    const saved = await request("/yard/catalog-layout", "PUT", { expectedRevision: 0, layout });
    assert.equal(saved.status, 200);
    assert.equal(saved.body.revision, 1);
    actor = member;
    assert.equal((await readShared()).body.layout.groups[0].name, "Special", "another current member reads the Yard layout");
    actor = outsider;
    assert.equal((await readShared()).status, 404, "outsiders cannot read a shared layout");
    assert.equal((await request("/yard/catalog-layout", "PUT", { expectedRevision: 1, layout })).status, 404, "outsiders cannot write a shared layout");
    actor = removedMember;
    assert.equal((await readShared()).status, 200, "a current member can read before removal");
    await pool.query("DELETE FROM yard_workspace_members WHERE workspace_id = $1 AND user_id = $2", [workspaceA, removedMember]);
    assert.equal((await readShared()).status, 404, "removed members cannot read the layout");
    assert.equal((await request("/yard/catalog-layout", "PUT", { expectedRevision: 1, layout })).status, 404, "removed members cannot write the layout");

    actor = owner;
    const stale = await request("/yard/catalog-layout", "PUT", { expectedRevision: 0, layout });
    assert.equal(stale.status, 409, "stale revisions are rejected");
    const badCrossYard = {
      ...layout,
      assignments: [{ itemId: otherYardItemId, groupId }],
    };
    assert.equal((await request("/yard/catalog-layout", "PUT", { expectedRevision: 1, layout: badCrossYard })).status, 404);
    const blankName = { ...layout, groups: [{ id: groupId, name: "   " }] };
    assert.equal((await request("/yard/catalog-layout", "PUT", { expectedRevision: 1, layout: blankName })).status, 400);
    const duplicateBuiltIn = {
      ...layout,
      groups: [...layout.groups, { id: randomUUID(), name: "EMT" }],
    };
    assert.equal((await request("/yard/catalog-layout", "PUT", { expectedRevision: 1, layout: duplicateBuiltIn })).status, 400);
    const duplicateCustom = {
      ...layout,
      groups: [...layout.groups, { id: randomUUID(), name: "special" }],
    };
    assert.equal((await request("/yard/catalog-layout", "PUT", { expectedRevision: 1, layout: duplicateCustom })).status, 400);

    const failedCreateAndMove = {
      ...layout,
      groups: [...layout.groups, { id: randomUUID(), name: "Never saved" }],
      assignments: [{ itemId: otherYardItemId, groupId }],
    };
    assert.equal((await request("/yard/catalog-layout", "PUT", {
      expectedRevision: 1,
      layout: failedCreateAndMove,
    })).status, 404);
    const stillSaved = await readShared();
    assert.equal(stillSaved.body.revision, 1, "rejected create-and-move is atomic");
    assert.deepEqual(stillSaved.body.layout.groups, [{ id: groupId, name: "Special" }]);
    assert.deepEqual(stillSaved.body.layout.assignments, [{ itemId: sharedItemId, groupId }]);

    const customSort = {
      ...layout,
      groupOrderMode: "custom",
      groupOrder: [`auto:EMT`, groupId],
      itemOrders: [{ groupId, mode: "custom", itemIds: [sharedItemId] }],
    };
    assert.equal((await request("/yard/catalog-layout", "PUT", {
      expectedRevision: 1,
      layout: customSort,
    })).status, 200);
    const alphabeticalMode = {
      ...customSort,
      groupOrderMode: "alphabetical",
      itemOrders: [{ groupId, mode: "alphabetical", itemIds: [sharedItemId] }],
    };
    const modeSaved = await request("/yard/catalog-layout", "PUT", {
      expectedRevision: 2,
      layout: alphabeticalMode,
    });
    assert.equal(modeSaved.status, 200);
    assert.deepEqual(modeSaved.body.layout.groupOrder, customSort.groupOrder, "changing modes retains custom group order");
    assert.deepEqual(modeSaved.body.layout.itemOrders[0].itemIds, [sharedItemId], "changing modes retains saved item order");

    const orderWithRemovedItem = {
      ...alphabeticalMode,
      itemOrders: [{ groupId, mode: "alphabetical", itemIds: [sharedItemId, removedItemId] }],
    };
    assert.equal((await request("/yard/catalog-layout", "PUT", {
      expectedRevision: 3,
      layout: orderWithRemovedItem,
    })).status, 200);
    await pool.query("DELETE FROM yard_items WHERE id = $1", [removedItemId]);
    await pool.query(
      `INSERT INTO yard_items (id, user_id, workspace_id, vendor, sku, description, unit_length)
       VALUES ($1, $2, $3, 'Fixture', 'NEW', 'Newly added item', 10)`,
      [newItemId, owner, workspaceA],
    );
    const reconciled = await readShared();
    assert.equal(reconciled.body.revision, 4);
    assert.deepEqual(reconciled.body.layout.itemOrders[0].itemIds, [sharedItemId], "deleted item references are pruned");
    assert.deepEqual(reconciled.body.layout.groups, [{ id: groupId, name: "Special" }], "unrelated group settings survive catalog changes");
    const explicitBuiltinMove = {
      ...reconciled.body.layout,
      assignments: [{ itemId: sharedItemId, groupId: "auto:Other items" }],
    };
    const builtinMoved = await request("/yard/catalog-layout", "PUT", {
      expectedRevision: 4,
      layout: explicitBuiltinMove,
    });
    assert.equal(builtinMoved.status, 200, "an item may be explicitly moved to an existing built-in group");
    assert.deepEqual(builtinMoved.body.layout.assignments, [
      { itemId: sharedItemId, groupId: "auto:Other items" },
    ]);
    const backToAutomatic = {
      ...explicitBuiltinMove,
      assignments: [{ itemId: sharedItemId, groupId: null }],
    };
    const automaticAgain = await request("/yard/catalog-layout", "PUT", {
      expectedRevision: 5,
      layout: backToAutomatic,
    });
    assert.equal(automaticAgain.status, 200);
    assert.deepEqual(automaticAgain.body.layout.assignments, [], "an explicit built-in move can be cleared to automatic grouping");

    const privateRead = await request("/yard/catalog-layout", "GET", undefined, null);
    assert.equal(privateRead.status, 200);
    assert.equal(privateRead.body.revision, 0, "a personal Yard has an independent layout");
    assert.deepEqual(privateRead.body.layout.groups, []);
    actor = member;
    const anotherPersonalRead = await request("/yard/catalog-layout", "GET", undefined, null);
    assert.equal(anotherPersonalRead.status, 200);
    assert.equal(anotherPersonalRead.body.revision, 0, "personal layouts are independent per account");
    actor = owner;
    const otherYardRead = await request("/yard/catalog-layout", "GET", undefined, workspaceB);
    assert.equal(otherYardRead.status, 200);
    assert.equal(otherYardRead.body.revision, 0, "another shared Yard has an independent layout");
    assert.deepEqual(
      (await pool.query("SELECT id, sku, description, unit_length, lift_sizes FROM yard_items WHERE id = $1", [sharedItemId])).rows,
      itemBefore.rows,
      "layout saves do not edit catalog item records",
    );
    assert.deepEqual(
      (await pool.query(
        "SELECT session_id, item_id, primary_singles, unit_length_snapshot, entry_note FROM yard_count_lines WHERE session_id = $1 AND item_id = $2",
        [sessionId, sharedItemId],
      )).rows,
      countBefore.rows,
      "layout saves do not edit saved count lines or quantities",
    );
  } finally {
    if (server) {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server!.close(() => resolve()));
    }
    await pool?.end();
    if (postgres) await stopPostgres(postgres);
    await rm(tempRoot, { recursive: true, force: true });
    if (originalDatabaseUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = originalDatabaseUrl;
  }
});
