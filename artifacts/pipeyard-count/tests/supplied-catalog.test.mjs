import assert from "node:assert/strict";
import test from "node:test";
import {
  groupSuppliedCatalogByVendor,
  suppliedEntryToCatalogInput,
} from "../src/lib/supplied-catalog.ts";
import {
  calculateCountLineTotals,
  calculateCountSessionTotals,
} from "../../api-server/src/routes/pipeyardCountTotals.ts";

test("supplied items are grouped by vendor and sorted by SKU without changing the source list", () => {
  const entries = [
    { vendor: "B", sku: "B-2" },
    { vendor: "A", sku: "A-2" },
    { vendor: "A", sku: "A-1" },
    { vendor: "B", sku: "B-1" },
  ];
  const grouped = groupSuppliedCatalogByVendor(entries);
  assert.deepEqual(
    grouped.map(({ vendor, items }) => [vendor, items.map(({ sku }) => sku)]),
    [["A", ["A-1", "A-2"]], ["B", ["B-1", "B-2"]]],
  );
  assert.deepEqual(entries.map(({ sku }) => sku), ["B-2", "A-2", "A-1", "B-1"]);
});

test("choosing a supplied item produces a valid catalog creation payload", () => {
  const entry = {
    vendor: "CON",
    sku: "GAL12",
    description: "1/2 inch rigid conduit",
    expandedDescription: "Galvanized rigid conduit.",
    unitLength: 10,
    liftSizes: [250],
    idNotes: "Verify stock length.",
  };
  assert.deepEqual(suppliedEntryToCatalogInput(entry), {
    ...entry,
    liftSizes: [250],
    images: [],
  });
});

test("a saved count for a selected supplied item produces deterministic pieces and linear feet", () => {
  const line = {
    primarySingles: 2,
    primaryBundleCount: 3,
    primaryBundleSize: 5,
    overstockSingles: 4,
    overstockLifts: [{ piecesPerLift: 250, liftCount: 2 }],
  };
  const result = calculateCountLineTotals(line, 10);
  assert.deepEqual(result, { totalPieces: 521, totalLinearFeet: 5210 });
  assert.deepEqual(calculateCountLineTotals(line, 10), result);
  assert.deepEqual(
    calculateCountSessionTotals([{ line, unitLength: 10 }]),
    {
      catalogItemCount: 1,
      countedItemCount: 1,
      totalPieces: 521,
      totalLinearFeet: 5210,
    },
  );
});
