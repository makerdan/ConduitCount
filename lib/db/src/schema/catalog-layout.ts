import {
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { yardWorkspacesTable } from "./pipeyard";

export type CatalogLayoutSortMode = "default" | "alphabetical" | "custom";

export type CatalogLayoutDocument = {
  groups: Array<{ id: string; name: string }>;
  assignments: Array<{ itemId: string; groupId: string | null }>;
  groupOrderMode: CatalogLayoutSortMode;
  groupOrder: string[];
  itemOrders: Array<{ groupId: string; mode: CatalogLayoutSortMode; itemIds: string[] }>;
};

export const emptyCatalogLayout: CatalogLayoutDocument = {
  groups: [],
  assignments: [],
  groupOrderMode: "default",
  groupOrder: [],
  itemOrders: [],
};

export const yardCatalogLayoutsTable = pgTable(
  "yard_catalog_layouts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: text("user_id").notNull(),
    workspaceId: uuid("workspace_id").references(() => yardWorkspacesTable.id, {
      onDelete: "cascade",
    }),
    revision: integer("revision").notNull().default(1),
    layout: jsonb("layout")
      .$type<CatalogLayoutDocument>()
      .notNull()
      .default(sql`'{"groups":[],"assignments":[],"groupOrderMode":"default","groupOrder":[],"itemOrders":[]}'::jsonb`),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("yard_catalog_layouts_private_user_unique_idx")
      .on(table.userId)
      .where(sql`${table.workspaceId} IS NULL`),
    uniqueIndex("yard_catalog_layouts_workspace_unique_idx")
      .on(table.workspaceId)
      .where(sql`${table.workspaceId} IS NOT NULL`),
    index("yard_catalog_layouts_workspace_idx").on(table.workspaceId),
  ],
);

export type YardCatalogLayout = typeof yardCatalogLayoutsTable.$inferSelect;
