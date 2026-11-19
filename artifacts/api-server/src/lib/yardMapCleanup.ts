import { and, inArray, lte } from "drizzle-orm";
import { db, yardMapUploadsTable as uploads } from "@workspace/db";
import { logger } from "./logger";
import { ObjectStorageService } from "./objectStorage";

const stagingRetentionMs = 24 * 60 * 60_000;
const sweepIntervalMs = 5 * 60_000;
const grantBatchSize = 250;
type CleanupConnection = Pick<typeof db, "select" | "delete">;

export async function deleteExpiredYardMapGrants(now: Date, connection: CleanupConnection = db) {
  const expired = connection.select({ path: uploads.objectPath }).from(uploads)
    .where(lte(uploads.expiresAt, now)).orderBy(uploads.expiresAt, uploads.objectPath).limit(grantBatchSize);
  return connection.delete(uploads)
    .where(and(lte(uploads.expiresAt, now), inArray(uploads.objectPath, expired)))
    .returning({ path: uploads.objectPath });
}

export function startYardMapCleanup(storage = new ObjectStorageService()) {
  let pageToken: string | undefined;
  async function sweep() {
    const now = new Date();
    // Storage and grant cleanup can succeed independently. Rescan from the
    // start after an error (including a stale provider cursor).
    const [objects, grants] = await Promise.allSettled([
      storage.sweepYardMapStaging(new Date(now.getTime() - stagingRetentionMs), pageToken),
      deleteExpiredYardMapGrants(now),
    ]);
    pageToken = objects.status === "fulfilled" ? objects.value.nextPageToken : undefined;
    if (objects.status === "rejected" || objects.value.failed) {
      logger.warn({ failed: objects.status === "fulfilled" ? objects.value.failed : undefined },
        "Some abandoned Yard map files could not be reclaimed");
    }
    if (grants.status === "rejected") logger.warn("Unable to expire Yard map upload grants");
    const moreWork = pageToken || (grants.status === "fulfilled" && grants.value.length === grantBatchSize);
    setTimeout(sweep, moreWork ? 60_000 : sweepIntervalMs).unref();
  }
  void sweep();
}
