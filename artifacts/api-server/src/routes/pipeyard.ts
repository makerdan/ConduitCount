import { clerkClient, getAuth } from "@clerk/express";
import { randomUUID } from "node:crypto";
import {
  and,
  asc,
  desc,
  eq,
  getTableColumns,
  getTableName,
  inArray,
  isNull,
  sql,
  or,
} from "drizzle-orm";
import { Router, type IRouter, type Request, type Response } from "express";
import {
  CreateCountSessionBody,
  CreateYardShelfBody,
  UpdateYardShelfBody,
  UpdateYardShelfParams,
  ResolveYardBarcodeBody,
  SelectCountShelfBody,
  SelectCountShelfParams,
  SelectCountShelfResponse,
  ListYardShelvesResponse,
  CreateYardShelfResponse,
  UpdateYardShelfResponse,
  ResolveYardBarcodeResponse,
  CreateCountSessionResponse,
  CreateYardItemBody,
  CreateYardItemResponse,
  DeleteLocationCountLineForAccountParams,
  DeleteYardItemForAccountParams,
  GetCountSessionForAccountParams,
  GetCountSessionForAccountResponse,
  ListCountSessionsResponse,
  ListSuppliedCatalogResponse,
  ListYardItemsResponse,
  SaveCountLineForAccountBody,
  SaveCountLineForAccountParams,
  SaveCountLineForAccountResponse,
  SaveLocationCountLineForAccountParams,
  SaveLocationCountLineForAccountResponse,
  UpdateCountSessionForAccountBody,
  UpdateCountSessionForAccountParams,
  UpdateCountSessionForAccountResponse,
  UpdateYardItemForAccountBody,
  UpdateYardItemForAccountParams,
  UpdateYardItemForAccountResponse,
  GetYardSummaryResponse,
  ImportSuppliedCatalogResponse,
  ListYardWorkspacesResponse,
  CreateYardWorkspaceBody,
  CreateYardWorkspaceResponse,
  SavePersonalYardNameBody,
  GetPersonalSettingsResponse,
  SavePersonalSettingsBody,
  SavePersonalSettingsResponse,
  RenameYardWorkspaceBody,
  ListYardWorkspaceMembersResponse,
  GetYardWorkspacePrivateCopyParams,
  GetYardWorkspacePrivateCopyResponse,
  CopyYardWorkspacePrivateDataParams,
  CopyYardWorkspacePrivateDataResponse,
  CreateYardWorkspaceInvitationBody,
  CreateYardWorkspaceInvitationResponse,
  ListYardWorkspaceInvitationsResponse,
  ListMyYardWorkspaceInvitationsResponse,
  AcceptYardWorkspaceInvitationBody,
  AcceptYardWorkspaceInvitationResponse,
  RevokeYardWorkspaceInvitationParams,
  ListCountPhotoSetsParams,
  ListCountPhotoSetsResponse,
  CreateCountPhotoSetParams,
  CreateCountPhotoSetBody,
  CreateCountPhotoSetResponse,
  UpdateCountPhotoSetParams,
  UpdateCountPhotoSetBody,
  UpdateCountPhotoSetResponse,
  DeleteCountPhotoSetParams,
  ApplyCountPhotoSetParams,
  ApplyCountPhotoSetBody,
  ApplyCountPhotoSetResponse,
} from "@workspace/api-zod";
import {
  countLinesTable,
  countLocationsTable,
  countLocationLinesTable,
  countSessionsTable,
  db,
  imageUploadsTable,
  yardItemsTable,
  yardMapPinsTable,
  yardShelvesTable,
  yardWorkspacesTable,
  yardPersonalPreferencesTable,
  yardWorkspaceMembersTable,
  yardWorkspacePrivateImportsTable,
  yardWorkspaceInvitationsTable,
  type CountLine,
  countPhotoSetsTable,
} from "@workspace/db";
import {
  importSuppliedCatalogForUser,
  listSuppliedCatalog,
} from "../data/suppliedCatalog";
import { seedAdminCatalogDefaultsOnOwnCatalog } from "./pipeyardAdminDefaults";
import {
  calculateCountLineTotals,
  calculateCountSessionTotals,
  type CountLineValues,
} from "./pipeyardCountTotals";
import { createCatalogImportEndpoint } from "./catalogImportEndpoint";
import { getCountSessionTitle } from "./countSessionTitle";
import {
  authorizePipeyardOwner,
  getPipeyardAccount,
  isPipeyardAdministrator,
  requirePipeyardAdministrator,
  resolvePipeyardUserId,
  searchPipeyardAccounts,
} from "../lib/pipeyardAdmin";
import { ObjectStorageService } from "../lib/objectStorage";
import { processCheckpoint } from "../lib/process-trace";
import { countEntryPhotosMatchScope } from "../lib/countEntryAttachments";
import {
  findPrivateCatalogConflicts,
  remapPrivateCountLineReferences,
  remapPrivatePhotoPaths,
  uniquePrivatePhotoPaths,
} from "../lib/pipeyardPrivateCopy";
import {
  getVerifiedInvitationEmails,
  hasVerifiedInvitationEmail,
  normalizeInvitationEmail,
} from "../lib/pipeyardInvitations";
import { canWriteLegacyPrimaryLine, planCountAreaUpdate } from "./pipeyardAreaUpdate";
import { internalBarcode, parseInternalBarcode } from "./pipeyardBarcodes";

import {
  calculatePhotoPinApplyPlan,
  countPhotoSetPhotosMatchScope,
  sumPhotoPinTotals,
} from "../lib/countPhotoSets";

import { freezeSessionMapSources, listScopedSessionMapPins, registerYardMapRoutes, type DataScope } from "./pipeyardMap";

import { isPhotoSetImagePath } from "../lib/photoSetPaths";
import { registerCatalogLayoutRoutes } from "./catalogLayout";
import { registerCatalogGroupPreferenceRoutes } from "./catalogGroupPreferences";

const router: IRouter = Router();
const objectStorageService = new ObjectStorageService();
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

// This changes even when two writes have the same application timestamp or
// leave identical quantities. The timestamp also distinguishes xid wraparound.
function countRevision(table: typeof countLinesTable | typeof countLocationLinesTable | typeof countPhotoSetsTable) {
  return sql<string>`${sql.identifier(getTableName(table))}.xmin::text || ':' || extract(epoch from ${table.updatedAt})::text`;
}

function matchesCountRevision(req: Request, res: Response, scope: DataScope, revision?: string): boolean {
  const expected = req.get("if-match");
  if (expected === undefined && !scope.workspaceId) return true; // Older private/admin callers.
  if (expected === `"${revision ?? "absent"}"`) return true;
  res.status(409).json({ code: "count_conflict", error: "Saved values changed or were not reviewed. Refresh and review before trying again." });
  return false;
}

function matchesSelectedYard(req: Request, res: Response, workspaceId: string | null) {
  // Account/history readers may open an authorized record from another Yard;
  // the live editor opts into an exact Yard match and must never do that.
  if (req.get("x-count-scope") !== "selected") return true;
  const selected = req.get("x-workspace-id");
  if ((selected || null) === workspaceId) return true;
  res.status(404).json({ error: "Count session not found in the selected Yard" });
  return false;
}

function currentUserId(req: Request) {
  return getAuth(req).userId ?? null;
}

function requireUserId(req: Request, res: Response): string | null {
  const userId = currentUserId(req);
  if (!userId) res.status(401).json({ error: "Unauthorized" });
  else processCheckpoint(req, "authorized");
  return userId;
}

async function requireScope(req: Request, res: Response): Promise<DataScope | null> {
  const userId = currentUserId(req);
  if (!userId) {
    res.status(401).json({ error: "Unauthorized" });
    return null;
  }
  if (req.query.userId !== undefined) {
    const targetUserId = await resolvePipeyardUserId(req, res);
    if (targetUserId) processCheckpoint(req, "authorized");
    return targetUserId ? { userId: targetUserId, workspaceId: null } : null;
  }
  const queryWorkspaceId = typeof req.query.workspaceId === "string"
    ? req.query.workspaceId
    : null;
  const workspaceId = req.get("x-workspace-id") ?? queryWorkspaceId;
  if (!workspaceId) {
    processCheckpoint(req, "authorized");
    return { userId, workspaceId: null };
  }
  if (!UUID_PATTERN.test(workspaceId)) {
    res.status(404).json({ error: "Yard not found" });
    return null;
  }
  const [membership] = await db
    .select({ workspaceId: yardWorkspaceMembersTable.workspaceId })
    .from(yardWorkspaceMembersTable)
    .where(
      and(
        eq(yardWorkspaceMembersTable.workspaceId, workspaceId),
        eq(yardWorkspaceMembersTable.userId, userId),
      ),
    )
    .limit(1);
  if (!membership) {
    res.status(404).json({ error: "Yard not found" });
    return null;
  }
  processCheckpoint(req, "authorized");
  return { userId, workspaceId };
}

async function savePersonalNameInOrder(userId: string, name: string): Promise<void> {
  // Admit saves at the shared database, before writing (including the first
  // preference, when there is no row to lock yet). PostgreSQL queues contenders
  // for this user across API processes. Use the same transaction connection for
  // the lock and upsert; commit/rollback releases it even when a write fails.
  await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`yard-personal-name:${userId}`}, 0))`);
    await tx.insert(yardPersonalPreferencesTable).values({ userId, name })
      .onConflictDoUpdate({ target: yardPersonalPreferencesTable.userId, set: { name } });
  });
}

function itemScope(scope: DataScope) {
  return scope.workspaceId
    ? eq(yardItemsTable.workspaceId, scope.workspaceId)
    : and(isNull(yardItemsTable.workspaceId), eq(yardItemsTable.userId, scope.userId));
}

function sessionScope(scope: DataScope) {
  return scope.workspaceId
    ? eq(countSessionsTable.workspaceId, scope.workspaceId)
    : and(isNull(countSessionsTable.workspaceId), eq(countSessionsTable.userId, scope.userId));
}

function shelfScope(scope: DataScope) {
  return scope.workspaceId
    ? eq(yardShelvesTable.workspaceId, scope.workspaceId)
    : and(isNull(yardShelvesTable.workspaceId), eq(yardShelvesTable.userId, scope.userId));
}

registerYardMapRoutes(router, requireScope);
registerCatalogLayoutRoutes(router, requireScope);
registerCatalogGroupPreferenceRoutes(router, requireScope);

function shelfResponse(shelf: typeof yardShelvesTable.$inferSelect) {
  return { id: shelf.id, name: shelf.name, retired: shelf.retiredAt !== null, barcode: internalBarcode("shelf", shelf.id) };
}

router.get("/yard/shelves", async (req, res): Promise<void> => {
  const scope = await requireScope(req, res);
  if (!scope) return;
  const shelves = await db.select().from(yardShelvesTable).where(shelfScope(scope)).orderBy(asc(yardShelvesTable.name));
  res.json(ListYardShelvesResponse.parse(shelves.map(shelfResponse)));
});

router.post("/yard/shelves", async (req, res): Promise<void> => {
  const scope = await requireScope(req, res);
  if (!scope) return;
  const parsed = CreateYardShelfBody.safeParse({ name: typeof req.body?.name === "string" ? req.body.name.trim() : req.body?.name });
  if (!parsed.success) { res.status(400).json({ error: "Enter a shelf name from 1 to 80 characters" }); return; }
  processCheckpoint(req, "validated");
  processCheckpoint(req, "persistence-start");
  const [shelf] = await db.insert(yardShelvesTable).values({ ...scope, name: parsed.data.name }).returning();
  processCheckpoint(req, "persistence-finished");
  res.status(201).json(CreateYardShelfResponse.parse(shelfResponse(shelf)));
});

router.patch("/yard/shelves/:shelfId", async (req, res): Promise<void> => {
  const scope = await requireScope(req, res);
  if (!scope) return;
  const params = UpdateYardShelfParams.safeParse(req.params);
  const parsed = UpdateYardShelfBody.safeParse({
    ...req.body,
    ...(typeof req.body?.name === "string" ? { name: req.body.name.trim() } : {}),
  });
  if (!params.success || !parsed.success || (parsed.data.name === undefined && parsed.data.retired === undefined)) {
    res.status(400).json({ error: "Enter a valid shelf name or retire the shelf" }); return;
  }
  processCheckpoint(req, "validated");
  processCheckpoint(req, "persistence-start");
  const [shelf] = await db.update(yardShelvesTable).set({
    ...(parsed.data.name === undefined ? {} : { name: parsed.data.name }),
    ...(parsed.data.retired === true ? { retiredAt: new Date() } : {}),
  }).where(and(eq(yardShelvesTable.id, params.data.shelfId), shelfScope(scope))).returning();
  if (!shelf) { res.status(404).json({ error: "Shelf not found in this Yard" }); return; }
  processCheckpoint(req, "persistence-finished");
  res.json(UpdateYardShelfResponse.parse(shelfResponse(shelf)));
});

router.post("/yard/barcodes/resolve", async (req, res): Promise<void> => {
  const scope = await requireScope(req, res);
  if (!scope) return;
  const parsed = ResolveYardBarcodeBody.safeParse(req.body);
  const code = parsed.success ? parseInternalBarcode(parsed.data.code) : null;
  if (code?.type === "item") {
    const [item] = await db.select().from(yardItemsTable).where(and(eq(yardItemsTable.id, code.id), itemScope(scope))).limit(1);
    if (item) { res.json(ResolveYardBarcodeResponse.parse({ type: "item", id: item.id, name: `${item.vendor} / ${item.sku}` })); return; }
  } else if (code?.type === "shelf") {
    const [shelf] = await db.select().from(yardShelvesTable).where(and(eq(yardShelvesTable.id, code.id), shelfScope(scope), isNull(yardShelvesTable.retiredAt))).limit(1);
    if (shelf) { res.json(ResolveYardBarcodeResponse.parse({ type: "shelf", id: shelf.id, name: shelf.name })); return; }
  }
  res.status(404).json({ error: "Unknown, retired, or different-Yard internal label. Check the active Yard and scan a current internal SKU or shelf label." });
});

router.post("/yard/sessions/:sessionId/scan-shelf", async (req, res): Promise<void> => {
  const scope = await requireScope(req, res);
  if (!scope) return;
  const params = SelectCountShelfParams.safeParse(req.params);
  const parsed = SelectCountShelfBody.safeParse(req.body);
  if (!params.success || !parsed.success) { res.status(400).json({ error: "Scan an internal SKU, then an internal shelf label" }); return; }
  const result = await mutateInProgressSession(scope, params.data.sessionId, "Session not found in this Yard", async (tx) => {
    // Retirement and item deletion serialize with scan selection and count saves.
    const [shelf] = await tx.select().from(yardShelvesTable).where(and(eq(yardShelvesTable.id, parsed.data.shelfId), shelfScope(scope), isNull(yardShelvesTable.retiredAt))).for("update");
    const [item] = await tx.select({ id: yardItemsTable.id }).from(yardItemsTable).where(and(eq(yardItemsTable.id, parsed.data.itemId), itemScope(scope))).for("update");
    if (!shelf || !item) { res.status(404).json({ error: "Item or active shelf not found in this Yard. Retry both scans." }); return; }
    const locations = await tx.select().from(countLocationsTable).where(eq(countLocationsTable.sessionId, params.data.sessionId));
    let location = locations.find(entry => entry.shelfId === shelf.id);
    if (!location) {
      [location] = await tx.insert(countLocationsTable).values({
        sessionId: params.data.sessionId, shelfId: shelf.id, name: shelf.name, kind: "area",
        position: Math.max(-1, ...locations.map(entry => entry.position)) + 1,
      }).returning();
    } else if (location.name !== shelf.name) {
      [location] = await tx.update(countLocationsTable).set({ name: shelf.name }).where(eq(countLocationsTable.id, location.id)).returning();
    }
    await tx.update(countSessionsTable).set({ currentLocationId: location.id }).where(eq(countSessionsTable.id, params.data.sessionId));
    return SelectCountShelfResponse.parse(location);
  });
  if (!result.ok) { res.status(result.status).json({ error: result.error }); return; }
  if (result.value) res.json(result.value);
});

// Completion takes this same row lock. Keep external work outside where
// possible, but hold the lock from the fresh status read through commit.
type CountMutationScope = DataScope & { administratorOverride?: true };

async function mutateInProgressSession<T>(
  scope: CountMutationScope,
  sessionId: string,
  notFoundError: string,
  mutate: (tx: Parameters<Parameters<typeof db.transaction>[0]>[0]) => Promise<T>,
) {
  return db.transaction(async (tx) => {
    const [session] = await tx
      .select({ status: countSessionsTable.status })
      .from(countSessionsTable)
      .where(and(eq(countSessionsTable.id, sessionId), sessionScope(scope)))
      .for("update")
      .limit(1);
    if (!session) {
      return { ok: false as const, status: 404, error: notFoundError };
    }
    if (!(await lockCountingAccess(tx, scope))) {
      return { ok: false as const, status: 404, error: notFoundError };
    }
    if (session.status !== "in_progress") {
      return { ok: false as const, status: 409, error: "Completed count sessions are read-only" };
    }
    return { ok: true as const, value: await mutate(tx) };
  });
}

async function lockCountingAccess(tx: Parameters<Parameters<typeof db.transaction>[0]>[0], scope: CountMutationScope) {
  if (!scope.workspaceId || scope.administratorOverride) return true;
  const [membership] = await tx.select({ userId: yardWorkspaceMembersTable.userId })
    .from(yardWorkspaceMembersTable)
    .where(and(eq(yardWorkspaceMembersTable.workspaceId, scope.workspaceId), eq(yardWorkspaceMembersTable.userId, scope.userId)))
    .for("key share");
  return !!membership;
}

function imageScope(scope: DataScope) {
  return scope.workspaceId
    ? eq(imageUploadsTable.workspaceId, scope.workspaceId)
    : and(isNull(imageUploadsTable.workspaceId), eq(imageUploadsTable.userId, scope.userId));
}

async function lockAttachableImages(
  connection: Pick<typeof db, "select">,
  scope: DataScope,
  imagePaths: string[],
) {
  if (imagePaths.length === 0) return true;
  // An exclusive cleanup claim removes the grant. Hold shared locks from
  // this check through commit, in stable order, before locking catalog rows.
  const uploads = await connection
    .select({ objectPath: imageUploadsTable.objectPath })
    .from(imageUploadsTable)
    .where(
      and(
        imageScope(scope),
        inArray(imageUploadsTable.objectPath, imagePaths),
      ),
    )
    .orderBy(asc(imageUploadsTable.objectPath))
    .for("share");
  const owned = new Set(uploads.map((upload) => upload.objectPath));
  return imagePaths.every((path) => owned.has(path));
}

async function validateCountEntryPhotos(
  scope: DataScope,
  sessionId: string,
  locationId: string | null,
  itemId: string,
  imagePaths: string[],
  res: Response,
  connection: Pick<typeof db, "select">,
): Promise<boolean> {
  if (imagePaths.length === 0) return true;
  const uploads = await connection
    .select({
      objectPath: imageUploadsTable.objectPath,
      userId: imageUploadsTable.userId,
      workspaceId: imageUploadsTable.workspaceId,
      sessionId: imageUploadsTable.sessionId,
      locationId: imageUploadsTable.locationId,
      itemId: imageUploadsTable.itemId,
      contentType: imageUploadsTable.contentType,
      size: imageUploadsTable.size,
    })
    .from(imageUploadsTable)
    .where(inArray(imageUploadsTable.objectPath, imagePaths));
  const entryScope = {
    userId: scope.userId,
    workspaceId: scope.workspaceId,
    sessionId,
    locationId,
    itemId,
  };
  if (!countEntryPhotosMatchScope(imagePaths, uploads, entryScope)) {
    res.status(403).json({
      error: "One or more photos do not belong to this count entry",
    });
    return false;
  }
  for (const upload of uploads) {
    if (
      !(await objectStorageService.verifyAndSaveCountEntryImage(
        upload.objectPath,
        upload.size,
        upload.contentType,
      ))
    ) {
      res.status(400).json({
        error: "One or more photos are missing or are not valid JPG, PNG, or WEBP images",
      });
      return false;
    }
  }
  return true;
}

async function validatePhotoSetImages(
  scope: DataScope,
  sessionId: string,
  locationId: string | null,
  photoSetId: string,
  imagePaths: string[],
  res: Response,
  connection: Pick<typeof db, "select">,
) {
  const uploads = imagePaths.length > 0
    ? await connection
        .select({
          objectPath: imageUploadsTable.objectPath,
          userId: imageUploadsTable.userId,
          workspaceId: imageUploadsTable.workspaceId,
          sessionId: imageUploadsTable.sessionId,
          locationId: imageUploadsTable.locationId,
          photoSetId: imageUploadsTable.photoSetId,
          itemId: imageUploadsTable.itemId,
          contentType: imageUploadsTable.contentType,
          size: imageUploadsTable.size,
        })
        .from(imageUploadsTable)
        .where(inArray(imageUploadsTable.objectPath, imagePaths))
    : [];
  const photoScope = {
    userId: scope.userId,
    workspaceId: scope.workspaceId,
    sessionId,
    locationId,
    photoSetId,
  };
  if (!countPhotoSetPhotosMatchScope(imagePaths, uploads, photoScope)) {
    res.status(403).json({ error: "One or more photos do not belong to this photo set" });
    return null;
  }
  for (const upload of uploads) {
    if (isPhotoSetImagePath(upload.objectPath)) continue;
    if (
      !(await objectStorageService.verifyUploadedImage(
        upload.objectPath,
        upload.size,
        upload.contentType,
      ))
    ) {
      res.status(400).json({
        error: "One or more photos are missing or are not valid JPG, PNG, or WEBP images",
      });
      return null;
    }
  }
  return uploads;
}

async function validatePhotoSetPins(scope: DataScope, itemIds: string[]) {
  const uniqueIds = [...new Set(itemIds)];
  if (uniqueIds.length > 300) return false;
  if (uniqueIds.length === 0) return true;
  const items = await db
    .select({ id: yardItemsTable.id })
    .from(yardItemsTable)
    .where(and(itemScope(scope), inArray(yardItemsTable.id, uniqueIds)));
  return items.length === uniqueIds.length;
}

async function getWorkspaceRole(userId: string, workspaceId: string) {
  const [membership] = await db
    .select({ role: yardWorkspaceMembersTable.role })
    .from(yardWorkspaceMembersTable)
    .where(
      and(
        eq(yardWorkspaceMembersTable.workspaceId, workspaceId),
        eq(yardWorkspaceMembersTable.userId, userId),
      ),
    )
    .limit(1);
  return membership?.role ?? null;
}

async function requireRecordScope(
  req: Request,
  res: Response,
  ownerId: string,
  workspaceId: string | null,
): Promise<CountMutationScope | null> {
  const actorId = currentUserId(req);
  if (!actorId) {
    res.status(401).json({ error: "Unauthorized" });
    return null;
  }
  if (workspaceId) {
    if (await getWorkspaceRole(actorId, workspaceId)) {
      processCheckpoint(req, "authorized");
      return { userId: actorId, workspaceId };
    }
    if (req.get("x-count-scope") !== "selected" && await isPipeyardAdministrator(actorId)) {
      processCheckpoint(req, "authorized");
      return { userId: ownerId, workspaceId, administratorOverride: true };
    }
    res.status(404).json({ error: "Pipeyard record not found" });
    return null;
  }
  if (!(await authorizePipeyardOwner(req, res, ownerId))) return null;
  processCheckpoint(req, "authorized");
  return { userId: ownerId, workspaceId: null };
}

type PrivateYardSnapshot = {
  items: typeof yardItemsTable.$inferSelect[];
  sessions: typeof countSessionsTable.$inferSelect[];
  lines: typeof countLinesTable.$inferSelect[];
  locations: typeof countLocationsTable.$inferSelect[];
  locationLines: typeof countLocationLinesTable.$inferSelect[];
  photoSets: typeof countPhotoSetsTable.$inferSelect[];
  uploads: typeof imageUploadsTable.$inferSelect[];
};

class PrivateYardCopyError extends Error {
  constructor(
    readonly statusCode: number,
    message: string,
  ) {
    super(message);
  }
}

async function loadPrivateYardSnapshot(userId: string): Promise<PrivateYardSnapshot> {
  const [items, sessions] = await Promise.all([
    db
      .select()
      .from(yardItemsTable)
      .where(and(isNull(yardItemsTable.workspaceId), eq(yardItemsTable.userId, userId))),
    db
      .select()
      .from(countSessionsTable)
      .where(and(isNull(countSessionsTable.workspaceId), eq(countSessionsTable.userId, userId))),
  ]);
  const sessionIds = sessions.map((session) => session.id);
  const [lines, locations, photoSets] = await Promise.all([
    sessionIds.length > 0
      ? db
          .select()
          .from(countLinesTable)
          .where(inArray(countLinesTable.sessionId, sessionIds))
      : Promise.resolve([] as typeof countLinesTable.$inferSelect[]),
    sessionIds.length > 0
      ? db
          .select()
          .from(countLocationsTable)
          .where(inArray(countLocationsTable.sessionId, sessionIds))
      : Promise.resolve([] as typeof countLocationsTable.$inferSelect[]),
    sessionIds.length > 0
      ? db
          .select()
          .from(countPhotoSetsTable)
          .where(inArray(countPhotoSetsTable.sessionId, sessionIds))
      : Promise.resolve([] as typeof countPhotoSetsTable.$inferSelect[]),
  ]);
  const locationIds = locations.map((location) => location.id);
  const locationLines = locationIds.length > 0
    ? await db
        .select()
        .from(countLocationLinesTable)
        .where(inArray(countLocationLinesTable.locationId, locationIds))
    : [];
  const photoPaths = uniquePrivatePhotoPaths(items, [...lines, ...locationLines], photoSets);
  const uploads = photoPaths.length > 0
    ? await db
        .select()
        .from(imageUploadsTable)
        .where(
          and(
            isNull(imageUploadsTable.workspaceId),
            eq(imageUploadsTable.userId, userId),
            inArray(imageUploadsTable.objectPath, photoPaths),
          ),
        )
    : [];
  return { items, sessions, lines, locations, locationLines, photoSets, uploads };
}

function privateCopyResponse(
  snapshot: Pick<PrivateYardSnapshot, "items" | "sessions" | "lines" | "locationLines" | "uploads">,
  imported: boolean,
) {
  return {
    items: snapshot.items.length,
    sessions: snapshot.sessions.length,
    countLines: snapshot.lines.length + snapshot.locationLines.length,
    photos: snapshot.uploads.length,
    imported,
  };
}

function workspaceParam(req: Request): string {
  const raw = req.params.workspaceId;
  return Array.isArray(raw) ? raw[0] ?? "" : raw ?? "";
}

router.get("/yard/me", async (req, res): Promise<void> => {
  const userId = requireUserId(req, res);
  if (!userId) return;
  res.json({ role: (await isPipeyardAdministrator(userId)) ? "admin" : "user" });
});

router.get("/yard/admin/users", async (req, res): Promise<void> => {
  if (!(await requirePipeyardAdministrator(req, res))) return;
  const query = typeof req.query.query === "string" ? req.query.query.trim() : "";
  if (query.length < 2 || query.length > 120) {
    res.status(400).json({ error: "Search query must be between 2 and 120 characters" });
    return;
  }
  try {
    res.json(await searchPipeyardAccounts(query));
  } catch (error) {
    req.log.error({ err: error }, "Pipeyard account search failed");
    res.status(502).json({ error: "Account search is temporarily unavailable" });
  }
});

router.get("/yard/admin/users/:userId", async (req, res): Promise<void> => {
  if (!(await requirePipeyardAdministrator(req, res))) return;
  const userId = Array.isArray(req.params.userId)
    ? req.params.userId[0] ?? ""
    : req.params.userId;
  const account = await getPipeyardAccount(userId);
  if (!account) {
    res.status(404).json({ error: "Account not found" });
    return;
  }
  res.json(account);
});

async function getVerifiedEmails(userId: string): Promise<string[]> {
  const user = await clerkClient.users.getUser(userId);
  return getVerifiedInvitationEmails(user.emailAddresses);
}

router.get("/yard/personal-name", async (req, res): Promise<void> => {
  const userId = requireUserId(req, res);
  if (!userId) return;
  const [preference] = await db.select({ name: yardPersonalPreferencesTable.name })
    .from(yardPersonalPreferencesTable).where(eq(yardPersonalPreferencesTable.userId, userId)).limit(1);
  res.json({ name: preference?.name ?? "Company Yard" });
});

router.put("/yard/personal-name", async (req, res): Promise<void> => {
  const userId = requireUserId(req, res);
  if (!userId) return;
  const parsed = SavePersonalYardNameBody.safeParse(
    { ...req.body, name: typeof req.body?.name === "string" ? req.body.name.trim() : req.body?.name },
  );
  if (!parsed.success) {
    res.status(400).json({ error: "Yard name must be between 1 and 120 characters" });
    return;
  }
  processCheckpoint(req, "validated");
  processCheckpoint(req, "persistence-start");
  await savePersonalNameInOrder(userId, parsed.data.name);
  processCheckpoint(req, "persistence-finished");
  res.json(parsed.data);
});

router.get("/yard/personal-settings", async (req, res): Promise<void> => {
  const userId = requireUserId(req, res);
  if (!userId) return;
  const [preference] = await db.select({ defaultCountMethod: yardPersonalPreferencesTable.defaultCountMethod })
    .from(yardPersonalPreferencesTable).where(eq(yardPersonalPreferencesTable.userId, userId)).limit(1);
  res.json(GetPersonalSettingsResponse.parse({ defaultCountMethod: preference?.defaultCountMethod ?? null }));
});

router.put("/yard/personal-settings", async (req, res): Promise<void> => {
  const userId = requireUserId(req, res);
  if (!userId) return;
  const parsed = SavePersonalSettingsBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Choose a supported default counting method" });
    return;
  }
  processCheckpoint(req, "validated");
  processCheckpoint(req, "persistence-start");
  await db.insert(yardPersonalPreferencesTable).values({
    userId,
    name: "Company Yard",
    defaultCountMethod: parsed.data.defaultCountMethod,
  }).onConflictDoUpdate({
    target: yardPersonalPreferencesTable.userId,
    set: { defaultCountMethod: parsed.data.defaultCountMethod },
  });
  processCheckpoint(req, "persistence-finished");
  res.json(SavePersonalSettingsResponse.parse(parsed.data));
});

router.patch("/yard/workspaces/:workspaceId", async (req, res): Promise<void> => {
  const userId = requireUserId(req, res);
  if (!userId) return;
  const workspaceId = workspaceParam(req);
  if (!UUID_PATTERN.test(workspaceId)) {
    res.status(404).json({ error: "Yard not found" });
    return;
  }
  const parsed = RenameYardWorkspaceBody.safeParse(
    { ...req.body, name: typeof req.body?.name === "string" ? req.body.name.trim() : req.body?.name },
  );
  if (!parsed.success) {
    res.status(400).json({ error: "Yard name must be between 1 and 120 characters" });
    return;
  }
  // Lock membership through the write so concurrent removal cannot authorize a
  // rename after the caller has lost their shared Yard permissions.
  const result = await db.transaction(async tx => {
    const [member] = await tx.select({ role: yardWorkspaceMembersTable.role })
      .from(yardWorkspaceMembersTable)
      .where(and(eq(yardWorkspaceMembersTable.workspaceId, workspaceId), eq(yardWorkspaceMembersTable.userId, userId)))
      .for("update").limit(1);
    if (!member) return 404;
    if (member.role !== "owner" && member.role !== "admin") return 403;
    const [updated] = await tx.update(yardWorkspacesTable).set({ name: parsed.data.name })
      .where(eq(yardWorkspacesTable.id, workspaceId)).returning({ name: yardWorkspacesTable.name });
    return updated ?? 404;
  });
  if (typeof result === "number") {
    res.status(result).json({ error: result === 404 ? "Yard not found" : "Only Yard owners and admins can rename this Yard" });
    return;
  }
  res.json(result);
});

router.get("/yard/workspaces", async (req, res): Promise<void> => {
  const userId = requireUserId(req, res);
  if (!userId) return;
  const memberships = await db
    .select({
      id: yardWorkspacesTable.id,
      name: yardWorkspacesTable.name,
      role: yardWorkspaceMembersTable.role,
      createdAt: yardWorkspacesTable.createdAt,
    })
    .from(yardWorkspaceMembersTable)
    .innerJoin(
      yardWorkspacesTable,
      eq(yardWorkspacesTable.id, yardWorkspaceMembersTable.workspaceId),
    )
    .where(eq(yardWorkspaceMembersTable.userId, userId))
    .orderBy(asc(yardWorkspacesTable.name));
  const workspaces = await Promise.all(
    memberships.map(async (workspace) => {
      const [countRow] = await db
        .select({ memberCount: sql<number>`count(*)::int` })
        .from(yardWorkspaceMembersTable)
        .where(eq(yardWorkspaceMembersTable.workspaceId, workspace.id));
      return { ...workspace, memberCount: countRow?.memberCount ?? 1 };
    }),
  );
  res.json(ListYardWorkspacesResponse.parse(workspaces));
});

router.post("/yard/workspaces", async (req, res): Promise<void> => {
  const userId = requireUserId(req, res);
  if (!userId) return;
  const parsed = CreateYardWorkspaceBody.safeParse({ ...req.body, name: typeof req.body?.name === "string" ? req.body.name.trim() : req.body?.name });
  if (!parsed.success) {
    res.status(400).json({ error: "Yard name must be between 1 and 120 characters" });
    return;
  }
  const name = parsed.data.name.trim();
  if (!name) {
    res.status(400).json({ error: "Yard name cannot be blank" });
    return;
  }
  const workspace = await db.transaction(async (tx) => {
    const [created] = await tx
      .insert(yardWorkspacesTable)
      .values({ name })
      .returning();
    await tx.insert(yardWorkspaceMembersTable).values({
      workspaceId: created.id,
      userId,
      role: "owner",
    });
    return created;
  });
  res.status(201).json(
    CreateYardWorkspaceResponse.parse({
      ...workspace,
      role: "owner",
      memberCount: 1,
    }),
  );
});

router.get("/yard/workspaces/:workspaceId/members", async (req, res): Promise<void> => {
  const userId = requireUserId(req, res);
  if (!userId) return;
  const workspaceId = workspaceParam(req);
  if (!UUID_PATTERN.test(workspaceId)) {
    res.status(404).json({ error: "Yard not found" });
    return;
  }
  if (!workspaceId || !(await getWorkspaceRole(userId, workspaceId))) {
    res.status(404).json({ error: "Yard not found" });
    return;
  }
  const members = await db
    .select({
      userId: yardWorkspaceMembersTable.userId,
      role: yardWorkspaceMembersTable.role,
      createdAt: yardWorkspaceMembersTable.createdAt,
    })
    .from(yardWorkspaceMembersTable)
    .where(eq(yardWorkspaceMembersTable.workspaceId, workspaceId))
    .orderBy(asc(yardWorkspaceMembersTable.createdAt));
  res.json(ListYardWorkspaceMembersResponse.parse(members));
});

router.get("/yard/workspaces/:workspaceId/invitations", async (req, res): Promise<void> => {
  const userId = requireUserId(req, res);
  if (!userId) return;
  const workspaceId = workspaceParam(req);
  if (!UUID_PATTERN.test(workspaceId)) {
    res.status(404).json({ error: "Yard not found" });
    return;
  }
  const role = workspaceId ? await getWorkspaceRole(userId, workspaceId) : null;
  if (!role) {
    res.status(404).json({ error: "Yard not found" });
    return;
  }
  if (role !== "owner" && role !== "admin") {
    res.status(403).json({ error: "Yard owner or admin access required" });
    return;
  }
  const invitations = await db
    .select({
      id: yardWorkspaceInvitationsTable.id,
      email: yardWorkspaceInvitationsTable.email,
      role: yardWorkspaceInvitationsTable.role,
      status: yardWorkspaceInvitationsTable.status,
      invitedBy: yardWorkspaceInvitationsTable.invitedBy,
      acceptedBy: yardWorkspaceInvitationsTable.acceptedBy,
      createdAt: yardWorkspaceInvitationsTable.createdAt,
      acceptedAt: yardWorkspaceInvitationsTable.acceptedAt,
      revokedAt: yardWorkspaceInvitationsTable.revokedAt,
    })
    .from(yardWorkspaceInvitationsTable)
    .where(eq(yardWorkspaceInvitationsTable.workspaceId, workspaceId))
    .orderBy(desc(yardWorkspaceInvitationsTable.createdAt));
  res.json(ListYardWorkspaceInvitationsResponse.parse(invitations));
});

router.post("/yard/workspaces/:workspaceId/invitations", async (req, res): Promise<void> => {
  const userId = requireUserId(req, res);
  if (!userId) return;
  const workspaceId = workspaceParam(req);
  if (!UUID_PATTERN.test(workspaceId)) {
    res.status(404).json({ error: "Yard not found" });
    return;
  }
  const role = await getWorkspaceRole(userId, workspaceId);
  if (!role) {
    res.status(404).json({ error: "Yard not found" });
    return;
  }
  if (role !== "owner" && role !== "admin") {
    res.status(403).json({ error: "Yard owner or admin access required" });
    return;
  }
  const parsed = CreateYardWorkspaceInvitationBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  if (parsed.data.role === "admin" && role !== "owner") {
    res.status(403).json({ error: "Only the Yard owner can assign admin access" });
    return;
  }
  const email = normalizeInvitationEmail(parsed.data.email);
  const matchingUsers = await clerkClient.users.getUserList({
    emailAddress: [email],
    limit: 10,
  });
  const matchingUserIds = matchingUsers.data
    .filter((user) => hasVerifiedInvitationEmail(user.emailAddresses, email))
    .map((user) => user.id);
  const matchingMembers = matchingUserIds.length
    ? await db
        .select({ userId: yardWorkspaceMembersTable.userId })
        .from(yardWorkspaceMembersTable)
        .where(
          and(
            eq(yardWorkspaceMembersTable.workspaceId, workspaceId),
            inArray(yardWorkspaceMembersTable.userId, matchingUserIds),
          ),
        )
        .limit(1)
    : [];
  const existingMember = matchingMembers[0];
  if (existingMember) {
    res.status(409).json({ error: "This email already belongs to a Yard member" });
    return;
  }
  const [pendingInvitation] = await db
    .select({ id: yardWorkspaceInvitationsTable.id })
    .from(yardWorkspaceInvitationsTable)
    .where(
      and(
        eq(yardWorkspaceInvitationsTable.workspaceId, workspaceId),
        eq(yardWorkspaceInvitationsTable.email, email),
        eq(yardWorkspaceInvitationsTable.status, "pending"),
      ),
    )
    .limit(1);
  if (pendingInvitation) {
    res.status(409).json({ error: "This email already has a pending invitation" });
    return;
  }

  const invitationId = randomUUID();
  const clerkInvitation = await clerkClient.invitations.createInvitation({
    emailAddress: email,
    ignoreExisting: true,
    publicMetadata: { pipeyardWorkspaceInvitationId: invitationId },
    redirectUrl: `/?workspaceInvitation=${encodeURIComponent(invitationId)}`,
  });
  try {
    const [invitation] = await db
      .insert(yardWorkspaceInvitationsTable)
      .values({
        id: invitationId,
        workspaceId,
        email,
        role: parsed.data.role,
        status: "pending",
        clerkInvitationId: clerkInvitation.id,
        invitedBy: userId,
      })
      .returning({
        id: yardWorkspaceInvitationsTable.id,
        email: yardWorkspaceInvitationsTable.email,
        role: yardWorkspaceInvitationsTable.role,
        status: yardWorkspaceInvitationsTable.status,
        invitedBy: yardWorkspaceInvitationsTable.invitedBy,
        acceptedBy: yardWorkspaceInvitationsTable.acceptedBy,
        createdAt: yardWorkspaceInvitationsTable.createdAt,
        acceptedAt: yardWorkspaceInvitationsTable.acceptedAt,
        revokedAt: yardWorkspaceInvitationsTable.revokedAt,
      });
    res.status(201).json(CreateYardWorkspaceInvitationResponse.parse(invitation));
  } catch (error) {
    try {
      await clerkClient.invitations.revokeInvitation(clerkInvitation.id);
    } catch (revokeError) {
      req.log.warn({ revokeError, invitationId }, "Could not revoke orphaned Clerk invitation");
    }
    if (
      error &&
      typeof error === "object" &&
      "code" in error &&
      error.code === "23505"
    ) {
      res.status(409).json({ error: "This email already has a pending invitation" });
      return;
    }
    throw error;
  }
});

router.get("/yard/workspace-invitations", async (req, res): Promise<void> => {
  const userId = requireUserId(req, res);
  if (!userId) return;
  const emails = await getVerifiedEmails(userId);
  if (emails.length === 0) {
    res.json(ListMyYardWorkspaceInvitationsResponse.parse([]));
    return;
  }
  const invitations = await db
    .select({
      id: yardWorkspaceInvitationsTable.id,
      workspaceId: yardWorkspaceInvitationsTable.workspaceId,
      workspaceName: yardWorkspacesTable.name,
      role: yardWorkspaceInvitationsTable.role,
      createdAt: yardWorkspaceInvitationsTable.createdAt,
    })
    .from(yardWorkspaceInvitationsTable)
    .innerJoin(
      yardWorkspacesTable,
      eq(yardWorkspacesTable.id, yardWorkspaceInvitationsTable.workspaceId),
    )
    .where(
      and(
        inArray(yardWorkspaceInvitationsTable.email, emails),
        eq(yardWorkspaceInvitationsTable.status, "pending"),
      ),
    )
    .orderBy(desc(yardWorkspaceInvitationsTable.createdAt));
  res.json(ListMyYardWorkspaceInvitationsResponse.parse(invitations));
});

router.post("/yard/workspace-invitations", async (req, res): Promise<void> => {
  const userId = requireUserId(req, res);
  if (!userId) return;
  const parsed = AcceptYardWorkspaceInvitationBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const verifiedEmails = await getVerifiedEmails(userId);
  const accepted = await db.transaction(async (tx) => {
    const [invitation] = await tx
      .select()
      .from(yardWorkspaceInvitationsTable)
      .where(eq(yardWorkspaceInvitationsTable.id, parsed.data.invitationId))
      .for("update")
      .limit(1);
    if (!invitation) return { kind: "not-found" as const };
    if (!verifiedEmails.includes(invitation.email)) return { kind: "email-mismatch" as const };
    if (invitation.status !== "pending") return { kind: "not-pending" as const };

    await tx
      .insert(yardWorkspaceMembersTable)
      .values({
        workspaceId: invitation.workspaceId,
        userId,
        role: invitation.role,
      })
      .onConflictDoNothing();
    await tx
      .update(yardWorkspaceInvitationsTable)
      .set({ status: "accepted", acceptedBy: userId, acceptedAt: new Date() })
      .where(eq(yardWorkspaceInvitationsTable.id, invitation.id));
    const [workspace] = await tx
      .select({
        id: yardWorkspacesTable.id,
        name: yardWorkspacesTable.name,
        createdAt: yardWorkspacesTable.createdAt,
      })
      .from(yardWorkspacesTable)
      .where(eq(yardWorkspacesTable.id, invitation.workspaceId));
    const [memberCount] = await tx
      .select({ memberCount: sql<number>`count(*)::int` })
      .from(yardWorkspaceMembersTable)
      .where(eq(yardWorkspaceMembersTable.workspaceId, invitation.workspaceId));
    return {
      kind: "accepted" as const,
      workspace: {
        ...workspace,
        role: invitation.role,
        memberCount: memberCount?.memberCount ?? 1,
      },
    };
  });
  if (accepted.kind === "not-found") {
    res.status(404).json({ error: "Invitation not found" });
    return;
  }
  if (accepted.kind === "email-mismatch") {
    res.status(403).json({ error: "A verified email on this account must match the invitation" });
    return;
  }
  if (accepted.kind === "not-pending") {
    res.status(409).json({ error: "This invitation is no longer pending" });
    return;
  }
  res.json(AcceptYardWorkspaceInvitationResponse.parse(accepted.workspace));
});

router.delete(
  "/yard/workspaces/:workspaceId/invitations/:invitationId",
  async (req, res): Promise<void> => {
    const userId = requireUserId(req, res);
    if (!userId) return;
    const workspaceId = workspaceParam(req);
    const params = RevokeYardWorkspaceInvitationParams.safeParse(req.params);
    if (!UUID_PATTERN.test(workspaceId) || !params.success) {
      res.status(404).json({ error: "Invitation not found" });
      return;
    }
    const role = await getWorkspaceRole(userId, workspaceId);
    if (!role) {
      res.status(404).json({ error: "Yard not found" });
      return;
    }
    if (role !== "owner" && role !== "admin") {
      res.status(403).json({ error: "Yard owner or admin access required" });
      return;
    }
    const [invitation] = await db
      .select({
        id: yardWorkspaceInvitationsTable.id,
        role: yardWorkspaceInvitationsTable.role,
        status: yardWorkspaceInvitationsTable.status,
        clerkInvitationId: yardWorkspaceInvitationsTable.clerkInvitationId,
      })
      .from(yardWorkspaceInvitationsTable)
      .where(
        and(
          eq(yardWorkspaceInvitationsTable.id, params.data.invitationId),
          eq(yardWorkspaceInvitationsTable.workspaceId, workspaceId),
        ),
      )
      .limit(1);
    if (!invitation) {
      res.status(404).json({ error: "Invitation not found" });
      return;
    }
    if (role === "admin" && invitation.role !== "member") {
      res.status(403).json({ error: "Only the Yard owner can revoke admin invitations" });
      return;
    }
    if (invitation.status !== "pending") {
      res.status(409).json({ error: "Only pending invitations can be revoked" });
      return;
    }
    const [revoked] = await db
      .update(yardWorkspaceInvitationsTable)
      .set({ status: "revoked", revokedAt: new Date() })
      .where(
        and(
          eq(yardWorkspaceInvitationsTable.id, invitation.id),
          eq(yardWorkspaceInvitationsTable.status, "pending"),
        ),
      )
      .returning({ id: yardWorkspaceInvitationsTable.id });
    if (!revoked) {
      res.status(409).json({ error: "Only pending invitations can be revoked" });
      return;
    }
    if (invitation.clerkInvitationId) {
      try {
        await clerkClient.invitations.revokeInvitation(invitation.clerkInvitationId);
      } catch (error) {
        req.log.warn({ error, invitationId: invitation.id }, "Clerk invitation revocation did not complete");
      }
    }
    res.sendStatus(204);
});

router.delete(
  "/yard/workspaces/:workspaceId/members/:userId",
  async (req, res): Promise<void> => {
    const actorId = requireUserId(req, res);
    if (!actorId) return;
    const workspaceId = workspaceParam(req);
    if (!UUID_PATTERN.test(workspaceId)) {
      res.status(404).json({ error: "Yard not found" });
      return;
    }
    const rawTargetId = req.params.userId;
    const targetId = Array.isArray(rawTargetId) ? rawTargetId[0] ?? "" : rawTargetId ?? "";
    const actorRole = workspaceId ? await getWorkspaceRole(actorId, workspaceId) : null;
    if (!actorRole) {
      res.status(404).json({ error: "Yard not found" });
      return;
    }
    if (actorRole !== "owner" && actorRole !== "admin") {
      res.status(403).json({ error: "Yard owner or admin access required" });
      return;
    }
    const targetRole = await getWorkspaceRole(targetId, workspaceId);
    if (!targetRole) {
      res.status(404).json({ error: "Yard member not found" });
      return;
    }
    if (targetRole === "owner" || (actorRole === "admin" && targetRole !== "member")) {
      res.status(403).json({ error: "This member cannot be removed by your role" });
      return;
    }
    await db
      .delete(yardWorkspaceMembersTable)
      .where(
        and(
          eq(yardWorkspaceMembersTable.workspaceId, workspaceId),
          eq(yardWorkspaceMembersTable.userId, targetId),
        ),
      );
    res.sendStatus(204);
  },
);

router.get(
  "/yard/workspaces/:workspaceId/private-copy",
  async (req, res): Promise<void> => {
    const userId = requireUserId(req, res);
    if (!userId) return;
    const params = GetYardWorkspacePrivateCopyParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    const role = await getWorkspaceRole(userId, params.data.workspaceId);
    if (!role) {
      res.status(404).json({ error: "Yard not found" });
      return;
    }
    if (role !== "owner") {
      res.status(403).json({ error: "Only the Yard owner can copy a private Yard" });
      return;
    }
    const [existingImport] = await db
      .select()
      .from(yardWorkspacePrivateImportsTable)
      .where(
        and(
          eq(yardWorkspacePrivateImportsTable.workspaceId, params.data.workspaceId),
          eq(yardWorkspacePrivateImportsTable.sourceUserId, userId),
        ),
      )
      .limit(1);
    if (existingImport) {
      res.json(
        GetYardWorkspacePrivateCopyResponse.parse({
          items: existingImport.itemCount,
          sessions: existingImport.sessionCount,
          countLines: existingImport.countLineCount,
          photos: existingImport.photoCount,
          imported: true,
        }),
      );
      return;
    }
    const snapshot = await loadPrivateYardSnapshot(userId);
    res.json(GetYardWorkspacePrivateCopyResponse.parse(privateCopyResponse(snapshot, false)));
  },
);

router.post(
  "/yard/workspaces/:workspaceId/private-copy",
  async (req, res): Promise<void> => {
    const userId = requireUserId(req, res);
    if (!userId) return;
    const params = CopyYardWorkspacePrivateDataParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    const workspaceId = params.data.workspaceId;
    const role = await getWorkspaceRole(userId, workspaceId);
    if (!role) {
      res.status(404).json({ error: "Yard not found" });
      return;
    }
    if (role !== "owner") {
      res.status(403).json({ error: "Only the Yard owner can copy a private Yard" });
      return;
    }

    const snapshot = await loadPrivateYardSnapshot(userId);
    const sourcePhotoPaths = uniquePrivatePhotoPaths(snapshot.items, [
      ...snapshot.lines,
      ...snapshot.locationLines,
    ], snapshot.photoSets);
    const registeredPhotoPaths = new Set(snapshot.uploads.map((upload) => upload.objectPath));
    if (sourcePhotoPaths.some((path) => !registeredPhotoPaths.has(path))) {
      res.status(409).json({ error: "A private catalog photo is unavailable to copy." });
      return;
    }

    const itemIds = new Map(snapshot.items.map((item) => [item.id, randomUUID()]));
    const sessionIds = new Map(snapshot.sessions.map((session) => [session.id, randomUUID()]));
    const locationIds = new Map(snapshot.locations.map((location) => [location.id, randomUUID()]));
    const photoSetIds = new Map(snapshot.photoSets.map((photoSet) => [photoSet.id, randomUUID()]));
    const copiedObjectPaths: string[] = [];
    const imagePaths = new Map<string, string>();

    try {
      const result = await db.transaction(async (tx) => {
        const [createdImport] = await tx
          .insert(yardWorkspacePrivateImportsTable)
          .values({
            workspaceId,
            sourceUserId: userId,
            itemCount: snapshot.items.length,
            sessionCount: snapshot.sessions.length,
            countLineCount: snapshot.lines.length + snapshot.locationLines.length,
            photoCount: snapshot.uploads.length,
          })
          .onConflictDoNothing()
          .returning({ workspaceId: yardWorkspacePrivateImportsTable.workspaceId });
        if (!createdImport) {
          throw new PrivateYardCopyError(409, "This private yard has already been copied to this workspace.");
        }

        const workspaceItems = await tx
          .select({ vendor: yardItemsTable.vendor, sku: yardItemsTable.sku })
          .from(yardItemsTable)
          .where(eq(yardItemsTable.workspaceId, workspaceId));
        if (findPrivateCatalogConflicts(snapshot.items, workspaceItems).length > 0) {
          throw new PrivateYardCopyError(
            409,
            "This workspace already has one or more matching vendor and SKU items. Resolve those catalog conflicts before copying.",
          );
        }

        for (const upload of snapshot.uploads) {
          const countEntry = upload.sessionId && upload.itemId && !upload.photoSetId
            ? { size: upload.size, contentType: upload.contentType }
            : undefined;
          const copiedPath = await objectStorageService.copyObjectEntity(upload.objectPath, countEntry);
          copiedObjectPaths.push(copiedPath);
          imagePaths.set(upload.objectPath, copiedPath);
        }

        if (snapshot.items.length > 0) {
          await tx.insert(yardItemsTable).values(
            snapshot.items.map((item) => ({
              id: itemIds.get(item.id)!,
              userId,
              workspaceId,
              vendor: item.vendor,
              sku: item.sku,
              description: item.description,
              expandedDescription: item.expandedDescription,
              unitLength: item.unitLength,
              liftSizes: item.liftSizes,
              bundleSize: item.bundleSize,
              idNotes: item.idNotes,
              images: remapPrivatePhotoPaths(item.images, imagePaths),
              createdAt: item.createdAt,
              updatedAt: item.updatedAt,
            })),
          );
        }
        if (snapshot.sessions.length > 0) {
          await tx.insert(countSessionsTable).values(
            snapshot.sessions.map((session) => ({
              id: sessionIds.get(session.id)!,
              userId,
              workspaceId,
              title: session.title,
              status: session.status,
              countDate: session.countDate,
              countMethod: session.countMethod,
              currentLocationId: session.currentLocationId
                ? locationIds.get(session.currentLocationId) ?? null
                : null,
              createdAt: session.createdAt,
              updatedAt: session.updatedAt,
            })),
          );
        }
        if (snapshot.locations.length > 0) {
          await tx.insert(countLocationsTable).values(
            snapshot.locations.map((location) => ({
              id: locationIds.get(location.id)!,
              sessionId: sessionIds.get(location.sessionId)!,
              name: location.name,
              kind: location.kind,
              position: location.position,
            })),
          );
        }
        if (snapshot.photoSets.length > 0) {
          await tx.insert(countPhotoSetsTable).values(
            snapshot.photoSets.map((photoSet) => {
              const sessionId = sessionIds.get(photoSet.sessionId);
              if (!sessionId) {
                throw new PrivateYardCopyError(
                  409,
                  "A private photo set references a count session that is not being copied.",
                );
              }
              return {
                id: photoSetIds.get(photoSet.id)!,
                sessionId,
                locationId: photoSet.locationId
                  ? locationIds.get(photoSet.locationId) ?? null
                  : null,
                title: photoSet.title,
                compositionMode: photoSet.compositionMode,
                photos: photoSet.photos.map((photo) => {
                  const objectPath = imagePaths.get(photo.objectPath);
                  if (!objectPath) {
                    throw new PrivateYardCopyError(409, "A private photo-set image is unavailable to copy.");
                  }
                  return { ...photo, objectPath };
                }),
                pins: photoSet.pins.map((pin) => {
                  const itemId = itemIds.get(pin.itemId);
                  if (!itemId) {
                    throw new PrivateYardCopyError(409, "A private photo pin references a catalog item that is not being copied.");
                  }
                  return { ...pin, itemId };
                }),
                appliedTotals: photoSet.appliedTotals.map((total) => {
                  const itemId = itemIds.get(total.itemId);
                  if (!itemId) {
                    throw new PrivateYardCopyError(409, "A private applied photo count references a catalog item that is not being copied.");
                  }
                  return { ...total, itemId };
                }),
                appliedCountKind: photoSet.appliedCountKind,
                createdAt: photoSet.createdAt,
                updatedAt: photoSet.updatedAt,
              };
            }),
          );
        }
        if (snapshot.lines.length > 0) {
          const remappedReferences = remapPrivateCountLineReferences(
            snapshot.lines,
            sessionIds,
            itemIds,
          );
          await tx.insert(countLinesTable).values(
            snapshot.lines.map((line, index) => ({
              ...remappedReferences[index],
              primarySingles: line.primarySingles,
              primaryBundleCount: line.primaryBundleCount,
              primaryBundleSize: line.primaryBundleSize,
              overstockSingles: line.overstockSingles,
              overstockLifts: line.overstockLifts,
              damagedSingles: line.damagedSingles,
              entryNote: line.entryNote,
              entryPhotos: remapPrivatePhotoPaths(line.entryPhotos, imagePaths),
              unitLengthSnapshot: line.unitLengthSnapshot,
              updatedAt: line.updatedAt,
            })),
          );
        }
        if (snapshot.locationLines.length > 0) {
          const remappedLocationLines = snapshot.locationLines.map((line) => {
            const locationId = locationIds.get(line.locationId);
            const itemId = itemIds.get(line.itemId);
            if (!locationId || !itemId) {
              throw new PrivateYardCopyError(
                409,
                "A private location count references data that is not being copied.",
              );
            }
            return {
              locationId,
              itemId,
              primarySingles: line.primarySingles,
              primaryBundleCount: line.primaryBundleCount,
              primaryBundleSize: line.primaryBundleSize,
              overstockSingles: line.overstockSingles,
              overstockLifts: line.overstockLifts,
              damagedSingles: line.damagedSingles,
              entryNote: line.entryNote,
              entryPhotos: remapPrivatePhotoPaths(line.entryPhotos, imagePaths),
              unitLengthSnapshot: line.unitLengthSnapshot,
              updatedAt: line.updatedAt,
            };
          });
          await tx.insert(countLocationLinesTable).values(remappedLocationLines);
        }
        if (snapshot.uploads.length > 0) {
          await tx.insert(imageUploadsTable).values(
            snapshot.uploads.map((upload) => ({
              objectPath: imagePaths.get(upload.objectPath)!,
              userId,
              workspaceId,
              sessionId: upload.sessionId
                ? sessionIds.get(upload.sessionId) ?? null
                : null,
              locationId: upload.locationId
                ? locationIds.get(upload.locationId) ?? null
                : null,
              photoSetId: upload.photoSetId
                ? photoSetIds.get(upload.photoSetId) ?? null
                : null,
              itemId: upload.itemId ? itemIds.get(upload.itemId) ?? null : null,
              name: upload.name,
              contentType: upload.contentType,
              size: upload.size,
              createdAt: upload.createdAt,
            })),
          );
        }
        return privateCopyResponse(snapshot, true);
      });
      res.json(CopyYardWorkspacePrivateDataResponse.parse(result));
    } catch (error) {
      await Promise.allSettled(
        copiedObjectPaths.map((objectPath) => objectStorageService.deleteObjectEntity(objectPath)),
      );
      if (error instanceof PrivateYardCopyError) {
        res.status(error.statusCode).json({ error: error.message });
        return;
      }
      req.log.error({ err: error, workspaceId }, "Failed to copy private yard into workspace");
      res.status(500).json({ error: "The private yard could not be copied. No source data was changed." });
    }
  },
);

router.get("/yard/items", async (req, res): Promise<void> => {
  const scope = await requireScope(req, res);
  if (!scope) return;
  const actorId = currentUserId(req);
  if (actorId) {
    await seedAdminCatalogDefaultsOnOwnCatalog({
      actorId,
      scope,
      isAdministrator: isPipeyardAdministrator,
      insertIfMissing: (rows) =>
        db
          .insert(yardItemsTable)
          .values(rows.map((row) => ({ ...row, workspaceId: null })))
          .onConflictDoNothing({
            target: [yardItemsTable.userId, yardItemsTable.vendor, yardItemsTable.sku],
            where: isNull(yardItemsTable.workspaceId),
          })
          .returning({ id: yardItemsTable.id }),
    });
  }
  const items = await db
    .select()
    .from(yardItemsTable)
    .where(itemScope(scope))
    .orderBy(asc(yardItemsTable.vendor), asc(yardItemsTable.sku));
  res.json(ListYardItemsResponse.parse(items));
});

router.get("/yard/items/supplied", async (req, res): Promise<void> => {
  const scope = await requireScope(req, res);
  if (!scope) return;
  res.json(ListSuppliedCatalogResponse.parse(listSuppliedCatalog()));
});

router.post("/yard/items", async (req, res): Promise<void> => {
  const scope = await requireScope(req, res);
  if (!scope) return;
  const parsed = CreateYardItemBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  processCheckpoint(req, "validated");
  processCheckpoint(req, "persistence-start");
  const item = await db.transaction(async (tx) => {
    if (!(await lockAttachableImages(tx, scope, parsed.data.images))) return null;
    const [created] = await tx
      .insert(yardItemsTable)
      .values({ ...parsed.data, userId: scope.userId, workspaceId: scope.workspaceId })
      .returning();
    return created!;
  });
  if (!item) {
    res.status(403).json({ error: "One or more images are not owned by you" });
    return;
  }
  processCheckpoint(req, "persistence-finished");
  res.status(201).json(CreateYardItemResponse.parse(item));
});

router.post("/yard/items/import-supplied", async (req, res): Promise<void> => {
  const scope = await requireScope(req, res);
  if (!scope) return;
  processCheckpoint(req, "persistence-start");
  const result = await importSuppliedCatalogForUser(scope.userId, (rows) =>
    db
      .insert(yardItemsTable)
      .values(rows.map((row) => ({ ...row, workspaceId: scope.workspaceId })))
      .onConflictDoNothing({
        target: scope.workspaceId
          ? [yardItemsTable.workspaceId, yardItemsTable.vendor, yardItemsTable.sku]
          : [yardItemsTable.userId, yardItemsTable.vendor, yardItemsTable.sku],
        where: scope.workspaceId ? undefined : isNull(yardItemsTable.workspaceId),
      })
      .returning({ id: yardItemsTable.id }),
  );
  processCheckpoint(req, "persistence-finished");
  res.json(ImportSuppliedCatalogResponse.parse(result));
});

router.post(
  "/yard/items/import",
  createCatalogImportEndpoint({
    getUserId: currentUserId,
    insertRows: async (userId, items) =>
      db.transaction(async (tx) =>
        tx
          .insert(yardItemsTable)
          .values(
            items.map((item) => ({
              ...item,
              expandedDescription: item.expandedDescription ?? null,
              idNotes: item.idNotes ?? null,
              images: [],
              userId,
            })),
          )
          .onConflictDoNothing({
            target: [yardItemsTable.userId, yardItemsTable.vendor, yardItemsTable.sku],
            where: isNull(yardItemsTable.workspaceId),
          })
          .returning({ vendor: yardItemsTable.vendor, sku: yardItemsTable.sku }),
      ),
  }),
);

router.patch("/yard/items/:itemId", async (req, res): Promise<void> => {
  const params = UpdateYardItemForAccountParams.safeParse(req.params);
  const parsed = UpdateYardItemForAccountBody.safeParse(req.body);
  if (!params.success || !parsed.success) {
    const invalidFields = parsed.error?.issues.flatMap(({ path: [field] }) =>
      typeof field === "string" && Object.hasOwn(UpdateYardItemForAccountBody.shape, field) ? [field] : [],
    ) ?? [];
    res.status(400).json({
      error: params.success ? "Invalid catalog item fields" : "Invalid catalog item ID",
      ...(params.success && { invalidFields: [...new Set(invalidFields)] }),
    });
    return;
  }
  const [existing] = await db
    .select({ userId: yardItemsTable.userId, workspaceId: yardItemsTable.workspaceId })
    .from(yardItemsTable)
    .where(eq(yardItemsTable.id, params.data.itemId))
    .limit(1);
  if (!existing) {
    res.status(404).json({ error: "Catalog item not found" });
    return;
  }
  const scope = await requireRecordScope(req, res, existing.userId, existing.workspaceId);
  if (!scope) return;
  processCheckpoint(req, "validated");
  processCheckpoint(req, "persistence-start");
  const item = await db.transaction(async (tx) => {
    if (!(await lockAttachableImages(tx, scope, parsed.data.images))) return null;
    const [updated] = await tx
      .update(yardItemsTable)
      .set(parsed.data)
      .where(and(eq(yardItemsTable.id, params.data.itemId), itemScope(scope)))
      .returning();
    return updated;
  });
  if (item === null) {
    res.status(403).json({ error: "One or more images are not owned by you" });
    return;
  }
  if (!item) {
    res.status(404).json({ error: "Catalog item not found" });
    return;
  }
  processCheckpoint(req, "persistence-finished");
  res.json(UpdateYardItemForAccountResponse.parse(item));
});

router.delete("/yard/items/:itemId", async (req, res): Promise<void> => {
  const params = DeleteYardItemForAccountParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const [itemToDelete] = await db
    .select({
      id: yardItemsTable.id,
      userId: yardItemsTable.userId,
      workspaceId: yardItemsTable.workspaceId,
    })
    .from(yardItemsTable)
    .where(eq(yardItemsTable.id, params.data.itemId))
    .limit(1);
  if (!itemToDelete) {
    res.status(404).json({ error: "Catalog item not found" });
    return;
  }
  const scope = await requireRecordScope(
    req,
    res,
    itemToDelete.userId,
    itemToDelete.workspaceId,
  );
  if (!scope) return;
  const outcome = await db.transaction(async (tx) => {
    // Hold the item lock through the reference checks and deletion. Count saves
    // take the same lock, so a committed history row cannot be cascaded away.
    const [lockedItem] = await tx
      .select({ id: yardItemsTable.id })
      .from(yardItemsTable)
      .where(and(eq(yardItemsTable.id, params.data.itemId), itemScope(scope)))
      .for("update");
    if (!lockedItem) return "missing";
    const [usedInCount] = await tx
      .select({ sessionId: countLinesTable.sessionId })
      .from(countLinesTable)
      .where(eq(countLinesTable.itemId, params.data.itemId))
      .limit(1);
    const [usedInLocationCount] = await tx
      .select({ itemId: countLocationLinesTable.itemId })
      .from(countLocationLinesTable)
      .where(eq(countLocationLinesTable.itemId, params.data.itemId))
      .limit(1);
    const [usedInPhotoSet] = await tx
      .select({ id: countPhotoSetsTable.id })
      .from(countPhotoSetsTable)
      .where(or(
        sql`${countPhotoSetsTable.pins} @> ${JSON.stringify([{ itemId: params.data.itemId }])}::jsonb`,
        sql`${countPhotoSetsTable.appliedTotals} @> ${JSON.stringify([{ itemId: params.data.itemId }])}::jsonb`,
      ))
      .limit(1);
    const [usedInYardMap] = await tx.select({ id: yardMapPinsTable.id }).from(yardMapPinsTable)
      .where(eq(yardMapPinsTable.itemId, lockedItem.id)).limit(1);
    if (usedInCount || usedInLocationCount || usedInPhotoSet || usedInYardMap) {
      return "used";
    }
    await tx
      .delete(yardItemsTable)
      .where(and(eq(yardItemsTable.id, lockedItem.id), itemScope(scope)));
    return "deleted";
  });
  if (outcome === "used") {
    res.status(409).json({
      error: "This item is in a saved count session and cannot be deleted.",
    });
    return;
  }
  if (outcome === "missing") {
    res.status(404).json({ error: "Catalog item not found" });
    return;
  }
  res.sendStatus(204);
});

router.get("/yard/sessions", async (req, res): Promise<void> => {
  const scope = await requireScope(req, res);
  if (!scope) return;
  const sessions = await db
    .select()
    .from(countSessionsTable)
    .where(sessionScope(scope))
    .orderBy(desc(countSessionsTable.countDate), desc(countSessionsTable.createdAt));
  const legacyRows = await db
    .select({
      line: countLinesTable,
      itemId: countLinesTable.itemId,
      sessionId: countLinesTable.sessionId,
      unitLength: yardItemsTable.unitLength,
      unitLengthSnapshot: countLinesTable.unitLengthSnapshot,
    })
    .from(countLinesTable)
    .innerJoin(yardItemsTable, eq(countLinesTable.itemId, yardItemsTable.id))
    .where(itemScope(scope));
  const locatedRows = await db
    .select({
      line: countLocationLinesTable,
      itemId: countLocationLinesTable.itemId,
      sessionId: countLocationsTable.sessionId,
      unitLength: yardItemsTable.unitLength,
      unitLengthSnapshot: countLocationLinesTable.unitLengthSnapshot,
    })
    .from(countLocationLinesTable)
    .innerJoin(countLocationsTable, eq(countLocationLinesTable.locationId, countLocationsTable.id))
    .innerJoin(yardItemsTable, eq(countLocationLinesTable.itemId, yardItemsTable.id))
    .where(itemScope(scope));
  const linesBySession = new Map<string, Array<{
    line: CountLineValues;
    itemId: string;
    unitLength: number;
    unitLengthSnapshot: number | null;
  }>>();
  for (const row of [...legacyRows, ...locatedRows]) {
    const sessionLines = linesBySession.get(row.sessionId) ?? [];
    sessionLines.push({
      line: row.line,
      itemId: row.itemId,
      unitLength: row.unitLength,
      unitLengthSnapshot: row.unitLengthSnapshot,
    });
    linesBySession.set(row.sessionId, sessionLines);
  }
  const totals = new Map<string, ReturnType<typeof calculateCountSessionTotals>>();
  for (const session of sessions) {
    totals.set(
      session.id,
      calculateCountSessionTotals(
        linesBySession.get(session.id) ?? [],
      ),
    );
  }
  res.json(
    ListCountSessionsResponse.parse(
      sessions.map((session) => ({
        ...session,
        ...(totals.get(session.id) ?? calculateCountSessionTotals([])),
      })),
    ),
  );
});

router.post("/yard/sessions", async (req, res): Promise<void> => {
  const scope = await requireScope(req, res);
  if (!scope) return;
  const parsed = CreateCountSessionBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const areaNames = (parsed.data.areaNames ?? []).map((name) => name.trim());
  const uniqueAreaNames = new Set(areaNames.map((name) => name.toLocaleLowerCase()));
  if (
    (parsed.data.countMethod === "areas_first" && areaNames.length === 0) ||
    (parsed.data.countMethod === "primary_only" && areaNames.length > 0) ||
    areaNames.some((name) => !name) ||
    uniqueAreaNames.size !== areaNames.length
  ) {
    res.status(400).json({ error: "Choose a valid count method and distinct, non-empty area names" });
    return;
  }
  const title = getCountSessionTitle(parsed.data.title, parsed.data.countDate);
  processCheckpoint(req, "validated");
  processCheckpoint(req, "persistence-start");
  const session = await db.transaction(async (tx) => {
    const [created] = await tx
      .insert(countSessionsTable)
      .values({
        title,
        countMethod: parsed.data.countMethod,
        countDate: parsed.data.countDate.toISOString().slice(0, 10),
        userId: scope.userId,
        workspaceId: scope.workspaceId,
      })
      .returning();
    const locations = await tx.insert(countLocationsTable).values([
      ...areaNames.map((name, position) => ({
        sessionId: created.id,
        name,
        kind: "area",
        position,
      })),
      {
        sessionId: created.id,
        name: "Primary location",
        kind: "primary",
        position: areaNames.length,
      },
    ]).returning();
    const firstLocation = locations[0];
    const [sessionWithLocation] = await tx
      .update(countSessionsTable)
      .set({ currentLocationId: firstLocation.id })
      .where(eq(countSessionsTable.id, created.id))
      .returning();
    return sessionWithLocation;
  });
  processCheckpoint(req, "persistence-finished");
  res.status(201).json(CreateCountSessionResponse.parse(session));
});

router.get("/yard/sessions/:sessionId", async (req, res): Promise<void> => {
  const params = GetCountSessionForAccountParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const [session] = await db
    .select()
    .from(countSessionsTable)
    .where(eq(countSessionsTable.id, params.data.sessionId))
    .limit(1);
  if (!session) {
    res.status(404).json({ error: "Count session not found" });
    return;
  }
  const scope = await requireRecordScope(req, res, session.userId, session.workspaceId);
  if (!scope || !matchesSelectedYard(req, res, session.workspaceId)) return;
  const legacyRows = await db
    .select({
      line: countLinesTable,
      revision: countRevision(countLinesTable),
      unitLength: yardItemsTable.unitLength,
      unitLengthSnapshot: countLinesTable.unitLengthSnapshot,
    })
    .from(countLinesTable)
    .innerJoin(yardItemsTable, eq(countLinesTable.itemId, yardItemsTable.id))
    .where(
      and(
        eq(countLinesTable.sessionId, session.id),
        itemScope(scope),
      ),
    )
    .orderBy(asc(yardItemsTable.vendor), asc(yardItemsTable.sku));
  const locations = await db
    .select()
    .from(countLocationsTable)
    .where(eq(countLocationsTable.sessionId, session.id))
    .orderBy(asc(countLocationsTable.position));
  const locatedRows = locations.length > 0
    ? await db
        .select({
          line: countLocationLinesTable,
          revision: countRevision(countLocationLinesTable),
          location: countLocationsTable,
          unitLength: yardItemsTable.unitLength,
          unitLengthSnapshot: countLocationLinesTable.unitLengthSnapshot,
        })
        .from(countLocationLinesTable)
        .innerJoin(countLocationsTable, eq(countLocationLinesTable.locationId, countLocationsTable.id))
        .innerJoin(yardItemsTable, eq(countLocationLinesTable.itemId, yardItemsTable.id))
        .where(and(eq(countLocationsTable.sessionId, session.id), itemScope(scope)))
        .orderBy(asc(yardItemsTable.vendor), asc(yardItemsTable.sku))
    : [];
  const lines = [
    ...legacyRows.map(({ line, revision, unitLength, unitLengthSnapshot }) => ({
      ...line, revision,
      itemId: line.itemId,
      locationId: null,
      locationName: "Primary location",
      locationKind: "primary" as const,
      ...calculateCountLineTotals(line, unitLength, unitLengthSnapshot),
    })),
    ...locatedRows.map(({ line, revision, location, unitLength, unitLengthSnapshot }) => ({
      ...line, revision,
      itemId: line.itemId,
      locationId: location.id,
      locationName: location.name,
      locationKind: location.kind as "area" | "primary" | "overstock" | "damaged",
      ...calculateCountLineTotals(line, unitLength, unitLengthSnapshot),
    })),
  ];
  const selectedWorkspace = req.get("x-workspace-id") ?? (typeof req.query.workspaceId === "string" ? req.query.workspaceId : null);
  const includeMapPins = req.query.userId === undefined && scope.userId === currentUserId(req) && scope.workspaceId === (selectedWorkspace || null);
  res.json(GetCountSessionForAccountResponse.parse({
    ...session,
    lines,
    mapPins: includeMapPins ? await listScopedSessionMapPins(scope, session.id) : [],
    locations: locations.length > 0
      ? [
          ...locations.map(({ id, name, kind, position, shelfId }) => ({ id, name, kind, position, shelfId })),
          ...(locations.some((location) => location.kind === "primary")
            ? []
            : [{
                id: null,
                name: "Primary location",
                kind: "primary" as const,
                position: locations.length,
              }]),
        ]
      : [{ id: null, name: "Primary location", kind: "primary", position: 0 }],
  }));
});

router.patch("/yard/sessions/:sessionId", async (req, res): Promise<void> => {
  const params = UpdateCountSessionForAccountParams.safeParse(req.params);
  const parsed = UpdateCountSessionForAccountBody.safeParse(req.body);
  if (!params.success || !parsed.success) {
    res.status(400).json({
      error: params.error?.message ?? parsed.error?.message ?? "Invalid request",
    });
    return;
  }
  const [existing] = await db
    .select({
      id: countSessionsTable.id,
      userId: countSessionsTable.userId,
      workspaceId: countSessionsTable.workspaceId,
    })
    .from(countSessionsTable)
    .where(eq(countSessionsTable.id, params.data.sessionId))
    .limit(1);
  if (!existing) {
    res.status(404).json({ error: "Count session not found" });
    return;
  }
  const scope = await requireRecordScope(req, res, existing.userId, existing.workspaceId);
  if (!scope || !matchesSelectedYard(req, res, existing.workspaceId)) return;
  processCheckpoint(req, "validated");
  processCheckpoint(req, "persistence-start");
  const result = await db.transaction(async (tx) => {
    const [lockedSession] = await tx
      .select()
      .from(countSessionsTable)
      .where(and(eq(countSessionsTable.id, existing.id), sessionScope(scope)))
      .for("update")
      .limit(1);
    if (!lockedSession || !(await lockCountingAccess(tx, scope))) return { ok: false as const, error: "Count session not found", status: 404 as const };
    const priorStatus = req.get("if-match");
    if ((priorStatus !== undefined && priorStatus !== `"${lockedSession.status}"`) ||
        (lockedSession.status === "completed" && parsed.data.currentLocationId !== undefined)) {
      return { ok: false as const, error: "Session status changed. Refresh and review it before trying again.", status: 409 as const };
    }
    const areaUpdateRequested =
      parsed.data.areaNames !== undefined ||
      parsed.data.areaOrder !== undefined ||
      parsed.data.areaKinds !== undefined;
    if (areaUpdateRequested && lockedSession.status !== "in_progress") {
      return { ok: false as const, error: "Completed count sessions are read-only", status: 409 as const };
    }
    if (areaUpdateRequested && parsed.data.status !== "in_progress") {
      return { ok: false as const, error: "Update areas before completing this count", status: 409 as const };
    }
    if (
      (parsed.data.areaOrder !== undefined || parsed.data.areaKinds !== undefined) &&
      parsed.data.areaNames === undefined
    ) {
      return { ok: false as const, error: "Area names are required when changing area order or type", status: 400 as const };
    }
    if (parsed.data.currentLocationId) {
      const [location] = await tx
        .select({ id: countLocationsTable.id })
        .from(countLocationsTable)
        .where(
          and(
            eq(countLocationsTable.id, parsed.data.currentLocationId),
            eq(countLocationsTable.sessionId, existing.id),
          ),
        );
      if (!location) return { ok: false as const, error: "Session location not found", status: 404 as const };
    }

    if (parsed.data.areaNames !== undefined) {
      const areaNames = parsed.data.areaNames.map((name) => name.trim());
      const uniqueAreaNames = new Set(areaNames.map((name) => name.toLocaleLowerCase()));
      if (
        areaNames.some((name) => !name) ||
        uniqueAreaNames.size !== areaNames.length
      ) {
        return { ok: false as const, error: "Area names must be distinct and non-empty", status: 400 as const };
      }

      const locations = await tx
        .select()
        .from(countLocationsTable)
        .where(eq(countLocationsTable.sessionId, existing.id))
        .orderBy(asc(countLocationsTable.position));
      const plan = planCountAreaUpdate(
        locations.filter(location => !location.shelfId),
        areaNames,
        parsed.data.areaOrder,
        parsed.data.areaKinds,
      );
      if (!plan.ok) return { ...plan };

      // Keep every existing area and the primary row's stable ID. Moving all
      // rows to temporary positions frees the unique position index while the
      // requested route order is rebuilt.
      for (const location of locations) {
        await tx
          .update(countLocationsTable)
          .set({ position: -location.position - 1 })
          .where(eq(countLocationsTable.id, location.id));
      }
      for (const area of plan.renamedAreas) {
        await tx
          .update(countLocationsTable)
          .set({ name: area.name, position: area.position })
          .where(eq(countLocationsTable.id, area.id));
      }
      if (plan.addedAreas.length > 0) {
        await tx.insert(countLocationsTable).values(
          plan.addedAreas.map(({ name, kind, position }) => ({
            sessionId: existing.id,
            name,
            kind,
            position,
          })),
        );
      }
      if (plan.primaryLocationId) {
        await tx
          .update(countLocationsTable)
          .set({ position: plan.primaryPosition })
          .where(eq(countLocationsTable.id, plan.primaryLocationId));
      }
      // Shelf-backed locations are not session areas. Preserve their IDs and
      // counts while placing them after the editable manual locations.
      const shelfLocations = locations.filter(location => location.shelfId);
      for (const [index, location] of shelfLocations.entries()) {
        await tx.update(countLocationsTable)
          .set({ position: plan.primaryPosition + (plan.primaryLocationId ? 1 : 0) + index })
          .where(eq(countLocationsTable.id, location.id));
      }
    }

    if (lockedSession.status === "in_progress" && parsed.data.status === "completed") {
      await freezeSessionMapSources(tx, scope, existing.id);
    }

    const [session] = await tx
      .update(countSessionsTable)
      .set({
        title: parsed.data.title,
        status: parsed.data.status,
        ...(parsed.data.currentLocationId !== undefined
          ? { currentLocationId: parsed.data.currentLocationId }
          : {}),
        ...(parsed.data.areaNames !== undefined && parsed.data.areaNames.length > 0
          ? { countMethod: "areas_first" }
          : {}),
      })
      .where(
        and(
          eq(countSessionsTable.id, existing.id),
          sessionScope(scope),
        ),
      )
      .returning();
    if (!session) return { ok: false as const, error: "Count session not found", status: 404 as const };
    return { ok: true as const, session };
  });
  if (!result.ok) {
    res.status(result.status).json({ error: result.error });
    return;
  }
  const { session } = result;
  processCheckpoint(req, "persistence-finished");
  res.json(UpdateCountSessionForAccountResponse.parse(session));
});

router.delete("/yard/sessions/:sessionId", async (req, res): Promise<void> => {
  const params = GetCountSessionForAccountParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const [existing] = await db
    .select({ userId: countSessionsTable.userId, workspaceId: countSessionsTable.workspaceId })
    .from(countSessionsTable)
    .where(eq(countSessionsTable.id, params.data.sessionId))
    .limit(1);
  if (!existing) {
    res.status(404).json({ error: "Count session not found" });
    return;
  }
  const scope = await requireRecordScope(req, res, existing.userId, existing.workspaceId);
  if (!scope) return;
  await db.transaction(async (tx) => {
    await tx.delete(countLinesTable).where(eq(countLinesTable.sessionId, params.data.sessionId));
    await tx
      .delete(countSessionsTable)
      .where(
        and(
          eq(countSessionsTable.id, params.data.sessionId),
          sessionScope(scope),
        ),
      );
  });
  res.sendStatus(204);
});

router.put(
  "/yard/sessions/:sessionId/items/:itemId",
  async (req, res): Promise<void> => {
    const params = SaveCountLineForAccountParams.safeParse(req.params);
    const parsed = SaveCountLineForAccountBody.safeParse(req.body);
    if (!params.success || !parsed.success) {
      res.status(400).json({
        error: params.error?.message ?? parsed.error?.message ?? "Invalid request",
      });
      return;
    }
    const [session] = await db
      .select({
        id: countSessionsTable.id,
        userId: countSessionsTable.userId,
        workspaceId: countSessionsTable.workspaceId,
        status: countSessionsTable.status,
      })
      .from(countSessionsTable)
      .where(eq(countSessionsTable.id, params.data.sessionId))
      .limit(1);
    if (!session) {
      res.status(404).json({ error: "Count session or catalog item not found" });
      return;
    }
    const scope = await requireRecordScope(req, res, session.userId, session.workspaceId);
    if (!scope || !matchesSelectedYard(req, res, session.workspaceId)) return;
    const [photoItem] = await db
      .select({ id: yardItemsTable.id })
      .from(yardItemsTable)
      .where(and(eq(yardItemsTable.id, params.data.itemId), itemScope(scope)));
    if (!photoItem) {
      res.status(404).json({ error: "Count session or catalog item not found" });
      return;
    }
    if (session.status !== "in_progress") {
      res.status(409).json({ error: "Completed count sessions are read-only" });
      return;
    }
    const initialLocations = await db
      .select({
        id: countLocationsTable.id,
        name: countLocationsTable.name,
        kind: countLocationsTable.kind,
        position: countLocationsTable.position,
      })
      .from(countLocationsTable)
      .where(eq(countLocationsTable.sessionId, session.id));
    if (!canWriteLegacyPrimaryLine(initialLocations)) {
      res.status(409).json({ error: "Save this count with its session location" });
      return;
    }
    if (
      !(await validateCountEntryPhotos(
        scope,
        session.id,
        null,
        photoItem.id,
        parsed.data.entryPhotos,
        res,
        db,
      ))
    ) {
      return;
    }
    processCheckpoint(req, "persistence-start");
    const result = await mutateInProgressSession(
      scope, session.id, "Count session or catalog item not found",
      async (tx) => {
      const [item] = await tx
        .select({ id: yardItemsTable.id, unitLength: yardItemsTable.unitLength })
        .from(yardItemsTable)
        .where(
          and(
            eq(yardItemsTable.id, params.data.itemId),
            itemScope(scope),
          ),
        )
        .for("update");
      if (!item) {
        res.status(404).json({ error: "Count session or catalog item not found" });
        return;
      }
      const locations = await tx
        .select({
          id: countLocationsTable.id,
          name: countLocationsTable.name,
          kind: countLocationsTable.kind,
          position: countLocationsTable.position,
        })
        .from(countLocationsTable)
        .where(eq(countLocationsTable.sessionId, session.id));
      if (!canWriteLegacyPrimaryLine(locations)) {
        res.status(409).json({ error: "Save this count with its session location" });
        return;
      }
      const [current] = await tx.select({ revision: countRevision(countLinesTable) }).from(countLinesTable).where(and(eq(countLinesTable.sessionId, session.id), eq(countLinesTable.itemId, item.id)));
      if (!matchesCountRevision(req, res, scope, current?.revision)) return;
      const [line] = await tx
        .insert(countLinesTable)
        .values({
          ...parsed.data,
          sessionId: session.id,
          itemId: item.id,
          unitLengthSnapshot: item.unitLength,
        })
        .onConflictDoUpdate({
          target: [countLinesTable.sessionId, countLinesTable.itemId],
          set: {
            ...parsed.data,
            unitLengthSnapshot: sql`coalesce(${countLinesTable.unitLengthSnapshot}, ${item.unitLength})`,
            updatedAt: new Date(),
          },
        })
        .returning({ ...getTableColumns(countLinesTable), revision: countRevision(countLinesTable) });
      return SaveCountLineForAccountResponse.parse({
        ...line,
        locationId: null,
        locationName: "Primary location",
        locationKind: "primary",
        ...calculateCountLineTotals(
          line,
          item.unitLength,
          line.unitLengthSnapshot,
        ),
      });
      },
    );
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    if (result.value) { processCheckpoint(req, "persistence-finished"); res.json(result.value); }
  },
);

router.put(
  "/yard/sessions/:sessionId/locations/:locationId/items/:itemId",
  async (req, res): Promise<void> => {
    const params = SaveLocationCountLineForAccountParams.safeParse(req.params);
    const parsed = SaveCountLineForAccountBody.safeParse(req.body);
    if (!params.success || !parsed.success) {
      res.status(400).json({
        error: params.error?.message ?? parsed.error?.message ?? "Invalid request",
      });
      return;
    }
    const [session] = await db
      .select({
        id: countSessionsTable.id,
        userId: countSessionsTable.userId,
        workspaceId: countSessionsTable.workspaceId,
        status: countSessionsTable.status,
      })
      .from(countSessionsTable)
      .where(eq(countSessionsTable.id, params.data.sessionId))
      .limit(1);
    if (!session) {
      res.status(404).json({ error: "Count session, location, or catalog item not found" });
      return;
    }
    const scope = await requireRecordScope(req, res, session.userId, session.workspaceId);
    if (!scope || !matchesSelectedYard(req, res, session.workspaceId)) return;
    const [initialLocation] = await db
      .select()
      .from(countLocationsTable)
      .where(
        and(
          eq(countLocationsTable.id, params.data.locationId),
          eq(countLocationsTable.sessionId, params.data.sessionId),
        ),
      );
    const [photoItem] = await db
      .select({ id: yardItemsTable.id })
      .from(yardItemsTable)
      .where(and(eq(yardItemsTable.id, params.data.itemId), itemScope(scope)));
    if (!initialLocation || !photoItem) {
      res.status(404).json({ error: "Count session, location, or catalog item not found" });
      return;
    }
    if (initialLocation.shelfId) {
      const activeScope = await requireScope(req, res);
      if (!activeScope) return;
      if (activeScope.workspaceId !== session.workspaceId ||
          (!session.workspaceId && activeScope.userId !== session.userId)) {
        res.status(404).json({ error: "Shelf count is not in the active Yard" }); return;
      }
    }
    if (session.status !== "in_progress") {
      res.status(409).json({ error: "Completed count sessions are read-only" });
      return;
    }
    if (
      !(await validateCountEntryPhotos(
        scope,
        session.id,
        initialLocation.id,
        photoItem.id,
        parsed.data.entryPhotos,
        res,
        db,
      ))
    ) {
      return;
    }
    processCheckpoint(req, "persistence-start");
    const result = await mutateInProgressSession(
      scope, session.id, "Count session, location, or catalog item not found",
      async (tx) => {
      const [location] = await tx
        .select()
        .from(countLocationsTable)
        .where(
          and(
            eq(countLocationsTable.id, params.data.locationId),
            eq(countLocationsTable.sessionId, params.data.sessionId),
          ),
        );
      if (location?.shelfId) {
        const [shelf] = await tx.select({ id: yardShelvesTable.id }).from(yardShelvesTable)
          .where(and(eq(yardShelvesTable.id, location.shelfId), shelfScope(scope), isNull(yardShelvesTable.retiredAt)))
          .for("update");
        if (!shelf) {
          res.status(404).json({ error: "Shelf is retired or unavailable in this Yard. Scan an active shelf." }); return;
        }
      }
      const [item] = await tx
        .select({ id: yardItemsTable.id, unitLength: yardItemsTable.unitLength })
        .from(yardItemsTable)
        .where(and(eq(yardItemsTable.id, params.data.itemId), itemScope(scope)))
        .for("update");
      if (!location || !item) {
        res.status(404).json({ error: "Count session, location, or catalog item not found" });
        return;
      }
      const [current] = await tx.select({ revision: countRevision(countLocationLinesTable) }).from(countLocationLinesTable).where(and(eq(countLocationLinesTable.locationId, location.id), eq(countLocationLinesTable.itemId, item.id)));
      if (!matchesCountRevision(req, res, scope, current?.revision)) return;
      const [line] = await tx
        .insert(countLocationLinesTable)
        .values({
          ...parsed.data,
          locationId: location.id,
          itemId: item.id,
          unitLengthSnapshot: item.unitLength,
        })
        .onConflictDoUpdate({
          target: [countLocationLinesTable.locationId, countLocationLinesTable.itemId],
          set: {
            ...parsed.data,
            unitLengthSnapshot: sql`coalesce(${countLocationLinesTable.unitLengthSnapshot}, ${item.unitLength})`,
            updatedAt: new Date(),
          },
        })
        .returning({ ...getTableColumns(countLocationLinesTable), revision: countRevision(countLocationLinesTable) });
      return SaveLocationCountLineForAccountResponse.parse({
        ...line,
        locationId: location.id,
        locationName: location.name,
        locationKind: location.kind,
        ...calculateCountLineTotals(
          line,
          item.unitLength,
          line.unitLengthSnapshot,
        ),
      });
      },
    );
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    if (result.value) { processCheckpoint(req, "persistence-finished"); res.json(result.value); }
  },
);

router.delete(
  "/yard/sessions/:sessionId/locations/:locationId/items/:itemId",
  async (req, res): Promise<void> => {
    const params = DeleteLocationCountLineForAccountParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    const [session] = await db
      .select({
        id: countSessionsTable.id,
        userId: countSessionsTable.userId,
        workspaceId: countSessionsTable.workspaceId,
        status: countSessionsTable.status,
      })
      .from(countSessionsTable)
      .where(eq(countSessionsTable.id, params.data.sessionId))
      .limit(1);
    if (!session) {
      res.status(404).json({ error: "Count session, location, or catalog item not found" });
      return;
    }
    const scope = await requireRecordScope(req, res, session.userId, session.workspaceId);
    if (!scope || !matchesSelectedYard(req, res, session.workspaceId)) return;
    const [location] = await db
      .select({ id: countLocationsTable.id })
      .from(countLocationsTable)
      .where(
        and(
          eq(countLocationsTable.id, params.data.locationId),
          eq(countLocationsTable.sessionId, session.id),
        ),
      )
      .limit(1);
    const [item] = await db
      .select({ id: yardItemsTable.id })
      .from(yardItemsTable)
      .where(and(eq(yardItemsTable.id, params.data.itemId), itemScope(scope)))
      .limit(1);
    if (!location || !item) {
      res.status(404).json({ error: "Count session, location, or catalog item not found" });
      return;
    }
    if (session.status !== "in_progress") {
      res.status(409).json({ error: "Completed count sessions are read-only" });
      return;
    }
    const result = await mutateInProgressSession(
      scope, session.id, "Count session, location, or catalog item not found",
      async (tx) => {
      const [current] = await tx.select({ revision: countRevision(countLocationLinesTable) }).from(countLocationLinesTable).where(and(eq(countLocationLinesTable.locationId, location.id), eq(countLocationLinesTable.itemId, item.id)));
      if (!matchesCountRevision(req, res, scope, current?.revision)) return;
      await tx.delete(countLocationLinesTable).where(and(eq(countLocationLinesTable.locationId, location.id), eq(countLocationLinesTable.itemId, item.id)));
      },
    );
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    if (!res.headersSent) res.sendStatus(204);
  },
);

router.delete(
  "/yard/sessions/:sessionId/items/:itemId",
  async (req, res): Promise<void> => {
    const params = SaveCountLineForAccountParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    const [session] = await db
      .select({
        id: countSessionsTable.id,
        userId: countSessionsTable.userId,
        workspaceId: countSessionsTable.workspaceId,
        status: countSessionsTable.status,
      })
      .from(countSessionsTable)
      .where(eq(countSessionsTable.id, params.data.sessionId))
      .limit(1);
    if (!session) {
      res.status(404).json({ error: "Count session or catalog item not found" });
      return;
    }
    const scope = await requireRecordScope(req, res, session.userId, session.workspaceId);
    if (!scope || !matchesSelectedYard(req, res, session.workspaceId)) return;
    if (session.status !== "in_progress") {
      res.status(409).json({ error: "Completed count sessions are read-only" });
      return;
    }
    const [item] = await db
      .select({ id: yardItemsTable.id })
      .from(yardItemsTable)
      .where(
        and(
          eq(yardItemsTable.id, params.data.itemId),
          itemScope(scope),
        ),
      )
      .limit(1);
    if (!item) {
      res.status(404).json({ error: "Count session or catalog item not found" });
      return;
    }
    const result = await mutateInProgressSession(
      scope, session.id, "Count session or catalog item not found",
      async (tx) => {
      const [current] = await tx.select({ revision: countRevision(countLinesTable) }).from(countLinesTable).where(and(eq(countLinesTable.sessionId, session.id), eq(countLinesTable.itemId, item.id)));
      if (!matchesCountRevision(req, res, scope, current?.revision)) return;
      await tx.delete(countLinesTable).where(and(eq(countLinesTable.sessionId, session.id), eq(countLinesTable.itemId, item.id)));
      },
    );
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    if (!res.headersSent) res.sendStatus(204);
  },
);

router.get("/yard/summary", async (req, res): Promise<void> => {
  const scope = await requireScope(req, res);
  if (!scope) return;
  const [items, sessions] = await Promise.all([
    db
      .select({ id: yardItemsTable.id })
      .from(yardItemsTable)
      .where(itemScope(scope)),
    db
      .select()
      .from(countSessionsTable)
      .where(sessionScope(scope))
      .orderBy(desc(countSessionsTable.countDate), desc(countSessionsTable.createdAt)),
  ]);
  const latestSession = sessions[0] ?? null;
  const [legacyRows, locatedRows, activeSessions] = await Promise.all([
    latestSession
      ? db
          .select({
            line: countLinesTable,
            itemId: countLinesTable.itemId,
            unitLength: yardItemsTable.unitLength,
            unitLengthSnapshot: countLinesTable.unitLengthSnapshot,
          })
          .from(countLinesTable)
          .innerJoin(yardItemsTable, eq(countLinesTable.itemId, yardItemsTable.id))
          .where(and(eq(countLinesTable.sessionId, latestSession.id), itemScope(scope)))
      : Promise.resolve([]),
    latestSession
      ? db
          .select({
            line: countLocationLinesTable,
            itemId: countLocationLinesTable.itemId,
            unitLength: yardItemsTable.unitLength,
            unitLengthSnapshot: countLocationLinesTable.unitLengthSnapshot,
          })
          .from(countLocationLinesTable)
          .innerJoin(countLocationsTable, eq(countLocationLinesTable.locationId, countLocationsTable.id))
          .innerJoin(yardItemsTable, eq(countLocationLinesTable.itemId, yardItemsTable.id))
          .where(and(eq(countLocationsTable.sessionId, latestSession.id), itemScope(scope)))
      : Promise.resolve([]),
    db
      .select({ id: countSessionsTable.id })
      .from(countSessionsTable)
      .where(
        and(
          sessionScope(scope),
          eq(countSessionsTable.status, "in_progress"),
        ),
      ),
  ]);
  const sessionTotals = calculateCountSessionTotals([
    ...legacyRows,
    ...locatedRows,
  ]);
  const catalogItemCount = latestSession
    ? sessionTotals.catalogItemCount
    : items.length;
  const summary = latestSession
    ? {
        ...latestSession,
        catalogItemCount,
        countedItemCount: sessionTotals.countedItemCount,
        totalPieces: sessionTotals.totalPieces,
        totalLinearFeet: sessionTotals.totalLinearFeet,
      }
    : null;
  res.json(
    GetYardSummaryResponse.parse({
      catalogItemCount: items.length,
      activeSessionCount: activeSessions.length,
      latestSession: summary,
      totalPieces: sessionTotals.totalPieces,
    }),
  );
});

router.get(
  "/yard/sessions/:sessionId/photo-sets",
  async (req, res): Promise<void> => {
    const params = ListCountPhotoSetsParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    const [session] = await db
      .select({
        id: countSessionsTable.id,
        userId: countSessionsTable.userId,
        workspaceId: countSessionsTable.workspaceId,
      })
      .from(countSessionsTable)
      .where(eq(countSessionsTable.id, params.data.sessionId))
      .limit(1);
    if (!session) {
      res.status(404).json({ error: "Count session not found" });
      return;
    }
    const scope = await requireRecordScope(req, res, session.userId, session.workspaceId);
    if (!scope || !matchesSelectedYard(req, res, session.workspaceId)) return;
    const photoSets = await db
      .select({ ...getTableColumns(countPhotoSetsTable), revision: countRevision(countPhotoSetsTable) })
      .from(countPhotoSetsTable)
      .where(eq(countPhotoSetsTable.sessionId, session.id))
      .orderBy(asc(countPhotoSetsTable.createdAt), asc(countPhotoSetsTable.id));
    res.json(ListCountPhotoSetsResponse.parse(photoSets));
  },
);

router.post(
  "/yard/sessions/:sessionId/photo-sets",
  async (req, res): Promise<void> => {
    const params = CreateCountPhotoSetParams.safeParse(req.params);
    const parsed = CreateCountPhotoSetBody.safeParse(req.body);
    if (!params.success || !parsed.success) {
      res.status(400).json({
        error: params.error?.message ?? parsed.error?.message ?? "Invalid request",
      });
      return;
    }
    const [session] = await db
      .select({
        id: countSessionsTable.id,
        userId: countSessionsTable.userId,
        workspaceId: countSessionsTable.workspaceId,
      })
      .from(countSessionsTable)
      .where(eq(countSessionsTable.id, params.data.sessionId))
      .limit(1);
    if (!session) {
      res.status(404).json({ error: "Count session not found" });
      return;
    }
    const scope = await requireRecordScope(req, res, session.userId, session.workspaceId);
    if (!scope || !matchesSelectedYard(req, res, session.workspaceId)) return;
    const input = parsed.data;
    const captureId = req.get("idempotency-key");
    if (captureId !== undefined && !UUID_PATTERN.test(captureId)) {
      res.status(400).json({ error: "Invalid photo capture reservation" });
      return;
    }
    if (input.photos.length > 0 || input.pins.length > 0) {
      res.status(400).json({ error: "Create the empty photo set first, then add protected photos and pins." });
      return;
    }
    if (!input.title.trim()) {
      res.status(400).json({ error: "Photo set names must contain non-space characters" });
      return;
    }
    processCheckpoint(req, "validated");
    processCheckpoint(req, "persistence-start");
    const result = await mutateInProgressSession(
      scope,
      session.id,
      "Count session not found",
      async (tx) => {
        if (input.locationId) {
          const [location] = await tx
            .select({ id: countLocationsTable.id })
            .from(countLocationsTable)
            .where(and(
              eq(countLocationsTable.id, input.locationId),
              eq(countLocationsTable.sessionId, session.id),
            ))
            .limit(1);
          if (!location) return { error: "not_found" as const };
        }
        const [photoSet] = await tx
          .insert(countPhotoSetsTable)
          .values({
            ...(captureId ? { id: captureId } : {}),
            sessionId: session.id,
            locationId: input.locationId,
            title: input.title.trim(),
            compositionMode: input.compositionMode,
            photos: [],
            pins: [],
            appliedTotals: [],
          })
          .onConflictDoNothing({ target: countPhotoSetsTable.id })
          .returning({ ...getTableColumns(countPhotoSetsTable), revision: countRevision(countPhotoSetsTable) });
        if (!photoSet && captureId) {
          const [existing] = await tx
            .select({ ...getTableColumns(countPhotoSetsTable), revision: countRevision(countPhotoSetsTable) })
            .from(countPhotoSetsTable)
            .where(and(eq(countPhotoSetsTable.id, captureId), eq(countPhotoSetsTable.sessionId, session.id)))
            .limit(1);
          if (existing?.locationId === input.locationId && existing.title === input.title.trim() &&
              existing.compositionMode === input.compositionMode && !existing.photos.length && !existing.pins.length &&
              !existing.appliedTotals.length) return { photoSet: existing };
        }
        if (!photoSet) return { error: "reservation_conflict" as const };
        return { photoSet };
      },
    );
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    if (res.headersSent) return;
    if ("error" in result.value) {
      if (result.value.error === "reservation_conflict") {
        res.status(409).json({ code: "count_conflict", error: "Photo capture reservation does not match" });
      } else res.status(404).json({ error: "Session location not found" });
      return;
    }
    processCheckpoint(req, "persistence-finished");
    res.status(201).json(CreateCountPhotoSetResponse.parse(result.value.photoSet));
  },
);

router.put(
  "/yard/photo-sets/:photoSetId",
  async (req, res): Promise<void> => {
    const params = UpdateCountPhotoSetParams.safeParse(req.params);
    const parsed = UpdateCountPhotoSetBody.safeParse(req.body);
    if (!params.success || !parsed.success) {
      res.status(400).json({
        error: params.error?.message ?? parsed.error?.message ?? "Invalid request",
      });
      return;
    }
    const [initialSet] = await db
      .select()
      .from(countPhotoSetsTable)
      .where(eq(countPhotoSetsTable.id, params.data.photoSetId))
      .limit(1);
    if (!initialSet) {
      res.status(404).json({ error: "Photo set not found" });
      return;
    }
    const [session] = await db
      .select({
        id: countSessionsTable.id,
        userId: countSessionsTable.userId,
        workspaceId: countSessionsTable.workspaceId,
      })
      .from(countSessionsTable)
      .where(eq(countSessionsTable.id, initialSet.sessionId))
      .limit(1);
    if (!session) {
      res.status(404).json({ error: "Photo set not found" });
      return;
    }
    const scope = await requireRecordScope(req, res, session.userId, session.workspaceId);
    if (!scope || !matchesSelectedYard(req, res, session.workspaceId)) return;
    const input = parsed.data;
    if (
      input.locationId !== initialSet.locationId ||
      input.photos.some((photo, index) => photo.position !== index) ||
      input.photos.some((photo) => photo.x + photo.width > 100 || photo.y + photo.height > 100) ||
      new Set(input.pins.map((pin) => pin.id)).size !== input.pins.length
    ) {
      res.status(400).json({ error: "Photo order, pin identifiers, and location scope must be valid" });
      return;
    }
    if (!input.title.trim() || input.pins.some((pin) => !pin.label.trim())) {
      res.status(400).json({ error: "Photo set and pin labels must contain non-space characters" });
      return;
    }
    let totals;
    try {
      totals = sumPhotoPinTotals(input.pins);
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : "Invalid pin quantities" });
      return;
    }
    if (!(await validatePhotoSetPins(scope, input.pins.map((pin) => pin.itemId)))) {
      res.status(404).json({ error: "Catalog item not found" });
      return;
    }
    const photoUploads = await validatePhotoSetImages(
      scope,
      session.id,
      initialSet.locationId,
      initialSet.id,
      input.photos.map((photo) => photo.objectPath),
      res,
      db,
    );
    if (!photoUploads) return;

    processCheckpoint(req, "validated");
    processCheckpoint(req, "persistence-start");
    const result = await mutateInProgressSession(
      scope,
      session.id,
      "Photo set not found",
      async (tx) => {
        const [photoSet] = await tx
          .select({ ...getTableColumns(countPhotoSetsTable), revision: countRevision(countPhotoSetsTable) })
          .from(countPhotoSetsTable)
          .where(eq(countPhotoSetsTable.id, initialSet.id))
          .for("update")
          .limit(1);
        if (!photoSet || photoSet.sessionId !== session.id) {
          return { error: "not_found" as const };
        }
        if (!matchesCountRevision(req, res, scope, photoSet.revision)) return { error: "conflict" as const };
        // Legacy byte checks ran before the transaction. New snapshots are
        // created under the grant lock so cleanup cannot race the copy.
        if (!(await lockAttachableImages(tx, scope, input.photos.map((photo) => photo.objectPath)))) {
          res.status(409).json({ error: "One or more photo uploads expired. Upload them again before saving." });
          return { error: "conflict" as const };
        }
        const mappedItemIds = [...new Set(input.pins.map((pin) => pin.itemId))];
        if (mappedItemIds.length > 0) {
          const lockedItems = await tx
            .select({ id: yardItemsTable.id })
            .from(yardItemsTable)
            .where(and(itemScope(scope), inArray(yardItemsTable.id, mappedItemIds)))
            .for("update");
          if (lockedItems.length !== mappedItemIds.length) {
            return { error: "not_found" as const };
          }
        }
        // Wait for every in-flight copy before releasing the grant locks, even
        // when one provider request fails.
        const verified = await Promise.allSettled(photoUploads.filter(upload => isPhotoSetImagePath(upload.objectPath))
          .map(upload => objectStorageService.verifyAndSavePhotoSetImage(upload.objectPath, upload.size, upload.contentType)));
        for (const result of verified) if (result.status === "rejected") throw result.reason;
        if (verified.some(result => result.status === "fulfilled" && !result.value)) {
          res.status(400).json({ error: "One or more photos are missing or are not valid JPG, PNG, or WEBP images" });
          return { error: "invalid_image" as const };
        }
        const [updated] = await tx
          .update(countPhotoSetsTable)
          .set({
            title: input.title.trim(),
            compositionMode: input.compositionMode,
            photos: input.photos,
            pins: input.pins.map((pin) => ({ ...pin, label: pin.label.trim() })),
            updatedAt: new Date(),
          })
          .where(eq(countPhotoSetsTable.id, photoSet.id))
          .returning({ ...getTableColumns(countPhotoSetsTable), revision: countRevision(countPhotoSetsTable) });
        return { photoSet: updated, totals };
      },
    );
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    if (res.headersSent) return;
    if ("error" in result.value) {
      res.status(404).json({ error: "Photo set not found" });
      return;
    }
    processCheckpoint(req, "persistence-finished");
    res.json(UpdateCountPhotoSetResponse.parse(result.value.photoSet));
  },
);

router.delete(
  "/yard/photo-sets/:photoSetId",
  async (req, res): Promise<void> => {
    const params = DeleteCountPhotoSetParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    const [photoSet] = await db
      .select()
      .from(countPhotoSetsTable)
      .where(eq(countPhotoSetsTable.id, params.data.photoSetId))
      .limit(1);
    if (!photoSet) {
      res.status(404).json({ error: "Photo set not found" });
      return;
    }
    const [session] = await db
      .select({
        id: countSessionsTable.id,
        userId: countSessionsTable.userId,
        workspaceId: countSessionsTable.workspaceId,
      })
      .from(countSessionsTable)
      .where(eq(countSessionsTable.id, photoSet.sessionId))
      .limit(1);
    if (!session) {
      res.status(404).json({ error: "Photo set not found" });
      return;
    }
    const scope = await requireRecordScope(req, res, session.userId, session.workspaceId);
    if (!scope || !matchesSelectedYard(req, res, session.workspaceId)) return;
    const result = await mutateInProgressSession(
      scope,
      session.id,
      "Photo set not found",
      async (tx) => {
        const [lockedSet] = await tx
          .select({
            id: countPhotoSetsTable.id,
            appliedTotals: countPhotoSetsTable.appliedTotals,
            revision: countRevision(countPhotoSetsTable),
          })
          .from(countPhotoSetsTable)
          .where(and(
            eq(countPhotoSetsTable.id, photoSet.id),
            eq(countPhotoSetsTable.sessionId, session.id),
          ))
          .for("update")
          .limit(1);
        if (!lockedSet) return { error: "not_found" as const };
        if (!matchesCountRevision(req, res, scope, lockedSet.revision)) return { error: "conflict" as const };
        if (lockedSet.appliedTotals.some((total) => total.quantity > 0)) {
          return { error: "applied" as const };
        }
        const [deleted] = await tx
          .delete(countPhotoSetsTable)
          .where(and(
            eq(countPhotoSetsTable.id, photoSet.id),
            eq(countPhotoSetsTable.sessionId, session.id),
          ))
          .returning({ id: countPhotoSetsTable.id });
        return deleted;
      },
    );
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    if (!result.value) {
      res.status(404).json({ error: "Photo set not found" });
      return;
    }
    if (res.headersSent) return;
    if ("error" in result.value) {
      const conflict = result.value.error === "applied";
      res.status(conflict ? 409 : 404).json({
        error: conflict
          ? "Apply zero totals before deleting a photo set with applied count quantities."
          : "Photo set not found",
      });
      return;
    }
    res.sendStatus(204);
  },
);

router.post(
  "/yard/photo-sets/:photoSetId/apply",
  async (req, res): Promise<void> => {
    const params = ApplyCountPhotoSetParams.safeParse(req.params);
    const review = ApplyCountPhotoSetBody.safeParse(req.body);
    if (req.body !== undefined && !review.success) { res.status(400).json({ error: "Invalid photo review" }); return; }
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    const [initialSet] = await db
      .select()
      .from(countPhotoSetsTable)
      .where(eq(countPhotoSetsTable.id, params.data.photoSetId))
      .limit(1);
    if (!initialSet) {
      res.status(404).json({ error: "Photo set not found" });
      return;
    }
    const [session] = await db
      .select({
        id: countSessionsTable.id,
        userId: countSessionsTable.userId,
        workspaceId: countSessionsTable.workspaceId,
      })
      .from(countSessionsTable)
      .where(eq(countSessionsTable.id, initialSet.sessionId))
      .limit(1);
    if (!session) {
      res.status(404).json({ error: "Photo set not found" });
      return;
    }
    const scope = await requireRecordScope(req, res, session.userId, session.workspaceId);
    if (!scope || !matchesSelectedYard(req, res, session.workspaceId)) return;
    const result = await mutateInProgressSession(
      scope,
      session.id,
      "Photo set not found",
      async (tx) => {
        const [photoSet] = await tx
          .select({ ...getTableColumns(countPhotoSetsTable), revision: countRevision(countPhotoSetsTable) })
          .from(countPhotoSetsTable)
          .where(eq(countPhotoSetsTable.id, initialSet.id))
          .for("update")
          .limit(1);
        if (!photoSet || photoSet.sessionId !== session.id) {
          return { error: "not_found" as const };
        }
        if (!matchesCountRevision(req, res, scope, photoSet.revision)) return { error: "conflict" as const };
        let targetKind: "primarySingles" | "overstockSingles" | "damagedSingles" = "primarySingles";
        if (photoSet.locationId) {
          const [location] = await tx
            .select({ id: countLocationsTable.id, kind: countLocationsTable.kind })
            .from(countLocationsTable)
            .where(and(
              eq(countLocationsTable.id, photoSet.locationId),
              eq(countLocationsTable.sessionId, session.id),
            ))
            .limit(1);
          if (!location) return { error: "not_found" as const };
          if (location.kind === "overstock") targetKind = "overstockSingles";
          if (location.kind === "damaged") targetKind = "damagedSingles";
        }
        let nextTotals;
        try {
          nextTotals = sumPhotoPinTotals(photoSet.pins);
        } catch (error) {
          return { error: error instanceof Error ? error.message : "Invalid pin quantities" };
        }
        const mappedIds = [...new Set([
          ...nextTotals.map((total) => total.itemId),
          ...photoSet.appliedTotals.map((total) => total.itemId),
        ])];
        const catalogItems = mappedIds.length === 0 ? [] : await tx
          .select({ id: yardItemsTable.id, unitLength: yardItemsTable.unitLength })
          .from(yardItemsTable)
          .where(and(itemScope(scope), inArray(yardItemsTable.id, mappedIds)))
          .orderBy(asc(yardItemsTable.id)).for("update");
        if (catalogItems.length !== mappedIds.length) return { error: "not_found" as const };
        const existingRows = mappedIds.length === 0
          ? []
          : photoSet.locationId
            ? await tx
                .select({
                  itemId: countLocationLinesTable.itemId,
                  revision: countRevision(countLocationLinesTable),
                  unitLengthSnapshot: countLocationLinesTable.unitLengthSnapshot,
                  primarySingles: countLocationLinesTable.primarySingles,
                  overstockSingles: countLocationLinesTable.overstockSingles,
                  damagedSingles: countLocationLinesTable.damagedSingles,
                })
                .from(countLocationLinesTable)
                .where(and(
                  eq(countLocationLinesTable.locationId, photoSet.locationId),
                  inArray(countLocationLinesTable.itemId, mappedIds),
                ))
            : await tx
                .select({
                  itemId: countLinesTable.itemId,
                  revision: countRevision(countLinesTable),
                  unitLengthSnapshot: countLinesTable.unitLengthSnapshot,
                  primarySingles: countLinesTable.primarySingles,
                  overstockSingles: countLinesTable.overstockSingles,
                  damagedSingles: countLinesTable.damagedSingles,
                })
                .from(countLinesTable)
                .where(and(
                  eq(countLinesTable.sessionId, session.id),
                  inArray(countLinesTable.itemId, mappedIds),
                ));
        if (scope.workspaceId || req.get("if-match") !== undefined || review.success) {
          const reviewed = new Map(review.success ? review.data.lines.map(line => [line.itemId, line]) : []);
          const saved = new Map(existingRows.map(line => [line.itemId, line]));
          if (!review.success || reviewed.size !== mappedIds.length || reviewed.size !== review.data.lines.length ||
              catalogItems.some(item => {
                const baseline = reviewed.get(item.id);
                const row = saved.get(item.id);
                return !baseline || baseline.revision !== (row?.revision ?? "absent") ||
                  baseline.unitLength !== (row?.unitLengthSnapshot ?? item.unitLength);
              })) {
            res.status(409).json({ code: "count_conflict", error: "Count inputs changed. Review the current counts before applying photo totals again." });
            return { error: "conflict" as const };
          }
        }
        let plan;
        try {
          plan = calculatePhotoPinApplyPlan(
            nextTotals,
            photoSet.appliedTotals,
            new Map(existingRows.flatMap((row) => [
              [`${row.itemId}:primarySingles`, row.primarySingles] as const,
              [`${row.itemId}:overstockSingles`, row.overstockSingles] as const,
              [`${row.itemId}:damagedSingles`, row.damagedSingles] as const,
            ])),
            targetKind,
            photoSet.appliedCountKind,
          );
        } catch (error) {
          return { error: error instanceof Error ? error.message : "Invalid pin total adjustment" };
        }
        const itemsById = new Map(catalogItems.map(item => [item.id, item]));
        for (const entry of plan) {
          const item = itemsById.get(entry.itemId)!;
          if (photoSet.locationId) {
            await tx
              .insert(countLocationLinesTable)
              .values({
                locationId: photoSet.locationId,
                itemId: entry.itemId,
                primarySingles: entry.kind === "primarySingles" ? entry.quantity : 0,
                overstockSingles: entry.kind === "overstockSingles" ? entry.quantity : 0,
                damagedSingles: entry.kind === "damagedSingles" ? entry.quantity : 0,
                unitLengthSnapshot: item.unitLength,
              })
              .onConflictDoUpdate({
                target: [countLocationLinesTable.locationId, countLocationLinesTable.itemId],
                set: {
                  [entry.kind]: entry.quantity,
                  unitLengthSnapshot: sql`coalesce(${countLocationLinesTable.unitLengthSnapshot}, ${item.unitLength})`,
                  updatedAt: new Date(),
                },
              });
          } else {
            await tx
              .insert(countLinesTable)
              .values({
                sessionId: session.id,
                itemId: entry.itemId,
                primarySingles: entry.kind === "primarySingles" ? entry.quantity : 0,
                overstockSingles: entry.kind === "overstockSingles" ? entry.quantity : 0,
                damagedSingles: entry.kind === "damagedSingles" ? entry.quantity : 0,
                unitLengthSnapshot: item.unitLength,
              })
              .onConflictDoUpdate({
                target: [countLinesTable.sessionId, countLinesTable.itemId],
                set: {
                  [entry.kind]: entry.quantity,
                  unitLengthSnapshot: sql`coalesce(${countLinesTable.unitLengthSnapshot}, ${item.unitLength})`,
                  updatedAt: new Date(),
                },
              });
          }
        }
        const [updated] = await tx
          .update(countPhotoSetsTable)
          .set({ appliedTotals: nextTotals, appliedCountKind: targetKind, updatedAt: new Date() })
          .where(eq(countPhotoSetsTable.id, photoSet.id))
          .returning({ ...getTableColumns(countPhotoSetsTable), revision: countRevision(countPhotoSetsTable) });
        return { photoSet: updated, appliedTotals: nextTotals };
      },
    );
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    if (res.headersSent) return;
    if ("error" in result.value) {
      const notFound = result.value.error === "not_found";
      res.status(notFound ? 404 : 409).json({
        error: notFound ? "Photo set or mapped catalog item not found" : result.value.error,
      });
      return;
    }
    processCheckpoint(req, "persistence-finished");
    res.json(ApplyCountPhotoSetResponse.parse(result.value));
  },
);

export default router;
