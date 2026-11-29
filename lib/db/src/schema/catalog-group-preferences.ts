import {
  boolean,
  index,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { isNull, sql } from "drizzle-orm";
import { yardWorkspacesTable } from "./pipeyard";

export const yardCatalogGroupPreferencesTable = pgTable(
  "yard_catalog_group_preferences",
  {
    userId: text("user_id").notNull(),
    workspaceId: uuid("workspace_id").references(() => yardWorkspacesTable.id, {
      onDelete: "cascade",
    }),
    groupId: text("group_id").notNull(),
    expanded: boolean("expanded").notNull().default(true),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("yard_catalog_group_preferences_private_unique_idx")
      .on(table.userId, table.groupId)
      .where(isNull(table.workspaceId)),
    uniqueIndex("yard_catalog_group_preferences_workspace_unique_idx")
      .on(table.userId, table.workspaceId, table.groupId)
      .where(sql`${table.workspaceId} IS NOT NULL`),
    index("yard_catalog_group_preferences_workspace_idx")
      .on(table.workspaceId, table.userId),
  ],
);

export type YardCatalogGroupPreference =
  typeof yardCatalogGroupPreferencesTable.$inferSelect;
