import assert from "node:assert/strict";
import test from "node:test";
import {
  calculateCountLineTotals,
  calculateCountSessionTotals,
  type CountLineValues,
} from "./pipeyardCountTotals";

const countedLine: CountLineValues = {
  primarySingles: 0,
  primaryBundleCount: 0,
  primaryBundleSize: 5,
  overstockSingles: 0,
  overstockLifts: [],
};

test("session totals keep saved footage stable across locations after catalog length changes", () => {
  const totals = calculateCountSessionTotals([
    {
      itemId: "item-1",
      line: { ...countedLine, primarySingles: 2 },
      unitLength: 20,
      unitLengthSnapshot: 10,
    },
    {
      itemId: "item-1",
      line: { ...countedLine, primarySingles: 3 },
      unitLength: 20,
      unitLengthSnapshot: 10,
    },
    {
      itemId: "item-2",
      line: { ...countedLine, primarySingles: 1 },
      unitLength: 20,
      unitLengthSnapshot: 16,
    },
  ]);

  assert.deepEqual(totals, {
    catalogItemCount: 2,
    countedItemCount: 2,
    totalPieces: 6,
    totalLinearFeet: 66,
  });
});

test("legacy primary-only lines without a snapshot retain live catalog length behavior", () => {
  const totals = calculateCountSessionTotals([
    {
      itemId: "legacy-item",
      line: { ...countedLine, primarySingles: 4 },
      unitLength: 20,
      unitLengthSnapshot: null,
    },
  ]);

  assert.deepEqual(totals, {
    catalogItemCount: 1,
    countedItemCount: 1,
    totalPieces: 4,
    totalLinearFeet: 80,
  });
});

test("line totals prefer a saved length snapshot and fall back when absent", () => {
  const line = { ...countedLine, primarySingles: 2 };

  assert.deepEqual(calculateCountLineTotals(line, 20, 10), {
    totalPieces: 2,
    totalLinearFeet: 20,
  });
  assert.deepEqual(calculateCountLineTotals(line, 20, null), {
    totalPieces: 2,
    totalLinearFeet: 40,
  });
});

test("damaged singles contribute exactly once to pieces and saved footage", () => {
  const line = {
    ...countedLine,
    primarySingles: 3,
    primaryBundleCount: 2,
    primaryBundleSize: 10,
    overstockSingles: 4,
    overstockLifts: [{ piecesPerLift: 25, liftCount: 2 }],
    damagedSingles: 5,
  };

  assert.deepEqual(calculateCountLineTotals(line, 20, 16), {
    totalPieces: 82,
    totalLinearFeet: 1312,
  });
  assert.deepEqual(calculateCountLineTotals(line, 20, null), {
    totalPieces: 82,
    totalLinearFeet: 1640,
  });
});

test("numbered Overstock and Damaged rows aggregate independently with each saved length snapshot", () => {
  const totals = calculateCountSessionTotals([
    {
      itemId: "item-1",
      line: { ...countedLine, primarySingles: 2 },
      unitLength: 20,
      unitLengthSnapshot: 10,
    },
    {
      itemId: "item-1",
      line: {
        ...countedLine,
        overstockSingles: 3,
        overstockLifts: [{ piecesPerLift: 20, liftCount: 1 }],
      },
      unitLength: 20,
      unitLengthSnapshot: 16,
    },
    {
      itemId: "item-1",
      line: { ...countedLine, damagedSingles: 4 },
      unitLength: 20,
      unitLengthSnapshot: 20,
    },
    {
      itemId: "item-1",
      line: { ...countedLine, primarySingles: 5 },
      unitLength: 20,
      unitLengthSnapshot: 10,
    },
  ]);

  assert.deepEqual(totals, {
    catalogItemCount: 1,
    countedItemCount: 1,
    totalPieces: 34,
    totalLinearFeet: 518,
  });
});
