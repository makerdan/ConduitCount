import assert from "node:assert/strict";
import test from "node:test";
import type { NextFunction, Request, Response } from "express";
import {
  CreateCountSessionBody,
  CreateYardItemBody,
  ListSuppliedCatalogResponse,
} from "@workspace/api-zod";
import { createCatalogImportEndpoint } from "./catalogImportEndpoint";
import { getCountSessionTitle } from "./countSessionTitle";
import { listSuppliedCatalog } from "../data/suppliedCatalog";
import { planCountAreaUpdate } from "./pipeyardAreaUpdate";

type ImportItem = {
  vendor: string;
  sku: string;
  description: string;
  expandedDescription?: string | null;
  unitLength: 10 | 16 | 20;
  liftSizes: number[];
  idNotes?: string | null;
};

const makeItem = (overrides: Partial<ImportItem> = {}): ImportItem => ({
  vendor: "North Pipe",
  sku: "NP-100",
  description: "EMT conduit",
  expandedDescription: null,
  unitLength: 10,
  liftSizes: [25],
  idNotes: null,
  ...overrides,
});

function responseRecorder() {
  const result: { statusCode: number; body: unknown } = { statusCode: 200, body: undefined };
  const response = {
    status(code: number) {
      result.statusCode = code;
      return response;
    },
    json(body: unknown) {
      result.body = body;
      return response;
    },
  } as unknown as Response;
  return { result, response };
}

async function callEndpoint(
  handler: ReturnType<typeof createCatalogImportEndpoint>,
  body: unknown,
) {
  const { result, response } = responseRecorder();
  await handler(
    { body } as Request,
    response,
    (() => undefined) as NextFunction,
  );
  return result;
}

function makeStore() {
  const users = new Map<string, Map<string, ImportItem>>();
  const insertRows = async (userId: string, items: ImportItem[]) => {
    let catalog = users.get(userId);
    if (!catalog) {
      catalog = new Map();
      users.set(userId, catalog);
    }
    const created: Array<{ vendor: string; sku: string }> = [];
    for (const item of items) {
      const key = JSON.stringify([item.vendor, item.sku]);
      if (catalog.has(key)) continue;
      catalog.set(key, structuredClone(item));
      created.push({ vendor: item.vendor, sku: item.sku });
    }
    return created;
  };
  return { users, insertRows };
}

test("invalid row rejects the complete request before any insert", async () => {
  const store = makeStore();
  let writes = 0;
  const handler = createCatalogImportEndpoint({
    getUserId: () => "yard-A",
    insertRows: async (userId, items) => {
      writes += 1;
      return store.insertRows(userId, items);
    },
  });

  const response = await callEndpoint(handler, {
    items: [makeItem(), makeItem({ sku: "NP-BAD", unitLength: 11 as 10 })],
  });

  assert.equal(response.statusCode, 400);
  assert.equal(writes, 0);
  assert.equal(store.users.size, 0);
});

test("existing vendor/SKU match is reported and left unchanged", async () => {
  const store = makeStore();
  const original = makeItem({ description: "Original item description", liftSizes: [10] });
  await store.insertRows("yard-A", [original]);
  const handler = createCatalogImportEndpoint({ getUserId: () => "yard-A", insertRows: store.insertRows });

  const response = await callEndpoint(handler, {
    items: [makeItem({ description: "Different text", liftSizes: [99] }), makeItem({ sku: "NP-200" })],
  });

  const body = response.body as { created: number; existing: number; rows: Array<{ status: string }> };
  assert.equal(response.statusCode, 200);
  assert.equal(body.created, 1);
  assert.equal(body.existing, 1);
  assert.deepEqual(body.rows.map((row) => row.status), ["existing", "created"]);
  assert.deepEqual(store.users.get("yard-A")?.get(JSON.stringify(["North Pipe", "NP-100"])), original);
});

test("unauthenticated requests cannot read or write catalog rows", async () => {
  const store = makeStore();
  let writes = 0;
  const handler = createCatalogImportEndpoint({
    getUserId: () => null,
    insertRows: async (userId, items) => {
      writes += 1;
      return store.insertRows(userId, items);
    },
  });

  const response = await callEndpoint(handler, { items: [makeItem()] });
  assert.equal(response.statusCode, 401);
  assert.equal(writes, 0);
  assert.equal(store.users.size, 0);
});

test("authenticated import only accesses the session user's catalog", async () => {
  const store = makeStore();
  const otherUserItem = makeItem({ vendor: "Private Vendor", sku: "PRIVATE-1" });
  await store.insertRows("yard-B", [otherUserItem]);
  const handler = createCatalogImportEndpoint({ getUserId: () => "yard-A", insertRows: store.insertRows });

  const response = await callEndpoint(handler, { items: [makeItem({ vendor: "Private Vendor", sku: "PRIVATE-1" })] });
  const body = response.body as { created: number; existing: number };
  assert.equal(response.statusCode, 200);
  assert.equal(body.created, 1);
  assert.equal(body.existing, 0);
  assert.deepEqual(store.users.get("yard-B")?.get(JSON.stringify(["Private Vendor", "PRIVATE-1"])), otherUserItem);
  assert.equal(store.users.get("yard-A")?.has(JSON.stringify(["Private Vendor", "PRIVATE-1"])), true);
});

test("in-file duplicates, unknown ownership fields, and row overflow fail before inserts", async () => {
  const store = makeStore();
  let writes = 0;
  const handler = createCatalogImportEndpoint({
    getUserId: () => "yard-A",
    insertRows: async (userId, items) => {
      writes += 1;
      return store.insertRows(userId, items);
    },
  });

  const duplicateResponse = await callEndpoint(handler, { items: [makeItem(), makeItem()] });
  const ownershipResponse = await callEndpoint(handler, {
    items: [{ ...makeItem(), userId: "yard-B", sourceFilePath: "/private/file.csv" }],
  });
  const limitResponse = await callEndpoint(handler, {
    items: Array.from({ length: 501 }, (_, index) => makeItem({ sku: `SKU-${index}` })),
  });

  assert.equal(duplicateResponse.statusCode, 400);
  assert.equal(ownershipResponse.statusCode, 400);
  assert.equal(limitResponse.statusCode, 400);
  assert.equal(writes, 0);
  assert.equal(store.users.size, 0);
});

test("count session names are optional, blank names use a readable fallback, and supplied names remain", () => {
  const countDate = new Date("2026-10-22T00:00:00.000Z");
  const baseSession = { countDate, countMethod: "primary_only" };
  assert.equal(CreateCountSessionBody.safeParse(baseSession).success, true);
  assert.equal(CreateCountSessionBody.safeParse({ title: "", ...baseSession }).success, true);
  assert.equal(getCountSessionTitle(undefined, countDate), "Count — Oct 22, 2026");
  assert.equal(getCountSessionTitle("   ", countDate), "Count — Oct 22, 2026");
  assert.equal(getCountSessionTitle("  Morning count  ", countDate), "Morning count");
  assert.equal(
    CreateCountSessionBody.safeParse({ title: "Morning count", ...baseSession }).success,
    true,
  );
  assert.equal(
    CreateCountSessionBody.safeParse({
      countDate,
      countMethod: "areas_first",
      areaNames: ["North yard"],
    }).success,
    true,
  );
});

test("supplied catalog choices validate and are sorted by vendor and SKU", () => {
  const sorted = listSuppliedCatalog();
  const response = ListSuppliedCatalogResponse.safeParse(listSuppliedCatalog());
  assert.equal(response.success, true);
  assert.deepEqual(
    sorted.map(({ vendor, sku }) => `${vendor}\u0000${sku}`),
    [...sorted]
      .sort((left, right) => left.vendor.localeCompare(right.vendor) || left.sku.localeCompare(right.sku))
      .map(({ vendor, sku }) => `${vendor}\u0000${sku}`),
  );
  const first = sorted[0];
  assert.ok(first);
  assert.equal(CreateYardItemBody.safeParse({
    ...first,
    images: [],
  }).success, true);
});

test("area edits preserve existing location IDs and keep primary location last", () => {
  const plan = planCountAreaUpdate([
    { id: "area-1", name: "Receiving", kind: "area", position: 0 },
    { id: "area-2", name: "North rack", kind: "area", position: 1 },
    { id: "primary", name: "Primary location", kind: "primary", position: 2 },
  ], ["Inbound", "North rack", "Overflow"]);

  assert.deepEqual(plan, {
    ok: true,
    renamedAreas: [
      { id: "area-1", name: "Inbound", position: 0 },
      { id: "area-2", name: "North rack", position: 1 },
    ],
    addedAreas: [{ name: "Overflow", position: 2 }],
    primaryLocationId: "primary",
    primaryPosition: 3,
  });
});

test("new areas can be inserted between saved areas without changing their IDs", () => {
  const plan = planCountAreaUpdate([
    { id: "area-1", name: "Receiving", kind: "area", position: 0 },
    { id: "area-2", name: "North rack", kind: "area", position: 1 },
    { id: "primary", name: "Primary location", kind: "primary", position: 2 },
  ], ["North rack", "Overflow", "Receiving"], ["area-2", null, "area-1"]);

  assert.deepEqual(plan, {
    ok: true,
    renamedAreas: [
      { id: "area-2", name: "North rack", position: 0 },
      { id: "area-1", name: "Receiving", position: 2 },
    ],
    addedAreas: [{ name: "Overflow", position: 1 }],
    primaryLocationId: "primary",
    primaryPosition: 3,
  });
});

test("older clients can continue appending new areas with an existing-area-only order", () => {
  const plan = planCountAreaUpdate([
    { id: "area-1", name: "Receiving", kind: "area", position: 0 },
    { id: "area-2", name: "North rack", kind: "area", position: 1 },
    { id: "primary", name: "Primary location", kind: "primary", position: 2 },
  ], ["Receiving", "North rack", "Overflow"], ["area-1", "area-2"]);

  assert.deepEqual(plan, {
    ok: true,
    renamedAreas: [
      { id: "area-1", name: "Receiving", position: 0 },
      { id: "area-2", name: "North rack", position: 1 },
    ],
    addedAreas: [{ name: "Overflow", position: 2 }],
    primaryLocationId: "primary",
    primaryPosition: 3,
  });
});

test("area reordering rejects missing, duplicate, or foreign location IDs and missing new-area markers", () => {
  const locations = [
    { id: "area-1", name: "Receiving", kind: "area", position: 0 },
    { id: "area-2", name: "North rack", kind: "area", position: 1 },
    { id: "primary", name: "Primary location", kind: "primary", position: 2 },
  ];
  assert.equal(planCountAreaUpdate(locations, ["Receiving", "North rack"], ["area-1"]).ok, false);
  assert.equal(planCountAreaUpdate(locations, ["Receiving", "North rack"], ["area-1", "area-1"]).ok, false);
  assert.equal(planCountAreaUpdate(locations, ["Receiving", "North rack"], ["area-1", "other"]).ok, false);
  assert.equal(planCountAreaUpdate(locations, ["Receiving", "North rack", "Overflow"], ["area-1", null]).ok, false);
  assert.equal(planCountAreaUpdate(locations, ["Receiving", "North rack", "Overflow"], ["area-1", "area-1", null]).ok, false);
});

test("area edits reject deleting existing areas or exceeding the area limit", () => {
  const locations = [
    { id: "area-1", name: "Receiving", kind: "area", position: 0 },
    { id: "primary", name: "Primary location", kind: "primary", position: 1 },
  ];
  assert.equal(planCountAreaUpdate(locations, []).ok, false);
  assert.equal(planCountAreaUpdate(locations, Array.from({ length: 21 }, (_, index) => `Area ${index}`)).ok, false);
  assert.equal(planCountAreaUpdate(locations, ["Receiving", " receiving "]).ok, false);
});

test("area edits preserve legacy primary counts by keeping the primary step virtual", () => {
  const plan = planCountAreaUpdate([
    { id: "area-1", name: "Receiving", kind: "area", position: 0 },
  ], ["Receiving", "Overflow"]);
  assert.deepEqual(plan, {
    ok: true,
    renamedAreas: [{ id: "area-1", name: "Receiving", position: 0 }],
    addedAreas: [{ name: "Overflow", position: 1 }],
    primaryLocationId: null,
    primaryPosition: 2,
  });
});
