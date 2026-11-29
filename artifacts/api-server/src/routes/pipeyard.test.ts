import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import type { NextFunction, Request, Response } from "express";
import {
  CreateCountSessionBody,
  CreateYardItemBody,
  CreateYardItemResponse,
  GetCountSessionForAccountResponse,
  ListSuppliedCatalogResponse,
  ListYardItemsResponse,
  UpdateCountSessionForAccountBody,
  UpdateYardItemForAccountResponse,
} from "@workspace/api-zod";
import { createCatalogImportEndpoint } from "./catalogImportEndpoint";
import { getCountSessionTitle } from "./countSessionTitle";
import { listSuppliedCatalog } from "../data/suppliedCatalog";
import { canWriteLegacyPrimaryLine, planCountAreaUpdate } from "./pipeyardAreaUpdate";
import { internalBarcode, parseInternalBarcode } from "./pipeyardBarcodes";
import { fixturePhoto, installPhotoSetStorage } from "./test-support/photoSetStorage";

test("internal barcode identities distinguish types and reject manufacturer or malformed codes", () => {
  const id = randomUUID();
  for (const type of ["item", "shelf"] as const) {
    assert.deepEqual(parseInternalBarcode(internalBarcode(type, id)), { type, id });
  }
  for (const code of ["0123456789012", `CC1:X:${id}`, `CC1:I:${id}/other`, "CC1:I:missing"]) {
    assert.equal(parseInternalBarcode(code), null);
  }
});

test("barcode cycle counts retain exact shelf quantities and deny inactive or cross-Yard identities", { timeout: 60000 }, async () => {
  const [{ default: express }, { default: router }, { pool }] = await Promise.all([
    import("express"), import("./pipeyard"), import("@workspace/db"),
  ]);
  let actor: string | null = `barcode-${randomUUID()}`;
  const owner = actor;
  const outsider = `other-${randomUUID()}`;
  const workspace = randomUUID(), otherWorkspace = randomUUID();
  const itemId = randomUUID(), privateItem = randomUUID(), foreignItem = randomUUID(), sessionId = randomUUID(), privateSession = randomUUID();
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const auth = Object.assign(() => ({ userId: actor, tokenType: "session_token" }), { [Symbol.for("@clerk/express.auth")]: true });
    (req as unknown as { auth: typeof auth }).auth = auth;
    next();
  });
  app.use("/api", router);
  const server = app.listen(0, "127.0.0.1");
  try {
    await new Promise<void>(resolve => server.once("listening", resolve));
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const request = async (path: string, method = "GET", body?: unknown, scope: string | null = workspace, revision?: string) => {
      const response = await fetch(`http://127.0.0.1:${address.port}/api/yard${path}`, {
        method, headers: { "content-type": "application/json", ...(scope ? { "x-workspace-id": scope } : {}), ...(revision ? { "if-match": JSON.stringify(revision) } : {}) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(10000),
      });
      return { status: response.status, body: JSON.parse(await response.text()) };
    };
    await pool.query("INSERT INTO yard_workspaces (id,name) VALUES ($1,'Scan Yard'),($2,'Other Yard')", [workspace, otherWorkspace]);
    await pool.query("INSERT INTO yard_workspace_members (workspace_id,user_id,role) VALUES ($1,$3,'owner'),($2,$3,'owner')", [workspace, otherWorkspace, owner]);
    for (const [id, scope] of [[itemId, workspace], [privateItem, null], [foreignItem, otherWorkspace]]) {
      await pool.query("INSERT INTO yard_items (id,user_id,workspace_id,vendor,sku,description,unit_length) VALUES ($1,$2,$3,'Scan vendor',$4,'Pipe',20)", [id, owner, scope, id]);
    }
    // Legacy primary counts stay virtual even after a shelf is added.
    await pool.query("INSERT INTO yard_count_sessions (id,user_id,workspace_id,title,count_date) VALUES ($1,$3,$4,'Scan count','2026-11-19'),($2,$3,null,'Private scan count','2026-11-19')", [sessionId, privateSession, owner, workspace]);
    await pool.query("INSERT INTO yard_count_lines (session_id,item_id,primary_singles,unit_length_snapshot) VALUES ($1,$2,3,10)", [sessionId, itemId]);
    const first = await request("/shelves", "POST", { name: "Rack A" });
    const second = await request("/shelves", "POST", { name: "Rack B" });
    const privateShelf = await request("/shelves", "POST", { name: "Private shelf" }, null);
    const foreignShelf = await request("/shelves", "POST", { name: "Other shelf" }, otherWorkspace);
    assert.equal(first.status, 201);
    assert.equal(second.status, 201);
    assert.equal(privateShelf.status, 201);
    assert.equal((await request("/shelves", "POST", { name: "   " })).status, 400);
    const resolve = (code: string, scope: string | null = workspace) => request("/barcodes/resolve", "POST", { code }, scope);
    assert.deepEqual((await resolve(internalBarcode("item", itemId))).body, { type: "item", id: itemId, name: "Scan vendor / " + itemId });
    assert.equal((await resolve(first.body.barcode)).body.id, first.body.id);
    for (const code of ["123456789012", internalBarcode("item", foreignItem), internalBarcode("item", privateItem), privateShelf.body.barcode, foreignShelf.body.barcode]) {
      assert.equal((await resolve(code)).status, 404);
    }
    assert.equal((await resolve(first.body.barcode, null)).status, 404);
    assert.equal((await resolve(internalBarcode("item", itemId), null)).status, 404);
    assert.equal((await request(`/shelves/${foreignShelf.body.id}`, "PATCH", { name: "Hijacked" })).status, 404);
    assert.equal((await request(`/shelves/${privateShelf.body.id}`, "PATCH", { retired: true })).status, 404);
    assert.deepEqual((await request("/shelves")).body.map((s: { id: string }) => s.id).sort(), [first.body.id, second.body.id].sort());
    const renamed = await request(`/shelves/${first.body.id}`, "PATCH", { name: "Rack A renamed" });
    assert.equal(renamed.body.barcode, first.body.barcode, "renaming cannot change the printed identity");
    const select = (shelfId: string, selectedItem = itemId, session = sessionId, scope: string | null = workspace) =>
      request(`/sessions/${session}/scan-shelf`, "POST", { itemId: selectedItem, shelfId }, scope);
    for (const [shelf, item] of [[foreignShelf.body.id, itemId], [privateShelf.body.id, itemId], [first.body.id, foreignItem], [first.body.id, privateItem]]) {
      assert.equal((await select(shelf, item)).status, 404);
    }
    assert.equal((await select(first.body.id, itemId, sessionId, otherWorkspace)).status, 404);
    let reloaded = await request(`/sessions/${sessionId}`);
    assert.equal(reloaded.body.lines.length, 1);
    assert.equal(reloaded.body.locations.length, 1, "failed scans never materialize a shelf location");
    const [a, duplicateA] = await Promise.all([select(first.body.id), select(first.body.id)]);
    const b = await select(second.body.id);
    assert.equal(a.status, 200);
    assert.equal(a.body.id, duplicateA.body.id, "concurrent scan reuse creates only one session shelf");
    assert.equal(a.body.shelfId, first.body.id);
    assert.notEqual(a.body.id, b.body.id);
    const payload = (pieces: number) => ({
      primarySingles: pieces, primaryBundleCount: 0, primaryBundleSize: 5, overstockSingles: 0,
      overstockLifts: [], damagedSingles: 0, entryNote: "", entryPhotos: [],
    });
    const save = (location: string, pieces: number, scope: string | null = workspace, item = itemId, revision = "absent") =>
      request(`/sessions/${sessionId}/locations/${location}/items/${item}`, "PUT", payload(pieces), scope, revision);
    const firstSave = await save(a.body.id, 7);
    assert.equal(firstSave.status, 200);
    assert.equal((await save(b.body.id, 11)).status, 200);
    assert.equal((await save(a.body.id, 9, workspace, itemId, firstSave.body.revision)).status, 200);
    assert.equal((await save(a.body.id, 888, otherWorkspace)).status, 404);
    assert.equal((await save(a.body.id, 888, null)).status, 404);
    assert.equal((await save(a.body.id, 888, workspace, foreignItem)).status, 404);
    assert.equal((await save(a.body.id, 888, workspace, privateItem)).status, 404);
    // Manual area editing must retain shelf identities and their saved lines.
    assert.equal((await request(`/sessions/${sessionId}`, "PATCH", {
      title: "Scan count", status: "in_progress", areaNames: ["Manual area"], areaOrder: [null], areaKinds: ["area"],
    })).status, 200);
    reloaded = await request(`/sessions/${sessionId}`);
    const quantities = new Map(reloaded.body.lines.map((line: { locationId: string | null; totalPieces: number }) => [line.locationId, line.totalPieces]));
    assert.equal(quantities.get(a.body.id), 9);
    assert.equal(quantities.get(b.body.id), 11);
    assert.equal(quantities.get(null), 3, "historical primary quantity stays virtual and unchanged");
    assert.equal(reloaded.body.lines.reduce((sum: number, line: { totalLinearFeet: number }) => sum + line.totalLinearFeet, 0), 430);
    assert.equal(reloaded.body.locations.find((l: { id: string }) => l.id === a.body.id).shelfId, first.body.id);
    assert.equal((await request(`/shelves/${first.body.id}`, "PATCH", { retired: true })).status, 200);
    assert.equal((await resolve(first.body.barcode)).status, 404);
    assert.equal((await select(first.body.id)).status, 404);
    assert.equal((await save(a.body.id, 999)).status, 404, "retiring after scanning prevents a stale form from saving");
    const final = await request(`/sessions/${sessionId}`);
    assert.equal(final.body.lines.find((line: { locationId: string }) => line.locationId === a.body.id).totalPieces, 9);
    assert.equal((await request(`/sessions/${sessionId}`, "PATCH", { title: "Scan count", status: "completed" })).status, 200);
    assert.equal((await select(second.body.id)).status, 409);
    assert.equal((await select(privateShelf.body.id, privateItem, privateSession, null)).status, 200, "private Yard scanning also works");
    actor = outsider;
    assert.equal((await request("/shelves")).status, 404);
    assert.equal((await request(`/shelves/${second.body.id}`, "PATCH", { retired: true })).status, 404);
    assert.equal((await resolve(second.body.barcode)).status, 404);
    assert.deepEqual((await request("/shelves", "GET", undefined, null)).body, []);
    actor = null;
    assert.equal((await request("/shelves")).status, 401);
    assert.equal((await resolve(second.body.barcode)).status, 401);
  } finally {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    await pool.query("DELETE FROM yard_count_sessions WHERE user_id = $1", [owner]);
    await pool.query("DELETE FROM yard_shelves WHERE user_id = $1", [owner]);
    await pool.query("DELETE FROM yard_items WHERE user_id = $1", [owner]);
    await pool.query("DELETE FROM yard_workspaces WHERE id IN ($1,$2)", [workspace, otherWorkspace]);
  }
});

type ImportItem = {
  vendor: string;
  sku: string;
  description: string;
  expandedDescription?: string | null;
  unitLength: 10 | 16 | 20;
  liftSizes: number[];
  idNotes?: string | null;
};

const makeItem = (overrides: Partial<ImportItem> = {}): ImportItem => ({
  vendor: "North Pipe",
  sku: "NP-100",
  description: "EMT conduit",
  expandedDescription: null,
  unitLength: 10,
  liftSizes: [25],
  idNotes: null,
  ...overrides,
});

test("catalog PATCH reports safe field names and leaves the row unchanged on rejection", { timeout: 30000 }, async () => {
  const [{ default: express }, { default: router }, { pool }] = await Promise.all([
    import("express"), import("./pipeyard"), import("@workspace/db"),
  ]);
  const userId = `catalog-edit-${randomUUID()}`;
  const workspaceId = randomUUID();
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const auth = Object.assign(
      () => ({ userId, tokenType: "session_token" }),
      { [Symbol.for("@clerk/express.auth")]: true },
    );
    (req as unknown as { auth: typeof auth }).auth = auth;
    next();
  });
  app.use("/api", router);
  const server = app.listen(0, "127.0.0.1");
  try {
    await new Promise<void>((resolve, reject) => {
      server.once("listening", resolve);
      server.once("error", reject);
    });
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    await pool.query("INSERT INTO yard_workspaces (id, name) VALUES ($1, 'Catalog edit fixture')", [workspaceId]);
    await pool.query("INSERT INTO yard_workspace_members (workspace_id, user_id, role) VALUES ($1, $2, 'owner')", [workspaceId, userId]);
    const send = async (path = "", method = "GET", data?: unknown) => {
      const response = await fetch(`http://127.0.0.1:${address.port}/api/yard/items${path}`, {
        method, headers: { "content-type": "application/json", "x-workspace-id": workspaceId },
        body: data === undefined ? undefined : JSON.stringify(data),
        signal: AbortSignal.timeout(5000),
      });
      return { status: response.status, body: await response.json() };
    };
    const fixture = (sku: string) => ({ ...listSuppliedCatalog().find(item =>
      item.vendor === "CON" && item.sku === sku)!, images: [] });
    const [first, target, neighbor] = [fixture("EMT12"), fixture("EMT34"), fixture("EMT34RED")];
    const created = [];
    for (const item of [first, target, neighbor]) {
      const result = await send("", "POST", item);
      assert.equal(result.status, 201);
      created.push(CreateYardItemResponse.parse(result.body));
    }
    const [firstRow, targetRow, neighborRow] = created;
    const firstSave = await send(`/${firstRow.id}`, "PATCH", { ...first, description: "Half-inch fixture edit" });
    assert.equal(firstSave.status, 200);
    const firstSavedRow = UpdateYardItemForAccountResponse.parse(firstSave.body);
    assert.equal(firstSavedRow.id, firstRow.id);
    const valid = { ...target, description: "Three-quarter fixture edit", idNotes: null };
    assert.deepEqual(await send(`/${targetRow.id}`, "PATCH", {
      ...valid, expandedDescription: "x".repeat(2001), liftSizes: [0, -1],
    }), {
      status: 400, body: { error: "Invalid catalog item fields", invalidFields: ["expandedDescription", "liftSizes"] },
    });
    const readRows = async () => {
      const result = await send();
      assert.equal(result.status, 200);
      return new Map(ListYardItemsResponse.parse(result.body).map(row => [row.id, row]));
    };
    assert.deepEqual((await readRows()).get(targetRow.id), targetRow);
    const saved = await send(`/${targetRow.id}`, "PATCH", valid);
    assert.equal(saved.status, 200);
    const savedRow = UpdateYardItemForAccountResponse.parse(saved.body);
    assert.equal(savedRow.id, targetRow.id);
    assert.equal(savedRow.description, valid.description);
    assert.equal(savedRow.idNotes, null);
    const final = await readRows();
    assert.equal(final.size, 3);
    assert.deepEqual(final.get(targetRow.id), savedRow);
    assert.deepEqual(final.get(firstRow.id), firstSavedRow);
    assert.deepEqual(final.get(neighborRow.id), neighborRow);

    const paddedNotes = "\n  Verify the stamped 3/4-inch size.\nCheck the red stripe against the stock label.  \n";
    await pool.query("UPDATE yard_items SET id_notes = $2 WHERE id = $1", [neighborRow.id, paddedNotes]);
    const descriptionOnlyFields = {
      vendor: neighborRow.vendor,
      sku: neighborRow.sku,
      description: "Updated without sending identification notes",
      expandedDescription: neighborRow.expandedDescription,
      unitLength: neighborRow.unitLength,
      bundleSize: neighborRow.bundleSize,
      liftSizes: neighborRow.liftSizes,
      images: neighborRow.images,
    };
    const descriptionOnly = await send(`/${neighborRow.id}`, "PATCH", descriptionOnlyFields);
    assert.equal(descriptionOnly.status, 200);
    const descriptionSaved = UpdateYardItemForAccountResponse.parse(descriptionOnly.body);
    assert.equal(descriptionSaved.description, "Updated without sending identification notes");
    assert.equal(descriptionSaved.idNotes, paddedNotes, "an omitted ID Notes field preserves exact stored whitespace and line breaks");
    const afterOmission = (await readRows()).get(neighborRow.id);
    assert.equal(afterOmission?.description, "Updated without sending identification notes");
    assert.equal(afterOmission?.idNotes, paddedNotes, "a fresh catalog read preserves the exact multiline notes");

    const clearedNotes = await send(`/${neighborRow.id}`, "PATCH", { ...descriptionOnlyFields, idNotes: null });
    assert.equal(clearedNotes.status, 200);
    assert.equal(UpdateYardItemForAccountResponse.parse(clearedNotes.body).idNotes, null);
    const afterClear = (await readRows()).get(neighborRow.id);
    assert.equal(afterClear?.description, "Updated without sending identification notes");
    assert.equal(afterClear?.idNotes, null, "explicit null clears notes in a fresh catalog read");
  } finally {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    await pool.query("DELETE FROM yard_items WHERE user_id = $1", [userId]);
    await pool.query("DELETE FROM yard_workspaces WHERE id = $1", [workspaceId]);
  }
});

test("catalog deletion is blocked by saved photo-set pins and applied totals", { timeout: 30000 }, async (t) => {
  assert.ok(process.env.DATABASE_URL, "DATABASE_URL is required for saved photo-set deletion coverage");
  const [{ default: express }, { default: router }, { pool }] = await Promise.all([
    import("express"), import("./pipeyard"), import("@workspace/db"),
  ]);

  for (const reference of ["pins", "appliedTotals"] as const) {
    await t.test(`${reference} preserve the referenced catalog item and photo set`, async () => {
      const userId = `photo-set-delete-${randomUUID()}`;
      const workspaceId = randomUUID();
      const itemId = randomUUID();
      const sessionId = randomUUID();
      const photoSetId = randomUUID();
      const pins = reference === "pins"
        ? [{ id: "pin-1", x: 25, y: 40, label: "Pinned item", quantity: 3, itemId }]
        : [];
      const appliedTotals = reference === "appliedTotals"
        ? [{ itemId, quantity: 3 }]
        : [];

      const app = express();
      app.use(express.json());
      app.use((req, _res, next) => {
        const auth = Object.assign(
          () => ({ userId, tokenType: "session_token" }),
          { [Symbol.for("@clerk/express.auth")]: true },
        );
        (req as unknown as { auth: typeof auth }).auth = auth;
        next();
      });
      app.use("/api", router);
      const server = app.listen(0, "127.0.0.1");

      try {
        await new Promise<void>((resolve, reject) => {
          server.once("listening", resolve);
          server.once("error", reject);
        });
        const address = server.address();
        assert.ok(address && typeof address !== "string");

        await pool.query(
          "INSERT INTO yard_workspaces (id, name) VALUES ($1, 'Photo set delete fixture')",
          [workspaceId],
        );
        await pool.query(
          "INSERT INTO yard_workspace_members (workspace_id, user_id, role) VALUES ($1, $2, 'owner')",
          [workspaceId, userId],
        );
        await pool.query(
          `INSERT INTO yard_items (id, user_id, workspace_id, vendor, sku, description, unit_length)
           VALUES ($1, $2, $3, 'Photo set fixture', $4, 'Referenced catalog item', 20)`,
          [itemId, userId, workspaceId, `PHOTO-DELETE-${itemId}`],
        );
        await pool.query(
          `INSERT INTO yard_count_sessions (id, user_id, workspace_id, title, count_date)
           VALUES ($1, $2, $3, 'Photo set delete fixture', '2026-11-23')`,
          [sessionId, userId, workspaceId],
        );
        await pool.query(
          `INSERT INTO yard_count_photo_sets (id, session_id, title, pins, applied_totals)
           VALUES ($1, $2, 'Saved reference fixture', $3::jsonb, $4::jsonb)`,
          [photoSetId, sessionId, JSON.stringify(pins), JSON.stringify(appliedTotals)],
        );

        const response = await fetch(`http://127.0.0.1:${address.port}/api/yard/items/${itemId}`, {
          method: "DELETE",
          headers: { "content-type": "application/json", "x-workspace-id": workspaceId },
          signal: AbortSignal.timeout(5000),
        });
        assert.equal(response.status, 409);

        const item = await pool.query("SELECT id FROM yard_items WHERE id = $1", [itemId]);
        const photoSet = await pool.query(
          "SELECT id, pins, applied_totals FROM yard_count_photo_sets WHERE id = $1",
          [photoSetId],
        );
        assert.equal(item.rowCount, 1, "the referenced catalog item remains stored");
        assert.equal(photoSet.rowCount, 1, "the saved photo set remains stored");
        assert.deepEqual(photoSet.rows[0], {
          id: photoSetId,
          pins,
          applied_totals: appliedTotals,
        });
      } finally {
        if (server.listening) {
          await new Promise<void>((resolve, reject) => {
            server.close((error) => error ? reject(error) : resolve());
          });
        }
        await pool.query("DELETE FROM yard_count_photo_sets WHERE id = $1", [photoSetId]);
        await pool.query("DELETE FROM yard_count_sessions WHERE id = $1", [sessionId]);
        await pool.query("DELETE FROM yard_items WHERE id = $1", [itemId]);
        await pool.query(
          "DELETE FROM yard_workspace_members WHERE workspace_id = $1 AND user_id = $2",
          [workspaceId, userId],
        );
        await pool.query("DELETE FROM yard_workspaces WHERE id = $1", [workspaceId]);

        const remaining = await pool.query(
          `SELECT
             (SELECT count(*)::int FROM yard_count_photo_sets WHERE id = $1) AS photo_sets,
             (SELECT count(*)::int FROM yard_count_sessions WHERE id = $2) AS sessions,
             (SELECT count(*)::int FROM yard_items WHERE id = $3) AS items,
             (SELECT count(*)::int FROM yard_workspace_members WHERE workspace_id = $4 AND user_id = $5) AS members,
             (SELECT count(*)::int FROM yard_workspaces WHERE id = $4) AS workspaces`,
          [photoSetId, sessionId, itemId, workspaceId, userId],
        );
        assert.deepEqual(remaining.rows[0], {
          photo_sets: 0,
          sessions: 0,
          items: 0,
          members: 0,
          workspaces: 0,
        });
      }
    });
  }
});

test("catalog bundle size survives legacy edits and private-to-shared copies and can be cleared", { timeout: 30000 }, async () => {
  const [{ default: express }, { default: router }, { pool }] = await Promise.all([
    import("express"), import("./pipeyard"), import("@workspace/db"),
  ]);
  const userId = `catalog-bundle-${randomUUID()}`;
  const workspaceId = randomUUID();
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const auth = Object.assign(() => ({ userId, tokenType: "session_token" }), { [Symbol.for("@clerk/express.auth")]: true });
    Object.assign(req, { auth, log: { error: () => {} } });
    next();
  });
  app.use("/api", router);
  const server = app.listen(0, "127.0.0.1");
  try {
    await new Promise<void>((resolve, reject) => {
      server.once("listening", resolve);
      server.once("error", reject);
    });
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    await pool.query("INSERT INTO yard_workspaces (id, name) VALUES ($1, 'Bundle copy fixture')", [workspaceId]);
    await pool.query("INSERT INTO yard_workspace_members (workspace_id, user_id, role) VALUES ($1, $2, 'owner')", [workspaceId, userId]);
    const send = async (path: string, method = "GET", data?: unknown, shared = false) => {
      const response = await fetch(`http://127.0.0.1:${address.port}/api/yard${path}`, {
        method, headers: { "content-type": "application/json", ...(shared && { "x-workspace-id": workspaceId }) },
        body: data === undefined ? undefined : JSON.stringify(data), signal: AbortSignal.timeout(5000),
      });
      return { status: response.status, body: await response.json() };
    };
    const input = { ...listSuppliedCatalog().find(item => item.sku === "EMT12")!, images: [] };
    for (const bundleSize of [0, -1, 1.5, 2_147_483_648, "5", true]) {
      assert.equal((await send("/items", "POST", { ...input, bundleSize })).status, 400);
    }
    const created = await send("/items", "POST", { ...input, bundleSize: 5 });
    assert.equal(created.status, 201);
    const saved = CreateYardItemResponse.parse(created.body);
    assert.equal(saved.bundleSize, 5);
    const read = async (shared = false) => {
      const result = await send("/items", "GET", undefined, shared);
      assert.equal(result.status, 200);
      return ListYardItemsResponse.parse(result.body);
    };
    assert.deepEqual(await read(), [saved]);
    const edited = await send(`/items/${saved.id}`, "PATCH", { ...input, unitLength: 16 });
    assert.equal(edited.status, 200);
    const editedItem = UpdateYardItemForAccountResponse.parse(edited.body);
    assert.equal(editedItem.bundleSize, 5);
    for (const bundleSize of [0, -1, 1.5, 2_147_483_648, "5", true]) {
      const rejected = await send(`/items/${saved.id}`, "PATCH", { ...input, bundleSize });
      assert.deepEqual(rejected, { status: 400, body: { error: "Invalid catalog item fields", invalidFields: ["bundleSize"] } });
    }
    assert.deepEqual(await read(), [editedItem]);
    const blank = await send("/items", "POST", { ...input, sku: "BUNDLE-UNSET" });
    assert.equal(blank.status, 201);
    assert.equal(CreateYardItemResponse.parse(blank.body).bundleSize, null);
    const copy = await send(`/workspaces/${workspaceId}/private-copy`, "POST");
    assert.equal(copy.status, 200, JSON.stringify(copy.body));
    const copied = (await read(true)).find(item => item.sku === input.sku);
    assert.ok(copied);
    assert.notEqual(copied.id, saved.id);
    assert.equal(copied.bundleSize, 5);
    assert.equal(copied.unitLength, 16);
    assert.equal((await read(true)).find(item => item.sku === "BUNDLE-UNSET")?.bundleSize, null);
    for (const shared of [false, true]) {
      const imported = await send("/items/import-supplied", "POST", undefined, shared);
      assert.equal(imported.status, 200);
      const matching = (await read(shared)).filter(item => item.vendor === input.vendor && item.sku === input.sku);
      assert.equal(matching.length, 1, "same-Yard import deduplication still applies");
      assert.equal(matching[0].bundleSize, 5, "import must not overwrite the saved quantity");
    }
    const cleared = await send(`/items/${saved.id}`, "PATCH", { ...input, bundleSize: null });
    assert.equal(cleared.status, 200);
    assert.equal((await read()).find(item => item.id === saved.id)?.bundleSize, null);
    assert.equal((await read(true)).find(item => item.id === copied.id)?.bundleSize, 5);
  } finally {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    await pool.query("DELETE FROM yard_items WHERE user_id = $1", [userId]);
    await pool.query("DELETE FROM yard_workspaces WHERE id = $1", [workspaceId]);
  }
});

function responseRecorder() {
  const result: { statusCode: number; body: unknown } = { statusCode: 200, body: undefined };
  const response = {
    status(code: number) {
      result.statusCode = code;
      return response;
    },
    json(body: unknown) {
      result.body = body;
      return response;
    },
  } as unknown as Response;
  return { result, response };
}

function deferredSignal() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => { resolve = done; });
  return { promise, resolve };
}

async function within<T>(promise: Promise<T>, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error(`Timed out: ${label}`)), 5000);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

test("count saves and deletes serialize with completion on the real session row", { timeout: 90000 }, async (t) => {
  assert.ok(process.env.DATABASE_URL, "DATABASE_URL is required for concurrency regression coverage");
  const [{ default: express }, { default: router }, { pool }] = await Promise.all([
    import("express"), import("./pipeyard"), import("@workspace/db"),
  ]);
  type PoolClient = NonNullable<Parameters<Parameters<typeof pool.connect>[0]>[1]>;
  const actorId = `count-race-${randomUUID()}`;
  const workspaceId = randomUUID();
  const itemId = randomUUID();
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const auth = Object.assign(
      () => ({ userId: actorId, tokenType: "session_token" }),
      { [Symbol.for("@clerk/express.auth")]: true },
    );
    (req as unknown as { auth: typeof auth }).auth = auth;
    next();
  });
  app.use("/api", router);
  const server = app.listen(0, "127.0.0.1");
  try {
    await new Promise<void>((resolve, reject) => {
      server.once("listening", resolve);
      server.once("error", reject);
    });
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const request = async (path: string, method: string, body?: unknown, revision?: string) => {
      const response = await fetch(`http://127.0.0.1:${address.port}/api${path}`, {
        method,
        headers: { "content-type": "application/json", "x-workspace-id": workspaceId, ...(revision ? { "if-match": JSON.stringify(revision) } : {}) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(10000),
      });
      const text = await response.text();
      return { status: response.status, body: text && response.status !== 204 ? JSON.parse(text) : null };
    };
    await pool.query("INSERT INTO yard_workspaces (id, name) VALUES ($1, 'Count race fixture')", [workspaceId]);
    await pool.query(
      "INSERT INTO yard_workspace_members (workspace_id, user_id, role) VALUES ($1, $2, 'owner')",
      [workspaceId, actorId],
    );
    await pool.query(
      `INSERT INTO yard_items (id, user_id, workspace_id, vendor, sku, description, unit_length)
       VALUES ($1, $2, $3, 'Race fixture', $4, 'Race pipe', 20)`,
      [itemId, actorId, workspaceId, `RACE-${itemId}`],
    );

    for (const located of [false, true]) {
      for (const method of ["PUT", "DELETE"]) {
        for (const completionFirst of [true, false]) {
          await t.test(`${located ? "location" : "primary"} ${method}: ${completionFirst ? "completion" : "mutation"} first`, async () => {
            const sessionId = randomUUID();
            const locationId = randomUUID();
            await pool.query(
              `INSERT INTO yard_count_sessions (id, user_id, workspace_id, title, count_date)
               VALUES ($1, $2, $3, 'Race count', '2026-10-24')`,
              [sessionId, actorId, workspaceId],
            );
            if (located) {
              await pool.query(
                `INSERT INTO yard_count_locations (id, session_id, name, kind, position)
                 VALUES ($1, $2, 'Primary location', 'primary', 0)`,
                [locationId, sessionId],
              );
            }
            const lineTable = located ? "yard_count_location_lines" : "yard_count_lines";
            const keyColumn = located ? "location_id" : "session_id";
            const key = located ? locationId : sessionId;
            await pool.query(
              `INSERT INTO ${lineTable} (${keyColumn}, item_id, primary_singles, entry_note, unit_length_snapshot)
               VALUES ($1, $2, 3, 'Before race', 16)`, [key, itemId],
            );
            const current = await request(`/yard/sessions/${sessionId}`, "GET");
            const revision = current.body.lines[0].revision;
            const before = await pool.query(`SELECT * FROM ${lineTable} WHERE ${keyColumn} = $1`, [key]);
            const firstLocked = deferredSignal();
            const secondAttempted = deferredSignal();
            const releaseFirst = deferredSignal();
            const originals = new Map<PoolClient, PoolClient["query"]>();
            const attempts: number[] = [];
            let acquired = 0;

            // Pause the actual first SELECT FOR UPDATE *after PostgreSQL grants
            // it*, retaining its transaction/row lock. No fake mutex or sleeps
            // decide the order. All route reads/writes still execute against PG.
            const instrument = (client: PoolClient) => {
              if (originals.has(client)) return;
              const original = client.query;
              originals.set(client, original);
              client.query = new Proxy(original, {
                apply(target, thisArg, args) {
                  const config = args[0];
                  const text = typeof config === "string" ? config : config?.text;
                  const values = args[1] ?? config?.values;
                  const matches = typeof text === "string" && /for update/i.test(text)
                    && text.includes("yard_count_sessions") && Array.isArray(values) && values.includes(sessionId);
                  if (matches) {
                    attempts.push((client as PoolClient & { processID: number }).processID);
                    if (attempts.length === 2) secondAttempted.resolve();
                  }
                  const pending = Reflect.apply(target, thisArg, args);
                  if (!matches) return pending;
                  assert.ok(pending instanceof Promise, "Drizzle session-lock query must return a promise");
                  return pending.then(async (result: unknown) => {
                    acquired += 1;
                    if (acquired === 1) {
                      firstLocked.resolve();
                      await releaseFirst.promise;
                    }
                    return result;
                  });
                },
              });
            };
            pool.on("acquire", instrument);
            const path = `/yard/sessions/${sessionId}`;
            const linePath = `${path}${located ? `/locations/${locationId}` : ""}/items/${itemId}`;
            const saveBody = {
              primarySingles: 9, primaryBundleCount: 0, primaryBundleSize: 5,
              overstockSingles: 0, overstockLifts: [], damagedSingles: 0,
              entryNote: "After race", entryPhotos: [],
            };
            const complete = () => request(path, "PATCH", { title: "Race count", status: "completed" });
            const mutate = () => request(linePath, method, method === "PUT" ? saveBody : undefined, revision);
            const pending: ReturnType<typeof request>[] = [];
            try {
              pending.push(completionFirst ? complete() : mutate());
              await within(firstLocked.promise, "first request acquiring the session lock");
              pending.push(completionFirst ? mutate() : complete());
              await within(secondAttempted.promise, "second request reaching the session lock");
              await within((async () => {
                const deadline = Date.now() + 4000;
                while (Date.now() < deadline) {
                  const blocked = await pool.query(
                    "SELECT $1::int = ANY(pg_blocking_pids($2::int)) AS blocked", attempts,
                  );
                  if (blocked.rows[0].blocked) return;
                  // Observe PG's wait graph, not elapsed time, to prove overlap.
                  await new Promise((resolve) => setTimeout(resolve, 10));
                }
                assert.fail("second request did not wait on the first transaction");
              })(), "PostgreSQL confirming the second transaction is blocked");
              assert.equal(acquired, 1, "second request cannot pass the row lock before the first commits");
              releaseFirst.resolve();
              const [first, second] = await within(Promise.all(pending), "both overlapping requests completing");
              assert.equal((completionFirst ? first : second).status, 200);
              const mutation = completionFirst ? second : first;
              assert.equal(mutation.status, completionFirst ? 409 : method === "PUT" ? 200 : 204);
              if (completionFirst) {
                assert.deepEqual(mutation.body, { error: "Completed count sessions are read-only" });
              } else if (method === "PUT") {
                assert.equal(mutation.body.totalPieces, 9);
                assert.equal(mutation.body.totalLinearFeet, 144);
                assert.equal(mutation.body.unitLengthSnapshot, 16);
              }
              const finalSession = await pool.query("SELECT status FROM yard_count_sessions WHERE id = $1", [sessionId]);
              assert.equal(finalSession.rows[0].status, "completed");
              const after = await pool.query(`SELECT * FROM ${lineTable} WHERE ${keyColumn} = $1`, [key]);
              if (completionFirst) {
                assert.deepEqual(after.rows, before.rows, "rejected mutation must not change any saved line fields");
              } else if (method === "DELETE") {
                assert.equal(after.rows.length, 0);
              } else {
                assert.equal(after.rows.length, 1);
                assert.equal(after.rows[0].primary_singles, 9);
                assert.equal(after.rows[0].entry_note, "After race");
                assert.equal(after.rows[0].unit_length_snapshot, 16);
              }
            } finally {
              releaseFirst.resolve();
              await Promise.allSettled(pending);
              pool.off("acquire", instrument);
              for (const [client, original] of originals) client.query = original;
            }
          });
        }
      }
    }
  } finally {
    await pool.query("DELETE FROM yard_workspaces WHERE id = $1", [workspaceId]);
    if (server.listening) {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => error ? reject(error) : resolve());
      });
    }
  }
});

test("manual photo sets respect session and location boundaries and apply only reviewed singles", { timeout: 90000 }, async (t) => {
  assert.ok(process.env.DATABASE_URL, "DATABASE_URL is required for photo-set route coverage");
  const [{ default: express }, { default: router }, { default: storageRouter }, { pool }, { ObjectStorageService }] = await Promise.all([
    import("express"), import("./pipeyard"), import("./storage"), import("@workspace/db"), import("../lib/objectStorage"),
  ]);
  const ownerId = `photo-pile-${randomUUID()}`;
  const workspaceId = randomUUID();
  const itemId = randomUUID();
  const sessionId = randomUUID();
  const otherSessionId = randomUUID();
  const completedSessionId = randomUUID();
  const locationId = randomUUID();
  const completedLocationId = randomUUID();
  const app = express();
  let origin: string;
  const provider = installPhotoSetStorage(t, app, () => origin);
  app.use(express.json());
  app.use((req, _res, next) => {
    const userId = req.get("x-test-user") ?? ownerId;
    const auth = Object.assign(
      () => ({ userId, tokenType: "session_token" }),
      { [Symbol.for("@clerk/express.auth")]: true },
    );
    (req as unknown as { auth: typeof auth }).auth = auth;
    next();
  });
  app.use("/api", router);
  app.use("/api", storageRouter);
  const server = app.listen(0, "127.0.0.1");
  try {
    await new Promise<void>((resolve, reject) => {
      server.once("listening", resolve);
      server.once("error", reject);
    });
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const port = address.port;
    origin = `http://127.0.0.1:${port}`;
    const request = async (path: string, method: string, body?: unknown, userId = ownerId, revision?: string,
      extraHeaders: Record<string, string> = {}) => {
      const response = await fetch(`http://127.0.0.1:${port}/api${path}`, {
        method,
        headers: {
          "content-type": "application/json",
          "x-workspace-id": workspaceId,
          "x-test-user": userId,
          ...(revision ? { "if-match": JSON.stringify(revision) } : {}),
          ...extraHeaders,
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(10000),
      });
      const text = await response.text();
      return { status: response.status, body: text && response.status !== 204 ? JSON.parse(text) : null };
    };
    await pool.query("INSERT INTO yard_workspaces (id, name) VALUES ($1, 'Photo pile fixture')", [workspaceId]);
    await pool.query(
      "INSERT INTO yard_workspace_members (workspace_id, user_id, role) VALUES ($1, $2, 'owner')",
      [workspaceId, ownerId],
    );
    await pool.query(
      `INSERT INTO yard_items (id, user_id, workspace_id, vendor, sku, description, unit_length)
       VALUES ($1, $2, $3, 'Photo fixture', $4, 'Manual count pipe', 20)`,
      [itemId, ownerId, workspaceId, `PHOTO-${itemId}`],
    );
    for (const id of [sessionId, otherSessionId, completedSessionId]) {
      await pool.query(
        `INSERT INTO yard_count_sessions (id, user_id, workspace_id, title, count_date)
         VALUES ($1, $2, $3, 'Photo pile count', '2026-11-05')`,
        [id, ownerId, workspaceId],
      );
    }
    await pool.query(
      `INSERT INTO yard_count_locations (id, session_id, name, kind, position)
       VALUES ($1, $2, 'Overstock', 'overstock', 0), ($3, $4, 'Primary', 'primary', 0)`,
      [locationId, sessionId, completedLocationId, completedSessionId],
    );
    await pool.query(
      `INSERT INTO yard_count_location_lines
       (location_id, item_id, primary_singles, primary_bundle_count, primary_bundle_size, overstock_singles, damaged_singles, unit_length_snapshot)
       VALUES ($1, $2, 4, 2, 5, 5, 3, 16)`,
      [locationId, itemId],
    );
    const setBody = {
      locationId,
      title: "North rack",
      compositionMode: "manual",
      photos: [],
      pins: [],
    };
    const sessionSets = `/yard/sessions/${sessionId}/photo-sets`;
    const captureId = randomUUID();
    const captureKey: Record<string, string> = { "idempotency-key": captureId, "x-count-scope": "selected" };
    const reserve = (path = sessionSets, body = setBody, token = captureKey, actor = ownerId) =>
      request(path, "POST", body, actor, undefined, token);
    const [created, retried] = await Promise.all([reserve(), reserve()]);
    assert.equal(created.status, 201);
    assert.equal(retried.status, 201);
    assert.equal(created.body.id, captureId);
    assert.equal(created.body.revision, retried.body.revision, "repeating a reservation creates no new revision or set");
    const photoSetId = created.body.id as string;
    const savedSets = await request(sessionSets, "GET");
    assert.equal(savedSets.status, 200);
    assert.deepEqual(savedSets.body.map((set: { id: string }) => set.id), [captureId]);
    assert.equal((await reserve(sessionSets, { ...setBody, title: "Changed title" })).status, 409);
    assert.equal((await reserve(sessionSets, setBody, { ...captureKey, "x-workspace-id": randomUUID() })).status, 404);
    assert.equal((await reserve(sessionSets, setBody, captureKey, "not-a-member")).status, 404);
    assert.equal((await request(`/yard/sessions/${otherSessionId}/photo-sets`, "GET", undefined, "not-a-member")).status, 404);
    assert.equal(
      (await request(`/yard/sessions/${otherSessionId}/photo-sets`, "POST", { ...setBody, locationId })).status,
      404,
      "a location from another session cannot be attached",
    );
    let photoRevision = created.body.revision as string;
    const grant = await request("/storage/uploads/request-url", "POST", {
      name: "capture.png", size: 1200, contentType: "image/png", sessionId, locationId, photoSetId,
    });
    assert.equal(grant.status, 200);
    assert.deepEqual(Object.keys(grant.body).sort(), ["objectPath", "uploadURL"]);
    const { objectPath: path, uploadURL } = grant.body as { objectPath: string; uploadURL: string };
    const readPhoto = (userId = ownerId) => fetch(`${origin}/api/storage${path}`, {
      headers: { "x-workspace-id": workspaceId, "x-test-user": userId },
      signal: AbortSignal.timeout(10000),
    });
    const put = (bytes: Buffer) => fetch(uploadURL, {
      method: "PUT", headers: { "content-type": "image/png" }, body: new Uint8Array(bytes),
      signal: AbortSignal.timeout(10000),
    });
    let verifyOther: ((path: string) => Promise<boolean>) | undefined;
    t.mock.method(ObjectStorageService.prototype, "verifyUploadedImage", async (objectPath: string, size: number, type: string) => {
      assert.ok(verifyOther, `Unexpected legacy verification for ${objectPath}`);
      assert.deepEqual([size, type], [1200, "image/png"]);
      return verifyOther(objectPath);
    });
    const photos = [{ objectPath: path, position: 0, x: 0, y: 0, width: 100, height: 100 }];
    const savePhoto = () => request(`/yard/photo-sets/${photoSetId}`, "PUT", { ...setBody, photos }, ownerId, photoRevision);
    assert.equal((await savePhoto()).status, 400, "an upload reservation without verified image bytes remains unsaved");
    assert.deepEqual((await request(sessionSets, "GET")).body[0].photos, []);
    const original = fixturePhoto(11);
    provider.loseNextPutAcknowledgement();
    await assert.rejects(put(original), "the provider commits the first PUT but drops its response");
    const preview = await readPhoto();
    assert.equal(preview.status, 200, "an authorized editor can still preview the staged upload");
    assert.deepEqual(Buffer.from(await preview.arrayBuffer()), original);
    assert.equal((await put(original)).status, 200, "an uncertain first PUT can safely retry");
    const savedCapture = await savePhoto();
    assert.equal(savedCapture.status, 200);
    photoRevision = savedCapture.body.revision;
    assert.deepEqual((await request(sessionSets, "GET")).body[0].photos, photos);
    assert.equal((await put(fixturePhoto(99))).status, 200, "the original grant still targets staging");
    const readSaved = await readPhoto();
    assert.equal(readSaved.status, 200);
    assert.equal(readSaved.headers.get("cache-control"), "private, no-store");
    assert.deepEqual(Buffer.from(await readSaved.arrayBuffer()), original);
    assert.equal((await readPhoto("not-a-member")).status, 404);
    const update = async (quantity: number, pins = [{
      id: "manual-pin-1", x: 42.5, y: 63, label: "Upper row", quantity, itemId,
    }]) => {
      const saved = await request(`/yard/photo-sets/${photoSetId}`, "PUT", { ...setBody, photos, pins }, ownerId, photoRevision);
      if (saved.status === 200) photoRevision = saved.body.revision;
      return saved;
    };
    assert.equal((await update(7)).status, 200);
    assert.equal((await reserve()).status, 409, "reservation replay cannot reset a set a teammate has edited");
    assert.equal((await request(`/yard/sessions/${sessionId}`, "GET")).body.lines[0].overstockSingles, 5,
      "saving mapped pins has not applied any inventory");
    const applyPath = `/yard/photo-sets/${photoSetId}/apply`;
    const apply = async () => {
      const latest = await request(`/yard/sessions/${sessionId}`, "GET");
      const line = latest.body.lines[0];
      const result = await request(applyPath, "POST", { lines: [{ itemId, revision: line.revision, unitLength: 16 }] }, ownerId, photoRevision);
      if (result.status === 200) photoRevision = result.body.photoSet.revision;
      return result;
    };
    assert.equal((await apply()).status, 200);
    let [line] = (await pool.query(
      `SELECT primary_singles, primary_bundle_count, overstock_singles, damaged_singles, unit_length_snapshot
       FROM yard_count_location_lines WHERE location_id = $1 AND item_id = $2`,
      [locationId, itemId],
    )).rows;
    assert.deepEqual(line, {
      primary_singles: 4,
      primary_bundle_count: 2,
      overstock_singles: 12,
      damaged_singles: 3,
      unit_length_snapshot: 16,
    });
    assert.equal((await apply()).status, 200, "re-applying identical pins does not double count");
    await update(9);
    assert.equal((await apply()).status, 200);
    [line] = (await pool.query(
      `SELECT primary_singles, primary_bundle_count, overstock_singles, damaged_singles
       FROM yard_count_location_lines WHERE location_id = $1 AND item_id = $2`,
      [locationId, itemId],
    )).rows;
    assert.deepEqual(line, {
      primary_singles: 4,
      primary_bundle_count: 2,
      overstock_singles: 14,
      damaged_singles: 3,
    });
    assert.equal((await update(9, [])).status, 200);
    assert.equal((await apply()).status, 200, "clearing pins reverses only their prior contribution");

    await t.test("abandoned capture cleanup preserves every attachment store and serializes with verified saves", async () => {
      const [{ drizzle }, schema, { cleanupPhotoUploads }] = await Promise.all([
        import("drizzle-orm/node-postgres"), import("@workspace/db/schema"), import("../lib/photoUploadCleanup"),
      ]);
      const fixture = await pool.connect();
      const newPath = () => `/objects/uploads/${randomUUID()}`;
      const now = new Date();
      const old = new Date(now.getTime() - 26 * 60 * 60_000);
      const liveGrant = new Date(now.getTime() - 24 * 60 * 60_000 - 5 * 60_000);
      const [stale, empty, retry, recent, newGeneration, legacy, area, catalog, map, mapGrant,
        countEntry, unscoped, foreign, invalidScope, saveWins, cleanupWins] = Array.from({ length: 16 }, newPath) as
        [string, string, string, string, string, string, string, string, string, string,
          string, string, string, string, string, string];
      const grant = async (objectPath: string, createdAt = old, session: string | null = sessionId,
        set: string | null = photoSetId, item: string | null = null) => {
        await pool.query(
          `INSERT INTO yard_image_uploads(workspace_id,user_id,session_id,location_id,photo_set_id,object_path,name,content_type,size,created_at,item_id)
           VALUES ($1,$2,$3,$4,$5,$6,'fixture.png','image/png',1200,$7,$8)`,
          [workspaceId, ownerId, session, session === sessionId ? locationId : null, set, objectPath, createdAt, item],
        );
      };
      try {
        // No production schema or object writes: the claim table is private
        // to this fixture connection and the grants belong to this test Yard.
        await fixture.query(`CREATE TEMP TABLE yard_photo_upload_cleanup_claims (
          object_path text primary key, session_id uuid not null)`);
        const connection = drizzle(fixture, { schema });
        await pool.query("UPDATE yard_image_uploads SET created_at = $2 WHERE object_path = $1", [path, old]);
        for (const objectPath of [stale, empty, retry, newGeneration, legacy, area, catalog, map, mapGrant]) await grant(objectPath);
        await grant(recent, liveGrant);
        await grant(countEntry, old, sessionId, null, itemId);
        await grant(unscoped, old, null, null);
        const otherSet = randomUUID();
        await pool.query("INSERT INTO yard_count_photo_sets(id,session_id,title) VALUES ($1,$2,'Other')", [otherSet, otherSessionId]);
        await grant(foreign, old, otherSessionId, otherSet);
        await grant(invalidScope, old, sessionId, otherSet);
        await pool.query("INSERT INTO yard_count_lines(session_id,item_id,entry_photos) VALUES ($1,$2,ARRAY[$3]::text[])", [sessionId, itemId, legacy]);
        await pool.query("UPDATE yard_count_location_lines SET entry_photos = ARRAY[$3]::text[] WHERE location_id = $1 AND item_id = $2", [locationId, itemId, area]);
        await pool.query("UPDATE yard_items SET images = ARRAY[$2]::text[] WHERE id = $1", [itemId, catalog]);
        await pool.query("INSERT INTO yard_map_sources(user_id,workspace_id,kind,active,object_path) VALUES ($1,$2,'image',false,$3)", [ownerId, workspaceId, map]);
        await pool.query("INSERT INTO yard_map_uploads(object_path,user_id,workspace_id,size,content_type,expires_at) VALUES ($1,$2,$3,1200,'image/png',$4)", [mapGrant, ownerId, workspaceId, old]);

        const seen: string[] = [];
        const removed: string[] = [];
        const version = { generation: "9007199254740993", metageneration: "1" };
        let fail = true;
        let replaced = true;
        let inspectSaveWinner: (() => Promise<void>) | undefined;
        const storage = {
          async findStalePhotoUpload(objectPath: string) {
            seen.push(objectPath);
            if (objectPath === saveWins) await inspectSaveWinner?.();
            if (objectPath === newGeneration) return "defer" as const;
            return objectPath === empty ? null : version;
          },
          async deletePhotoUploadGeneration(objectPath: string, expected: typeof version) {
            assert.deepEqual(expected, version);
            if (objectPath === retry && fail) throw new Error("provider temporarily unavailable");
            if (objectPath === stale && replaced) return false;
            removed.push(objectPath);
            return true;
          },
        };
        const sweep = (apply: boolean, after?: string) => cleanupPhotoUploads({ sessionId, apply, after }, connection, storage, now);
        const findGrants = async (paths: string[]) => (await pool.query(
          "SELECT object_path FROM yard_image_uploads WHERE object_path = any($1) ORDER BY object_path", [paths],
        )).rows.map(row => row.object_path);
        const dry = await sweep(false);
        assert.deepEqual(dry, { scanned: 4, eligible: 3, removed: 0, deferred: 1, failed: 0, nextCursor: null });
        assert.deepEqual(seen.sort(), [stale, empty, retry, newGeneration].sort());
        assert.equal(removed.length, 0);
        assert.equal((await fixture.query("SELECT * FROM yard_photo_upload_cleanup_claims")).rowCount, 0);
        const first = await sweep(true);
        assert.deepEqual(first, { scanned: 4, eligible: 3, removed: 1, deferred: 2, failed: 1, nextCursor: null });
        assert.deepEqual(await findGrants([stale, empty, retry]), []);
        assert.deepEqual(await findGrants([path, recent, newGeneration, legacy, area, catalog, map, mapGrant, countEntry, unscoped, foreign, invalidScope]),
          [path, recent, newGeneration, legacy, area, catalog, map, mapGrant, countEntry, unscoped, foreign, invalidScope].sort());
        fail = false;
        replaced = false;
        assert.equal((await sweep(true)).removed, 2);
        assert.equal((await sweep(true)).removed, 0);
        assert.deepEqual(removed.sort(), [retry, stale].sort(), "retry never deletes additional bytes");

        await grant(saveWins);
        const toPhoto = (objectPath: string) => ({ ...photos[0]!, objectPath, position: 1 });
        const saveExtra = (objectPath: string) => request(`/yard/photo-sets/${photoSetId}`, "PUT",
          { ...setBody, photos: [...photos, toPhoto(objectPath)] }, ownerId, photoRevision);
        verifyOther = async () => true;
        // The scan sees an unattached object. A save commits while the worker
        // checks storage, so the fresh reference check after locking must win.
        inspectSaveWinner = async () => {
          const saved = await saveExtra(saveWins);
          assert.equal(saved.status, 200);
          photoRevision = saved.body.revision;
        };
        const winner = await sweep(true);
        assert.equal(winner.failed, 0);
        assert.equal(winner.deferred, 2, "a newly attached path and a recent storage object are deferred");
        assert.deepEqual(await findGrants([saveWins]), [saveWins]);
        assert.equal(removed.includes(saveWins), false);

        // Keep verification in progress while cleanup revokes the grant.
        // A successful byte check alone must no longer allow this save.
        await grant(cleanupWins);
        const verifying = deferredSignal();
        const allowVerification = deferredSignal();
        verifyOther = async (objectPath) => {
          assert.equal(objectPath, cleanupWins);
          verifying.resolve();
          await allowVerification.promise;
          return true;
        };
        const saving = saveExtra(cleanupWins);
        try {
          await within(verifying.promise, "capture entered verification");
          assert.equal((await sweep(true)).removed, 1);
        } finally {
          allowVerification.resolve();
          const rejected = await saving;
          assert.equal(rejected.status, 409);
        }
        assert.deepEqual((await request(sessionSets, "GET")).body[0].photos, [...photos, toPhoto(saveWins)]);
        assert.deepEqual(await findGrants([cleanupWins]), []);

        const batch = Array.from({ length: 11 }, newPath);
        for (const objectPath of batch) await grant(objectPath);
        const page = await sweep(false);
        assert.equal(page.scanned, 10);
        assert.ok(page.nextCursor);
        assert.equal((await sweep(false, page.nextCursor)).scanned, 2, "bounded pages advance past deferred objects");
      } finally {
        verifyOther = undefined;
        fixture.release(true);
      }
    });
    provider.removeSavedPhoto(path);
    assert.equal((await readPhoto()).status, 404, "a missing saved snapshot must not fall back to the replayed staging object");
    assert.equal((await request(`/yard/photo-sets/${photoSetId}`, "DELETE", undefined, ownerId, photoRevision)).status, 204);

    const completedSet = await request(`/yard/sessions/${completedSessionId}/photo-sets`, "POST", {
      ...setBody,
      locationId: completedLocationId,
    });
    assert.equal(completedSet.status, 201);
    const completedSetId = completedSet.body.id as string;
    assert.equal(
      (await request(`/yard/sessions/${completedSessionId}`, "PATCH", {
        title: "Completed photo count",
        status: "completed",
      })).status,
      200,
    );
    assert.equal((await request(`/yard/photo-sets/${completedSetId}`, "DELETE")).status, 409);
    assert.equal(
      (await request("/storage/uploads/request-url", "POST", {
        name: "pile.jpg",
        size: 1200,
        contentType: "image/jpeg",
        sessionId: completedSessionId,
        locationId: completedLocationId,
        photoSetId: completedSetId,
      })).status,
      409,
      "completed sessions reject new protected photo uploads",
    );
  } finally {
    await pool.query("DELETE FROM yard_workspaces WHERE id = $1", [workspaceId]).catch(() => undefined);
    if (server.listening) {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => error ? reject(error) : resolve());
      });
    }
  }
});

async function callEndpoint(
  handler: ReturnType<typeof createCatalogImportEndpoint>,
  body: unknown,
) {
  const { result, response } = responseRecorder();
  await handler(
    { body } as Request,
    response,
    (() => undefined) as NextFunction,
  );
  return result;
}

function makeStore() {
  const users = new Map<string, Map<string, ImportItem>>();
  const insertRows = async (userId: string, items: ImportItem[]) => {
    let catalog = users.get(userId);
    if (!catalog) {
      catalog = new Map();
      users.set(userId, catalog);
    }
    const created: Array<{ vendor: string; sku: string }> = [];
    for (const item of items) {
      const key = JSON.stringify([item.vendor, item.sku]);
      if (catalog.has(key)) continue;
      catalog.set(key, structuredClone(item));
      created.push({ vendor: item.vendor, sku: item.sku });
    }
    return created;
  };
  return { users, insertRows };
}

test("item deletion and primary/location saves preserve history in both lock orderings", { timeout: 60_000 }, async (t) => {
  if (!process.env.DATABASE_URL) {
    t.skip("DATABASE_URL is required for the item deletion concurrency test");
    return;
  }
  const [{ default: express }, { default: pipeyardRouter }, { pool }] = await Promise.all([
    import("express"),
    import("./pipeyard"),
    import("@workspace/db"),
  ]);
  const actorId = `item-delete-race-${randomUUID()}`;
  const workspaceId = randomUUID();
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const auth = Object.assign(
      () => ({ userId: actorId, tokenType: "session_token" }),
      { [Symbol.for("@clerk/express.auth")]: true },
    );
    (req as unknown as { auth: typeof auth }).auth = auth;
    next();
  });
  app.use("/api", pipeyardRouter);
  const server = app.listen(0, "127.0.0.1");
  try {
    await new Promise<void>((resolve, reject) => {
      server.once("listening", resolve);
      server.once("error", reject);
    });
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const baseUrl = `http://127.0.0.1:${address.port}/api`;
    await pool.query("INSERT INTO yard_workspaces (id, name) VALUES ($1, 'Item deletion race')", [workspaceId]);
    await pool.query(
      "INSERT INTO yard_workspace_members (workspace_id, user_id, role) VALUES ($1, $2, 'owner')",
      [workspaceId, actorId],
    );

    for (const shared of [false, true]) {
      for (const locationScoped of [false, true]) {
        for (const saveFirst of [true, false]) {
          await t.test(`${shared ? "workspace" : "private"} ${locationScoped ? "location" : "primary"} ${saveFirst ? "save-first" : "delete-first"}`, async () => {
            const itemId = randomUUID();
            const sessionId = randomUUID();
            const locationId = randomUUID();
            await pool.query(
              `INSERT INTO yard_items (id, user_id, workspace_id, vendor, sku, description, unit_length)
               VALUES ($1, $2, $3, 'Race Supply', $4, 'History fixture', 10)`,
              [itemId, actorId, shared ? workspaceId : null, itemId],
            );
            await pool.query(
              `INSERT INTO yard_count_sessions (id, user_id, workspace_id, title, count_date)
               VALUES ($1, $2, $3, 'Deletion race', '2026-10-24')`,
              [sessionId, actorId, shared ? workspaceId : null],
            );
            if (locationScoped) {
              await pool.query(
                `INSERT INTO yard_count_locations (id, session_id, name, kind, position)
                 VALUES ($1, $2, 'Primary location', 'primary', 0)`,
                [locationId, sessionId],
              );
            }
            const savePath = `/yard/sessions/${sessionId}${locationScoped ? `/locations/${locationId}` : ""}/items/${itemId}`;
            const request = async (save: boolean) => {
              const response = await fetch(`${baseUrl}${save ? savePath : `/yard/items/${itemId}`}`, {
                method: save ? "PUT" : "DELETE",
                headers: { "content-type": "application/json", ...(save ? { "if-match": '"absent"' } : {}) },
                ...(save ? { body: JSON.stringify({
                  primarySingles: 7,
                  primaryBundleCount: 0,
                  primaryBundleSize: 5,
                  overstockSingles: 0,
                  overstockLifts: [],
                  damagedSingles: 0,
                  entryNote: "Retain this history",
                  entryPhotos: [],
                }) } : {}),
                signal: AbortSignal.timeout(15_000),
              });
              return { status: response.status, text: await response.text() };
            };
            const blocker = await pool.connect();
            const pending: Array<ReturnType<typeof request>> = [];
            try {
              await blocker.query("BEGIN");
              await blocker.query("SELECT id FROM yard_items WHERE id = $1 FOR UPDATE", [itemId]);
              const { rows: [{ pid: blockerPid }] } = await blocker.query<{ pid: number }>("SELECT pg_backend_pid() AS pid");
              // Observe actual PostgreSQL waits instead of relying on sleeps to
              // guess which request reached its item lock first. The second
              // waiter can be queued behind the first as well as the blocker.
              const waitForWaiter = async (predecessors: number[], exclude: number[] = []) => {
                const deadline = Date.now() + 5_000;
                while (Date.now() < deadline) {
                  const { rows } = await pool.query<{ pid: number }>(
                    `SELECT pid FROM pg_stat_activity
                     WHERE datname = current_database() AND wait_event_type = 'Lock'
                       AND pg_blocking_pids(pid) && $1::int[]
                       AND NOT (pid = ANY($2::int[]))`,
                    [predecessors, exclude],
                  );
                  if (rows[0]) return rows[0].pid;
                  await new Promise((resolve) => setTimeout(resolve, 10));
                }
                assert.fail("Request did not reach its controlled item-lock wait");
              };
              pending.push(request(saveFirst));
              const firstPid = await waitForWaiter([blockerPid]);
              pending.push(request(!saveFirst));
              await waitForWaiter([blockerPid, firstPid], [firstPid]);
              await blocker.query("COMMIT");
              const [first, second] = await Promise.all(pending);
              const [save, deletion] = saveFirst ? [first, second] : [second, first];
              assert.equal(save.status, saveFirst ? 200 : 404, save.text);
              assert.equal(deletion.status, saveFirst ? 409 : 204, deletion.text);
              if (saveFirst) {
                assert.equal(JSON.parse(deletion.text).error, "This item is in a saved count session and cannot be deleted.");
                assert.equal(JSON.parse(save.text).totalPieces, 7);
              } else {
                assert.equal(JSON.parse(save.text).error, locationScoped
                  ? "Count session, location, or catalog item not found"
                  : "Count session or catalog item not found");
              }
              const catalog = await pool.query("SELECT id FROM yard_items WHERE id = $1", [itemId]);
              const primary = await pool.query("SELECT primary_singles, entry_note FROM yard_count_lines WHERE item_id = $1", [itemId]);
              const locations = await pool.query("SELECT primary_singles, entry_note FROM yard_count_location_lines WHERE item_id = $1", [itemId]);
              assert.equal(catalog.rowCount, saveFirst ? 1 : 0);
              const history = locationScoped ? locations : primary;
              assert.equal(history.rowCount, saveFirst ? 1 : 0);
              assert.equal((locationScoped ? primary : locations).rowCount, 0);
              if (saveFirst) {
                assert.deepEqual(history.rows, [{ primary_singles: 7, entry_note: "Retain this history" }]);
              }
              const reloaded = await fetch(`${baseUrl}/yard/sessions/${sessionId}`);
              assert.equal(reloaded.status, 200);
              const body = await reloaded.json() as { lines: Array<{ itemId: string; totalPieces: number }> };
              const savedLine = body.lines.find((line) => line.itemId === itemId);
              assert.equal(savedLine?.totalPieces, saveFirst ? 7 : undefined);
            } finally {
              await blocker.query("ROLLBACK");
              blocker.release();
              await Promise.allSettled(pending);
            }
          });
        }
      }
    }
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await pool.query("DELETE FROM yard_count_sessions WHERE user_id = $1", [actorId]);
    await pool.query("DELETE FROM yard_items WHERE user_id = $1", [actorId]);
    await pool.query("DELETE FROM yard_workspaces WHERE id = $1", [workspaceId]);
  }
});

test("concurrent nonempty-photo rejections complete before opening save transactions", { timeout: 45_000 }, async (t) => {
  if (!process.env.DATABASE_URL) {
    t.skip("DATABASE_URL is required for the photo-save pool concurrency test");
    return;
  }
  const [{ default: express }, { default: pipeyardRouter }, { pool }] = await Promise.all([
    import("express"),
    import("./pipeyard"),
    import("@workspace/db"),
  ]);
  const actorId = `photo-pool-test-${randomUUID()}`;
  const fixtures = Array.from({ length: pool.options.max ?? 10 }, (_, index) => ({
    itemId: randomUUID(),
    sessionId: randomUUID(),
    locationId: index % 2 ? randomUUID() : null,
  }));
  assert.ok(fixtures.length >= 2, "Both primary and location save paths must participate");
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const auth = Object.assign(
      () => ({ userId: actorId, tokenType: "session_token" }),
      { [Symbol.for("@clerk/express.auth")]: true },
    );
    (req as unknown as { auth: typeof auth }).auth = auth;
    next();
  });
  app.use("/api", pipeyardRouter);
  const server = app.listen(0, "127.0.0.1");
  const pending: Array<Promise<{ status: number; body: unknown }>> = [];
  type PoolClient = NonNullable<Parameters<Parameters<typeof pool.connect>[0]>[1]>;
  const originals = new Map<PoolClient, PoolClient["query"]>();
  let transactionStarts = 0;
  const instrument = (client: PoolClient) => {
    if (originals.has(client)) return;
    const original = client.query;
    originals.set(client, original);
    client.query = new Proxy(original, {
      apply(target, thisArg, args) {
        const config = args[0];
        const sqlText = typeof config === "string" ? config : config?.text;
        if (typeof sqlText === "string" && /^\s*begin\b/i.test(sqlText)) {
          transactionStarts += 1;
          // Convert the old nested-validation ordering into an immediate,
          // bounded regression failure rather than occupying the entire pool.
          throw new Error("Rejected-photo save began a transaction before validation finished");
        }
        return Reflect.apply(target, thisArg, args);
      },
    });
  };
  try {
    await new Promise<void>((resolve, reject) => {
      server.once("listening", resolve);
      server.once("error", reject);
    });
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    for (const fixture of fixtures) {
      await pool.query(
        `INSERT INTO yard_items (id, user_id, vendor, sku, description, unit_length)
         VALUES ($1, $2, 'Pool Test', $3, 'Photo save fixture', 10)`,
        [fixture.itemId, actorId, fixture.itemId],
      );
      await pool.query(
        `INSERT INTO yard_count_sessions (id, user_id, title, count_date)
         VALUES ($1, $2, 'Photo save pool fixture', '2026-10-24')`,
        [fixture.sessionId, actorId],
      );
      if (fixture.locationId) {
        await pool.query(
          `INSERT INTO yard_count_locations (id, session_id, name, kind, position)
           VALUES ($1, $2, 'Primary location', 'primary', 0)`,
          [fixture.locationId, fixture.sessionId],
        );
      }
    }
    pool.on("acquire", instrument);
    for (const fixture of fixtures) {
      const path = `/yard/sessions/${fixture.sessionId}${fixture.locationId ? `/locations/${fixture.locationId}` : ""}/items/${fixture.itemId}`;
      const request = fetch(`http://127.0.0.1:${address.port}/api${path}`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          primarySingles: 1,
          primaryBundleCount: 0,
          primaryBundleSize: 5,
          overstockSingles: 0,
          overstockLifts: [],
          damagedSingles: 0,
          entryNote: "",
          entryPhotos: [`/objects/unowned-${fixture.itemId}.jpg`],
        }),
        signal: AbortSignal.timeout(20_000),
      }).then(async (response) => ({ status: response.status, body: await response.json() }));
      // Keep timeout failures observed even if the setup assertion fails first.
      void request.catch(() => undefined);
      pending.push(request);
    }
    const results = await Promise.all(pending);
    assert.equal(transactionStarts, 0, "Rejected photos must be validated before opening save transactions");
    for (const result of results) {
      assert.equal(result.status, 403);
      assert.deepEqual(result.body, { error: "One or more photos do not belong to this count entry" });
    }
    const { rows: [history] } = await pool.query(
      `SELECT
         (SELECT count(*)::int FROM yard_count_lines WHERE item_id = ANY($1::uuid[])) AS primary,
         (SELECT count(*)::int FROM yard_count_location_lines WHERE item_id = ANY($1::uuid[])) AS located`,
      [fixtures.map((fixture) => fixture.itemId)],
    );
    assert.deepEqual(history, { primary: 0, located: 0 });
  } finally {
    await Promise.allSettled(pending);
    pool.off("acquire", instrument);
    for (const [client, original] of originals) client.query = original;
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await pool.query("DELETE FROM yard_count_sessions WHERE user_id = $1", [actorId]);
    await pool.query("DELETE FROM yard_items WHERE user_id = $1", [actorId]);
  }
});

test("invalid row rejects the complete request before any insert", async () => {
  const store = makeStore();
  let writes = 0;
  const handler = createCatalogImportEndpoint({
    getUserId: () => "yard-A",
    insertRows: async (userId, items) => {
      writes += 1;
      return store.insertRows(userId, items);
    },
  });

  const response = await callEndpoint(handler, {
    items: [makeItem(), makeItem({ sku: "NP-BAD", unitLength: 11 as 10 })],
  });

  assert.equal(response.statusCode, 400);
  assert.equal(writes, 0);
  assert.equal(store.users.size, 0);
});

test("existing vendor/SKU match is reported and left unchanged", async () => {
  const store = makeStore();
  const original = makeItem({ description: "Original item description", liftSizes: [10] });
  await store.insertRows("yard-A", [original]);
  const handler = createCatalogImportEndpoint({ getUserId: () => "yard-A", insertRows: store.insertRows });

  const response = await callEndpoint(handler, {
    items: [makeItem({ description: "Different text", liftSizes: [99] }), makeItem({ sku: "NP-200" })],
  });

  const body = response.body as { created: number; existing: number; rows: Array<{ status: string }> };
  assert.equal(response.statusCode, 200);
  assert.equal(body.created, 1);
  assert.equal(body.existing, 1);
  assert.deepEqual(body.rows.map((row) => row.status), ["existing", "created"]);
  assert.deepEqual(store.users.get("yard-A")?.get(JSON.stringify(["North Pipe", "NP-100"])), original);
});

test("unauthenticated requests cannot read or write catalog rows", async () => {
  const store = makeStore();
  let writes = 0;
  const handler = createCatalogImportEndpoint({
    getUserId: () => null,
    insertRows: async (userId, items) => {
      writes += 1;
      return store.insertRows(userId, items);
    },
  });

  const response = await callEndpoint(handler, { items: [makeItem()] });
  assert.equal(response.statusCode, 401);
  assert.equal(writes, 0);
  assert.equal(store.users.size, 0);
});

test("authenticated import only accesses the session user's catalog", async () => {
  const store = makeStore();
  const otherUserItem = makeItem({ vendor: "Private Vendor", sku: "PRIVATE-1" });
  await store.insertRows("yard-B", [otherUserItem]);
  const handler = createCatalogImportEndpoint({ getUserId: () => "yard-A", insertRows: store.insertRows });

  const response = await callEndpoint(handler, { items: [makeItem({ vendor: "Private Vendor", sku: "PRIVATE-1" })] });
  const body = response.body as { created: number; existing: number };
  assert.equal(response.statusCode, 200);
  assert.equal(body.created, 1);
  assert.equal(body.existing, 0);
  assert.deepEqual(store.users.get("yard-B")?.get(JSON.stringify(["Private Vendor", "PRIVATE-1"])), otherUserItem);
  assert.equal(store.users.get("yard-A")?.has(JSON.stringify(["Private Vendor", "PRIVATE-1"])), true);
});

test("in-file duplicates, unknown ownership fields, and row overflow fail before inserts", async () => {
  const store = makeStore();
  let writes = 0;
  const handler = createCatalogImportEndpoint({
    getUserId: () => "yard-A",
    insertRows: async (userId, items) => {
      writes += 1;
      return store.insertRows(userId, items);
    },
  });

  const duplicateResponse = await callEndpoint(handler, { items: [makeItem(), makeItem()] });
  const ownershipResponse = await callEndpoint(handler, {
    items: [{ ...makeItem(), userId: "yard-B", sourceFilePath: "/private/file.csv" }],
  });
  const limitResponse = await callEndpoint(handler, {
    items: Array.from({ length: 501 }, (_, index) => makeItem({ sku: `SKU-${index}` })),
  });

  assert.equal(duplicateResponse.statusCode, 400);
  assert.equal(ownershipResponse.statusCode, 400);
  assert.equal(limitResponse.statusCode, 400);
  assert.equal(writes, 0);
  assert.equal(store.users.size, 0);
});

test("count session names are optional, blank names use a readable fallback, and supplied names remain", () => {
  const countDate = new Date("2026-10-22T00:00:00.000Z");
  const baseSession = { countDate, countMethod: "primary_only" };
  assert.equal(CreateCountSessionBody.safeParse(baseSession).success, true);
  assert.equal(CreateCountSessionBody.safeParse({ title: "", ...baseSession }).success, true);
  assert.equal(getCountSessionTitle(undefined, countDate), "Count — Oct 22, 2026");
  assert.equal(getCountSessionTitle("   ", countDate), "Count — Oct 22, 2026");
  assert.equal(getCountSessionTitle("  Morning count  ", countDate), "Morning count");
  assert.equal(
    CreateCountSessionBody.safeParse({ title: "Morning count", ...baseSession }).success,
    true,
  );
  assert.equal(
    CreateCountSessionBody.safeParse({
      countDate,
      countMethod: "areas_first",
      areaNames: ["North yard"],
    }).success,
    true,
  );
});

test("supplied catalog choices validate and are sorted by vendor and SKU", () => {
  const sorted = listSuppliedCatalog();
  const response = ListSuppliedCatalogResponse.safeParse(listSuppliedCatalog());
  assert.equal(response.success, true);
  assert.deepEqual(
    sorted.map(({ vendor, sku }) => `${vendor}\u0000${sku}`),
    [...sorted]
      .sort((left, right) => left.vendor.localeCompare(right.vendor) || left.sku.localeCompare(right.sku))
      .map(({ vendor, sku }) => `${vendor}\u0000${sku}`),
  );
  const first = sorted[0];
  assert.ok(first);
  assert.equal(CreateYardItemBody.safeParse({
    ...first,
    images: [],
  }).success, true);
});

test("area edits preserve existing location IDs and keep primary location last", () => {
  const plan = planCountAreaUpdate([
    { id: "area-1", name: "Receiving", kind: "area", position: 0 },
    { id: "area-2", name: "North rack", kind: "area", position: 1 },
    { id: "primary", name: "Primary location", kind: "primary", position: 2 },
  ], ["Inbound", "North rack", "Overflow"]);

  assert.deepEqual(plan, {
    ok: true,
    renamedAreas: [
      { id: "area-1", name: "Inbound", kind: "area", position: 0 },
      { id: "area-2", name: "North rack", kind: "area", position: 1 },
    ],
    addedAreas: [{ name: "Overflow", kind: "area", position: 2 }],
    primaryLocationId: "primary",
    primaryPosition: 3,
  });
});

test("personal count settings persist per authenticated user and ignore cross-user targets", { timeout: 60_000 }, async (t) => {
  if (!process.env.DATABASE_URL) {
    t.skip("DATABASE_URL is required for personal settings persistence coverage");
    return;
  }
  const [{ default: express }, { default: router }, { pool }] = await Promise.all([
    import("express"), import("./pipeyard"), import("@workspace/db"),
  ]);
  const prefix = `personal-settings-${randomUUID()}`;
  const userA = `${prefix}-a`;
  const userB = `${prefix}-b`;
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const header = req.get("x-test-user");
    const userId = header === "user-b" ? userB : header === "user-a" ? userA : null;
    const auth = Object.assign(
      () => ({ userId, tokenType: "session_token" }),
      { [Symbol.for("@clerk/express.auth")]: true },
    );
    (req as unknown as { auth: typeof auth }).auth = auth;
    next();
  });
  app.use("/api", router);
  const server = app.listen(0, "127.0.0.1");
  try {
    await new Promise<void>((resolve, reject) => {
      server.once("listening", resolve);
      server.once("error", reject);
    });
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const request = async (
      user: "user-a" | "user-b" | null,
      method: string,
      body?: unknown,
      query = "",
      path: "personal-settings" | "personal-name" = "personal-settings",
    ) => {
      const response = await fetch(`http://127.0.0.1:${address.port}/api/yard/${path}${query}`, {
        method,
        headers: {
          "content-type": "application/json",
          ...(user ? { "x-test-user": user } : {}),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(10000),
      });
      return { status: response.status, body: await response.json() as unknown };
    };

    await t.test("new users retain the current primary-location default", async () => {
      assert.deepEqual(await request("user-a", "GET"), {
        status: 200,
        body: { defaultCountMethod: null },
      });
    });
    await t.test("users read and save only their own value", async () => {
      assert.deepEqual(await request("user-a", "PUT", {
        defaultCountMethod: "areas_first",
        userId: userB,
      }), { status: 200, body: { defaultCountMethod: "areas_first" } });
      assert.deepEqual(await request("user-b", "PUT", {
        defaultCountMethod: "primary_only",
      }), { status: 200, body: { defaultCountMethod: "primary_only" } });
      assert.deepEqual((await request("user-a", "GET", undefined, `?userId=${encodeURIComponent(userB)}`)).body,
        { defaultCountMethod: "areas_first" });
      assert.deepEqual((await request("user-b", "GET")).body, { defaultCountMethod: "primary_only" });
      assert.equal((await request("user-a", "PUT", { defaultCountMethod: "unsupported" })).status, 400);
      assert.deepEqual((await request("user-b", "GET")).body, { defaultCountMethod: "primary_only" });
    });
    await t.test("saving the default counting method preserves custom Yard names and other users' preferences", async () => {
      const names = { "user-a": "North Storage Yard", "user-b": "South Receiving Yard" } as const;
      for (const user of ["user-a", "user-b"] as const) {
        assert.deepEqual(await request(user, "PUT", { name: names[user] }, "", "personal-name"), {
          status: 200,
          body: { name: names[user] },
        });
      }
      assert.deepEqual(await request("user-a", "PUT", { defaultCountMethod: "areas_first" }), {
        status: 200,
        body: { defaultCountMethod: "areas_first" },
      });
      assert.deepEqual(await request("user-b", "PUT", { defaultCountMethod: "areas_first" }), {
        status: 200,
        body: { defaultCountMethod: "areas_first" },
      });

      assert.deepEqual(await request("user-a", "PUT", { defaultCountMethod: "primary_only" }), {
        status: 200,
        body: { defaultCountMethod: "primary_only" },
      });

      for (const user of ["user-a", "user-b"] as const) {
        assert.deepEqual(await request(user, "GET", undefined, "", "personal-name"), {
          status: 200,
          body: { name: names[user] },
        });
        assert.deepEqual(await request(user, "GET"), {
          status: 200,
          body: { defaultCountMethod: user === "user-a" ? "primary_only" : "areas_first" },
        });
      }
    });
    await t.test("unauthenticated callers cannot read or write preferences", async () => {
      assert.equal((await request(null, "GET")).status, 401);
      assert.equal((await request(null, "PUT", { defaultCountMethod: "areas_first" })).status, 401);
    });
  } finally {
    if (server.listening) {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => error ? reject(error) : resolve());
      });
    }
    await pool.query("DELETE FROM yard_personal_preferences WHERE user_id = ANY($1::text[])", [[userA, userB]]);
  }
});

test("new areas can be inserted between saved areas without changing their IDs", () => {
  const plan = planCountAreaUpdate([
    { id: "area-1", name: "Receiving", kind: "area", position: 0 },
    { id: "area-2", name: "North rack", kind: "area", position: 1 },
    { id: "primary", name: "Primary location", kind: "primary", position: 2 },
  ], ["North rack", "Overflow", "Receiving"], ["area-2", null, "area-1"]);

  assert.deepEqual(plan, {
    ok: true,
    renamedAreas: [
      { id: "area-2", name: "North rack", kind: "area", position: 0 },
      { id: "area-1", name: "Receiving", kind: "area", position: 2 },
    ],
    addedAreas: [{ name: "Overflow", kind: "area", position: 1 }],
    primaryLocationId: "primary",
    primaryPosition: 3,
  });
});

test("older clients can continue appending new areas with an existing-area-only order", () => {
  const plan = planCountAreaUpdate([
    { id: "area-1", name: "Receiving", kind: "area", position: 0 },
    { id: "area-2", name: "North rack", kind: "area", position: 1 },
    { id: "primary", name: "Primary location", kind: "primary", position: 2 },
  ], ["Receiving", "North rack", "Overflow"], ["area-1", "area-2"]);

  assert.deepEqual(plan, {
    ok: true,
    renamedAreas: [
      { id: "area-1", name: "Receiving", kind: "area", position: 0 },
      { id: "area-2", name: "North rack", kind: "area", position: 1 },
    ],
    addedAreas: [{ name: "Overflow", kind: "area", position: 2 }],
    primaryLocationId: "primary",
    primaryPosition: 3,
  });
});

test("area reordering rejects missing, duplicate, or foreign location IDs and missing new-area markers", () => {
  const locations = [
    { id: "area-1", name: "Receiving", kind: "area", position: 0 },
    { id: "area-2", name: "North rack", kind: "area", position: 1 },
    { id: "primary", name: "Primary location", kind: "primary", position: 2 },
  ];
  assert.equal(planCountAreaUpdate(locations, ["Receiving", "North rack"], ["area-1"]).ok, false);
  assert.equal(planCountAreaUpdate(locations, ["Receiving", "North rack"], ["area-1", "area-1"]).ok, false);
  assert.equal(planCountAreaUpdate(locations, ["Receiving", "North rack"], ["area-1", "other"]).ok, false);
  assert.equal(planCountAreaUpdate(locations, ["Receiving", "North rack", "Overflow"], ["area-1", null]).ok, false);
  assert.equal(planCountAreaUpdate(locations, ["Receiving", "North rack", "Overflow"], ["area-1", "area-1", null]).ok, false);
});

test("area edits reject deleting existing areas or exceeding the area limit", () => {
  const locations = [
    { id: "area-1", name: "Receiving", kind: "area", position: 0 },
    { id: "primary", name: "Primary location", kind: "primary", position: 1 },
  ];
  assert.equal(planCountAreaUpdate(locations, []).ok, false);
  assert.equal(planCountAreaUpdate(locations, Array.from({ length: 21 }, (_, index) => `Area ${index}`)).ok, false);
  assert.equal(planCountAreaUpdate(locations, ["Receiving", " receiving "]).ok, false);
});

test("area edits preserve legacy primary counts by keeping the primary step virtual", () => {
  const plan = planCountAreaUpdate([
    { id: "area-1", name: "Receiving", kind: "area", position: 0 },
  ], ["Receiving", "Overflow"]);
  assert.deepEqual(plan, {
    ok: true,
    renamedAreas: [{ id: "area-1", name: "Receiving", kind: "area", position: 0 }],
    addedAreas: [{ name: "Overflow", kind: "area", position: 1 }],
    primaryLocationId: null,
    primaryPosition: 2,
  });
});

test("legacy primary-line writes remain available after adding secondary locations without a physical primary row", () => {
  assert.equal(canWriteLegacyPrimaryLine([]), true);
  assert.equal(canWriteLegacyPrimaryLine([
    { id: "overstock-1", name: "Overstock #1", kind: "overstock", position: 0 },
    { id: "damaged-1", name: "Damaged #1", kind: "damaged", position: 1 },
  ]), true);
  assert.equal(canWriteLegacyPrimaryLine([
    { id: "primary", name: "Primary location", kind: "primary", position: 0 },
    { id: "overstock-1", name: "Overstock #1", kind: "overstock", position: 1 },
  ]), false);
});

test("typed numbered areas keep their kind and allow new typed areas without changing existing IDs", () => {
  const plan = planCountAreaUpdate([
    { id: "stock-1", name: "Overstock #1", kind: "overstock", position: 0 },
    { id: "primary", name: "Primary location", kind: "primary", position: 1 },
  ], ["Overstock #1", "Damaged #1"], ["stock-1", null], ["overstock", "damaged"]);

  assert.deepEqual(plan, {
    ok: true,
    renamedAreas: [{ id: "stock-1", name: "Overstock #1", kind: "overstock", position: 0 }],
    addedAreas: [{ name: "Damaged #1", kind: "damaged", position: 1 }],
    primaryLocationId: "primary",
    primaryPosition: 2,
  });
});

test("typed area updates reject changing an existing area's kind", () => {
  const plan = planCountAreaUpdate([
    { id: "stock-1", name: "Overstock #1", kind: "overstock", position: 0 },
    { id: "primary", name: "Primary location", kind: "primary", position: 1 },
  ], ["Overstock #1"], ["stock-1"], ["damaged"]);
  assert.deepEqual(plan, {
    ok: false,
    status: 400,
    error: "Existing area types cannot be changed",
  });
});

test("numbered areas retain their labels and new typed areas use matching numbered labels", () => {
  const locations = [
    { id: "stock-1", name: "Overstock #1", kind: "overstock", position: 0 },
    { id: "primary", name: "Primary location", kind: "primary", position: 1 },
  ];
  assert.equal(
    planCountAreaUpdate(locations, ["Overstock renamed"], ["stock-1"], ["overstock"]).ok,
    false,
  );
  assert.equal(
    planCountAreaUpdate(locations, ["Overstock #1", "Damaged"], ["stock-1", null], ["overstock", "damaged"]).ok,
    false,
  );
});

test("numbered area update and session response contracts round-trip typed labels and kinds", () => {
  const update = UpdateCountSessionForAccountBody.safeParse({
    title: "Morning count",
    status: "in_progress",
    areaNames: ["Overstock #1", "Damaged #1"],
    areaOrder: [null, null],
    areaKinds: ["overstock", "damaged"],
  });
  assert.equal(update.success, true);

  const response = GetCountSessionForAccountResponse.safeParse({
    id: "11111111-1111-4111-8111-111111111111",
    title: "Morning count",
    status: "in_progress",
    countMethod: "areas_first",
    currentLocationId: null,
    countDate: "2026-10-22",
    createdAt: "2026-10-22T10:00:00.000Z",
    updatedAt: "2026-10-22T10:05:00.000Z",
    mapPins: [],
    locations: [
      { id: "22222222-2222-4222-8222-222222222222", name: "Overstock #1", kind: "overstock", position: 0 },
      { id: "33333333-3333-4333-8333-333333333333", name: "Damaged #1", kind: "damaged", position: 1 },
      { id: null, name: "Primary location", kind: "primary", position: 2 },
    ],
    lines: [{
      primarySingles: 0,
      primaryBundleCount: 0,
      primaryBundleSize: 5,
      overstockSingles: 3,
      overstockLifts: [{ piecesPerLift: 25, liftCount: 1 }],
      damagedSingles: 0,
      entryNote: "",
      entryPhotos: [],
      itemId: "44444444-4444-4444-8444-444444444444",
      locationId: "22222222-2222-4222-8222-222222222222",
      locationName: "Overstock #1",
      locationKind: "overstock",
      totalPieces: 28,
      totalLinearFeet: 280,
      unitLengthSnapshot: 10,
      updatedAt: "2026-10-22T10:05:00.000Z",
    }],
  });
  assert.equal(response.success, true);
  if (response.success) {
    assert.deepEqual(response.data.locations.map(({ name, kind }) => [name, kind]), [
      ["Overstock #1", "overstock"],
      ["Damaged #1", "damaged"],
      ["Primary location", "primary"],
    ]);
    assert.equal(response.data.lines[0]?.locationName, "Overstock #1");
    assert.equal(response.data.lines[0]?.locationKind, "overstock");
    assert.equal(response.data.lines[0]?.totalPieces, 28);
  }
});

test("authenticated workspace area counts persist, reload, aggregate, and retain export values", async (t) => {
  if (!process.env.DATABASE_URL) {
    t.skip("DATABASE_URL is required for the workspace route round-trip test");
    return;
  }

  const [{ default: express }, { default: pipeyardRouter }, { pool }] = await Promise.all([
    import("express"),
    import("./pipeyard"),
    import("@workspace/db"),
  ]);
  const ownerId = `area-count-test-${randomUUID()}`;
  const outsiderId = `area-count-outsider-${randomUUID()}`;
  let actorId = ownerId;
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const auth = Object.assign(
      () => ({ userId: actorId, tokenType: "session_token" }),
      { [Symbol.for("@clerk/express.auth")]: true },
    );
    (req as unknown as { auth: typeof auth }).auth = auth;
    next();
  });
  app.use("/api", pipeyardRouter);

  const server = app.listen(0, "127.0.0.1");
  let workspaceId: string | null = null;
  try {
    await new Promise<void>((resolve, reject) => {
      server.once("listening", resolve);
      server.once("error", reject);
    });
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const baseUrl = `http://127.0.0.1:${address.port}/api`;
    const requestJson = async <T>(
      path: string,
      method = "GET",
      body?: unknown,
      expectedStatus = 200,
      revision?: string,
    ): Promise<T> => {
      const response = await fetch(`${baseUrl}${path}`, {
        method,
        headers: {
          "content-type": "application/json",
          ...(workspaceId ? { "x-workspace-id": workspaceId } : {}),
          ...(revision ? { "if-match": JSON.stringify(revision) } : {}),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      const responseText = await response.text();
      assert.equal(
        response.status,
        expectedStatus,
        `${method} ${path} returned ${response.status}: ${responseText}`,
      );
      return responseText ? JSON.parse(responseText) as T : undefined as T;
    };

    const workspace = await requestJson<{ id: string }>(
      "/yard/workspaces",
      "POST",
      { name: "Numbered area route test" },
      201,
    );
    workspaceId = workspace.id;
    const item = await requestJson<{
      id: string;
      vendor: string;
      sku: string;
      description: string;
      unitLength: number;
      liftSizes: number[];
    }>(
      "/yard/items",
      "POST",
      {
        vendor: "Route Test Supply",
        sku: `AREA-${randomUUID()}`,
        description: "Area count test pipe",
        expandedDescription: null,
        unitLength: 10,
        liftSizes: [25, 50],
        idNotes: null,
        images: [],
      },
      201,
    );
    const session = await requestJson<{ id: string }>(
      "/yard/sessions",
      "POST",
      {
        title: "Numbered area round trip",
        countDate: "2026-10-24T00:00:00.000Z",
        countMethod: "primary_only",
      },
      201,
    );

    await requestJson(
      `/yard/sessions/${session.id}`,
      "PATCH",
      {
        title: "Numbered area round trip",
        status: "in_progress",
        areaNames: ["Storage A", "Overstock #1", "Overstock #2", "Damaged #1", "Damaged #2"],
        areaOrder: [null, null, null, null, null],
        areaKinds: ["area", "overstock", "overstock", "damaged", "damaged"],
      },
    );

    const areaCounts = [
      {
        name: "Storage A",
        kind: "area",
        unitLength: 16,
        count: {
          primarySingles: 4,
          primaryBundleCount: 0,
          primaryBundleSize: 5,
          overstockSingles: 0,
          overstockLifts: [],
          damagedSingles: 0,
          entryNote: "Storage count",
          entryPhotos: [],
        },
      },
      {
        name: "Primary location",
        kind: "primary",
        unitLength: 10,
        count: {
          primarySingles: 2,
          primaryBundleCount: 1,
          primaryBundleSize: 5,
          overstockSingles: 0,
          overstockLifts: [],
          damagedSingles: 0,
          entryNote: "Primary count",
          entryPhotos: [],
        },
      },
      {
        name: "Overstock #1",
        kind: "overstock",
        unitLength: 16,
        count: {
          primarySingles: 0,
          primaryBundleCount: 0,
          primaryBundleSize: 5,
          overstockSingles: 3,
          overstockLifts: [{ piecesPerLift: 25, liftCount: 1 }],
          damagedSingles: 0,
          entryNote: "First overstock",
          entryPhotos: [],
        },
      },
      {
        name: "Overstock #2",
        kind: "overstock",
        unitLength: 20,
        count: {
          primarySingles: 0,
          primaryBundleCount: 0,
          primaryBundleSize: 5,
          overstockSingles: 4,
          overstockLifts: [{ piecesPerLift: 50, liftCount: 1 }],
          damagedSingles: 0,
          entryNote: "Second overstock",
          entryPhotos: [],
        },
      },
      {
        name: "Damaged #1",
        kind: "damaged",
        unitLength: 10,
        count: {
          primarySingles: 0,
          primaryBundleCount: 0,
          primaryBundleSize: 5,
          overstockSingles: 0,
          overstockLifts: [],
          damagedSingles: 6,
          entryNote: "First damaged area",
          entryPhotos: [],
        },
      },
      {
        name: "Damaged #2",
        kind: "damaged",
        unitLength: 16,
        count: {
          primarySingles: 0,
          primaryBundleCount: 0,
          primaryBundleSize: 5,
          overstockSingles: 0,
          overstockLifts: [],
          damagedSingles: 8,
          entryNote: "Second damaged area",
          entryPhotos: [],
        },
      },
    ] as const;

    const catalogItemBody = {
      vendor: item.vendor,
      sku: item.sku,
      description: item.description,
      expandedDescription: null,
      liftSizes: item.liftSizes,
      idNotes: null,
      images: [],
    };
    const primary = await requestJson<{
      locations: Array<{ id: string | null; name: string; kind: string; position: number }>;
      lines: Array<{ locationId: string; itemId: string; revision: string }>;
    }>(`/yard/sessions/${session.id}`);
    const locationByName = new Map(primary.locations.map((location) => [location.name, location]));
    let currentCatalogUnitLength = item.unitLength;

    for (const area of areaCounts) {
      const location = locationByName.get(area.name);
      assert.ok(location?.id, `missing persisted location ${area.name}`);
      const updatedItem = await requestJson<{ unitLength: number }>(
        `/yard/items/${item.id}`,
        "PATCH",
        { ...catalogItemBody, unitLength: area.unitLength },
      );
      assert.equal(updatedItem.unitLength, area.unitLength);
      currentCatalogUnitLength = updatedItem.unitLength;
      const saved = await requestJson<{
        locationId: string;
        locationName: string;
        locationKind: string;
        unitLengthSnapshot: number | null;
      }>(
        `/yard/sessions/${session.id}/locations/${location.id}/items/${item.id}`,
        "PUT",
        area.count, 200, primary.lines.find(line => line.locationId === location.id && line.itemId === item.id)?.revision ?? "absent",
      );
      assert.equal(saved.locationId, location.id);
      assert.equal(saved.locationName, area.name);
      assert.equal(saved.locationKind, area.kind);
      assert.equal(saved.unitLengthSnapshot, area.unitLength);
    }

    const originalLocationIds = new Map(
      primary.locations.map(({ name, id }) => [name, id]),
    );
    const originalLocationId = (name: string) => {
      const id = originalLocationIds.get(name);
      assert.ok(id, `missing persisted location identity for ${name}`);
      return id;
    };
    const editedRoute = {
      title: "Numbered area round trip",
      status: "in_progress",
      areaNames: [
        "Damaged #2",
        "Storage B",
        "Overstock #1",
        "New staging",
        "Damaged #1",
        "Overstock #2",
      ],
      areaOrder: [
        originalLocationId("Damaged #2"),
        originalLocationId("Storage A"),
        originalLocationId("Overstock #1"),
        null,
        originalLocationId("Damaged #1"),
        originalLocationId("Overstock #2"),
      ],
      areaKinds: ["damaged", "area", "overstock", "area", "damaged", "overstock"],
    };
    await requestJson(`/yard/sessions/${session.id}`, "PATCH", editedRoute);

    const reloaded = await requestJson<{
      id: string;
      locations: Array<{ id: string | null; name: string; kind: string; position: number }>;
      lines: Array<{
        itemId: string;
        locationId: string | null;
        locationName: string;
        locationKind: string;
        primarySingles: number;
        primaryBundleCount: number;
        primaryBundleSize: number;
        overstockSingles: number;
        overstockLifts: Array<{ piecesPerLift: number; liftCount: number }>;
        damagedSingles: number;
        entryNote: string;
        totalPieces: number;
        totalLinearFeet: number;
        unitLengthSnapshot: number | null;
      }>;
    }>(`/yard/sessions/${session.id}`);
    assert.deepEqual(
      reloaded.locations.map(({ name, kind, position }) => [name, kind, position]),
      [
        ["Damaged #2", "damaged", 0],
        ["Storage B", "area", 1],
        ["Overstock #1", "overstock", 2],
        ["New staging", "area", 3],
        ["Damaged #1", "damaged", 4],
        ["Overstock #2", "overstock", 5],
        ["Primary location", "primary", 6],
      ],
    );
    assert.equal(
      reloaded.locations.find(({ name }) => name === "Storage B")?.id,
      originalLocationIds.get("Storage A"),
      "renaming preserves the existing manual area's identity",
    );
    for (const name of ["Overstock #1", "Overstock #2", "Damaged #1", "Damaged #2"]) {
      assert.equal(
        reloaded.locations.find((location) => location.name === name)?.id,
        originalLocationIds.get(name),
        `reordering preserves ${name}'s location identity`,
      );
    }
    assert.equal(
      reloaded.locations.find(({ name }) => name === "Primary location")?.id,
      originalLocationIds.get("Primary location"),
      "reordering keeps Primary's identity while placing it last",
    );
    const insertedLocation = reloaded.locations.find(({ name }) => name === "New staging");
    assert.ok(insertedLocation?.id, "the inserted area receives its own persisted location identity");
    assert.equal(reloaded.lines.length, areaCounts.length);
    const lineByName = new Map(reloaded.lines.map((line) => [line.locationName, line]));
    const expectedLines = [
      ["Primary location", "Primary location", 7, 70, 10],
      ["Storage B", "Storage A", 4, 64, 16],
      ["Overstock #1", "Overstock #1", 28, 448, 16],
      ["Overstock #2", "Overstock #2", 54, 1080, 20],
      ["Damaged #1", "Damaged #1", 6, 60, 10],
      ["Damaged #2", "Damaged #2", 8, 128, 16],
    ] as const;
    for (const [name, originalName, totalPieces, totalLinearFeet, unitLength] of expectedLines) {
      const line = lineByName.get(name);
      assert.ok(line, `missing reloaded count for ${name}`);
      assert.equal(line.unitLengthSnapshot, unitLength);
      assert.equal(line.totalPieces, totalPieces);
      assert.equal(line.totalLinearFeet, totalLinearFeet);
      const location = reloaded.locations.find((entry) => entry.name === name);
      assert.ok(location);
      assert.equal(line.locationId, location.id);
      assert.equal(line.locationKind, location.kind);
      const savedInput = areaCounts.find((area) => area.name === originalName);
      assert.ok(savedInput);
      assert.equal(line.primarySingles, savedInput.count.primarySingles);
      assert.equal(line.primaryBundleCount, savedInput.count.primaryBundleCount);
      assert.equal(line.primaryBundleSize, savedInput.count.primaryBundleSize);
      assert.equal(line.overstockSingles, savedInput.count.overstockSingles);
      assert.deepEqual(line.overstockLifts, savedInput.count.overstockLifts);
      assert.equal(line.damagedSingles, savedInput.count.damagedSingles);
      assert.equal(line.entryNote, savedInput.count.entryNote);
    }
    assert.equal(
      reloaded.lines.reduce((sum, line) => sum + line.totalPieces, 0),
      107,
    );
    assert.equal(
      reloaded.lines.reduce((sum, line) => sum + line.totalLinearFeet, 0),
      1850,
    );

    const sessions = await requestJson<Array<{
      id: string;
      totalPieces: number;
      totalLinearFeet: number;
    }>>("/yard/sessions");
    const listedSession = sessions.find(({ id }) => id === session.id);
    assert.ok(listedSession);
    assert.equal(listedSession.totalPieces, 107);
    assert.equal(listedSession.totalLinearFeet, 1850);

    const summary = await requestJson<{
      latestSession: { totalPieces: number; totalLinearFeet: number } | null;
      totalPieces: number;
    }>("/yard/summary");
    assert.equal(summary.latestSession?.totalPieces, 107);
    assert.equal(summary.latestSession?.totalLinearFeet, 1850);
    assert.equal(summary.totalPieces, 107);

    const exportRows = reloaded.locations.map((location) => {
      const line = lineByName.get(location.name);
      return [
        location.name,
        item.vendor,
        item.sku,
        item.description,
        line?.unitLengthSnapshot ?? currentCatalogUnitLength,
        line?.primarySingles ?? 0,
        line?.primaryBundleCount ?? 0,
        line?.primaryBundleSize ?? "",
        line?.overstockSingles ?? 0,
        line?.overstockLifts.map(({ liftCount, piecesPerLift }) => `${liftCount} × ${piecesPerLift}`).join("; ") ?? "",
        line?.damagedSingles ?? 0,
        line?.entryNote ?? "",
        line?.totalPieces ?? 0,
        line?.totalLinearFeet ?? 0,
      ];
    });
    const combinedExportRow = [
      "COMBINED SESSION TOTAL",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      `${new Intl.NumberFormat("en-US").format(107)} pieces`,
      `${new Intl.NumberFormat("en-US").format(1850)} ft`,
    ];
    const allExportRows = [...exportRows, combinedExportRow];
    assert.equal(allExportRows.length, reloaded.locations.length + 1);
    assert.deepEqual(
      exportRows.map((row) => [row[0], row[4], row[12], row[13]]),
      [
        ["Damaged #2", 16, 8, 128],
        ["Storage B", 16, 4, 64],
        ["Overstock #1", 16, 28, 448],
        ["New staging", currentCatalogUnitLength, 0, 0],
        ["Damaged #1", 10, 6, 60],
        ["Overstock #2", 20, 54, 1080],
        ["Primary location", 10, 7, 70],
      ],
    );
    assert.deepEqual(allExportRows.at(-1), combinedExportRow);

    const savedBeforeDeniedUpdates = {
      locations: reloaded.locations,
      lines: reloaded.lines,
    };
    const deniedRoute = {
      ...editedRoute,
      areaNames: ["Attempted rename", ...editedRoute.areaNames.slice(1)],
    };
    actorId = outsiderId;
    await requestJson(
      `/yard/sessions/${session.id}`,
      "PATCH",
      deniedRoute,
      404,
    );
    actorId = ownerId;
    let afterDeniedUpdate = await requestJson<typeof reloaded>(`/yard/sessions/${session.id}`);
    assert.deepEqual(
      { locations: afterDeniedUpdate.locations, lines: afterDeniedUpdate.lines },
      savedBeforeDeniedUpdates,
      "a nonmember's rejected area update leaves saved metadata and counts unchanged",
    );

    await requestJson(`/yard/sessions/${session.id}`, "PATCH", {
      title: "Numbered area round trip",
      status: "completed",
    });
    const completedBeforeDeniedUpdate = await requestJson<typeof reloaded>(
      `/yard/sessions/${session.id}`,
    );
    await requestJson(
      `/yard/sessions/${session.id}`,
      "PATCH",
      { ...deniedRoute, status: "completed" },
      409,
    );
    afterDeniedUpdate = await requestJson<typeof reloaded>(`/yard/sessions/${session.id}`);
    assert.deepEqual(
      { locations: afterDeniedUpdate.locations, lines: afterDeniedUpdate.lines },
      {
        locations: completedBeforeDeniedUpdate.locations,
        lines: completedBeforeDeniedUpdate.lines,
      },
      "a completed-session area update leaves saved metadata and counts unchanged",
    );
  } finally {
    if (workspaceId) {
      await pool.query("DELETE FROM yard_workspaces WHERE id = $1", [workspaceId]);
    }
    if (server.listening) {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => error ? reject(error) : resolve());
      });
    }
  }
});

test("two Yard members can save independently but cannot overwrite an unreviewed count or photo set", { timeout: 60000 }, async () => {
  const [{ default: express }, { default: router }, { pool }] = await Promise.all([
    import("express"), import("./pipeyard"), import("@workspace/db"),
  ]);
  const workspace = randomUUID(), owner = `counter-${randomUUID()}`, member = `counter-${randomUUID()}`;
  const item = randomUUID(), otherItem = randomUUID(), privateSession = randomUUID();
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const userId = req.get("x-test-user");
    const auth = Object.assign(() => ({ userId, tokenType: "session_token" }), { [Symbol.for("@clerk/express.auth")]: true });
    (req as unknown as { auth: typeof auth }).auth = auth;
    next();
  });
  app.use("/api", router);
  const server = app.listen(0, "127.0.0.1");
  try {
    await new Promise<void>((resolve, reject) => { server.once("listening", resolve); server.once("error", reject); });
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const request = async (actor: string, path: string, method = "GET", body?: unknown, expected?: string, scope: string = workspace) => {
      const response = await fetch(`http://127.0.0.1:${address.port}/api/yard${path}`, {
        method, signal: AbortSignal.timeout(10000), headers: { "content-type": "application/json", "x-test-user": actor,
          "x-workspace-id": scope, "x-count-scope": "selected", ...(expected === undefined ? {} : { "if-match": JSON.stringify(expected) }) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      const text = await response.text();
      return { status: response.status, body: text ? JSON.parse(text) : null };
    };
    const count = (primarySingles: number) => ({ primarySingles, primaryBundleCount: 0, primaryBundleSize: 5,
      overstockSingles: 0, overstockLifts: [], damagedSingles: 0, entryNote: "Exact values", entryPhotos: [] });
    await pool.query("INSERT INTO yard_workspaces (id,name) VALUES ($1,'Shared count fixture')", [workspace]);
    await pool.query("INSERT INTO yard_workspace_members (workspace_id,user_id,role) VALUES ($1,$2,'owner'),($1,$3,'member')", [workspace, owner, member]);
    await pool.query("INSERT INTO yard_items (id,user_id,workspace_id,vendor,sku,description,unit_length) VALUES ($1,$3,$4,'Fixture',$1::uuid::text,'Pipe',20),($2,$3,$4,'Fixture',$2::uuid::text,'Pipe',20)", [item, otherItem, owner, workspace]);
    await pool.query("INSERT INTO yard_count_sessions (id,user_id,title,count_date) VALUES ($1,$2,'Private','2026-11-19')", [privateSession, owner]);
    assert.notEqual((await request(member, `/sessions/${privateSession}`, "GET", undefined, undefined, "")).status, 200);
    for (const located of [false, true]) {
      const session = randomUUID(), locationId = located ? randomUUID() : null;
      const path = `/sessions/${session}`;
      const line = (id: string) => `${path}${locationId ? `/locations/${locationId}` : ""}/items/${id}`;
      await pool.query("INSERT INTO yard_count_sessions (id,user_id,workspace_id,title,count_date) VALUES ($1,$2,$3,'Shared count','2026-11-19')", [session, owner, workspace]);
      if (locationId) {
        await pool.query("INSERT INTO yard_count_locations (id,session_id,name,kind,position) VALUES ($1,$2,'Primary','primary',0)", [locationId, session]);
        await pool.query("INSERT INTO yard_count_location_lines (location_id,item_id) VALUES ($1,$2)", [locationId, item]);
      }
      const snapshot = await request(owner, path);
      const initial = snapshot.body.lines[0]?.revision ?? "absent";
      const race = await Promise.all([
        request(owner, line(item), "PUT", count(7), initial),
        request(member, line(item), "PUT", count(8), initial),
        request(member, line(otherItem), "PUT", count(2), "absent"),
      ]);
      assert.deepEqual(race.slice(0, 2).map(result => result.status).sort(), [200, 409]);
      assert.equal(race[2].status, 200);
      const winning = race.find(result => result.status === 200)!.body;
      assert.equal((await request(member, line(item), "DELETE", undefined, initial)).status, 409);
      assert.equal((await request(member, line(item), "PUT", count(99))).status, 409, "versionless clients cannot bypass shared protection");
      const edit = await request(owner, line(item), "PUT", count(10), winning.revision);
      assert.equal(edit.status, 200);
      assert.equal(edit.body.totalLinearFeet, 200);
      assert.equal((await request(owner, line(item), "PUT", count(10), edit.body.revision)).status, 200);
      const photo = { locationId, title: "Rack", compositionMode: "horizontal", photos: [], pins: [] };
      const created = await request(owner, `${path}/photo-sets`, "POST", photo);
      const photoPath = `/photo-sets/${created.body.id}`;
      const pinned = { ...photo, pins: [{ id: "pin", itemId: item, x: 50, y: 50, label: "Stack", quantity: 3 }] };
      const pinRace = await Promise.all([request(owner, photoPath, "PUT", pinned, created.body.revision), request(member, photoPath, "PUT", pinned, created.body.revision)]);
      assert.deepEqual(pinRace.map(result => result.status).sort(), [200, 409]);
      assert.equal((await request(member, photoPath, "DELETE", undefined, created.body.revision)).status, 409);
      const savedSet = (await request(member, `${path}/photo-sets`)).body[0];
      const savedLine = (await request(member, path)).body.lines.find((row: { itemId: string }) => row.itemId === item);
      const review = (revision: string) => ({ lines: [{ itemId: item, revision, unitLength: 20 }] });
      const teammate = await request(member, line(item), "PUT", count(12), savedLine.revision);
      assert.equal(teammate.status, 200);
      assert.equal((await request(owner, `${photoPath}/apply`, "POST", review(savedLine.revision), savedSet.revision)).status, 409);
      const applyRace = await Promise.all([owner, member].map(actor => request(actor, `${photoPath}/apply`, "POST", review(teammate.body.revision), savedSet.revision)));
      assert.deepEqual(applyRace.map(result => result.status).sort(), [200, 409]);
      const saved = (await request(owner, path)).body.lines;
      assert.equal(saved.reduce((total: number, row: { totalPieces: number }) => total + row.totalPieces, 0), 17);
      assert.equal(saved.reduce((total: number, row: { totalLinearFeet: number }) => total + row.totalLinearFeet, 0), 340);
      assert.equal((await request(member, path, "GET", undefined, undefined, randomUUID())).status, 404);
      const finalLine = saved.find((row: { itemId: string }) => row.itemId === item);
      await pool.query("DELETE FROM yard_workspace_members WHERE workspace_id=$1 AND user_id=$2", [workspace, member]);
      assert.equal((await request(member, path)).status, 404);
      assert.equal((await request(member, line(item), "DELETE", undefined, finalLine.revision)).status, 404);
      assert.equal((await request(owner, path, "PATCH", { title: "Shared count", status: "completed" })).status, 200);
      assert.equal((await request(owner, line(item), "PUT", count(99), finalLine.revision)).status, 409);
      assert.equal((await request(owner, `${photoPath}/apply`, "POST", review(finalLine.revision), savedSet.revision)).status, 409);
      assert.equal((await request(owner, path)).body.status, "completed");
      await pool.query("INSERT INTO yard_workspace_members (workspace_id,user_id) VALUES ($1,$2)", [workspace, member]);
    }
  } finally {
    await pool.query("DELETE FROM yard_count_sessions WHERE id=$1", [privateSession]);
    await pool.query("DELETE FROM yard_workspaces WHERE id=$1", [workspace]);
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});
