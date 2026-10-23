import assert from "node:assert/strict";
import test from "node:test";
import {
  SaveCountLineForAccountBody,
  SaveCountLineForAccountResponse,
  SaveLocationCountLineForAccountBody,
  SaveLocationCountLineForAccountResponse,
} from "@workspace/api-zod";

const input = {
  primarySingles: 2,
  primaryBundleCount: 0,
  primaryBundleSize: 5,
  overstockSingles: 3,
  overstockLifts: [{ piecesPerLift: 25, liftCount: 2 }],
  damagedSingles: 1,
  entryNote: "Bent end at the gate",
  entryPhotos: ["/objects/uploads/count-entry-photo"],
};

const baseResponse = {
  ...input,
  itemId: "ba9580d6-dbc6-44d2-85fb-c9be8a2fd30c",
  locationName: "Primary location",
  locationKind: "primary" as const,
  totalPieces: 56,
  totalLinearFeet: 560,
  unitLengthSnapshot: 10,
  updatedAt: new Date("2026-10-22T12:00:00.000Z"),
};

test("primary and area entry contracts preserve damaged singles, notes, and multiple protected photo paths", () => {
  const locationId = "9c4371cb-5a47-4afe-adc9-4a12d6797c0d";
  assert.deepEqual(SaveCountLineForAccountBody.parse(input), input);
  assert.deepEqual(SaveLocationCountLineForAccountBody.parse(input), input);

  assert.deepEqual(
    SaveCountLineForAccountResponse.parse({ ...baseResponse, locationId: null }),
    { ...baseResponse, locationId: null },
  );
  assert.deepEqual(
    SaveLocationCountLineForAccountResponse.parse({
      ...baseResponse,
      locationId,
      locationName: "North yard",
      locationKind: "area",
    }),
    { ...baseResponse, locationId, locationName: "North yard", locationKind: "area" },
  );
});

test("historical rows may retain a null stock-length snapshot and clients cannot set the snapshot", () => {
  const legacyResponse = SaveCountLineForAccountResponse.parse({
    ...baseResponse,
    locationId: null,
    unitLengthSnapshot: null,
  });
  assert.equal(legacyResponse.unitLengthSnapshot, null);

  const attemptedSnapshotWrite = SaveCountLineForAccountBody.parse({
    ...input,
    unitLengthSnapshot: 99,
  });
  assert.equal("unitLengthSnapshot" in attemptedSnapshotWrite, false);
});
