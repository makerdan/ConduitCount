import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { Readable } from "node:stream";
import test from "node:test";
import type { File } from "@google-cloud/storage";
import { ObjectNotFoundError, ObjectStorageService } from "../lib/objectStorage";
import { MAX_COUNT_ENTRY_PHOTO_BYTES } from "../lib/countEntryAttachments";
import { fixturePhoto, installPhotoSetStorage } from "./test-support/photoSetStorage";

test("private Yard copy preserves approved count and area photos after replay", { timeout: 60000 }, async t => {
  const [{ default: express }, { default: storageRouter }, { default: yardRouter }, { pool }] =
    await Promise.all([import("express"), import("./storage"), import("./pipeyard"), import("@workspace/db")]);
  const app = express();
  let origin: string;
  const provider = installPhotoSetStorage(t, app, () => origin);
  app.use(express.json());
  app.use((req, _res, next) => {
    const auth = Object.assign(() => ({ userId: req.get("x-test-actor") || null, tokenType: "session_token" }),
      { [Symbol.for("@clerk/express.auth")]: true });
    Object.assign(req, { auth, log: { error() {}, warn() {}, info() {} } });
    next();
  });
  app.use("/api", storageRouter, yardRouter);
  const server = app.listen(0, "127.0.0.1");
  const [yard, session, item, location] = Array.from({ length: 4 }, () => randomUUID());
  const owner = `private-image-owner-${randomUUID()}`, member = `private-image-member-${randomUUID()}`;
  try {
    await once(server, "listening");
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    origin = `http://127.0.0.1:${address.port}`;
    await pool.query("INSERT INTO yard_workspaces(id,name) VALUES ($1,'Copy images fixture')", [yard]);
    await pool.query("INSERT INTO yard_workspace_members(workspace_id,user_id,role) VALUES ($1,$2,'owner'),($1,$3,'member')", [yard, owner, member]);
    const catalog = `/objects/uploads/${randomUUID()}`;
    const catalogBytes = fixturePhoto(80);
    provider.overwrite(catalog, catalogBytes);
    await pool.query("INSERT INTO yard_items(id,user_id,vendor,sku,description,unit_length,images) VALUES ($1,$2,'Fixture','COPY-IMAGES','Copy images',10,ARRAY[$3]::text[])", [item, owner, catalog]);
    await pool.query("INSERT INTO yard_count_sessions(id,user_id,title,count_date) VALUES ($1,$2,'Private images','2026-11-29')", [session, owner]);
    await pool.query("INSERT INTO yard_image_uploads(object_path,user_id,name,content_type,size) VALUES ($1,$2,'Catalog','image/png',1200)", [catalog, owner]);
    const request = (path: string, method = "GET", body?: unknown, shared = false, actor = owner) =>
      fetch(`${origin}/api${path}`, { method, headers: {
        "content-type": "application/json", "x-test-actor": actor,
        ...(shared ? { "x-workspace-id": yard } : {}),
      }, ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(10000) });
    const captured: { path: string; url: string; bytes: Buffer }[] = [];
    const createPhotos = async (locationId: string | null) => {
      const paths: string[] = [];
      for (let n = 0; n < 2; n++) {
        const grant = await request("/storage/uploads/request-url", "POST", {
          name: "private.png", size: 1200, contentType: "image/png", sessionId: session, itemId: item, locationId,
        });
        assert.equal(grant.status, 200);
        const { objectPath: path, uploadURL: url } = await grant.json() as { objectPath: string; uploadURL: string };
        const bytes = fixturePhoto(10 + captured.length);
        assert.equal((await fetch(url, { method: "PUT", headers: { "content-type": "image/png" }, body: new Uint8Array(bytes) })).status, 200);
        captured.push({ path, url, bytes });
        paths.push(path);
      }
      const path = locationId
        ? `/yard/sessions/${session}/locations/${locationId}/items/${item}`
        : `/yard/sessions/${session}/items/${item}`;
      const saved = await request(path, "PUT", {
        primarySingles: 2, primaryBundleCount: 0, primaryBundleSize: 5, overstockSingles: 0,
        overstockLifts: [], damagedSingles: 0, entryNote: "", entryPhotos: paths,
      });
      assert.equal(saved.status, 200, await saved.text());
    };
    await createPhotos(null);
    await pool.query("INSERT INTO yard_count_locations(id,session_id,name,kind,position) VALUES ($1,$2,'Area','area',1)", [location, session]);
    await createPhotos(location);
    for (let n = 0; n < captured.length; n++) {
      const html = n % 2 === 1;
      const replay = await fetch(captured[n]!.url, { method: "PUT",
        headers: { "content-type": html ? "text/html" : "image/png" },
        body: new Uint8Array(html ? Buffer.from("<script>alert(1)</script>") : fixturePhoto(99)),
      });
      assert.equal(replay.status, 200);
    }
    // A valid legacy count attachment without a snapshot is finalized safely.
    const legacy = `/objects/uploads/${randomUUID()}`, legacyBytes = fixturePhoto(70);
    provider.overwrite(legacy, legacyBytes);
    await pool.query(`INSERT INTO yard_image_uploads(object_path,user_id,session_id,location_id,item_id,name,content_type,size)
      VALUES ($1,$2,$3,$4,$5,'Legacy','image/png',1200)`, [legacy, owner, session, location, item]);
    await pool.query("UPDATE yard_count_location_lines SET entry_photos=array_append(entry_photos,$2) WHERE location_id=$1", [location, legacy]);
    const copied = await request(`/yard/workspaces/${yard}/private-copy`, "POST", {});
    assert.equal(copied.status, 200, await copied.text());
    const primaryPaths = (await pool.query(`SELECT l.entry_photos FROM yard_count_lines l JOIN yard_count_sessions s ON s.id=l.session_id
      WHERE s.workspace_id=$1`, [yard])).rows[0].entry_photos as string[];
    const areaPaths = (await pool.query(`SELECT l.entry_photos FROM yard_count_location_lines l JOIN yard_count_locations a ON a.id=l.location_id
      JOIN yard_count_sessions s ON s.id=a.session_id WHERE s.workspace_id=$1`, [yard])).rows[0].entry_photos as string[];
    assert.equal(primaryPaths.length, 2);
    assert.equal(areaPaths.length, 3);
    const paths = [...primaryPaths, ...areaPaths];
    const expected = [...captured.map(photo => photo.bytes), legacyBytes];
    for (let n = 0; n < paths.length; n++) {
      assert.notEqual(paths[n], [...captured.map(photo => photo.path), legacy][n]);
      const image = await request(`/storage${paths[n]}`, "GET", undefined, true, member);
      assert.equal(image.status, 200, "a teammate can open each copied count attachment");
      assert.equal(image.headers.get("content-type"), "image/png");
      assert.equal(image.headers.get("x-content-type-options"), "nosniff");
      assert.deepEqual(Buffer.from(await image.arrayBuffer()), expected[n], "copy returns approved bytes, never replay bytes");
    }
    const catalogCopy = (await pool.query("SELECT images FROM yard_items WHERE workspace_id=$1", [yard])).rows[0].images[0];
    const image = await request(`/storage${catalogCopy}`, "GET", undefined, true, member);
    assert.equal(image.status, 200, "ordinary unscoped catalog uploads still copy normally");
    assert.deepEqual(Buffer.from(await image.arrayBuffer()), catalogBytes);
    assert.deepEqual((await pool.query("SELECT entry_photos FROM yard_count_lines WHERE session_id=$1", [session])).rows[0].entry_photos,
      captured.slice(0, 2).map(photo => photo.path), "source attachments remain unchanged");
  } finally {
    try {
      await pool.query("DELETE FROM yard_workspaces WHERE id=$1", [yard]);
      await pool.query("DELETE FROM yard_image_uploads WHERE user_id=$1", [owner]);
      await pool.query("DELETE FROM yard_count_sessions WHERE user_id=$1", [owner]);
      await pool.query("DELETE FROM yard_items WHERE user_id=$1", [owner]);
    } finally {
      await new Promise<void>(resolve => server.close(() => resolve()));
    }
  }
});

test("count-entry snapshots survive replay, concurrent saves, and generation races", async t => {
  const { default: express } = await import("express");
  const app = express();
  let origin: string;
  const provider = installPhotoSetStorage(t, app, () => origin);
  const server = app.listen(0, "127.0.0.1");
  t.after(() => new Promise<void>(resolve => server.close(() => resolve())));
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  origin = `http://127.0.0.1:${address.port}`;
  const storage = new ObjectStorageService();
  const url = await storage.getObjectEntityUploadURL();
  const path = storage.normalizeObjectEntityPath(url);
  const original = fixturePhoto(11);
  const put = (bytes: Buffer, type = "image/png") => fetch(url, {
    method: "PUT", headers: { "content-type": type }, body: new Uint8Array(bytes),
  });
  await put(original);
  assert.deepEqual(await Promise.all([
    storage.verifyAndSaveCountEntryImage(path, 1200, "image/png"),
    storage.verifyAndSaveCountEntryImage(path, 1200, "image/png"),
  ]), [true, true]);
  await put(Buffer.from("<html><script>alert(1)</script></html>"), "text/html");
  assert.equal(await storage.verifyAndSaveCountEntryImage(path, 1200, "image/png"), true);
  const saved = await storage.getCountEntryImage(path);
  assert.match(saved.name, /^private\/count-entry-images\//);
  const response = await storage.downloadObject(saved, 0, { size: 1200, contentType: "image/png" });
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), original);
  provider.removeSavedPhoto(`/objects/count-entry-images/${path.split("/").at(-1)}`);
  assert.equal(await storage.verifyAndSaveCountEntryImage(path, 1200, "image/png"), false,
    "missing snapshots never approve replayed HTML");
  await put(original);
  provider.beforeNextCopy(() => provider.overwrite(path, fixturePhoto(88)));
  assert.equal(await storage.verifyAndSaveCountEntryImage(path, 1200, "image/png"), false,
    "source generation replacement cannot silently copy unvalidated bytes");
  await assert.rejects(storage.getCountEntryImage(path), ObjectNotFoundError);
  assert.equal(await storage.verifyAndSaveCountEntryImage(path, 1200, "image/png"), true,
    "an explicit retry can validate the new generation");
});

test("protected image reader rejects executable, encoded, mismatched and unbounded bodies", async () => {
  const storage = new ObjectStorageService();
  const png = fixturePhoto(1);
  const image = { size: png.length, contentType: "image/png" };
  const file = (bytes: Buffer, metadata = {}) => ({
    getMetadata: async () => [{ size: image.size, contentType: image.contentType, ...metadata }],
    createReadStream: () => Readable.from([bytes]),
  }) as unknown as File;
  const safe = await storage.downloadObject(file(png), 0, image);
  assert.equal(safe.headers.get("content-type"), "image/png");
  assert.equal(safe.headers.get("x-content-type-options"), "nosniff");
  assert.equal(safe.headers.get("cache-control"), "private, no-store");
  assert.match(safe.headers.get("content-security-policy")!, /sandbox/);
  assert.deepEqual(Buffer.from(await safe.arrayBuffer()), png);
  for (const malicious of [
    file(Buffer.from("<html><script>alert(1)</script></html>"), { contentType: "text/html" }),
    file(Buffer.alloc(1200, 60)),
    file(png, { contentEncoding: "gzip" }),
    file(png, { size: MAX_COUNT_ENTRY_PHOTO_BYTES + 1 }),
    file(png.subarray(0, 100)),
    file(Buffer.concat([png, Buffer.alloc(1)])),
  ]) {
    await assert.rejects(storage.downloadObject(malicious, 0, image), ObjectNotFoundError);
  }
  let destroyed = false;
  const oversized = {
    getMetadata: async () => [{ size: 1200, contentType: "image/png" }],
    createReadStream: () => {
      const stream = Readable.from((async function* () {
        try { for (let i = 0; i < 100; i++) yield png; }
        finally { destroyed = true; }
      })());
      return stream;
    },
  } as unknown as File;
  await assert.rejects(storage.downloadObject(oversized, 0, image), ObjectNotFoundError);
  assert.equal(destroyed, true, "oversize read cancels the source instead of buffering the entire object");
});

test("authenticated count save and protected reads keep original bytes after a replay", { timeout: 60000 }, async t => {
  const [{ default: express }, { default: storageRouter }, { default: yardRouter }, { pool }] =
    await Promise.all([import("express"), import("./storage"), import("./pipeyard"), import("@workspace/db")]);
  const app = express();
  let origin: string;
  const provider = installPhotoSetStorage(t, app, () => origin);
  app.use(express.json());
  app.use((req, _res, next) => {
    const auth = Object.assign(() => ({ userId: req.get("x-test-actor") || null, tokenType: "session_token" }),
      { [Symbol.for("@clerk/express.auth")]: true });
    Object.assign(req, { auth, log: { error() {}, warn() {}, info() {} } });
    next();
  });
  app.use("/api", storageRouter, yardRouter);
  const server = app.listen(0, "127.0.0.1");
  const [yard, session, item] = Array.from({ length: 3 }, () => randomUUID());
  const owner = `image-owner-${randomUUID()}`, member = `image-member-${randomUUID()}`;
  try {
    await once(server, "listening");
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    origin = `http://127.0.0.1:${address.port}`;
    await pool.query("INSERT INTO yard_workspaces(id,name) VALUES ($1,'Image security fixture')", [yard]);
    await pool.query("INSERT INTO yard_workspace_members(workspace_id,user_id,role) VALUES ($1,$2,'owner'),($1,$3,'member')", [yard, owner, member]);
    await pool.query("INSERT INTO yard_count_sessions(id,user_id,workspace_id,title,count_date) VALUES ($1,$2,$3,'Images','2026-11-29')", [session, owner, yard]);
    await pool.query("INSERT INTO yard_items(id,user_id,workspace_id,vendor,sku,description,unit_length) VALUES ($1,$2,$3,'Fixture','Images','Images',10)", [item, owner, yard]);
    const request = (path: string, method = "GET", body?: unknown, actor = owner) =>
      fetch(`${origin}/api${path}`, { method, headers: {
        "content-type": "application/json", "x-test-actor": actor, "x-workspace-id": yard,
        "if-match": JSON.stringify("absent"),
      }, ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(10000) });
    const grant = await request("/storage/uploads/request-url", "POST", {
      name: "count.png", size: 1200, contentType: "image/png", sessionId: session, itemId: item, locationId: null,
    });
    assert.equal(grant.status, 200);
    const { uploadURL, objectPath } = await grant.json() as { uploadURL: string; objectPath: string };
    const put = (bytes: Buffer, contentType = "image/png") => fetch(uploadURL, {
      method: "PUT", headers: { "content-type": contentType }, body: new Uint8Array(bytes),
    });
    const save = () => request(`/yard/sessions/${session}/items/${item}`, "PUT", {
      primarySingles: 2, primaryBundleCount: 0, primaryBundleSize: 5, overstockSingles: 0,
      overstockLifts: [], damagedSingles: 0, entryNote: "", entryPhotos: [objectPath],
    });
    await put(Buffer.alloc(1200));
    assert.equal((await save()).status, 400);
    assert.equal((await pool.query("SELECT * FROM yard_count_lines WHERE session_id=$1", [session])).rowCount, 0);
    const original = fixturePhoto(34);
    await put(original);
    const saved = await save();
    assert.equal(saved.status, 200, await saved.text());
    await put(Buffer.from("<html><script>window.pwned=true</script></html>"), "text/html");
    const read = await request(`/storage${objectPath}`, "GET", undefined, member);
    assert.equal(read.status, 200);
    assert.equal(read.headers.get("content-type"), "image/png");
    assert.equal(read.headers.get("x-content-type-options"), "nosniff");
    assert.equal(read.headers.get("cache-control"), "private, no-store");
    assert.deepEqual(Buffer.from(await read.arrayBuffer()), original);
    assert.deepEqual((await pool.query("SELECT entry_photos FROM yard_count_lines WHERE session_id=$1", [session])).rows[0].entry_photos, [objectPath]);
    assert.equal((await request(`/storage${objectPath}`, "GET", undefined, "outsider")).status, 404);
    const location = randomUUID();
    await pool.query("INSERT INTO yard_count_locations(id,session_id,name,kind,position) VALUES ($1,$2,'Area','area',1)", [location, session]);
    const areaGrant = await request("/storage/uploads/request-url", "POST", {
      name: "area.png", size: 1200, contentType: "image/png", sessionId: session, itemId: item, locationId: location,
    });
    assert.equal(areaGrant.status, 200);
    const area = await areaGrant.json() as { uploadURL: string; objectPath: string };
    await fetch(area.uploadURL, { method: "PUT", headers: { "content-type": "image/png" }, body: new Uint8Array(original) });
    const entryPreview = await request(`/storage${area.objectPath}`, "GET", undefined, member);
    assert.equal(entryPreview.status, 200, "count-entry previews remain available before saving");
    assert.deepEqual(Buffer.from(await entryPreview.arrayBuffer()), original);
    await fetch(area.uploadURL, { method: "PUT", headers: { "content-type": "text/html" }, body: "<script>alert(1)</script>" });
    const areaSaved = await request(`/yard/sessions/${session}/locations/${location}/items/${item}`, "PUT", {
      primarySingles: 2, primaryBundleCount: 0, primaryBundleSize: 5, overstockSingles: 0,
      overstockLifts: [], damagedSingles: 0, entryNote: "", entryPhotos: [area.objectPath],
    });
    assert.equal(areaSaved.status, 200, await areaSaved.text());
    assert.deepEqual((await pool.query("SELECT entry_photos FROM yard_count_location_lines WHERE location_id=$1", [location])).rows[0].entry_photos, [area.objectPath]);
    const areaRead = await request(`/storage${area.objectPath}?reportSessionId=${session}`, "GET", undefined, member);
    assert.equal(areaRead.status, 200);
    assert.deepEqual(Buffer.from(await areaRead.arrayBuffer()), original);
    // Legacy/unscoped upload serving must also reject declared HTML and forged PNG.
    const legacy = `/objects/uploads/${randomUUID()}`;
    await pool.query(`INSERT INTO yard_image_uploads(object_path,user_id,workspace_id,name,content_type,size)
      VALUES ($1,$2,$3,'Legacy','image/png',1200)`, [legacy, owner, yard]);
    provider.overwrite(legacy, Buffer.alloc(1200, 60), "text/html");
    assert.equal((await request(`/storage${legacy}`, "GET", undefined, member)).status, 404);
    provider.overwrite(legacy, Buffer.alloc(1200, 60), "image/png");
    assert.equal((await request(`/storage${legacy}`, "GET", undefined, member)).status, 404);
    provider.overwrite(legacy, original);
    const preview = await request(`/storage${legacy}`, "GET", undefined, member);
    assert.equal(preview.status, 200);
    assert.deepEqual(Buffer.from(await preview.arrayBuffer()), original);
    await pool.query("DELETE FROM yard_workspace_members WHERE workspace_id=$1 AND user_id=$2", [yard, member]);
    assert.equal((await request(`/storage${objectPath}`, "GET", undefined, member)).status, 404);
  } finally {
    await pool.query("DELETE FROM yard_workspaces WHERE id=$1", [yard]);
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});
