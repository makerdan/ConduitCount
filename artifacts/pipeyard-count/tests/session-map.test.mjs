import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { createServer as createHttpServer } from 'node:http';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { createServer } from 'vite';
import { chromium } from 'playwright';

const root = fileURLToPath(new URL('../', import.meta.url));
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=', 'base64');
const viewport = { lat: 41, lng: -87, zoom: 18 };
const sources = { image: { id: 'image-id', kind: 'image', viewport: null }, satellite: { id: 'satellite-id', kind: 'satellite', viewport } };
const fakeGoogle = `
  const point = (lat, lng) => ({toJSON:()=>({lat,lng})});
  window.__maps = { pans: [], created: [] };
  class FakeMap {
    constructor(element, options) { this.element = element; this.center = options.center; window.__maps.created.push(options); }
    addListener(event, fn) { const click = e => { if (e.target === this.element) fn({latLng:point(42,-88)}); }; this.element.addEventListener(event,click); return {remove:()=>this.element.removeEventListener(event,click)}; }
    getCenter(){return point(this.center.lat,this.center.lng);}
    panTo(next){this.center=next;window.__maps.pans.push(next);}
  }
  class Marker {
    constructor({map, position, title, label}) { this.button = document.createElement('button'); this.button.type = 'button'; this.button.dataset.testid='satellite-marker'; this.button.textContent=title; this.button.dataset.position=JSON.stringify(position); map.element.append(this.button); }
    addListener(event,fn){this.button.addEventListener(event,fn);return {remove:()=>this.button.removeEventListener(event,fn)};}
    setMap(map){if(!map)this.button.remove();}
  }
  window.google = {maps:{Map:FakeMap,Marker}}; window.conduitCountMapsReady();
`;

test('phone and desktop use independent session maps and one-shot opt-in location', { timeout: 90000 }, async () => {
  const oldPort = process.env.PORT, oldBase = process.env.BASE_PATH;
  process.env.PORT = '5001'; process.env.BASE_PATH = '/';
  const cacheDir = await mkdtemp(`${tmpdir()}/pipeyard-session-map-`);
  let vite, browser;
  const server = createHttpServer(async (req, res) => {
    if (req.url === '/' && req.headers.accept?.includes('text/html')) {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.end(await vite.transformIndexHtml('/', '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><div id="root"></div><script type="module" src="/tests/fixtures/session-map-entry.tsx"></script></body></html>'));
    } else vite.middlewares(req, res);
  });
  try {
    vite = await createServer({ root, cacheDir, configFile: `${root}vite.config.ts`, appType: 'custom', logLevel: 'error',
      server: { middlewareMode: { server }, hmr: { server } }, define: { 'import.meta.env.VITE_GOOGLE_MAPS_API_KEY': JSON.stringify('fixture-public-key') },
      optimizeDeps: { entries: [`${root}tests/fixtures/session-map-entry.tsx`] } });
    server.listen(0, '127.0.0.1'); await once(server, 'listening');
    const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || (existsSync('/repl/tools/bin/chromium') ? '/repl/tools/bin/chromium' : undefined);
    browser = await chromium.launch({ executablePath, headless: true, args: ['--no-sandbox'] });
    for (const mobile of [true, false]) {
      const context = await browser.newContext({ viewport: { width: mobile ? 320 : 1200, height: mobile ? 620 : 900 }, isMobile: mobile, hasTouch: mobile });
      const allPins = { A: { image: [], satellite: [] }, B: { image: [], satellite: [] } };
      const writes = [];
      let next = 0;
      let denyPin = false;
      await context.addInitScript(() => {
        window.__geoCalls = 0;
        Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { getCurrentPosition(resolve, reject) {
          window.__geoCalls++;
          window.__finishLocation = (allow) => allow ? resolve({coords:{latitude:40.12,longitude:-89.21}}) : reject({code:1});
        } } });
      });
      await context.route('https://maps.googleapis.com/maps/api/js?**', route => route.fulfill({ contentType: 'application/javascript', body: fakeGoogle }));
      await context.route('**/api/yard/**', async route => {
        assert.equal(route.request().headers()['x-workspace-id'], 'test-yard');
        const pathname = new URL(route.request().url()).pathname;
        const verb = route.request().method();
        const view = pathname.match(/\/sessions\/(A|B)\/maps\/(image|satellite)$/);
        if (view) return route.fulfill({ json: { source: sources[view[2]], pins: allPins[view[1]][view[2]], readOnly: false } });
        if (pathname.endsWith('/maps/image-id/image')) return route.fulfill({ contentType: 'image/png', body: png });
        const mutation = pathname.match(/\/sessions\/(A|B)\/map-sources\/(image|satellite)-id\/pins(?:\/([^/]+))?$/);
        assert.ok(mutation, `unexpected request: ${verb} ${pathname}`);
        const [, sessionId, kind, pinId] = mutation;
        const group = allPins[sessionId][kind];
        const input = verb === 'DELETE' ? null : route.request().postDataJSON();
        writes.push({ verb, sessionId, kind, input });
        if (denyPin) return route.fulfill({ status: 404, json: { error: 'Yard access changed' } });
        if (verb === 'POST') {
          const pin = { ...input, id: `p${++next}`, sessionId, sourceId: sources[kind].id };
          group.push(pin); return route.fulfill({ status: 201, json: pin });
        }
        const index = group.findIndex(pin => pin.id === pinId);
        assert.notEqual(index, -1);
        if (verb === 'DELETE') { group.splice(index, 1); return route.fulfill({ status: 204 }); }
        group[index].coordinates = input; return route.fulfill({ json: group[index] });
      });
      const page = await context.newPage();
      const pageErrors = [];
      page.on('pageerror', error => pageErrors.push(error.message));
      page.setDefaultTimeout(10000);
      await page.goto(`http://127.0.0.1:${server.address().port}/`, { waitUntil: 'domcontentloaded' });
      const button = name => page.getByRole('button', { name, exact: true });
      const hit = async target => mobile ? target.tap() : target.click();
      const image = page.getByRole('img', { name: 'Uploaded Yard site map' });
      const satellite = page.getByTestId('yard-satellite-map');
      const savedList = page.getByRole('list', { name: 'Saved material pins' });
      async function add(source, material) {
        await page.getByLabel('Material for new pin').selectOption(material);
        await hit(button('Add pin'));
        if (source === 'image') {
          await hit(button('Right'));
          await hit(button('Use crosshair position'));
        } else await hit(satellite);
        await savedList.getByRole('button').first().waitFor();
      }
      try {
        for (const [session, material] of [['A','material-1'], ['B','material-2']]) {
          if (session === 'B') await hit(button('Open session B'));
          await hit(button('Open Yard map')); await image.waitFor();
          await add('image', material);
          assert.deepEqual(allPins[session].image[0].coordinates, { kind: 'image', x: 0.55, y: 0.5 });
          await hit(button('Google satellite')); await satellite.waitFor();
          await add('satellite', material);
          assert.deepEqual(allPins[session].satellite[0].coordinates, { kind: 'satellite', lat: 42, lng: -88 });
          const marker = page.getByTestId('satellite-marker'); await marker.waitFor();
          assert.deepEqual(JSON.parse(await marker.getAttribute('data-position')), { lat: 42, lng: -88 });
          assert.match(await marker.textContent(), new RegExp(`Area ${session}`));
          assert.equal(await page.evaluate(() => window.__geoCalls), 0);
          assert.equal(await page.evaluate(() => window.__maps.created.at(-1).mapTypeId), 'satellite');
          assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));
        }
        const imageBoundary = structuredClone(allPins.B.image);
        const satelliteBoundary = structuredClone(allPins.B.satellite);
        const beforeCenter = writes.length;
        await hit(button('Center on my location'));
        await page.evaluate(() => window.__finishLocation(true));
        await page.getByText('Map centered on your location. No pin was added.').waitFor();
        assert.deepEqual(await page.evaluate(() => window.__maps.pans), [{ lat: 40.12, lng: -89.21 }]);
        assert.equal(writes.length, beforeCenter);
        await hit(button('Center on my location'));
        await page.evaluate(() => window.__finishLocation(false));
        await page.getByText('Location permission was denied.', { exact: false }).waitFor();
        await hit(button('Center on my location'));
        await hit(button('Uploaded site map')); await image.waitFor();
        await page.evaluate(() => window.__finishLocation(true));
        assert.deepEqual(await page.evaluate(() => window.__maps.pans), [{ lat: 40.12, lng: -89.21 }]);
        await savedList.getByText(/SKU-2.*Area B/).waitFor();
        await hit(button('Google satellite'));
        await page.getByTestId('satellite-marker').filter({ hasText: /SKU-2.*Area B/ }).waitFor();
        assert.deepEqual(allPins.B.image, imageBoundary);
        assert.deepEqual(allPins.B.satellite, satelliteBoundary);
        await hit(button('Open session A')); await hit(button('Open Yard map')); await image.waitFor();
        await savedList.getByText(/SKU-1.*Area A/).waitFor();
        assert.equal(await savedList.getByText(/Area B/).count(), 0);
        await hit(savedList.getByRole('button').first());
        await hit(button('Move pin 1'));
        await hit(button('Up')); await hit(button('Use crosshair position'));
        await page.getByText('Pin saved.', { exact: true }).waitFor();
        assert.deepEqual(allPins.A.image[0].coordinates, { kind: 'image', x: 0.5, y: 0.45 });
        await hit(button('Remove pin 1')); await page.getByText('Pin removed.', { exact: true }).waitFor();
        assert.deepEqual(allPins.A.image, []);
        assert.equal(allPins.A.satellite.length, 1);
        await hit(button('Google satellite')); await page.getByTestId('satellite-marker').filter({ hasText: /SKU-1.*Area A/ }).waitFor();
        await hit(button('Toggle completed'));
        assert.equal(await button('Add pin').count(), 0);
        assert.equal(await button('Center on my location').isEnabled(), true);

        await hit(button('Toggle completed'));
        const draftMarker = page.getByTestId('satellite-marker').filter({ hasText: 'Unsaved photo pin draft' });
        const confirm = page.getByTestId('button-confirm-photo-pin');
        const beforeDraft = writes.length;
        await hit(button('Open photo suggestion'));
        await draftMarker.waitFor();
        assert.deepEqual(JSON.parse(await draftMarker.getAttribute('data-position')), { lat: 40, lng: -86 });
        assert.match(await page.getByTestId('text-photo-pin-count-location').innerText(), /Area A/);
        assert.equal(await confirm.isDisabled(), true, 'material must be explicitly selected');
        assert.equal(await savedList.getByText(/Unsaved photo pin/).count(), 0);
        await hit(satellite);
        await page.waitForFunction(() => [...document.querySelectorAll('[data-testid=satellite-marker]')]
          .some(marker => marker.textContent === 'Unsaved photo pin draft' && JSON.parse(marker.dataset.position).lat === 42));
        await page.getByLabel('Material for new pin').selectOption('material-2');
        assert.equal(writes.length, beforeDraft, 'viewing, choosing material and adjusting are not writes');
        await hit(confirm);
        await page.getByText('Pin saved.', { exact: true }).waitFor();
        await draftMarker.waitFor({ state: 'hidden' });
        assert.deepEqual(writes.slice(beforeDraft), [{ verb: 'POST', sessionId: 'A', kind: 'satellite',
          input: { itemId: 'material-2', locationId: 'area-A', coordinates: { kind: 'satellite', lat: 42, lng: -88 } } }]);

        await hit(button('Open photo suggestion'));
        await draftMarker.waitFor();
        await hit(button('Discard draft'));
        await draftMarker.waitFor({ state: 'hidden' });
        await hit(button('Open photo suggestion'));
        await draftMarker.waitFor();
        await hit(button('Toggle completed'));
        await draftMarker.waitFor({ state: 'hidden' });
        assert.equal(await confirm.count(), 0);
        await hit(button('Toggle completed'));
        await hit(button('Open photo suggestion'));
        await draftMarker.waitFor();
        await hit(button('Open session B'));
        assert.equal(await confirm.count(), 0);
        assert.equal(writes.length, beforeDraft + 1);
        await hit(button('Open photo suggestion'));
        await draftMarker.waitFor();
        await page.getByLabel('Material for new pin').selectOption('material-2');
        denyPin = true;
        await hit(confirm);
        await page.getByRole('alert').filter({ hasText: 'Yard access changed' }).waitFor();
        await draftMarker.waitFor({ state: 'hidden' });
        assert.deepEqual(allPins.B.satellite, satelliteBoundary);
        assert.deepEqual(pageErrors, []);
      } finally { await context.close(); }
    }
  } finally {
    await browser?.close(); await vite?.close();
    if (server.listening) await new Promise(resolve => server.close(resolve));
    await rm(cacheDir, { recursive: true, force: true });
    if (oldPort === undefined) delete process.env.PORT; else process.env.PORT = oldPort;
    if (oldBase === undefined) delete process.env.BASE_PATH; else process.env.BASE_PATH = oldBase;
  }
});
