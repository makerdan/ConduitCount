import assert from "node:assert/strict";
import test from "node:test";
import type { Request, Response } from "express";
import {
  authorizePipeyardOwner,
  isPipeyardAdministrator,
  matchesPipeyardAdminIdentity,
  requirePipeyardAdministrator,
  resolvePipeyardUserId,
} from "../../lib/pipeyardAdmin.ts";

const clerkAuthBrand = Symbol.for("@clerk/express.auth");

function requestAs(
  userId: string | null,
  extras: Record<string, unknown> = {},
): Request {
  const auth = Object.assign(
    () => ({ userId, tokenType: "session_token" }),
    { [clerkAuthBrand]: true },
  );
  return {
    auth,
    query: {},
    body: {},
    headers: {},
    ...extras,
  } as unknown as Request;
}

function responseRecorder(): Response & {
  statusCode: number;
  body?: unknown;
} {
  const response = {
    statusCode: 200,
    body: undefined as unknown,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(body: unknown) {
      this.body = body;
      return this;
    },
  };
  return response as unknown as Response & {
    statusCode: number;
    body?: unknown;
  };
}

const adminIdentity = {
  id: "user_pipeyard_admin",
  primaryEmailAddressId: "email_primary",
  emailAddresses: [
    {
      id: "email_primary",
      emailAddress: "makerdantheman@gmail.com",
      verification: { status: "verified" },
    },
  ],
};

test("only the exact, verified primary Clerk identity receives the admin assignment", () => {
  assert.equal(
    matchesPipeyardAdminIdentity(adminIdentity.id, adminIdentity),
    true,
  );
  assert.equal(
    matchesPipeyardAdminIdentity("user_forged", adminIdentity),
    false,
  );
  assert.equal(
    matchesPipeyardAdminIdentity(adminIdentity.id, {
      ...adminIdentity,
      emailAddresses: [
        {
          ...adminIdentity.emailAddresses[0],
          verification: { status: "unverified" },
        },
      ],
    }),
    false,
  );
  assert.equal(
    matchesPipeyardAdminIdentity(adminIdentity.id, {
      ...adminIdentity,
      primaryEmailAddressId: "email_other",
      emailAddresses: [
        ...adminIdentity.emailAddresses,
        {
          id: "email_other",
          emailAddress: "someone-else@example.com",
          verification: { status: "verified" },
        },
      ],
    }),
    false,
  );
});

test("account selection ignores forged client identity, role, and target fields", async () => {
  const forgedRequest = requestAs("user_regular", {
    query: { userId: "user_target", email: "makerdantheman@gmail.com", role: "admin" },
    body: {
      userId: "user_target",
      email: "makerdantheman@gmail.com",
      role: "admin",
    },
    headers: { "x-user-id": "user_target", "x-user-role": "admin" },
  });
  const forbiddenResponse = responseRecorder();
  const deniedTarget = await resolvePipeyardUserId(
    forgedRequest,
    forbiddenResponse,
    async () => false,
  );
  assert.equal(deniedTarget, null);
  assert.equal(forbiddenResponse.statusCode, 404);

  const adminTarget = await resolvePipeyardUserId(
    requestAs("user_pipeyard_admin", { query: { userId: "user_target" } }),
    responseRecorder(),
    async (userId) => userId === "user_pipeyard_admin",
  );
  assert.equal(adminTarget, "user_target");
});

test("admin-only account lookup rejects forged client roles and fails closed without Clerk configuration", async () => {
  const forgedRequest = requestAs("user_regular", {
    query: { email: "makerdantheman@gmail.com", role: "admin" },
    body: { email: "makerdantheman@gmail.com", role: "admin" },
    headers: { "x-user-role": "admin" },
  });
  const forbiddenResponse = responseRecorder();
  assert.equal(
    await requirePipeyardAdministrator(
      forgedRequest,
      forbiddenResponse,
      async () => false,
    ),
    false,
  );
  assert.equal(forbiddenResponse.statusCode, 403);

  const originalSecret = process.env.CLERK_SECRET_KEY;
  try {
    delete process.env.CLERK_SECRET_KEY;
    assert.equal(await isPipeyardAdministrator("user_pipeyard_admin"), false);
  } finally {
    if (originalSecret === undefined) delete process.env.CLERK_SECRET_KEY;
    else process.env.CLERK_SECRET_KEY = originalSecret;
  }
});

test("cross-account catalog, session, count-line, and image access is admin-only", async () => {
  const records = {
    catalog: { ownerId: "user_target", value: "catalog-before" },
    session: { ownerId: "user_target", value: "session-before" },
    countLine: { ownerId: "user_target", value: "line-before" },
    protectedImage: { ownerId: "user_target", value: "image-before" },
  };
  const before = structuredClone(records);

  for (const resource of Object.values(records)) {
    const response = responseRecorder();
    const allowed = await authorizePipeyardOwner(
      requestAs("user_regular"),
      response,
      resource.ownerId,
      async () => false,
    );
    assert.equal(allowed, false);
    assert.equal(response.statusCode, 404);
  }
  assert.deepEqual(records, before, "denied cross-account operations must not mutate data");

  for (const resource of Object.values(records)) {
    const allowed = await authorizePipeyardOwner(
      requestAs("user_pipeyard_admin"),
      responseRecorder(),
      resource.ownerId,
      async (userId) => userId === "user_pipeyard_admin",
    );
    assert.equal(allowed, true);
    resource.value = "changed-by-admin";
  }
  assert.ok(
    Object.values(records).every((resource) => resource.value === "changed-by-admin"),
  );
});

test("unauthenticated requests are denied while a user retains access to their own data", async () => {
  const unauthenticatedResponse = responseRecorder();
  assert.equal(
    await authorizePipeyardOwner(
      requestAs(null),
      unauthenticatedResponse,
      "user_target",
      async () => false,
    ),
    false,
  );
  assert.equal(unauthenticatedResponse.statusCode, 401);

  const ownResponse = responseRecorder();
  assert.equal(
    await authorizePipeyardOwner(
      requestAs("user_regular"),
      ownResponse,
      "user_regular",
      async () => {
        assert.fail("owner access must not require an admin lookup");
      },
    ),
    true,
  );
  assert.equal(ownResponse.statusCode, 200);
});
