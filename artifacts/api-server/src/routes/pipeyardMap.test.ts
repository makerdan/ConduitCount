import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { Readable, Writable } from "node:stream";
import test from "node:test";

const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a9SgAAAAASUVORK5CYII=", "base64");

test("protected map versions and pin coordinates stay within the selected Yard, session and source", { timeout: 60_000 }, async t => {
  const [{ default: express }, { default: router }, { default: storageRouter }, { pool, db }, { ObjectStorageService, objectStorageClient }, { deleteExpiredYardMapGrants }] = await Promise.all([
    import("express"), import("./pipeyard"), import("./storage"), import("@workspace/db"), import("../lib/objectStorage"), import("../lib/yardMapCleanup"),
  ]);
  const owner = `map-owner-${randomUUID()}`, member = `map-member-${randomUUID()}`, manager = `map-manager-${randomUUID()}`, outsider = `map-other-${randomUUID()}`;
  const yard = randomUUID(), otherYard = randomUUID(), item = randomUUID(), otherItem = randomUUID();
  const staged = new Map<string, Buffer>(), saved = new Set<string>();
  const prefix = "private/yard-map-staging/";
  const old = new Date(Date.now() - 48 * 60 * 60_000).toISOString(), recent = new Date().toISOString();
  const listing: { name: string; metadata: Record<string, string>; delete: (options: unknown) => Promise<void> }[] = [];
  const deletions: string[] = [];
  let written = 0, writeAttempts = 0;
  t.mock.method(ObjectStorageService.prototype, "getPrivateObjectDir", () => "/fixture-bucket/private");
  t.mock.method(objectStorageClient, "bucket", (bucket: string) => {
    assert.equal(bucket, "fixture-bucket");
    return {
      file(name: string) {
        assert.ok(name.startsWith(prefix));
        const path = `/objects/${name.slice("private/".length)}`;
        return { createWriteStream(options: { preconditionOpts: object; resumable: boolean; contentType: string }) {
          writeAttempts++;
          assert.deepEqual(options.preconditionOpts, { ifGenerationMatch: 0 });
          assert.equal(options.resumable, false);
          assert.equal(options.contentType, "image/png");
          const chunks: Buffer[] = [];
          return new Writable({
            write(chunk, _encoding, callback) { written += chunk.length; chunks.push(chunk); callback(); },
            final(callback) {
              if (staged.has(path)) { callback(Object.assign(new Error("Already staged"), { code: 412 })); return; }
              staged.set(path, Buffer.concat(chunks));
              callback();
            },
          });
        } };
      },
      async getFiles(options: { prefix: string; autoPaginate: boolean; maxResults: number; fields?: string }) {
        assert.equal(options.prefix, prefix);
        assert.equal(options.autoPaginate, false);
        assert.equal(options.maxResults, 100);
        assert.equal(options.fields, undefined, "cleanup needs SDK File handles, not raw metadata");
        return [listing, { pageToken: "next-page" }];
      },
    };
  });
  t.mock.method(ObjectStorageService.prototype, "finalizeYardMapImage", async (path: string, size: number, mime: string) => {
    if (!staged.has(path) || size !== png.length || mime !== "image/png") return null;
    const published = `/objects/yard-map-images/${randomUUID()}`;
    saved.add(published); return published;
  });
  t.mock.method(ObjectStorageService.prototype, "getObjectEntityFile", async (path: string) => {
    assert.ok(saved.has(path)); return path;
  });
  t.mock.method(ObjectStorageService.prototype, "downloadObject", async () => new Response(new Uint8Array(png), { headers: { "Content-Type": "image/png" } }));
  t.mock.method(ObjectStorageService.prototype, "deleteObjectEntity", async (path: string) => { saved.delete(path); });
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const userId = req.get("x-test-actor") || null;
    const auth = Object.assign(() => ({ userId, tokenType: "session_token" }), { [Symbol.for("@clerk/express.auth")]: true });
    (req as unknown as { auth: typeof auth }).auth = auth;
    next();
  });
  app.use("/api", router, storageRouter);
  const server = app.listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    const address = server.address(); assert.ok(address && typeof address !== "string");
    const { port } = address;
    async function request(path: string, method = "GET", body?: unknown, actor: string | null = owner, workspace: string | null = yard) {
      const res = await fetch(`http://127.0.0.1:${port}/api${path}`, {
        method, headers: { "Content-Type": "application/json", ...(actor ? { "x-test-actor": actor } : {}), ...(workspace ? { "x-workspace-id": workspace } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(5000),
      });
      return { status: res.status, headers: res.headers, body: res.headers.get("content-type")?.includes("application/json") ? (await res.json()) as any : Buffer.from(await res.arrayBuffer()) };
    }
    await pool.query("INSERT INTO yard_workspaces(id,name) VALUES ($1,'Map fixture'),($2,'Another Yard')", [yard, otherYard]);
    await pool.query("INSERT INTO yard_workspace_members(workspace_id,user_id,role) VALUES ($1,$3,'owner'),($1,$4,'member'),($1,$5,'admin'),($2,$3,'owner')", [yard, otherYard, owner, member, manager]);
    await pool.query("INSERT INTO yard_items(id,user_id,workspace_id,vendor,sku,description,unit_length) VALUES ($1,$3,$4,'Map fixture','MAP','Conduit',10),($2,$3,$5,'Map fixture','FOREIGN','Conduit',10)", [item, otherItem, owner, yard, otherYard]);
    const upload = { name: "yard.png", size: png.length, contentType: "image/png" };
    const reserve = (actor = owner, workspace: string | null = yard) => request("/yard/maps/image-upload", "POST", upload, actor, workspace);
    const configureImage = (objectPath: string, actor = owner, workspace: string | null = yard) => request("/yard/maps", "POST", { kind: "image", objectPath }, actor, workspace);
    function transfer(id: string, body: Buffer | ReadableStream, actor = owner, workspace = yard, mime = "image/png") {
      return fetch(`http://127.0.0.1:${port}/api/yard/maps/image-upload/${id}`, {
        method: "PUT", body: body instanceof Buffer ? new Uint8Array(body) : body,
        duplex: "half", signal: AbortSignal.timeout(5000),
        headers: { "Content-Type": mime, "x-test-actor": actor, "x-workspace-id": workspace },
      } as RequestInit);
    }
    const initial = await reserve(manager);
    assert.equal(initial.status, 200);
    const staging = initial.body.objectPath as string;
    const uploadId = initial.body.uploadId as string;
    assert.equal(staging, `/objects/yard-map-staging/${uploadId}`);
    assert.equal(initial.body.uploadURL, undefined);
    assert.equal((await request("/yard/maps/image-upload", "POST", { ...upload, size: 10 * 1024 * 1024 + 1 })).status, 400);
    assert.equal((await reserve(member)).status, 403);
    assert.equal((await request("/yard/maps", "GET", undefined, null)).status, 401);
    assert.equal((await request("/yard/maps", "GET", undefined, outsider)).status, 404);
    assert.equal((await configureImage(staging, owner)).status, 404);
    assert.equal((await configureImage(staging, manager)).status, 400);
    assert.equal((await request(`/storage${staging}`, "GET", undefined, manager)).status, 404);
    assert.equal((await transfer(uploadId, png, owner)).status, 404);
    assert.equal((await transfer(uploadId, png, manager, yard, "image/webp")).status, 400);
    assert.equal((await transfer(uploadId, Buffer.alloc(png.length + 1), manager)).status, 413);
    assert.equal((await transfer(uploadId, png.subarray(0, -1), manager)).status, 400);
    assert.equal(writeAttempts, 0);
    const chunked = (...chunks: Buffer[]) => Readable.toWeb(Readable.from(chunks)) as ReadableStream;
    assert.equal((await transfer(uploadId, chunked(png, Buffer.from("x")), manager)).status, 413);
    assert.ok(written <= png.length, "provider must not receive excess bytes");
    assert.equal(staged.has(staging), false, "over-limit transfer must not commit staging");
    assert.equal((await transfer(uploadId, chunked(png.subarray(0, -1)), manager)).status, 400);
    assert.equal(staged.has(staging), false, "short transfer must not commit staging");
    assert.equal((await transfer(uploadId, png, manager)).status, 204);
    assert.equal((await transfer(uploadId, Buffer.alloc(png.length), manager)).status, 409);
    assert.deepEqual(staged.get(staging), png);
    const image = await configureImage(staging, manager);
    assert.equal(image.status, 201);
    assert.equal((await configureImage(staging, manager)).status, 409);
    const imagePath = `/yard/maps/${image.body.id}/image`;
    const download = await request(imagePath, "GET", undefined, member);
    assert.equal(download.status, 200); assert.deepEqual(download.body, png);
    assert.equal(download.headers.get("cache-control"), "private, no-store");
    assert.equal((await request(imagePath, "GET", undefined, outsider)).status, 404);
    assert.equal((await request(imagePath, "GET", undefined, owner, otherYard)).status, 404);
    assert.equal((await request(imagePath, "GET", undefined, owner, null)).status, 404);
    const satConfig = { kind: "satellite", viewport: { lat: 41.2, lng: -87.2, zoom: 19 } };
    const satellite = await request("/yard/maps", "POST", satConfig);
    assert.equal(satellite.status, 201);
    assert.equal((await request("/yard/maps", "POST", satConfig, member)).status, 403);
    const privateView = await request("/yard/maps", "POST", satConfig, outsider, null);
    assert.equal(privateView.status, 201);
    assert.deepEqual((await request("/yard/maps", "GET", undefined, owner, null)).body.sources, []);
    assert.equal((await request("/yard/maps", "GET", undefined, outsider, null)).body.sources[0].id, privateView.body.id);
    const sessions = await Promise.all(["Map A", "Map B"].map(title => request("/yard/sessions", "POST", { title, countDate: "2026-11-19", countMethod: "primary_only" })));
    for (const session of sessions) assert.equal(session.status, 201);
    const sessionPaths = sessions.map(session => `/yard/sessions/${session.body.id}`);
    const coordinates = [{ kind: "image", x: 0.23, y: 0.68 }, { kind: "satellite", lat: 41.212345, lng: -87.23456 }];
    const kind = ["image", "satellite"];
    const sourceId = [image.body.id, satellite.body.id];
    const paths = sessionPaths.map(path => sourceId.map(id => `${path}/map-sources/${id}/pins`));
    const savedPins: string[][] = [];
    const data = (s: number, c: number) => ({ itemId: item, locationId: sessions[s].body.currentLocationId, coordinates: s === 0 ? coordinates[c] : c === 0 ? { kind: "image", x: 0.71, y: 0.19 } : { kind: "satellite", lat: 41.227, lng: -87.221 } });
    for (let s = 0; s < 2; s++) {
      savedPins[s] = [];
      for (let c = 0; c < 2; c++) {
        const result = await request(paths[s][c], "POST", data(s,c), member);
        assert.equal(result.status, 201); savedPins[s][c] = result.body.id;
        assert.deepEqual(result.body.coordinates, data(s,c).coordinates);
      }
    }
    for (let s = 0; s < 2; s++) {
      for (const c of [1,0,1,0]) {
        const view = await request(`${sessionPaths[s]}/maps/${kind[c]}`);
        assert.equal(view.status, 200);
        assert.deepEqual(view.body.pins.map((p: { id: string }) => p.id), [savedPins[s][c]]);
        assert.deepEqual(view.body.pins[0].coordinates, data(s,c).coordinates);
      }
      const detail = await request(sessionPaths[s]);
      assert.deepEqual(detail.body.mapPins.map((p: { id: string }) => p.id).sort(), savedPins[s].slice().sort());
    }
    assert.equal((await request(paths[0][0], "POST", { ...data(0,0), itemId: otherItem })).status, 404);
    assert.equal((await request(paths[0][0], "POST", { ...data(0,0), locationId: sessions[1].body.currentLocationId })).status, 404);
    assert.equal((await request(paths[0][0], "POST", { ...data(0,0), coordinates: coordinates[1] })).status, 400);
    assert.equal((await request(paths[0][0], "POST", { ...data(0,0), coordinates: { ...coordinates[0], lat: 1 } })).status, 400);
    assert.equal((await request(paths[0][0], "POST", data(0,0), owner, otherYard)).status, 404);
    assert.equal((await request(paths[0][1], "POST", data(0,1), owner, otherYard)).status, 404);
    assert.equal((await request(paths[0][1], "POST", { ...data(0,1), itemId: otherItem })).status, 404);
    assert.equal((await request(paths[0][1], "POST", { ...data(0,1), locationId: sessions[1].body.currentLocationId })).status, 404);
    assert.equal((await request(paths[0][1], "POST", { ...data(0,1), coordinates: { ...coordinates[1], lat: 86 } })).status, 400);
    assert.equal((await request(paths[0][1], "POST", { ...data(0,1), coordinates: { ...coordinates[1], photoId: "local-draft" } })).status, 400);
    assert.equal((await request(`${sessionPaths[0]}/maps/image`, "GET", undefined, owner, otherYard)).status, 404);
    assert.deepEqual((await request(sessionPaths[0], "GET", undefined, owner, otherYard)).body.mapPins, []);
    assert.equal((await request(`${paths[1][0]}/${savedPins[0][0]}`, "PATCH", coordinates[0])).status, 404);
    assert.equal((await request(`${paths[0][1]}/${savedPins[0][0]}`, "DELETE")).status, 404);
    const moved = { kind: "image", x: 0.44, y: 0.91 };
    assert.deepEqual((await request(`${paths[0][0]}/${savedPins[0][0]}`, "PATCH", moved)).body.coordinates, moved);
    assert.equal((await request(`${paths[1][0]}/${savedPins[1][0]}`, "DELETE")).status, 204);
    assert.deepEqual((await request(`${sessionPaths[1]}/maps/image`)).body.pins, []);
    assert.equal((await request(`/yard/items/${item}`, "DELETE")).status, 409);
    assert.equal((await request(sessionPaths[0], "PATCH", { title: "Map A", status: "completed" })).status, 200);
    assert.equal((await request(paths[0][0], "POST", data(0,0))).status, 409);
    assert.equal((await request(paths[0][1], "POST", data(0,1))).status, 409);
    assert.equal((await request(`${paths[0][0]}/${savedPins[0][0]}`, "PATCH", moved)).status, 409);
    assert.equal((await request(`${paths[0][0]}/${savedPins[0][0]}`, "DELETE")).status, 409);
    const second = await reserve(); assert.equal(second.status, 200);
    assert.equal((await transfer(second.body.uploadId, png)).status, 204);
    const abandoned = await reserve(); assert.equal(abandoned.status, 200);
    await pool.query("UPDATE yard_map_uploads SET expires_at = NOW() - INTERVAL '1 second' WHERE object_path = $1", [abandoned.body.objectPath]);
    assert.equal((await transfer(abandoned.body.uploadId, png)).status, 404);
    const toObjectName = (path: string) => `private/${path.slice("/objects/".length)}`;
    const orphan = `${prefix}${randomUUID()}`;
    for (const [name, stamp, generation] of [
      [toObjectName(abandoned.body.objectPath), old, "1"],
      [orphan, old, "2"],
      [toObjectName(second.body.objectPath), recent, "3"],
      [`private/yard-map-images/${randomUUID()}`, old, "4"],
      [`${prefix}nested/${randomUUID()}`, old, "5"],
    ] as const) {
      listing.push({
        name, metadata: { timeCreated: stamp, updated: stamp, generation },
        delete: async options => {
          assert.deepEqual(options, { ifGenerationMatch: generation, ignoreNotFound: true });
          deletions.push(name);
        },
      });
    }
    const sweep = await new ObjectStorageService().sweepYardMapStaging(new Date(Date.now() - 24 * 60 * 60_000));
    assert.deepEqual(sweep, { nextPageToken: "next-page", failed: 0 });
    assert.deepEqual(deletions, [toObjectName(abandoned.body.objectPath), orphan]);
    // Roll back the global cleaner in the fixture so other Yard data cannot
    // be changed by the test. Assert actual row visibility inside the transaction.
    const rollback = new Error("rollback cleanup fixture");
    await assert.rejects(db.transaction(async tx => {
      const removed = await deleteExpiredYardMapGrants(new Date(), tx);
      assert.ok(removed.some(({ path }) => path === abandoned.body.objectPath));
      assert.ok(!removed.some(({ path }) => path === second.body.objectPath));
      throw rollback;
    }), error => error === rollback);
    const replacement = await configureImage(second.body.objectPath);
    assert.equal(replacement.status, 201);
    assert.notEqual(replacement.body.id, image.body.id);
    assert.equal((await request("/yard/maps")).body.sources.find((s: {kind: string}) => s.kind === "image").id, replacement.body.id);
    const history = (await request(`${sessionPaths[0]}/maps/image`)).body;
    assert.equal(history.source.id, image.body.id); assert.equal(history.readOnly, true); assert.deepEqual(history.pins[0].coordinates, moved);
    assert.equal((await request(imagePath, "GET", undefined, member)).status, 200);
    await pool.query("DELETE FROM yard_workspace_members WHERE workspace_id=$1 AND user_id=$2", [yard, member]);
    assert.equal((await request(paths[1][1], "POST", data(1,1), member)).status, 404);
    assert.equal((await request(imagePath, "GET", undefined, member)).status, 404);
  } finally {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    await pool.query("DELETE FROM yard_map_sources WHERE workspace_id IS NULL AND user_id = $1", [outsider]);
    await pool.query("DELETE FROM yard_workspaces WHERE id IN ($1,$2)", [yard, otherYard]);
  }
});
