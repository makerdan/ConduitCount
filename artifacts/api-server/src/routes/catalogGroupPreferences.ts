import { and, eq, isNull, sql } from "drizzle-orm";
import type { IRouter, Request, Response } from "express";
import {
  GetCatalogGroupPreferencesResponse,
  SaveCatalogGroupPreferenceBody,
  SaveCatalogGroupPreferenceResponse,
} from "@workspace/api-zod";
import {
  db,
  yardCatalogGroupPreferencesTable,
  yardWorkspaceMembersTable,
} from "@workspace/db";
import type { DataScope } from "./pipeyardMap";
import { getCatalogLayoutGroupIds } from "./catalogLayout";

type ScopeResolver = (req: Request, res: Response) => Promise<DataScope | null>;
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

function preferenceScope(scope: DataScope) {
  return scope.workspaceId
    ? and(
        eq(yardCatalogGroupPreferencesTable.workspaceId, scope.workspaceId),
        eq(yardCatalogGroupPreferencesTable.userId, scope.userId),
      )
    : and(
        isNull(yardCatalogGroupPreferencesTable.workspaceId),
        eq(yardCatalogGroupPreferencesTable.userId, scope.userId),
      );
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

export function registerCatalogGroupPreferenceRoutes(
  router: IRouter,
  requireScope: ScopeResolver,
) {
  router.get("/yard/catalog-group-preferences", async (req, res): Promise<void> => {
    res.setHeader("Cache-Control", "private, no-store");
    if (req.query.userId !== undefined) {
      res.status(400).json({ error: "Catalog group preferences belong to the signed-in user." });
      return;
    }
    const scope = await requireScope(req, res);
    if (!scope) return;

    const validGroupIds = await getCatalogLayoutGroupIds(db, scope);
    const rows = await db
      .select({ groupId: yardCatalogGroupPreferencesTable.groupId })
      .from(yardCatalogGroupPreferencesTable)
      .where(and(
        preferenceScope(scope),
        eq(yardCatalogGroupPreferencesTable.expanded, true),
      ));
    res.json(GetCatalogGroupPreferencesResponse.parse({
      expandedGroupIds: rows
        .map((row) => row.groupId)
        .filter((groupId) => validGroupIds.has(groupId)),
    }));
  });

  router.put("/yard/catalog-group-preferences", async (req, res): Promise<void> => {
    res.setHeader("Cache-Control", "private, no-store");
    if (req.query.userId !== undefined) {
      res.status(400).json({ error: "Catalog group preferences belong to the signed-in user." });
      return;
    }
    const scope = await requireScope(req, res);
    if (!scope) return;
    const parsed = SaveCatalogGroupPreferenceBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "The catalog group preference is invalid." });
      return;
    }

    const result = await db.transaction(async (tx) => {
      if (!(await lockCurrentMembership(tx, scope))) {
        return { status: 404 as const, error: "Yard not found" };
      }
      const layoutLockKey = scope.workspaceId
        ? `shared:${scope.workspaceId}`
        : `private:${scope.userId}`;
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`catalog-layout:${layoutLockKey}`}, 0))`);
      const validGroupIds = await getCatalogLayoutGroupIds(tx, scope);
      if (!validGroupIds.has(parsed.data.groupId)) {
        return { status: 400 as const, error: "Choose a group in this Yard's catalog layout." };
      }

      const scopeKey = scope.workspaceId ?? `private:${scope.userId}`;
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`catalog-group-preference:${scope.userId}:${scopeKey}:${parsed.data.groupId}`}, 0))`);
      if (parsed.data.expanded) {
        if (scope.workspaceId) {
          await tx.insert(yardCatalogGroupPreferencesTable)
            .values({
              userId: scope.userId,
              workspaceId: scope.workspaceId,
              groupId: parsed.data.groupId,
              expanded: true,
            })
            .onConflictDoUpdate({
              target: [
                yardCatalogGroupPreferencesTable.userId,
                yardCatalogGroupPreferencesTable.workspaceId,
                yardCatalogGroupPreferencesTable.groupId,
              ],
              targetWhere: sql`${yardCatalogGroupPreferencesTable.workspaceId} IS NOT NULL`,
              set: { expanded: true, updatedAt: new Date() },
            });
        } else {
          await tx.insert(yardCatalogGroupPreferencesTable)
            .values({
              userId: scope.userId,
              workspaceId: null,
              groupId: parsed.data.groupId,
              expanded: true,
            })
            .onConflictDoUpdate({
              target: [
                yardCatalogGroupPreferencesTable.userId,
                yardCatalogGroupPreferencesTable.groupId,
              ],
              targetWhere: isNull(yardCatalogGroupPreferencesTable.workspaceId),
              set: { expanded: true, updatedAt: new Date() },
            });
        }
      } else {
        await tx.delete(yardCatalogGroupPreferencesTable)
          .where(and(
            preferenceScope(scope),
            eq(yardCatalogGroupPreferencesTable.groupId, parsed.data.groupId),
          ));
      }
      return {
        status: 200 as const,
        response: SaveCatalogGroupPreferenceResponse.parse(parsed.data),
      };
    });

    if (result.status !== 200) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json(result.response);
  });
}
