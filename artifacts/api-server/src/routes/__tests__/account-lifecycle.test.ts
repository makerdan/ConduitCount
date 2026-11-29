import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import { isolatedPostgres } from "./isolatedPostgres";

test("R1–R3 account rollout, mounted access enforcement and atomic reversible moderation", { timeout: 180000 }, async t => {
  const postgres = await isolatedPostgres();
  process.env.DATABASE_URL = postgres.url;
  const [{ pool }, { clerkClient }, { default: express }, lifecycle, { default: router }] = await Promise.all([
    import("@workspace/db"), import("@clerk/express"), import("express"),
    import("../../lib/accountLifecycle"), import("../index"),
  ]);
  const cutoff = Date.now() - 10000;
  type User = Awaited<ReturnType<typeof clerkClient.users.getUser>>;
  const identity = (id: string, createdAt = cutoff + 1000, admin = false, verified = true) => ({
    id, createdAt, firstName: id, lastName: null, primaryEmailAddressId: "email",
    emailAddresses: [{ id: "email", emailAddress: admin ? "makerdantheman@gmail.com" : `${id}@example.test`,
      verification: { status: verified ? "verified" : "unverified" } }],
  } as unknown as User);
  const users = new Map<string, User>([
    ["legacy", identity("legacy", cutoff - 1)], ["admin", identity("admin", cutoff + 10, true)],
    ["new", identity("new")], ["lazy", identity("lazy", cutoff - 5)],
    ["at-cutoff", identity("at-cutoff", cutoff)],
    ["yard-admin", identity("yard-admin", cutoff - 3)], ["protected", identity("protected", cutoff + 5, true)],
    ["unverified", identity("unverified", cutoff + 5, true, false)],
  ]);
  let providerDown = false;
  const providerCalls: unknown[] = [];
  t.mock.method(clerkClient.users, "getUser", async (id: string) => {
    if (providerDown || !users.has(id)) throw new Error("Controlled identity outage");
    return users.get(id)!;
  });
  t.mock.method(clerkClient.users, "getUserList", async (params: any) => {
    providerCalls.push(params);
    if (providerDown) throw new Error("Controlled directory outage");
    const list = [...users.values()].filter(u => !params.query || u.id.includes(params.query));
    return { data: list.slice(params.offset, params.offset + params.limit), totalCount: list.length };
  });
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    Object.assign(req, { auth: Object.assign(() => ({ userId: req.get("x-actor") || null, tokenType: "session_token" }),
      { [Symbol.for("@clerk/express.auth")]: true }), log: { error() {} } });
    next();
  });
  app.use("/api", router); // The production mount order, not an authorization imitation.
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const origin = `http://127.0.0.1:${address.port}/api`;
  const request = async (actor: string | null, path: string, method = "GET", body?: unknown, extra = {}) => {
    const response = await fetch(`${origin}${path}`, { method,
      headers: { "content-type": "application/json", ...(actor ? { "x-actor": actor } : {}), ...extra },
      ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(10000) });
    return { status: response.status, body: await response.json() as any };
  };
  const state = async (id: string) => (await pool.query("SELECT * FROM app_accounts WHERE user_id = $1", [id])).rows[0];
  const events = async (id: string) => (await pool.query("SELECT * FROM app_account_actions WHERE target_id = $1 ORDER BY version", [id])).rows;
  const moderate = async (id: string, action: string, actor = "admin", version?: number) =>
    request(actor, `/yard/admin/account-lifecycle/${id}`, "POST", { action, expectedVersion: version ?? (await state(id)).version });
  try {
    // Emulate the pre-feature schema with existing inventory, then use the
    // guarded additive migration rather than asserting only a fresh install.
    await pool.query("INSERT INTO yard_items(user_id,vendor,sku,description,unit_length) VALUES ('migration-legacy','Fixture','LEGACY','Pre-rollout retained item',16)");
    const legacyRows = (await pool.query("SELECT * FROM yard_items")).rows;
    await pool.query("DROP TABLE app_account_actions, app_accounts, app_account_rollout");
    postgres.pushSchema();
    assert.deepEqual((await pool.query("SELECT * FROM yard_items")).rows, legacyRows);
    assert.equal((await request(null, "/healthz")).status, 200);
    assert.equal((await request(null, "/account/status")).status, 401);
    assert.equal((await request("legacy", "/yard/items")).status, 503, "missing rollout fails closed");
    assert.equal(await state("legacy"), undefined);
    await Promise.all(Array.from({ length: 5 }, () => lifecycle.initializeAccountRollout()));
    await pool.query("UPDATE app_account_rollout SET cutoff = $1", [new Date(cutoff)]);
    await lifecycle.initializeAccountRollout();
    assert.equal(Number(new Date((await pool.query("SELECT cutoff FROM app_account_rollout")).rows[0].cutoff)), cutoff);
    assert.equal((await request("legacy", "/account/status")).body.status, "active");
    assert.equal((await request("at-cutoff", "/account/status")).body.status, "active", "only identities after the cutoff require approval");
    assert.equal((await request("new", "/account/status?userId=legacy")).body.status, "pending", "self status never trusts target");
    assert.deepEqual(Object.keys((await request("new", "/account/status")).body).sort(), ["status", "version"]);
    assert.equal((await request("admin", "/account/status")).body.status, "active", "verified post-cutoff administrator bootstraps");
    assert.equal((await request("unverified", "/account/status")).body.status, "pending");
    users.set("unverified", identity("unverified", cutoff + 5, true, true));
    assert.equal((await request("unverified", "/account/status")).body.status, "active", "later verified administrator can enter");
    assert.equal((await events("unverified")).length, 1);
    assert.equal((await request("yard-admin", "/yard/admin/account-lifecycle")).status, 403, "Yard role/regular actor is not global admin");
    assert.equal((await request(null, "/yard/admin/account-lifecycle")).status, 401);
    const listing = await request("admin", "/yard/admin/account-lifecycle?status=pending");
    assert.equal(listing.status, 200);
    assert.ok(listing.body.accounts.some((a: any) => a.userId === "new"));
    assert.equal((await state("lazy")).status, "active", "unseen pre-cutoff identities retain access when discovered later");
    const search = await request("admin", "/yard/admin/account-lifecycle?status=all&query=lazy");
    assert.deepEqual(search.body.accounts.map((a: any) => a.userId), ["lazy"]);
    assert.equal((providerCalls.at(-1) as any).limit, 100);
    assert.equal((await request("admin", "/yard/admin/account-lifecycle?offset=-1")).status, 400);
    users.set("concurrent-initialization", identity("concurrent-initialization"));
    await Promise.all(Array.from({ length: 8 }, () => lifecycle.ensureAppAccount("concurrent-initialization")));
    assert.equal((await state("concurrent-initialization")).version, 1);
    assert.equal((await events("concurrent-initialization")).length, 0);
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM app_accounts WHERE user_id='concurrent-initialization'")).rows[0].n, 1);
    await pool.query("INSERT INTO yard_workspaces(id,name) VALUES ('00000000-0000-4000-8000-000000000001','Retained')");
    await pool.query("INSERT INTO yard_workspace_members(workspace_id,user_id,role) VALUES ('00000000-0000-4000-8000-000000000001','new','admin')");
    await pool.query("INSERT INTO yard_items(id,user_id,vendor,sku,description,unit_length) VALUES ('00000000-0000-4000-8000-000000000002','new','Test','RETAIN','Keep inventory',10)");
    await pool.query("INSERT INTO yard_count_sessions(id,user_id,title,count_date) VALUES ('00000000-0000-4000-8000-000000000003','new','Keep count','2026-11-29')");
    await pool.query("INSERT INTO yard_count_lines(session_id,item_id,primary_singles) VALUES ('00000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000002',7)");
    const retained = async () => Promise.all(["yard_workspaces", "yard_workspace_members", "yard_items", "yard_count_sessions", "yard_count_lines"].map(async table => (await pool.query(`SELECT * FROM ${table}`)).rows));
    const before = await retained();
    const deniedPaths: Array<[string, string, unknown?]> = [
      ["/yard/items", "GET"], ["/yard/items?userId=legacy", "GET"],
      ["/yard/items?workspaceId=00000000-0000-4000-8000-000000000001", "GET"],
      ["/yard/items", "POST", { vendor: "Bad", sku: "BAD", description: "", unitLength: 10 }],
      ["/yard/workspaces", "GET"], ["/yard/workspace-invitations", "GET"],
      ["/yard/workspace-invitations", "POST", { invitationId: "forged" }],
      ["/storage/uploads/request-url", "POST", { name: "x.png", contentType: "image/png", size: 1 }],
      ["/storage/objects/uploads/retained", "GET"], ["/yard/admin/analytics", "GET"],
      ["/yard/admin/account-lifecycle/legacy", "POST", { action: "ban", expectedVersion: 1 }],
    ];
    for (const expected of ["pending", "rejected", "banned", "deleted"]) {
      if (expected === "rejected") assert.equal((await moderate("new", "reject")).status, 200);
      if (expected === "banned") {
        await moderate("new", "restore"); await moderate("new", "approve");
        assert.equal((await request("new", "/yard/items")).status, 200, "approval resumes same session");
        await moderate("new", "ban");
      }
      if (expected === "deleted") await moderate("new", "delete");
      assert.equal((await state("new")).status, expected);
      for (const [path, method, body] of deniedPaths) {
        const denied = await request("new", path, method, body, { "x-user-role": "admin", "x-user-id": "legacy" });
        assert.equal(denied.status, 403, `${expected} ${method} ${path}`);
        assert.equal(denied.body.code, "account_access_denied");
      }
      assert.equal((await request("new", "/account/status")).body.status, expected);
      assert.deepEqual(await retained(), before);
    }
    assert.equal((await moderate("new", "restore")).body.status, "banned", "deletion preserves prior ban");
    assert.equal((await moderate("new", "restore")).body.status, "active", "explicit unban reinstates access");
    assert.equal((await request("new", "/yard/items")).status, 200);
    assert.equal((await moderate("new", "delete")).body.status, "deleted");
    assert.equal((await moderate("new", "restore")).body.status, "active");
    assert.deepEqual(await retained(), before, "active delete/restore preserves all Yard records too");
    assert.equal((await request("new", "/yard/items?userId=legacy")).status, 404, "approval does not grant other private accounts");
    for (const prior of ["pending", "rejected"]) {
      const id = `restore-${prior}`; users.set(id, identity(id)); await lifecycle.ensureAppAccount(id);
      if (prior === "rejected") await moderate(id, "reject");
      await moderate(id, "delete");
      assert.equal((await moderate(id, "restore")).body.status, prior);
    }
    users.set("race", identity("race")); await lifecycle.ensureAppAccount("race");
    const race = await Promise.all([moderate("race", "approve", "admin", 1), moderate("race", "reject", "admin", 1)]);
    assert.deepEqual(race.map(r => r.status).sort(), [200, 409]);
    assert.equal((await events("race")).length, 1, "one atomic audit event");
    const saved = await state("race"), history = await events("race");
    assert.equal((await moderate("race", "approve", "admin", 1)).status, 409, "retry cannot duplicate event");
    assert.equal((await moderate("race", "ban", "yard-admin")).status, 403);
    assert.deepEqual(await state("race"), saved); assert.deepEqual(await events("race"), history);
    assert.equal((await moderate("admin", "delete")).status, 403);
    await lifecycle.ensureAppAccount("protected");
    assert.equal((await moderate("protected", "ban")).status, 403);
    assert.equal((await events("admin")).length, 0);
    assert.equal((await events("protected")).length, 0);
    await assert.rejects(lifecycle.transitionAppAccount("new", "new", (await state("new")).version, "ban"),
      (error: any) => error.statusCode === 403, "self disabling rejected inside transaction boundary helper");
    const detail = await request("admin", "/yard/admin/account-lifecycle/race");
    assert.equal(detail.status, 200); assert.equal(detail.body.history.length, 1);
    const beforeRollback = await state("new"), eventsBeforeRollback = await events("new");
    await pool.query(`CREATE FUNCTION refuse_lifecycle_event() RETURNS trigger LANGUAGE plpgsql AS
      $$ BEGIN RAISE EXCEPTION 'Controlled audit store failure'; END $$;
      CREATE TRIGGER refuse_lifecycle_event BEFORE INSERT ON app_account_actions FOR EACH ROW EXECUTE FUNCTION refuse_lifecycle_event()`);
    assert.equal((await moderate("new", "ban")).status, 503);
    assert.deepEqual(await state("new"), beforeRollback, "audit failure rolls back status update");
    assert.deepEqual(await events("new"), eventsBeforeRollback);
    await pool.query("DROP TRIGGER refuse_lifecycle_event ON app_account_actions; DROP FUNCTION refuse_lifecycle_event()");
    for (let index = 0; index < 105; index++) users.set(`page-${index}`, identity(`page-${index}`));
    assert.equal(await state("page-104"), undefined, "pre-login signup has not entered the app");
    const firstPage = await request("admin", "/yard/admin/account-lifecycle?status=pending");
    assert.equal(firstPage.body.nextOffset, 100);
    const secondPage = await request("admin", "/yard/admin/account-lifecycle?status=pending&offset=100");
    assert.equal(secondPage.body.nextOffset, null);
    assert.ok(secondPage.body.accounts.some((a: any) => a.userId === "page-104"), "later page discovers pre-login signup");
    assert.equal((await state("page-104")).status, "pending");
    assert.ok(firstPage.body.accounts.every((a: any) => a.status === "pending"));
    providerDown = true;
    assert.equal((await request("admin", "/yard/admin/account-lifecycle")).status, 403, "admin provider failure fails closed");
    assert.equal((await request("unknown", "/yard/items")).status, 503);
    assert.equal((await request("unknown", "/account/status")).status, 503);
    providerDown = false;
    await pool.query("ALTER TABLE app_accounts RENAME TO app_accounts_unavailable");
    assert.equal((await request("legacy", "/yard/items")).status, 503, "known active actor denied on store failure");
    assert.equal((await request(null, "/healthz")).status, 200);
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
    await pool.end();
    await postgres.stop();
  }
});
