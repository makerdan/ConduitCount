import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import express, { type Request } from "express";
import { clerkClient } from "@clerk/express";
import test from "node:test";
import {
  buildPipeyardAdminAnalytics,
  createPipeyardAdminAnalyticsRouter,
} from "../pipeyardAdminAnalytics";

const clerkAuthBrand = Symbol.for("@clerk/express.auth");
const today = new Date("2026-10-23T17:45:00.000Z");

function countBuckets(): Parameters<typeof buildPipeyardAdminAnalytics>[2] {
  return {
    workspacesCreated: [{ date: "2026-10-23", count: "2" }],
    invitationsCreated: [],
    catalogItemsCreated: [{ date: "2026-10-22", count: 3 }],
    countSessionsCreated: [{ date: "2026-10-23", count: 1 }],
  };
}

function authMiddleware(req: Request, _res: express.Response, next: express.NextFunction) {
  const userId = req.header("x-test-clerk-user") ?? null;
  const auth = Object.assign(
    () => ({ userId, tokenType: "session_token" }),
    { [clerkAuthBrand]: true },
  );
  Object.defineProperty(req, "auth", { configurable: true, enumerable: true, value: auth });
  next();
}

test("administrator analytics route rechecks Clerk admin policy and returns bounded aggregates only", async (t) => {
  const originalSecret = process.env.CLERK_SECRET_KEY;
  const originalGetUser = clerkClient.users.getUser;
  let adminPolicyEnabled = true;
  process.env.CLERK_SECRET_KEY = "test-only-clerk-configuration";
  Object.defineProperty(clerkClient.users, "getUser", {
    configurable: true,
    value: async (userId: string) => userId === "admin-user"
      ? {
          id: userId,
          primaryEmailAddressId: "primary",
          emailAddresses: [{
            id: "primary",
            emailAddress: adminPolicyEnabled ? "makerdantheman@gmail.com" : "yard-user@example.test",
            verification: { status: "verified" },
          }],
        }
      : {
          id: userId,
          primaryEmailAddressId: "primary",
          emailAddresses: [{
            id: "primary",
            emailAddress: "yard-user@example.test",
            verification: { status: "verified" },
          }],
        },
  });
  t.after(() => {
    if (originalSecret === undefined) delete process.env.CLERK_SECRET_KEY;
    else process.env.CLERK_SECRET_KEY = originalSecret;
    Object.defineProperty(clerkClient.users, "getUser", {
      configurable: true,
      value: originalGetUser,
    });
  });

  const loaderCalls: number[] = [];
  let failLoad = false;
  const app = express();
  app.use(authMiddleware);
  app.use("/api", createPipeyardAdminAnalyticsRouter(async (days, now) => {
    loaderCalls.push(days);
    if (failLoad) throw new Error("private query details must not escape");
    return buildPipeyardAdminAnalytics(days, now, countBuckets());
  }, () => today));
  const server = createServer(app);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise<void>((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  }));
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const baseUrl = `http://127.0.0.1:${address.port}/api/yard/admin/analytics`;

  const anonymous = await fetch(`${baseUrl}?days=30`);
  assert.equal(anonymous.status, 401);
  assert.deepEqual(loaderCalls, [], "anonymous access must be denied before aggregate reads");

  const nonAdmin = await fetch(`${baseUrl}?days=30`, {
    headers: { "x-test-clerk-user": "ordinary-user", "x-pipeyard-role": "admin" },
  });
  assert.equal(nonAdmin.status, 403);
  const nonAdminBody = await nonAdmin.json() as Record<string, unknown>;
  assert.equal(nonAdminBody.totals, undefined,
    "a client-supplied administrator flag cannot expose aggregates");
  assert.deepEqual(loaderCalls, [], "non-admin access must be denied before aggregate reads");

  const unbounded = await fetch(`${baseUrl}?days=91`, {
    headers: { "x-test-clerk-user": "admin-user" },
  });
  assert.equal(unbounded.status, 400);
  assert.deepEqual(loaderCalls, [], "invalid ranges must not query aggregate records");

  const response = await fetch(`${baseUrl}?days=3`, {
    headers: { "x-test-clerk-user": "admin-user" },
  });
  assert.equal(response.status, 200);
  const body = await response.json() as Record<string, unknown>;
  assert.deepEqual(loaderCalls, [3]);
  assert.deepEqual(Object.keys(body).sort(), ["daily", "days", "fromDate", "throughDate", "totals"]);
  assert.equal(body.days, 3);
  assert.equal(body.fromDate, "2026-10-21");
  assert.equal(body.throughDate, "2026-10-23");
  assert.deepEqual(body.totals, {
    workspacesCreated: 2,
    invitationsCreated: 0,
    catalogItemsCreated: 3,
    countSessionsCreated: 1,
  });
  const text = JSON.stringify(body);
  assert.doesNotMatch(text, /admin-user|yard-user|email|workspaceId|invitedBy|itemId|raw record/i);
  const daily = body.daily as Array<Record<string, unknown>>;
  assert.equal(daily.length, 3);
  assert.deepEqual(Object.keys(daily[0]!).sort(), [
    "catalogItemsCreated",
    "countSessionsCreated",
    "date",
    "invitationsCreated",
    "workspacesCreated",
  ]);

  adminPolicyEnabled = false;
  const staleAdmin = await fetch(`${baseUrl}?days=30`, {
    headers: { "x-test-clerk-user": "admin-user" },
  });
  assert.equal(staleAdmin.status, 403);
  const staleBody = await staleAdmin.json() as Record<string, unknown>;
  assert.equal(staleBody.totals, undefined,
    "a previously authorized identity is denied after its administrator policy changes");
  assert.deepEqual(loaderCalls, [3], "a revoked administrator must be denied before aggregate reads");

  adminPolicyEnabled = true;
  failLoad = true;
  const failed = await fetch(`${baseUrl}?days=90`, {
    headers: { "x-test-clerk-user": "admin-user" },
  });
  assert.equal(failed.status, 500);
  assert.deepEqual(await failed.json(), {
    error: "Administrator analytics are unavailable.",
  });
  assert.deepEqual(loaderCalls, [3, 90]);
});

test("analytics aggregation fills every UTC day and totals only its bounded window", () => {
  const result = buildPipeyardAdminAnalytics(2, today, {
    workspacesCreated: [
      { date: "2026-10-22", count: "4" },
      { date: "2026-10-23", count: "1" },
      { date: "2026-10-20", count: "1000" },
    ],
    invitationsCreated: [{ date: "2026-10-23", count: 2 }],
    catalogItemsCreated: [],
    countSessionsCreated: [{ date: "2026-10-22", count: 1 }],
  });
  assert.equal(result.fromDate, "2026-10-22");
  assert.equal(result.throughDate, "2026-10-23");
  assert.deepEqual(result.daily, [
    {
      date: "2026-10-22",
      workspacesCreated: 4,
      invitationsCreated: 0,
      catalogItemsCreated: 0,
      countSessionsCreated: 1,
    },
    {
      date: "2026-10-23",
      workspacesCreated: 1,
      invitationsCreated: 2,
      catalogItemsCreated: 0,
      countSessionsCreated: 0,
    },
  ]);
  assert.equal(result.totals.workspacesCreated, 5);
});
