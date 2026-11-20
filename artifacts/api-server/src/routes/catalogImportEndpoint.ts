import type { Request, RequestHandler } from "express";
import { processCheckpoint } from "../lib/process-trace";
import {
  ImportCatalogItemsBody,
  ImportCatalogItemsResponse,
  type CatalogImportItemInput,
} from "@workspace/api-zod";

type InsertedCatalogKey = { vendor: string; sku: string };

type Dependencies = {
  getUserId: (request: Request) => string | null;
  insertRows: (userId: string, items: CatalogImportItemInput[]) => Promise<InsertedCatalogKey[]>;
};

const allowedBodyKeys = new Set(["items"]);
const allowedItemKeys = new Set([
  "vendor",
  "sku",
  "description",
  "expandedDescription",
  "unitLength",
  "liftSizes",
  "idNotes",
]);

export function createCatalogImportEndpoint({ getUserId, insertRows }: Dependencies): RequestHandler {
  return async (req, res): Promise<void> => {
    const userId = getUserId(req);
    if (!userId) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }

    if (
      !req.body ||
      typeof req.body !== "object" ||
      Array.isArray(req.body) ||
      Object.keys(req.body).some((key) => !allowedBodyKeys.has(key)) ||
      (Array.isArray(req.body.items) &&
        req.body.items.some(
          (item: unknown) =>
            !item ||
            typeof item !== "object" ||
            Array.isArray(item) ||
            Object.keys(item).some((key) => !allowedItemKeys.has(key)),
        ))
    ) {
      res.status(400).json({
        error: "Import accepts catalog fields only; owner IDs and source-file paths are not allowed.",
      });
      return;
    }

    const parsed = ImportCatalogItemsBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: "One or more catalog rows are invalid.",
        issues: parsed.error.issues.map((issue) => ({
          row: typeof issue.path[1] === "number" ? issue.path[1] + 1 : null,
          field: issue.path.slice(2).join(".") || issue.path[0]?.toString() || null,
          message: issue.message,
        })),
      });
      return;
    }

    const firstRowForKey = new Map<string, number>();
    const inFileDuplicates: Array<{ row: number; firstRow: number; vendor: string; sku: string }> = [];
    parsed.data.items.forEach((item, index) => {
      const key = JSON.stringify([item.vendor, item.sku]);
      const firstRow = firstRowForKey.get(key);
      if (firstRow !== undefined) {
        inFileDuplicates.push({ row: index + 1, firstRow, vendor: item.vendor, sku: item.sku });
      } else {
        firstRowForKey.set(key, index + 1);
      }
    });
    if (inFileDuplicates.length > 0) {
      res.status(400).json({
        error: "The import contains repeated vendor/SKU pairs.",
        duplicates: inFileDuplicates,
      });
      return;
    }

    processCheckpoint(req, "validated");
    processCheckpoint(req, "persistence-start");
    const created = await insertRows(userId, parsed.data.items);
    processCheckpoint(req, "persistence-finished");
    const createdKeys = new Set(created.map((item) => JSON.stringify([item.vendor, item.sku])));
    const rows = parsed.data.items.map((item, index) => ({
      row: index + 1,
      vendor: item.vendor,
      sku: item.sku,
      status: createdKeys.has(JSON.stringify([item.vendor, item.sku])) ? "created" : "existing",
    }));
    res.json(
      ImportCatalogItemsResponse.parse({
        total: rows.length,
        created: created.length,
        existing: rows.length - created.length,
        rows,
      }),
    );
  };
}
