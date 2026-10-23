import assert from "node:assert/strict";
import test from "node:test";
import {
  findPrivateCatalogConflicts,
  remapPrivateCountLineReferences,
  remapPrivatePhotoPaths,
  uniquePrivatePhotoPaths,
} from "../src/lib/pipeyardPrivateCopy.ts";

test("private catalog conflicts are detected by exact vendor and SKU", () => {
  const conflicts = findPrivateCatalogConflicts(
    [
      { vendor: "Acme", sku: "P-1" },
      { vendor: "Acme", sku: "P-2" },
    ],
    [{ vendor: "Acme", sku: "P-1" }],
  );

  assert.deepEqual(conflicts, [{ vendor: "Acme", sku: "P-1" }]);
  assert.deepEqual(
    findPrivateCatalogConflicts([{ vendor: "Acme", sku: "p-1" }], [{ vendor: "Acme", sku: "P-1" }]),
    [],
  );
});

test("count lines retain their source relationships after catalog and session IDs are remapped", () => {
  const result = remapPrivateCountLineReferences(
    [
      { sessionId: "source-session", itemId: "source-item" },
      { sessionId: "source-session", itemId: "second-item" },
    ],
    new Map([["source-session", "copied-session"]]),
    new Map([
      ["source-item", "copied-item"],
      ["second-item", "copied-second-item"],
    ]),
  );

  assert.deepEqual(result, [
    { sessionId: "copied-session", itemId: "copied-item" },
    { sessionId: "copied-session", itemId: "copied-second-item" },
  ]);
  assert.throws(
    () => remapPrivateCountLineReferences([{ sessionId: "missing", itemId: "source-item" }], new Map(), new Map([["source-item", "copy"]])),
    /not being copied/,
  );
});

test("photos are copied once per unique source path and every item reference is remapped", () => {
  const items = [
    { id: "first", vendor: "Acme", sku: "P-1", images: ["/objects/one", "/objects/two"] },
    { id: "second", vendor: "Acme", sku: "P-2", images: ["/objects/one"] },
  ];
  const paths = uniquePrivatePhotoPaths(items);
  const copiedPaths = new Map([
    ["/objects/one", "/objects/uploads/copied-one"],
    ["/objects/two", "/objects/uploads/copied-two"],
  ]);

  assert.deepEqual(paths, ["/objects/one", "/objects/two"]);
  assert.deepEqual(remapPrivatePhotoPaths(items[0].images, copiedPaths), [
    "/objects/uploads/copied-one",
    "/objects/uploads/copied-two",
  ]);
  assert.deepEqual(remapPrivatePhotoPaths(items[1].images, copiedPaths), [
    "/objects/uploads/copied-one",
  ]);
  assert.throws(() => remapPrivatePhotoPaths(["/objects/missing"], copiedPaths), /was not copied/);
});

test("entry photos share the deduplicated private-copy path map with catalog photos", () => {
  const items = [
    { id: "first", vendor: "Acme", sku: "P-1", images: ["/objects/shared", "/objects/catalog"] },
  ];
  const lines = [
    { sessionId: "session-1", itemId: "first", entryPhotos: ["/objects/shared", "/objects/entry"] },
  ];
  const paths = uniquePrivatePhotoPaths(items, lines);
  const copiedPaths = new Map([
    ["/objects/shared", "/objects/uploads/copied-shared"],
    ["/objects/catalog", "/objects/uploads/copied-catalog"],
    ["/objects/entry", "/objects/uploads/copied-entry"],
  ]);

  assert.deepEqual(paths, ["/objects/shared", "/objects/catalog", "/objects/entry"]);
  assert.deepEqual(remapPrivatePhotoPaths(lines[0].entryPhotos, copiedPaths), [
    "/objects/uploads/copied-shared",
    "/objects/uploads/copied-entry",
  ]);
});
