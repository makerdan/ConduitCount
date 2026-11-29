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
import { expandedCatalogView } from './fixtures/catalog-view.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const clerkFixture = fileURLToPath(new URL('./fixtures/mobile-clerk.tsx', import.meta.url));
const longText = 'North-yard-'.repeat(8);
const item = {
  id: 'mobile-item', vendor: 'Conduit vendor', sku: 'SKU-'.repeat(24),
  description: longText,
  expandedDescription: 'Reference description, including first note. Supplier-footage conversion note.',
  unitLength: 20, liftSizes: [50, 100, 140], idNotes: longText, images: [],
  createdAt: '2026-01-01', updatedAt: '2026-01-01',
};
const itemWithoutExpandedDescription = {
  ...item,
  id: 'mobile-item-no-description',
  vendor: 'Plain vendor',
  sku: 'PLAIN-1',
  description: 'Description without more details',
  expandedDescription: '',
};
const session = {
  id: 'mobile-session', title: longText, countDate: '2026-01-01',
  status: 'in_progress', countMethod: 'primary_only', currentLocationId: 'primary',
  totalPieces: 0, totalLinearFeet: 0, countedItemCount: 0, catalogItemCount: 1,
  createdAt: '2026-01-01', updatedAt: '2026-01-01', lines: [],
  locations: [{ id: 'primary', kind: 'primary', name: 'Primary location', sortOrder: 0 }],
};
const account = { userId: 'layout-account', name: longText, email: `${'customer'.repeat(10)}@example.test` };
const workspace = { id: 'layout-workspace', name: longText, role: 'owner', memberCount: 2 };
let currentAccessRole = 'admin';
let analyticsFailuresRemaining = 0;
const analyticsRequests = [];

function analyticsData(days) {
  const through = new Date('2026-03-02T00:00:00.000Z');
  const from = new Date(through);
  from.setUTCDate(from.getUTCDate() - days + 1);
  const hasActivity = days !== 7;
  const totals = hasActivity
    ? { workspacesCreated: 12, invitationsCreated: 27, catalogItemsCreated: 86, countSessionsCreated: 143 }
    : { workspacesCreated: 0, invitationsCreated: 0, catalogItemsCreated: 0, countSessionsCreated: 0 };
  const daily = Array.from({ length: days }, (_, index) => {
    const date = new Date(from);
    date.setUTCDate(date.getUTCDate() + index);
    const dateText = date.toISOString().slice(0, 10);
    const isActivityDay = hasActivity && dateText === '2026-03-01';
    return {
      date: dateText,
      workspacesCreated: isActivityDay ? totals.workspacesCreated : 0,
      invitationsCreated: isActivityDay ? totals.invitationsCreated : 0,
      catalogItemsCreated: isActivityDay ? totals.catalogItemsCreated : 0,
      countSessionsCreated: isActivityDay ? totals.countSessionsCreated : 0,
    };
  });
  return {
    days,
    fromDate: from.toISOString().slice(0, 10),
    throughDate: through.toISOString().slice(0, 10),
    totals,
    daily,
  };
}

// Strict fixtures at the HTTP boundary: unexpected requests fail the suite.
function responseFor(url) {
  const path = new URL(url).pathname;
  if (path === '/api/yard/catalog-group-preferences') return expandedCatalogView;
  if (path === '/api/yard/maps') return { sources: [] };
  if (path === '/api/yard/me') return { role: currentAccessRole, userId: 'layout-admin' };
  if (path === '/api/yard/personal-name') return { name: 'Company Yard' };
  if (path === '/api/yard/personal-settings') return { defaultCountMethod: null };
  if (path === '/api/yard/catalog-layout') {
    return { revision: 0, layout: { groups: [], assignments: [], groupOrderMode: 'default', groupOrder: [], itemOrders: [] } };
  }
  if (path === '/api/yard/admin/analytics') {
    return analyticsData(Number(new URL(url).searchParams.get('days') || 30));
  }
  if (path === '/api/yard/admin/users') return [account];
  if (path === '/api/yard/admin/account-lifecycle') return { accounts: [{ ...account, status: 'pending', version: 1, protectedAdministrator: false }], nextOffset: null };
  if (path === '/api/yard/admin/account-lifecycle/layout-account') return { account: { ...account, status: 'pending', version: 1, protectedAdministrator: false }, history: [], historyLimited: false };
  if (path === '/api/yard/admin/users/layout-account') return account;
  if (path === '/api/yard/items') return [item, itemWithoutExpandedDescription];
  if (path === '/api/yard/items/supplied') return [];
  if (path === '/api/yard/sessions') return [session, { ...session, id: 'completed', status: 'completed' }];
  if (path === '/api/yard/sessions/mobile-session/photo-sets') return [];
  if (path === '/api/yard/sessions/mobile-session') return session;
  if (path === '/api/yard/summary') return { catalogItemCount: 1, activeSessionCount: 1, totalPieces: 0 };
  if (path === '/api/yard/workspaces') return [workspace];
  if (path === '/api/yard/workspaces/layout-workspace/members') return [{ userId: longText, role: 'owner' }];
  if (path === '/api/yard/workspaces/layout-workspace/invitations') return [{ id: 'invite', email: account.email, role: 'member', status: 'pending' }];
  if (path === '/api/yard/workspace-invitations') return [];
  if (path === '/api/yard/workspaces/layout-workspace/private-copy') return { imported: false, items: 1, sessions: 1, countLines: 0, photos: 0 };
  throw new Error(`Unexpected layout fixture request: ${path}`);
}

async function noPageOverflow(page) {
  const size = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    width: document.documentElement.scrollWidth,
    body: document.body.scrollWidth,
  }));
  assert.ok(size.width <= size.viewport && size.body <= size.viewport,
    `${page.url()}: horizontal overflow ${JSON.stringify(size)}`);
}

async function reachable(page, locator, { touch = false } = {}) {
  await locator.waitFor({ state: 'visible' });
  await locator.scrollIntoViewIfNeeded();
  const result = await locator.evaluate(element => {
    const r = element.getBoundingClientRect();
    const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    let clipped = false;
    for (let p = element.parentElement; p; p = p.parentElement) {
      const style = getComputedStyle(p);
      if (/(auto|scroll|hidden|clip)/.test(style.overflowY + style.overflowX)) {
        const b = p.getBoundingClientRect();
        if (r.bottom > b.bottom + 1 || r.top < b.top - 1 || r.left < b.left - 1 || r.right > b.right + 1) clipped = true;
      }
    }
    return {
      left: r.left, right: r.right, top: r.top, bottom: r.bottom,
      height: r.height, viewportWidth: innerWidth, viewportHeight: innerHeight,
      hit: !!hit && (element === hit || element.contains(hit)), clipped,
      disabled: element.matches(':disabled'),
      hitElement: hit?.outerHTML.slice(0, 200),
    };
  });
  assert.ok(result.left >= -1 && result.right <= result.viewportWidth + 1 &&
    result.top >= -1 && result.bottom <= result.viewportHeight + 1 &&
    (result.hit || result.disabled) && !result.clipped, `Unreachable ${await locator.getAttribute('data-testid')}: ${JSON.stringify(result)}`);
  if (touch) assert.ok(result.height >= 44, `Touch target too short: ${JSON.stringify(result)}`);
}

async function assertOrientationStorageFailure(browser, origin, {
  operation, userId,
}) {
  const keyPrefix = 'pipeyard.help.orientation.v2026-10-24.1:';
  const orientationKey = `${keyPrefix}${userId}`;
  const context = await browser.newContext({
    viewport: { width: 390, height: 850 },
    isMobile: true,
    hasTouch: true,
  });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await context.addInitScript(({ identity, blockedOperation, prefix }) => {
      localStorage.setItem('layout.signedIn', 'yes');
      localStorage.setItem('layout.userId', identity);
      localStorage.setItem('pipeyard.activeWorkspaceId', 'layout-workspace');

      const local = window.localStorage;
      const original = Storage.prototype[blockedOperation];
      Object.defineProperty(Storage.prototype, blockedOperation, {
        configurable: true,
        value(key, ...values) {
          if (this === local && typeof key === 'string' && key.startsWith(prefix)) {
            window.__orientationStorageFailures ??= [];
            window.__orientationStorageFailures.push({ operation: blockedOperation, key });
            throw new DOMException('Orientation storage blocked by test', 'SecurityError');
          }
          return Reflect.apply(original, this, [key, ...values]);
        },
      });
    }, {
      identity: userId,
      blockedOperation: operation,
      prefix: keyPrefix,
    });
    await page.route('**/api/**', async route => {
      try {
        assert.equal(route.request().method(), 'GET', 'Orientation storage test must not write data');
        await route.fulfill({ json: responseFor(route.request().url()) });
      } catch (error) {
        errors.push(error.message);
        await route.fulfill({ status: 500, json: { error: error.message } });
      }
    });

    const id = value => page.getByTestId(value);
    await page.goto(`${origin}/sessions`, { waitUntil: 'domcontentloaded' });
    await page.locator('h1').first().waitFor();
    await id('link-session-mobile-session').waitFor();
    await id('card-help-orientation').waitFor();
    await reachable(page, id('link-orientation-help'), { touch: true });
    assert.equal(await id('link-orientation-help').getAttribute('href'), '/help');

    if (operation === 'getItem') {
      assert.ok(
        await page.evaluate(key => window.__orientationStorageFailures?.some(
          failure => failure.operation === 'getItem' && failure.key === key,
        ), orientationKey),
        'the orientation read failure is scoped to this signed-in identity',
      );
      await id('link-orientation-help').click();
      await page.getByRole('heading', { name: 'Help & Workflow' }).waitFor();
      await id('button-open-navigation').click();
      const visibleHelpLink = page.locator('[data-testid="nav-help"]:visible');
      await reachable(page, visibleHelpLink, { touch: true });
      assert.equal(await visibleHelpLink.getAttribute('href'), '/help');
      await visibleHelpLink.click();
      await id('help-topic-catalog-search').waitFor();
      await id('card-help-orientation').waitFor();
    } else {
      assert.equal(operation, 'setItem');
      await id('button-complete-orientation').click();
      await id('card-help-orientation').waitFor();
      assert.equal(
        await page.evaluate(key => localStorage.getItem(key), orientationKey),
        null,
        'a rejected write does not store false completion',
      );
      assert.ok(
        await page.evaluate(key => window.__orientationStorageFailures?.some(
          failure => failure.operation === 'setItem' && failure.key === key,
        ), orientationKey),
        'the orientation write failure is scoped to this signed-in identity',
      );
      await page.reload({ waitUntil: 'domcontentloaded' });
      await id('card-help-orientation').waitFor();
      await reachable(page, id('link-orientation-help'), { touch: true });
      assert.equal(
        await page.evaluate(key => localStorage.getItem(key), orientationKey),
        null,
        'reload still has no saved completion after the rejected write',
      );
    }

    assert.deepEqual(errors, [], 'blocked orientation storage does not crash the signed-in shell');
  } finally {
    await context.close();
  }
}

test('mobile pages and overlays fit narrow/short viewports', { timeout: 240_000 }, async t => {
  // Ephemeral loopback listener owned and closed by this test, never a
  // replacement for a managed development workflow.
  const oldPort = process.env.PORT, oldBase = process.env.BASE_PATH;
  const cacheDir = await mkdtemp(path.join(tmpdir(), 'pipeyard-mobile-vite-'));
  process.env.PORT = '5001';
  process.env.BASE_PATH = '/';
  let vite;
  const server = createHttpServer(async (req, res) => {
    if (!req.url?.startsWith('/api/') && req.headers.accept?.includes('text/html')) {
      res.setHeader('Content-Type', 'text/html');
      res.end(await vite.transformIndexHtml(req.url, '<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><div id="root"></div><script type="module" src="/tests/fixtures/mobile-entry.tsx"></script></body></html>'));
    } else vite.middlewares(req, res);
  });
  vite = await createServer({
    root, cacheDir, configFile: `${root}vite.config.ts`, logLevel: 'error',
    resolve: { alias: [
      { find: /^@clerk\/react(?:\/internal)?$/, replacement: clerkFixture },
      { find: '@', replacement: `${root}src` },
    ] },
    // Attach Vite's dev-client socket to the same owned ephemeral listener.
    // Disabling WS alone leaves the injected dev client throwing connection
    // errors; a separate default HMR port would collide with other SSR tests.
    server: { middlewareMode: { server }, hmr: { server } },
    optimizeDeps: { entries: [`${root}tests/fixtures/mobile-entry.tsx`] },
    appType: 'custom',
  });
  let browser;
  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const origin = `http://127.0.0.1:${server.address().port}`;
    const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ||
      (existsSync('/repl/tools/bin/chromium') ? '/repl/tools/bin/chromium' : undefined);
    browser = await chromium.launch({ executablePath, headless: true, args: ['--no-sandbox'] });
    for (const width of [320, 360, 390]) {
      currentAccessRole = 'admin';
      analyticsFailuresRemaining = 0;
      analyticsRequests.length = 0;
      await t.test(`${width}px × 480px (and 320px short overlays)`, async () => {
        const context = await browser.newContext({ viewport: { width, height: 480 }, isMobile: true, hasTouch: true });
        const page = await context.newPage();
        page.setDefaultTimeout(10_000);
        const errors = [];
        page.on('pageerror', error => errors.push(error.message));
        await page.route('**/api/**', async route => {
          try {
            assert.equal(route.request().method(), 'GET', 'Layout test must not write data');
            const pathname = new URL(route.request().url()).pathname;
            if (pathname === '/api/yard/admin/analytics') {
              analyticsRequests.push(route.request().url());
              if (analyticsFailuresRemaining > 0) {
                analyticsFailuresRemaining -= 1;
                await route.fulfill({ status: 503, json: { message: 'Unavailable' } });
                return;
              }
            }
            await route.fulfill({ json: responseFor(route.request().url()) });
          } catch (error) { errors.push(error.message); await route.fulfill({ status: 500, json: { error: error.message } }); }
        });
        const id = value => page.getByTestId(value);
        const go = async path => { await page.goto(`${origin}${path}`); await page.locator('h1').first().waitFor(); };
        const click = async locator => { await reachable(page, locator); await locator.click(); };
        const dialogChecks = async save => {
          await page.getByRole('dialog').waitFor();
          await noPageOverflow(page);
          if (save) await reachable(page, id(save), { touch: true });
          const cancel = page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true });
          if (await cancel.count()) await reachable(page, cancel, { touch: true });
          await click(id('button-close-dialog'));
        };
        try {
          await go('/');
          assert.equal(await page.locator('h1').innerText(), 'Every Length.\nEvery Count.\nAccounted For.');
          await noPageOverflow(page);
          await reachable(page, id('link-sign-in'), { touch: true });
          await reachable(page, id('link-start-counting'), { touch: true });
          for (const path of ['/sign-in', '/sign-up']) {
            await go(path);
            await reachable(page, id('auth-probe-submit'), { touch: true });
            await noPageOverflow(page);
          }
          for (const [path, title] of [
            ['/maps-terms', 'Google Maps Terms'], ['/maps-privacy', 'Yard Map Privacy'],
            ['/unrecognized-page', '404 Page Not Found'],
          ]) {
            await go(path);
            await page.getByRole('heading', { level: 1, name: title, exact: true }).waitFor();
          }
          await page.evaluate(() => {
            localStorage.setItem('layout.signedIn', 'yes');
            localStorage.setItem('layout.userId', 'crew-one');
            localStorage.setItem('pipeyard.activeWorkspaceId', 'layout-workspace');
          });
          await go('/sessions');
          await page.getByRole('heading', { level: 1, name: 'Count Sessions', exact: true }).waitFor();
          await id('link-session-mobile-session').waitFor();
          assert.ok((await id('link-session-mobile-session').textContent()).includes(session.title));
          await noPageOverflow(page);
          await reachable(page, id('button-new-session'), { touch: true });
          await click(id('button-new-session'));
          await dialogChecks('button-create-session');
          assert.equal(await id('button-yard-menu').count(), 1);
          assert.equal(await id('button-manage-workspaces').count(), 0);
          await page.setViewportSize({ width, height: 320 });
          await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
          await click(id('button-yard-menu'));
          assert.equal(await id('yard-choice-layout-workspace').getAttribute('aria-checked'), 'true');
          assert.equal(await id('yard-choice-personal').getAttribute('aria-checked'), 'false');
          await noPageOverflow(page);
          for (const action of ['button-new-yard', 'button-rename-yard', 'button-yard-settings']) {
            await reachable(page, id(action), { touch: true });
          }
          await click(id('button-rename-yard'));
          await id('input-rename-yard').fill('workspace '.repeat(12));
          await noPageOverflow(page);
          await reachable(page, id('button-save-yard-name'), { touch: true });
          await click(page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }));
          await click(id('button-yard-menu'));
          await click(id('button-yard-settings'));
          await id('input-workspace-name').fill('Layout test yard');
          await dialogChecks('button-create-workspace');
          await page.setViewportSize({ width, height: 320 });
          await click(id('button-open-navigation'));
          const drawer = page.getByRole('complementary', { name: 'Mobile Navigation' });
          assert.deepEqual(await drawer.locator('nav').getByRole('link').allTextContents(), [
            'Count Sessions', 'Item Catalog', 'Help & Workflow', 'Personal Settings', 'Admin Workbench',
          ]);
          assert.equal(await id('button-mobile-sign-out').textContent(), 'Sign Out');
          await reachable(page, id('button-mobile-sign-out'), { touch: true });
          await noPageOverflow(page);
          await click(page.getByRole('button', { name: 'Close Navigation', exact: true }));

          await go('/catalog');
          await id('card-item-mobile-item').waitFor();
          await noPageOverflow(page);
          const descriptionButton = id('button-item-description-mobile-item');
          const detailsList = id('catalog-expanded-description-mobile-item');
          assert.equal(await descriptionButton.getAttribute('aria-expanded'), 'false');
          assert.equal(await detailsList.isVisible(), false, 'expanded details start collapsed');
          await reachable(page, descriptionButton, { touch: true });
          await click(descriptionButton);
          assert.equal(await descriptionButton.getAttribute('aria-expanded'), 'true');
          await detailsList.waitFor({ state: 'visible' });
          assert.deepEqual(await detailsList.locator('li').allTextContents(), [
            'Reference description, including first note.',
            'Supplier-footage conversion note.',
          ]);
          const detailsId = await descriptionButton.getAttribute('aria-controls');
          assert.equal(await detailsList.getAttribute('id'), detailsId);
          await descriptionButton.press('Enter');
          assert.equal(await descriptionButton.getAttribute('aria-expanded'), 'false',
            'Enter hides the expanded details');
          assert.equal(await detailsList.isVisible(), false);
          await descriptionButton.press('Space');
          assert.equal(await descriptionButton.getAttribute('aria-expanded'), 'true',
            'Space reveals the same details');
          await descriptionButton.click();
          assert.equal(await descriptionButton.getAttribute('aria-expanded'), 'false',
            'a second activation hides the details');
          assert.equal(await id('card-item-mobile-item').getByRole('dialog').count(), 0,
            'description activation does not open edit or delete');

          const plainCard = id('card-item-mobile-item-no-description');
          await plainCard.waitFor();
          await plainCard.getByRole('heading', { name: 'Description without more details' }).waitFor();
          assert.equal(await id('button-item-description-mobile-item-no-description').count(), 0);
          assert.equal(await id('catalog-expanded-description-mobile-item-no-description').count(), 0);

          await click(id('button-edit-item-mobile-item'));
          await dialogChecks('button-save-item');
          await click(id('button-delete-item-mobile-item'));
          await page.getByRole('dialog', { name: 'Remove this catalog item?' }).waitFor();
          await click(page.getByRole('button', { name: 'Keep item', exact: true }));
          await click(id('button-import-catalog'));
          await page.getByTestId('input-catalog-import-file').setInputFiles({
            name: 'inventory.csv', mimeType: 'text/csv',
            buffer: Buffer.from('vendor,sku,description,unitLength\nConduit,NEW-ITEM,Long conduit,20\n'),
          });
          await page.getByTestId('select-import-map-vendor').waitFor();
          await dialogChecks('button-confirm-catalog-import');

          await go('/sessions/mobile-session');
          await id('button-complete-session').waitFor();
          await noPageOverflow(page);
          await reachable(page, id('link-back-sessions'), { touch: true });
          await reachable(page, id('button-toggle-calculator'), { touch: true });
          await reachable(page, id('button-complete-session'), { touch: true });
          await click(id('button-export-menu'));
          for (const format of ['pdf', 'xlsx', 'ods']) await reachable(page, id(`button-export-${format}`), { touch: true });
          await noPageOverflow(page);
          // This is a full-screen backdrop; its center can be behind the menu.
          await page.getByRole('button', { name: 'Close export menu', exact: true }).click({ position: { x: 4, y: 4 } });
          await click(id('button-toggle-calculator'));
          await reachable(page, id('calculator-key-='), { touch: true });
          await click(id('button-toggle-calculator'));
          await click(id('input-session-item-search'));
          await click(id('option-session-item-mobile-item'));
          await noPageOverflow(page);
          await reachable(page, id('button-save-line-mobile-item'), { touch: true });
          await click(id('button-toggle-photos-mobile-item'));
          await noPageOverflow(page);
          await click(id('button-edit-areas'));
          await dialogChecks('button-save-session-areas');

          await go('/admin');
          await page.getByRole('heading', { name: 'Account decisions.', exact: true }).waitFor();
          await id('input-lifecycle-search').fill('customer');
          await id('button-lifecycle-account-layout-account').waitFor();
          await noPageOverflow(page);
          await click(id('button-lifecycle-account-layout-account'));
          await click(id('button-inspect-account'));
          await id('button-admin-add-item').waitFor();
          await page.getByRole('heading', { name: 'Account Catalog', exact: true }).waitFor();
          assert.deepEqual(await page.getByRole('navigation', { name: 'Admin Navigation', exact: true }).getByRole('link').allTextContents(), [
            'Catalog', 'Count Sessions', 'Choose Account',
          ]);
          await noPageOverflow(page);
          const adminDescriptionButton = id('button-admin-item-description-mobile-item');
          const adminDetails = id('admin-expanded-description-mobile-item');
          assert.equal(await adminDescriptionButton.getAttribute('aria-expanded'), 'false');
          assert.equal(await adminDetails.isVisible(), false, 'admin details start collapsed');
          await adminDescriptionButton.press('Enter');
          assert.equal(await adminDescriptionButton.getAttribute('aria-expanded'), 'true');
          assert.deepEqual(await adminDetails.locator('li').allTextContents(), [
            'Reference description, including first note.',
            'Supplier-footage conversion note.',
          ], 'expanded details retain the account catalog copy without inferred details');
          await adminDescriptionButton.press('Space');
          assert.equal(await adminDescriptionButton.getAttribute('aria-expanded'), 'false',
            'Space hides the admin details');
          assert.equal(await id('button-admin-item-description-mobile-item-no-description').count(), 0,
            'items without expanded details have no disclosure control');
          await click(id('button-admin-edit-item-mobile-item'));
          assert.equal(await id('input-admin-expanded-description').inputValue(), item.expandedDescription,
            'edit remains independently usable and retains the original expanded description');
          await click(id('button-cancel-admin-item'));
          await click(id('button-admin-add-item'));
          await dialogChecks('button-save-admin-item');
          await click(id('button-admin-delete-item-mobile-item'));
          await dialogChecks('button-confirm-delete-admin-item');
          await go('/admin/layout-account/sessions');
          await id('button-admin-new-session').waitFor();
          await noPageOverflow(page);
          await click(id('button-admin-new-session'));
          await dialogChecks('button-create-admin-session');
          await go('/admin/layout-account/sessions/mobile-session');
          await id('button-admin-toggle-session-status').waitFor();
          await noPageOverflow(page);
          await reachable(page, id('button-save-admin-line-primary-mobile-item'), { touch: true });

          if (width === 390) {
            await page.setViewportSize({ width: 390, height: 850 });
            await page.goto(`${origin}/help`, { waitUntil: 'domcontentloaded' });
            await page.getByTestId('card-help-orientation').waitFor();
            assert.equal(
              await id('text-help-revision').innerText(),
              'Help content revision 2026-10-24.1. Feedback and contact are not configured.',
            );
            assert.equal(await id('nav-help').getAttribute('href'), '/help');
            assert.equal(await page.getByRole('button', { name: /send feedback/i }).count(), 0,
              'Help does not offer an unavailable feedback action');
            for (const topic of [
              'help-topic-catalog-search',
              'help-topic-catalog-custom',
              'help-topic-sessions-start-resume',
              'help-topic-areas-numbered',
              'help-topic-totals-saved',
              'help-topic-workspaces',
              'help-topic-export-guidance',
            ]) await id(topic).waitFor();
            assert.match(await id('help-topic-workspaces').innerText(), /Switch Yards/);
            assert.doesNotMatch(await page.locator('body').innerText(), /\bworkspaces?\b/i);
            const search = id('input-help-search');
            assert.equal(await search.getAttribute('aria-label'), 'Search help topics');
            const helpLayout = await page.evaluate(() => ({
              pageWidth: document.documentElement.scrollWidth,
              viewportWidth: window.innerWidth,
              searchHeight: document.querySelector('[data-testid="input-help-search"]').getBoundingClientRect().height,
            }));
            assert.ok(helpLayout.pageWidth <= helpLayout.viewportWidth, 'Help stays within the mobile viewport');
            assert.ok(helpLayout.searchHeight >= 44, 'Help search is touch-sized');
            await search.focus();
            await page.keyboard.type('custom item');
            await id('help-topic-catalog-custom').waitFor();
            assert.equal(await id('help-topic-sessions-start-resume').count(), 0);
            assert.match(await id('status-help-results').innerText(), /2 help topics found/);
            await search.fill('no such guidance');
            await id('empty-help-search').waitFor();
            await id('button-clear-help-search').click();
            await id('help-topic-export-guidance').waitFor();
            await reachable(page, id('button-dismiss-orientation'), { touch: true });
            await id('button-dismiss-orientation').tap();
            await id('card-help-orientation').waitFor({ state: 'detached' });

            await page.evaluate(() => localStorage.setItem('layout.userId', 'crew-two'));
            await page.reload({ waitUntil: 'domcontentloaded' });
            await id('card-help-orientation').waitFor();
            await id('button-complete-orientation').tap();
            await id('card-help-orientation').waitFor({ state: 'detached' });
            await page.evaluate(() => localStorage.setItem('layout.userId', 'crew-one'));
            await page.reload({ waitUntil: 'domcontentloaded' });
            await id('help-topic-catalog-search').waitFor();
            assert.equal(await id('card-help-orientation').count(), 0,
              'the first user completion persists without suppressing orientation for the second');

            await assertOrientationStorageFailure(browser, origin, {
              operation: 'getItem',
              userId: 'orientation-read-blocked',
            });
            await assertOrientationStorageFailure(browser, origin, {
              operation: 'setItem',
              userId: 'orientation-write-blocked',
            });

            currentAccessRole = 'admin';
            analyticsFailuresRemaining = 2;
            await page.goto(`${origin}/admin/analytics`, { waitUntil: 'domcontentloaded' });
            await id('status-analytics-error').waitFor();
            await id('button-retry-analytics').click();
            await id('metric-analytics-countSessionsCreated').waitFor();
            await page.getByRole('heading', { name: 'Global Activity', exact: true }).waitFor();
            assert.match(await id('metric-analytics-workspacesCreated').innerText(), /Yards created/i);
            assert.equal(await id('value-analytics-countSessionsCreated').innerText(), '143');
            await page.goto(`${origin}/help`, { waitUntil: 'domcontentloaded' });
            await page.getByRole('heading', { name: 'Help & Workflow' }).waitFor();
            await page.goto(`${origin}/admin/analytics`, { waitUntil: 'domcontentloaded' });
            await id('metric-analytics-countSessionsCreated').waitFor();
            await id('button-analytics-range-7').click();
            await id('empty-analytics').waitFor();
            await id('button-analytics-range-90').click();
            await id('row-analytics-day-2026-03-01').waitFor();
            await noPageOverflow(page);
            for (const days of [7, 30, 90]) {
              await reachable(page, id(`button-analytics-range-${days}`), { touch: true });
            }
            assert.ok(analyticsRequests.some(url =>
              new URL(url).searchParams.get('days') === '90'));
            for (const [key, expected] of Object.entries({
              workspacesCreated: '12',
              invitationsCreated: '27',
              catalogItemsCreated: '86',
              countSessionsCreated: '143',
            })) {
              assert.equal(await id(`value-analytics-${key}`).innerText(), expected,
                `${key} aggregate renders in the selected 90-day window`);
            }
            const analyticsText = await page.locator('body').innerText();
            for (const forbidden of ['userId', 'email@example', 'Invitation ID', 'raw records']) {
              assert.equal(analyticsText.includes(forbidden), false);
            }
            assert.equal(await page.locator('button[data-testid^="button-analytics-range-"]').count(), 3);
            assert.equal(await page.getByRole('button', { name: /export|download/i }).count(), 0,
              'Administrator analytics does not offer an export action');

            const analyticsCallsBeforeDenial = analyticsRequests.length;
            currentAccessRole = 'member';
            await page.reload({ waitUntil: 'domcontentloaded' });
            await id('link-return-yard').waitFor();
            assert.equal(
              await page.getByRole('heading', { name: 'Administrator Access Required' }).count(),
              1,
            );
            assert.equal(analyticsRequests.length, analyticsCallsBeforeDenial,
              'AdminGate denial prevents the analytics query from rendering');
            currentAccessRole = 'admin';
          }

          assert.deepEqual(errors, [], 'No browser exceptions or unexpected fixture requests');
        } finally { await context.close(); }
      });
    }
  } finally {
    await browser?.close();
    await vite.close();
    await rm(cacheDir, { recursive: true, force: true });
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    if (oldPort === undefined) delete process.env.PORT; else process.env.PORT = oldPort;
    if (oldBase === undefined) delete process.env.BASE_PATH; else process.env.BASE_PATH = oldBase;
  }
});
