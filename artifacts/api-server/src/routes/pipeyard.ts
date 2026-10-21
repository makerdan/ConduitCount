import { getAuth } from "@clerk/express";
import {
  and,
  asc,
  desc,
  eq,
  inArray,
} from "drizzle-orm";
import { Router, type IRouter, type Request, type Response } from "express";
import {
  CreateCountSessionBody,
  CreateCountSessionResponse,
  CreateYardItemBody,
  CreateYardItemResponse,
  DeleteYardItemParams,
  GetCountSessionParams,
  GetCountSessionResponse,
  ListCountSessionsResponse,
  ListYardItemsResponse,
  SaveCountLineBody,
  SaveCountLineParams,
  SaveCountLineResponse,
  UpdateCountSessionBody,
  UpdateCountSessionParams,
  UpdateCountSessionResponse,
  UpdateYardItemBody,
  UpdateYardItemParams,
  UpdateYardItemResponse,
  GetYardSummaryResponse,
  ImportSuppliedCatalogResponse,
} from "@workspace/api-zod";
import {
  countLinesTable,
  countSessionsTable,
  db,
  imageUploadsTable,
  yardItemsTable,
  type CountLine,
  type LiftCount,
} from "@workspace/db";
import { suppliedCatalog } from "../data/suppliedCatalog";

const router: IRouter = Router();

function currentUserId(req: Request) {
  return getAuth(req).userId ?? null;
}

function requireUser(req: Request, res: Response): string | null {
  const userId = currentUserId(req);
  if (!userId) {
    res.status(401).json({ error: "Unauthorized" });
    return null;
  }
  return userId;
}

async function validateOwnedImages(userId: string, imagePaths: string[]) {
  if (imagePaths.length === 0) return true;
  const uploads = await db
    .select({ objectPath: imageUploadsTable.objectPath })
    .from(imageUploadsTable)
    .where(
      and(
        eq(imageUploadsTable.userId, userId),
        inArray(imageUploadsTable.objectPath, imagePaths),
      ),
    );
  const owned = new Set(uploads.map((upload) => upload.objectPath));
  return imagePaths.every((path) => owned.has(path));
}

function calculatePieces(line: CountLine): number {
  return (
    line.primarySingles +
    line.primaryBundleCount * line.primaryBundleSize +
    line.overstockSingles +
    line.overstockLifts.reduce(
      (total: number, lift: LiftCount) =>
        total + lift.piecesPerLift * lift.liftCount,
      0,
    )
  );
}

router.get("/yard/items", async (req, res): Promise<void> => {
  const userId = requireUser(req, res);
  if (!userId) return;
  const items = await db
    .select()
    .from(yardItemsTable)
    .where(eq(yardItemsTable.userId, userId))
    .orderBy(asc(yardItemsTable.vendor), asc(yardItemsTable.sku));
  res.json(ListYardItemsResponse.parse(items));
});

router.post("/yard/items", async (req, res): Promise<void> => {
  const userId = requireUser(req, res);
  if (!userId) return;
  const parsed = CreateYardItemBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  if (!(await validateOwnedImages(userId, parsed.data.images))) {
    res.status(403).json({ error: "One or more images are not owned by you" });
    return;
  }
  const [item] = await db
    .insert(yardItemsTable)
    .values({ ...parsed.data, userId })
    .returning();
  res.status(201).json(CreateYardItemResponse.parse(item));
});

router.post("/yard/items/import-supplied", async (req, res): Promise<void> => {
  const userId = requireUser(req, res);
  if (!userId) return;
  const inserted = await db
    .insert(yardItemsTable)
    .values(
      suppliedCatalog.map((item) => ({
        ...item,
        images: [],
        userId,
      })),
    )
    .onConflictDoNothing({
      target: [yardItemsTable.userId, yardItemsTable.vendor, yardItemsTable.sku],
    })
    .returning({ id: yardItemsTable.id });
  res.json(
    ImportSuppliedCatalogResponse.parse({
      total: suppliedCatalog.length,
      created: inserted.length,
      existing: suppliedCatalog.length - inserted.length,
    }),
  );
});

router.patch("/yard/items/:itemId", async (req, res): Promise<void> => {
  const userId = requireUser(req, res);
  if (!userId) return;
  const params = UpdateYardItemParams.safeParse(req.params);
  const parsed = UpdateYardItemBody.safeParse(req.body);
  if (!params.success || !parsed.success) {
    res.status(400).json({
      error: params.error?.message ?? parsed.error?.message ?? "Invalid request",
    });
    return;
  }
  if (!(await validateOwnedImages(userId, parsed.data.images))) {
    res.status(403).json({ error: "One or more images are not owned by you" });
    return;
  }
  const [item] = await db
    .update(yardItemsTable)
    .set(parsed.data)
    .where(
      and(
        eq(yardItemsTable.id, params.data.itemId),
        eq(yardItemsTable.userId, userId),
      ),
    )
    .returning();
  if (!item) {
    res.status(404).json({ error: "Catalog item not found" });
    return;
  }
  res.json(UpdateYardItemResponse.parse(item));
});

router.delete("/yard/items/:itemId", async (req, res): Promise<void> => {
  const userId = requireUser(req, res);
  if (!userId) return;
  const params = DeleteYardItemParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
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
        eq(yardItemsTable.userId, userId),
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
  const userId = requireUser(req, res);
  if (!userId) return;
  const sessions = await db
    .select()
    .from(countSessionsTable)
    .where(eq(countSessionsTable.userId, userId))
    .orderBy(desc(countSessionsTable.countDate), desc(countSessionsTable.createdAt));
  const lineRows = await db
    .select({
      line: countLinesTable,
      unitLength: yardItemsTable.unitLength,
    })
    .from(countLinesTable)
    .innerJoin(yardItemsTable, eq(countLinesTable.itemId, yardItemsTable.id))
    .where(eq(yardItemsTable.userId, userId));
  const totals = new Map<
    string,
    { catalogItemCount: number; countedItemCount: number; totalPieces: number; totalLinearFeet: number }
  >();
  for (const { line, unitLength } of lineRows) {
    const totalPieces = calculatePieces(line);
    const total = totals.get(line.sessionId) ?? {
      catalogItemCount: 0,
      countedItemCount: 0,
      totalPieces: 0,
      totalLinearFeet: 0,
    };
    total.catalogItemCount += 1;
    total.countedItemCount += totalPieces > 0 ? 1 : 0;
    total.totalPieces += totalPieces;
    total.totalLinearFeet += totalPieces * unitLength;
    totals.set(line.sessionId, total);
  }
  res.json(
    ListCountSessionsResponse.parse(
      sessions.map((session) => ({
        ...session,
        ...(totals.get(session.id) ?? {
          catalogItemCount: 0,
          countedItemCount: 0,
          totalPieces: 0,
          totalLinearFeet: 0,
        }),
      })),
    ),
  );
});

router.post("/yard/sessions", async (req, res): Promise<void> => {
  const userId = requireUser(req, res);
  if (!userId) return;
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
        userId,
      })
      .returning();
    const items = await tx
      .select({ id: yardItemsTable.id })
      .from(yardItemsTable)
      .where(eq(yardItemsTable.userId, userId));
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
  const userId = requireUser(req, res);
  if (!userId) return;
  const params = GetCountSessionParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const [session] = await db
    .select()
    .from(countSessionsTable)
    .where(
      and(
        eq(countSessionsTable.id, params.data.sessionId),
        eq(countSessionsTable.userId, userId),
      ),
    );
  if (!session) {
    res.status(404).json({ error: "Count session not found" });
    return;
  }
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
        eq(yardItemsTable.userId, userId),
      ),
    )
    .orderBy(asc(yardItemsTable.vendor), asc(yardItemsTable.sku));
  const lines = rows.map(({ line, unitLength }) => {
    const totalPieces = calculatePieces(line);
    return {
      ...line,
      itemId: line.itemId,
      totalPieces,
      totalLinearFeet: totalPieces * unitLength,
    };
  });
  res.json(GetCountSessionResponse.parse({ ...session, lines }));
});

router.patch("/yard/sessions/:sessionId", async (req, res): Promise<void> => {
  const userId = requireUser(req, res);
  if (!userId) return;
  const params = UpdateCountSessionParams.safeParse(req.params);
  const parsed = UpdateCountSessionBody.safeParse(req.body);
  if (!params.success || !parsed.success) {
    res.status(400).json({
      error: params.error?.message ?? parsed.error?.message ?? "Invalid request",
    });
    return;
  }
  const [session] = await db
    .update(countSessionsTable)
    .set(parsed.data)
    .where(
      and(
        eq(countSessionsTable.id, params.data.sessionId),
        eq(countSessionsTable.userId, userId),
      ),
    )
    .returning();
  if (!session) {
    res.status(404).json({ error: "Count session not found" });
    return;
  }
  res.json(UpdateCountSessionResponse.parse(session));
});

router.put(
  "/yard/sessions/:sessionId/items/:itemId",
  async (req, res): Promise<void> => {
    const userId = requireUser(req, res);
    if (!userId) return;
    const params = SaveCountLineParams.safeParse(req.params);
    const parsed = SaveCountLineBody.safeParse(req.body);
    if (!params.success || !parsed.success) {
      res.status(400).json({
        error: params.error?.message ?? parsed.error?.message ?? "Invalid request",
      });
      return;
    }
    const [session] = await db
      .select({ id: countSessionsTable.id })
      .from(countSessionsTable)
      .where(
        and(
          eq(countSessionsTable.id, params.data.sessionId),
          eq(countSessionsTable.userId, userId),
        ),
      );
    const [item] = await db
      .select({ id: yardItemsTable.id, unitLength: yardItemsTable.unitLength })
      .from(yardItemsTable)
      .where(
        and(
          eq(yardItemsTable.id, params.data.itemId),
          eq(yardItemsTable.userId, userId),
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
    const totalPieces = calculatePieces(line);
    res.json(
      SaveCountLineResponse.parse({
        ...line,
        totalPieces,
        totalLinearFeet: totalPieces * item.unitLength,
      }),
    );
  },
);

router.get("/yard/summary", async (req, res): Promise<void> => {
  const userId = requireUser(req, res);
  if (!userId) return;
  const [items, sessions] = await Promise.all([
    db
      .select({ id: yardItemsTable.id })
      .from(yardItemsTable)
      .where(eq(yardItemsTable.userId, userId)),
    db
      .select()
      .from(countSessionsTable)
      .where(eq(countSessionsTable.userId, userId))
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
          eq(countSessionsTable.userId, userId),
          eq(countSessionsTable.status, "in_progress"),
        ),
      ),
  ]);
  const totalPieces = latestLineRows.reduce(
    (sum, row) => sum + calculatePieces(row.line),
    0,
  );
  const catalogItemCount = latestSession
    ? latestLineRows.length
    : items.length;
  const countedItemCount = latestLineRows.reduce(
    (count, row) => count + (calculatePieces(row.line) > 0 ? 1 : 0),
    0,
  );
  const totalLinearFeet = latestLineRows.reduce(
    (sum, row) => sum + calculatePieces(row.line) * row.unitLength,
    0,
  );
  const summary = latestSession
    ? {
        ...latestSession,
        catalogItemCount,
        countedItemCount,
        totalPieces,
        totalLinearFeet,
      }
    : null;
  res.json(
    GetYardSummaryResponse.parse({
      catalogItemCount: items.length,
      activeSessionCount: activeSessions.length,
      latestSession: summary,
      totalPieces,
    }),
  );
});

export default router;
