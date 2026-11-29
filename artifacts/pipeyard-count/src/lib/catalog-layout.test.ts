import assert from "node:assert/strict";
import test from "node:test";
import type { CatalogItem } from "@workspace/api-client-react";
import { buildCatalogGroups, emptyCatalogLayout, reorderIds } from "./catalog-layout";

const item = (sku: string, description: string, id = sku): CatalogItem => ({
  id,
  vendor: "Fixture",
  sku,
  description,
  expandedDescription: null,
  unitLength: 10,
  bundleSize: null,
  liftSizes: [],
  idNotes: null,
  images: [],
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
});

test("catalog layout preserves default diameter order and applies assignments before search", () => {
  const small = item("EMT12", '1/2" EMT conduit');
  const moved = item("EMT34RED", '3/4" EMT conduit');
  const large = item("EMT1", '1" EMT conduit');
  const other = item("OTHER", "Plastic connector");
  const groupId = "00000000-0000-4000-8000-000000000001";
  const layout = {
    ...emptyCatalogLayout,
    groups: [{ id: groupId, name: "Special" }],
    assignments: [{ itemId: moved.id, groupId }],
  };

  const full = buildCatalogGroups([large, moved, other, small], layout);
  assert.deepEqual(full.map((group) => [group.type, group.items.map((entry) => entry.sku)]), [
    ["EMT", ["EMT12", "EMT1"]],
    ["Other items", ["OTHER"]],
    ["Special", ["EMT34RED"]],
  ]);
  const filtered = buildCatalogGroups([large, moved, other, small], layout, "EMT34RED");
  assert.deepEqual(filtered.map((group) => [group.type, group.items.map((entry) => entry.sku)]), [
    ["Special", ["EMT34RED"]],
  ]);
  assert.equal(layout.assignments.length, 1, "searching does not discard hidden layout settings");
});

test("alphabetical and custom modes use displayed names and retain deterministic fallback", () => {
  const one = item("EMT34", '3/4" EMT conduit', "00000000-0000-4000-8000-000000000001");
  const two = item("EMT12", '1/2" EMT conduit', "00000000-0000-4000-8000-000000000002");
  const three = item("EMT1", '1" EMT conduit', "00000000-0000-4000-8000-000000000003");
  const base = buildCatalogGroups([one, two, three], emptyCatalogLayout)[0];
  assert.deepEqual(base.items.map((entry) => entry.sku), ["EMT12", "EMT34", "EMT1"]);

  const alphabetic = buildCatalogGroups([one, two, three], {
    ...emptyCatalogLayout,
    itemOrders: [{ groupId: "auto:EMT", mode: "alphabetical", itemIds: [] }],
  })[0];
  assert.deepEqual(alphabetic.items.map((entry) => entry.sku), ["EMT1", "EMT12", "EMT34"]);

  const custom = buildCatalogGroups([one, two, three], {
    ...emptyCatalogLayout,
    itemOrders: [{
      groupId: "auto:EMT",
      mode: "custom",
      itemIds: [three.id, one.id],
    }],
  })[0];
  assert.deepEqual(custom.items.map((entry) => entry.sku), ["EMT1", "EMT34", "EMT12"]);
  assert.deepEqual(reorderIds(custom.items.map((entry) => entry.id), one.id, -1), [
    one.id,
    three.id,
    two.id,
  ]);
});
