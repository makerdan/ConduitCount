# Abandoned photo-set upload cleanup

This is a manual administrator operation for one count session at a time. Nothing
runs on a schedule or at startup. While developing or testing, use isolated
fixtures; do not run the operation against production.

Send an authenticated JSON `POST` to `/api/storage/photo-set-uploads/cleanup`.
Start with `{"sessionId":"<count-session-uuid>","mode":"dry-run"}`. Dry-run reads
the upload grants, saved references, and storage metadata. It never writes a claim
or deletes anything.

To authorize permanent removal of eligible uploads in that session, request
`{"sessionId":"<count-session-uuid>","mode":"apply","confirm":"delete-expired-photo-set-uploads"}`.
An apply request re-evaluates eligibility; dry-run counts are not a guarantee
that the same uploads will still be eligible later. Only the existing Pipeyard
administrator is authorized for either mode.

Each request considers up to 10 records. The result includes `scanned`,
`eligible` (stale bytes or an expired reservation with no object), `removed`
(completed claims, including missing objects), `deferred`, `failed`, and
`nextCursor`. In apply mode, candidates can be deferred after eligibility was
reported for the page, for example if a save wins or the storage version changes.
Pass `nextCursor` back as `after` with the same session and mode to advance.
Restart at the first page to retry failures or deferred candidates later. Do not
treat a response with `failed > 0` as a complete sweep.

An upload must have a matching photo-set grant older than the 15-minute signed
PUT lifetime plus a 24-hour buffer. A visible storage object must also have been
unchanged for 24 hours. Only canonical private upload keys are considered.
Both count-line stores, photo sets, catalog images, and Yard-map sources and
grants are checked for references across all scopes. Reports read from these
attachment stores; they do not have separate uploads. Cleanup does not delete
photo-set rows or operate on objects whose original grant was already removed.

The database claim checks for attachments again while holding an exclusive lock
on the grant, then commits the claim and revokes the grant together. Photo-set
and catalog saves hold a shared grant lock through commit. A durable claim is
kept until a conditional deletion of the exact storage version succeeds or the
object is already absent. The claim can be retried even if the set or session is
deleted after the claim. Keep the session UUID for those retries.

The operation requires the `yard_photo_upload_cleanup_claims` schema table.
Before enabling use, ensure all API processes that write attachments run the
coordinated save code; a mixed-version rollout does not provide the same
guarantee. No environment or bucket changes are made by this feature.
