import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import test from "node:test";

test("a Yard A owner cannot edit a Yard B item using Yard A scope", { timeout: 60000 }, async (t) => {
  if (!process.env.DATABASE_URL) {
    t.skip("DATABASE_URL is required for workspace authorization coverage");
    return;
  }

  const [{ default: express }, { default: pipeyardRouter }, { pool },
    { UpdateYardItemForAccountBody }] = await Promise.all([
    import("express"),
    import("../pipeyard"),
    import("@workspace/db"),
    import("@workspace/api-zod"),
  ]);
  const [workspaceA, workspaceB, itemA, itemB] =
    Array.from({ length: 4 }, () => randomUUID());
  const ownerA = `workspace-owner-a-${randomUUID()}`;
  const ownerB = `workspace-owner-b-${randomUUID()}`;
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const auth = Object.assign(
      () => ({ userId: req.get("x-test-actor") ?? null, tokenType: "session_token" }),
      { [Symbol.for("@clerk/express.auth")]: true },
    );
    Object.assign(req, { auth, log: { error: () => {} } });
    next();
  });
  app.use("/api", pipeyardRouter);

  const server = app.listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const origin = `http://127.0.0.1:${address.port}`;
    const request = async (
      actor: string, workspaceId: string, path: string, method = "GET", body?: unknown,
    ) => {
      const response = await fetch(`${origin}/api${path}`, {
        method,
        headers: {
          "content-type": "application/json",
          "x-test-actor": actor,
          "x-workspace-id": workspaceId,
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(10000),
      });
      const text = await response.text();
      return { status: response.status, body: text ? JSON.parse(text) as any : null };
    };
    const catalogRows = async () => (await pool.query(
      "SELECT * FROM yard_items WHERE workspace_id IN ($1, $2) ORDER BY id",
      [workspaceA, workspaceB],
    )).rows;
    const ownerBCatalog = async () => {
      const result = await request(ownerB, workspaceB, "/yard/items");
      assert.equal(result.status, 200);
      return result.body;
    };

    await pool.query(
      "INSERT INTO yard_workspaces (id, name) VALUES ($1, 'Edit isolation A'), ($2, 'Edit isolation B')",
      [workspaceA, workspaceB],
    );
    await pool.query(
      `INSERT INTO yard_workspace_members (workspace_id, user_id, role)
       VALUES ($1, $3, 'owner'), ($2, $4, 'owner')`,
      [workspaceA, workspaceB, ownerA, ownerB],
    );
    assert.deepEqual((await pool.query(
      `SELECT workspace_id, user_id, role FROM yard_workspace_members
       WHERE workspace_id IN ($1, $2) ORDER BY user_id`,
      [workspaceA, workspaceB],
    )).rows, [
      { workspace_id: workspaceA, user_id: ownerA, role: "owner" },
      { workspace_id: workspaceB, user_id: ownerB, role: "owner" },
    ], "each owner belongs only to their own Yard");
    await pool.query(
      `INSERT INTO yard_items
         (id, user_id, workspace_id, vendor, sku, description, unit_length, images)
       VALUES ($1, $3, $5, 'Fixture', 'EDIT-A', 'Yard A control item', 20, '{}'),
              ($2, $4, $6, 'Fixture', 'EDIT-B', 'Original Yard B item', 10, '{}')`,
      [itemA, itemB, ownerA, ownerB, workspaceA, workspaceB],
    );

    const originalCatalog = await ownerBCatalog();
    assert.equal(originalCatalog.length, 1);
    assert.equal(originalCatalog[0].id, itemB);
    assert.equal(originalCatalog[0].description, "Original Yard B item");
    const before = await catalogRows();
    assert.equal(before.length, 2);
    // A schema-valid full edit ensures denial is not caused by malformed input.
    const editBody = UpdateYardItemForAccountBody.parse({
      vendor: "Changed vendor",
      sku: "CHANGED-B",
      description: "Unauthorized edit",
      expandedDescription: "Unauthorized expanded description",
      unitLength: 16,
      bundleSize: 25,
      liftSizes: [50, 100],
      idNotes: "Unauthorized notes",
      images: [],
    });
    const denied = await request(ownerA, workspaceA, `/yard/items/${itemB}`, "PATCH", editBody);
    assert.equal(denied.status, 404);
    assert.deepEqual(await ownerBCatalog(), originalCatalog,
      "the separate Yard B owner must still see all original item values after the denied edit");
    assert.deepEqual(await catalogRows(), before,
      "the denied owner edit must leave every catalog row in both Yards unchanged");
  } finally {
    try {
      try {
        await pool.query("DELETE FROM yard_items WHERE id IN ($1, $2)", [itemA, itemB]);
      } finally {
        await pool.query("DELETE FROM yard_workspaces WHERE id IN ($1, $2)", [workspaceA, workspaceB]);
      }
      assert.deepEqual((await pool.query(
        "SELECT id FROM yard_items WHERE id IN ($1, $2) OR workspace_id IN ($3, $4)",
        [itemA, itemB, workspaceA, workspaceB],
      )).rows, [], "cleanup must leave no fixture catalog rows");
      assert.deepEqual((await pool.query(
        "SELECT id FROM yard_workspaces WHERE id IN ($1, $2)",
        [workspaceA, workspaceB],
      )).rows, [], "cleanup must leave no fixture Yards");
      assert.deepEqual((await pool.query(
        `SELECT workspace_id FROM yard_workspace_members
         WHERE workspace_id IN ($1, $2) OR user_id IN ($3, $4)`,
        [workspaceA, workspaceB, ownerA, ownerB],
      )).rows, [], "cleanup must leave no fixture memberships");
    } finally {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => error ? reject(error) : resolve());
      });
    }
  }
});

test("a Yard A owner cannot delete an unreferenced Yard B item using Yard A scope", { timeout: 60000 }, async (t) => {
  if (!process.env.DATABASE_URL) {
    t.skip("DATABASE_URL is required for workspace authorization coverage");
    return;
  }

  const [{ default: express }, { default: pipeyardRouter }, { pool }] = await Promise.all([
    import("express"),
    import("../pipeyard"),
    import("@workspace/db"),
  ]);
  const [workspaceA, workspaceB, itemA, itemB] =
    Array.from({ length: 4 }, () => randomUUID());
  const ownerA = `workspace-owner-a-${randomUUID()}`;
  const ownerB = `workspace-owner-b-${randomUUID()}`;
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const auth = Object.assign(
      () => ({ userId: req.get("x-test-actor") ?? null, tokenType: "session_token" }),
      { [Symbol.for("@clerk/express.auth")]: true },
    );
    Object.assign(req, { auth, log: { error: () => {} } });
    next();
  });
  app.use("/api", pipeyardRouter);

  const server = app.listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const origin = `http://127.0.0.1:${address.port}`;
    const request = async (actor: string, workspaceId: string, path: string, method = "GET") => {
      const response = await fetch(`${origin}/api${path}`, {
        method,
        headers: { "x-test-actor": actor, "x-workspace-id": workspaceId },
        signal: AbortSignal.timeout(10000),
      });
      const text = await response.text();
      return { status: response.status, body: text ? JSON.parse(text) as any : null };
    };
    const catalogRows = async () => (await pool.query(
      "SELECT * FROM yard_items WHERE workspace_id IN ($1, $2) ORDER BY id",
      [workspaceA, workspaceB],
    )).rows;
    const ownerBItemIds = async () => {
      const result = await request(ownerB, workspaceB, "/yard/items");
      assert.equal(result.status, 200);
      return result.body.map((item: { id: string }) => item.id);
    };

    await pool.query(
      "INSERT INTO yard_workspaces (id, name) VALUES ($1, 'Owner isolation A'), ($2, 'Owner isolation B')",
      [workspaceA, workspaceB],
    );
    await pool.query(
      `INSERT INTO yard_workspace_members (workspace_id, user_id, role)
       VALUES ($1, $3, 'owner'), ($2, $4, 'owner')`,
      [workspaceA, workspaceB, ownerA, ownerB],
    );
    assert.deepEqual((await pool.query(
      `SELECT workspace_id, user_id, role FROM yard_workspace_members
       WHERE workspace_id IN ($1, $2) ORDER BY user_id`,
      [workspaceA, workspaceB],
    )).rows, [
      { workspace_id: workspaceA, user_id: ownerA, role: "owner" },
      { workspace_id: workspaceB, user_id: ownerB, role: "owner" },
    ], "each owner belongs only to their own Yard");
    // Fresh IDs with no sessions, photo sets or map pins keep both items unreferenced.
    await pool.query(
      `INSERT INTO yard_items
         (id, user_id, workspace_id, vendor, sku, description, unit_length, images)
       VALUES ($1, $3, $5, 'Fixture', 'OWNER-A', 'Yard A control item', 20, '{}'),
              ($2, $4, $6, 'Fixture', 'OWNER-B', 'Unreferenced Yard B target', 10, '{}')`,
      [itemA, itemB, ownerA, ownerB, workspaceA, workspaceB],
    );

    assert.deepEqual(await ownerBItemIds(), [itemB]);
    const before = await catalogRows();
    assert.equal(before.length, 2);
    const denied = await request(ownerA, workspaceA, `/yard/items/${itemB}`, "DELETE");
    assert.equal(denied.status, 404);
    assert.deepEqual(await ownerBItemIds(), [itemB],
      "the separate Yard B owner must still see the target after the denied delete");
    assert.deepEqual(await catalogRows(), before,
      "the denied owner delete must leave every catalog row in both Yards unchanged");
  } finally {
    try {
      try {
        await pool.query(
          "DELETE FROM yard_items WHERE id IN ($1, $2)",
          [itemA, itemB],
        );
      } finally {
        await pool.query("DELETE FROM yard_workspaces WHERE id IN ($1, $2)", [workspaceA, workspaceB]);
      }
      assert.deepEqual((await pool.query(
        `SELECT id FROM yard_items WHERE id IN ($1, $2) OR workspace_id IN ($3, $4)`,
        [itemA, itemB, workspaceA, workspaceB],
      )).rows, [], "cleanup must leave no fixture catalog rows");
      assert.deepEqual((await pool.query(
        "SELECT id FROM yard_workspaces WHERE id IN ($1, $2)",
        [workspaceA, workspaceB],
      )).rows, [], "cleanup must leave no fixture Yards");
      assert.deepEqual((await pool.query(
        "SELECT workspace_id FROM yard_workspace_members WHERE workspace_id IN ($1, $2)",
        [workspaceA, workspaceB],
      )).rows, [], "cleanup must leave no fixture memberships");
    } finally {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => error ? reject(error) : resolve());
      });
    }
  }
});

test("a removed Yard owner cannot delete their own unreferenced catalog item", { timeout: 60000 }, async (t) => {
  if (!process.env.DATABASE_URL) {
    t.skip("DATABASE_URL is required for workspace authorization coverage");
    return;
  }

  const [{ default: express }, { default: pipeyardRouter }, { pool }] = await Promise.all([
    import("express"),
    import("../pipeyard"),
    import("@workspace/db"),
  ]);
  const workspaceId = randomUUID();
  const itemId = randomUUID();
  const ownerA = `removed-owner-a-${randomUUID()}`;
  const ownerB = `remaining-owner-b-${randomUUID()}`;
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const auth = Object.assign(
      () => ({ userId: req.get("x-test-actor") ?? null, tokenType: "session_token" }),
      { [Symbol.for("@clerk/express.auth")]: true },
    );
    Object.assign(req, { auth, log: { error: () => {} } });
    next();
  });
  app.use("/api", pipeyardRouter);

  const server = app.listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const origin = `http://127.0.0.1:${address.port}`;
    const request = async (actor: string, path: string, method = "GET") => {
      const response = await fetch(`${origin}/api${path}`, {
        method,
        headers: { "x-test-actor": actor, "x-workspace-id": workspaceId },
        signal: AbortSignal.timeout(10000),
      });
      const text = await response.text();
      return { status: response.status, body: text ? JSON.parse(text) as any : null };
    };
    const catalogRows = async () => (await pool.query(
      "SELECT * FROM yard_items WHERE workspace_id = $1 ORDER BY id",
      [workspaceId],
    )).rows;
    const itemIds = async (actor: string) => {
      const result = await request(actor, "/yard/items");
      assert.equal(result.status, 200);
      return result.body.map((item: { id: string }) => item.id);
    };

    await pool.query(
      "INSERT INTO yard_workspaces (id, name) VALUES ($1, 'Removed owner delete fixture')",
      [workspaceId],
    );
    await pool.query(
      `INSERT INTO yard_workspace_members (workspace_id, user_id, role)
       VALUES ($1, $2, 'owner'), ($1, $3, 'owner')`,
      [workspaceId, ownerA, ownerB],
    );
    const memberships = async () => (await pool.query(
      `SELECT user_id, role FROM yard_workspace_members
       WHERE workspace_id = $1 ORDER BY user_id`,
      [workspaceId],
    )).rows;
    assert.deepEqual(await memberships(), [
      { user_id: ownerB, role: "owner" },
      { user_id: ownerA, role: "owner" },
    ]);
    // A fresh item with no sessions, photo sets or map pins is eligible for deletion.
    await pool.query(
      `INSERT INTO yard_items
         (id, user_id, workspace_id, vendor, sku, description, unit_length, images)
       VALUES ($1, $2, $3, 'Fixture', 'REMOVED-OWNER', 'Unreferenced creator item', 10, '{}')`,
      [itemId, ownerA, workspaceId],
    );
    assert.deepEqual(await itemIds(ownerA), [itemId]);
    assert.deepEqual(await itemIds(ownerB), [itemId]);

    const removed = await pool.query(
      "DELETE FROM yard_workspace_members WHERE workspace_id = $1 AND user_id = $2",
      [workspaceId, ownerA],
    );
    assert.equal(removed.rowCount, 1, "owner A membership must actually be revoked");
    assert.deepEqual(await memberships(), [{ user_id: ownerB, role: "owner" }],
      "owner B must remain an owner after owner A is removed");
    const before = await catalogRows();
    assert.equal(before.length, 1);
    assert.equal(before[0].user_id, ownerA, "the removed owner must still be the item creator");
    const denied = await request(ownerA, `/yard/items/${itemId}`, "DELETE");
    assert.equal(denied.status, 404);
    assert.deepEqual(await itemIds(ownerB), [itemId],
      "the remaining owner must still see the item after the denied delete");
    assert.deepEqual(await catalogRows(), before,
      "a removed creator's delete must leave every Yard catalog row unchanged");
  } finally {
    try {
      try {
        await pool.query("DELETE FROM yard_items WHERE id = $1", [itemId]);
      } finally {
        await pool.query("DELETE FROM yard_workspaces WHERE id = $1", [workspaceId]);
      }
      assert.deepEqual((await pool.query(
        "SELECT id FROM yard_items WHERE id = $1 OR workspace_id = $2",
        [itemId, workspaceId],
      )).rows, [], "cleanup must leave no fixture catalog rows");
      assert.deepEqual((await pool.query(
        "SELECT id FROM yard_workspaces WHERE id = $1", [workspaceId],
      )).rows, [], "cleanup must leave no fixture Yard");
      assert.deepEqual((await pool.query(
        `SELECT workspace_id FROM yard_workspace_members
         WHERE workspace_id = $1 OR user_id IN ($2, $3)`,
        [workspaceId, ownerA, ownerB],
      )).rows, [], "cleanup must leave no fixture memberships");
    } finally {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => error ? reject(error) : resolve());
      });
    }
  }
});

test("workspace data and protected images require current membership", { timeout: 60000 }, async (t) => {
  if (!process.env.DATABASE_URL) {
    t.skip("DATABASE_URL is required for workspace authorization coverage");
    return;
  }

  const [
    { default: express },
    { default: pipeyardRouter },
    { default: storageRouter },
    { pool },
    { ObjectStorageService },
  ] = await Promise.all([
    import("express"),
    import("../pipeyard"),
    import("../storage"),
    import("@workspace/db"),
    import("../../lib/objectStorage"),
  ]);

  const [workspaceA, workspaceB, sharedItemId, privateItemId, otherItemId,
    sharedSessionId, privateSessionId, otherSessionId] =
    Array.from({ length: 8 }, () => randomUUID());
  const crossYardItemId = randomUUID();
  const owner = `workspace-owner-${randomUUID()}`;
  const member = `workspace-member-${randomUUID()}`;
  const outsider = `workspace-outsider-${randomUUID()}`;
  const protectedImage = `/objects/uploads/${randomUUID()}`;
  const servedImages: string[] = [];

  t.mock.method(ObjectStorageService.prototype, "getObjectEntityFile", async (path: string) => {
    servedImages.push(path);
    return path;
  });
  t.mock.method(ObjectStorageService.prototype, "downloadObject", async () =>
    new Response(new Uint8Array([1, 2, 3]), {
      headers: { "Content-Type": "image/png", "Content-Length": "3" },
    }));

  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const auth = Object.assign(
      () => ({ userId: req.get("x-test-actor") ?? null, tokenType: "session_token" }),
      { [Symbol.for("@clerk/express.auth")]: true },
    );
    Object.assign(req, { auth, log: { error: () => {} } });
    next();
  });
  app.use("/api", pipeyardRouter);
  app.use("/api", storageRouter);

  const server = app.listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const origin = `http://127.0.0.1:${address.port}`;

    const request = async (
      actor: string | null,
      path: string,
      method = "GET",
      body?: unknown,
      workspaceId?: string,
      revision?: string,
    ) => {
      const response = await fetch(`${origin}/api${path}`, {
        method,
        headers: {
          "content-type": "application/json",
          ...(actor ? { "x-test-actor": actor } : {}),
          ...(workspaceId ? { "x-workspace-id": workspaceId } : {}),
          ...(revision ? { "if-match": JSON.stringify(revision) } : {}),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(10000),
      });
      const text = await response.text();
      return { status: response.status, body: text ? JSON.parse(text) as any : null };
    };
    const readImage = async (actor: string | null, scope?: string, query = "") => {
      const response = await fetch(
        `${origin}/api/storage${protectedImage}${query}`,
        {
          headers: {
            ...(actor ? { "x-test-actor": actor } : {}),
            ...(scope ? { "x-workspace-id": scope } : {}),
          },
          signal: AbortSignal.timeout(10000),
        },
      );
      await response.arrayBuffer();
      return response.status;
    };
    const countBody = (primarySingles: number) => ({
      primarySingles,
      primaryBundleCount: 0,
      primaryBundleSize: 5,
      overstockSingles: 0,
      overstockLifts: [],
      damagedSingles: 0,
      entryNote: "",
      entryPhotos: [],
    });

    await pool.query(
      "INSERT INTO yard_workspaces (id, name) VALUES ($1, 'Authorization A'), ($2, 'Authorization B')",
      [workspaceA, workspaceB],
    );
    await pool.query(
      `INSERT INTO yard_workspace_members (workspace_id, user_id, role)
       VALUES ($1, $3, 'owner'), ($1, $4, 'member'), ($2, $3, 'owner')`,
      [workspaceA, workspaceB, owner, member],
    );
    await pool.query(
      `INSERT INTO yard_items (id, user_id, workspace_id, vendor, sku, description, unit_length, images)
       VALUES ($1, $3, $4, 'Fixture', 'SHARED', 'Shared item', 20, ARRAY[$7]::text[]),
              ($2, $3, NULL, 'Fixture', 'PRIVATE', 'Private item', 10, '{}'),
              ($5, $3, $6, 'Fixture', 'OTHER-YARD', 'Other workspace item', 16, '{}')`,
      [sharedItemId, privateItemId, owner, workspaceA, otherItemId, workspaceB, protectedImage],
    );
    await pool.query(
      `INSERT INTO yard_count_sessions (id, user_id, workspace_id, title, count_date, status)
       VALUES ($1, $3, $4, 'Shared count', '2026-11-19', 'in_progress'),
              ($2, $3, NULL, 'Private count', '2026-11-19', 'in_progress'),
              ($5, $3, $6, 'Other workspace count', '2026-11-19', 'in_progress')`,
      [sharedSessionId, privateSessionId, owner, workspaceA, otherSessionId, workspaceB],
    );
    await pool.query(
      `INSERT INTO yard_count_lines
         (session_id, item_id, primary_singles, primary_bundle_count, primary_bundle_size,
          overstock_singles, damaged_singles, unit_length_snapshot)
       VALUES ($1, $2, 3, 0, 5, 0, 0, 20),
              ($3, $4, 9, 0, 5, 0, 0, 10),
              ($5, $6, 5, 0, 5, 0, 0, 16)`,
      [sharedSessionId, sharedItemId, privateSessionId, privateItemId, otherSessionId, otherItemId],
    );
    await pool.query(
      `INSERT INTO yard_image_uploads (object_path, user_id, workspace_id, name, content_type, size)
       VALUES ($1, $2, $3, 'protected.png', 'image/png', 3)`,
      [protectedImage, owner, workspaceA],
    );

    const catalogIds = async (actor: string, scope?: string) => {
      const result = await request(actor, "/yard/items", "GET", undefined, scope);
      assert.equal(result.status, 200);
      return result.body.map((item: { id: string }) => item.id);
    };
    const sessionIds = async (actor: string, scope?: string) => {
      const result = await request(actor, "/yard/sessions", "GET", undefined, scope);
      assert.equal(result.status, 200);
      return result.body.map((session: { id: string }) => session.id);
    };

    assert.deepEqual(await catalogIds(owner), [privateItemId]);
    assert.deepEqual((await catalogIds(owner, workspaceA)).sort(), [sharedItemId].sort());
    assert.deepEqual((await catalogIds(owner, workspaceB)).sort(), [otherItemId].sort());
    assert.deepEqual((await catalogIds(member, workspaceA)).sort(), [sharedItemId].sort());
    assert.deepEqual((await sessionIds(owner)).sort(), [privateSessionId].sort());
    assert.deepEqual((await sessionIds(owner, workspaceA)).sort(), [sharedSessionId].sort());
    assert.deepEqual((await sessionIds(owner, workspaceB)).sort(), [otherSessionId].sort());
    assert.deepEqual((await sessionIds(member, workspaceA)).sort(), [sharedSessionId].sort());

    const ownerRead = await request(owner, `/yard/sessions/${sharedSessionId}`, "GET", undefined, workspaceA);
    const memberRead = await request(member, `/yard/sessions/${sharedSessionId}`, "GET", undefined, workspaceA);
    assert.equal(ownerRead.status, 200);
    assert.equal(memberRead.status, 200);
    assert.equal(memberRead.body.lines[0].totalPieces, ownerRead.body.lines[0].totalPieces);
    assert.equal(memberRead.body.lines[0].totalPieces, 3);
    const sharedRevision = memberRead.body.lines[0].revision;
    const savedByMember = await request(
      member,
      `/yard/sessions/${sharedSessionId}/items/${sharedItemId}`,
      "PUT",
      countBody(7),
      workspaceA,
      sharedRevision,
    );
    assert.equal(savedByMember.status, 200);
    const reloadedByOwner = await request(owner, `/yard/sessions/${sharedSessionId}`, "GET", undefined, workspaceA);
    assert.equal(reloadedByOwner.body.lines[0].totalPieces, 7);

    const addSharedItem = await request(member, "/yard/items", "POST", {
      vendor: "Fixture",
      sku: `MEMBER-${randomUUID()}`,
      description: "Added by a workspace member",
      unitLength: 10,
      liftSizes: [],
      images: [],
    }, workspaceA);
    assert.equal(addSharedItem.status, 201, JSON.stringify(addSharedItem.body));
    assert.ok((await catalogIds(owner, workspaceA)).includes(addSharedItem.body.id));

    await pool.query(
      `INSERT INTO yard_items
         (id, user_id, workspace_id, vendor, sku, description, unit_length, images)
       VALUES ($1, $2, $3, 'Fixture', $4, 'Unreferenced cross-Yard delete target', 10, '{}')`,
      [crossYardItemId, owner, workspaceB, `CROSS-YARD-${randomUUID()}`],
    );
    const catalogRowsBeforeCrossYardDelete = (await pool.query(
      `SELECT * FROM yard_items
       WHERE workspace_id IN ($1, $2)
       ORDER BY id`,
      [workspaceA, workspaceB],
    )).rows;
    assert.ok((await catalogIds(owner, workspaceB)).includes(crossYardItemId));
    const crossYardDelete = await request(
      member,
      `/yard/items/${crossYardItemId}`,
      "DELETE",
      undefined,
      workspaceA,
    );
    assert.equal(crossYardDelete.status, 404);
    assert.ok(
      (await catalogIds(owner, workspaceB)).includes(crossYardItemId),
      "the Yard B owner must still see the item after the denied delete",
    );
    const catalogRowsAfterCrossYardDelete = (await pool.query(
      `SELECT * FROM yard_items
       WHERE workspace_id IN ($1, $2)
       ORDER BY id`,
      [workspaceA, workspaceB],
    )).rows;
    assert.deepEqual(
      catalogRowsAfterCrossYardDelete,
      catalogRowsBeforeCrossYardDelete,
      "a cross-Yard delete must not change any catalog row",
    );

    const forgedWorkspace = randomUUID();
    assert.equal((await request(outsider, "/yard/items", "GET", undefined, workspaceA)).status, 404);
    assert.equal((await request(outsider, "/yard/items", "GET", undefined, forgedWorkspace)).status, 404);
    assert.equal((await request(outsider, `/yard/items/${sharedItemId}`, "PATCH", {
      vendor: "Fixture",
      sku: "SHARED",
      description: "Unauthorized edit",
      unitLength: 20,
      liftSizes: [],
      images: [protectedImage],
    }, workspaceA)).status, 404);
    assert.equal((await request(outsider, "/yard/items", "POST", {
      vendor: "Fixture",
      sku: `OUTSIDER-${randomUUID()}`,
      description: "Unauthorized item",
      unitLength: 10,
      liftSizes: [],
      images: [],
    }, workspaceA)).status, 404);
    assert.equal((await request(outsider, `/yard/sessions/${sharedSessionId}`, "GET", undefined, workspaceA)).status, 404);
    assert.equal((await request(
      outsider,
      `/yard/sessions/${sharedSessionId}/items/${sharedItemId}`,
      "PUT",
      countBody(99),
      workspaceA,
      sharedRevision,
    )).status, 404);
    assert.equal((await request(outsider, "/storage/uploads/request-url", "POST", {
      name: "unauthorized.png",
      size: 3,
      contentType: "image/png",
    }, workspaceA)).status, 404);
    assert.equal(await readImage(outsider, workspaceA), 404);
    assert.equal(await readImage(outsider, undefined, `?workspaceId=${workspaceA}`), 404);
    assert.equal(await readImage(outsider, undefined, `?workspaceId=${forgedWorkspace}`), 404);
    assert.deepEqual(servedImages, [], "denied image reads never reach object storage");

    const privateRows = (await pool.query(
      `SELECT i.description AS item_description, cl.primary_singles
       FROM yard_items i JOIN yard_count_lines cl ON cl.item_id = i.id
       WHERE i.id = $1 AND cl.session_id = $2`,
      [sharedItemId, sharedSessionId],
    )).rows[0];
    assert.equal(privateRows.item_description, "Shared item");
    assert.equal(privateRows.primary_singles, 7, "denied API writes leave shared count values unchanged");

    assert.equal(await readImage(member, workspaceA), 200);
    assert.deepEqual(servedImages, [protectedImage]);
    await pool.query(
      "DELETE FROM yard_workspace_members WHERE workspace_id = $1 AND user_id = $2",
      [workspaceA, member],
    );
    assert.equal((await request(member, "/yard/items", "GET", undefined, workspaceA)).status, 404);
    assert.equal((await request(member, "/yard/items", "POST", {
      vendor: "Fixture",
      sku: `REMOVED-${randomUUID()}`,
      description: "Removed member item",
      unitLength: 10,
      liftSizes: [],
      images: [],
    }, workspaceA)).status, 404);
    assert.equal((await request(member, `/yard/sessions/${sharedSessionId}`, "GET", undefined, workspaceA)).status, 404);
    assert.equal((await request(
      member,
      `/yard/sessions/${sharedSessionId}/items/${sharedItemId}`,
      "PUT",
      countBody(123),
      workspaceA,
      savedByMember.body.revision,
    )).status, 404);
    assert.equal((await request(member, "/storage/uploads/request-url", "POST", {
      name: "removed-member.png",
      size: 3,
      contentType: "image/png",
    }, workspaceA)).status, 404);
    assert.equal(await readImage(member, workspaceA), 404);
    assert.deepEqual(servedImages, [protectedImage], "revoked members cannot reach protected image storage");

    assert.equal((await request(owner, "/yard/items", "GET", undefined, workspaceA)).status, 200);
    assert.equal((await request(owner, `/yard/sessions/${sharedSessionId}`, "GET", undefined, workspaceA)).status, 200);
    assert.equal(await readImage(owner, workspaceA), 200);
  } finally {
    try {
      await pool.query("DELETE FROM yard_workspaces WHERE id IN ($1, $2)", [workspaceA, workspaceB]);
      await pool.query("DELETE FROM yard_count_sessions WHERE id IN ($1, $2, $3)", [
        sharedSessionId, privateSessionId, otherSessionId,
      ]);
      await pool.query("DELETE FROM yard_items WHERE id IN ($1, $2, $3, $4)", [
        sharedItemId, privateItemId, otherItemId, crossYardItemId,
      ]);
      await pool.query("DELETE FROM yard_image_uploads WHERE object_path = $1", [protectedImage]);
    } finally {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => error ? reject(error) : resolve());
      });
    }
  }
});
