import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import test from "node:test";
import {
  countEntryPhotosMatchScope,
  detectImageContentType,
  MAX_COUNT_ENTRY_PHOTO_BYTES,
  MAX_COUNT_ENTRY_PHOTOS,
  uploadedImageMatchesContent,
} from "../lib/countEntryAttachments";
import {
  calculatePhotoPinApplyPlan,
  countPhotoSetPhotosMatchScope,
  sumPhotoPinTotals,
} from "../lib/countPhotoSets";
import { fixturePhoto, installPhotoSetStorage } from "./test-support/photoSetStorage";

const scope = {
  userId: "user-1",
  workspaceId: null,
  sessionId: "session-1",
  locationId: "location-1",
  itemId: "item-1",
};

test("photo-set storage snapshots a verified generation and cleans up both abandoned objects", async (t) => {
  const [{ default: express }, { ObjectStorageService }] = await Promise.all([
    import("express"), import("../lib/objectStorage"),
  ]);
  const app = express();
  let origin: string;
  installPhotoSetStorage(t, app, () => origin);
  const server = app.listen(0, "127.0.0.1");
  t.after(() => new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())));
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  origin = `http://127.0.0.1:${address.port}`;
  const storage = new ObjectStorageService();
  const regular = await storage.getObjectEntityUploadURL();
  assert.match(storage.normalizeObjectEntityPath(regular), /^\/objects\/uploads\/[a-f0-9-]+$/);

  const { uploadURL, objectPath } = await storage.requestPhotoSetImageUpload();
  const put = (bytes: Buffer) => fetch(uploadURL, {
    method: "PUT", headers: { "content-type": "image/png" }, body: new Uint8Array(bytes),
    signal: AbortSignal.timeout(10000),
  });
  const save = () => storage.verifyAndSavePhotoSetImage(objectPath, 1200, "image/png");
  assert.equal((await put(Buffer.alloc(1200))).status, 200);
  assert.equal(await save(), false);
  const original = fixturePhoto(10);
  assert.equal((await put(original)).status, 200);
  assert.equal(await save(), true);
  assert.equal((await put(fixturePhoto(20))).status, 200);
  assert.equal(await save(), true, "a retry uses the existing verified snapshot");
  const response = await storage.downloadObject(await storage.getObjectEntityFile(objectPath));
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), original);

  const cutoff = new Date("2021-01-01T00:00:00Z");
  const stale = await storage.findStalePhotoUpload(objectPath, cutoff);
  assert.ok(stale && stale !== "defer" && "staging" in stale && stale.staging && stale.saved);
  assert.equal(await storage.deletePhotoUploadGeneration(objectPath, stale), true);
  assert.equal(await storage.findStalePhotoUpload(objectPath, cutoff), null);
});

test("photo cleanup requires an administrator and an explicit JSON deletion confirmation", async (t) => {
  const [{ default: express }, { createPhotoUploadCleanupHandler, photoUploadCleanupPath },
    { requirePipeyardAdministrator }] = await Promise.all([
    import("express"), import("./storage"), import("../lib/pipeyardAdmin"),
  ]);
  const app = express();
  app.use(express.json());
  app.use(express.urlencoded({ extended: true }));
  app.use((req, _res, next) => {
    const auth = Object.assign(() => ({ userId: req.get("x-test-actor") ?? null, tokenType: "session_token" }),
      { [Symbol.for("@clerk/express.auth")]: true });
    (req as unknown as { auth: typeof auth }).auth = auth;
    next();
  });
  const cleanup = t.mock.fn(async (_request: { sessionId: string; apply: boolean; after?: string }) =>
    ({ scanned: 0, eligible: 0, removed: 0, deferred: 0, failed: 0, nextCursor: null }));
  app.post(photoUploadCleanupPath, createPhotoUploadCleanupHandler({
    authorize: (req, res) => requirePipeyardAdministrator(req, res, async id => id === "admin"),
    cleanup,
  }));
  const server = app.listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const sessionId = randomUUID();
    const dryRun = { sessionId, mode: "dry-run" };
    const apply = { sessionId, mode: "apply", confirm: "delete-expired-photo-set-uploads" };
    const request = async (body: Record<string, string>, actor?: string, form = false) => {
      const response = await fetch(`http://127.0.0.1:${address.port}${photoUploadCleanupPath}`, {
        method: "POST",
        headers: {
          "content-type": form ? "application/x-www-form-urlencoded" : "application/json",
          ...(actor ? { "x-test-actor": actor } : {}),
        },
        body: form ? new URLSearchParams(body) : JSON.stringify(body),
        signal: AbortSignal.timeout(5000),
      });
      await response.text();
      return response.status;
    };
    assert.equal(await request(dryRun), 401);
    assert.equal(await request(apply, "member"), 403);
    assert.equal(await request({ sessionId, mode: "apply" }, "admin"), 400);
    assert.equal(await request(apply, "admin", true), 400);
    assert.equal(await request({ ...apply, after: "/objects/yard-map-staging/photo" }, "admin"), 400);
    assert.equal(cleanup.mock.callCount(), 0);
    assert.equal(await request(dryRun, "admin"), 200);
    assert.equal(await request(apply, "admin"), 200);
    assert.deepEqual(cleanup.mock.calls.map(call => call.arguments[0]), [
      { sessionId, apply: false, after: undefined }, { sessionId, apply: true, after: undefined },
    ]);
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});

test("photo cleanup defers recent and unverifiable storage generations", async () => {
  const { stalePhotoUploadGeneration } = await import("../lib/objectStorage");
  const cutoff = new Date("2026-11-18T00:00:00Z");
  const old = {
    timeCreated: "2026-11-17T00:00:00Z", updated: "2026-11-17T01:00:00Z",
    generation: "9007199254740993", metageneration: "1",
  };
  assert.deepEqual(stalePhotoUploadGeneration(old, cutoff), {
    generation: old.generation, metageneration: old.metageneration,
  });
  for (const metadata of [{ ...old, updated: cutoff.toISOString() }, { ...old, timeCreated: undefined },
    { ...old, metageneration: undefined }, { ...old, generation: Number(old.generation) }]) {
    assert.equal(stalePhotoUploadGeneration(metadata, cutoff), "defer");
  }
});

test("report image reads require a current saved attachment and current Yard membership", { timeout: 60000 }, async t => {
  const [{ default: express }, { default: router }, { pool }, { ObjectStorageService }] = await Promise.all([
    import("express"), import("./storage"), import("@workspace/db"), import("../lib/objectStorage"),
  ]);
  const [yard, anotherYard, session, anotherSession, location, item, set] = Array.from({ length: 7 }, () => randomUUID());
  const owner = `report-owner-${randomUUID()}`, member = `report-member-${randomUUID()}`;
  const paths = ["entry", "area", "set", "unsaved", "wrong-set"].map(name => `/objects/uploads/${name}-${randomUUID()}`);
  const [entry, area, setPhoto, unsaved, wrongSet] = paths;
  const served: string[] = [];
  t.mock.method(ObjectStorageService.prototype, "verifyAndSaveCountEntryImage", async () => true);
  t.mock.method(ObjectStorageService.prototype, "getCountEntryImage", async (path: string) => {
    served.push(path);
    return path;
  });
  t.mock.method(ObjectStorageService.prototype, "getObjectEntityFile", async (path: string) => {
    served.push(path);
    return path;
  });
  t.mock.method(ObjectStorageService.prototype, "downloadObject", async () =>
    new Response(new Uint8Array([1, 2, 3]), { headers: { "Content-Type": "image/png", "Content-Length": "3" } }));
  const app = express();
  app.use((req, _res, next) => {
    const auth = Object.assign(() => ({ userId: req.get("x-test-actor") || null, tokenType: "session_token" }),
      { [Symbol.for("@clerk/express.auth")]: true });
    (req as unknown as { auth: typeof auth }).auth = auth;
    next();
  });
  app.use("/api", router);
  const server = app.listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const read = async (path: string, reportSessionId: string = session, user = member, workspace = yard) => {
      const query = reportSessionId ? `?reportSessionId=${reportSessionId}` : "";
      const res = await fetch(`http://127.0.0.1:${address.port}/api/storage${path}${query}`, {
        signal: AbortSignal.timeout(5000), headers: { "x-test-actor": user, "x-workspace-id": workspace },
      });
      await res.arrayBuffer();
      return res;
    };
    await pool.query("INSERT INTO yard_workspaces(id,name) VALUES ($1,'Report Yard'),($2,'Other Yard')", [yard, anotherYard]);
    await pool.query("INSERT INTO yard_workspace_members(workspace_id,user_id,role) VALUES ($1,$3,'member'),($2,$3,'member')", [yard, anotherYard, member]);
    await pool.query("INSERT INTO yard_count_sessions(id,user_id,workspace_id,title,count_date) VALUES ($1,$3,$4,'Report','2026-11-19'),($2,$3,$4,'Other count','2026-11-19')", [session, anotherSession, owner, yard]);
    await pool.query("INSERT INTO yard_items(id,user_id,workspace_id,vendor,sku,description,unit_length) VALUES ($1,$2,$3,'Test','Photo','Fixture',10)", [item, owner, yard]);
    await pool.query("INSERT INTO yard_count_locations(id,session_id,name,kind,position) VALUES ($1,$2,'Rack','area',1)", [location, session]);
    await pool.query("INSERT INTO yard_count_lines(session_id,item_id,entry_photos) VALUES ($1,$2,ARRAY[$3]::text[])", [session, item, entry]);
    await pool.query("INSERT INTO yard_count_location_lines(location_id,item_id,entry_photos) VALUES ($1,$2,ARRAY[$3]::text[])", [location, item, area]);
    await pool.query("INSERT INTO yard_count_photo_sets(id,session_id,location_id,title,photos) VALUES ($1,$2,$3,'Saved set',$4)", [set, session, location, JSON.stringify([{ objectPath: setPhoto }, { objectPath: wrongSet }])]);
    for (const [path, locationId, itemId, setId, requestSession] of [
      [entry, null, item, null, session], [area, location, item, null, session], [setPhoto, location, null, set, session],
      [unsaved, null, item, null, session], [wrongSet, location, null, set, anotherSession],
    ]) {
      await pool.query(`INSERT INTO yard_image_uploads (object_path,user_id,workspace_id,name,content_type,size,session_id,location_id,item_id,photo_set_id)
        VALUES ($1,$2,$3,'fixture','image/png',3,$4,$5,$6,$7)`, [path, owner, yard, requestSession, locationId, itemId, setId]);
    }
    for (const path of [entry, area, setPhoto]) {
      const response = await read(path);
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("cache-control"), "private, no-store");
    }
    const reviewPhoto = await read(setPhoto, "");
    assert.equal(reviewPhoto.status, 200);
    assert.equal(reviewPhoto.headers.get("cache-control"), "private, no-store", "review cannot reuse a cached protected image after access changes");
    assert.equal((await read(setPhoto, "", member, anotherYard)).status, 404);
    assert.equal((await read(unsaved)).status, 404);
    assert.equal((await read(wrongSet)).status, 404);
    assert.equal((await read(wrongSet, anotherSession)).status, 404);
    assert.equal((await read(entry, anotherSession)).status, 404);
    assert.equal((await read(entry, session, member, anotherYard)).status, 404);
    assert.equal((await read(entry, session, "")).status, 401);
    await pool.query("UPDATE yard_count_lines SET entry_photos = '{}' WHERE session_id = $1", [session]);
    assert.equal((await read(entry)).status, 404);
    await pool.query("DELETE FROM yard_workspace_members WHERE workspace_id = $1 AND user_id = $2", [yard, member]);
    assert.equal((await read(setPhoto)).status, 404);
    assert.equal((await read(setPhoto, "")).status, 404);
    assert.deepEqual(served, [entry, area, setPhoto, setPhoto], "denied requests never reach object storage");
  } finally {
    try {
      await pool.query("DELETE FROM yard_workspaces WHERE id IN ($1,$2)", [yard, anotherYard]);
    } finally {
      await new Promise<void>(resolve => server.close(() => resolve()));
    }
  }
});

function upload(overrides: Record<string, unknown> = {}) {
  return {
    ...scope,
    objectPath: "/objects/uploads/photo-1",
    contentType: "image/jpeg",
    size: 1200,
    ...overrides,
  };
}

test("count-entry photos require matching owner, session, location, item, and protected path", () => {
  assert.equal(
    countEntryPhotosMatchScope(
      ["/objects/uploads/photo-1"],
      [upload()],
      scope,
    ),
    true,
  );
  for (const wrongScope of [
    { userId: "other-user" },
    { sessionId: "other-session" },
    { locationId: "other-location" },
    { itemId: "other-item" },
    { workspaceId: "other-workspace" },
  ]) {
    assert.equal(
      countEntryPhotosMatchScope(
        ["/objects/uploads/photo-1"],
        [upload(wrongScope)],
        scope,
      ),
      false,
    );
  }
  assert.equal(
    countEntryPhotosMatchScope(["/objects/public/photo"], [upload()], scope),
    false,
  );
});

test("count-entry photo scope permits workspace teammates but not another workspace", () => {
  const workspaceScope = { ...scope, workspaceId: "workspace-1" };
  assert.equal(
    countEntryPhotosMatchScope(
      ["/objects/uploads/photo-1"],
      [upload({ userId: "teammate-1", workspaceId: "workspace-1" })],
      workspaceScope,
    ),
    true,
  );
  assert.equal(
    countEntryPhotosMatchScope(
      ["/objects/uploads/photo-1"],
      [upload({ userId: "teammate-1", workspaceId: "workspace-2" })],
      workspaceScope,
    ),
    false,
  );
});

test("count-entry photos enforce unique paths and the twelve-photo limit", () => {
  const paths = Array.from({ length: MAX_COUNT_ENTRY_PHOTOS + 1 }, (_, i) =>
    `/objects/uploads/photo-${i}`,
  );
  const uploads = paths.map((objectPath) => upload({ objectPath }));
  assert.equal(countEntryPhotosMatchScope(paths, uploads, scope), false);
  assert.equal(
    countEntryPhotosMatchScope(
      ["/objects/uploads/photo-1", "/objects/uploads/photo-1"],
      [upload()],
      scope,
    ),
    false,
  );
});

test("uploaded content signatures identify JPG, PNG, WEBP and reject MIME spoofing", () => {
  assert.equal(
    detectImageContentType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0])),
    "image/jpeg",
  );
  assert.equal(
    detectImageContentType(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
    "image/png",
  );
  assert.equal(
    detectImageContentType(new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50])),
    "image/webp",
  );
  assert.equal(detectImageContentType(new Uint8Array([0x47, 0x49, 0x46, 0x38])), null);
  assert.notEqual(
    detectImageContentType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0])),
    "image/png",
  );
});

test("count-entry upload acceptance requires expected size, supported MIME, and matching uploaded bytes", () => {
  const jpgHeader = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]);
  assert.equal(uploadedImageMatchesContent(1200, "image/jpeg", 1200, jpgHeader), true);
  assert.equal(uploadedImageMatchesContent(1200, "image/jpeg", 1199, jpgHeader), false);
  assert.equal(uploadedImageMatchesContent(1200, "image/png", 1200, jpgHeader), false);
  assert.equal(uploadedImageMatchesContent(11, "image/jpeg", 11, jpgHeader), false);
  assert.equal(uploadedImageMatchesContent(1200, "image/gif", 1200, jpgHeader), false);
  assert.equal(
    uploadedImageMatchesContent(MAX_COUNT_ENTRY_PHOTO_BYTES + 1, "image/jpeg", MAX_COUNT_ENTRY_PHOTO_BYTES + 1, jpgHeader),
    false,
  );
});

test("photo-set images require protected session, location, set, owner, type, and size matches", () => {
  const photoScope = { ...scope, itemId: undefined, photoSetId: "set-1" };
  const photoUpload = (overrides: Record<string, unknown> = {}) => ({
    ...scope,
    itemId: null,
    photoSetId: "set-1",
    objectPath: "/objects/uploads/photo-set-photo",
    contentType: "image/jpeg",
    size: 1200,
    ...overrides,
  });
  assert.equal(
    countPhotoSetPhotosMatchScope(
      ["/objects/uploads/photo-set-photo"],
      [photoUpload()],
      photoScope,
    ),
    true,
  );
  for (const wrongScope of [
    { userId: "other-user" },
    { sessionId: "other-session" },
    { locationId: "other-location" },
    { photoSetId: "other-set" },
    { workspaceId: "other-workspace" },
    { itemId: "item-1" },
    { contentType: "image/gif" },
    { size: MAX_COUNT_ENTRY_PHOTO_BYTES + 1 },
  ]) {
    assert.equal(
      countPhotoSetPhotosMatchScope(
        ["/objects/uploads/photo-set-photo"],
        [photoUpload(wrongScope)],
        photoScope,
      ),
      false,
    );
  }
  assert.equal(
    countPhotoSetPhotosMatchScope(
      ["/objects/uploads/photo-set-photo", "/objects/uploads/photo-set-photo"],
      [photoUpload()],
      photoScope,
    ),
    false,
  );
});

test("photo pin totals use exact integer sums and apply only the prior-photo delta", () => {
  const pins = [
    { id: "p1", x: 20, y: 30, label: "Top bundle", quantity: 120, itemId: "item-1" },
    { id: "p2", x: 70, y: 55, label: "Second stack", quantity: 80, itemId: "item-1" },
    { id: "p3", x: 50, y: 40, label: "Other", quantity: 0, itemId: "item-2" },
  ];
  assert.deepEqual(sumPhotoPinTotals(pins), [
    { itemId: "item-1", quantity: 200 },
    { itemId: "item-2", quantity: 0 },
  ]);
  assert.deepEqual(
    calculatePhotoPinApplyPlan(
      [{ itemId: "item-1", quantity: 250 }],
      [{ itemId: "item-1", quantity: 200 }, { itemId: "item-3", quantity: 40 }],
      new Map([
        ["item-1:primarySingles", 430],
        ["item-3:primarySingles", 50],
      ]),
      "primarySingles",
      "primarySingles",
    ),
    [{ itemId: "item-1", kind: "primarySingles", quantity: 480 }, { itemId: "item-3", kind: "primarySingles", quantity: 10 }],
  );
  assert.deepEqual(
    calculatePhotoPinApplyPlan(
      [{ itemId: "item-1", quantity: 25 }],
      [{ itemId: "item-1", quantity: 20 }],
      new Map([["item-1:primarySingles", 30], ["item-1:overstockSingles", 50]]),
      "overstockSingles",
      "primarySingles",
    ),
    [
      { itemId: "item-1", kind: "primarySingles", quantity: 10 },
      { itemId: "item-1", kind: "overstockSingles", quantity: 75 },
    ],
  );
  assert.throws(
    () => sumPhotoPinTotals([{ ...pins[0]!, quantity: 1.5 }]),
    /whole numbers/,
  );
  assert.throws(
    () => sumPhotoPinTotals([
      { ...pins[0]!, quantity: 700_000 },
      { ...pins[1]!, quantity: 400_001 },
    ]),
    /combined pin quantity/,
  );
  assert.throws(
    () => calculatePhotoPinApplyPlan(
      [{ itemId: "item-1", quantity: 20 }],
      [{ itemId: "item-1", quantity: 30 }],
      new Map([["item-1:primarySingles", 5]]),
      "primarySingles",
      "primarySingles",
    ),
    /saved count outside/,
  );
});
