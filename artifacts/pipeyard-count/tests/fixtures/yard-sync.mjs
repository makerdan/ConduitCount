import { mkdtemp, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createServer as createHttpServer } from 'node:http';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { expandedCatalogView } from './catalog-view.mjs';

export const yardA = '11111111-1111-4111-8111-111111111111';
export const yardB = '22222222-2222-4222-8222-222222222222';
export const itemId = 'sync-item';
export const sessionId = 'sync-session';

export async function yardSyncFixture(run, { withSecondTab = false } = {}) {
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const clerk = `${root}tests/fixtures/mobile-clerk.tsx`;
  const cacheDir = await mkdtemp(path.join(tmpdir(), 'yard-sync-'));
  const previous = { PORT: process.env.PORT, BASE_PATH: process.env.BASE_PATH };
  process.env.PORT = '5001'; process.env.BASE_PATH = '/';
  let vite, browser;
  const requests = [], errors = [];
  const photoSets = [];
  let revision = 0;
  let uploadedPhotoCount = 0;
  let personalSettings = { defaultCountMethod: null };
  let shouldFailNextPersonalSettingsSave = false;
  let shouldLoseNextPhotoSaveResponse = false;
  const loseNextPhotoSaveResponse = () => { shouldLoseNextPhotoSaveResponse = true; };
  const failNextPersonalSettingsSave = () => { shouldFailNextPersonalSettingsSave = true; };
  const item = { id: itemId, vendor: 'Fixture vendor', sku: 'SYNC-1', description: 'Conduit',
    expandedDescription: null, idNotes: null, images: [], unitLength: 20, liftSizes: [50] };
  let session = { id: sessionId, title: 'Saved sync count', status: 'in_progress',
    countDate: '2026-10-27', countMethod: 'primary_only', currentLocationId: 'primary',
    lines: [], locations: [{ id: 'primary', name: 'Primary location', kind: 'primary', position: 0 }],
    createdAt: '2026-10-27', updatedAt: '2026-10-27' };
  const server = createHttpServer(async (req, res) => {
    if (req.url?.startsWith('/fake-upload/')) {
      res.writeHead(200);
      res.end();
    } else if (req.headers.accept?.includes('text/html')) {
      res.setHeader('Content-Type', 'text/html');
      res.end(await vite.transformIndexHtml(req.url, '<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><div id="root"></div><script type="module" src="/tests/fixtures/mobile-entry.tsx"></script></body></html>'));
    } else vite.middlewares(req, res);
  });
  try {
    vite = await createServer({ root, cacheDir, configFile: `${root}vite.config.ts`, logLevel: 'error',
      resolve: { alias: [{ find: /^@clerk\/react(?:\/internal)?$/, replacement: clerk }, { find: '@', replacement: `${root}src` }] },
      server: { middlewareMode: { server }, hmr: { server } },
      optimizeDeps: { entries: [`${root}tests/fixtures/mobile-entry.tsx`] }, appType: 'custom' });
    server.listen(0, '127.0.0.1'); await once(server, 'listening');
    const origin = `http://127.0.0.1:${server.address().port}`;
    browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ||
      ['/repl/tools/bin/chromium', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(p => existsSync(p)),
      args: ['--no-sandbox', '--disable-dev-shm-usage'] });
    const context = await browser.newContext();
    const handleApi = async route => {
      const request = route.request(), pathname = new URL(request.url()).pathname;
      const scope = request.headers()['x-workspace-id'] ?? null;
      const method = request.method();
      const entry = { pathname, scope, method, data: request.postDataJSON(), baseline: request.headers()['if-match'] };
      requests.push(entry);
      let json;
      if (method !== 'GET') {
        if (pathname === '/api/yard/personal-settings') {
          if (shouldFailNextPersonalSettingsSave) {
            shouldFailNextPersonalSettingsSave = false;
            await route.fulfill({ status: 503, json: { error: 'Personal settings service unavailable' } });
            return;
          }
          personalSettings = { defaultCountMethod: entry.data.defaultCountMethod };
          json = personalSettings;
        } else if (method === 'POST' && pathname === '/api/yard/sessions') {
          const names = entry.data.areaNames ?? [];
          session = {
            ...session,
            id: 'created-session',
            title: entry.data.title ?? 'New count',
            countDate: entry.data.countDate,
            countMethod: entry.data.countMethod,
            currentLocationId: names.length ? 'created-area-0' : 'created-primary',
            locations: [
              ...names.map((name, index) => ({ id: `created-area-${index}`, name, kind: 'area', position: index })),
              { id: 'created-primary', name: 'Primary location', kind: 'primary', position: names.length },
            ],
          };
          json = session;
        } else if (method === 'PATCH' && pathname === `/api/yard/sessions/${session.id}`) {
          Object.assign(session, entry.data);
          json = session;
        } else if (pathname === '/api/yard/items') json = { ...item, ...entry.data };
        else if (pathname === `/api/yard/sessions/${sessionId}/locations/primary/items/${itemId}`) {
          const saved = session.lines.find(line => line.locationId === 'primary' && line.itemId === itemId);
          if (entry.baseline !== JSON.stringify(saved?.revision ?? saved?.updatedAt ?? 'absent')) {
            return route.fulfill({ status: 409, json: { code: 'count_conflict', error: 'Saved values changed' } });
          }
          if (method === 'DELETE') {
            session.lines = session.lines.filter(line => line !== saved);
            return route.fulfill({ status: 204, body: '' });
          }
          json = { ...entry.data, id: 'saved-line', itemId, locationId: 'primary', revision: String(++revision),
            totalPieces: entry.data.primarySingles, totalLinearFeet: entry.data.primarySingles * 20 };
          session.lines = [...session.lines.filter(line => line !== saved), json];
        } else if (method === 'POST' && pathname === `/api/yard/sessions/${session.id}/photo-sets`) {
          const captureId = request.headers()['idempotency-key'];
          const existing = captureId && photoSets.find(set => set.id === captureId);
          if (existing) return route.fulfill({ status: 201, json: existing });
          json = {
            id: captureId ?? `photo-set-${photoSets.length + 1}`,
            sessionId: session.id,
            ...entry.data,
            revision: String(++revision),
            appliedTotals: [],
            appliedCountKind: null,
            createdAt: '2026-10-27T00:00:00.000Z',
            updatedAt: '2026-10-27T00:00:00.000Z',
          };
          photoSets.push(json);
        } else if (method === 'PUT' && pathname.startsWith('/api/yard/photo-sets/')) {
          const id = pathname.split('/').at(-1);
          const photoSet = photoSets.find(set => set.id === id);
          if (!photoSet) return route.fulfill({ status: 404, json: { error: 'Photo set not found' } });
          Object.assign(photoSet, entry.data, { updatedAt: '2026-10-27T00:01:00.000Z', revision: String(++revision) });
          if (shouldLoseNextPhotoSaveResponse) {
            shouldLoseNextPhotoSaveResponse = false;
            return route.abort('connectionreset');
          }
          json = photoSet;
        } else if (method === 'POST' && pathname.startsWith('/api/yard/photo-sets/') && pathname.endsWith('/apply')) {
          const id = pathname.split('/').at(-2);
          const photoSet = photoSets.find(set => set.id === id);
          if (!photoSet) return route.fulfill({ status: 404, json: { error: 'Photo set not found' } });
          const totals = new Map();
          for (const pin of photoSet.pins) totals.set(pin.itemId, (totals.get(pin.itemId) ?? 0) + pin.quantity);
          const previous = new Map(photoSet.appliedTotals.map(total => [total.itemId, total.quantity]));
          for (const item of new Set([...previous.keys(), ...totals.keys()])) {
            const line = session.lines.find(entry => entry.itemId === item && entry.locationId === photoSet.locationId);
            const primarySingles = (line?.primarySingles ?? 0) + (totals.get(item) ?? 0) - (previous.get(item) ?? 0);
            const next = {
              itemId: item,
              locationId: photoSet.locationId,
              primarySingles,
              primaryBundleCount: line?.primaryBundleCount ?? 0,
              primaryBundleSize: line?.primaryBundleSize ?? 5,
              overstockSingles: line?.overstockSingles ?? 0,
              overstockLifts: line?.overstockLifts ?? [],
              damagedSingles: line?.damagedSingles ?? 0,
              entryNote: line?.entryNote ?? '',
              entryPhotos: line?.entryPhotos ?? [],
              unitLengthSnapshot: line?.unitLengthSnapshot ?? 20,
              revision: String(++revision),
              totalPieces: primarySingles + (line?.primaryBundleCount ?? 0) * (line?.primaryBundleSize ?? 5)
                + (line?.overstockSingles ?? 0) + (line?.damagedSingles ?? 0),
              totalLinearFeet: primarySingles * 20,
            };
            session.lines = [...session.lines.filter(entry => !(entry.itemId === item && entry.locationId === photoSet.locationId)), next];
          }
          photoSet.appliedTotals = [...totals].map(([itemId, quantity]) => ({ itemId, quantity }));
          photoSet.appliedCountKind = 'primarySingles';
          json = { photoSet, appliedTotals: photoSet.appliedTotals };
        } else if (method === 'DELETE' && pathname.startsWith('/api/yard/photo-sets/')) {
          const id = pathname.split('/').at(-1);
          const index = photoSets.findIndex(set => set.id === id);
          if (index >= 0) photoSets.splice(index, 1);
          return route.fulfill({ status: 204, body: '' });
        } else if (method === 'POST' && pathname === '/api/storage/uploads/request-url') {
          const index = ++uploadedPhotoCount;
          json = { uploadURL: `${origin}/fake-upload/${index}`, objectPath: `/objects/uploads/photo-${index}` };
        } else {
          errors.push(`Unexpected write ${method} ${pathname}`);
          return route.fulfill({ status: 500, json: { error: 'Unexpected write' } });
        }
      } else if (pathname.startsWith('/api/storage/')) {
        return route.fulfill({ status: 200, contentType: 'image/png', body: Buffer.from('') });
      } else if (pathname === '/api/yard/me') json = { role: 'user' };
      else if (pathname === '/api/yard/personal-name') json = { name: 'Company Yard' };
      else if (pathname === '/api/yard/personal-settings') json = personalSettings;
      else if (pathname === '/api/yard/catalog-group-preferences') json = expandedCatalogView;
      else if (pathname === '/api/yard/catalog-layout') json = {
        revision: 0,
        layout: { groups: [], assignments: [], groupOrderMode: 'default', groupOrder: [], itemOrders: [] },
      };
      else if (pathname === '/api/yard/workspaces') json = [yardA, yardB].map((id, i) =>
        ({ id, name: `${i ? 'B' : 'A'} workspace exact`, role: 'owner', memberCount: 1 }));
      else if (pathname.endsWith('/members') || pathname.endsWith('/invitations')) json = [];
      else if (pathname.endsWith('/private-copy')) json = { imported: true };
      else if (pathname === `/api/yard/sessions/${session.id}/photo-sets`) json = photoSets.filter(set => set.sessionId === session.id);
      else if (pathname === '/api/yard/items') json = [item];
      else if (pathname === '/api/yard/items/supplied') json = [];
      else if (pathname === `/api/yard/sessions/${session.id}`) json = session;
      else if (pathname === '/api/yard/sessions') json = [{ ...session, title: scope === yardB ? 'B saved count' : 'A saved count' }];
      else if (pathname === '/api/yard/summary') json = { catalogItemCount: 1, activeSessionCount: 1, totalPieces: 0 };
      else {
        errors.push(`Unexpected read ${pathname}`);
        return route.fulfill({ status: 500, json: { error: 'Unexpected read' } });
      }
      await route.fulfill({ json });
    };
    await context.route('**/api/**', handleApi);
    const newDevice = async ({ yard = yardA, userId = 'layout-user', signedIn = true } = {}) => {
      const device = await browser.newContext();
      await device.addInitScript(({ yard, userId, signedIn }) => {
        if (signedIn) localStorage.setItem('layout.signedIn', 'yes');
        localStorage.setItem('layout.userId', userId);
        if (!localStorage.getItem('pipeyard.activeWorkspaceId')) localStorage.setItem('pipeyard.activeWorkspaceId', yard);
      }, { yard, userId, signedIn });
      await device.route('**/api/**', handleApi);
      const page = await device.newPage();
      page.on('pageerror', error => errors.push(error.stack || error.message));
      return { device, page };
    };
    const first = await context.newPage();
    const second = withSecondTab ? await context.newPage() : undefined;
    for (const page of second ? [first, second] : [first]) {
      page.setDefaultTimeout(15000);
      page.setDefaultNavigationTimeout(45000);
      page.on('pageerror', error => errors.push(error.stack || error.message));
    }
    await first.goto(origin, { waitUntil: 'domcontentloaded' });
    await first.evaluate(id => {
      localStorage.setItem('layout.signedIn', 'yes');
      localStorage.setItem('pipeyard.activeWorkspaceId', id);
    }, yardA);
    await first.goto(`${origin}/sessions`, { waitUntil: 'domcontentloaded' });
    await second?.goto(`${origin}/sessions`, { waitUntil: 'domcontentloaded' });
    await first.getByTestId('button-yard-menu').filter({ hasText: 'A workspace exact' }).waitFor();
    await second?.getByTestId('button-yard-menu').filter({ hasText: 'A workspace exact' }).waitFor();
    const select = async (page, id) => {
      await page.getByTestId('button-yard-menu').click();
      await page.getByTestId(`yard-choice-${id ?? 'personal'}`).click();
    };
    await run({ first, second, origin, select, requests, errors, context, newDevice, failNextPersonalSettingsSave, loseNextPhotoSaveResponse,
      photoSets, configureSession: patch => Object.assign(session, patch) });
  } catch (error) {
    console.error('Yard synchronization fixture failure:', error, 'Browser errors:', errors);
    throw error;
  } finally {
    await browser?.close(); await vite?.close();
    server.closeAllConnections();
    if (server.listening) await new Promise(resolve => server.close(resolve));
    await rm(cacheDir, { recursive: true, force: true });
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }
}
