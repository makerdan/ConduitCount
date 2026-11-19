import { sql } from "drizzle-orm";
import { index, integer, jsonb, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid, boolean } from "drizzle-orm/pg-core";
import { countLocationsTable, countSessionsTable, yardItemsTable, yardWorkspacesTable } from "./pipeyard";

export type YardMapKind = "image" | "satellite";
export type YardMapViewport = { lat: number; lng: number; zoom: number };
export type YardMapCoordinates = { kind: "image"; x: number; y: number } | { kind: "satellite"; lat: number; lng: number };

export const yardMapUploadsTable = pgTable("yard_map_uploads", {
  objectPath: text("object_path").primaryKey(),
  userId: text("user_id").notNull(),
  workspaceId: uuid("workspace_id").references(() => yardWorkspacesTable.id, { onDelete: "cascade" }),
  size: integer("size").notNull(),
  contentType: text("content_type").notNull(),
  consumed: boolean("consumed").notNull().default(false),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
}, (t) => [index("yard_map_uploads_actor_idx").on(t.userId, t.expiresAt)]);

// Replacing a source creates a new version rather than moving historical pins.
export const yardMapSourcesTable = pgTable("yard_map_sources", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: text("user_id").notNull(),
  workspaceId: uuid("workspace_id").references(() => yardWorkspacesTable.id, { onDelete: "cascade" }),
  kind: text("kind").$type<YardMapKind>().notNull(),
  active: boolean("active").notNull().default(true),
  objectPath: text("object_path"),
  contentType: text("content_type"),
  viewport: jsonb("viewport").$type<YardMapViewport>(),
}, (t) => [
  uniqueIndex("yard_map_sources_shared_active_idx").on(t.workspaceId, t.kind).where(sql`${t.active} and ${t.workspaceId} is not null`),
  uniqueIndex("yard_map_sources_private_active_idx").on(t.userId, t.kind).where(sql`${t.active} and ${t.workspaceId} is null`),
]);

export const sessionMapSourcesTable = pgTable("yard_session_map_sources", {
  sessionId: uuid("session_id").notNull().references(() => countSessionsTable.id, { onDelete: "cascade" }),
  kind: text("kind").$type<YardMapKind>().notNull(),
  sourceId: uuid("source_id").notNull().references(() => yardMapSourcesTable.id, { onDelete: "cascade" }),
}, (t) => [primaryKey({ columns: [t.sessionId, t.kind] }), index("yard_session_map_sources_source_idx").on(t.sourceId)]);

export const yardMapPinsTable = pgTable("yard_map_pins", {
  id: uuid("id").defaultRandom().primaryKey(),
  sessionId: uuid("session_id").notNull().references(() => countSessionsTable.id, { onDelete: "cascade" }),
  sourceId: uuid("source_id").notNull().references(() => yardMapSourcesTable.id, { onDelete: "cascade" }),
  itemId: uuid("item_id").notNull().references(() => yardItemsTable.id),
  locationId: uuid("location_id").references(() => countLocationsTable.id),
  coordinates: jsonb("coordinates").$type<YardMapCoordinates>().notNull(),
}, (t) => [index("yard_map_pins_session_source_idx").on(t.sessionId, t.sourceId), index("yard_map_pins_item_idx").on(t.itemId)]);
