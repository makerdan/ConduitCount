import { and, eq, isNull, sql } from "drizzle-orm";
import {
  countLinesTable as legacy,
  countLocationLinesTable as located,
  countLocationsTable as locations,
  countPhotoSetsTable as sets,
  countSessionsTable as sessions,
  imageUploadsTable as uploads,
} from "@workspace/db";

// Used after the protected route has checked current shared-Yard membership.
// An upload grant alone is not evidence: require a live attachment at its
// original session/location/item or set. No administrator scope override here.
export function savedCountReportPhoto(sessionId: string, actorId: string, workspaceId: string | null) {
  const scope = workspaceId
    ? and(eq(uploads.workspaceId, workspaceId), eq(sessions.workspaceId, workspaceId))
    : and(isNull(uploads.workspaceId), isNull(sessions.workspaceId),
      eq(uploads.userId, actorId), eq(sessions.userId, actorId));
  return and(eq(uploads.sessionId, sessionId), sql`
    exists (select 1 from ${sessions} where ${sessions.id} = ${uploads.sessionId} and ${scope})
    and (
      (${uploads.photoSetId} is not null and exists (
        select 1 from ${sets}
        where ${sets.id} = ${uploads.photoSetId}
          and ${sets.sessionId} = ${uploads.sessionId}
          and ${sets.locationId} is not distinct from ${uploads.locationId}
          and ${sets.photos} @> jsonb_build_array(jsonb_build_object('objectPath', ${uploads.objectPath}))
      ))
      or (${uploads.photoSetId} is null and ${uploads.locationId} is null and exists (
        select 1 from ${legacy}
        where ${legacy.sessionId} = ${uploads.sessionId} and ${legacy.itemId} = ${uploads.itemId}
          and ${uploads.objectPath} = any(${legacy.entryPhotos})
      ))
      or (${uploads.photoSetId} is null and ${uploads.locationId} is not null and exists (
        select 1 from ${located} join ${locations} on ${locations.id} = ${located.locationId}
        where ${locations.sessionId} = ${uploads.sessionId}
          and ${located.locationId} = ${uploads.locationId} and ${located.itemId} = ${uploads.itemId}
          and ${uploads.objectPath} = any(${located.entryPhotos})
      ))
    )`);
}
