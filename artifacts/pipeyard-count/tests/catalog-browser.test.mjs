import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer as createHttpServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('../', import.meta.url));
const clerkFixture = fileURLToPath(new URL('./fixtures/mobile-clerk.tsx', import.meta.url));
const entry = `${root}tests/fixtures/mobile-entry.tsx`;

// Explicit expectations, not computed with the production grouping/sorting code.
const emtOrder = [
  'EMT12', 'EMT34', 'EMT34RED', 'EMT1', 'EMT1BLUE', 'EMT114', 'EMT112',
  'EMT2', 'EMT212', 'EMT3', 'EMT312', 'EMT4',
];
const descriptions = {
  EMT12: '1/2" EMT CONDUIT', EMT34: '3/4" EMT conduit',
  EMT1: '1" EMT conduit', EMT1BLUE: '1" EMT blue conduit',
  EMT34RED: '3/4" EMT red conduit',
  EMT114: '1-1/4" EMT conduit', EMT112: '1-1/2" EMT conduit',
  EMT2: '2" EMT conduit', EMT212: '2-1/2" EMT conduit',
  EMT3: '3" EMT conduit', EMT312: '3-1/2" EMT conduit', EMT4: '4" EMT conduit',
};
const item = (sku, description, expandedDescription = '') => ({
  id: sku, sku, vendor: ['EMT12', 'EMT34'].includes(sku) ? 'CON' : 'Fixture supplier', description, expandedDescription,
  unitLength: 10, liftSizes: [100], idNotes: null, images: [],
  createdAt: '2026-01-01', updatedAt: '2026-01-01',
});
const longPartName = 'LongUnbrokenPartName'.repeat(8);
const plainTitle = `Unclassified connector ${longPartName}`;
const expandableTitle = `Slotted strut channel ${longPartName}`;
const longSku = 'LongSku'.repeat(18);
const longVendor = 'LongVendor'.repeat(15);
const items = [
  { ...item('MISC', plainTitle), sku: longSku, vendor: longVendor },
  { ...item('CHANNEL', expandableTitle, 'Selected finish'), sku: longSku, vendor: longVendor },
  item('80PVC2', '2" PVC conduit, Schedule 80'),
  ...['EMT4', 'EMT2', 'EMT312', 'EMT1BLUE', 'EMT212', 'EMT12', 'EMT3',
    'EMT112', 'EMT114', 'EMT34', 'EMT1'].map(sku =>
    item(sku, descriptions[sku], ['EMT12', 'EMT1', 'EMT1BLUE', 'EMT2'].includes(sku) ? 'Selected finish' : '')),
  item('EMT34RED', descriptions.EMT34RED),
  item('PVC34', '3/4" PVC conduit, Schedule 40'),
  item('GAL12', '1/2" galvanized rigid conduit'),
  item('IMC4', '4" intermediate metal conduit (IMC)'),
  item('PVCGENERIC', 'PVC conduit'),
];
const expectedGroups = [
  ['EMT', emtOrder],
  ['Rigid conduit', ['GAL12']],
  ['IMC', ['IMC4']],
  ['PVC Schedule 40', ['PVC34']],
  ['PVC Schedule 80', ['80PVC2']],
  ['PVC conduit', ['PVCGENERIC']],
  ['Strut', ['CHANNEL']],
  ['Other items', ['MISC']],
];

function createFixture({ workspaceId, includeWorkspace = false } = {}) {
  const emptyLayout = () => ({
    groups: [], assignments: [], groupOrderMode: 'default', groupOrder: [], itemOrders: [],
  });
  const privateId = 'private';
  const layouts = new Map([[privateId, { revision: 0, layout: emptyLayout() }]]);
  if (workspaceId) layouts.set(workspaceId, { revision: 0, layout: emptyLayout() });
  return {
    layouts,
    writes: [],
    preferences: new Map(),
    preferenceWrites: [],
    preferenceAttempts: 0,
    workspaceId,
    includeWorkspace,
    failNextPreferenceSave: false,
    failNextPreferenceLoad: false,
    nextPreferenceDelay: null,
    nextPreferenceReadDelay: null,
  };
}

function responseFor(request, fixture = createFixture(), userId = 'layout-user') {
  const pathname = new URL(request.url()).pathname;
  const method = request.method();
  const scope = request.headers()['x-workspace-id'] || 'private';
  const preferenceKey = `${userId}:${scope}`;
  if (!fixture.preferences.has(preferenceKey)) fixture.preferences.set(preferenceKey, new Set());
  if (pathname === '/api/yard/catalog-group-preferences') {
    const expandedGroupIds = fixture.preferences.get(preferenceKey);
    if (method === 'GET') return { expandedGroupIds: [...expandedGroupIds] };
    assert.equal(method, 'PUT', `Unexpected catalog group preference request: ${method}`);
    const body = request.postDataJSON();
    fixture.preferenceWrites.push({ userId, scope, body });
    if (body.expanded) expandedGroupIds.add(body.groupId);
    else expandedGroupIds.delete(body.groupId);
    return body;
  }
  if (pathname === '/api/yard/catalog-layout') {
    const current = fixture.layouts.get(scope) ?? { revision: 0, layout: {
      groups: [], assignments: [], groupOrderMode: 'default', groupOrder: [], itemOrders: [],
    } };
    if (method === 'GET') return current;
    assert.equal(method, 'PUT', `Unexpected catalog layout request: ${method}`);
    const body = request.postDataJSON();
    assert.equal(body.expectedRevision, current.revision, 'fixture rejects stale layout revisions');
    const saved = {
      revision: current.revision + 1,
      layout: {
        ...body.layout,
        assignments: body.layout.assignments.filter(assignment => assignment.groupId !== null),
      },
    };
    fixture.layouts.set(scope, saved);
    fixture.writes.push({ scope, body, saved });
    return saved;
  }
  assert.equal(method, 'GET', `Read-only catalog fixture rejected ${method} ${request.url()}`);
  switch (pathname) {
    case '/api/yard/me': return { role: 'member', userId: 'catalog-fixture' };
    case '/api/yard/items': return items;
    case '/api/yard/workspaces': return fixture.includeWorkspace ? [{
      id: fixture.workspaceId, name: 'Shared test Yard', role: 'member', memberCount: 2, createdAt: '2026-01-01T00:00:00.000Z',
    }] : [];
    case '/api/yard/personal-name': return { name: 'Company Yard' };
    case '/api/yard/workspaces/' + fixture.workspaceId + '/members': return [];
    default: throw new Error(`Unexpected catalog fixture request: ${pathname}`);
  }
}

async function noHorizontalOverflow(page, state) {
  const dimensions = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    document: document.documentElement.scrollWidth,
    body: document.body.scrollWidth,
  }));
  assert.ok(dimensions.document <= dimensions.viewport && dimensions.body <= dimensions.viewport,
    `${state}: horizontal overflow ${JSON.stringify(dimensions)}`);
}

async function waitForLayoutWrites(page, fixture, count) {
  const deadline = Date.now() + 5000;
  while (fixture.writes.length < count && Date.now() < deadline) {
    await page.waitForTimeout(20);
  }
  assert.equal(fixture.writes.length, count, `Expected ${count} completed catalog layout writes`);
}

async function waitForPreferenceWrites(page, fixture, count) {
  const deadline = Date.now() + 5000;
  while (fixture.preferenceWrites.length < count && Date.now() < deadline) {
    await page.waitForTimeout(20);
  }
  assert.equal(fixture.preferenceWrites.length, count, `Expected ${count} completed group preference writes`);
}

async function waitForPreferenceAttempts(page, fixture, count) {
  const deadline = Date.now() + 5000;
  while (fixture.preferenceAttempts < count && Date.now() < deadline) {
    await page.waitForTimeout(20);
  }
  assert.equal(fixture.preferenceAttempts, count, `Expected ${count} group preference attempts`);
}

function groupButton(page, name) {
  return page.getByRole('button', { name, exact: true });
}

async function waitForEnabled(page, testId) {
  await page.waitForFunction(id => {
    const element = document.querySelector(`[data-testid="${id}"]`);
    return element instanceof HTMLSelectElement || element instanceof HTMLButtonElement
      ? !element.disabled
      : false;
  }, testId);
}

async function assertGroups(page, expected) {
  const groups = page.getByTestId('catalog-item-groups');
  await groups.waitFor({ state: 'visible' });
  const headings = groups.getByRole('heading', { level: 2 });
  assert.deepEqual(await headings.allTextContents(), expected.map(([name]) => name));
  for (const [name, skus] of expected) {
    // Accessible section names must resolve to their product-family heading.
    const section = page.getByRole('region', { name, exact: true });
    await section.waitFor({ state: 'visible' });
    const heading = section.getByRole('heading', { name, level: 2, exact: true });
    assert.equal(await heading.isVisible(), true, `${name} heading is rendered`);
    const disclosure = groupButton(page, name);
    if (await disclosure.getAttribute('aria-expanded') !== 'true') {
      await disclosure.click();
    }
    assert.equal(await disclosure.getAttribute('aria-expanded'), 'true', `${name} group is open for card assertions`);
    const cards = section.locator('[data-testid^="card-item-"]');
    assert.deepEqual(await cards.evaluateAll(elements =>
      elements.map(element => element.getAttribute('data-testid').slice('card-item-'.length))), skus,
    `${name}: exact card order (including adjacent same-size variants)`);
    for (const id of skus) {
      const card = section.getByTestId(`card-item-${id}`);
      assert.equal(await card.isVisible(), true);
      assert.equal(await card.getByTestId(`text-item-identifier-${id}`).isVisible(), true, `${id} is rendered`);
    }
  }
  assert.equal(await page.locator('[data-testid^="card-item-"]').count(),
    expected.reduce((sum, [, skus]) => sum + skus.length, 0), 'No stray cards outside expected groups');
}

async function assertDescriptionFirst(page) {
  const rootSize = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize));
  const previousTitleSize = rootSize * (21 / 16);

  for (const [id, title, identifierText, deleteName, hasDetails, wraps] of [
    ['EMT12', descriptions.EMT12, 'EMT12 -CON', 'Delete CON EMT12', true, false],
    ['EMT34', descriptions.EMT34, 'EMT34 -CON', 'Delete CON EMT34', false, false],
    ['MISC', plainTitle, `${longSku} -${longVendor}`, `Delete ${longVendor} ${longSku}`, false, true],
    ['CHANNEL', expandableTitle, `${longSku} -${longVendor}`, `Delete ${longVendor} ${longSku}`, true, true],
  ]) {
    const card = page.getByTestId(`card-item-${id}`);
    const heading = card.getByRole('heading', { level: 3, name: title, exact: true });
    assert.equal(await card.getByRole('heading').count(), 1);
    assert.equal(await heading.textContent(), title);
    const toggle = heading.getByRole('button', { name: title, exact: true });
    assert.equal(await heading.getByRole('button').count(), hasDetails ? 1 : 0);
    const details = card.getByTestId(`catalog-expanded-description-${id}`);
    const identifier = card.getByTestId(`text-item-identifier-${id}`);

    async function assertLayout() {
      const layout = await heading.evaluate((element, { hasDetails, wraps }) => {
        const title = element.querySelector('button span') ?? element;
        const card = element.closest('article');
        const row = element.nextElementSibling;
        const range = document.createRange();
        range.selectNodeContents(title);
        const titleLines = [...range.getClientRects()];
        range.selectNodeContents(row);
        const identifierLines = [...range.getClientRects()];
        const cardBounds = card.getBoundingClientRect();
        const titleBounds = (title.closest('button') ?? element).getBoundingClientRect();
        const rowBounds = row.getBoundingClientRect();
        const inCard = rect => rect.width > 0 && rect.height > 0 &&
          rect.left >= cardBounds.left - 1 && rect.right <= cardBounds.right + 1 &&
          rect.top >= cardBounds.top - 1 && rect.bottom <= cardBounds.bottom + 1;
        const inside = (rect, container) => inCard(rect) &&
          rect.left >= container.left - 1 && rect.right <= container.right + 1 &&
          rect.top >= container.top - 1 && rect.bottom <= container.bottom + 1;
        const overlaps = (a, b) => a.left < b.right && a.right > b.left &&
          a.top < b.bottom && a.bottom > b.top;
        const titleStyle = getComputedStyle(title);
        const headingStyle = getComputedStyle(element);
        const controls = card.querySelectorAll('[data-testid^="button-edit-item-"], [data-testid^="button-delete-item-"]');
        const details = hasDetails ? row.nextElementSibling : null;
        return {
          fontSize: parseFloat(titleStyle.fontSize),
          fontWeight: titleStyle.fontWeight,
          sameHeadingTypography: titleStyle.fontSize === headingStyle.fontSize &&
            titleStyle.fontWeight === headingStyle.fontWeight && titleStyle.lineHeight === headingStyle.lineHeight,
          identifierText: row.textContent,
          identifiersBelowTitle: rowBounds.top >= element.getBoundingClientRect().bottom,
          identifiersFit: identifierLines.length > 0 && identifierLines.every(rect => inside(rect, rowBounds)),
          identifiersWrap: !wraps || new Set(identifierLines.map(rect => rect.top)).size > 1,
          detailsBelowIdentifiers: !details || details.hidden ||
            details.getBoundingClientRect().top >= rowBounds.bottom,
          titleFits: titleLines.length > 0 && titleLines.every(rect => inside(rect, titleBounds)),
          titleWraps: !wraps || new Set(titleLines.map(rect => rect.top)).size > 1,
          cardFits: card.scrollWidth <= card.clientWidth,
          actionsFit: controls.length === 2 && [...controls].every(action => {
            const rect = action.getBoundingClientRect();
            return inCard(rect) && !overlaps(rect, titleBounds) && !overlaps(rect, rowBounds);
          }),
        };
      }, { hasDetails, wraps });
      assert.deepEqual(layout, {
        fontSize: previousTitleSize * 1.25, fontWeight: '700', sameHeadingTypography: true,
        identifierText, identifiersBelowTitle: true, identifiersFit: true, identifiersWrap: true,
        detailsBelowIdentifiers: true, titleFits: true, titleWraps: true, cardFits: true, actionsFit: true,
      }, `${id}: title typography, wrapping, identifiers and actions`);
      assert.equal(await identifier.isVisible(), true);
      assert.equal(await card.getByRole('button', { name: 'Edit', exact: true }).isVisible(), true);
      assert.equal(await card.getByRole('button', { name: deleteName, exact: true }).isVisible(), true);
    }

    if (hasDetails) {
      assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
      const controlledId = await toggle.getAttribute('aria-controls');
      assert.ok(controlledId);
      assert.equal(await details.getAttribute('id'), controlledId);
      assert.equal(await details.isVisible(), false);
      await assertLayout();
      await toggle.focus();
      await page.keyboard.press('Enter');
      assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
      assert.equal(await details.getByRole('listitem').isVisible(), true);
      await assertLayout();
      await noHorizontalOverflow(page, `${id} details open`);
      await page.keyboard.press('Space');
      assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
      assert.equal(await details.isVisible(), false);
      assert.equal(await toggle.evaluate(element => element === document.activeElement), true);
      await assertLayout();
    } else {
      assert.equal(await details.count(), 0);
      await assertLayout();
    }
  }
}

async function assertCatalogFormOrder(page, width) {
  const editCard = page.getByTestId('card-item-MISC');
  await editCard.getByRole('button', { name: 'Edit', exact: true }).click();
  const editDialog = page.getByRole('dialog', { name: 'Edit catalog item', exact: true });
  await editDialog.waitFor({ state: 'visible' });
  const editSku = editDialog.getByTestId('input-item-sku');
  const editVendor = editDialog.getByTestId('input-item-vendor');
  assert.equal(await editSku.inputValue(), longSku, 'Edit SKU retains the fixture SKU');
  assert.equal(await editVendor.inputValue(), longVendor, 'Edit Vendor retains the fixture vendor');
  assert.equal(await editSku.getAttribute('maxlength'), '100', 'Edit SKU retains its 100-character limit');
  assert.equal(await editVendor.getAttribute('maxlength'), '20', 'Edit Vendor retains its 20-character limit');

  async function assertPlacement(dialog, first, second, formName) {
    const placement = await dialog.evaluate((element, { firstTestId, secondTestId, isWide }) => {
      const firstInput = element.querySelector(`[data-testid="${firstTestId}"]`);
      const secondInput = element.querySelector(`[data-testid="${secondTestId}"]`);
      const firstLabel = firstInput.closest('label');
      const secondLabel = secondInput.closest('label');
      const firstRect = firstLabel.getBoundingClientRect();
      const secondRect = secondLabel.getBoundingClientRect();
      const followsInDom = !!(firstInput.compareDocumentPosition(secondInput) &
        Node.DOCUMENT_POSITION_FOLLOWING);
      return {
        followsInDom,
        followsVisually: isWide
          ? firstRect.left < secondRect.left && Math.abs(firstRect.top - secondRect.top) < 1
          : firstRect.top < secondRect.top,
      };
    }, { firstTestId: first, secondTestId: second, isWide: width >= 640 });
    assert.deepEqual(placement, { followsInDom: true, followsVisually: true },
      `${formName}: fields follow DOM/reading order and visual placement at ${width}px`);
  }

  await assertPlacement(editDialog, 'input-item-sku', 'input-item-vendor', 'Edit');
  assert.equal(await editSku.evaluate(element => element === document.activeElement), true,
    'Edit initially focuses SKU');
  await page.keyboard.press('Tab');
  assert.equal(await editVendor.evaluate(element => element === document.activeElement), true,
    'Edit tabs from SKU to Vendor');
  await editDialog.getByRole('button', { name: 'Close dialog' }).click();

  await page.getByTestId('button-add-item').click();
  const addDialog = page.getByRole('dialog', { name: 'Add catalog item', exact: true });
  await addDialog.waitFor({ state: 'visible' });
  const addSku = addDialog.getByTestId('input-item-sku');
  const addVendor = addDialog.getByTestId('input-item-vendor');
  assert.equal(await addVendor.inputValue(), '', 'Add Vendor starts empty');
  assert.equal(await addSku.inputValue(), '', 'Add SKU starts empty');
  assert.equal(await addVendor.getAttribute('maxlength'), '20', 'Add Vendor retains its 20-character limit');
  assert.equal(await addSku.getAttribute('maxlength'), '100', 'Add SKU retains its 100-character limit');

  await assertPlacement(addDialog, 'input-item-vendor', 'input-item-sku', 'Add');
  assert.equal(await addVendor.evaluate(element => element === document.activeElement), true,
    'Add initially focuses Vendor');
  await page.keyboard.press('Tab');
  assert.equal(await addSku.evaluate(element => element === document.activeElement), true,
    'Add tabs from Vendor to SKU');
  await addDialog.getByRole('button', { name: 'Close dialog' }).click();
}

test('signed-in catalog renders and filters product groups without writes or overflow', { timeout: 180_000 }, async t => {
  const oldPort = process.env.PORT;
  const oldBase = process.env.BASE_PATH;
  const cacheDir = await mkdtemp(path.join(tmpdir(), 'pipeyard-catalog-vite-'));
  process.env.PORT = '5001';
  process.env.BASE_PATH = '/';
  let vite;
  let browser;
  // Same test-owned ephemeral loopback/Vite harness as mobile-layout.test.mjs.
  // No connection to the real API, browser credentials or persistent profile.
  const server = createHttpServer(async (req, res) => {
    if (req.url?.startsWith('/api/')) {
      res.writeHead(500);
      res.end('API requests must be intercepted by the read-only browser fixture');
    } else if (req.headers.accept?.includes('text/html')) {
      res.setHeader('Content-Type', 'text/html');
      res.end(await vite.transformIndexHtml(req.url,
        '<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><div id="root"></div><script type="module" src="/tests/fixtures/mobile-entry.tsx"></script></body></html>'));
    } else vite.middlewares(req, res);
  });
  try {
    vite = await createServer({
      root, cacheDir, configFile: `${root}vite.config.ts`, logLevel: 'error',
      resolve: { alias: [
        { find: /^@clerk\/react(?:\/internal)?$/, replacement: clerkFixture },
        { find: '@', replacement: `${root}src` },
      ] },
      server: { middlewareMode: { server }, hmr: { server } },
      optimizeDeps: { entries: [entry] },
      appType: 'custom',
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const origin = `http://127.0.0.1:${server.address().port}`;
    const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ||
      (existsSync('/repl/tools/bin/chromium') ? '/repl/tools/bin/chromium' : undefined);
    browser = await chromium.launch({ executablePath, headless: true, args: ['--no-sandbox'] });
    for (const width of [1280, 320, 360, 390]) {
      await t.test(`${width}px catalog grouping, search and browser health`, async () => {
        const fixture = createFixture();
        const context = await browser.newContext({
          viewport: { width, height: 800 }, isMobile: width < 768, hasTouch: width < 768,
          serviceWorkers: 'block',
        });
        const page = await context.newPage();
        page.setDefaultTimeout(15_000);
        const pageErrors = [];
        const fixtureErrors = [];
        const requests = [];
        let sameAccountContext;
        page.on('pageerror', error => pageErrors.push(error.message));
        await context.addInitScript(() => localStorage.setItem('layout.signedIn', 'yes'));
        await context.route('**/api/**', async route => {
          const request = route.request();
          const pathname = new URL(request.url()).pathname;
          const method = request.method();
          requests.push(`${method} ${pathname}`);
          try {
            if (pathname === '/api/yard/catalog-group-preferences' && method === 'GET' &&
                fixture.nextPreferenceReadDelay) {
              const delay = fixture.nextPreferenceReadDelay;
              fixture.nextPreferenceReadDelay = null;
              const snapshot = responseFor(request, fixture);
              delay.started();
              await delay.response;
              await route.fulfill({ json: snapshot });
              return;
            }
            if (pathname === '/api/yard/catalog-group-preferences' && method === 'GET' &&
                fixture.failNextPreferenceLoad) {
              fixture.failNextPreferenceLoad = false;
              await route.fulfill({ status: 503, json: { error: 'Preference service unavailable' } });
              return;
            }
            if (pathname === '/api/yard/catalog-group-preferences' && method === 'PUT') {
              fixture.preferenceAttempts += 1;
              if (fixture.nextPreferenceDelay) {
                const delay = fixture.nextPreferenceDelay;
                fixture.nextPreferenceDelay = null;
                delay.started();
                await delay.response;
              }
              if (fixture.failNextPreferenceSave) {
                fixture.failNextPreferenceSave = false;
                await route.fulfill({ status: 503, json: { error: 'Preference service unavailable' } });
                return;
              }
            }
            await route.fulfill({ json: responseFor(request, fixture) });
          } catch (error) {
            fixtureErrors.push(error.message);
            await route.fulfill({ status: 500, json: { error: error.message } });
          }
        });
        try {
          if (width === 1280) fixture.failNextPreferenceLoad = true;
          await page.goto(`${origin}/catalog`);
          await groupButton(page, 'EMT').waitFor();
          if (width === 1280) {
            await page.getByTestId('text-catalog-group-preferences-error').waitFor();
            assert.equal(await groupButton(page, 'EMT').getAttribute('aria-expanded'), 'false',
              'a failed initial read still leaves the catalog available and closed');
            await groupButton(page, 'Strut').click();
            await waitForPreferenceWrites(page, fixture, 1);
            await page.getByTestId('status-group-preference-strut').waitFor({ state: 'detached' });
            assert.equal(await page.getByTestId('card-item-CHANNEL').isVisible(), true,
              'items remain accessible while the saved view cannot be loaded');
            assert.equal(await page.getByTestId('text-catalog-group-preferences-error').isVisible(), true,
              'saving one group does not dismiss the retry path for the unread preferences');
            await page.getByTestId('button-retry-catalog-group-preferences').click();
            await page.getByTestId('text-catalog-group-preferences-error').waitFor({ state: 'detached' });
            await groupButton(page, 'Strut').click();
            await waitForPreferenceWrites(page, fixture, 2);
          }
          assert.equal(new URL(page.url()).pathname, '/catalog');
          assert.equal(await page.getByRole('heading', { name: 'Item Catalog', exact: true }).isVisible(), true);
          if (width === 1280) {
            const sidebar = page.locator('aside:visible');
            assert.deepEqual(await sidebar.getByRole('link').allTextContents(), [
              'ConduitCountCounting Made Certain', 'Count Sessions', 'Item Catalog', 'Help & Workflow', 'Personal Settings',
            ]);
            assert.equal(await sidebar.getByRole('link', { name: 'Item Catalog', exact: true }).getAttribute('href'), '/catalog');
            assert.equal(await sidebar.getByRole('button', { name: 'Sign Out', exact: true }).isVisible(), true);
          }
          for (const [name] of expectedGroups) {
            assert.equal(await groupButton(page, name).getAttribute('aria-expanded'), 'false',
              `${name} starts collapsed without a saved preference`);
          }
          assert.equal(await page.getByTestId('card-item-EMT12').isVisible(), false,
            'closed group cards are hidden, not merely marked collapsed');
          assert.equal(await page.getByTestId('card-item-MISC').isVisible(), false,
            'Other items cards start hidden too');
          const initialWrites = fixture.preferenceWrites.length;
          await groupButton(page, 'EMT').focus();
          await page.keyboard.press('Enter');
          await waitForPreferenceWrites(page, fixture, initialWrites + 1);
          assert.equal(await groupButton(page, 'EMT').getAttribute('aria-expanded'), 'true',
            'keyboard opens the first group');
          assert.equal(await groupButton(page, 'Other items').getAttribute('aria-expanded'), 'false',
            'opening one group leaves the others closed');
          const otherGroup = groupButton(page, 'Other items');
          if (width < 768) await otherGroup.tap();
          else {
            await otherGroup.focus();
            await page.keyboard.press('Space');
          }
          await waitForPreferenceWrites(page, fixture, initialWrites + 2);
          assert.equal(await otherGroup.getAttribute('aria-expanded'), 'true',
            'a second group stays open independently');
          assert.equal(await groupButton(page, 'EMT').getAttribute('aria-expanded'), 'true',
            'opening the second group does not close the first keyboard-opened group');
          await page.reload();
          await groupButton(page, 'EMT').waitFor();
          assert.equal(await groupButton(page, 'EMT').getAttribute('aria-expanded'), 'true',
            'saved expansion returns after reload');
          assert.equal(await groupButton(page, 'Other items').getAttribute('aria-expanded'), 'true',
            'multiple saved groups return after reload');
          if (width === 1280) {
            sameAccountContext = await browser.newContext({
              viewport: { width, height: 800 }, serviceWorkers: 'block',
            });
            const otherBrowserPage = await sameAccountContext.newPage();
            otherBrowserPage.setDefaultTimeout(15_000);
            await sameAccountContext.addInitScript(() => localStorage.setItem('layout.signedIn', 'yes'));
            await otherBrowserPage.route('**/api/**', async route => {
              try {
                await route.fulfill({ json: responseFor(route.request(), fixture, 'layout-user') });
              } catch (error) {
                fixtureErrors.push(error.message);
                await route.fulfill({ status: 500, json: { error: error.message } });
              }
            });
            await otherBrowserPage.goto(`${origin}/catalog`);
            await groupButton(otherBrowserPage, 'EMT').waitFor();
            assert.equal(await groupButton(otherBrowserPage, 'EMT').getAttribute('aria-expanded'), 'true',
              'the same account restores saved choices in another browser');
            assert.equal(await groupButton(otherBrowserPage, 'Other items').getAttribute('aria-expanded'), 'true');
            await sameAccountContext.close();
            sameAccountContext = undefined;

            const preferences = fixture.preferences.get('layout-user:private');
            const writesBeforeFailure = fixture.preferenceWrites.length;
            const attemptsBeforeFailure = fixture.preferenceAttempts;
            fixture.failNextPreferenceSave = true;
            await groupButton(page, 'Other items').click();
            await waitForPreferenceAttempts(page, fixture, attemptsBeforeFailure + 1);
            await page.getByTestId('error-group-preference-other-items').waitFor();
            assert.equal(await groupButton(page, 'Other items').getAttribute('aria-expanded'), 'false',
              'the requested view remains visible as an unsaved draft');
            assert.ok(preferences.has('auto:Other items'),
              'a rejected save does not change the persisted choice');
            assert.match(await page.getByTestId('error-group-preference-other-items').textContent(), /not saved/i);
            await page.getByTestId('button-retry-group-preference-other-items').click();
            await waitForPreferenceAttempts(page, fixture, attemptsBeforeFailure + 2);
            await waitForPreferenceWrites(page, fixture, writesBeforeFailure + 1);
            assert.equal(preferences.has('auto:Other items'), false, 'retry saves the latest choice');
            assert.equal(await page.getByTestId('error-group-preference-other-items').count(), 0,
              'successful retry clears the save error');
            await groupButton(page, 'Other items').click();
            await waitForPreferenceWrites(page, fixture, writesBeforeFailure + 2);

            let startDelayed;
            let releaseDelayed;
            const started = new Promise(resolve => { startDelayed = resolve; });
            const response = new Promise(resolve => { releaseDelayed = resolve; });
            fixture.nextPreferenceDelay = { started: startDelayed, response };
            const writesBeforeRapidToggles = fixture.preferenceWrites.length;
            await groupButton(page, 'EMT').click();
            await started;
            await groupButton(page, 'EMT').click();
            releaseDelayed();
            await waitForPreferenceWrites(page, fixture, writesBeforeRapidToggles + 2);
            assert.equal(await groupButton(page, 'EMT').getAttribute('aria-expanded'), 'true',
              'a delayed earlier save cannot replace the latest rapid toggle');
            assert.ok(preferences.has('auto:EMT'), 'the latest rapid toggle is persisted last');

            let readStarted;
            let releaseRead;
            const reading = new Promise(resolve => { readStarted = resolve; });
            const readResponse = new Promise(resolve => { releaseRead = resolve; });
            fixture.nextPreferenceReadDelay = { started: readStarted, response: readResponse };
            await page.reload();
            await reading;
            await groupButton(page, 'EMT').waitFor();
            const beforeLateRead = fixture.preferenceWrites.length;
            await groupButton(page, 'EMT').click();
            await waitForPreferenceWrites(page, fixture, beforeLateRead + 1);
            await groupButton(page, 'EMT').click();
            await waitForPreferenceWrites(page, fixture, beforeLateRead + 2);
            releaseRead();
            await page.waitForResponse(response => response.url().endsWith('/api/yard/catalog-group-preferences') &&
              response.request().method() === 'GET');
            assert.equal(await groupButton(page, 'EMT').getAttribute('aria-expanded'), 'false',
              'a stale delayed read cannot undo a newer saved choice');
            assert.equal(await page.getByTestId('card-item-EMT12').isVisible(), false,
              'the latest selected visibility wins over the old server snapshot');
          }
          await assertGroups(page, expectedGroups);
          await noHorizontalOverflow(page, 'Full catalog');
          await assertDescriptionFirst(page);
          const search = page.getByRole('searchbox');
          const writesBeforeSearch = fixture.preferenceWrites.length;
          for (const name of ['EMT', 'Strut', 'Other items']) {
            await groupButton(page, name).click();
          }
          await waitForPreferenceWrites(page, fixture, writesBeforeSearch + 3);
          const writesAfterClosing = fixture.preferenceWrites.length;
          assert.deepEqual(
            fixture.preferenceWrites.slice(-3).map(({ body }) => [body.groupId, body.expanded]),
            [['auto:EMT', false], ['auto:Strut', false], ['auto:Other items', false]],
            'closing groups saves each individual choice',
          );
          // These words occur only in expanded descriptions, across two families.
          await search.fill('  SELECTED FINISH  ');
          await page.getByTestId('card-item-EMT4').waitFor({ state: 'detached' });
          assert.equal(await groupButton(page, 'EMT').getAttribute('aria-expanded'), 'true',
            'search temporarily opens a saved-closed group containing matches');
          assert.equal(await groupButton(page, 'Strut').getAttribute('aria-expanded'), 'true',
            'search opens every matching group');
          assert.equal(fixture.preferenceWrites.length, writesAfterClosing,
            'search-only expansion does not write preferences');
          await assertGroups(page, [
            ['EMT', ['EMT12', 'EMT1', 'EMT1BLUE', 'EMT2']], ['Strut', ['CHANNEL']],
          ]);
          await groupButton(page, 'EMT').click();
          assert.equal(await groupButton(page, 'EMT').getAttribute('aria-expanded'), 'false',
            'a search result group can be temporarily collapsed');
          assert.equal(fixture.preferenceWrites.length, writesAfterClosing,
            'search-only collapse does not write preferences');
          await noHorizontalOverflow(page, 'Filtered catalog');
          await search.fill('unclassified');
          await page.getByTestId('card-item-MISC').waitFor();
          assert.equal(await groupButton(page, 'Other items').getAttribute('aria-expanded'), 'true',
            'search opens a matching group that was saved closed');
          assert.equal(fixture.preferenceWrites.length, writesAfterClosing,
            'changing the search query does not write preferences');
          await assertGroups(page, [['Other items', ['MISC']]]);
          await noHorizontalOverflow(page, 'Filtered fallback');
          await search.fill('no-such-catalog-item-zzz');
          await page.getByText('No catalog items match that search.', { exact: true }).waitFor();
          assert.equal(await page.getByTestId('catalog-item-groups').count(), 0);
          assert.equal(await page.locator('[data-testid^="card-item-"]').count(), 0);
          await noHorizontalOverflow(page, 'No results');
          await page.getByRole('button', { name: 'Clear search', exact: true }).click();
          assert.equal(await search.inputValue(), '');
          for (const name of ['EMT', 'Strut', 'Other items']) {
            assert.equal(await groupButton(page, name).getAttribute('aria-expanded'), 'false',
              `clearing search restores ${name}'s saved closed state`);
          }
          await assertGroups(page, expectedGroups);
          assert.equal(await page.getByText('No catalog items match that search.', { exact: true }).count(), 0);
          await noHorizontalOverflow(page, 'Cleared search');
          await assertCatalogFormOrder(page, width);
        } finally {
          await sameAccountContext?.close();
          await context.close();
          assert.deepEqual(pageErrors, [], 'No uncaught browser page errors');
          assert.deepEqual(fixtureErrors, [], 'No unexpected fixture requests');
          assert.ok(requests.every(request =>
            request.startsWith('GET ') || request === 'PUT /api/yard/catalog-group-preferences'),
          'Group choices use only their own preference endpoint');
          assert.equal(fixture.writes.length, 0, 'group choices do not modify shared catalog layout');
          assert.ok(requests.includes('GET /api/yard/items'), 'Rendered catalog used the read-only API fixture');
          assert.ok(requests.includes('GET /api/yard/catalog-layout'), 'Rendered catalog loaded the Yard layout');
          assert.ok(requests.includes('GET /api/yard/catalog-group-preferences'), 'Rendered catalog loaded saved group choices');
        }
      });
    }

    await t.test('320px layout editing, custom ordering and delayed Yard switch', async () => {
      const workspaceId = randomUUID();
      const fixture = createFixture({ workspaceId, includeWorkspace: true });
      const context = await browser.newContext({
        viewport: { width: 320, height: 800 }, isMobile: true, hasTouch: true,
        serviceWorkers: 'block',
      });
      const page = await context.newPage();
      page.setDefaultTimeout(15_000);
      const pageErrors = [];
      const fixtureErrors = [];
      const requests = [];
      let nextDelay = null;
      let otherAccountContext;
      page.on('pageerror', error => pageErrors.push(error.message));
      await context.addInitScript(id => {
        localStorage.setItem('layout.signedIn', 'yes');
        localStorage.setItem('layout.userId', 'layout-user');
        localStorage.setItem('pipeyard.activeWorkspaceId', id);
      }, workspaceId);
      await context.route('**/api/**', async route => {
        const request = route.request();
        requests.push(`${request.method()} ${new URL(request.url()).pathname}`);
        try {
          const path = new URL(request.url()).pathname;
          const delay = request.method() === 'PUT' && (
            (path === '/api/yard/catalog-layout' && nextDelay) ||
            (path === '/api/yard/catalog-group-preferences' && fixture.nextPreferenceDelay)
          )
            ? (path === '/api/yard/catalog-layout' ? nextDelay : fixture.nextPreferenceDelay)
            : null;
          if (delay) {
            if (path === '/api/yard/catalog-layout') nextDelay = null;
            else fixture.nextPreferenceDelay = null;
            delay.started();
            await delay.response;
          }
          await route.fulfill({ json: responseFor(request, fixture, 'layout-user') });
        } catch (error) {
          fixtureErrors.push(error.message);
          await route.fulfill({ status: 500, json: { error: error.message } });
        }
      });
      try {
        await page.goto(`${origin}/catalog`);
        await groupButton(page, 'EMT').waitFor();
        await groupButton(page, 'EMT').click();
        await waitForPreferenceWrites(page, fixture, 1);
        otherAccountContext = await browser.newContext({
          viewport: { width: 320, height: 800 }, isMobile: true, hasTouch: true,
          serviceWorkers: 'block',
        });
        const otherAccountPage = await otherAccountContext.newPage();
        otherAccountPage.setDefaultTimeout(15_000);
        otherAccountPage.on('pageerror', error => pageErrors.push(error.message));
        await otherAccountContext.addInitScript(id => {
          localStorage.setItem('layout.signedIn', 'yes');
          localStorage.setItem('layout.userId', 'other-member');
          localStorage.setItem('pipeyard.activeWorkspaceId', id);
        }, workspaceId);
        await otherAccountPage.route('**/api/**', async route => {
          const request = route.request();
          try {
            await route.fulfill({ json: responseFor(request, fixture, 'other-member') });
          } catch (error) {
            fixtureErrors.push(error.message);
            await route.fulfill({ status: 500, json: { error: error.message } });
          }
        });
        await otherAccountPage.goto(`${origin}/catalog`);
        await groupButton(otherAccountPage, 'EMT').waitFor();
        assert.equal(await groupButton(otherAccountPage, 'EMT').getAttribute('aria-expanded'), 'false',
          'another account in the same shared Yard has independent group choices');
        await otherAccountContext.close();
        otherAccountContext = undefined;

        await page.getByTestId('card-item-EMT34RED').waitFor();
        await waitForEnabled(page, 'catalog-group-order-mode');
        await page.getByTestId('button-edit-item-EMT34RED').click();
        await waitForEnabled(page, 'select-item-group');
        const details = page.getByTestId('input-item-description');
        await details.fill('UNSAVED description draft');
        await page.getByTestId('select-item-group').selectOption('__create_group__');
        await page.getByTestId('input-new-catalog-group').fill('Special');
        await page.getByTestId('button-save-item-group').click();
        await page.getByTestId('text-item-group-saved').waitFor();
        assert.equal(await details.inputValue(), 'UNSAVED description draft', 'group save leaves item details dirty and open');
        assert.equal(fixture.writes.length, 1, 'create and move use a single layout write');
        assert.deepEqual(fixture.writes[0].body.layout.groups.map(group => group.name), ['Special']);
        const specialId = fixture.writes[0].body.layout.groups[0].id;
        assert.deepEqual(fixture.writes[0].body.layout.assignments, [{ itemId: 'EMT34RED', groupId: specialId }]);
        assert.equal(requests.some(request => request === 'PUT /api/yard/items'), false, 'group save does not save item details');
        await page.getByRole('button', { name: 'Cancel', exact: true }).click();

        await groupButton(page, 'Special').click();
        await page.getByTestId('button-edit-item-EMT34RED').click();
        await waitForEnabled(page, 'select-item-group');
        await page.getByTestId('select-item-group').selectOption('auto:Other items');
        await page.getByTestId('button-save-item-group').click();
        await page.getByTestId('text-item-group-saved').waitFor();
        await waitForLayoutWrites(page, fixture, 2);
        assert.deepEqual(fixture.layouts.get(workspaceId).layout.assignments, [
          { itemId: 'EMT34RED', groupId: 'auto:Other items' },
        ], 'an item can move to an existing built-in group');
        await page.getByRole('button', { name: 'Cancel', exact: true }).click();

        await groupButton(page, 'Other items').click();
        await page.getByTestId('button-edit-item-EMT34RED').click();
        await waitForEnabled(page, 'select-item-group');
        await page.getByTestId('select-item-group').selectOption('automatic');
        await page.getByRole('button', { name: 'Cancel', exact: true }).click();
        assert.equal(fixture.writes.length, 2, 'canceling an unsaved group change does not write');
        assert.deepEqual(fixture.layouts.get(workspaceId).layout.assignments, [
          { itemId: 'EMT34RED', groupId: 'auto:Other items' },
        ]);

        await page.getByTestId('button-edit-item-EMT34RED').click();
        await waitForEnabled(page, 'select-item-group');
        await page.getByTestId('select-item-group').selectOption('automatic');
        await page.getByTestId('button-save-item-group').click();
        await page.getByTestId('text-item-group-saved').waitFor();
        await waitForLayoutWrites(page, fixture, 3);
        assert.deepEqual(fixture.layouts.get(workspaceId).layout.assignments, [], 'automatic grouping clears the explicit move');
        await page.getByRole('button', { name: 'Cancel', exact: true }).click();

        await waitForEnabled(page, 'catalog-group-order-mode');
        await page.getByTestId('catalog-group-order-mode').selectOption('custom');
        await waitForLayoutWrites(page, fixture, 4);
        const specialGroupButton = page.getByTestId(`button-move-group-up-custom-${specialId}`);
        await specialGroupButton.focus();
        await page.keyboard.press('Enter');
        await waitForLayoutWrites(page, fixture, 5);
        assert.equal(fixture.layouts.get(workspaceId).layout.groupOrderMode, 'custom');
        assert.equal(fixture.layouts.get(workspaceId).layout.groupOrder.at(-1), 'auto:Other items');
        const orderAfterMove = [...fixture.layouts.get(workspaceId).layout.groupOrder];
        await waitForEnabled(page, 'catalog-group-order-mode');
        await page.getByTestId('catalog-group-order-mode').selectOption('alphabetical');
        await waitForLayoutWrites(page, fixture, 6);
        await waitForEnabled(page, 'catalog-group-order-mode');
        await page.getByTestId('catalog-group-order-mode').selectOption('custom');
        await waitForLayoutWrites(page, fixture, 7);
        assert.deepEqual(fixture.layouts.get(workspaceId).layout.groupOrder, orderAfterMove, 'changing modes keeps custom group order');

        const emtOrderControl = page.getByTestId('catalog-item-order-mode-emt');
        await waitForEnabled(page, 'catalog-item-order-mode-emt');
        await emtOrderControl.selectOption('custom');
        await waitForLayoutWrites(page, fixture, 8);
        const moveEmt34 = page.getByTestId('button-move-item-up-EMT34');
        await moveEmt34.tap();
        await waitForLayoutWrites(page, fixture, 9);
        const customEmt = fixture.layouts.get(workspaceId).layout.itemOrders.find(order => order.groupId === 'auto:EMT');
        assert.deepEqual(customEmt.itemIds.slice(0, 2), ['EMT34', 'EMT12'], 'touch reordering saves the full group order');

        const search = page.getByRole('searchbox');
        await search.fill('EMT12');
        await page.getByTestId('button-move-item-up-EMT12').waitFor();
        assert.equal(await page.getByTestId('button-move-item-up-EMT12').isDisabled(), true, 'reorder is disabled while search hides items');
        assert.equal(await page.getByTestId('button-move-group-down-emt').isDisabled(), true, 'group reorder is disabled while search hides groups');
        assert.ok(customEmt.itemIds.includes('EMT34'), 'search does not erase a hidden item from saved order');
        await search.fill('');
        await page.getByTestId('card-item-EMT34').waitFor();
        await assertGroups(page, [
          ['EMT', ['EMT34', 'EMT12', 'EMT34RED', 'EMT1', 'EMT1BLUE', 'EMT114', 'EMT112', 'EMT2', 'EMT212', 'EMT3', 'EMT312', 'EMT4']],
          ['Rigid conduit', ['GAL12']], ['IMC', ['IMC4']], ['PVC Schedule 40', ['PVC34']],
          ['PVC Schedule 80', ['80PVC2']], ['PVC conduit', ['PVCGENERIC']], ['Strut', ['CHANNEL']],
          ['Special', []], ['Other items', ['MISC']],
        ]);

        let startDelayed;
        let releaseDelayed;
        const started = new Promise(resolve => { startDelayed = resolve; });
        const response = new Promise(resolve => { releaseDelayed = resolve; });
        nextDelay = { started: startDelayed, response };
        let startPreferenceDelayed;
        let releasePreferenceDelayed;
        const preferenceStarted = new Promise(resolve => { startPreferenceDelayed = resolve; });
        const preferenceResponse = new Promise(resolve => { releasePreferenceDelayed = resolve; });
        fixture.nextPreferenceDelay = { started: startPreferenceDelayed, response: preferenceResponse };
        const preferenceWritesBeforeSwitch = fixture.preferenceWrites.length;
        await groupButton(page, 'Other items').click();
        await preferenceStarted;
        await waitForEnabled(page, 'catalog-group-order-mode');
        await page.getByTestId('catalog-group-order-mode').selectOption('alphabetical');
        await started;
        await page.getByTestId('button-yard-menu').click();
        await page.getByTestId('yard-choice-personal').click();
        await page.getByRole('heading', { name: 'Yard selection changed' }).waitFor();
        releasePreferenceDelayed();
        releaseDelayed();
        await waitForPreferenceWrites(page, fixture, preferenceWritesBeforeSwitch + 1);
        await waitForLayoutWrites(page, fixture, 10);
        await page.waitForTimeout(100);
        page.once('dialog', dialog => dialog.accept());
        await page.getByTestId('button-discard-yard').click();
        await groupButton(page, 'Other items').waitFor();
        assert.equal(await groupButton(page, 'Other items').getAttribute('aria-expanded'), 'false',
          'the personal Yard starts closed rather than inheriting the shared Yard view');
        await page.getByRole('button', { name: 'Yard: Company Yard' }).waitFor();
        assert.equal(fixture.layouts.get('private').revision, 0, 'delayed shared-Yard response is not applied to the personal Yard');
        assert.equal(fixture.writes.at(-1).scope, workspaceId, 'the delayed save remains scoped to its original Yard');
        assert.equal(fixture.preferenceWrites.at(-1).scope, workspaceId,
          'a delayed preference save stays in the Yard where the user made the choice');
        assert.equal(fixture.preferences.get(`layout-user:${workspaceId}`).has('auto:Other items'), false);
        assert.equal(fixture.preferences.get('layout-user:private').has('auto:Other items'), false,
          'the delayed shared choice does not appear in the personal Yard');
        assert.equal(await page.getByRole('heading', { name: 'Special', exact: true }).count(), 0);
        await noHorizontalOverflow(page, 'Narrow custom layout');
      } finally {
        await otherAccountContext?.close();
        await context.close();
        assert.deepEqual(pageErrors, [], 'No uncaught browser page errors');
        assert.deepEqual(fixtureErrors, [], 'No unexpected catalog fixture requests');
        assert.ok(requests.includes('PUT /api/yard/catalog-layout'), 'layout controls use the catalog-layout API');
        assert.equal(requests.some(request => request === 'PUT /api/yard/items'), false);
      }
    });
  } finally {
    await browser?.close();
    await vite?.close();
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    await rm(cacheDir, { recursive: true, force: true });
    if (oldPort === undefined) delete process.env.PORT; else process.env.PORT = oldPort;
    if (oldBase === undefined) delete process.env.BASE_PATH; else process.env.BASE_PATH = oldBase;
  }
});

test('catalog deletion keeps failures in the dialog and removes only the confirmed item', { timeout: 180_000 }, async () => {
  const oldPort = process.env.PORT;
  const oldBase = process.env.BASE_PATH;
  const cacheDir = await mkdtemp(path.join(tmpdir(), 'pipeyard-catalog-delete-vite-'));
  process.env.PORT = '5001';
  process.env.BASE_PATH = '/';
  let vite;
  let browser;
  let releaseServiceFailure;
  let notifyServiceFailure;
  const serviceFailureStarted = new Promise(resolve => { notifyServiceFailure = resolve; });
  const pageErrors = [];
  const fixtureErrors = [];
  const requests = [];
  const deleteRequests = [];
  const deleteResponses = [
    { status: 409, body: { error: 'Protected reference conflict' } },
    { status: 503, body: { error: 'Service unavailable' }, hold: true },
    { status: 204 },
  ];
  const firstItem = item('DELETE_A', 'Fixture catalog item A');
  const secondItem = item('DELETE_B', 'Fixture catalog item B');
  let catalogItems = [firstItem, secondItem];
  const server = createHttpServer(async (req, res) => {
    if (req.url?.startsWith('/api/')) {
      res.writeHead(500);
      res.end('API requests must be intercepted by the isolated catalog deletion browser fixture');
    } else if (req.headers.accept?.includes('text/html')) {
      res.setHeader('Content-Type', 'text/html');
      res.end(await vite.transformIndexHtml(req.url,
        '<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><div id="root"></div><script type="module" src="/tests/fixtures/mobile-entry.tsx"></script></body></html>'));
    } else vite.middlewares(req, res);
  });

  try {
    vite = await createServer({
      root, cacheDir, configFile: `${root}vite.config.ts`, logLevel: 'error',
      resolve: { alias: [
        { find: /^@clerk\/react(?:\/internal)?$/, replacement: clerkFixture },
        { find: '@', replacement: `${root}src` },
      ] },
      server: { middlewareMode: { server }, hmr: { server } },
      optimizeDeps: { entries: [entry] },
      appType: 'custom',
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const origin = `http://127.0.0.1:${server.address().port}`;
    const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ||
      (existsSync('/repl/tools/bin/chromium') ? '/repl/tools/bin/chromium' : undefined);
    browser = await chromium.launch({ executablePath, headless: true, args: ['--no-sandbox'] });
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' });
    const page = await context.newPage();
    page.setDefaultTimeout(15_000);
    page.on('pageerror', error => pageErrors.push(error.message));
    await context.addInitScript(() => localStorage.setItem('layout.signedIn', 'yes'));
    await context.route('**/api/**', async route => {
      const request = route.request();
      const method = request.method();
      const pathname = new URL(request.url()).pathname;
      requests.push(`${method} ${pathname}`);
      try {
        if (method === 'DELETE') {
          deleteRequests.push(pathname);
          const itemId = pathname.split('/').at(-1);
          const response = deleteResponses.shift();
          assert.ok(response, `Unexpected deletion request for ${itemId}`);
          if (response.hold) {
            notifyServiceFailure();
            await new Promise(resolve => { releaseServiceFailure = resolve; });
            releaseServiceFailure = undefined;
          }
          if (response.status === 204) {
            catalogItems = catalogItems.filter(row => row.id !== itemId);
            await route.fulfill({ status: 204 });
          } else {
            await route.fulfill({ status: response.status, json: response.body });
          }
          return;
        }
        const value = pathname === '/api/yard/items'
          ? catalogItems
          : responseFor(request);
        await route.fulfill({ json: value });
      } catch (error) {
        fixtureErrors.push(error.message);
        await route.fulfill({ status: 500, json: { error: error.message } });
      }
    });

    await page.goto(`${origin}/catalog`);
    await groupButton(page, 'Other items').click();
    await page.getByTestId('card-item-DELETE_A').waitFor();
    const confirm = page.getByRole('dialog', { name: 'Remove this catalog item?' });
    const openDeleteA = () => page.getByRole('button', { name: 'Delete Fixture supplier DELETE_A' }).click();
    const openDeleteB = () => page.getByRole('button', { name: 'Delete Fixture supplier DELETE_B' }).click();

    await openDeleteA();
    await confirm.getByText('Fixture supplier · DELETE_A', { exact: true }).waitFor();
    await confirm.getByRole('button', { name: 'Keep item', exact: true }).click();
    await confirm.waitFor({ state: 'detached' });
    assert.deepEqual(deleteRequests, [], 'Cancel does not send a DELETE request');
    assert.equal(await page.getByTestId('card-item-DELETE_A').isVisible(), true, 'Cancelled item remains');

    await openDeleteA();
    await confirm.getByRole('button', { name: 'Remove item', exact: true }).click();
    const conflictAlert = confirm.getByRole('alert');
    await conflictAlert.waitFor();
    const conflictText = await conflictAlert.textContent();
    assert.match(conflictText, /saved counts/i);
    assert.match(conflictText, /photo sets/i);
    assert.match(conflictText, /Yard map pins/i);
    assert.equal(await confirm.isVisible(), true, 'In-use conflict leaves the dialog open');
    assert.equal(await page.getByTestId('card-item-DELETE_A').isVisible(), true, 'In-use conflict keeps the catalog row');
    assert.equal(await page.getByText('Item removed from the catalog.', { exact: true }).count(), 0, 'Conflict is not presented as success');

    await confirm.getByRole('button', { name: 'Try again', exact: true }).click();
    await confirm.getByRole('button', { name: 'Removing…', exact: true }).waitFor();
    await serviceFailureStarted;
    assert.equal(await conflictAlert.count(), 0, 'Retry clears the old error while the request is pending');
    releaseServiceFailure?.();
    const serviceAlert = confirm.getByRole('alert');
    await serviceAlert.waitFor();
    assert.match(await serviceAlert.textContent(), /try again/i);
    assert.equal(await confirm.isVisible(), true, 'Other request failures leave the dialog open');
    assert.equal(await page.getByTestId('card-item-DELETE_A').isVisible(), true, 'Other failures keep the catalog row');
    assert.equal(await page.getByText('Item removed from the catalog.', { exact: true }).count(), 0, 'Other failures are not presented as success');

    await confirm.getByRole('button', { name: 'Keep item', exact: true }).click();
    await confirm.waitFor({ state: 'detached' });
    await openDeleteB();
    assert.equal(await page.getByRole('dialog', { name: 'Remove this catalog item?' }).getByRole('alert').count(), 0, 'A different target has no stale error');
    await page.getByRole('dialog', { name: 'Remove this catalog item?' }).getByRole('button', { name: 'Remove item', exact: true }).click();
    await page.getByTestId('card-item-DELETE_B').waitFor({ state: 'detached' });
    assert.equal(await page.getByTestId('card-item-DELETE_A').isVisible(), true, 'Successful deletion preserves the other catalog row');
    assert.equal(await page.getByText('Item removed from the catalog.', { exact: true }).isVisible(), true, 'Accepted deletion shows success');
    assert.equal(await page.getByRole('dialog', { name: 'Remove this catalog item?' }).count(), 0, 'Accepted deletion closes its confirmation');
    assert.deepEqual(deleteRequests, [
      '/api/yard/items/DELETE_A',
      '/api/yard/items/DELETE_A',
      '/api/yard/items/DELETE_B',
    ], 'Each confirmed request targets only the selected item');
    assert.deepEqual(catalogItems.map(row => row.id), ['DELETE_A'], 'Refresh removes only the accepted item');

    await context.close();
    assert.deepEqual(pageErrors, [], 'No uncaught browser errors');
    assert.deepEqual(fixtureErrors, [], 'No unexpected requests or fixture failures');
    assert.ok(requests.includes('GET /api/yard/items'), 'Catalog reads use the isolated fixture');
    assert.ok(requests.includes('GET /api/yard/items') && requests.filter(value => value === 'GET /api/yard/items').length >= 2,
      'Successful deletion refreshes the catalog through the isolated fixture');
  } finally {
    releaseServiceFailure?.();
    await browser?.close();
    await vite?.close();
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    await rm(cacheDir, { recursive: true, force: true });
    if (oldPort === undefined) delete process.env.PORT; else process.env.PORT = oldPort;
    if (oldBase === undefined) delete process.env.BASE_PATH; else process.env.BASE_PATH = oldBase;
  }
});
