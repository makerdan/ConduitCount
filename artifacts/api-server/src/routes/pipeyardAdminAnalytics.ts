import { and, gte, lt, sql } from "drizzle-orm";
import { Router, type IRouter } from "express";
import {
  GetPipeyardAdminAnalyticsQueryParams,
  GetPipeyardAdminAnalyticsResponse,
} from "@workspace/api-zod";
import {
  countSessionsTable,
  db,
  yardItemsTable,
  yardWorkspaceInvitationsTable,
  yardWorkspacesTable,
} from "@workspace/db";
import { requirePipeyardAdministrator } from "../lib/pipeyardAdmin";

type Metric =
  | "workspacesCreated"
  | "invitationsCreated"
  | "catalogItemsCreated"
  | "countSessionsCreated";

type DailyCount = { date: string; count: number | string };
type AggregateBuckets = Record<Metric, DailyCount[]>;
type AnalyticsResponse = {
  days: number;
  fromDate: string;
  throughDate: string;
  totals: Record<Metric, number>;
  daily: Array<{ date: string } & Record<Metric, number>>;
};

function utcDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function dateWindow(days: number, now: Date) {
  const through = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const from = new Date(through);
  from.setUTCDate(from.getUTCDate() - days + 1);
  const until = new Date(through);
  until.setUTCDate(until.getUTCDate() + 1);
  return { from, through, until };
}

export function buildPipeyardAdminAnalytics(
  days: number,
  now: Date,
  buckets: AggregateBuckets,
): AnalyticsResponse {
  const { from, through } = dateWindow(days, now);
  const daily = Array.from({ length: days }, (_, index) => {
    const date = new Date(from);
    date.setUTCDate(date.getUTCDate() + index);
    const day = utcDate(date);
    const valueFor = (metric: Metric) => Number(
      buckets[metric].find((bucket) => bucket.date === day)?.count ?? 0,
    );
    return {
      date: day,
      workspacesCreated: valueFor("workspacesCreated"),
      invitationsCreated: valueFor("invitationsCreated"),
      catalogItemsCreated: valueFor("catalogItemsCreated"),
      countSessionsCreated: valueFor("countSessionsCreated"),
    };
  });
  const totals = daily.reduce<Record<Metric, number>>((sum, day) => ({
    workspacesCreated: sum.workspacesCreated + day.workspacesCreated,
    invitationsCreated: sum.invitationsCreated + day.invitationsCreated,
    catalogItemsCreated: sum.catalogItemsCreated + day.catalogItemsCreated,
    countSessionsCreated: sum.countSessionsCreated + day.countSessionsCreated,
  }), {
    workspacesCreated: 0,
    invitationsCreated: 0,
    catalogItemsCreated: 0,
    countSessionsCreated: 0,
  });
  return {
    days,
    fromDate: utcDate(from),
    throughDate: utcDate(through),
    totals,
    daily,
  };
}

async function loadPipeyardAdminAnalytics(
  days: number,
  now: Date,
): Promise<AnalyticsResponse> {
  const { from, until } = dateWindow(days, now);
  const workspaceDay = sql<string>`to_char(${yardWorkspacesTable.createdAt} AT TIME ZONE 'UTC', 'YYYY-MM-DD')`;
  const invitationDay = sql<string>`to_char(${yardWorkspaceInvitationsTable.createdAt} AT TIME ZONE 'UTC', 'YYYY-MM-DD')`;
  const catalogItemDay = sql<string>`to_char(${yardItemsTable.createdAt} AT TIME ZONE 'UTC', 'YYYY-MM-DD')`;
  const countSessionDay = sql<string>`to_char(${countSessionsTable.createdAt} AT TIME ZONE 'UTC', 'YYYY-MM-DD')`;
  const [workspaces, invitations, catalogItems, countSessions] = await Promise.all([
    db
      .select({ date: workspaceDay, count: sql<string>`count(*)` })
      .from(yardWorkspacesTable)
      .where(and(gte(yardWorkspacesTable.createdAt, from), lt(yardWorkspacesTable.createdAt, until)))
      .groupBy(workspaceDay)
      .orderBy(workspaceDay),
    db
      .select({ date: invitationDay, count: sql<string>`count(*)` })
      .from(yardWorkspaceInvitationsTable)
      .where(and(gte(yardWorkspaceInvitationsTable.createdAt, from), lt(yardWorkspaceInvitationsTable.createdAt, until)))
      .groupBy(invitationDay)
      .orderBy(invitationDay),
    db
      .select({ date: catalogItemDay, count: sql<string>`count(*)` })
      .from(yardItemsTable)
      .where(and(gte(yardItemsTable.createdAt, from), lt(yardItemsTable.createdAt, until)))
      .groupBy(catalogItemDay)
      .orderBy(catalogItemDay),
    db
      .select({ date: countSessionDay, count: sql<string>`count(*)` })
      .from(countSessionsTable)
      .where(and(gte(countSessionsTable.createdAt, from), lt(countSessionsTable.createdAt, until)))
      .groupBy(countSessionDay)
      .orderBy(countSessionDay),
  ]);
  return buildPipeyardAdminAnalytics(days, now, {
    workspacesCreated: workspaces.map((row) => ({ date: row.date, count: row.count })),
    invitationsCreated: invitations.map((row) => ({ date: row.date, count: row.count })),
    catalogItemsCreated: catalogItems.map((row) => ({ date: row.date, count: row.count })),
    countSessionsCreated: countSessions.map((row) => ({ date: row.date, count: row.count })),
  });
}

type AnalyticsLoader = (days: number, now: Date) => Promise<AnalyticsResponse>;

export function createPipeyardAdminAnalyticsRouter(
  loadAnalytics: AnalyticsLoader = loadPipeyardAdminAnalytics,
  now: () => Date = () => new Date(),
): IRouter {
  const router: IRouter = Router();
  router.get("/yard/admin/analytics", async (req, res): Promise<void> => {
    if (!(await requirePipeyardAdministrator(req, res))) return;

    const parsed = GetPipeyardAdminAnalyticsQueryParams.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({ error: "Choose a date range from 1 to 90 days." });
      return;
    }

    try {
      const result = await loadAnalytics(parsed.data.days, now());
      const validated = GetPipeyardAdminAnalyticsResponse.parse(result);
      res.json({
        ...validated,
        fromDate: result.fromDate,
        throughDate: result.throughDate,
        daily: result.daily.map((day, index) => ({
          ...validated.daily[index],
          date: day.date,
        })),
      });
    } catch {
      req.log?.error("Administrator analytics aggregation failed");
      res.status(500).json({ error: "Administrator analytics are unavailable." });
    }
  });
  return router;
}

export default createPipeyardAdminAnalyticsRouter();
