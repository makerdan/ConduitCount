import { Router, type IRouter } from "express";
import { clerkClient } from "@clerk/express";
import {
  GetAccountStatusResponse, ListAccountLifecycleQueryParams, ListAccountLifecycleResponse,
  GetAccountLifecycleParams, GetAccountLifecycleResponse, ModerateAccountBody, ModerateAccountResponse,
} from "@workspace/api-zod";
import { currentUserId, requirePipeyardAdministrator } from "../lib/pipeyardAdmin";
import { accountHistory, AccountTransitionError, ensureAppAccount, lifecycleSummary, loadLifecycleIdentity,
  transitionAppAccount } from "../lib/accountLifecycle";

export const accountStatusRouter: IRouter = Router();
accountStatusRouter.get("/account/status", async (req, res): Promise<void> => {
  res.set("Cache-Control", "private, no-store");
  const actor = currentUserId(req);
  if (!actor) { res.status(401).json({ error: "Unauthorized" }); return; }
  try { res.json(GetAccountStatusResponse.parse(await ensureAppAccount(actor))); }
  catch { res.status(503).json({ code: "account_access_unavailable", error: "Your access status is unavailable. Try again." }); }
});

export const accountModerationRouter: IRouter = Router();
accountModerationRouter.use("/yard/admin/account-lifecycle", async (req, res, next) => {
  if (await requirePipeyardAdministrator(req, res)) next();
});
accountModerationRouter.get("/yard/admin/account-lifecycle", async (req, res): Promise<void> => {
  const parsed = ListAccountLifecycleQueryParams.safeParse(req.query);
  if (!parsed.success) { res.status(400).json({ error: "Invalid account filter or page." }); return; }
  try {
    const { query, status, offset } = parsed.data;
    // A finite provider page: even an empty filtered page carries a continuation.
    // Ascending creation order avoids new signups shifting earlier pages.
    const users = await clerkClient.users.getUserList({
      ...(query ? { query } : {}), limit: 100, offset, orderBy: "+created_at",
    });
    const accounts = [];
    for (const user of users.data) {
      const account = await ensureAppAccount(user.id, async () => user);
      if (status === "all" || account.status === status) accounts.push(lifecycleSummary(user, account));
    }
    res.json(ListAccountLifecycleResponse.parse({ accounts,
      nextOffset: offset + users.data.length < users.totalCount ? offset + users.data.length : null }));
  } catch {
    req.log?.error("Account directory provider/status lookup failed");
    res.status(503).json({ error: "Account discovery is unavailable. No complete page could be loaded." });
  }
});
accountModerationRouter.get("/yard/admin/account-lifecycle/:userId", async (req, res): Promise<void> => {
  const parsed = GetAccountLifecycleParams.safeParse(req.params);
  if (!parsed.success) { res.status(400).json({ error: "Invalid account" }); return; }
  try {
    const user = await loadLifecycleIdentity(parsed.data.userId);
    const account = await ensureAppAccount(user.id, async () => user);
    const history = await accountHistory(user.id);
    res.json(GetAccountLifecycleResponse.parse({ account: lifecycleSummary(user, account),
      history: history.slice(0, 50).map(event => ({ ...event, createdAt: event.createdAt.toISOString() })),
      historyLimited: history.length > 50 }));
  } catch {
    res.status(503).json({ error: "Account status or history is unavailable. Try again." });
  }
});
accountModerationRouter.post("/yard/admin/account-lifecycle/:userId", async (req, res): Promise<void> => {
  const params = GetAccountLifecycleParams.safeParse(req.params);
  const body = ModerateAccountBody.safeParse(req.body);
  if (!params.success || !body.success || Object.keys(req.body).some(key => !["action", "expectedVersion"].includes(key))) {
    res.status(400).json({ error: "Provide an action and the reviewed account version." }); return;
  }
  try {
    const account = await transitionAppAccount(currentUserId(req)!, params.data.userId,
      body.data.expectedVersion, body.data.action);
    res.json(ModerateAccountResponse.parse(account));
  } catch (error) {
    if (error instanceof AccountTransitionError) { res.status(error.statusCode).json({ error: error.message }); return; }
    res.status(503).json({ error: "The account action could not be confirmed. Refresh its status before retrying." });
  }
});
