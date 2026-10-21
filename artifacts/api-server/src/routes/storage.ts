import { getAuth } from "@clerk/express";
import { and, eq, isNull } from "drizzle-orm";
import { Readable } from "node:stream";
import { Router, type IRouter } from "express";
import {
  RequestImageUploadUrlBody,
  RequestImageUploadUrlResponse,
} from "@workspace/api-zod";
import { db, imageUploadsTable } from "@workspace/db";
import { yardWorkspaceMembersTable } from "@workspace/db";
import {
  ObjectNotFoundError,
  ObjectStorageService,
} from "../lib/objectStorage";

const router: IRouter = Router();
const objectStorageService = new ObjectStorageService();
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

router.post("/storage/uploads/request-url", async (req, res): Promise<void> => {
  const userId = getAuth(req).userId;
  if (!userId) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  const parsed = RequestImageUploadUrlBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const { name, size, contentType } = parsed.data;
  const workspaceId = req.get("x-workspace-id") ?? null;
  if (workspaceId) {
    if (!UUID_PATTERN.test(workspaceId)) {
      res.status(404).json({ error: "Workspace not found" });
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
      res.status(404).json({ error: "Workspace not found" });
      return;
    }
  }
  try {
    const uploadURL = await objectStorageService.getObjectEntityUploadURL();
    const objectPath = objectStorageService.normalizeObjectEntityPath(uploadURL);
    await db.insert(imageUploadsTable).values({
      objectPath,
      userId,
      workspaceId,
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
  const userId = getAuth(req).userId;
  if (!userId) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  const raw = req.params.path;
  const objectPath = `/objects/${Array.isArray(raw) ? raw.join("/") : raw}`;
  const queryWorkspaceId = typeof req.query.workspaceId === "string"
    ? req.query.workspaceId
    : null;
  const workspaceId = req.get("x-workspace-id") ?? queryWorkspaceId;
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
          eq(yardWorkspaceMembersTable.userId, userId),
        ),
      )
      .limit(1);
    if (!membership) {
      res.status(404).json({ error: "Image not found" });
      return;
    }
  }
  const [ownedUpload] = await db
    .select({ objectPath: imageUploadsTable.objectPath })
    .from(imageUploadsTable)
    .where(
      and(
        eq(imageUploadsTable.objectPath, objectPath),
        workspaceId
          ? eq(imageUploadsTable.workspaceId, workspaceId)
          : and(isNull(imageUploadsTable.workspaceId), eq(imageUploadsTable.userId, userId)),
      ),
    );
  if (!ownedUpload) {
    res.status(404).json({ error: "Image not found" });
    return;
  }
  try {
    const file = await objectStorageService.getObjectEntityFile(objectPath);
    const response = await objectStorageService.downloadObject(file);
    res.status(response.status);
    response.headers.forEach((value, key) => res.setHeader(key, value));
    if (response.body) {
      Readable.fromWeb(response.body as ReadableStream<Uint8Array>).pipe(res);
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
