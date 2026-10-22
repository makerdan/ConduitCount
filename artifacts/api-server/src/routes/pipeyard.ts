import { getAuth } from "@clerk/express";
import {
  and,
  asc,
  desc,
  eq,
  inArray,
  isNull,
  sql,
} from "drizzle-orm";
import { Router, type IRouter, type Request, type Response } from "express";
import {
  CreateCountSessionBody,
  CreateCountSessionResponse,
  CreateYardItemBody,
  CreateYardItemResponse,
  DeleteYardItemForAccountParams,
  GetCountSessionForAccountParams,
  GetCountSessionForAccountResponse,
  ListCountSessionsResponse,
  ListYardItemsResponse,
  SaveCountLineForAccountBody,
  SaveCountLineForAccountParams,
  SaveCountLineForAccountResponse,
  UpdateCountSessionForAccountBody,
  UpdateCountSessionForAccountParams,
  UpdateCountSessionForAccountResponse,
  UpdateYardItemForAccountBody,
  UpdateYardItemForAccountParams,
  UpdateYardItemForAccountResponse,
  GetYardSummaryResponse,
  ImportSuppliedCatalogResponse,
  ListYardWorkspacesResponse,
  CreateYardWorkspaceBody,
  CreateYardWorkspaceResponse,
  ListYardWorkspaceMembersResponse,
  AddYardWorkspaceMemberBody,
  AddYardWorkspaceMemberResponse,
} from "@workspace/api-zod";
import {
  countLinesTable,
  countSessionsTable,
  db,
  imageUploadsTable,
  yardItemsTable,
  yardWorkspacesTable,
  yardWorkspaceMembersTable,
  type CountLine,
} from "@workspace/db";
import {
  importSuppliedCatalogForUser,
  suppliedCatalog,
} from "../data/suppliedCatalog";
import {
  calculateCountLineTotals,
  calculateCountSessionTotals,
} from "./pipeyardCountTotals";
import { createCatalogImportEndpoint } from "./catalogImportEndpoint";
import {
  authorizePipeyardOwner,
  getPipeyardAccount,
  isPipeyardAdministrator,
  requirePipeyardAdministrator,
  resolvePipeyardUserId,
  searchPipeyardAccounts,
} from "../lib/pipeyardAdmin";

const router: IRouter = Router();
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function currentUserId(req: Request) {
  return getAuth(req).userId ?? null;
}

function requireUserId(req: Request, res: Response): string | null {
  const userId = currentUserId(req);
  if (!userId) res.status(401).json({ error: "Unauthorized" });
  return userId;
}

type DataScope = { userId: string; workspaceId: string | null };

async function requireScope(req: Request, res: Response): Promise<DataScope | null> {
  const userId = currentUserId(req);
  if (!userId) {
    res.status(401).json({ error: "Unauthorized" });
    return null;
  }
  if (req.query.userId !== undefined) {
    const targetUserId = await resolvePipeyardUserId(req, res);
    return targetUserId ? { userId: targetUserId, workspaceId: null } : null;
  }
  const queryWorkspaceId = typeof req.query.workspaceId === "string"
    ? req.query.workspaceId
    : null;
  const workspaceId = req.get("x-workspace-id") ?? queryWorkspaceId;
  if (!workspaceId) return { userId, workspaceId: null };
  if (!UUID_PATTERN.test(workspaceId)) {
    res.status(404).json({ error: "Workspace not found" });
    return null;
  }
  const [membership] = await db
    .select({ workspaceId: yardWorkspaceMembersTable.workspaceId })
    .from(yardWorkspaceMembersTable)
    .where(
      and(
        eq(yardWorkspaceMembersTable.workspaceId, workspaceId),
        eq(yardWorkspaceMembersTable.userId, userId),
      ),
    )
    .limit(1);
  if (!membership) {
    res.status(404).json({ error: "Workspace not found" });
    return null;
  }
  return { userId, workspaceId };
}

function itemScope(scope: DataScope) {
  return scope.workspaceId
    ? eq(yardItemsTable.workspaceId, scope.workspaceId)
    : and(isNull(yardItemsTable.workspaceId), eq(yardItemsTable.userId, scope.userId));
}

function sessionScope(scope: DataScope) {
  return scope.workspaceId
    ? eq(countSessionsTable.workspaceId, scope.workspaceId)
    : and(isNull(countSessionsTable.workspaceId), eq(countSessionsTable.userId, scope.userId));
}

function imageScope(scope: DataScope) {
  return scope.workspaceId
    ? eq(imageUploadsTable.workspaceId, scope.workspaceId)
    : and(isNull(imageUploadsTable.workspaceId), eq(imageUploadsTable.userId, scope.userId));
}

async function validateOwnedImages(scope: DataScope, imagePaths: string[]) {
  if (imagePaths.length === 0) return true;
  const uploads = await db
    .select({ objectPath: imageUploadsTable.objectPath })
    .from(imageUploadsTable)
    .where(
      and(
        imageScope(scope),
        inArray(imageUploadsTable.objectPath, imagePaths),
      ),
    );
  const owned = new Set(uploads.map((upload) => upload.objectPath));
  return imagePaths.every((path) => owned.has(path));
}

async function getWorkspaceRole(userId: string, workspaceId: string) {
  const [membership] = await db
    .select({ role: yardWorkspaceMembersTable.role })
    .from(yardWorkspaceMembersTable)
    .where(
      and(
        eq(yardWorkspaceMembersTable.workspaceId, workspaceId),
        eq(yardWorkspaceMembersTable.userId, userId),
      ),
    )
    .limit(1);
  return membership?.role ?? null;
}

async function requireRecordScope(
  req: Request,
  res: Response,
  ownerId: string,
  workspaceId: string | null,
): Promise<DataScope | null> {
  const actorId = currentUserId(req);
  if (!actorId) {
    res.status(401).json({ error: "Unauthorized" });
    return null;
  }
  if (workspaceId) {
    if (await getWorkspaceRole(actorId, workspaceId)) {
      return { userId: actorId, workspaceId };
    }
    if (await isPipeyardAdministrator(actorId)) {
      return { userId: ownerId, workspaceId };
    }
    res.status(404).json({ error: "Pipeyard record not found" });
    return null;
  }
  if (!(await authorizePipeyardOwner(req, res, ownerId))) return null;
  return { userId: ownerId, workspaceId: null };
}

function workspaceParam(req: Request): string {
  const raw = req.params.workspaceId;
  return Array.isArray(raw) ? raw[0] ?? "" : raw ?? "";
}

router.get("/yard/me", async (req, res): Promise<void> => {
  const userId = requireUserId(req, res);
  if (!userId) return;
  res.json({ role: (await isPipeyardAdministrator(userId)) ? "admin" : "user" });
});

router.get("/yard/admin/users", async (req, res): Promise<void> => {
  if (!(await requirePipeyardAdministrator(req, res))) return;
  const query = typeof req.query.query === "string" ? req.query.query.trim() : "";
  if (query.length < 2 || query.length > 120) {
    res.status(400).json({ error: "Search query must be between 2 and 120 characters" });
    return;
  }
  try {
    res.json(await searchPipeyardAccounts(query));
  } catch (error) {
    req.log.error({ err: error }, "Pipeyard account search failed");
    res.status(502).json({ error: "Account search is temporarily unavailable" });
  }
});

router.get("/yard/admin/users/:userId", async (req, res): Promise<void> => {
  if (!(await requirePipeyardAdministrator(req, res))) return;
  const userId = Array.isArray(req.params.userId)
    ? req.params.userId[0] ?? ""
    : req.params.userId;
  const account = await getPipeyardAccount(userId);
  if (!account) {
    res.status(404).json({ error: "Account not found" });
    return;
  }
  res.json(account);
});

router.get("/yard/workspaces", async (req, res): Promise<void> => {
  const userId = requireUserId(req, res);
  if (!userId) return;
  const memberships = await db
    .select({
      id: yardWorkspacesTable.id,
      name: yardWorkspacesTable.name,
      role: yardWorkspaceMembersTable.role,
      createdAt: yardWorkspacesTable.createdAt,
    })
    .from(yardWorkspaceMembersTable)
    .innerJoin(
      yardWorkspacesTable,
      eq(yardWorkspacesTable.id, yardWorkspaceMembersTable.workspaceId),
    )
    .where(eq(yardWorkspaceMembersTable.userId, userId))
    .orderBy(asc(yardWorkspacesTable.name));
  const workspaces = await Promise.all(
    memberships.map(async (workspace) => {
      const [countRow] = await db
        .select({ memberCount: sql<number>`count(*)::int` })
        .from(yardWorkspaceMembersTable)
        .where(eq(yardWorkspaceMembersTable.workspaceId, workspace.id));
      return { ...workspace, memberCount: countRow?.memberCount ?? 1 };
    }),
  );
  res.json(ListYardWorkspacesResponse.parse(workspaces));
});

router.post("/yard/workspaces", async (req, res): Promise<void> => {
  const userId = requireUserId(req, res);
  if (!userId) return;
  const parsed = CreateYardWorkspaceBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const name = parsed.data.name.trim();
  if (!name) {
    res.status(400).json({ error: "Workspace name cannot be blank" });
    return;
  }
  const workspace = await db.transaction(async (tx) => {
    const [created] = await tx
      .insert(yardWorkspacesTable)
      .values({ name })
      .returning();
    await tx.insert(yardWorkspaceMembersTable).values({
      workspaceId: created.id,
      userId,
      role: "owner",
    });
    return created;
  });
  res.status(201).json(
    CreateYardWorkspaceResponse.parse({
      ...workspace,
      role: "owner",
      memberCount: 1,
    }),
  );
});

router.get("/yard/workspaces/:workspaceId/members", async (req, res): Promise<void> => {
  const userId = requireUserId(req, res);
  if (!userId) return;
  const workspaceId = workspaceParam(req);
  if (!UUID_PATTERN.test(workspaceId)) {
    res.status(404).json({ error: "Workspace not found" });
    return;
  }
  if (!workspaceId || !(await getWorkspaceRole(userId, workspaceId))) {
    res.status(404).json({ error: "Workspace not found" });
    return;
  }
  const members = await db
    .select({
      userId: yardWorkspaceMembersTable.userId,
      role: yardWorkspaceMembersTable.role,
      createdAt: yardWorkspaceMembersTable.createdAt,
    })
    .from(yardWorkspaceMembersTable)
    .where(eq(yardWorkspaceMembersTable.workspaceId, workspaceId))
    .orderBy(asc(yardWorkspaceMembersTable.createdAt));
  res.json(ListYardWorkspaceMembersResponse.parse(members));
});

router.post("/yard/workspaces/:workspaceId/members", async (req, res): Promise<void> => {
  const userId = requireUserId(req, res);
  if (!userId) return;
  const workspaceId = workspaceParam(req);
  if (!UUID_PATTERN.test(workspaceId)) {
    res.status(404).json({ error: "Workspace not found" });
    return;
  }
  const role = workspaceId ? await getWorkspaceRole(userId, workspaceId) : null;
  if (!role) {
    res.status(404).json({ error: "Workspace not found" });
    return;
  }
  if (role !== "owner" && role !== "admin") {
    res.status(403).json({ error: "Workspace owner or admin access required" });
    return;
  }
  const parsed = AddYardWorkspaceMemberBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  if (parsed.data.role === "admin" && role !== "owner") {
    res.status(403).json({ error: "Only the workspace owner can assign admin access" });
    return;
  }
  const memberUserId = parsed.data.userId.trim();
  if (!memberUserId) {
    res.status(400).json({ error: "Clerk user ID cannot be blank" });
    return;
  }
  const [existing] = await db
    .select({ userId: yardWorkspaceMembersTable.userId })
    .from(yardWorkspaceMembersTable)
    .where(
      and(
        eq(yardWorkspaceMembersTable.workspaceId, workspaceId),
        eq(yardWorkspaceMembersTable.userId, memberUserId),
      ),
    )
    .limit(1);
  if (existing) {
    res.status(409).json({ error: "This account is already a workspace member" });
    return;
  }
  const [member] = await db
    .insert(yardWorkspaceMembersTable)
    .values({
      workspaceId,
      userId: memberUserId,
      role: parsed.data.role,
    })
    .returning({
      userId: yardWorkspaceMembersTable.userId,
      role: yardWorkspaceMembersTable.role,
      createdAt: yardWorkspaceMembersTable.createdAt,
    });
  res.status(201).json(AddYardWorkspaceMemberResponse.parse(member));
});

router.delete(
  "/yard/workspaces/:workspaceId/members/:userId",
  async (req, res): Promise<void> => {
    const actorId = requireUserId(req, res);
    if (!actorId) return;
    const workspaceId = workspaceParam(req);
    if (!UUID_PATTERN.test(workspaceId)) {
      res.status(404).json({ error: "Workspace not found" });
      return;
    }
    const rawTargetId = req.params.userId;
    const targetId = Array.isArray(rawTargetId) ? rawTargetId[0] ?? "" : rawTargetId ?? "";
    const actorRole = workspaceId ? await getWorkspaceRole(actorId, workspaceId) : null;
    if (!actorRole) {
      res.status(404).json({ error: "Workspace not found" });
      return;
    }
    if (actorRole !== "owner" && actorRole !== "admin") {
      res.status(403).json({ error: "Workspace owner or admin access required" });
      return;
    }
    const targetRole = await getWorkspaceRole(targetId, workspaceId);
    if (!targetRole) {
      res.status(404).json({ error: "Workspace member not found" });
      return;
    }
    if (targetRole === "owner" || (actorRole === "admin" && targetRole !== "member")) {
      res.status(403).json({ error: "This member cannot be removed by your role" });
      return;
    }
    await db
      .delete(yardWorkspaceMembersTable)
      .where(
        and(
          eq(yardWorkspaceMembersTable.workspaceId, workspaceId),
          eq(yardWorkspaceMembersTable.userId, targetId),
        ),
      );
    res.sendStatus(204);
  },
);

router.get("/yard/items", async (req, res): Promise<void> => {
  const scope = await requireScope(req, res);
  if (!scope) return;
  const items = await db
    .select()
    .from(yardItemsTable)
    .where(itemScope(scope))
    .orderBy(asc(yardItemsTable.vendor), asc(yardItemsTable.sku));
  res.json(ListYardItemsResponse.parse(items));
});

router.post("/yard/items", async (req, res): Promise<void> => {
  const scope = await requireScope(req, res);
  if (!scope) return;
  const parsed = CreateYardItemBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  if (!(await validateOwnedImages(scope, parsed.data.images))) {
    res.status(403).json({ error: "One or more images are not owned by you" });
    return;
  }
  const [item] = await db
    .insert(yardItemsTable)
    .values({ ...parsed.data, userId: scope.userId, workspaceId: scope.workspaceId })
    .returning();
  res.status(201).json(CreateYardItemResponse.parse(item));
});

router.post("/yard/items/import-supplied", async (req, res): Promise<void> => {
  const scope = await requireScope(req, res);
  if (!scope) return;
  const result = await importSuppliedCatalogForUser(scope.userId, (rows) =>
    db
      .insert(yardItemsTable)
      .values(rows.map((row) => ({ ...row, workspaceId: scope.workspaceId })))
      .onConflictDoNothing({
        target: scope.workspaceId
          ? [yardItemsTable.workspaceId, yardItemsTable.vendor, yardItemsTable.sku]
          : [yardItemsTable.userId, yardItemsTable.vendor, yardItemsTable.sku],
      })
      .returning({ id: yardItemsTable.id }),
  );
  res.json(ImportSuppliedCatalogResponse.parse(result));
});

router.post(
  "/yard/items/import",
  createCatalogImportEndpoint({
    getUserId: currentUserId,
    insertRows: async (userId, items) =>
      db.transaction(async (tx) =>
        tx
          .insert(yardItemsTable)
          .values(
            items.map((item) => ({
              ...item,
              expandedDescription: item.expandedDescription ?? null,
              idNotes: item.idNotes ?? null,
              images: [],
              userId,
            })),
          )
          .onConflictDoNothing({
            target: [yardItemsTable.userId, yardItemsTable.vendor, yardItemsTable.sku],
          })
          .returning({ vendor: yardItemsTable.vendor, sku: yardItemsTable.sku }),
      ),
  }),
);

router.patch("/yard/items/:itemId", async (req, res): Promise<void> => {
  const params = UpdateYardItemForAccountParams.safeParse(req.params);
  const parsed = UpdateYardItemForAccountBody.safeParse(req.body);
  if (!params.success || !parsed.success) {
    res.status(400).json({
      error: params.error?.message ?? parsed.error?.message ?? "Invalid request",
    });
    return;
  }
  const [existing] = await db
    .select({ userId: yardItemsTable.userId, workspaceId: yardItemsTable.workspaceId })
    .from(yardItemsTable)
    .where(eq(yardItemsTable.id, params.data.itemId))
    .limit(1);
  if (!existing) {
    res.status(404).json({ error: "Catalog item not found" });
    return;
  }
  const scope = await requireRecordScope(req, res, existing.userId, existing.workspaceId);
  if (!scope) return;
  if (!(await validateOwnedImages(scope, parsed.data.images))) {
    res.status(403).json({ error: "One or more images are not owned by you" });
    return;
  }
  const [item] = await db
    .update(yardItemsTable)
    .set(parsed.data)
    .where(
      and(
        eq(yardItemsTable.id, params.data.itemId),
        itemScope(scope),
      ),
    )
    .returning();
  if (!item) {
    res.status(404).json({ error: "Catalog item not found" });
    return;
  }
  res.json(UpdateYardItemForAccountResponse.parse(item));
});

router.delete("/yard/items/:itemId", async (req, res): Promise<void> => {
  const params = DeleteYardItemForAccountParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const [itemToDelete] = await db
    .select({
      id: yardItemsTable.id,
      userId: yardItemsTable.userId,
      workspaceId: yardItemsTable.workspaceId,
    })
    .from(yardItemsTable)
    .where(eq(yardItemsTable.id, params.data.itemId))
    .limit(1);
  if (!itemToDelete) {
    res.status(404).json({ error: "Catalog item not found" });
    return;
  }
  const scope = await requireRecordScope(
    req,
    res,
    itemToDelete.userId,
    itemToDelete.workspaceId,
  );
  if (!scope) return;
  const [usedInCount] = await db
    .select({ sessionId: countLinesTable.sessionId })
    .from(countLinesTable)
    .where(eq(countLinesTable.itemId, params.data.itemId))
    .limit(1);
  if (usedInCount) {
    res.status(409).json({
      error: "This item is in a saved count session and cannot be deleted.",
    });
    return;
  }
  const [item] = await db
    .delete(yardItemsTable)
    .where(
      and(
        eq(yardItemsTable.id, params.data.itemId),
        itemScope(scope),
      ),
    )
    .returning();
  if (!item) {
    res.status(404).json({ error: "Catalog item not found" });
    return;
  }
  res.sendStatus(204);
});

router.get("/yard/sessions", async (req, res): Promise<void> => {
  const scope = await requireScope(req, res);
  if (!scope) return;
  const sessions = await db
    .select()
    .from(countSessionsTable)
    .where(sessionScope(scope))
    .orderBy(desc(countSessionsTable.countDate), desc(countSessionsTable.createdAt));
  const lineRows = await db
    .select({
      line: countLinesTable,
      unitLength: yardItemsTable.unitLength,
    })
    .from(countLinesTable)
    .innerJoin(yardItemsTable, eq(countLinesTable.itemId, yardItemsTable.id))
    .where(itemScope(scope));
  const linesBySession = new Map<string, typeof lineRows>();
  for (const row of lineRows) {
    const sessionLines = linesBySession.get(row.line.sessionId) ?? [];
    sessionLines.push(row);
    linesBySession.set(row.line.sessionId, sessionLines);
  }
  const totals = new Map<string, ReturnType<typeof calculateCountSessionTotals>>();
  for (const session of sessions) {
    totals.set(
      session.id,
      calculateCountSessionTotals(
        linesBySession.get(session.id) ?? [],
      ),
    );
  }
  res.json(
    ListCountSessionsResponse.parse(
      sessions.map((session) => ({
        ...session,
        ...(totals.get(session.id) ?? calculateCountSessionTotals([])),
      })),
    ),
  );
});

router.post("/yard/sessions", async (req, res): Promise<void> => {
  const scope = await requireScope(req, res);
  if (!scope) return;
  const parsed = CreateCountSessionBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const session = await db.transaction(async (tx) => {
    const [created] = await tx
      .insert(countSessionsTable)
      .values({
        ...parsed.data,
        countDate: parsed.data.countDate.toISOString().slice(0, 10),
        userId: scope.userId,
        workspaceId: scope.workspaceId,
      })
      .returning();
    const items = await tx
      .select({ id: yardItemsTable.id })
      .from(yardItemsTable)
      .where(itemScope(scope));
    if (items.length > 0) {
      await tx.insert(countLinesTable).values(
        items.map((item) => ({
          sessionId: created.id,
          itemId: item.id,
        })),
      );
    }
    return created;
  });
  res.status(201).json(CreateCountSessionResponse.parse(session));
});

router.get("/yard/sessions/:sessionId", async (req, res): Promise<void> => {
  const params = GetCountSessionForAccountParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const [session] = await db
    .select()
    .from(countSessionsTable)
    .where(eq(countSessionsTable.id, params.data.sessionId))
    .limit(1);
  if (!session) {
    res.status(404).json({ error: "Count session not found" });
    return;
  }
  const scope = await requireRecordScope(req, res, session.userId, session.workspaceId);
  if (!scope) return;
  const rows = await db
    .select({
      line: countLinesTable,
      unitLength: yardItemsTable.unitLength,
    })
    .from(countLinesTable)
    .innerJoin(yardItemsTable, eq(countLinesTable.itemId, yardItemsTable.id))
    .where(
      and(
        eq(countLinesTable.sessionId, session.id),
        itemScope(scope),
      ),
    )
    .orderBy(asc(yardItemsTable.vendor), asc(yardItemsTable.sku));
  const lines = rows.map(({ line, unitLength }) => {
    return {
      ...line,
      itemId: line.itemId,
      ...calculateCountLineTotals(line, unitLength),
    };
  });
  res.json(GetCountSessionForAccountResponse.parse({ ...session, lines }));
});

router.patch("/yard/sessions/:sessionId", async (req, res): Promise<void> => {
  const params = UpdateCountSessionForAccountParams.safeParse(req.params);
  const parsed = UpdateCountSessionForAccountBody.safeParse(req.body);
  if (!params.success || !parsed.success) {
    res.status(400).json({
      error: params.error?.message ?? parsed.error?.message ?? "Invalid request",
    });
    return;
  }
  const [existing] = await db
    .select({ userId: countSessionsTable.userId, workspaceId: countSessionsTable.workspaceId })
    .from(countSessionsTable)
    .where(eq(countSessionsTable.id, params.data.sessionId))
    .limit(1);
  if (!existing) {
    res.status(404).json({ error: "Count session not found" });
    return;
  }
  const scope = await requireRecordScope(req, res, existing.userId, existing.workspaceId);
  if (!scope) return;
  const [session] = await db
    .update(countSessionsTable)
    .set(parsed.data)
    .where(
      and(
        eq(countSessionsTable.id, params.data.sessionId),
        sessionScope(scope),
      ),
    )
    .returning();
  if (!session) {
    res.status(404).json({ error: "Count session not found" });
    return;
  }
  res.json(UpdateCountSessionForAccountResponse.parse(session));
});

router.delete("/yard/sessions/:sessionId", async (req, res): Promise<void> => {
  const params = GetCountSessionForAccountParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const [existing] = await db
    .select({ userId: countSessionsTable.userId, workspaceId: countSessionsTable.workspaceId })
    .from(countSessionsTable)
    .where(eq(countSessionsTable.id, params.data.sessionId))
    .limit(1);
  if (!existing) {
    res.status(404).json({ error: "Count session not found" });
    return;
  }
  const scope = await requireRecordScope(req, res, existing.userId, existing.workspaceId);
  if (!scope) return;
  await db.transaction(async (tx) => {
    await tx.delete(countLinesTable).where(eq(countLinesTable.sessionId, params.data.sessionId));
    await tx
      .delete(countSessionsTable)
      .where(
        and(
          eq(countSessionsTable.id, params.data.sessionId),
          sessionScope(scope),
        ),
      );
  });
  res.sendStatus(204);
});

router.put(
  "/yard/sessions/:sessionId/items/:itemId",
  async (req, res): Promise<void> => {
    const params = SaveCountLineForAccountParams.safeParse(req.params);
    const parsed = SaveCountLineForAccountBody.safeParse(req.body);
    if (!params.success || !parsed.success) {
      res.status(400).json({
        error: params.error?.message ?? parsed.error?.message ?? "Invalid request",
      });
      return;
    }
    const [session] = await db
      .select({
        id: countSessionsTable.id,
        userId: countSessionsTable.userId,
        workspaceId: countSessionsTable.workspaceId,
      })
      .from(countSessionsTable)
      .where(eq(countSessionsTable.id, params.data.sessionId))
      .limit(1);
    if (!session) {
      res.status(404).json({ error: "Count session or catalog item not found" });
      return;
    }
    const scope = await requireRecordScope(req, res, session.userId, session.workspaceId);
    if (!scope) return;
    const [item] = await db
      .select({ id: yardItemsTable.id, unitLength: yardItemsTable.unitLength })
      .from(yardItemsTable)
      .where(
        and(
          eq(yardItemsTable.id, params.data.itemId),
          itemScope(scope),
        ),
      );
    if (!session || !item) {
      res.status(404).json({ error: "Count session or catalog item not found" });
      return;
    }
    const [line] = await db
      .insert(countLinesTable)
      .values({
        ...parsed.data,
        sessionId: session.id,
        itemId: item.id,
      })
      .onConflictDoUpdate({
        target: [countLinesTable.sessionId, countLinesTable.itemId],
        set: { ...parsed.data, updatedAt: new Date() },
      })
      .returning();
    res.json(
      SaveCountLineForAccountResponse.parse({
        ...line,
        ...calculateCountLineTotals(line, item.unitLength),
      }),
    );
  },
);

router.delete(
  "/yard/sessions/:sessionId/items/:itemId",
  async (req, res): Promise<void> => {
    const params = SaveCountLineForAccountParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    const [session] = await db
      .select({
        id: countSessionsTable.id,
        userId: countSessionsTable.userId,
        workspaceId: countSessionsTable.workspaceId,
      })
      .from(countSessionsTable)
      .where(eq(countSessionsTable.id, params.data.sessionId))
      .limit(1);
    if (!session) {
      res.status(404).json({ error: "Count session or catalog item not found" });
      return;
    }
    const scope = await requireRecordScope(req, res, session.userId, session.workspaceId);
    if (!scope) return;
    const [item] = await db
      .select({ id: yardItemsTable.id })
      .from(yardItemsTable)
      .where(
        and(
          eq(yardItemsTable.id, params.data.itemId),
          itemScope(scope),
        ),
      )
      .limit(1);
    if (!item) {
      res.status(404).json({ error: "Count session or catalog item not found" });
      return;
    }
    await db
      .delete(countLinesTable)
      .where(
        and(
          eq(countLinesTable.sessionId, params.data.sessionId),
          eq(countLinesTable.itemId, params.data.itemId),
        ),
      );
    res.sendStatus(204);
  },
);

router.get("/yard/summary", async (req, res): Promise<void> => {
  const scope = await requireScope(req, res);
  if (!scope) return;
  const [items, sessions] = await Promise.all([
    db
      .select({ id: yardItemsTable.id })
      .from(yardItemsTable)
      .where(itemScope(scope)),
    db
      .select()
      .from(countSessionsTable)
      .where(sessionScope(scope))
      .orderBy(desc(countSessionsTable.countDate), desc(countSessionsTable.createdAt)),
  ]);
  const latestSession = sessions[0] ?? null;
  const [latestLineRows, activeSessions] = await Promise.all([
    latestSession
      ? db
          .select({
            line: countLinesTable,
            unitLength: yardItemsTable.unitLength,
          })
          .from(countLinesTable)
          .innerJoin(yardItemsTable, eq(countLinesTable.itemId, yardItemsTable.id))
          .where(eq(countLinesTable.sessionId, latestSession.id))
      : Promise.resolve(
          [] as Array<{
            line: CountLine;
            unitLength: number;
          }>,
        ),
    db
      .select({ id: countSessionsTable.id })
      .from(countSessionsTable)
      .where(
        and(
          sessionScope(scope),
          eq(countSessionsTable.status, "in_progress"),
        ),
      ),
  ]);
  const sessionTotals = calculateCountSessionTotals(latestLineRows);
  const catalogItemCount = latestSession
    ? sessionTotals.catalogItemCount
    : items.length;
  const summary = latestSession
    ? {
        ...latestSession,
        catalogItemCount,
        countedItemCount: sessionTotals.countedItemCount,
        totalPieces: sessionTotals.totalPieces,
        totalLinearFeet: sessionTotals.totalLinearFeet,
      }
    : null;
  res.json(
    GetYardSummaryResponse.parse({
      catalogItemCount: items.length,
      activeSessionCount: activeSessions.length,
      latestSession: summary,
      totalPieces: sessionTotals.totalPieces,
    }),
  );
});

export default router;
