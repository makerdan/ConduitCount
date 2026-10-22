import { clerkClient, getAuth } from "@clerk/express";
import type { Request, Response } from "express";

const PIPEYARD_ADMIN_EMAIL = "makerdantheman@gmail.com";
type ClerkIdentity = {
  id: string;
  primaryEmailAddressId: string | null;
  emailAddresses: Array<{
    id: string;
    emailAddress: string;
    verification: { status: string } | null;
  }>;
};

export type PipeyardOwnerDecision = "allow" | "unauthenticated" | "not-found";

export function matchesPipeyardAdminIdentity(
  authenticatedUserId: string,
  user: ClerkIdentity,
): boolean {
  if (user.id !== authenticatedUserId || !user.primaryEmailAddressId) return false;
  const primaryEmail = user.emailAddresses.find(
    (email) => email.id === user.primaryEmailAddressId,
  );
  return (
    primaryEmail?.emailAddress.toLowerCase() === PIPEYARD_ADMIN_EMAIL &&
    primaryEmail.verification?.status === "verified"
  );
}

export function pipeyardOwnerDecision(
  actorId: string | null,
  ownerId: string,
  isAdministrator: boolean,
): PipeyardOwnerDecision {
  if (!actorId) return "unauthenticated";
  return actorId === ownerId || isAdministrator ? "allow" : "not-found";
}

export type PipeyardAccount = {
  userId: string;
  email: string;
  name: string;
};

function accountSummary(user: Awaited<ReturnType<typeof clerkClient.users.getUser>>): PipeyardAccount {
  const primaryEmail = user.emailAddresses.find(
    (email) => email.id === user.primaryEmailAddressId,
  );
  return {
    userId: user.id,
    email: primaryEmail?.emailAddress ?? "No email address",
    name:
      [user.firstName, user.lastName].filter(Boolean).join(" ") ||
      primaryEmail?.emailAddress ||
      user.id,
  };
}

export function currentUserId(req: Request): string | null {
  return getAuth(req).userId ?? null;
}

export async function isPipeyardAdministrator(userId: string): Promise<boolean> {
  if (!process.env.CLERK_SECRET_KEY?.trim()) return false;
  try {
    const user = await clerkClient.users.getUser(userId);
    return matchesPipeyardAdminIdentity(userId, user);
  } catch {
    return false;
  }
}

export async function requirePipeyardAdministrator(
  req: Request,
  res: Response,
  adminCheck: (userId: string) => Promise<boolean> = isPipeyardAdministrator,
): Promise<boolean> {
  const userId = currentUserId(req);
  if (!userId) {
    res.status(401).json({ error: "Unauthorized" });
    return false;
  }
  if (!(await adminCheck(userId))) {
    res.status(403).json({ error: "Administrator access required" });
    return false;
  }
  return true;
}

export async function resolvePipeyardUserId(
  req: Request,
  res: Response,
  adminCheck: (userId: string) => Promise<boolean> = isPipeyardAdministrator,
): Promise<string | null> {
  const actorId = currentUserId(req);
  if (!actorId) {
    res.status(401).json({ error: "Unauthorized" });
    return null;
  }

  const requested = req.query.userId;
  if (requested === undefined) return actorId;
  if (typeof requested !== "string" || requested.trim() === "") {
    res.status(400).json({ error: "Invalid target account" });
    return null;
  }
  const decision = pipeyardOwnerDecision(
    actorId,
    requested,
    requested === actorId ? false : await adminCheck(actorId),
  );
  if (decision !== "allow") {
    res.status(404).json({ error: "Pipeyard record not found" });
    return null;
  }
  return requested;
}

export async function authorizePipeyardOwner(
  req: Request,
  res: Response,
  ownerId: string,
  adminCheck: (userId: string) => Promise<boolean> = isPipeyardAdministrator,
): Promise<boolean> {
  const actorId = currentUserId(req);
  if (!actorId) {
    res.status(401).json({ error: "Unauthorized" });
    return false;
  }
  const decision = pipeyardOwnerDecision(
    actorId,
    ownerId,
    actorId === ownerId ? false : await adminCheck(actorId),
  );
  if (decision === "allow") return true;
  res.status(404).json({ error: "Pipeyard record not found" });
  return false;
}

export async function searchPipeyardAccounts(query: string): Promise<PipeyardAccount[]> {
  const results = await clerkClient.users.getUserList({
    query,
    limit: 20,
    orderBy: "-created_at",
  });
  return results.data.map(accountSummary);
}

export async function getPipeyardAccount(userId: string): Promise<PipeyardAccount | null> {
  try {
    return accountSummary(await clerkClient.users.getUser(userId));
  } catch {
    return null;
  }
}
