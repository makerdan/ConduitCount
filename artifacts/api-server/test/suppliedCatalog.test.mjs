import assert from "node:assert/strict";
import test from "node:test";
import {
  importSuppliedCatalogForUser,
  suppliedCatalog,
} from "../src/data/suppliedCatalog.ts";
import {
  calculateCountLineTotals,
  calculateCountSessionTotals,
} from "../src/routes/pipeyardCountTotals.ts";

// Verified against the supplied 50-row ODS catalog and the supplied lift PDF.
// Lift sizes are pieces per lift, converted from the sheet's footage using
// each SKU's actual stock length.
const referenceRows = [
  ["H1320SX10PG", 10, []],
  ["B54SH120GLV", 10, []],
  ["GAL12", 10, [250]],
  ["GAL34", 10, [200]],
  ["GAL114", 10, [90]],
  ["TXU0NC0R200A16FT", 16, []],
  ["GAL212", 10, [37]],
  ["EMT34RED", 10, []],
  ["GAL3", 10, [30]],
  ["EMT1BLUE", 10, []],
  ["GAL2", 10, [60]],
  ["EMT12", 10, [700]],
  ["80PVC1", 10, [360]],
  ["PVC4X20", 20, [57]],
  ["IMC4", 10, [24]],
  ["GAL112", 10, [80]],
  ["PVC2X20", 20, [140]],
  ["PVC34", 10, [440]],
  ["EMT212", 10, [61]],
  ["EMT4", 10, [30]],
  ["EMT3", 10, [51]],
  ["EMT312", 10, [37]],
  ["80PVC34", 10, [440]],
  ["80PVC2", 10, [140]],
  ["80PVC3", 10, [88]],
  ["PVC312", 10, [63]],
  ["PVC3", 10, [88]],
  ["EMT114", 10, [200]],
  ["PVC112", 10, [225]],
  ["80PVC114", 10, [330]],
  ["PVC212", 10, [93]],
  ["EMT34", 10, [500]],
  ["EMT112", 10, [150]],
  ["EMT1", 10, [300]],
  ["EMT2", 10, [120]],
  ["IMC2", 10, [80]],
  ["80PVC4", 10, [57]],
  ["80PVC112", 10, [225]],
  ["IMC212", 10, [37]],
  ["IMC12", 10, [350]],
  ["IMC34", 10, [250]],
  ["IMC114", 10, [135]],
  ["IMC112", 10, [110]],
  ["IMC3", 10, [30]],
  ["PVC12", 10, [600]],
  ["PVC2", 10, [70, 140]],
  ["PVC1", 10, [360]],
  ["PVC114", 10, [330]],
  ["PVC6", 10, [26]],
  ["PVC4", 10, [57]],
];

test("supplied catalog matches the reference SKUs, stock lengths, and lift sizes", () => {
  assert.equal(
    suppliedCatalog.length,
    50,
    "The supplied ODS catalog contains exactly 50 import rows",
  );

  assert.deepEqual(
    suppliedCatalog.map(({ sku, unitLength, liftSizes }) => [
      sku,
      unitLength,
      liftSizes,
    ]),
    referenceRows,
    "Catalog SKU, stock length, or pieces-per-lift changed from the source sheets; this can change saved lift totals",
  );
});

test("PVC lift presets preserve source footage using the SKU stock length", () => {
  const catalogBySku = new Map(suppliedCatalog.map((item) => [item.sku, item]));
  const pvc2 = catalogBySku.get("PVC2");
  const pvc2x20 = catalogBySku.get("PVC2X20");
  const pvc4x20 = catalogBySku.get("PVC4X20");

  assert.deepEqual(pvc2?.liftSizes, [70, 140]);
  assert.deepEqual(
    pvc2?.liftSizes.map((piecesPerLift) => piecesPerLift * pvc2.unitLength),
    [700, 1400],
    "PVC2 alternate lifts must represent 700 ft and 1,400 ft",
  );
  assert.equal(
    pvc2x20?.liftSizes[0] * pvc2x20?.unitLength,
    2800,
    "PVC2X20 must represent 2,800 ft using 20-foot stock",
  );
  assert.equal(
    pvc4x20?.liftSizes[0] * pvc4x20?.unitLength,
    1140,
    "PVC4X20 must represent 1,140 ft using 20-foot stock",
  );
});

test("saved lift counts and session totals use each imported item's stock length", () => {
  const catalogBySku = new Map(suppliedCatalog.map((item) => [item.sku, item]));
  const tenFootItem = catalogBySku.get("GAL12");
  const twentyFootPvcItem = catalogBySku.get("PVC2X20");
  assert.ok(tenFootItem);
  assert.ok(twentyFootPvcItem);

  const tenFootSavedLine = {
    primarySingles: 0,
    primaryBundleCount: 0,
    primaryBundleSize: 5,
    overstockSingles: 0,
    overstockLifts: [
      {
        piecesPerLift: tenFootItem.liftSizes[0],
        liftCount: 2,
      },
    ],
  };
  const twentyFootSavedLine = {
    primarySingles: 0,
    primaryBundleCount: 0,
    primaryBundleSize: 5,
    overstockSingles: 0,
    overstockLifts: [
      {
        piecesPerLift: twentyFootPvcItem.liftSizes[0],
        liftCount: 3,
      },
    ],
  };

  const tenFootTotals = calculateCountLineTotals(
    tenFootSavedLine,
    tenFootItem.unitLength,
  );
  const twentyFootTotals = calculateCountLineTotals(
    twentyFootSavedLine,
    twentyFootPvcItem.unitLength,
  );

  assert.deepEqual(tenFootTotals, {
    totalPieces: 500,
    totalLinearFeet: 5000,
  });
  assert.deepEqual(twentyFootTotals, {
    totalPieces: 420,
    totalLinearFeet: 8400,
  });

  const sessionTotals = calculateCountSessionTotals([
    { line: tenFootSavedLine, unitLength: tenFootItem.unitLength },
    { line: twentyFootSavedLine, unitLength: twentyFootPvcItem.unitLength },
  ]);
  assert.deepEqual(sessionTotals, {
    catalogItemCount: 2,
    countedItemCount: 2,
    totalPieces: tenFootTotals.totalPieces + twentyFootTotals.totalPieces,
    totalLinearFeet:
      tenFootTotals.totalLinearFeet + twentyFootTotals.totalLinearFeet,
  });
});

test("area and primary location quantities combine exactly and count each item once", () => {
  const areaOne = {
    primarySingles: 2,
    primaryBundleCount: 1,
    primaryBundleSize: 5,
    overstockSingles: 3,
    overstockLifts: [{ piecesPerLift: 10, liftCount: 2 }],
  };
  const areaTwo = {
    primarySingles: 4,
    primaryBundleCount: 0,
    primaryBundleSize: 10,
    overstockSingles: 1,
    overstockLifts: [{ piecesPerLift: 20, liftCount: 1 }],
  };
  const primary = {
    primarySingles: 1,
    primaryBundleCount: 2,
    primaryBundleSize: 10,
    overstockSingles: 0,
    overstockLifts: [{ piecesPerLift: 10, liftCount: 1 }],
  };
  const secondItem = {
    primarySingles: 3,
    primaryBundleCount: 0,
    primaryBundleSize: 5,
    overstockSingles: 0,
    overstockLifts: [],
  };

  assert.deepEqual(
    calculateCountSessionTotals([
      { itemId: "same-item", line: areaOne, unitLength: 10 },
      { itemId: "same-item", line: areaTwo, unitLength: 10 },
      { itemId: "same-item", line: primary, unitLength: 10 },
      { itemId: "another-item", line: secondItem, unitLength: 20 },
    ]),
    {
      catalogItemCount: 2,
      countedItemCount: 2,
      totalPieces: 89,
      totalLinearFeet: 920,
    },
  );
});

test("lift presets expose the source basis and retain stock-label verification notes", () => {
  const bySku = new Map(suppliedCatalog.map((item) => [item.sku, item]));
  const pvc20 = bySku.get("PVC2X20");
  const rigid = bySku.get("GAL12");

  assert.match(
    pvc20.expandedDescription,
    /Supplier lift-sheet footage.*20-foot stock length/,
  );
  assert.match(
    rigid.expandedDescription,
    /Supplier lift-sheet footage.*10-foot stock length/,
  );
  assert.match(rigid.idNotes, /verify the stock length if the label differs/);
});

test("20-foot strut sheet SKUs are not incorrectly matched to supplied catalog rows", () => {
  const unmatchedTwentyFootStrutSkus = [
    "A1200HS20PG-TAB",
    "B1400HS20PG-TAB",
    "A120020PG-TAB",
    "B54SH240GLV-BLI",
    "B22SH240GLV-BLI",
  ];
  const suppliedSkus = new Set(suppliedCatalog.map(({ sku }) => sku));
  for (const sku of unmatchedTwentyFootStrutSkus) {
    assert.equal(
      suppliedSkus.has(sku),
      false,
      `${sku} is listed as 20-foot strut in the lift sheet, not as a supplied catalog item`,
    );
  }
  assert.deepEqual(
    suppliedCatalog
      .filter(({ sku }) => ["H1320SX10PG", "B54SH120GLV"].includes(sku))
      .map(({ sku, unitLength, liftSizes }) => [sku, unitLength, liftSizes]),
    [
      ["H1320SX10PG", 10, []],
      ["B54SH120GLV", 10, []],
    ],
    "The supplied 10-foot strut rows must not inherit the sheet's unmatched 20-foot strut bundle data",
  );
});

test("supplied catalog imports are duplicate-safe and scoped to each account", async () => {
  const rowsByAccountAndSku = new Map();
  const insertIfMissing = async (rows) => {
    const inserted = [];
    for (const row of rows) {
      const key = `${row.userId}\u0000${row.vendor}\u0000${row.sku}`;
      if (rowsByAccountAndSku.has(key)) continue;
      const id = `item-${rowsByAccountAndSku.size + 1}`;
      rowsByAccountAndSku.set(key, { ...row, id });
      inserted.push({ id });
    }
    return inserted;
  };

  const firstImport = await importSuppliedCatalogForUser(
    "account-a",
    insertIfMissing,
  );
  const repeatedImport = await importSuppliedCatalogForUser(
    "account-a",
    insertIfMissing,
  );
  const otherAccountImport = await importSuppliedCatalogForUser(
    "account-b",
    insertIfMissing,
  );

  assert.deepEqual(firstImport, { total: 50, created: 50, existing: 0 });
  assert.deepEqual(repeatedImport, { total: 50, created: 0, existing: 50 });
  assert.deepEqual(otherAccountImport, {
    total: 50,
    created: 50,
    existing: 0,
  });
  assert.equal(rowsByAccountAndSku.size, 100);
  assert.ok(
    [...rowsByAccountAndSku.values()].every(
      ({ userId, images }) =>
        ["account-a", "account-b"].includes(userId) && images.length === 0,
    ),
    "Every imported row must be assigned to the requested account with an empty image list",
  );
});
