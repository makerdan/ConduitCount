import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import type { TestContext } from "node:test";
import { Bucket, File } from "@google-cloud/storage";
import type { Express } from "express";
import { ObjectStorageService } from "../../lib/objectStorage";

type Stored = { bytes: Buffer; generation: string; contentType: string };
const notFound = () => Object.assign(new Error("Fixture object not found"), { code: 404 });

export function installPhotoSetStorage(t: TestContext, app: Express, origin: () => string) {
  const bucket = "isolated-photo-fixture";
  const objects = new Map<string, Stored>();
  const grants = new Map<string, string>();
  let generation = 9007199254740993n;
  let loseAcknowledgement = false;
  let beforeCopy: (() => void) | undefined;
  const originalFetch = globalThis.fetch;
  t.mock.method(ObjectStorageService.prototype, "getPrivateObjectDir", () => `/${bucket}/private`);
  t.mock.method(globalThis, "fetch", async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    if (typeof input === "string" && input.startsWith(`https://storage.googleapis.com/${bucket}/`)) {
      return originalFetch(`${origin()}/fixture-photo-put/${new URL(input).searchParams.get("fixture")}`, init);
    }
    if (input !== "http://127.0.0.1:1106/object-storage/signed-object-url") return originalFetch(input, init);
    const grant = JSON.parse(String(init?.body));
    assert.equal(grant.bucket_name, bucket);
    assert.equal(grant.method, "PUT");
    assert.match(grant.object_name, /^private\/(?:photo-set-staging|uploads)\/[a-f0-9-]+$/);
    const token = randomUUID();
    grants.set(token, grant.object_name);
    return Response.json({
      signed_url: grant.object_name.startsWith("private/uploads/")
        ? `https://storage.googleapis.com/${bucket}/${grant.object_name}?fixture=${token}`
        : `${origin()}/fixture-photo-put/${token}`,
    });
  });
  app.put("/fixture-photo-put/:token", async (req, res) => {
    const name = grants.get(req.params.token);
    if (!name) { res.sendStatus(403); return; }
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk);
    const bytes = Buffer.concat(chunks);
    objects.set(name, { bytes, generation: String(generation++), contentType: req.get("content-type")! });
    if (loseAcknowledgement) {
      loseAcknowledgement = false;
      res.destroy();
    } else res.sendStatus(200);
  });
  const get = (file: File) => {
    assert.equal(file.bucket.name, bucket);
    const stored = objects.get(file.name);
    if (!stored || (file.generation !== undefined && String(file.generation) !== stored.generation)) throw notFound();
    return stored;
  };
  t.mock.method(File.prototype, "exists", async function (this: File) {
    assert.equal(this.bucket.name, bucket);
    return [objects.has(this.name)];
  });
  t.mock.method(File.prototype, "getMetadata", async function (this: File) {
    const { bytes, generation, contentType } = get(this);
    return [{ size: String(bytes.length), contentType, generation, metageneration: "1",
      timeCreated: "2020-01-01T00:00:00Z", updated: "2020-01-01T00:00:00Z" }];
  });
  t.mock.method(File.prototype, "download", async function (this: File, options: { start: number; end: number }) {
    return [get(this).bytes.subarray(options.start, options.end + 1)];
  });
  t.mock.method(File.prototype, "createReadStream", function (this: File) {
    return Readable.from([get(this).bytes]);
  });
  t.mock.method(File.prototype, "copy", async function (this: File, destination: File) {
    assert.equal(destination.bucket.name, bucket);
    objects.set(destination.name, { ...get(this), generation: String(generation++) });
    return [destination];
  });
  t.mock.method(File.prototype, "delete", async function (this: File) {
    assert.equal(this.bucket.name, bucket);
    const stored = objects.get(this.name);
    if (stored && this.instancePreconditionOpts?.ifGenerationMatch !== stored.generation) {
      throw Object.assign(new Error("Fixture generation mismatch"), { code: 412 });
    }
    objects.delete(this.name);
  });
  t.mock.method(Bucket.prototype, "request", function (this: Bucket, request: {
    method: string; uri: string; qs: { sourceGeneration: string; ifGenerationMatch: number };
  }, callback: (error: Error | null) => void) {
    assert.equal(this.name, bucket);
    assert.equal(request.method, "POST");
    const parts = /^\/o\/([^/]+)\/copyTo\/b\/([^/]+)\/o\/([^/]+)$/.exec(request.uri);
    assert.ok(parts);
    assert.equal(decodeURIComponent(parts[2]!), bucket);
    const hook = beforeCopy;
    beforeCopy = undefined;
    hook?.();
    const source = objects.get(decodeURIComponent(parts[1]!));
    if (!source || request.qs.sourceGeneration !== source.generation) return callback(notFound());
    const destination = decodeURIComponent(parts[3]!);
    if (request.qs.ifGenerationMatch === 0 && objects.has(destination)) {
      return callback(Object.assign(new Error("Fixture destination already exists"), { code: 412 }));
    }
    objects.set(destination, { ...source, generation: String(generation++) });
    callback(null);
  });
  return {
    loseNextPutAcknowledgement() { loseAcknowledgement = true; },
    removeSavedPhoto(path: string) { objects.delete(path.replace("/objects/", "private/")); },
    beforeNextCopy(hook: () => void) { beforeCopy = hook; },
    overwrite(path: string, bytes: Buffer, contentType = "image/png") {
      objects.set(path.replace("/objects/", "private/"), { bytes, contentType, generation: String(generation++) });
    },
  };
}

export function fixturePhoto(fill: number): Buffer {
  const bytes = Buffer.alloc(1200, fill);
  Buffer.from("89504e470d0a1a0a", "hex").copy(bytes);
  return bytes;
}
