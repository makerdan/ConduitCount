import {
  date,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

// Display preference only: a personal Yard still uses workspaceId = null.
export const yardPersonalPreferencesTable = pgTable("yard_personal_preferences", {
  userId: text("user_id").primaryKey(),
  name: text("name").notNull(),
  defaultCountMethod: text("default_count_method"),
});

export const yardWorkspacesTable = pgTable(
  "yard_workspaces",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    name: text("name").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("yard_workspaces_name_idx").on(table.name)],
);

export const yardWorkspaceMembersTable = pgTable(
  "yard_workspace_members",
  {
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => yardWorkspacesTable.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull(),
    role: text("role").notNull().default("member"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.workspaceId, table.userId] }),
    index("yard_workspace_members_user_idx").on(table.userId),
  ],
);

export const yardWorkspaceInvitationsTable = pgTable(
  "yard_workspace_invitations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => yardWorkspacesTable.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    role: text("role").notNull().default("member"),
    status: text("status").notNull().default("pending"),
    clerkInvitationId: text("clerk_invitation_id"),
    invitedBy: text("invited_by").notNull(),
    acceptedBy: text("accepted_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (table) => [
    index("yard_workspace_invitations_workspace_idx").on(table.workspaceId),
    index("yard_workspace_invitations_email_status_idx").on(table.email, table.status),
    uniqueIndex("yard_workspace_invitations_pending_unique_idx")
      .on(table.workspaceId, table.email)
      .where(sql`${table.status} = 'pending'`),
  ],
);
export type LiftCount = {
  piecesPerLift: number;
  liftCount: number;
};

export const yardItemsTable = pgTable(
  "yard_items",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: text("user_id").notNull(),
    workspaceId: uuid("workspace_id").references(() => yardWorkspacesTable.id, { onDelete: "cascade" }),
    vendor: text("vendor").notNull(),
    sku: text("sku").notNull(),
    description: text("description").notNull(),
    expandedDescription: text("expanded_description"),
    unitLength: integer("unit_length").notNull(),
    bundleSize: integer("bundle_size"),
    liftSizes: integer("lift_sizes").array().notNull().default(sql`'{}'::integer[]`),
    idNotes: text("id_notes"),
    images: text("images").array().notNull().default(sql`'{}'::text[]`),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    // Use a new name: the schema push tool ignores predicate-only index changes.
    uniqueIndex("yard_items_private_user_vendor_sku_idx")
      .on(table.userId, table.vendor, table.sku)
      .where(sql`${table.workspaceId} IS NULL`),
    uniqueIndex("yard_items_workspace_vendor_sku_idx").on(table.workspaceId, table.vendor, table.sku),
    index("yard_items_user_idx").on(table.userId),
    index("yard_items_workspace_idx").on(table.workspaceId),
  ],
);

export const yardShelvesTable = pgTable("yard_shelves", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: text("user_id").notNull(),
  workspaceId: uuid("workspace_id").references(() => yardWorkspacesTable.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  retiredAt: timestamp("retired_at", { withTimezone: true }),
}, (table) => [
  index("yard_shelves_user_idx").on(table.userId),
  index("yard_shelves_workspace_idx").on(table.workspaceId),
]);

export const countSessionsTable = pgTable(
  "yard_count_sessions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: text("user_id").notNull(),
    workspaceId: uuid("workspace_id").references(() => yardWorkspacesTable.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    status: text("status").notNull().default("in_progress"),
    countMethod: text("count_method").notNull().default("primary_only"),
    currentLocationId: uuid("current_location_id"),
    countDate: date("count_date", { mode: "string" }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    index("yard_count_sessions_user_idx").on(table.userId),
    index("yard_count_sessions_workspace_idx").on(table.workspaceId),
  ],
);

export const countLocationsTable = pgTable(
  "yard_count_locations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => countSessionsTable.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    kind: text("kind").notNull().default("area"),
    shelfId: uuid("shelf_id").references(() => yardShelvesTable.id),
    position: integer("position").notNull(),
  },
  (table) => [
    uniqueIndex("yard_count_locations_session_position_idx").on(table.sessionId, table.position),
    index("yard_count_locations_session_idx").on(table.sessionId),
    uniqueIndex("yard_count_locations_session_shelf_idx").on(table.sessionId, table.shelfId),
  ],
);
export const countLinesTable = pgTable(
  "yard_count_lines",
  {
    sessionId: uuid("session_id")
      .notNull()
      .references(() => countSessionsTable.id, { onDelete: "cascade" }),
    itemId: uuid("item_id")
      .notNull()
      .references(() => yardItemsTable.id, { onDelete: "cascade" }),
    primarySingles: integer("primary_singles").notNull().default(0),
    primaryBundleCount: integer("primary_bundle_count").notNull().default(0),
    primaryBundleSize: integer("primary_bundle_size").notNull().default(5),
    overstockSingles: integer("overstock_singles").notNull().default(0),
    overstockLifts: jsonb("overstock_lifts").$type<LiftCount[]>().notNull().default(sql`'[]'::jsonb`),
    damagedSingles: integer("damaged_singles").notNull().default(0),
    entryNote: text("entry_note").notNull().default(""),
    entryPhotos: text("entry_photos").array().notNull().default(sql`'{}'::text[]`),
    unitLengthSnapshot: integer("unit_length_snapshot"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    primaryKey({ columns: [table.sessionId, table.itemId] }),
    index("yard_count_lines_session_idx").on(table.sessionId),
  ],
);

export type PhotoPilePlacement = {
  objectPath: string;
  position: number;
  x: number;
  y: number;
  width: number;
  height: number;
};

export type PhotoPilePin = {
  id: string;
  x: number;
  y: number;
  label: string;
  quantity: number;
  itemId: string;
};

export type PhotoPileAppliedTotal = {
  itemId: string;
  quantity: number;
};
export type PhotoPileAppliedCountKind = "primarySingles" | "overstockSingles" | "damagedSingles";

export const countPhotoSetsTable = pgTable(
  "yard_count_photo_sets",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => countSessionsTable.id, { onDelete: "cascade" }),
    locationId: uuid("location_id").references(() => countLocationsTable.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    compositionMode: text("composition_mode").notNull().default("horizontal"),
    photos: jsonb("photos").$type<PhotoPilePlacement[]>().notNull().default(sql`'[]'::jsonb`),
    pins: jsonb("pins").$type<PhotoPilePin[]>().notNull().default(sql`'[]'::jsonb`),
    appliedTotals: jsonb("applied_totals").$type<PhotoPileAppliedTotal[]>().notNull().default(sql`'[]'::jsonb`),
    appliedCountKind: text("applied_count_kind").$type<PhotoPileAppliedCountKind | null>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    index("yard_count_photo_sets_session_idx").on(table.sessionId),
    index("yard_count_photo_sets_location_idx").on(table.locationId),
  ],
);

export const imageUploadsTable = pgTable(
  "yard_image_uploads",
  {
    objectPath: text("object_path").primaryKey(),
    userId: text("user_id").notNull(),
    workspaceId: uuid("workspace_id").references(() => yardWorkspacesTable.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    contentType: text("content_type").notNull(),
    size: integer("size").notNull(),
    sessionId: uuid("session_id").references(() => countSessionsTable.id, { onDelete: "cascade" }),
    locationId: uuid("location_id").references(() => countLocationsTable.id, { onDelete: "cascade" }),
    itemId: uuid("item_id").references(() => yardItemsTable.id, { onDelete: "cascade" }),
    photoSetId: uuid("photo_set_id").references(() => countPhotoSetsTable.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("yard_image_uploads_user_idx").on(table.userId)],
);

// Independent of the source set/session: if either is removed after the
// claim, a failed object deletion still needs a durable retry record.
export const photoUploadCleanupClaimsTable = pgTable(
  "yard_photo_upload_cleanup_claims",
  {
    objectPath: text("object_path").primaryKey(),
    sessionId: uuid("session_id").notNull(),
  },
  (table) => [index("yard_photo_cleanup_session_idx").on(table.sessionId, table.objectPath)],
);

export const yardWorkspacePrivateImportsTable = pgTable(
  "yard_workspace_private_imports",
  {
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => yardWorkspacesTable.id, { onDelete: "cascade" }),
    sourceUserId: text("source_user_id").notNull(),
    itemCount: integer("item_count").notNull(),
    sessionCount: integer("session_count").notNull(),
    countLineCount: integer("count_line_count").notNull(),
    photoCount: integer("photo_count").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.workspaceId, table.sourceUserId] }),
    index("yard_workspace_private_imports_source_idx").on(table.sourceUserId),
  ],
);

export type YardItem = typeof yardItemsTable.$inferSelect;
export type CountSession = typeof countSessionsTable.$inferSelect;
export type CountLine = typeof countLinesTable.$inferSelect;

export const countLocationLinesTable = pgTable(
  "yard_count_location_lines",
  {
    locationId: uuid("location_id")
      .notNull()
      .references(() => countLocationsTable.id, { onDelete: "cascade" }),
    itemId: uuid("item_id")
      .notNull()
      .references(() => yardItemsTable.id, { onDelete: "cascade" }),
    primarySingles: integer("primary_singles").notNull().default(0),
    primaryBundleCount: integer("primary_bundle_count").notNull().default(0),
    primaryBundleSize: integer("primary_bundle_size").notNull().default(5),
    overstockSingles: integer("overstock_singles").notNull().default(0),
    overstockLifts: jsonb("overstock_lifts").$type<LiftCount[]>().notNull().default(sql`'[]'::jsonb`),
    damagedSingles: integer("damaged_singles").notNull().default(0),
    entryNote: text("entry_note").notNull().default(""),
    entryPhotos: text("entry_photos").array().notNull().default(sql`'{}'::text[]`),
    unitLengthSnapshot: integer("unit_length_snapshot"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    primaryKey({ columns: [table.locationId, table.itemId] }),
    index("yard_count_location_lines_location_idx").on(table.locationId),
  ],
);

