import { and, asc, eq, gt, isNotNull, isNull, lt, sql } from "drizzle-orm";
import {
  countLinesTable as lines,
  countLocationLinesTable as locationLines,
  countPhotoSetsTable as sets,
  countSessionsTable as sessions,
  db,
  imageUploadsTable as uploads,
  photoUploadCleanupClaimsTable as claims,
  yardItemsTable as items,
  yardMapSourcesTable as mapSources,
  yardMapUploadsTable as mapUploads,
} from "@workspace/db";
import { imageUploadUrlTtlSeconds, ObjectStorageService } from "./objectStorage";
import { isPhotoSetImagePath, privatePhotoUploadPath } from "./photoSetPaths";

const graceMs = 24 * 60 * 60_000;
const maxBatch = 10;

// Check globally, not just the claimed session. Reports read attachments
// from these same count lines and sets; there is no separate report copy.
function unreferenced(path: string | typeof uploads.objectPath) {
  return sql`
    not exists (select 1 from ${sets}
      where ${sets.photos} @> jsonb_build_array(jsonb_build_object('objectPath', ${path}::text)))
    and not exists (select 1 from ${lines} where ${path} = any(${lines.entryPhotos}))
    and not exists (select 1 from ${locationLines} where ${path} = any(${locationLines.entryPhotos}))
    and not exists (select 1 from ${items} where ${path} = any(${items.images}))
    and not exists (select 1 from ${mapSources} where ${mapSources.objectPath} = ${path})
    and not exists (select 1 from ${mapUploads} where ${mapUploads.objectPath} = ${path})`;
}

type CleanupRequest = { sessionId: string; apply: boolean; after?: string };
type CleanupStorage = Pick<ObjectStorageService, "findStalePhotoUpload" | "deletePhotoUploadGeneration">;
type CleanupConnection = Pick<typeof db, "select" | "transaction" | "delete">;

export async function cleanupPhotoUploads(
  { sessionId, apply, after }: CleanupRequest,
  connection: CleanupConnection = db,
  storage: CleanupStorage = new ObjectStorageService(),
  now = new Date(),
) {
  const objectCutoff = new Date(now.getTime() - graceMs);
  const grantCutoff = new Date(objectCutoff.getTime() - imageUploadUrlTtlSeconds * 1000);
  const eligibleGrant = and(
    eq(uploads.sessionId, sessionId),
    isNotNull(uploads.photoSetId),
    isNull(uploads.itemId),
    lt(uploads.createdAt, grantCutoff),
    sql`${uploads.objectPath} ~ ${privatePhotoUploadPath.source}`,
    sql`exists (select 1 from ${sets} join ${sessions} on ${sessions.id} = ${sets.sessionId}
      where ${sets.id} = ${uploads.photoSetId}
        and ${sets.sessionId} = ${uploads.sessionId}
        and ${sets.locationId} is not distinct from ${uploads.locationId}
        and ${sessions.workspaceId} is not distinct from ${uploads.workspaceId}
        and (${sessions.workspaceId} is not null or ${sessions.userId} = ${uploads.userId}))`,
  );
  const eligibleClaim = and(eq(claims.sessionId, sessionId),
    sql`${claims.objectPath} ~ ${privatePhotoUploadPath.source}`);
  const rows = await connection.transaction(async (tx) => {
    await tx.execute(sql`set local statement_timeout = '4s'`);
    return tx.select({ path: uploads.objectPath, claimed: sql<boolean>`false` })
      .from(uploads).where(and(eligibleGrant, after ? gt(uploads.objectPath, after) : undefined,
        unreferenced(uploads.objectPath)))
      .unionAll(tx.select({ path: claims.objectPath, claimed: sql<boolean>`true` })
        .from(claims).where(and(eligibleClaim, after ? gt(claims.objectPath, after) : undefined)))
      .orderBy(asc(sql`1`)).limit(maxBatch + 1);
  }, { accessMode: "read only" });

  const summary = { scanned: 0, eligible: 0, removed: 0, deferred: 0, failed: 0,
    nextCursor: rows.length > maxBatch ? rows[maxBatch - 1]!.path : null };
  for (const row of rows.slice(0, maxBatch)) {
    summary.scanned++;
    try {
      let object = await storage.findStalePhotoUpload(row.path, objectCutoff);
      if (object === "defer") {
        summary.deferred++;
        continue;
      }
      summary.eligible++;
      if (!apply) continue;
      if (!row.claimed) {
        const claimed = await connection.transaction(async (tx) => {
          await tx.execute(sql`set local statement_timeout = '4s'`);
          const [grant] = await tx.select({ path: uploads.objectPath }).from(uploads)
            .where(and(eligibleGrant, eq(uploads.objectPath, row.path)))
            .for("update", { skipLocked: true });
          if (!grant) return false;
          // A new statement after the lock sees a save that committed while
          // we were inspecting storage. All writers hold the grant lock.
          const [safe] = await tx.select({ path: uploads.objectPath }).from(uploads)
            .where(and(eq(uploads.objectPath, row.path), unreferenced(row.path)));
          if (!safe) return false;
          await tx.insert(claims).values({ objectPath: row.path, sessionId });
          await tx.delete(uploads).where(eq(uploads.objectPath, row.path));
          return true;
        }, { isolationLevel: "read committed" });
        if (!claimed) {
          summary.deferred++;
          continue;
        }
        // Finalization can have created a snapshot after the initial scan.
        // Once the grant is revoked no finalizer can create another copy.
        if (isPhotoSetImagePath(row.path)) object = await storage.findStalePhotoUpload(row.path, objectCutoff);
      }
      // Revocation is durable before external deletion. A crash, storage
      // failure or changed generation leaves the claim available for retry.
      if (object === "defer" || (object !== null && !(await storage.deletePhotoUploadGeneration(row.path, object)))) {
        summary.deferred++;
        continue;
      }
      const deleted = await connection.delete(claims)
        .where(and(eligibleClaim, eq(claims.objectPath, row.path))).returning({ path: claims.objectPath });
      summary.removed += deleted.length;
    } catch {
      summary.failed++;
    }
  }
  return summary;
}
