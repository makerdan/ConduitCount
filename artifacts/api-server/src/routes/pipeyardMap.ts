import { and, eq, gt, isNull, or, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type { IRouter, Request, Response } from "express";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { processCheckpoint } from "../lib/process-trace";
import {
  ConfigureYardMapBody, ConfigureYardMapResponse, CreateSessionMapPinBody,
  CreateSessionMapPinParams, CreateSessionMapPinResponse, DeleteSessionMapPinParams,
  GetSessionMapParams, GetSessionMapResponse, GetYardMapImageParams, GetYardMapsResponse,
  MoveSessionMapPinBody, MoveSessionMapPinParams, MoveSessionMapPinResponse,
  RequestYardMapUploadBody, RequestYardMapUploadResponse, UploadYardMapImageParams,
} from "@workspace/api-zod";
import {
  countLocationsTable, countSessionsTable, db, sessionMapSourcesTable, yardItemsTable,
  yardMapPinsTable, yardMapSourcesTable, yardMapUploadsTable, yardWorkspaceMembersTable,
  type YardMapKind,
} from "@workspace/db";
import { ObjectNotFoundError, ObjectStorageService } from "../lib/objectStorage";
import { streamYardMapUpload, YardMapUploadError, yardMapGrantMs, yardMapStagingDir, yardMapStagingPath } from "../lib/yardMapStaging";

export type DataScope = { userId: string; workspaceId: string | null };
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Source = typeof yardMapSourcesTable.$inferSelect;
type ScopeResolver = (req: Request, res: Response) => Promise<DataScope | null>;
const sources = yardMapSourcesTable, pins = yardMapPinsTable, bindings = sessionMapSourcesTable, uploads = yardMapUploadsTable;
const maxConcurrentTransfers = 4;

function inYard(scope: DataScope, table: typeof sources | typeof uploads | typeof countSessionsTable | typeof yardItemsTable) {
  return scope.workspaceId ? eq(table.workspaceId, scope.workspaceId) : and(isNull(table.workspaceId), eq(table.userId, scope.userId));
}
function publicSource({ id, kind, viewport }: Source) { return { id, kind, viewport }; }
function reply(res: Response, status: number, error: string) { res.status(status).json({ error }); }

async function workspaceRole(scope: DataScope, conn: Pick<Tx, "select"> = db) {
  if (!scope.workspaceId) return null;
  const [member] = await conn.select({ role: yardWorkspaceMembersTable.role }).from(yardWorkspaceMembersTable)
    .where(and(eq(yardWorkspaceMembersTable.workspaceId, scope.workspaceId), eq(yardWorkspaceMembersTable.userId, scope.userId))).for("share");
  return member?.role;
}
async function canManage(scope: DataScope, conn: Pick<Tx, "select"> = db) {
  if (!scope.workspaceId) return true;
  const role = await workspaceRole(scope, conn);
  return role === "owner" || role === "admin";
}
function lockYard(tx: Tx, scope: DataScope) {
  const key = scope.workspaceId ? `shared:${scope.workspaceId}` : `private:${scope.userId}`;
  return tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`yard-map:${key}`}, 0))`);
}

async function sessionSource(conn: Pick<Tx, "select">, scope: DataScope, sessionId: string, kind: YardMapKind, allowDefault = true) {
  // Look up the binding and active fallback in one statement, so replacement
  // or a first pin save can't mix rows from different snapshots.
  const [row] = await conn.select({ source: sources }).from(sources)
    .leftJoin(bindings, and(eq(bindings.sourceId, sources.id), eq(bindings.sessionId, sessionId), eq(bindings.kind, kind)))
    .where(and(inYard(scope, sources), eq(sources.kind, kind), (allowDefault ? or(eq(sources.active, true), eq(bindings.sessionId, sessionId)) : eq(bindings.sessionId, sessionId))))
    .orderBy(sql`${bindings.sessionId} is not null desc`).limit(1);
  return row?.source;
}

export async function listScopedSessionMapPins(scope: DataScope, sessionId: string, sourceId?: string) {
  return db.select({ pin: pins }).from(pins)
    .innerJoin(sources, eq(sources.id, pins.sourceId))
    .innerJoin(yardItemsTable, eq(yardItemsTable.id, pins.itemId))
    .innerJoin(bindings, and(eq(bindings.sessionId, pins.sessionId), eq(bindings.sourceId, pins.sourceId)))
    .leftJoin(countLocationsTable, and(eq(countLocationsTable.id, pins.locationId), eq(countLocationsTable.sessionId, sessionId)))
    .where(and(eq(pins.sessionId, sessionId), sourceId ? eq(pins.sourceId, sourceId) : undefined,
      inYard(scope, sources), inYard(scope, yardItemsTable), or(isNull(pins.locationId), eq(countLocationsTable.sessionId, sessionId))))
    .orderBy(pins.id).then(rows => rows.map(({ pin }) => pin));
}

export async function freezeSessionMapSources(tx: Tx, scope: DataScope, sessionId: string) {
  const current = await tx.select({ sourceId: sources.id, kind: sources.kind }).from(sources)
    .where(and(inYard(scope, sources), eq(sources.active, true)));
  if (current.length) await tx.insert(bindings).values(current.map(source => ({ ...source, sessionId }))).onConflictDoNothing();
}

export function registerYardMapRoutes(router: IRouter, requireScope: ScopeResolver, storage = new ObjectStorageService()) {
  const transfers = new Set<string>();
  async function mapScope(req: Request, res: Response, manage = false) {
    res.setHeader("Cache-Control", "private, no-store");
    if (req.query.userId !== undefined) { reply(res, 400, "Select a Yard, not a target account"); return null; }
    const scope = await requireScope(req, res);
    if (scope && manage && !(await canManage(scope))) { reply(res, 403, "Only Yard owners and managers can configure maps"); return null; }
    return scope;
  }

  router.get("/yard/maps", async (req, res) => {
    const scope = await mapScope(req, res);
    if (!scope) return;
    const rows = await db.select().from(sources).where(and(inYard(scope, sources), eq(sources.active, true)));
    res.json(GetYardMapsResponse.parse({ sources: rows.map(publicSource) }));
  });

  router.post("/yard/maps/image-upload", async (req, res) => {
    const scope = await mapScope(req, res, true);
    if (!scope) return;
    const input = RequestYardMapUploadBody.safeParse(req.body);
    if (!input.success) { reply(res, 400, "Choose a JPG, PNG, or WebP image up to 10 MB"); return; }
    processCheckpoint(req, "validated");
    processCheckpoint(req, "persistence-start");
    const result = await db.transaction(async tx => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`yard-map-upload:${scope.userId}`}, 0))`);
      if (!(await canManage(scope, tx))) return { status: 403, error: "Only Yard owners and managers can upload maps" };
      const now = new Date();
      const pending = await tx.select({ path: uploads.objectPath }).from(uploads)
        .where(and(eq(uploads.userId, scope.userId), gt(uploads.expiresAt, now))).limit(5);
      if (pending.length >= 5) return { status: 429, error: "Too many recent map uploads. Wait a few minutes before trying again." };
      const uploadId = randomUUID();
      const objectPath = `/objects/${yardMapStagingDir}/${uploadId}`;
      await tx.insert(uploads).values({ ...scope, objectPath, size: input.data.size, contentType: input.data.contentType,
        expiresAt: new Date(now.getTime() + yardMapGrantMs) });
      return { data: { uploadId, objectPath } };
    });
    if (!result.data) { reply(res, result.status!, result.error!); return; }
    processCheckpoint(req, "persistence-finished");
    res.json(RequestYardMapUploadResponse.parse(result.data));
  });

  router.put("/yard/maps/image-upload/:uploadId", async (req, res): Promise<void> => {
    const scope = await mapScope(req, res, true);
    if (!scope) return;
    const params = UploadYardMapImageParams.safeParse(req.params);
    if (!params.success) { reply(res, 404, "Map upload not found or expired"); return; }
    const path = `/objects/${yardMapStagingDir}/${params.data.uploadId}`;
    const [grant] = await db.select().from(uploads).where(and(eq(uploads.objectPath, path),
      eq(uploads.userId, scope.userId), inYard(scope, uploads), gt(uploads.expiresAt, new Date())));
    if (!grant) { reply(res, 404, "Map upload not found or expired"); return; }
    if (grant.consumed) { reply(res, 409, "Map upload was already used"); return; }
    if (transfers.has(path)) { reply(res, 409, "Map upload is already in progress"); return; }
    if (transfers.size >= maxConcurrentTransfers) {
      res.setHeader("Retry-After", "10");
      reply(res, 429, "Too many uploads in progress. Try again shortly.");
      return;
    }
    transfers.add(path);
    try {
      processCheckpoint(req, "persistence-start");
      await streamYardMapUpload(req, res, grant.size, grant.contentType, grant.expiresAt,
        (body, signal) => storage.writeYardMapStaging(path, body, grant.contentType, signal));
      processCheckpoint(req, "persistence-finished");
      res.sendStatus(204);
    } catch (error) {
      if (res.destroyed) return;
      if (error instanceof YardMapUploadError) { reply(res, error.status, error.message); return; }
      if ((error as { code?: number }).code === 412) { reply(res, 409, "Map upload was already staged"); return; }
      req.log?.warn({ code: (error as { code?: number }).code }, "Unable to stage Yard map");
      reply(res, 503, "The image could not be uploaded. Try again.");
    } finally {
      transfers.delete(path);
    }
  });

  router.post("/yard/maps", async (req, res) => {
    const scope = await mapScope(req, res, true);
    if (!scope) return;
    const input = ConfigureYardMapBody.safeParse(req.body);
    if (!input.success) { reply(res, 400, "Enter valid map settings"); return; }
    processCheckpoint(req, "validated");
    const config = input.data;
    let publishedPath: string | null = null;
    let staging: typeof uploads.$inferSelect | undefined;
    if (config.kind === "image") {
      if (!yardMapStagingPath.test(config.objectPath)) { reply(res, 400, "Upload a new site map first"); return; }
      [staging] = await db.select().from(uploads).where(and(eq(uploads.objectPath, config.objectPath),
        eq(uploads.userId, scope.userId), inYard(scope, uploads), gt(uploads.expiresAt, new Date())));
      if (!staging) { reply(res, 404, "Map upload not found or expired"); return; }
      if (staging.consumed) { reply(res, 409, "Map upload was already used"); return; }
      publishedPath = await storage.finalizeYardMapImage(staging.objectPath, staging.size, staging.contentType);
      if (!publishedPath) { reply(res, 400, "The upload is missing or does not match the selected image"); return; }
    }
    let committed = false;
    try {
      processCheckpoint(req, "persistence-start");
      const result = await db.transaction(async tx => {
        await lockYard(tx, scope);
        if (!(await canManage(scope, tx))) return { status: 403, error: "Only Yard owners and managers can configure maps" };
        if (staging) {
          // Consume this grant once. Keep its quota entry until it expires by
          // marking it consumed separately from the durable approved copy.
          const [used] = await tx.update(uploads).set({ consumed: true }).where(and(
            eq(uploads.objectPath, staging.objectPath), eq(uploads.consumed, false),
            gt(uploads.expiresAt, new Date()),
          )).returning({ path: uploads.objectPath });
          if (!used) return { status: 409, error: "Map upload was already used or expired" };
        }
        await tx.update(sources).set({ active: false }).where(and(inYard(scope, sources), eq(sources.kind, config.kind), eq(sources.active, true)));
        const [saved] = await tx.insert(sources).values({ ...scope, kind: config.kind, objectPath: publishedPath,
          contentType: staging?.contentType ?? null, viewport: config.kind === "satellite" ? config.viewport : null }).returning();
        return { source: saved };
      });
      if (!result.source) { reply(res, result.status!, result.error!); return; }
      committed = true;
      processCheckpoint(req, "persistence-finished");
      res.status(201).json(ConfigureYardMapResponse.parse(publicSource(result.source)));
    } finally {
      if (publishedPath && !committed) await storage.deleteObjectEntity(publishedPath).catch(error => req.log?.warn({ err: error }, "Unable to remove uncommitted Yard map image"));
    }
  });

  router.get("/yard/maps/:sourceId/image", async (req, res) => {
    const scope = await mapScope(req, res);
    if (!scope) return;
    const params = GetYardMapImageParams.safeParse(req.params);
    if (!params.success) { reply(res, 400, "Invalid map source"); return; }
    const [source] = await db.select().from(sources).where(and(eq(sources.id, params.data.sourceId), inYard(scope, sources), eq(sources.kind, "image")));
    if (!source?.objectPath || !source.contentType) { reply(res, 404, "Image not found in this Yard"); return; }
    try {
      const file = await storage.getObjectEntityFile(source.objectPath);
      const download = await storage.downloadObject(file, 0);
      res.setHeader("Content-Type", source.contentType);
      res.setHeader("X-Content-Type-Options", "nosniff");
      const length = download.headers.get("Content-Length");
      if (length) res.setHeader("Content-Length", length);
      if (!download.body) { res.end(); return; }
      await pipeline(Readable.fromWeb(download.body as import("node:stream/web").ReadableStream), res);
    } catch (error) {
      if (error instanceof ObjectNotFoundError) { reply(res, 404, "Image not found in this Yard"); return; }
      throw error;
    }
  });

  router.get("/yard/sessions/:sessionId/maps/:kind", async (req, res) => {
    const scope = await mapScope(req, res);
    if (!scope) return;
    const params = GetSessionMapParams.safeParse(req.params);
    if (!params.success) { reply(res, 400, "Invalid session or source"); return; }
    const { sessionId, kind } = params.data;
    const [session] = await db.select({ status: countSessionsTable.status }).from(countSessionsTable)
      .where(and(eq(countSessionsTable.id, sessionId), inYard(scope, countSessionsTable)));
    if (!session) { reply(res, 404, "Session not found in this Yard"); return; }
    const source = await sessionSource(db, scope, sessionId, kind, session.status === "in_progress");
    res.json(GetSessionMapResponse.parse({ source: source ? publicSource(source) : null,
      pins: source ? await listScopedSessionMapPins(scope, sessionId, source.id) : [], readOnly: session.status !== "in_progress" }));
  });

  const path = "/yard/sessions/:sessionId/map-sources/:sourceId/pins";
  for (const method of ["post", "patch", "delete"] as const) router[method](method === "post" ? path : `${path}/:pinId`, async (req, res) => {
    const scope = await mapScope(req, res);
    if (!scope) return;
    const create = method === "post" ? CreateSessionMapPinBody.safeParse(req.body) : null;
    const move = method === "patch" ? MoveSessionMapPinBody.safeParse(req.body) : null;
    const params = (method === "post" ? CreateSessionMapPinParams : method === "patch" ? MoveSessionMapPinParams : DeleteSessionMapPinParams).safeParse(req.params);
    if (!params.success || create?.success === false || move?.success === false) { reply(res, 400, "Invalid map pin or coordinates"); return; }
    processCheckpoint(req, "validated");
    const { sessionId, sourceId } = params.data;
    const pinId = "pinId" in params.data && typeof params.data.pinId === "string" ? params.data.pinId : undefined;
    processCheckpoint(req, "persistence-start");
    const result = await db.transaction(async tx => {
      const [session] = await tx.select({ status: countSessionsTable.status }).from(countSessionsTable)
        .where(and(eq(countSessionsTable.id, sessionId), inYard(scope, countSessionsTable))).for("update");
      if (!session) return { status: 404, error: "Session not found in this Yard" };
      if (session.status !== "in_progress") return { status: 409, error: "Completed count sessions are read-only" };
      await lockYard(tx, scope);
      if (scope.workspaceId && !(await workspaceRole(scope, tx))) return { status: 404, error: "Yard not found" };
      const [selected] = await tx.select().from(sources).where(and(eq(sources.id, sourceId), inYard(scope, sources)));
      if (!selected) return { status: 404, error: "Map source not found in this Yard" };
      const current = await sessionSource(tx, scope, sessionId, selected.kind);
      if (current?.id !== sourceId) return { status: 409, error: "The map source changed. Reload the map to continue." };
      const coords = create?.data.coordinates ?? move?.data;
      const raw = create ? req.body.coordinates : req.body;
      if (coords && (coords.kind !== selected.kind || Object.keys(raw).some(key => !Object.hasOwn(coords, key)))) {
        return { status: 400, error: "Coordinates do not match this map source" };
      }
      if (create?.success) {
        const { itemId, locationId, coordinates } = create.data;
        const [item] = await tx.select({ id: yardItemsTable.id }).from(yardItemsTable)
          .where(and(eq(yardItemsTable.id, itemId), inYard(scope, yardItemsTable))).for("update");
        if (!item) return { status: 404, error: "Material not found in this Yard" };
        const [location] = await tx.select({ id: countLocationsTable.id }).from(countLocationsTable)
          .where(and(eq(countLocationsTable.sessionId, sessionId), locationId ? eq(countLocationsTable.id, locationId) : eq(countLocationsTable.kind, "primary"))).limit(1);
        if (locationId ? !location : !!location) return { status: 404, error: "Select a location in this session" };
        await tx.insert(bindings).values({ sessionId, sourceId, kind: selected.kind }).onConflictDoNothing();
        const [pin] = await tx.insert(pins).values({ sessionId, sourceId, itemId, locationId, coordinates }).returning();
        return { status: 201, pin };
      }
      if (!pinId) return { status: 400, error: "Invalid pin ID" };
      const match = and(eq(pins.id, pinId), eq(pins.sessionId, sessionId), eq(pins.sourceId, sourceId));
      const [pin] = move?.success
        ? await tx.update(pins).set({ coordinates: move.data }).where(match).returning()
        : await tx.delete(pins).where(match).returning();
      return pin ? { status: move ? 200 : 204, pin } : { status: 404, error: "Pin not found on this session map" };
    });
    if (!result.pin) { reply(res, result.status, result.error!); return; }
    processCheckpoint(req, "persistence-finished");
    if (result.status === 204) { res.sendStatus(204); return; }
    res.status(result.status).json((method === "post" ? CreateSessionMapPinResponse : MoveSessionMapPinResponse).parse(result.pin));
  });
}
