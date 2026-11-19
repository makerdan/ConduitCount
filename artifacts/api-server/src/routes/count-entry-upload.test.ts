import assert from "node:assert/strict";
import test from "node:test";
import {
  countEntryPhotosMatchScope,
  detectImageContentType,
  MAX_COUNT_ENTRY_PHOTO_BYTES,
  MAX_COUNT_ENTRY_PHOTOS,
  uploadedImageMatchesContent,
} from "../lib/countEntryAttachments";
import {
  calculatePhotoPinApplyPlan,
  countPhotoSetPhotosMatchScope,
  sumPhotoPinTotals,
} from "../lib/countPhotoSets";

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

test("photo-set images require protected session, location, set, owner, type, and size matches", () => {
  const photoScope = { ...scope, itemId: undefined, photoSetId: "set-1" };
  const photoUpload = (overrides: Record<string, unknown> = {}) => ({
    ...scope,
    itemId: null,
    photoSetId: "set-1",
    objectPath: "/objects/uploads/photo-set-photo",
    contentType: "image/jpeg",
    size: 1200,
    ...overrides,
  });
  assert.equal(
    countPhotoSetPhotosMatchScope(
      ["/objects/uploads/photo-set-photo"],
      [photoUpload()],
      photoScope,
    ),
    true,
  );
  for (const wrongScope of [
    { userId: "other-user" },
    { sessionId: "other-session" },
    { locationId: "other-location" },
    { photoSetId: "other-set" },
    { workspaceId: "other-workspace" },
    { itemId: "item-1" },
    { contentType: "image/gif" },
    { size: MAX_COUNT_ENTRY_PHOTO_BYTES + 1 },
  ]) {
    assert.equal(
      countPhotoSetPhotosMatchScope(
        ["/objects/uploads/photo-set-photo"],
        [photoUpload(wrongScope)],
        photoScope,
      ),
      false,
    );
  }
  assert.equal(
    countPhotoSetPhotosMatchScope(
      ["/objects/uploads/photo-set-photo", "/objects/uploads/photo-set-photo"],
      [photoUpload()],
      photoScope,
    ),
    false,
  );
});

test("photo pin totals use exact integer sums and apply only the prior-photo delta", () => {
  const pins = [
    { id: "p1", x: 20, y: 30, label: "Top bundle", quantity: 120, itemId: "item-1" },
    { id: "p2", x: 70, y: 55, label: "Second stack", quantity: 80, itemId: "item-1" },
    { id: "p3", x: 50, y: 40, label: "Other", quantity: 0, itemId: "item-2" },
  ];
  assert.deepEqual(sumPhotoPinTotals(pins), [
    { itemId: "item-1", quantity: 200 },
    { itemId: "item-2", quantity: 0 },
  ]);
  assert.deepEqual(
    calculatePhotoPinApplyPlan(
      [{ itemId: "item-1", quantity: 250 }],
      [{ itemId: "item-1", quantity: 200 }, { itemId: "item-3", quantity: 40 }],
      new Map([
        ["item-1:primarySingles", 430],
        ["item-3:primarySingles", 50],
      ]),
      "primarySingles",
      "primarySingles",
    ),
    [{ itemId: "item-1", kind: "primarySingles", quantity: 480 }, { itemId: "item-3", kind: "primarySingles", quantity: 10 }],
  );
  assert.deepEqual(
    calculatePhotoPinApplyPlan(
      [{ itemId: "item-1", quantity: 25 }],
      [{ itemId: "item-1", quantity: 20 }],
      new Map([["item-1:primarySingles", 30], ["item-1:overstockSingles", 50]]),
      "overstockSingles",
      "primarySingles",
    ),
    [
      { itemId: "item-1", kind: "primarySingles", quantity: 10 },
      { itemId: "item-1", kind: "overstockSingles", quantity: 75 },
    ],
  );
  assert.throws(
    () => sumPhotoPinTotals([{ ...pins[0]!, quantity: 1.5 }]),
    /whole numbers/,
  );
  assert.throws(
    () => sumPhotoPinTotals([
      { ...pins[0]!, quantity: 700_000 },
      { ...pins[1]!, quantity: 400_001 },
    ]),
    /combined pin quantity/,
  );
  assert.throws(
    () => calculatePhotoPinApplyPlan(
      [{ itemId: "item-1", quantity: 20 }],
      [{ itemId: "item-1", quantity: 30 }],
      new Map([["item-1:primarySingles", 5]]),
      "primarySingles",
      "primarySingles",
    ),
    /saved count outside/,
  );
});
