import { clerkClient } from "@clerk/express";
import { and, desc, eq } from "drizzle-orm";
import { accountActionsTable, accountRolloutTable, appAccountsTable, db, type AccountStatus } from "@workspace/db";
import { matchesPipeyardAdminIdentity } from "./pipeyardAdmin";

export type LifecycleIdentity = Awaited<ReturnType<typeof clerkClient.users.getUser>>;
export type IdentityLoader = (id: string) => Promise<LifecycleIdentity>;
export const loadLifecycleIdentity: IdentityLoader = id => clerkClient.users.getUser(id);

export async function initializeAccountRollout() {
  await db.insert(accountRolloutTable).values({ id: 1 }).onConflictDoNothing();
}

export async function ensureAppAccount(userId: string, loadIdentity: IdentityLoader = loadLifecycleIdentity) {
  const [existing] = await db.select().from(appAccountsTable).where(eq(appAccountsTable.userId, userId));
  if (existing && existing.status !== "pending") return existing;
  const user = await loadIdentity(userId);
  if (user.id !== userId || !Number.isFinite(user.createdAt)) throw new Error("Invalid identity");
  if (existing) {
    // An administrator may verify their primary email after first entering the
    // app. Bootstrap only pending accounts; never undo a restrictive decision.
    if (!matchesPipeyardAdminIdentity(userId, user)) return existing;
    return db.transaction(async tx => {
      const [current] = await tx.select().from(appAccountsTable).where(eq(appAccountsTable.userId, userId)).for("update");
      if (current.status !== "pending") return current;
      const [updated] = await tx.update(appAccountsTable).set({
        status: "active", version: current.version + 1, updatedAt: new Date(),
      }).where(eq(appAccountsTable.userId, userId)).returning();
      await tx.insert(accountActionsTable).values({
        actorId: userId, targetId: userId, action: "verified_admin_bootstrap",
        fromStatus: "pending", toStatus: "active", version: updated.version,
      });
      return updated;
    });
  }
  const [rollout] = await db.select().from(accountRolloutTable).where(eq(accountRolloutTable.id, 1));
  if (!rollout) throw new Error("Account rollout has not been initialized");
  const status = matchesPipeyardAdminIdentity(userId, user) || user.createdAt <= rollout.cutoff.getTime()
    ? "active" : "pending";
  await db.insert(appAccountsTable).values({
    userId, status, identityCreatedAt: new Date(user.createdAt),
  }).onConflictDoNothing();
  // Read the winner, never return a proposed state that lost a concurrent insert/moderation.
  const [account] = await db.select().from(appAccountsTable).where(eq(appAccountsTable.userId, userId));
  if (!account) throw new Error("Account initialization failed");
  return account;
}

export type ModerationAction = "approve" | "reject" | "ban" | "delete" | "restore";
export class AccountTransitionError extends Error {
  constructor(public statusCode: number, message: string) { super(message); }
}

export function nextAccountStatus(status: AccountStatus, priorStatus: AccountStatus | null, action: ModerationAction): AccountStatus {
  if (action === "approve" && status === "pending") return "active";
  if (action === "reject" && status === "pending") return "rejected";
  if (action === "ban" && status === "active") return "banned";
  if (action === "delete" && status !== "deleted") return "deleted";
  if (action === "restore") {
    if (status === "rejected") return "pending";
    if (status === "banned") return "active";
    if (status === "deleted" && priorStatus && priorStatus !== "deleted") return priorStatus;
  }
  throw new AccountTransitionError(409, "This action is no longer valid. Refresh the account before deciding.");
}

// Caller authorization is rechecked by the mounted protected router and live admin policy.
export async function transitionAppAccount(actorId: string, targetId: string, expectedVersion: number,
  action: ModerationAction, loadIdentity: IdentityLoader = loadLifecycleIdentity) {
  const identity = await loadIdentity(targetId); // Fail closed on provider errors, including retained identities.
  if (identity.id !== targetId) throw new Error("Invalid target identity");
  if (matchesPipeyardAdminIdentity(targetId, identity) ||
      (actorId === targetId && ["ban", "delete", "reject"].includes(action))) {
    throw new AccountTransitionError(403, "You cannot disable yourself or moderate the protected global administrator.");
  }
  await ensureAppAccount(targetId, async () => identity);
  return db.transaction(async tx => {
    const [current] = await tx.select().from(appAccountsTable)
      .where(eq(appAccountsTable.userId, targetId)).for("update");
    if (!current || current.version !== expectedVersion) {
      throw new AccountTransitionError(409, "This account changed. Refresh and review its current status.");
    }
    const status = nextAccountStatus(current.status, current.priorStatus, action);
    const [updated] = await tx.update(appAccountsTable).set({
      status, priorStatus: status === "deleted" ? current.status as Exclude<AccountStatus, "deleted"> : null,
      version: current.version + 1, updatedAt: new Date(),
    }).where(and(eq(appAccountsTable.userId, targetId), eq(appAccountsTable.version, expectedVersion))).returning();
    await tx.insert(accountActionsTable).values({
      targetId, actorId, action, fromStatus: current.status, toStatus: status, version: updated.version,
    });
    return updated;
  });
}

export async function accountHistory(targetId: string) {
  return db.select().from(accountActionsTable).where(eq(accountActionsTable.targetId, targetId))
    .orderBy(desc(accountActionsTable.version)).limit(51);
}

export function lifecycleSummary(user: LifecycleIdentity, account: { status: AccountStatus; version: number }) {
  const email = user.emailAddresses.find(e => e.id === user.primaryEmailAddressId)?.emailAddress ?? "No email address";
  return { userId: user.id, email, name: [user.firstName, user.lastName].filter(Boolean).join(" ") || email,
    status: account.status, version: account.version, protectedAdministrator: matchesPipeyardAdminIdentity(user.id, user) };
}
