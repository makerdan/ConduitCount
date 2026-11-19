import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createServer as createHttpServer } from 'node:http';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { yardSyncFixture, yardA, yardB } from './fixtures/yard-sync.mjs';

test('two tabs synchronize clean Yard caches and preserve a dirty catalog in its original scope', { timeout: 180000 }, async () => {
  await yardSyncFixture(async ({ first, second, origin, select, requests, errors }) => {
    await first.goto(`${origin}/admin`, { waitUntil: 'domcontentloaded' });
    await first.getByRole('heading', { name: 'Administrator access required', exact: true }).waitFor();
    await first.evaluate(() => { window.__yardAdminDocument = 'retained'; });
    await select(second, yardB);
    await second.getByTestId('button-yard-menu').filter({ hasText: 'B workspace exact' }).waitFor();
    assert.equal(await first.evaluate(() => window.__yardAdminDocument), 'retained',
      'an account-scoped admin document is not reloaded by a regular Yard change');
    assert.equal(new URL(first.url()).pathname, '/admin');
    await first.getByTestId('link-return-yard').click();
    for (const page of [first, second]) {
      await page.getByTestId('button-yard-menu').filter({ hasText: 'B workspace exact' }).waitFor();
      await page.getByText('B saved count', { exact: true }).waitFor();
    }
    assert.ok(requests.filter(r => r.pathname === '/api/yard/sessions' && r.scope === yardB).length >= 2,
      'both tabs fetch new scoped data, not the old cache');
    await select(second, yardA);
    await first.getByTestId('button-yard-menu').filter({ hasText: 'A workspace exact' }).waitFor();
    await second.getByTestId('button-yard-menu').filter({ hasText: 'A workspace exact' }).waitFor();
    await first.goto(`${origin}/catalog`);
    await first.getByTestId('button-add-item').click();
    await first.getByTestId('input-item-vendor').fill('Unsaved vendor');
    await first.getByTestId('input-item-sku').fill('UNSAVED');
    await first.getByTestId('input-item-description').fill('Retain this catalog draft');
    await first.getByTestId('select-item-length').selectOption('20');
    await select(second, yardB);
    await first.getByRole('dialog', { name: 'Yard selection changed', exact: true }).waitFor();
    assert.equal(await first.getByTestId('button-yard-menu').innerText(), 'A workspace exact');
    await first.keyboard.press('Escape');
    await first.getByRole('dialog', { name: 'Yard selection changed', exact: true }).waitFor({ state: 'detached' });
    assert.equal(await first.getByTestId('input-item-vendor').inputValue(), 'Unsaved vendor',
      'Escape keeps the Yard without closing the catalog editor underneath');
    await select(second, yardA);
    await second.getByTestId('button-yard-menu').filter({ hasText: 'A workspace exact' }).waitFor();
    await select(second, yardB);
    await first.getByRole('dialog', { name: 'Yard selection changed', exact: true }).waitFor();
    await first.getByTestId('button-review-yard').click();
    assert.equal(await first.getByTestId('input-item-vendor').inputValue(), 'Unsaved vendor');
    const writeCount = requests.filter(r => r.method !== 'GET').length;
    await first.getByTestId('button-save-item').click();
    await first.getByRole('alert').waitFor();
    assert.equal(requests.filter(r => r.method !== 'GET').length, writeCount, 'review blocks outgoing writes');
    await first.getByTestId('button-keep-yard').click();
    await first.getByTestId('button-save-item').click();
    await first.getByRole('dialog', { name: 'Add catalog item', exact: true }).waitFor({ state: 'detached' });
    const writes = requests.filter(r => r.method !== 'GET');
    assert.equal(writes.length, 1);
    assert.equal(writes[0].scope, yardA, 'kept draft saves only under its displayed Yard');
    assert.equal(writes[0].data.vendor, 'Unsaved vendor');
    assert.equal(await second.getByTestId('button-yard-menu').innerText(), 'B workspace exact',
      'keeping one tab does not force other tabs back');
    await first.reload();
    await first.getByTestId('button-yard-menu').filter({ hasText: 'A workspace exact' }).waitFor();
    await select(second, null);
    await first.getByTestId('button-yard-menu').filter({ hasText: 'Company Yard' }).waitFor();
    assert.equal(await first.evaluate(() => sessionStorage.getItem('pipeyard.tabWorkspaceId')), 'null');
    assert.deepEqual(errors, []);
  }, { withSecondTab: true });
});

const root = fileURLToPath(new URL('../', import.meta.url));
const clerkFixture = fileURLToPath(new URL('./fixtures/mobile-clerk.tsx', import.meta.url));
const sharedId = '11111111-1111-4111-8111-111111111111';
const createdId = '22222222-2222-4222-8222-222222222222';
const joinedId = '33333333-3333-4333-8333-333333333333';
const session = { id: 'saved-session', title: 'Seeded count', countDate: '2026-01-01',
  status: 'in_progress', countMethod: 'primary_only', totalPieces: 7, totalLinearFeet: 140,
  countedItemCount: 1, catalogItemCount: 1, createdAt: '2026-01-01', updatedAt: '2026-01-01' };

test('combined Yard menu preserves identity through create, rename, errors and reload', { timeout: 180000 }, async t => {
  const oldPort = process.env.PORT, oldBase = process.env.BASE_PATH;
  process.env.PORT = '5001'; process.env.BASE_PATH = '/';
  const cacheDir = await mkdtemp(path.join(tmpdir(), 'yard-switcher-vite-'));
  let vite, browser;
  const server = createHttpServer(async (req, res) => {
    if (req.headers.accept?.includes('text/html')) {
      res.setHeader('Content-Type', 'text/html');
      res.end(await vite.transformIndexHtml(req.url, '<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><div id="root"></div><script type="module" src="/tests/fixtures/mobile-entry.tsx"></script></body></html>'));
    } else vite.middlewares(req, res);
  });
  const errors = [], mutations = [], inventoryRequests = [];
  const names = new Map();
  let fixtureActor = 'crew-one';
  let sharedName = 'Crew workspace name', role = 'owner', createFails = false, renameFails = false, releaseRename;
  let deferRename = false, deferList = false, listFails = false, releaseList;
  const shared = () => ({ id: sharedId, name: sharedName, role, memberCount: 2, createdAt: '2026-01-01' });
  let created, joined;
  try {
    vite = await createServer({
      root, cacheDir, configFile: `${root}vite.config.ts`, logLevel: 'error',
      resolve: { alias: [{ find: /^@clerk\/react(?:\/internal)?$/, replacement: clerkFixture }, { find: '@', replacement: `${root}src` }] },
      server: { middlewareMode: { server }, hmr: { server } },
      optimizeDeps: { entries: [`${root}tests/fixtures/mobile-entry.tsx`] }, appType: 'custom',
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const origin = `http://127.0.0.1:${server.address().port}`;
    const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ||
      (existsSync('/repl/tools/bin/chromium') ? '/repl/tools/bin/chromium' : undefined);
    browser = await chromium.launch({ executablePath, headless: true, args: ['--no-sandbox'] });
    const context = await browser.newContext({ viewport: { width: 360, height: 480 }, isMobile: true, hasTouch: true });
    await context.addInitScript(() => {
      localStorage.setItem('layout.signedIn', 'yes');
      if (!localStorage.getItem('layout.userId')) localStorage.setItem('layout.userId', 'crew-one');
      const trace = window.__yardTrace = [];
      const targetName = element => element instanceof Element
        ? `${element.tagName}:${element.getAttribute('data-testid') ?? element.getAttribute('role') ?? element.id}`
        : '';
      const record = (type, extra = {}) => {
        trace.push({
          type, time: Math.round(performance.now()), ...extra,
          expanded: document.querySelector('[data-testid="button-yard-menu"]')?.getAttribute('aria-expanded'),
          menuState: document.querySelector('[data-testid="menu-yards"]')?.getAttribute('data-state'),
          renamePresent: !!document.querySelector('[data-testid="button-rename-yard"]'),
          dialog: document.querySelector('[role="dialog"] h2')?.textContent,
          focus: targetName(document.activeElement),
        });
        if (trace.length > 180) trace.shift();
      };
      for (const type of ['pointerdown', 'pointerup', 'click', 'focusin', 'focusout', 'keydown']) {
        document.addEventListener(type, event => record(type, {
          target: targetName(event.target), pointer: event.pointerType, key: event.key,
          x: event.clientX, y: event.clientY,
        }), true);
      }
      let lastState;
      new MutationObserver(() => {
        const state = JSON.stringify([
          document.querySelector('[data-testid="button-yard-menu"]')?.getAttribute('aria-expanded'),
          document.querySelector('[data-testid="menu-yards"]')?.getAttribute('data-state'),
          document.querySelector('[role="dialog"] h2')?.textContent,
        ]);
        if (state !== lastState) { lastState = state; record('render'); }
      }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-expanded', 'data-state'] });
    });
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/api/**', async route => {
      const req = route.request(), pathname = new URL(req.url()).pathname, method = req.method();
      const actor = fixtureActor;
      const data = req.postDataJSON();
      try {
        if (method !== 'GET') {
          mutations.push({ pathname, method, data });
          if (pathname === '/api/yard/personal-name' || (pathname === `/api/yard/workspaces/${sharedId}` && method === 'PATCH')) {
            if (deferRename) await new Promise(resolve => { releaseRename = resolve; });
            if (renameFails) return await route.fulfill({ status: 503, json: { error: 'Yard name unavailable' } });
            const name = data.name.trim();
            if (pathname.endsWith('personal-name')) names.set(actor, name); else sharedName = name;
            return await route.fulfill({ json: { name } });
          }
          if (pathname === '/api/yard/workspaces' && method === 'POST') {
            if (createFails) return await route.fulfill({ status: 503, json: { error: 'Yard creation unavailable' } });
            created = { id: createdId, name: data.name, role: 'owner', memberCount: 1, createdAt: '2026-01-01' };
            return await route.fulfill({ status: 201, json: created });
          }
          if (pathname === '/api/yard/workspace-invitations' && method === 'POST') {
            joined = { id: joinedId, name: 'Invited workspace name', role: 'member', memberCount: 2, createdAt: '2026-01-01' };
            return await route.fulfill({ json: joined });
          }
          throw new Error(`Unexpected mutation ${method} ${pathname}`);
        }
        let result;
        if (pathname === '/api/yard/maps') result = { sources: [] };
        else if (pathname === '/api/yard/me') result = { role: 'user' };
        else if (pathname === '/api/yard/personal-name') result = { name: names.get(actor) ?? 'Company Yard' };
        else if (pathname === '/api/yard/personal-settings') result = { defaultCountMethod: null };
        else if (pathname === '/api/yard/workspaces') {
          if (deferList) await new Promise(resolve => { releaseList = resolve; });
          if (listFails) return await route.fulfill({ status: 503, json: { error: 'Yards unavailable' } });
          result = [shared(), ...(created ? [created] : []), ...(joined ? [joined] : [])];
        }
        else if (pathname === '/api/yard/workspace-invitations') result = joined ? [] : [{ id: 'pending-invite', workspaceName: 'Invited workspace name', role: 'member' }];
        else if (pathname.endsWith('/members')) result = [{ userId: actor, role }];
        else if (pathname.endsWith('/invitations')) result = [];
        else if (pathname.endsWith('/private-copy')) result = { imported: false, items: 1, sessions: 1, countLines: 1, photos: 0 };
        else if (pathname === '/api/yard/sessions') {
          inventoryRequests.push(req.headers()['x-workspace-id'] ?? null);
          result = [{ ...session, title: req.headers()['x-workspace-id'] ? 'Shared count' : 'Personal count' }];
        } else if (pathname === '/api/yard/summary') result = { catalogItemCount: 1, activeSessionCount: 1, totalPieces: 7 };
        else throw new Error(`Unexpected GET ${pathname}`);
        await route.fulfill({ json: result });
      } catch (error) {
        errors.push(error.message);
        await route.fulfill({ status: 500, json: { error: error.message } });
      }
    });
    const id = value => page.getByTestId(value);
    const activeId = () => page.evaluate(() => localStorage.getItem('pipeyard.activeWorkspaceId'));
    const menu = async () => {
      if (await id('button-yard-menu').getAttribute('aria-expanded') !== 'true') await id('button-yard-menu').tap();
      try { await id('menu-yards').waitFor(); }
      catch (error) {
        console.error('Yard menu failure state:', JSON.stringify(await page.evaluate(() => ({
          expanded: document.querySelector('[data-testid="button-yard-menu"]')?.getAttribute('aria-expanded'),
          menu: document.querySelector('[data-testid="menu-yards"]')?.outerHTML,
          focus: document.activeElement?.getAttribute('data-testid') ?? document.activeElement?.tagName,
          bodyPointerEvents: getComputedStyle(document.body).pointerEvents,
          dialogs: document.querySelectorAll('[role="dialog"]').length,
          trace: window.__yardTrace?.slice(-80),
        })), null, 2));
        throw error;
      }
    };
    const rename = async () => {
      await menu();
      try {
        await id('button-rename-yard').click(); await id('input-rename-yard').waitFor();
        await page.waitForFunction(() => document.activeElement?.getAttribute('data-testid') === 'input-rename-yard');
      }
      catch (error) {
        console.error('Yard rename handoff trace:', JSON.stringify(await page.evaluate(() => ({
          activeId: localStorage.getItem('pipeyard.activeWorkspaceId'),
          trigger: document.querySelector('[data-testid="button-yard-menu"]')?.outerHTML,
          menu: document.querySelector('[data-testid="menu-yards"]')?.outerHTML,
          dialog: document.querySelector('[role="dialog"]')?.textContent,
          trace: window.__yardTrace?.slice(-80),
        })), null, 2));
        throw error;
      }
    };
    const cancel = async () => {
      await page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).click();
      await page.getByRole('dialog').waitFor({ state: 'detached' });
      await page.waitForFunction(() => document.activeElement?.getAttribute('data-testid') === 'button-yard-menu');
    };
    const loaded = () => id('link-session-saved-session').waitFor();
    const poll = async assertion => {
      for (let i = 0; i < 100; i++) {
        if (assertion()) return;
        await new Promise(resolve => setTimeout(resolve, 25));
      }
      assert.ok(assertion(), 'fixture request should arrive');
    };
    await page.goto(`${origin}/sessions`);
    await loaded();

    await t.test('Company Yard default, selected semantics, settings/create/cancel preserve active identity', async () => {
      assert.equal(await id('button-yard-menu').count(), 1);
      assert.equal(await id('button-manage-workspaces').count(), 0);
      assert.equal(await id('button-yard-menu').innerText(), 'Company Yard');
      await menu();
      assert.equal(await id('yard-choice-personal').getAttribute('aria-checked'), 'true');
      await id('button-yard-settings').click();
      await page.getByRole('dialog', { name: 'Yard settings' }).waitFor();
      assert.match(await page.getByRole('dialog').innerText(), /Invitations for you/);
      assert.doesNotMatch((await page.getByRole('dialog').innerText()).replaceAll('Invited workspace name', ''), /\bworkspaces?\b/i);
      assert.equal(await activeId(), null);
      await cancel();
      await menu(); await id('button-new-yard').click();
      await page.getByRole('dialog', { name: 'Create new Yard' }).waitFor();
      assert.equal(await activeId(), null);
      await id('input-workspace-name').fill('Cancelled Yard');
      await cancel();
      assert.equal(mutations.length, 0);
      await page.getByText('Yard counts', { exact: true }).waitFor();
      assert.equal(await page.getByText('Count workspace', { exact: true }).count(), 0);
    });

    await t.test('rename cancel, pending duplicate protection, failure/retry and account-scoped reload', async () => {
      await rename();
      assert.equal(await id('input-rename-yard').inputValue(), 'Company Yard');
      await id('input-rename-yard').fill('Cancelled name');
      await cancel();
      assert.equal(mutations.length, 0);
      await rename();
      await id('input-rename-yard').fill('  Personal workspace name  ');
      deferRename = true; renameFails = true;
      await id('button-save-yard-name').click();
      await poll(() => !!releaseRename);
      // HTTP interception can run before React commits the pending render.
      // Wait for that observable UI state, not a fixed delay or retrying save.
      await page.waitForFunction(() => document.querySelector('[data-testid="button-save-yard-name"]')?.disabled === true);
      assert.equal(await id('button-save-yard-name').isDisabled(), true);
      assert.equal(await page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).isDisabled(), true);
      await id('button-close-dialog').click();
      assert.equal(await page.getByRole('dialog').count(), 1, 'pending close cannot discard mutation');
      await id('input-rename-yard').press('Enter');
      assert.equal(mutations.length, 1);
      assert.equal(await activeId(), null);
      assert.equal(await id('button-yard-menu').innerText(), 'Company Yard');
      releaseRename();
      await page.getByRole('alert').filter({ hasText: 'Could not rename this Yard' }).waitFor();
      assert.equal(await id('input-rename-yard').inputValue(), '  Personal workspace name  ');
      assert.equal(await id('button-yard-menu').innerText(), 'Company Yard');
      renameFails = false; deferRename = false;
      await id('button-save-yard-name').click();
      await page.getByRole('dialog').waitFor({ state: 'detached' });
      assert.equal(await id('button-yard-menu').innerText(), 'Personal workspace name', 'never rewrite a user-provided name');
      assert.equal(await activeId(), null);
      assert.match(await id('link-session-saved-session').innerText(), /Personal count/);
      await page.reload(); await loaded();
      assert.equal(await id('button-yard-menu').innerText(), 'Personal workspace name');
      fixtureActor = 'crew-two';
      await page.evaluate(() => localStorage.setItem('layout.userId', 'crew-two'));
      await page.reload(); await loaded();
      assert.equal(await id('button-yard-menu').innerText(), 'Company Yard');
      fixtureActor = 'crew-one';
      await page.evaluate(() => localStorage.setItem('layout.userId', 'crew-one'));
      await page.reload(); await loaded();
      assert.equal(await id('button-yard-menu').innerText(), 'Personal workspace name');
    });

    await t.test('real switch isolates cached inventory, owner/admin rename; member has no rename action', async () => {
      await menu(); await id(`yard-choice-${sharedId}`).click();
      await loaded();
      assert.equal(await activeId(), sharedId);
      assert.match(await id('link-session-saved-session').innerText(), /Shared count/);
      assert.ok(inventoryRequests.includes(null) && inventoryRequests.includes(sharedId));
      await menu(); await id('button-yard-settings').click();
      const dialog = page.getByRole('dialog');
      await id('button-copy-private-yard').waitFor();
      await id('input-workspace-member-email').waitFor();
      assert.match(await dialog.innerText(), /Yard members/);
      assert.match(await dialog.innerText(), /Yard invitations/);
      await cancel();
      for (let cycle = 0; cycle < 6; cycle++) {
        await rename();
        assert.equal(await id('input-rename-yard').inputValue(), 'Crew workspace name');
        if (cycle < 5) {
          await cancel();
          await menu(); await id('button-yard-settings').click();
          await id('button-copy-private-yard').waitFor();
          await cancel();
        }
      }
      await id('input-rename-yard').fill('Shared workspace unchanged wording');
      const inventoryBeforeRename = inventoryRequests.length;
      await id('button-save-yard-name').click();
      await page.getByRole('dialog').waitFor({ state: 'detached' });
      assert.equal(await id('button-yard-menu').innerText(), 'Shared workspace unchanged wording');
      assert.equal(inventoryRequests.length, inventoryBeforeRename, 'rename does not reset count cache');
      assert.equal(await activeId(), sharedId);
      await page.reload(); await loaded();
      assert.equal(await id('button-yard-menu').innerText(), 'Shared workspace unchanged wording');
      role = 'member'; await page.reload(); await loaded();
      await menu();
      assert.equal(await id('button-rename-yard').count(), 0);
      await page.keyboard.press('Escape');
      role = 'admin'; await page.reload(); await loaded();
      await menu(); await id('button-rename-yard').waitFor(); await page.keyboard.press('Escape');
      await id('menu-yards').waitFor({ state: 'hidden' });
    });

    await t.test('failed/cancelled creation retains shared Yard, success selects only the returned ID', async () => {
      createFails = true;
      await menu(); await id('button-new-yard').click();
      await id('input-workspace-name').fill('New shared Yard');
      await id('button-create-workspace').click();
      await page.getByRole('alert').filter({ hasText: 'Could not create' }).waitFor();
      assert.equal(await activeId(), sharedId);
      assert.equal(await id('input-workspace-name').inputValue(), 'New shared Yard');
      await cancel();
      assert.equal(await activeId(), sharedId);
      createFails = false;
      await menu(); await id('button-new-yard').click();
      await id('button-create-workspace').click();
      await page.waitForFunction(id => localStorage.getItem('pipeyard.activeWorkspaceId') === id, createdId);
      await loaded();
      assert.equal(await activeId(), createdId);
      await page.getByRole('button', { name: 'Yard: New shared Yard', exact: true }).waitFor();
    });

    await t.test('invitation deep links still open settings without switching inventory', async () => {
      await page.goto(`${origin}/sessions?workspaceInvitation=pending-invite`);
      await page.getByRole('dialog', { name: 'Yard settings' }).waitFor();
      assert.equal(await activeId(), createdId);
      assert.equal(new URL(page.url()).search, '');
      await id('button-accept-invitation-pending-invite').click();
      await page.waitForFunction(id => localStorage.getItem('pipeyard.activeWorkspaceId') === id, joinedId);
      await loaded();
      await page.getByRole('button', { name: 'Yard: Invited workspace name', exact: true }).waitFor();
      assert.equal(await activeId(), joinedId, 'newly joined Yard activates even though the initiating render had no choice for it');
    });
    await t.test('reloaded shared Yard stays explicitly shared while its name loads or fails', async () => {
      deferList = true; listFails = true;
      const beforeRequests = inventoryRequests.length;
      await page.reload(); await loaded();
      await poll(() => !!releaseList);
      await page.getByRole('button', { name: 'Yard: Shared Yard · loading name…', exact: true }).waitFor();
      assert.equal(await activeId(), joinedId);
      assert.match(await id('link-session-saved-session').innerText(), /Shared count/);
      await menu();
      assert.equal(await id(`yard-choice-${joinedId}`).getAttribute('aria-checked'), 'true');
      assert.equal(await id('yard-choice-personal').getAttribute('aria-checked'), 'false');
      assert.equal(await id('button-rename-yard').count(), 0);
      deferList = false; releaseList();
      await page.getByRole('button', { name: 'Yard: Shared Yard · name unavailable', exact: true }).waitFor();
      assert.equal(await activeId(), joinedId);
      assert.equal(await id(`yard-choice-${joinedId}`).getAttribute('aria-checked'), 'true');
      assert.ok(inventoryRequests.length > beforeRequests);
      assert.ok(inventoryRequests.slice(beforeRequests).every(id => id === joinedId));
      assert.doesNotMatch(await id('button-yard-menu').innerText(), /Company Yard|Personal workspace name/);
      listFails = false;
      await id('button-retry-yards').click();
      await page.getByRole('button', { name: 'Yard: Invited workspace name', exact: true }).waitFor();
      assert.equal(await activeId(), joinedId);
    });
    assert.deepEqual(errors, []);
    await context.close();
  } finally {
    releaseRename?.();
    releaseList?.();
    await browser?.close();
    await vite?.close();
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    await rm(cacheDir, { recursive: true, force: true });
    if (oldPort === undefined) delete process.env.PORT; else process.env.PORT = oldPort;
    if (oldBase === undefined) delete process.env.BASE_PATH; else process.env.BASE_PATH = oldBase;
  }
});
