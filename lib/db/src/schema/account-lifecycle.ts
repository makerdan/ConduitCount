import { sql } from "drizzle-orm";
import { check, index, integer, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

export const accountStatuses = ["pending", "active", "rejected", "banned", "deleted"] as const;
export type AccountStatus = typeof accountStatuses[number];

// One durable instant for this database, never a process-start or first-user cutoff.
export const accountRolloutTable = pgTable("app_account_rollout", {
  id: integer("id").primaryKey(),
  cutoff: timestamp("cutoff", { withTimezone: true }).notNull().defaultNow(),
}, table => [check("app_account_rollout_singleton", sql`${table.id} = 1`)]);

export const appAccountsTable = pgTable("app_accounts", {
  userId: text("user_id").primaryKey(),
  status: text("status").$type<AccountStatus>().notNull(),
  priorStatus: text("prior_status").$type<Exclude<AccountStatus, "deleted">>(),
  version: integer("version").notNull().default(1),
  identityCreatedAt: timestamp("identity_created_at", { withTimezone: true }).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, table => [
  index("app_accounts_status_idx").on(table.status, table.userId),
  check("app_accounts_status_check", sql`${table.status} in ('pending','active','rejected','banned','deleted')`),
  check("app_accounts_prior_check", sql`(${table.status} = 'deleted' and ${table.priorStatus} is not null and ${table.priorStatus} in ('pending','active','rejected','banned')) or (${table.status} <> 'deleted' and ${table.priorStatus} is null)`),
  check("app_accounts_version_check", sql`${table.version} >= 1`),
]);

export const accountActionsTable = pgTable("app_account_actions", {
  id: uuid("id").primaryKey().defaultRandom(),
  targetId: text("target_id").notNull().references(() => appAccountsTable.userId),
  actorId: text("actor_id").notNull(),
  action: text("action").notNull(),
  fromStatus: text("from_status").$type<AccountStatus>().notNull(),
  toStatus: text("to_status").$type<AccountStatus>().notNull(),
  version: integer("version").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, table => [
  uniqueIndex("app_account_actions_target_version").on(table.targetId, table.version),
]);
