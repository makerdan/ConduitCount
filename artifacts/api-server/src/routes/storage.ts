import { and, eq, sql } from "drizzle-orm";
import { Readable } from "node:stream";
import { Router, type IRouter, type RequestHandler } from "express";
import {
  RequestImageUploadUrlBody,
  RequestImageUploadUrlResponse,
  GetProtectedImageAssetQueryParams,
} from "@workspace/api-zod";
import {
  countLocationsTable,
  countPhotoSetsTable,
  countSessionsTable,
  db,
  imageUploadsTable,
  yardItemsTable,
} from "@workspace/db";
import { yardWorkspaceMembersTable } from "@workspace/db";
import { savedCountReportPhoto } from "../lib/countReportPhotos";
import { MAX_COUNT_ENTRY_PHOTO_BYTES } from "../lib/countEntryAttachments";
import {
  ObjectNotFoundError,
  ObjectStorageService,
} from "../lib/objectStorage";
import { isPhotoSetImagePath, privatePhotoUploadPath } from "../lib/photoSetPaths";
import {
  authorizePipeyardOwner,
  currentUserId,
  isPipeyardAdministrator,
  requirePipeyardAdministrator,
  resolvePipeyardUserId,
} from "../lib/pipeyardAdmin";
import { cleanupPhotoUploads } from "../lib/photoUploadCleanup";

const router: IRouter = Router();
const objectStorageService = new ObjectStorageService();
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const photoUploadCleanupPath = "/storage/photo-set-uploads/cleanup";
const cleanupConfirmation = "delete-expired-photo-set-uploads";

export function createPhotoUploadCleanupHandler({
  authorize = requirePipeyardAdministrator,
  cleanup = cleanupPhotoUploads,
} = {}): RequestHandler {
  return async (req, res) => {
    res.set("Cache-Control", "no-store");
    if (!(await authorize(req, res))) return;
    const body = req.body;
    if (!req.is("application/json") || !body || typeof body !== "object" || Array.isArray(body) ||
        Object.keys(body).some((key) => !["sessionId", "mode", "confirm", "after"].includes(key)) ||
        typeof body.sessionId !== "string" || !UUID_PATTERN.test(body.sessionId) ||
        (body.mode !== "dry-run" && body.mode !== "apply") ||
        (body.mode === "apply" ? body.confirm !== cleanupConfirmation : body.confirm !== undefined) ||
        (body.after !== undefined && (typeof body.after !== "string" || !privatePhotoUploadPath.test(body.after)))) {
      res.status(400).json({ error: "Provide a session ID and dry-run or explicitly confirmed apply mode." });
      return;
    }
    try {
      const result = await cleanup({ sessionId: body.sessionId, apply: body.mode === "apply", after: body.after });
      res.json(result);
    } catch {
      req.log.error("Unable to scan abandoned photo-set uploads");
      res.status(503).json({ error: "Photo upload cleanup could not scan this batch." });
    }
  };
}

router.post(photoUploadCleanupPath, createPhotoUploadCleanupHandler());

router.post("/storage/uploads/request-url", async (req, res): Promise<void> => {
  const targetSelected = req.query.userId !== undefined;
  const userId = await resolvePipeyardUserId(req, res);
  if (!userId) {
    return;
  }
  const parsed = RequestImageUploadUrlBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const { name, size, contentType } = parsed.data;
  const workspaceId = targetSelected
    ? null
    : req.get("x-workspace-id") ??
      (typeof req.query.workspaceId === "string" ? req.query.workspaceId : null);
  const hasPhotoSetScope = parsed.data.photoSetId !== undefined;
  const hasEntryScope =
    parsed.data.sessionId !== undefined ||
    parsed.data.itemId !== undefined ||
    Object.hasOwn(parsed.data, "locationId") ||
    hasPhotoSetScope;
  let entrySessionId: string | null = null;
  let entryItemId: string | null = null;
  let entryLocationId: string | null = null;
  let entryPhotoSetId: string | null = null;
  if (
    hasEntryScope && !hasPhotoSetScope &&
    (!parsed.data.sessionId ||
      !parsed.data.itemId ||
      !Object.hasOwn(parsed.data, "locationId"))
  ) {
    res.status(400).json({
      error: "Count-entry uploads require a session, item, and explicit location scope",
    });
    return;
  }
  if (
    hasPhotoSetScope &&
    (!parsed.data.sessionId ||
      parsed.data.itemId !== undefined ||
      !Object.hasOwn(parsed.data, "locationId"))
  ) {
    res.status(400).json({
      error: "Photo-set uploads require a session, photo set, and explicit location scope",
    });
    return;
  }
  if (workspaceId) {
    if (!UUID_PATTERN.test(workspaceId)) {
      res.status(404).json({ error: "Yard not found" });
      return;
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
      return;
    }
  }
  if (hasEntryScope) {
    const [session] = await db
      .select()
      .from(countSessionsTable)
      .where(eq(countSessionsTable.id, parsed.data.sessionId!))
      .limit(1);
    const sessionMatchesScope = Boolean(
      session &&
        (workspaceId
          ? session.workspaceId === workspaceId
          : session.workspaceId === null && session.userId === userId),
    );
    if (!session || !sessionMatchesScope) {
      res.status(404).json({ error: "Count session not found" });
      return;
    }
    if (session.status !== "in_progress") {
      res.status(409).json({ error: "Completed count sessions are read-only" });
      return;
    }
    if (parsed.data.locationId) {
      const [location] = await db
        .select({ id: countLocationsTable.id })
        .from(countLocationsTable)
        .where(
          and(
            eq(countLocationsTable.id, parsed.data.locationId),
            eq(countLocationsTable.sessionId, session.id),
          ),
        )
        .limit(1);
      if (!location) {
        res.status(404).json({ error: "Session location not found" });
        return;
      }
    } else {
      const [location] = await db
        .select({ id: countLocationsTable.id })
        .from(countLocationsTable)
        .where(and(
          eq(countLocationsTable.sessionId, session.id),
          eq(countLocationsTable.kind, "primary"),
        ))
        .limit(1);
      if (location) {
        res.status(400).json({ error: "Select a session location for this entry photo" });
        return;
      }
    }
    if (hasPhotoSetScope) {
      const [photoSet] = await db
        .select({
          id: countPhotoSetsTable.id,
          sessionId: countPhotoSetsTable.sessionId,
          locationId: countPhotoSetsTable.locationId,
        })
        .from(countPhotoSetsTable)
        .where(eq(countPhotoSetsTable.id, parsed.data.photoSetId!))
        .limit(1);
      if (
        !photoSet ||
        photoSet.sessionId !== session.id ||
        photoSet.locationId !== (parsed.data.locationId ?? null)
      ) {
        res.status(404).json({ error: "Photo set not found" });
        return;
      }
      entryPhotoSetId = photoSet.id;
    } else {
      const [item] = await db
        .select({ id: yardItemsTable.id, workspaceId: yardItemsTable.workspaceId, userId: yardItemsTable.userId })
        .from(yardItemsTable)
        .where(eq(yardItemsTable.id, parsed.data.itemId!))
        .limit(1);
      const itemMatchesScope = Boolean(
        item &&
          (workspaceId
            ? item.workspaceId === workspaceId
            : item.workspaceId === null && item.userId === userId),
      );
      if (!item || !itemMatchesScope) {
        res.status(404).json({ error: "Catalog item not found" });
        return;
      }
      entryItemId = item.id;
    }
    entrySessionId = session.id;
    entryLocationId = parsed.data.locationId ?? null;
  }
  try {
    const grant = entryPhotoSetId
      ? await objectStorageService.requestPhotoSetImageUpload()
      : await objectStorageService.getObjectEntityUploadURL().then(uploadURL => ({
          uploadURL, objectPath: objectStorageService.normalizeObjectEntityPath(uploadURL),
        }));
    const { uploadURL, objectPath } = grant;
    await db.insert(imageUploadsTable).values({
      objectPath,
      userId,
      workspaceId,
      sessionId: entrySessionId,
      locationId: entryLocationId,
      itemId: entryItemId,
      photoSetId: entryPhotoSetId,
      name,
      size,
      contentType,
    });
    res.json(RequestImageUploadUrlResponse.parse({ uploadURL, objectPath }));
  } catch (error) {
    req.log.error({ err: error }, "Error generating protected image upload URL");
    res.status(500).json({ error: "Failed to generate image upload URL" });
  }
});

router.get("/storage/objects/*path", async (req, res): Promise<void> => {
  const actorId = currentUserId(req);
  if (!actorId) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  const raw = req.params.path;
  const objectPath = `/objects/${Array.isArray(raw) ? raw.join("/") : raw}`;
  const queryWorkspaceId = typeof req.query.workspaceId === "string"
    ? req.query.workspaceId
    : null;
  const workspaceId = req.get("x-workspace-id") ?? queryWorkspaceId;
  const query = GetProtectedImageAssetQueryParams.safeParse(req.query);
  if (!query.success) {
    res.status(404).json({ error: "Image not found" });
    return;
  }
  const { reportSessionId } = query.data;
  if (workspaceId) {
    if (!UUID_PATTERN.test(workspaceId)) {
      res.status(404).json({ error: "Image not found" });
      return;
    }
    const [membership] = await db
      .select({ workspaceId: yardWorkspaceMembersTable.workspaceId })
      .from(yardWorkspaceMembersTable)
      .where(
        and(
          eq(yardWorkspaceMembersTable.workspaceId, workspaceId),
          eq(yardWorkspaceMembersTable.userId, actorId),
        ),
      )
      .limit(1);
    if (!membership) {
      res.status(404).json({ error: "Image not found" });
      return;
    }
  }
  const [upload] = await db
    .select({
      objectPath: imageUploadsTable.objectPath,
      userId: imageUploadsTable.userId,
      workspaceId: imageUploadsTable.workspaceId,
      photoSetId: imageUploadsTable.photoSetId,
      sessionId: imageUploadsTable.sessionId,
      itemId: imageUploadsTable.itemId,
      size: imageUploadsTable.size,
      contentType: imageUploadsTable.contentType,
    })
    .from(imageUploadsTable)
    .where(and(
      eq(imageUploadsTable.objectPath, objectPath),
      reportSessionId ? savedCountReportPhoto(reportSessionId, actorId, workspaceId || null) : undefined,
    ))
    .limit(1);
  if (!upload) {
    res.status(404).json({ error: "Image not found" });
    return;
  }
  if (upload.workspaceId) {
    if (
      workspaceId !== upload.workspaceId &&
      !(await isPipeyardAdministrator(actorId))
    ) {
      res.status(404).json({ error: "Image not found" });
      return;
    }
  } else {
    if (workspaceId && !(await isPipeyardAdministrator(actorId))) {
      res.status(404).json({ error: "Image not found" });
      return;
    }
    if (!(await authorizePipeyardOwner(req, res, upload.userId))) return;
  }
  try {
    const countEntry = upload.sessionId && upload.itemId && !upload.photoSetId;
    if (countEntry && !(await objectStorageService.verifyAndSaveCountEntryImage(
      objectPath, upload.size, upload.contentType,
    ))) throw new ObjectNotFoundError();
    const file = countEntry
      ? await objectStorageService.getCountEntryImage(objectPath)
      : await objectStorageService.getObjectEntityFile(objectPath).catch(async error => {
      if (!(error instanceof ObjectNotFoundError) || !upload.photoSetId ||
          !isPhotoSetImagePath(objectPath) || reportSessionId) throw error;
      // The editor previews staged photos before saving. A saved reference,
      // however, must never fall back to bytes a browser can still replace.
      const [saved] = await db.select({ id: countPhotoSetsTable.id }).from(countPhotoSetsTable)
        .where(and(eq(countPhotoSetsTable.id, upload.photoSetId),
          sql`${countPhotoSetsTable.photos} @> ${JSON.stringify([{ objectPath }])}::jsonb`))
        .limit(1);
      if (saved) return objectStorageService.getObjectEntityFile(objectPath);
      return objectStorageService.getPhotoSetImagePreview(objectPath);
    });
    const response = await objectStorageService.downloadObject(file, 0, {
      size: upload.size, contentType: upload.contentType,
    });
    response.headers.set("Content-Type", upload.contentType);
    response.headers.set("X-Content-Type-Options", "nosniff");
    response.headers.set("Content-Security-Policy", "default-src 'none'; sandbox");
    response.headers.set("Cache-Control", "private, no-store");
    if (reportSessionId) {
      const length = Number(response.headers.get("content-length"));
      if (!(length > 0 && length <= MAX_COUNT_ENTRY_PHOTO_BYTES)) {
        await response.body?.cancel();
        res.status(404).json({ error: "Image not found" });
        return;
      }
    }
    if (reportSessionId || upload.photoSetId) response.headers.set("Cache-Control", "private, no-store");
    res.status(response.status);
    response.headers.forEach((value, key) => res.setHeader(key, value));
    if (response.body) {
      const stream = Readable.fromWeb(response.body as ReadableStream<Uint8Array>);
      if (reportSessionId) {
        res.on("close", () => stream.destroy());
        stream.on("error", () => res.destroy());
      }
      stream.pipe(res);
      return;
    }
    res.end();
  } catch (error) {
    if (error instanceof ObjectNotFoundError) {
      res.status(404).json({ error: "Image not found" });
      return;
    }
    req.log.error({ err: error }, "Error serving protected image");
    res.status(500).json({ error: "Failed to serve image" });
  }
});

export default router;
