import assert from "node:assert/strict";
import test from "node:test";
import {
  filterCatalogItems,
  groupCatalogItemsByType,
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

test("catalog families sort by increasing nominal diameter and keep same-size variants adjacent", () => {
  const emtSkus = [
    "EMT4", "EMT2", "EMT312", "EMT1BLUE", "EMT212", "EMT12", "EMT3",
    "EMT112", "EMT114", "EMT34", "EMT1",
  ];
  const emtDescriptions = {
    EMT12: '1/2" EMT conduit',
    EMT34: '3/4" EMT conduit',
    EMT1: '1" EMT conduit',
    EMT1BLUE: '1" EMT blue conduit',
    EMT114: '1-1/4" EMT conduit',
    EMT112: '1-1/2" EMT conduit',
    EMT2: '2" EMT conduit',
    EMT212: '2-1/2" EMT conduit',
    EMT3: '3" EMT conduit',
    EMT312: '3-1/2" EMT conduit',
    EMT4: '4" EMT conduit',
  };
  const items = emtSkus.map(sku => ({
    vendor: "CON",
    sku,
    description: emtDescriptions[sku],
  }));
  const sourceSnapshot = structuredClone(items);

  const groups = groupCatalogItemsByType(items);

  assert.deepEqual(groups.map(({ type }) => type), ["EMT"]);
  assert.deepEqual(groups[0].items.map(({ sku }) => sku), [
    "EMT12", "EMT34", "EMT1", "EMT1BLUE", "EMT114", "EMT112",
    "EMT2", "EMT212", "EMT3", "EMT312", "EMT4",
  ]);
  assert.deepEqual(items, sourceSnapshot, "grouping and sorting must not mutate source records");
});

test("catalog grouping recognizes conduit schedules and strut and gives unknown items a deterministic fallback", () => {
  const items = [
    { vendor: "Z", sku: "MISC2", description: "Unclassified connector" },
    { vendor: "A", sku: "MISC2", description: "Another unclassified item" },
    { vendor: "A", sku: "MISC1", description: "Unclassified bracket" },
    { vendor: "PVC", sku: "80PVC4", description: '4" PVC conduit, Schedule 80' },
    { vendor: "PVC", sku: "80PVC2", description: '2" PVC conduit, Schedule 80' },
    { vendor: "STRUT", sku: "CHANNEL", description: "Slotted strut channel" },
    { vendor: "PVC", sku: "PVC34", description: '3/4" PVC conduit, Schedule 40' },
    { vendor: "PVC", sku: "PVC2", description: '2" PVC conduit, Schedule 40' },
    { vendor: "CON", sku: "IMC12", description: '1/2" intermediate metal conduit (IMC)' },
    { vendor: "CON", sku: "IMC4", description: '4" intermediate metal conduit (IMC)' },
    { vendor: "CON", sku: "GAL34", description: '3/4" galvanized rigid conduit' },
    { vendor: "CON", sku: "GAL12", description: '1/2" galvanized rigid conduit' },
  ];
  const groups = groupCatalogItemsByType(items);

  assert.deepEqual(groups.map(({ type }) => type), [
    "Rigid conduit", "IMC", "PVC Schedule 40", "PVC Schedule 80", "Strut", "Other items",
  ]);
  assert.deepEqual(groups.find(({ type }) => type === "Rigid conduit").items.map(({ sku }) => sku), [
    "GAL12", "GAL34",
  ]);
  assert.deepEqual(groups.find(({ type }) => type === "IMC").items.map(({ sku }) => sku), [
    "IMC12", "IMC4",
  ]);
  assert.deepEqual(groups.find(({ type }) => type === "PVC Schedule 40").items.map(({ sku }) => sku), [
    "PVC34", "PVC2",
  ]);
  assert.deepEqual(groups.find(({ type }) => type === "PVC Schedule 80").items.map(({ sku }) => sku), [
    "80PVC2", "80PVC4",
  ]);
  assert.deepEqual(groups.find(({ type }) => type === "Other items").items.map(({ sku }) => sku), [
    "MISC1", "MISC2", "MISC2",
  ]);
});

test("catalog SKU size codes provide a diameter fallback when descriptions omit the size", () => {
  const items = [
    { vendor: "CON", sku: "EMT114", description: "EMT conduit" },
    { vendor: "CON", sku: "EMT34", description: "EMT conduit" },
    { vendor: "CON", sku: "EMT12", description: "EMT conduit" },
  ];

  assert.deepEqual(groupCatalogItemsByType(items)[0].items.map(({ sku }) => sku), [
    "EMT12", "EMT34", "EMT114",
  ]);
});

test("catalog search filters all searchable descriptions before regrouping without reordering matches", () => {
  const items = [
    { vendor: "CON", sku: "EMT2", description: '2" EMT conduit', expandedDescription: "Blue finish" },
    { vendor: "PVC", sku: "PVC34", description: '3/4" PVC Schedule 40 conduit' },
    { vendor: "CON", sku: "EMT12", description: '1/2" EMT conduit', expandedDescription: "Blue finish" },
  ];

  const filtered = filterCatalogItems(items, "blue");
  const groups = groupCatalogItemsByType(filtered);

  assert.deepEqual(groups.map(({ type, items: groupedItems }) => [
    type,
    groupedItems.map(({ sku }) => sku),
  ]), [["EMT", ["EMT12", "EMT2"]]]);
  assert.deepEqual(filterCatalogItems(items, "does not exist"), []);
  assert.deepEqual(filterCatalogItems(items, "  "), items);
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
