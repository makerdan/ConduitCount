import assert from "node:assert/strict";
import test from "node:test";
import {
  suppliedCatalog,
  type SuppliedCatalogImportRow,
} from "../../data/suppliedCatalog";
import { seedAdminCatalogDefaultsOnOwnCatalog } from "../pipeyardAdminDefaults";

type StoredItem = SuppliedCatalogImportRow | {
  vendor: string;
  sku: string;
  description: string;
};

function makeCatalogStore() {
  const users = new Map<string, Map<string, StoredItem>>();
  const insertIfMissing = async (rows: SuppliedCatalogImportRow[]) => {
    let catalog = users.get(rows[0]?.userId ?? "");
    if (!catalog) {
      catalog = new Map();
      users.set(rows[0]?.userId ?? "", catalog);
    }
    const inserted: Array<{ id: string }> = [];
    for (const row of rows) {
      const key = JSON.stringify([row.vendor, row.sku]);
      if (catalog.has(key)) continue;
      catalog.set(key, structuredClone(row));
      inserted.push({ id: `id-${inserted.length}` });
    }
    return inserted;
  };
  return { users, insertIfMissing };
}

test("admin catalog initialization adds all 50 supplied rows and is repeat-safe", async () => {
  const store = makeCatalogStore();
  const userId = "pipeyard-admin";
  const existing = {
    ...suppliedCatalog[0],
    description: "Admin-customized description",
    liftSizes: [999],
    images: ["/private/admin-photo.png"],
    userId,
  };
  const custom = {
    vendor: "Custom vendor",
    sku: "CUSTOM-1",
    description: "Admin's existing item",
  };
  store.users.set(userId, new Map([
    [JSON.stringify([existing.vendor, existing.sku]), structuredClone(existing)],
    [JSON.stringify([custom.vendor, custom.sku]), structuredClone(custom)],
  ]));

  const initialize = () => seedAdminCatalogDefaultsOnOwnCatalog({
    actorId: userId,
    scope: { userId, workspaceId: null },
    isAdministrator: async (id) => id === userId,
    insertIfMissing: store.insertIfMissing,
  });
  const first = await initialize();
  const afterFirst = structuredClone([...store.users.get(userId)!.entries()]);
  const second = await initialize();
  const catalog = store.users.get(userId)!;
  const suppliedRows = suppliedCatalog.map((item) => catalog.get(JSON.stringify([item.vendor, item.sku])));

  assert.equal(first?.total, 50);
  assert.equal(first?.created, 49);
  assert.equal(second?.created, 0);
  assert.equal(catalog.size, 51);
  assert.equal(suppliedRows.filter(Boolean).length, 50);
  assert.deepEqual(catalog.get(JSON.stringify([existing.vendor, existing.sku])), existing);
  assert.deepEqual(catalog.get(JSON.stringify([custom.vendor, custom.sku])), custom);
  assert.deepEqual([...catalog.entries()], afterFirst);
});

test("ordinary users and admins viewing another account do not trigger catalog seeding", async () => {
  const store = makeCatalogStore();
  const adminId = "pipeyard-admin";
  const ordinaryId = "ordinary-user";
  let roleChecks = 0;
  const existingOtherItem = {
    vendor: "Private vendor",
    sku: "PRIVATE-1",
    description: "Do not alter",
  };
  store.users.set(ordinaryId, new Map([
    [JSON.stringify([existingOtherItem.vendor, existingOtherItem.sku]), existingOtherItem],
  ]));

  const ordinaryResult = await seedAdminCatalogDefaultsOnOwnCatalog({
    actorId: ordinaryId,
    scope: { userId: ordinaryId, workspaceId: null },
    isAdministrator: async () => {
      roleChecks += 1;
      return false;
    },
    insertIfMissing: store.insertIfMissing,
  });
  const otherAccountResult = await seedAdminCatalogDefaultsOnOwnCatalog({
    actorId: adminId,
    scope: { userId: ordinaryId, workspaceId: null },
    isAdministrator: async () => {
      roleChecks += 1;
      return true;
    },
    insertIfMissing: store.insertIfMissing,
  });

  assert.equal(ordinaryResult, null);
  assert.equal(otherAccountResult, null);
  assert.equal(roleChecks, 1);
  assert.deepEqual([...store.users.get(ordinaryId)!.values()], [existingOtherItem]);
  assert.equal(store.users.has(adminId), false);
});

test("simultaneous admin catalog initialization remains duplicate-safe", async () => {
  const store = makeCatalogStore();
  const userId = "pipeyard-admin";
  const initialize = () => seedAdminCatalogDefaultsOnOwnCatalog({
    actorId: userId,
    scope: { userId, workspaceId: null },
    isAdministrator: async () => true,
    insertIfMissing: store.insertIfMissing,
  });

  await Promise.all([initialize(), initialize()]);

  const catalog = store.users.get(userId)!;
  assert.equal(catalog.size, suppliedCatalog.length);
  for (const item of suppliedCatalog) {
    assert.equal(catalog.has(JSON.stringify([item.vendor, item.sku])), true);
  }
});

test("admin workspace catalog initialization does not seed private defaults into a workspace", async () => {
  const store = makeCatalogStore();
  let roleChecks = 0;
  const result = await seedAdminCatalogDefaultsOnOwnCatalog({
    actorId: "pipeyard-admin",
    scope: { userId: "pipeyard-admin", workspaceId: "workspace-id" },
    isAdministrator: async () => {
      roleChecks += 1;
      return true;
    },
    insertIfMissing: store.insertIfMissing,
  });

  assert.equal(result, null);
  assert.equal(roleChecks, 0);
  assert.equal(store.users.size, 0);
});
