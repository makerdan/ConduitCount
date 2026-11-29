import type { RequestHandler } from "express";
import { currentUserId } from "../lib/pipeyardAdmin";
import { ensureAppAccount } from "../lib/accountLifecycle";

export function createAccountAccess(check = ensureAppAccount): RequestHandler {
  return async (req, res, next) => {
    res.set("Cache-Control", "private, no-store");
    const actor = currentUserId(req);
    if (!actor) { res.status(401).json({ error: "Unauthorized" }); return; }
    try {
      const account = await check(actor);
      if (account.status !== "active") {
        res.status(403).json({ code: "account_access_denied", status: account.status,
          error: "Your account does not currently have application access." });
        return;
      }
    } catch {
      res.status(503).json({ code: "account_access_unavailable", error: "Application access could not be checked. Try again." });
      return;
    }
    next();
  };
}
