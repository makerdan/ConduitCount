import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import test from "node:test";

const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a9SgAAAAASUVORK5CYII=", "base64");

test("protected map versions and pin coordinates stay within the selected Yard, session and source", { timeout: 60_000 }, async t => {
  const [{ default: express }, { default: router }, { default: storageRouter }, { pool }, { ObjectStorageService }] = await Promise.all([
    import("express"), import("./pipeyard"), import("./storage"), import("@workspace/db"), import("../lib/objectStorage"),
  ]);
  const owner = `map-owner-${randomUUID()}`, member = `map-member-${randomUUID()}`, manager = `map-manager-${randomUUID()}`, outsider = `map-other-${randomUUID()}`;
  const yard = randomUUID(), otherYard = randomUUID(), item = randomUUID(), otherItem = randomUUID();
  const staged = new Set<string>(), saved = new Set<string>();
  t.mock.method(ObjectStorageService.prototype, "getObjectEntityUploadURL", async (purpose?: string) => {
    assert.equal(purpose, "yard-map"); return `https://storage.example/yard-map-staging/${randomUUID()}`;
  });
  t.mock.method(ObjectStorageService.prototype, "normalizeObjectEntityPath", (url: string) => `/objects${new URL(url).pathname}`);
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
    const initial = await reserve(manager);
    assert.equal(initial.status, 200);
    const staging = initial.body.objectPath as string;
    assert.equal((await reserve(member)).status, 403);
    assert.equal((await request("/yard/maps", "GET", undefined, null)).status, 401);
    assert.equal((await request("/yard/maps", "GET", undefined, outsider)).status, 404);
    assert.equal((await configureImage(staging, owner)).status, 404);
    assert.equal((await configureImage(staging, manager)).status, 400);
    assert.equal((await request(`/storage${staging}`, "GET", undefined, manager)).status, 404);
    staged.add(staging);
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
    assert.equal((await request(`${paths[0][0]}/${savedPins[0][0]}`, "PATCH", moved)).status, 409);
    assert.equal((await request(`${paths[0][0]}/${savedPins[0][0]}`, "DELETE")).status, 409);
    const second = await reserve(); assert.equal(second.status, 200);
    staged.add(second.body.objectPath);
    const replacement = await configureImage(second.body.objectPath);
    assert.equal(replacement.status, 201);
    assert.notEqual(replacement.body.id, image.body.id);
    assert.equal((await request("/yard/maps")).body.sources.find((s: {kind: string}) => s.kind === "image").id, replacement.body.id);
    const history = (await request(`${sessionPaths[0]}/maps/image`)).body;
    assert.equal(history.source.id, image.body.id); assert.equal(history.readOnly, true); assert.deepEqual(history.pins[0].coordinates, moved);
    assert.equal((await request(imagePath, "GET", undefined, member)).status, 200);
    await pool.query("DELETE FROM yard_workspace_members WHERE workspace_id=$1 AND user_id=$2", [yard, member]);
    assert.equal((await request(imagePath, "GET", undefined, member)).status, 404);
  } finally {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    await pool.query("DELETE FROM yard_map_sources WHERE workspace_id IS NULL AND user_id = $1", [outsider]);
    await pool.query("DELETE FROM yard_workspaces WHERE id IN ($1,$2)", [yard, otherYard]);
  }
});
