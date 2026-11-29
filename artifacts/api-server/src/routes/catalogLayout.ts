import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import type { IRouter, Request, Response } from "express";
import {
  GetCatalogLayoutResponse,
  SaveCatalogLayoutBody,
  SaveCatalogLayoutResponse,
} from "@workspace/api-zod";
import {
  db,
  yardCatalogLayoutsTable,
  yardItemsTable,
  yardWorkspaceMembersTable,
  type CatalogLayoutDocument,
} from "@workspace/db";
import type { DataScope } from "./pipeyardMap";

type ScopeResolver = (req: Request, res: Response) => Promise<DataScope | null>;
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Layout = CatalogLayoutDocument;

const automaticGroupNames = [
  "EMT",
  "Rigid conduit",
  "IMC",
  "PVC Schedule 40",
  "PVC Schedule 80",
  "PVC conduit",
  "Strut",
  "Other items",
] as const;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const automaticGroupId = (name: string) => `auto:${name}`;
const emptyLayout = (): Layout => ({
  groups: [],
  assignments: [],
  groupOrderMode: "default",
  groupOrder: [],
  itemOrders: [],
});

function itemScope(scope: DataScope) {
  return scope.workspaceId
    ? eq(yardItemsTable.workspaceId, scope.workspaceId)
    : and(isNull(yardItemsTable.workspaceId), eq(yardItemsTable.userId, scope.userId));
}

function layoutScope(scope: DataScope) {
  return scope.workspaceId
    ? eq(yardCatalogLayoutsTable.workspaceId, scope.workspaceId)
    : and(isNull(yardCatalogLayoutsTable.workspaceId), eq(yardCatalogLayoutsTable.userId, scope.userId));
}

function groupNameKey(name: string) {
  return name.normalize("NFC").trim().toLocaleLowerCase("en-US");
}

function allowedGroupIds(layout: Layout) {
  return new Set([
    ...automaticGroupNames.map(automaticGroupId),
    ...layout.groups.map((group) => group.id),
  ]);
}

export async function getCatalogLayoutGroupIds(
  connection: Pick<Tx, "select">,
  scope: DataScope,
) {
  const [row] = await connection
    .select({ layout: yardCatalogLayoutsTable.layout })
    .from(yardCatalogLayoutsTable)
    .where(layoutScope(scope))
    .limit(1);
  return allowedGroupIds(row?.layout ?? emptyLayout());
}

function reconcileLayout(layout: Layout, activeItemIds: Set<string>): Layout {
  const groups = layout.groups.filter((group) => uuidPattern.test(group.id));
  const groupIds = allowedGroupIds({ ...layout, groups });
  const groupOrder = layout.groupOrder.filter((id, index, all) =>
    groupIds.has(id) && all.indexOf(id) === index);
  const itemOrders = layout.itemOrders
    .filter((order, index, all) =>
      groupIds.has(order.groupId) && all.findIndex((entry) => entry.groupId === order.groupId) === index)
    .map((order) => ({
      ...order,
      itemIds: order.itemIds.filter((id, index, all) =>
        activeItemIds.has(id) && all.indexOf(id) === index),
    }));
  return {
    groups,
    assignments: layout.assignments
      .filter((assignment) =>
        activeItemIds.has(assignment.itemId) &&
        assignment.groupId !== null &&
        groupIds.has(assignment.groupId))
      .filter((assignment, index, all) =>
        all.findIndex((entry) => entry.itemId === assignment.itemId) === index),
    groupOrderMode: layout.groupOrderMode,
    groupOrder,
    itemOrders,
  };
}

function validateNames(layout: Layout, previous: Layout): string | null {
  const priorGroups = new Map(previous.groups.map((group) => [group.id, group.name]));
  const names = new Set(automaticGroupNames.map(groupNameKey));
  const ids = new Set<string>();
  for (const group of layout.groups) {
    const name = group.name.trim();
    if (!name) return "Enter a group name.";
    if (!uuidPattern.test(group.id)) return "A group identifier is invalid.";
    if (ids.has(group.id)) return "Group identifiers must be unique.";
    ids.add(group.id);
    const key = groupNameKey(name);
    if (names.has(key)) return "Group names must be distinct and cannot use a built-in catalog group name.";
    names.add(key);
    if (priorGroups.has(group.id) && priorGroups.get(group.id) !== name) {
      return "Existing groups cannot be renamed or removed.";
    }
  }
  if ([...priorGroups.keys()].some((id) => !ids.has(id))) {
    return "Existing groups cannot be renamed or removed.";
  }
  return null;
}

function validateRelationships(layout: Layout): string | null {
  const groups = new Set(layout.groups.map((group) => group.id));
  const validGroupIds = allowedGroupIds(layout);
  const assignmentIds = new Set<string>();
  for (const assignment of layout.assignments) {
    if (assignmentIds.has(assignment.itemId)) return "Each catalog item can have only one group assignment.";
    assignmentIds.add(assignment.itemId);
    if (assignment.groupId !== null && !validGroupIds.has(assignment.groupId)) {
      return "Choose an existing group or automatic grouping.";
    }
  }
  const orderGroups = new Set<string>();
  for (const id of layout.groupOrder) {
    if (!validGroupIds.has(id)) return "The group order contains a group outside this Yard.";
    if (orderGroups.has(id)) return "The group order contains a duplicate group.";
    orderGroups.add(id);
  }
  const itemOrderGroups = new Set<string>();
  for (const order of layout.itemOrders) {
    if (!validGroupIds.has(order.groupId)) return "An item order refers to a group outside this Yard.";
    if (itemOrderGroups.has(order.groupId)) return "A group has more than one item order.";
    itemOrderGroups.add(order.groupId);
    if (new Set(order.itemIds).size !== order.itemIds.length) {
      return "An item order contains a duplicate catalog item.";
    }
  }
  return null;
}

async function readRow(
  connection: Pick<Tx, "select">,
  scope: DataScope,
) {
  const [row] = await connection
    .select()
    .from(yardCatalogLayoutsTable)
    .where(layoutScope(scope))
    .limit(1);
  return row;
}

async function currentItemIds(connection: Pick<Tx, "select">, scope: DataScope) {
  const rows = await connection
    .select({ id: yardItemsTable.id })
    .from(yardItemsTable)
    .where(itemScope(scope));
  return new Set(rows.map((row) => row.id));
}

async function replyLayout(
  scope: DataScope,
  res: Response,
  connection: Pick<Tx, "select"> = db,
) {
  const [row, activeItemIds] = await Promise.all([
    readRow(connection, scope),
    currentItemIds(connection, scope),
  ]);
  const parsed = GetCatalogLayoutResponse.parse({
    revision: row?.revision ?? 0,
    layout: reconcileLayout(row?.layout ?? emptyLayout(), activeItemIds),
  });
  res.setHeader("Cache-Control", "private, no-store");
  res.json(parsed);
}

async function lockCurrentMembership(tx: Tx, scope: DataScope) {
  if (!scope.workspaceId) return true;
  const [membership] = await tx
    .select({ userId: yardWorkspaceMembersTable.userId })
    .from(yardWorkspaceMembersTable)
    .where(and(
      eq(yardWorkspaceMembersTable.workspaceId, scope.workspaceId),
      eq(yardWorkspaceMembersTable.userId, scope.userId),
    ))
    .for("key share")
    .limit(1);
  return !!membership;
}

function mergeOrder<T extends string>(submitted: T[], previous: T[], fallback: T[]) {
  return [...new Set([...submitted, ...previous, ...fallback])];
}

function mergeLayout(submitted: Layout, previous: Layout, activeItemIds: Set<string>): Layout {
  const groups = [
    ...previous.groups,
    ...submitted.groups.filter((group) =>
      !previous.groups.some((existing) => existing.id === group.id)),
  ];
  const groupIds = allowedGroupIds({ ...submitted, groups });
  const assignments = new Map(
    previous.assignments
      .filter((entry) => activeItemIds.has(entry.itemId) && entry.groupId !== null)
      .map((entry) => [entry.itemId, entry.groupId!]),
  );
  for (const assignment of submitted.assignments) {
    if (!activeItemIds.has(assignment.itemId)) continue;
    if (assignment.groupId === null) assignments.delete(assignment.itemId);
    else assignments.set(assignment.itemId, assignment.groupId);
  }

  const previousOrders = new Map(previous.itemOrders.map((order) => [order.groupId, order]));
  const submittedOrders = new Map(submitted.itemOrders.map((order) => [order.groupId, order]));
  const itemOrders = [...groupIds].flatMap((groupId) => {
    const next = submittedOrders.get(groupId);
    const prior = previousOrders.get(groupId);
    if (!next && !prior) return [];
    return [{
      groupId,
      mode: next?.mode ?? prior!.mode,
      itemIds: mergeOrder(
        next?.itemIds.filter((id) => activeItemIds.has(id)) ?? [],
        prior?.itemIds.filter((id) => activeItemIds.has(id)) ?? [],
        [],
      ),
    }];
  });

  return {
    groups,
    assignments: [...assignments].map(([itemId, groupId]) => ({ itemId, groupId })),
    groupOrderMode: submitted.groupOrderMode,
    groupOrder: mergeOrder(
      submitted.groupOrder,
      previous.groupOrder,
      submitted.groupOrderMode === "custom"
        ? groups.filter((group) => !previous.groups.some((existing) => existing.id === group.id)).map((group) => group.id)
        : [],
    ),
    itemOrders,
  };
}

async function validateReferenceScope(
  tx: Tx,
  scope: DataScope,
  submitted: Layout,
  activeItemIds: Set<string>,
) {
  const referencedIds = [...new Set([
    ...submitted.assignments.map((assignment) => assignment.itemId),
    ...submitted.itemOrders.flatMap((order) => order.itemIds),
  ])];
  const activeReferences = referencedIds.filter((id) => activeItemIds.has(id));
  if (activeReferences.length) {
    const locked = await tx.select({ id: yardItemsTable.id })
      .from(yardItemsTable)
      .where(and(itemScope(scope), inArray(yardItemsTable.id, activeReferences)))
      .for("key share");
    if (locked.length !== activeReferences.length) {
      return "One or more catalog items were removed from this Yard. Refresh the catalog before saving.";
    }
  }

  const unknownScopeIds = referencedIds.filter((id) => !activeItemIds.has(id));
  if (!unknownScopeIds.length) return null;
  const otherYardRows = await tx.select({ id: yardItemsTable.id })
    .from(yardItemsTable)
    .where(inArray(yardItemsTable.id, unknownScopeIds));
  return otherYardRows.length
    ? "One or more catalog items belong to another Yard."
    : null;
}

function replyNotFound(res: Response) {
  res.status(404).json({ error: "The Yard or one of its catalog items could not be found." });
}

export function registerCatalogLayoutRoutes(router: IRouter, requireScope: ScopeResolver) {
  router.get("/yard/catalog-layout", async (req, res): Promise<void> => {
    res.setHeader("Cache-Control", "private, no-store");
    if (req.query.userId !== undefined) {
      res.status(400).json({ error: "Select a Yard instead of a target account." });
      return;
    }
    const scope = await requireScope(req, res);
    if (!scope) return;
    await replyLayout(scope, res);
  });

  router.put("/yard/catalog-layout", async (req, res): Promise<void> => {
    res.setHeader("Cache-Control", "private, no-store");
    if (req.query.userId !== undefined) {
      res.status(400).json({ error: "Select a Yard instead of a target account." });
      return;
    }
    const scope = await requireScope(req, res);
    if (!scope) return;
    const parsed = SaveCatalogLayoutBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "The catalog layout is invalid." });
      return;
    }

    const result = await db.transaction(async (tx) => {
      if (!(await lockCurrentMembership(tx, scope))) {
        return { status: 404 as const, error: "Yard not found" };
      }
      const lockKey = scope.workspaceId
        ? `shared:${scope.workspaceId}`
        : `private:${scope.userId}`;
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`catalog-layout:${lockKey}`}, 0))`);
      const existing = await readRow(tx, scope);
      const currentRevision = existing?.revision ?? 0;
      if (parsed.data.expectedRevision !== currentRevision) {
        return {
          status: 409 as const,
          error: "The catalog layout changed in this Yard. Refresh it and review the latest layout before saving.",
        };
      }

      const submitted = parsed.data.layout as Layout;
      const previous = existing?.layout ?? emptyLayout();
      const nameError = validateNames(submitted, previous);
      if (nameError) return { status: 400 as const, error: nameError };
      const relationshipError = validateRelationships(submitted);
      if (relationshipError) return { status: 400 as const, error: relationshipError };

      const activeItemIds = await currentItemIds(tx, scope);
      const referenceError = await validateReferenceScope(tx, scope, submitted, activeItemIds);
      if (referenceError) return { status: 404 as const, error: referenceError };

      const merged = mergeLayout(submitted, previous, activeItemIds);
      const nextRevision = currentRevision + 1;
      let saved;
      if (existing) {
        [saved] = await tx.update(yardCatalogLayoutsTable)
          .set({ layout: merged, revision: nextRevision, updatedAt: new Date() })
          .where(and(
            eq(yardCatalogLayoutsTable.id, existing.id),
            eq(yardCatalogLayoutsTable.revision, currentRevision),
          ))
          .returning();
      } else {
        [saved] = await tx.insert(yardCatalogLayoutsTable)
          .values({
            userId: scope.userId,
            workspaceId: scope.workspaceId,
            revision: nextRevision,
            layout: merged,
          })
          .returning();
      }
      if (!saved) {
        return {
          status: 409 as const,
          error: "The catalog layout changed in this Yard. Refresh it and review the latest layout before saving.",
        };
      }
      return {
        status: 200 as const,
        response: SaveCatalogLayoutResponse.parse({
          revision: saved.revision,
          layout: reconcileLayout(saved.layout, activeItemIds),
        }),
      };
    });

    if (result.status !== 200) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json(result.response);
  });
}
