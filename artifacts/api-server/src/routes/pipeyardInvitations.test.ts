import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { clerkClient } from "@clerk/express";
import type { Request } from "express";

test("workspace invitations enforce verified-email ownership, roles, and atomic state changes", { timeout: 60000 }, async (t) => {
  assert.ok(process.env.DATABASE_URL, "DATABASE_URL is required for invitation route coverage");
  const [{ default: express }, { default: router }, { pool }] = await Promise.all([
    import("express"),
    import("./pipeyard"),
    import("@workspace/db"),
  ]);

  const workspaceId = randomUUID();
  const ownerId = `invitation-owner-${randomUUID()}`;
  const adminId = `invitation-admin-${randomUUID()}`;
  const memberId = `invitation-member-${randomUUID()}`;
  const accountEmails = new Map<string, Array<{ emailAddress: string; verification: { status: string } }>>();
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const userId = req.get("x-test-user");
    const auth = Object.assign(
      () => ({ userId, tokenType: "session_token" }),
      { [Symbol.for("@clerk/express.auth")]: true },
    );
    (req as Request & { auth: typeof auth }).auth = auth;
    next();
  });
  app.use("/api", router);
  const server = app.listen(0, "127.0.0.1");

  t.mock.method(clerkClient.users, "getUser", async (userId: string) => ({
    emailAddresses: accountEmails.get(userId) ?? [],
  }) as Awaited<ReturnType<typeof clerkClient.users.getUser>>);
  t.mock.method(clerkClient.users, "getUserList", async () => ({
    data: [],
    totalCount: 0,
  }) as unknown as Awaited<ReturnType<typeof clerkClient.users.getUserList>>);
  t.mock.method(clerkClient.invitations, "createInvitation", async () => ({
    id: `clerk-invitation-${randomUUID()}`,
  }) as Awaited<ReturnType<typeof clerkClient.invitations.createInvitation>>);
  t.mock.method(clerkClient.invitations, "revokeInvitation", async () => ({}));

  try {
    await new Promise<void>((resolve, reject) => {
      server.once("listening", resolve);
      server.once("error", reject);
    });
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const request = async (
      path: string,
      method = "GET",
      userId = ownerId,
      body?: unknown,
    ) => {
      const response = await fetch(`http://127.0.0.1:${address.port}/api${path}`, {
        method,
        headers: { "content-type": "application/json", "x-test-user": userId },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(10000),
      });
      const text = await response.text();
      return {
        status: response.status,
        body: text && response.status !== 204 ? JSON.parse(text) as Record<string, unknown> : null,
      };
    };
    const workspacePath = `/yard/workspaces/${workspaceId}`;
    const invitationsPath = `${workspacePath}/invitations`;
    const invite = async (email: string, role: "member" | "admin" = "member", userId = ownerId) => {
      const result = await request(invitationsPath, "POST", userId, { email, role });
      assert.equal(result.status, 201);
      assert.equal(result.body?.email, email.toLowerCase());
      return result.body as { id: string; role: string };
    };

    await pool.query("INSERT INTO yard_workspaces (id, name) VALUES ($1, 'Invitation route fixture')", [workspaceId]);
    await pool.query(
      `INSERT INTO yard_workspace_members (workspace_id, user_id, role)
       VALUES ($1, $2, 'owner'), ($1, $3, 'admin'), ($1, $4, 'member')`,
      [workspaceId, ownerId, adminId, memberId],
    );

    const adminInvitation = await invite("admin-access@example.com", "admin");
    assert.equal((await request(invitationsPath, "GET", adminId)).status, 200,
      "admins can list workspace invitations");
    assert.equal((await request(invitationsPath, "POST", adminId, {
      email: "admin-cannot-assign@example.com",
      role: "admin",
    })).status, 403, "admins cannot grant admin access");
    assert.equal((await request(invitationsPath, "POST", ownerId, {
      email: "owner-role@example.com",
      role: "owner",
    })).status, 400, "invitation roles cannot grant owner status");
    const memberInvitation = await invite("member-access@example.com", "member", adminId);
    assert.equal((await request(invitationsPath, "POST", memberId, {
      email: "member-cannot-invite@example.com",
      role: "member",
    })).status, 403, "members cannot create invitations");
    assert.equal((await request(invitationsPath, "GET", memberId)).status, 403, "members cannot list invitations");
    assert.equal((await request(`${invitationsPath}/${adminInvitation.id}`, "DELETE", adminId)).status, 403,
      "admins cannot revoke invitations that grant admin access");
    assert.equal((await request(`${invitationsPath}/${adminInvitation.id}`, "DELETE", ownerId)).status, 204);
    assert.equal((await request(`${invitationsPath}/${memberInvitation.id}`, "DELETE", adminId)).status, 204,
      "admins can revoke member invitations");

    const rejectedAccounts = [
      {
        userId: `wrong-account-${randomUUID()}`,
        invitationEmail: "private-invite@example.com",
        emails: [{ emailAddress: "different-account@example.com", verification: { status: "verified" } }],
      },
      {
        userId: `unverified-${randomUUID()}`,
        invitationEmail: "unverified-invite@example.com",
        emails: [{ emailAddress: "unverified-invite@example.com", verification: { status: "unverified" } }],
      },
      {
        userId: `partial-match-${randomUUID()}`,
        invitationEmail: "sam@example.com",
        emails: [{ emailAddress: "sam+tag@example.com", verification: { status: "verified" } }],
      },
    ];
    for (const scenario of rejectedAccounts) {
      accountEmails.set(scenario.userId, scenario.emails);
      const invitation = await invite(scenario.invitationEmail);
      const accepted = await request("/yard/workspace-invitations", "POST", scenario.userId, {
        invitationId: invitation.id,
      });
      assert.equal(accepted.status, 403, `must reject ${scenario.userId}`);
      const [row] = await pool.query(
        "SELECT status, accepted_by FROM yard_workspace_invitations WHERE id = $1",
        [invitation.id],
      ).then((result) => result.rows);
      assert.equal(row.status, "pending");
      assert.equal(row.accepted_by, null);
      const [membership] = await pool.query(
        "SELECT user_id FROM yard_workspace_members WHERE workspace_id = $1 AND user_id = $2",
        [workspaceId, scenario.userId],
      ).then((result) => result.rows);
      assert.equal(membership, undefined);
    }

    const acceptedUserId = `verified-invitee-${randomUUID()}`;
    accountEmails.set(acceptedUserId, [
      { emailAddress: "Exact.Address@example.com", verification: { status: "verified" } },
      { emailAddress: "pending@example.com", verification: { status: "unverified" } },
    ]);
    const acceptedInvitation = await invite("exact.address@example.com");
    const accepted = await request("/yard/workspace-invitations", "POST", acceptedUserId, {
      invitationId: acceptedInvitation.id,
    });
    assert.equal(accepted.status, 200, "an exact verified address on the accepting account is accepted");
    const [acceptedRow] = await pool.query(
      "SELECT status, accepted_by, role FROM yard_workspace_invitations WHERE id = $1",
      [acceptedInvitation.id],
    ).then((result) => result.rows);
    assert.equal(acceptedRow.status, "accepted");
    assert.equal(acceptedRow.accepted_by, acceptedUserId);
    assert.equal(acceptedRow.role, "member");
    assert.equal((await request("/yard/workspace-invitations", "POST", acceptedUserId, {
      invitationId: acceptedInvitation.id,
    })).status, 409, "an invitation cannot be accepted twice");

    const raceUserId = `race-invitee-${randomUUID()}`;
    const raceEmail = "race-invite@example.com";
    accountEmails.set(raceUserId, [
      { emailAddress: raceEmail, verification: { status: "verified" } },
    ]);
    const raceInvitation = await invite(raceEmail);
    const [raceAccept, raceRevoke] = await Promise.all([
      request("/yard/workspace-invitations", "POST", raceUserId, { invitationId: raceInvitation.id }),
      request(`${invitationsPath}/${raceInvitation.id}`, "DELETE", ownerId),
    ]);
    assert.ok(
      (raceAccept.status === 200 && raceRevoke.status === 409) ||
      (raceAccept.status === 409 && raceRevoke.status === 204),
      `exactly one concurrent accept or revoke should win; got ${raceAccept.status} and ${raceRevoke.status}`,
    );
    const [raceRow] = await pool.query(
      "SELECT status, accepted_by FROM yard_workspace_invitations WHERE id = $1",
      [raceInvitation.id],
    ).then((result) => result.rows);
    if (raceAccept.status === 200) {
      assert.equal(raceRow.status, "accepted");
      assert.equal(raceRow.accepted_by, raceUserId);
    } else {
      assert.equal(raceRow.status, "revoked");
      assert.equal(raceRow.accepted_by, null);
    }
  } finally {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    await pool.query("DELETE FROM yard_workspaces WHERE id = $1", [workspaceId]);
  }
});
