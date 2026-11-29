import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { createServer as createHttpServer } from "node:http";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { createServer } from "vite";
import { chromium } from "playwright";

test("R4 rendered account boundary and moderation remain truthful on phone and desktop", { timeout: 150000 }, async () => {
  const root = fileURLToPath(new URL("../", import.meta.url));
  const cacheDir = await mkdtemp(`${tmpdir()}/account-lifecycle-ui-`);
  process.env.PORT ??= "5001"; process.env.BASE_PATH ??= "/";
  let vite, browser;
  const server = createHttpServer(async (req, res) => {
    if (req.headers.accept?.includes("text/html")) {
      res.setHeader("Content-Type", "text/html");
      res.end(await vite.transformIndexHtml(req.url, '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/tests/fixtures/account-lifecycle-entry.tsx"></script></body></html>'));
    } else vite.middlewares(req, res);
  });
  try {
    vite = await createServer({ root, cacheDir, configFile: `${root}vite.config.ts`, appType: "custom", logLevel: "error",
      resolve: { alias: { "@clerk/react": `${root}tests/fixtures/account-lifecycle-auth.ts` } },
      server: { middlewareMode: { server }, hmr: { server } },
      optimizeDeps: { entries: [`${root}tests/fixtures/account-lifecycle-entry.tsx`] } });
    server.listen(0, "127.0.0.1"); await once(server, "listening");
    const origin = `http://127.0.0.1:${server.address().port}`;
    browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ||
      (existsSync("/repl/tools/bin/chromium") ? "/repl/tools/bin/chromium" : undefined),
      headless: true, args: ["--no-sandbox"] });
    for (const width of [360, 1280]) {
      const context = await browser.newContext({ viewport: { width, height: 850 } });
      let self = "pending", denyProtected = false, statusUnavailable = false;
      let statusReads = 0, queuedWrites = 0, failModeration = true, directoryDown = false;
      const decisions = [];
      const account = { userId: "target-user", email: "target@example.test", name: "Selected Applicant",
        status: "pending", version: 1, protectedAdministrator: false };
      const history = [];
      await context.route("**/api/**", async route => {
        const req = route.request(), url = new URL(req.url()), path = url.pathname;
        const json = (body, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
        if (path === "/api/account/status") {
          statusReads++;
          if (statusUnavailable) return json({ code: "account_access_unavailable", error: "Unavailable" }, 503);
          return json({ status: self, version: 1 });
        }
        if (path === "/api/yard/items") {
          if (req.method() !== "GET") queuedWrites++;
          return denyProtected ? json({ code: "account_access_denied", status: "banned", error: "Banned" }, 403) : json([]);
        }
        if (path === "/api/yard/admin/account-lifecycle") {
          if (directoryDown) return json({ error: "Directory unavailable" }, 503);
          if (url.searchParams.get("offset") === "100") return json({ accounts: [account], nextOffset: null });
          return json({ accounts: account.status === (url.searchParams.get("status") || "pending") ? [account] : [], nextOffset: 100 });
        }
        assert.equal(path, "/api/yard/admin/account-lifecycle/target-user", `unexpected API request ${path}`);
        if (req.method() === "GET") return json({ account, history, historyLimited: false });
        const body = req.postDataJSON();
        decisions.push({ path, ...body });
        await new Promise(resolve => setTimeout(resolve, 100));
        if (failModeration) return json({ error: "Cannot save this decision" }, 503);
        assert.equal(body.expectedVersion, account.version);
        const fromStatus = account.status;
        account.status = body.action === "approve" ? "active" : body.action === "ban" ? "banned" : "pending";
        account.version++;
        history.unshift({ id: `event-${account.version}`, actorId: "global-admin", action: body.action,
          fromStatus, toStatus: account.status, version: account.version, createdAt: new Date().toISOString() });
        return json({ status: account.status, version: account.version });
      });
      const page = await context.newPage();
      const errors = []; page.on("pageerror", error => errors.push(error.message));
      await page.goto(`${origin}/photo-review/private/session/set`);
      await page.getByText("Awaiting approval", { exact: true }).waitFor();
      assert.equal(await page.getByTestId("protected-screen").count(), 0);
      self = "active";
      await page.getByRole("button", { name: "Check status again" }).click();
      await page.getByTestId("protected-screen").waitFor();
      assert.equal(await page.evaluate(() => window.fixtureCacheSize()), 1);
      denyProtected = true;
      await page.getByRole("button", { name: "Refresh protected records" }).click();
      await page.getByText("Account access suspended", { exact: true }).waitFor();
      assert.equal(await page.getByTestId("protected-screen").count(), 0);
      assert.equal(await page.evaluate(() => window.fixtureCacheSize()), 0, "cached protected records removed");
      await page.evaluate(() => window.fixtureQueuedWrite());
      assert.equal(queuedWrites, 0, "already queued writes cannot send after denial");
      denyProtected = false;
      await page.getByRole("button", { name: "Check status again" }).click();
      await page.getByTestId("protected-screen").waitFor();
      // Repeated focus events are bounded, not a request flood.
      const initialReads = statusReads;
      await page.evaluate(() => { for (let i = 0; i < 10; i++) window.dispatchEvent(new Event("focus")); });
      await page.waitForTimeout(100);
      assert.equal(statusReads, initialReads);
      for (const [state, heading] of [["rejected", "Application not approved"], ["deleted", "Account deactivated"]]) {
        self = state;
        await page.reload();
        await page.getByText(heading, { exact: true }).waitFor();
        assert.equal(await page.getByTestId("protected-screen").count(), 0);
      }
      statusUnavailable = true; await page.reload();
      await page.getByText("Access could not be checked", { exact: true }).waitFor();
      assert.equal(await page.getByTestId("protected-screen").count(), 0);
      statusUnavailable = false; self = "active";
      await page.goto(`${origin}/admin`);
      await page.getByTestId("button-lifecycle-account-target-user").click();
      await page.getByTestId("button-moderate-approve").click();
      await page.getByRole("alertdialog").waitFor();
      assert.match(await page.getByRole("alertdialog").innerText(), /Selected Applicant.*target@example.test/s);
      await page.getByTestId("button-cancel-moderation").click();
      assert.equal(decisions.length, 0);
      await page.getByTestId("button-moderate-approve").click();
      await page.getByTestId("button-confirm-moderation").evaluate(button => { button.click(); button.click(); });
      await page.getByTestId("status-moderation-error").waitFor();
      assert.equal(decisions.length, 1);
      assert.match(await page.getByTestId("status-account-detail-target-user").innerText(), /pending/i);
      assert.equal(await page.getByTestId("status-moderation-success").count(), 0);
      failModeration = false;
      await page.getByTestId("button-moderate-approve").click();
      await page.getByTestId("button-confirm-moderation").click();
      await page.getByTestId("status-moderation-success").waitFor();
      await page.getByTestId("button-moderate-ban").waitFor();
      assert.equal(decisions.length, 2);
      assert.deepEqual(decisions[1], { path: "/api/yard/admin/account-lifecycle/target-user", action: "approve", expectedVersion: 1 });
      assert.match(await page.getByTestId("status-account-detail-target-user").innerText(), /active/i);
      assert.equal(await page.getByTestId("row-history-event-2").count(), 1);
      await page.getByTestId("button-inspect-account").click();
      assert.equal(await page.evaluate(() => document.body.dataset.inspected), "target-user");
      // Empty filtered page remains navigable and does not hide further signups.
      await page.getByTestId("button-filter-rejected").click();
      await page.getByTestId("empty-lifecycle").waitFor();
      await page.getByTestId("button-lifecycle-next").click();
      await page.getByTestId("button-lifecycle-account-target-user").waitFor();
      const dimensions = await page.evaluate(() => ({ width: innerWidth, scroll: document.documentElement.scrollWidth }));
      assert.ok(dimensions.scroll <= dimensions.width + 1, JSON.stringify(dimensions));
      await page.getByTestId("button-lifecycle-prev").click();
      directoryDown = true;
      await page.getByTestId("button-filter-all").click();
      await page.getByTestId("status-lifecycle-error").waitFor();
      directoryDown = false;
      await page.getByTestId("button-retry-lifecycle").click();
      await page.getByTestId("status-lifecycle-error").waitFor({ state: "detached" });
      assert.deepEqual(errors, []);
      await context.close();
    }
    const app = await readFile(`${root}src/App.tsx`, "utf8");
    assert.match(app, /<AccountStatusBoundary>[\s\S]*<Route path="\/photo-review\/:yard\/:sessionId\/:setId"[\s\S]*<\/AccountStatusBoundary>/);
  } finally {
    await browser?.close();
    await vite?.close();
    await new Promise(resolve => server.close(() => resolve()));
    await rm(cacheDir, { recursive: true, force: true });
  }
});
