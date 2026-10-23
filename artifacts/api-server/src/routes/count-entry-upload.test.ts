import assert from "node:assert/strict";
import test from "node:test";
import {
  countEntryPhotosMatchScope,
  detectImageContentType,
  MAX_COUNT_ENTRY_PHOTO_BYTES,
  MAX_COUNT_ENTRY_PHOTOS,
  uploadedImageMatchesContent,
} from "../lib/countEntryAttachments";

const scope = {
  userId: "user-1",
  workspaceId: null,
  sessionId: "session-1",
  locationId: "location-1",
  itemId: "item-1",
};

function upload(overrides: Record<string, unknown> = {}) {
  return {
    ...scope,
    objectPath: "/objects/uploads/photo-1",
    contentType: "image/jpeg",
    size: 1200,
    ...overrides,
  };
}

test("count-entry photos require matching owner, session, location, item, and protected path", () => {
  assert.equal(
    countEntryPhotosMatchScope(
      ["/objects/uploads/photo-1"],
      [upload()],
      scope,
    ),
    true,
  );
  for (const wrongScope of [
    { userId: "other-user" },
    { sessionId: "other-session" },
    { locationId: "other-location" },
    { itemId: "other-item" },
    { workspaceId: "other-workspace" },
  ]) {
    assert.equal(
      countEntryPhotosMatchScope(
        ["/objects/uploads/photo-1"],
        [upload(wrongScope)],
        scope,
      ),
      false,
    );
  }
  assert.equal(
    countEntryPhotosMatchScope(["/objects/public/photo"], [upload()], scope),
    false,
  );
});

test("count-entry photo scope permits workspace teammates but not another workspace", () => {
  const workspaceScope = { ...scope, workspaceId: "workspace-1" };
  assert.equal(
    countEntryPhotosMatchScope(
      ["/objects/uploads/photo-1"],
      [upload({ userId: "teammate-1", workspaceId: "workspace-1" })],
      workspaceScope,
    ),
    true,
  );
  assert.equal(
    countEntryPhotosMatchScope(
      ["/objects/uploads/photo-1"],
      [upload({ userId: "teammate-1", workspaceId: "workspace-2" })],
      workspaceScope,
    ),
    false,
  );
});

test("count-entry photos enforce unique paths and the twelve-photo limit", () => {
  const paths = Array.from({ length: MAX_COUNT_ENTRY_PHOTOS + 1 }, (_, i) =>
    `/objects/uploads/photo-${i}`,
  );
  const uploads = paths.map((objectPath) => upload({ objectPath }));
  assert.equal(countEntryPhotosMatchScope(paths, uploads, scope), false);
  assert.equal(
    countEntryPhotosMatchScope(
      ["/objects/uploads/photo-1", "/objects/uploads/photo-1"],
      [upload()],
      scope,
    ),
    false,
  );
});

test("uploaded content signatures identify JPG, PNG, WEBP and reject MIME spoofing", () => {
  assert.equal(
    detectImageContentType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0])),
    "image/jpeg",
  );
  assert.equal(
    detectImageContentType(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
    "image/png",
  );
  assert.equal(
    detectImageContentType(new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50])),
    "image/webp",
  );
  assert.equal(detectImageContentType(new Uint8Array([0x47, 0x49, 0x46, 0x38])), null);
  assert.notEqual(
    detectImageContentType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0])),
    "image/png",
  );
});

test("count-entry upload acceptance requires expected size, supported MIME, and matching uploaded bytes", () => {
  const jpgHeader = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]);
  assert.equal(uploadedImageMatchesContent(1200, "image/jpeg", 1200, jpgHeader), true);
  assert.equal(uploadedImageMatchesContent(1200, "image/jpeg", 1199, jpgHeader), false);
  assert.equal(uploadedImageMatchesContent(1200, "image/png", 1200, jpgHeader), false);
  assert.equal(uploadedImageMatchesContent(11, "image/jpeg", 11, jpgHeader), false);
  assert.equal(uploadedImageMatchesContent(1200, "image/gif", 1200, jpgHeader), false);
  assert.equal(
    uploadedImageMatchesContent(MAX_COUNT_ENTRY_PHOTO_BYTES + 1, "image/jpeg", MAX_COUNT_ENTRY_PHOTO_BYTES + 1, jpgHeader),
    false,
  );
});
