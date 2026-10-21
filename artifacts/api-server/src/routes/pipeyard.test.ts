import assert from "node:assert/strict";
import test from "node:test";
import type { NextFunction, Request, Response } from "express";
import { createCatalogImportEndpoint } from "./catalogImportEndpoint";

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
