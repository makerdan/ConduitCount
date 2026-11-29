import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { once } from "node:events";
import { createServer as createHttpServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { createServer as createViteServer } from "vite";
import { yardSyncFixture, yardA, yardB, itemId as syncItem, sessionId as syncSession } from './fixtures/yard-sync.mjs';
import { installBarcodeCamera } from './fixtures/barcode-camera.mjs';
import { expandedCatalogView } from './fixtures/catalog-view.mjs';
import { hasUnsavedCountEntryDraft } from "../src/lib/count-entry.ts";
import { readGalleryLocation } from "../src/lib/photo-pin-location.ts";
import {
  canMoveToCountLocation,
  countDraftKey,
  countLocationItemKey,
  nextNumberedAreaName,
  orderCountLocations,
} from "../src/lib/count-areas.ts";
import {
  calculateCountEntryPieces,
  countAfterBundleToggle,
  filterUncountedSessionProgress,
  getPhotoCountDeltas,
  getCountSessionProgress,
  searchCountCatalogItems,
  searchCountSessionProgress,
  validateCountEntryForm,
} from "../src/lib/count-entry.ts";
import { filterAdminCatalogItems } from "../src/lib/admin-catalog.ts";
import {
  addSuppliedCatalogBatch,
  clearVisibleSuppliedCatalogItems,
  filterAvailableSuppliedItems,
  filterCatalogItems,
  groupSuppliedCatalogByVendor,
  selectVisibleSuppliedCatalogItems,
  suppliedCatalogKey,
  toggleSuppliedCatalogSelection,
} from "../src/lib/supplied-catalog.ts";

const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
const admin = readFileSync(new URL("../src/Admin.tsx", import.meta.url), "utf8");
const styles = readFileSync(new URL("../src/index.css", import.meta.url), "utf8");
const suppliedChooserStart = app.indexOf('{suppliedPickerOpen && <Modal');
const suppliedChooserEnd = app.indexOf('<section className="mt-8 border-t', suppliedChooserStart);
const suppliedChooser = app.slice(suppliedChooserStart, suppliedChooserEnd);
const sessionPageStart = app.indexOf("function SessionPage()");
const sessionPageEnd = app.indexOf("function EmptyCountSession", sessionPageStart);
const sessionPage = app.slice(sessionPageStart, sessionPageEnd);

test("sessions overview keeps two responsive cards while Show stats keeps session-scoped pieces", { timeout: 120_000 }, async () => {
  await yardSyncFixture(async ({ first, context, origin, configureSession, errors }) => {
    const yardPieces = 9876, sessionPieces = 37;
    configureSession({ lines: [{
      itemId: syncItem, locationId: 'primary', primarySingles: sessionPieces,
      primaryBundleCount: 0, primaryBundleSize: null, overstockSingles: 0,
      overstockLifts: [], damagedSingles: 0, totalPieces: sessionPieces,
      totalLinearFeet: sessionPieces * 20, unitLengthSnapshot: 20,
    }] });
    let releaseSummary;
    const summaryReady = new Promise(resolve => { releaseSummary = resolve; });
    await context.route('**/api/yard/summary', async route => {
      await summaryReady;
      await route.fulfill({ json: { catalogItemCount: 1, activeSessionCount: 1, totalPieces: yardPieces } });
    });
    const assertLayout = async (grid, width) => {
      await first.setViewportSize({ width, height: 900 });
      assert.equal(await grid.locator(':scope > *').count(), 2);
      const [a, b] = await grid.locator(':scope > *').evaluateAll(cards =>
        cards.map(card => { const { x, y, width } = card.getBoundingClientRect(); return { x, y, width }; }));
      assert.ok(Math.abs(a.width - b.width) < 1, 'cards have balanced widths');
      if (width < 640) {
        assert.equal(a.x, b.x);
        assert.ok(b.y > a.y, 'mobile cards stack');
      } else {
        assert.equal(a.y, b.y);
        assert.ok(b.x > a.x, 'desktop cards share a row');
      }
      assert.equal(await first.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    };
    try {
      await first.goto(`${origin}/sessions`);
      const loading = first.getByTestId('sessions-summary-loading');
      await loading.waitFor();
      for (const width of [390, 1280]) await assertLayout(loading, width);
    } finally { releaseSummary(); }
    const summary = first.getByTestId('sessions-summary');
    await summary.waitFor();
    assert.deepEqual(await summary.locator(':scope > *').allTextContents(), ['Catalog items1', 'Sessions in progress1']);
    assert.equal(await first.getByText('Pieces counted', { exact: true }).count(), 0);
    assert.doesNotMatch(await summary.textContent(), /9,876|9876/);
    for (const width of [390, 1280]) await assertLayout(summary, width);
    await first.getByRole('link').filter({ hasText: 'A saved count' }).click();
    const toggle = first.getByTestId('button-toggle-session-stats');
    await toggle.waitFor();
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
    assert.equal(await first.getByText('Combined pieces', { exact: true }).count(), 0);
    await toggle.click();
    assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
    const pieces = first.getByText('Combined pieces', { exact: true }).locator('../..');
    assert.match(await pieces.textContent(), /Combined pieces37$/);
    assert.doesNotMatch(await pieces.textContent(), /9,876|9876/);
    await toggle.click();
    assert.equal(await first.getByText('Combined pieces', { exact: true }).count(), 0);
    assert.deepEqual(errors, []);
  });
});

test("date-only count dates stay fixed while saved timestamps use the local date", () => {
  const moduleUrl = new URL("../src/lib/date-label.ts", import.meta.url).href;
  const script = `
    import { dateLabel } from ${JSON.stringify(moduleUrl)};
    const options = { month: "short", day: "numeric", year: "numeric" };
    const dateOnly = "2026-11-21";
    const timestamp = "2026-11-21T01:30:00.000Z";
    console.log(JSON.stringify({
      dateOnly: dateLabel(dateOnly),
      expectedDateOnly: new Date(dateOnly + "T00:00:00").toLocaleDateString(undefined, options),
      timestamp: dateLabel(timestamp),
      expectedTimestamp: new Date(timestamp).toLocaleDateString(undefined, options),
    }));
  `;
  const inTimezone = timezone => JSON.parse(execFileSync(
    process.execPath,
    ["--experimental-strip-types", "--input-type=module", "-e", script],
    { encoding: "utf8", env: { ...process.env, TZ: timezone } },
  ));
  const west = inTimezone("America/Los_Angeles");
  const east = inTimezone("Pacific/Auckland");

  assert.equal(west.dateOnly, west.expectedDateOnly);
  assert.equal(east.dateOnly, east.expectedDateOnly);
  assert.equal(west.dateOnly, east.dateOnly, "the chosen calendar day is stable across UTC offsets");
  assert.equal(west.timestamp, west.expectedTimestamp);
  assert.equal(east.timestamp, east.expectedTimestamp);
  assert.notEqual(west.timestamp, east.timestamp, "timestamps retain their local-date presentation");
});

test("a copied private photo link opens only its exact saved set for a teammate in the correct Yard", { timeout: 120_000 }, async () => {
  await yardSyncFixture(async ({ first, context, origin, newDevice, photoSets, configureSession, requests, errors }) => {
    const linkedId = '2d757373-c4fc-4153-bfd3-993ea8d13f1c';
    const distractorId = 'a4d001a5-0c25-40c5-94ce-29065df95b35';
    const emptyId = '3eebc8b6-1aaf-4044-9fd1-6fa6762816ff';
    const rackId = 'bfb3cf04-544b-4f97-bae4-a7fbcef99bb6';
    const photoPath = '/objects/uploads/exact-review.png';
    const sessionPath = `/api/yard/sessions/${syncSession}`;
    const photoListPath = `${sessionPath}/photo-sets`;
    configureSession({ locations: [
      { id: 'primary', name: 'Primary location', kind: 'primary', position: 0 },
      { id: rackId, name: 'West Rack 7', kind: 'area', position: 1 },
    ] });
    const set = (id, title, locationId, file, pins = []) => ({
      id, sessionId: syncSession, title, locationId, pins, compositionMode: 'horizontal',
      photos: file ? [{ objectPath: file, position: 0, x: 0, y: 0, width: 100, height: 100 }] : [],
      appliedTotals: [], appliedCountKind: null, updatedAt: '2026-10-27T00:00:00.000Z',
    });
    photoSets.push(
      set(distractorId, 'Different saved set', 'primary', '/objects/uploads/not-linked.png'),
      set(linkedId, 'West Rack conduit evidence', rackId, photoPath, [
        { id: 'linked-pin', itemId: syncItem, label: 'Manual bundle', quantity: 12, x: 50, y: 50 },
      ]),
      set(emptyId, 'Empty saved set', rackId, null),
    );
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await first.goto(`${origin}/sessions/${syncSession}`);
    await first.getByTestId(`button-copy-photo-review-link-${linkedId}`).click();
    await first.getByTestId(`status-photo-review-link-${linkedId}`).waitFor();
    assert.equal(await first.getByTestId(`button-copy-photo-review-link-${emptyId}`).count(), 0);
    const link = await first.evaluate(() => navigator.clipboard.readText());
    assert.equal(link, `${origin}/photo-review/${yardA}/${syncSession}/${linkedId}`);

    const watch = page => {
      const seen = [];
      page.on('request', req => {
        const { pathname } = new URL(req.url());
        if (pathname.startsWith('/api/')) seen.push({ path: pathname, method: req.method(), headers: req.headers() });
      });
      return seen;
    };
    const teammate = await newDevice({ userId: 'review-teammate' });
    const allowed = watch(teammate.page);
    await teammate.page.goto(link);
    const review = teammate.page.getByTestId('saved-photo-review');
    await review.waitFor();
    assert.equal(await review.getByTestId('text-photo-review-set-title').textContent(), 'West Rack conduit evidence');
    assert.equal(await review.getByTestId('text-photo-review-location').textContent(), 'Saved location: West Rack 7');
    assert.match(await review.getByTestId('list-linked-photo-pins').textContent(), /Manual bundle: 12 pcs/);
    assert.equal(await review.getByText('Different saved set').count(), 0);
    assert.match(await review.getByTestId('img-linked-pile-photo-0').getAttribute('src'), /exact-review\.png/);
    assert.deepEqual(allowed.filter(req => req.path.startsWith('/api/storage/')).map(req => req.path), [`/api/storage${photoPath}`]);
    for (const path of [sessionPath, photoListPath]) {
      const read = allowed.find(req => req.path === path);
      assert.equal(read?.headers['x-workspace-id'], yardA);
      assert.equal(read?.headers['x-count-scope'], 'selected');
    }

    const missing = watch(teammate.page);
    await teammate.page.goto(link.replace(linkedId, emptyId));
    await teammate.page.getByTestId('status-photo-review-unavailable').waitFor();
    assert.equal(await teammate.page.getByTestId('saved-photo-review').count(), 0);
    assert.ok(missing.some(req => req.path === photoListPath));
    assert.ok(missing.every(req => !req.path.startsWith('/api/storage/')));

    for (const { yard, revoked } of [{ yard: yardB, revoked: false }, { yard: yardA, revoked: true }]) {
      const denied = await newDevice({ yard, userId: revoked ? 'removed-member' : 'wrong-yard-member' });
      if (revoked) await denied.device.route(`**${sessionPath}`, route => route.fulfill({ status: 404, json: { error: 'Session not found' } }));
      const seen = watch(denied.page);
      await denied.page.goto(link);
      await denied.page.getByTestId('status-photo-review-unavailable').waitFor();
      assert.equal(await denied.page.getByText('West Rack conduit evidence', { exact: true }).count(), 0);
      assert.equal(await denied.page.getByText(/West Rack 7/).count(), 0);
      assert.equal(await denied.page.getByTestId('img-linked-pile-photo-0').count(), 0);
      assert.equal(await denied.page.evaluate(() => localStorage.getItem('pipeyard.activeWorkspaceId')), yard);
      assert.equal(seen.some(req => req.path === sessionPath), revoked);
      assert.ok(seen.every(req => req.path !== photoListPath && !req.path.startsWith('/api/storage/') && req.method === 'GET'));
      await denied.device.close();
    }

    const signedOut = await newDevice({ signedIn: false });
    const anonymous = watch(signedOut.page);
    await signedOut.page.goto(link);
    const signIn = signedOut.page.getByTestId('link-sign-in-photo-review');
    await signIn.waitFor();
    const returnTo = new URL(await signIn.getAttribute('href'), origin).searchParams.get('redirect_url');
    assert.equal(new URL(returnTo, origin).href, link);
    assert.deepEqual(anonymous, []);
    assert.ok([...allowed, ...missing, ...requests].every(req => req.method === 'GET'), 'copying and following the link do not save or apply');
    assert.deepEqual(errors, []);
  });
});

test("catalog bundle editor previews, saves, reloads and clears the exact footage", { timeout: 90000 }, async () => {
  await yardSyncFixture(async ({ first, context, origin, errors }) => {
    const items = [];
    const writes = [];
    await context.route('**/api/yard/items**', async route => {
      const request = route.request();
      const { pathname } = new URL(request.url());
      if (pathname === '/api/yard/items' && request.method() === 'GET') return route.fulfill({ json: items });
      if (pathname === '/api/yard/items' && request.method() === 'POST') {
        const data = request.postDataJSON();
        const id = `bundle-item-${items.length + 1}`;
        writes.push(data);
        const item = { id, bundleSize: null, ...data };
        items.push(item);
        return route.fulfill({ status: 201, json: item });
      }
      if (pathname === '/api/yard/items/bundle-item-1' && request.method() === 'PATCH') {
        const data = request.postDataJSON();
        writes.push(data);
        Object.assign(items[0], data);
        return route.fulfill({ json: items[0] });
      }
      return route.fallback();
    });
    await first.goto(`${origin}/catalog`);
    const add = async (sku, description) => {
      await first.getByTestId('button-add-item').click();
      await first.getByTestId('input-item-vendor').fill('Bundle fixture');
      await first.getByTestId('input-item-sku').fill(sku);
      await first.getByTestId('input-item-description').fill(description);
      await first.getByTestId('select-item-length').selectOption('10');
    };
    await add('EMT12', '½″ EMT conduit');
    const size = first.getByTestId('input-item-bundle-size');
    const length = first.getByTestId('select-item-length');
    const preview = first.getByTestId('output-item-bundle-feet');
    const save = first.getByTestId('button-save-item');
    const expectFeet = text => preview.getByText(text, { exact: true }).waitFor();
    await expectFeet('Not set');
    await size.fill('1.5');
    await save.click();
    await first.getByRole('alert').getByText(/positive whole number/).waitFor();
    assert.equal(writes.length, 0);
    await size.fill('4');
    await expectFeet('40 ft');
    await size.fill('5');
    await expectFeet('50 ft');
    await length.selectOption('16');
    await expectFeet('80 ft');
    await length.selectOption('20');
    await expectFeet('100 ft');
    await save.click();
    await save.waitFor({ state: 'hidden' });
    assert.equal(writes[0].bundleSize, 5);
    const shownFeet = first.getByTestId('bundle-feet-bundle-item-1');
    await first.reload();
    await shownFeet.getByText('100 ft', { exact: true }).waitFor();
    const edit = first.getByTestId('button-edit-item-bundle-item-1');
    await edit.click();
    assert.equal(await size.inputValue(), '5');
    await length.selectOption('16');
    await expectFeet('80 ft');
    await save.click();
    await shownFeet.getByText('80 ft', { exact: true }).waitFor();
    assert.equal(Object.hasOwn(writes[1], 'bundleSize'), false);
    await edit.click();
    assert.equal(await size.inputValue(), '5');
    await size.fill('');
    await expectFeet('Not set');
    await save.click();
    await save.waitFor({ state: 'hidden' });
    assert.equal(writes[2].bundleSize, null);
    await first.reload();
    await first.getByTestId('bundle-size-bundle-item-1').getByText('Not set', { exact: true }).waitFor();
    await first.getByTestId('emt-tape-bundle-item-1').getByText('Black', { exact: true }).waitFor();
    assert.equal(await shownFeet.count(), 0);
    await add('LEGACY', 'Unmarked conduit');
    await save.click();
    await first.getByTestId('bundle-size-bundle-item-2').getByText('Not set', { exact: true }).waitFor();
    assert.equal(Object.hasOwn(writes[3], 'bundleSize'), false);
    assert.deepEqual(errors, []);
  });
});

test("yard PDF downloads only saved quantities and opt-in protected evidence", { timeout: 180000 }, async () => {
  await yardSyncFixture(async ({ first, context, origin, errors }) => {
    const id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const rack = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
    const photosRead = [];
    const protectedPath = name => `/objects/uploads/${name}`;
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR4nGMwjHPFihiGlgQAsPQ1AbHs6DIAAAAASUVORK5CYII=', 'base64');
    let long = false, setsRead = 0;
    const items = Array.from({ length: 26 }, (_, i) => ({
      id: `report-item-${i}`, vendor: 'Exact Supply', sku: `REPORT-${String(i).padStart(2, '0')}`,
      description: i === 2 ? `${'A long saved stock description. '.repeat(30)}${'W'.repeat(100)} DescriptionTail` : 'Conduit',
      unitLength: 90, liftSizes: [], images: [],
    }));
    const line = (i, location, qty, length, more = {}) => ({
      itemId: items[i].id, locationId: location, locationName: location ? 'Rack North' : 'Primary location',
      locationKind: location ? 'area' : 'primary', unitLengthSnapshot: length,
      totalPieces: qty, totalLinearFeet: qty * length, primarySingles: qty,
      primaryBundleCount: 0, primaryBundleSize: 5, overstockSingles: 0, overstockLifts: [],
      damagedSingles: 0, entryNote: '', entryPhotos: [], ...more,
    });
    await context.route('**/api/**', async route => {
      const { pathname, searchParams } = new URL(route.request().url());
      if (pathname === `/api/yard/sessions/${id}`) return route.fulfill({ json: {
        id, title: 'north-yard: “a ConduitCount walk” w/ EMT & PVC', countDate: '2026-11-19', status: 'in_progress',
        countMethod: 'areas_first', currentLocationId: null, updatedAt: '2026-11-19', mapPins: [],
        locations: [{ id: null, name: 'Primary location', kind: 'primary', position: 0 },
          { id: rack, name: 'Rack North', kind: 'area', position: 1, shelfId: rack }],
        lines: [
          line(0, null, 3, 10.125, { entryPhotos: [protectedPath('saved-entry')] }),
          line(1, rack, 0, 12),
          ...(long ? items.slice(2).map((_, i) => line(i + 2, rack, 1, 10, i === 0
            ? { entryNote: `${'Saved paragraph wraps across lines. '.repeat(120)}NoteTail`, entryPhotos: [protectedPath('missing-photo')] } : {})) : []),
        ],
      } });
      if (pathname === '/api/yard/items') return route.fulfill({ json: long ? items : items.slice(0, 2) });
      if (pathname === `/api/yard/sessions/${id}/photo-sets`) {
        // Count requests made by the export itself, not the open editor's live refresh.
        if (route.request().headers()['x-count-scope'] === 'selected') return route.fulfill({ json: [] });
        setsRead++;
        if (!long) return route.fulfill({ json: [] });
        return route.fulfill({ json: [
          { sessionId: id, locationId: rack, title: 'Rack photo set', photos: [
            { objectPath: protectedPath('saved-set'), position: 0 }, { objectPath: protectedPath('corrupt-photo'), position: 1 },
          ] },
          { sessionId: 'foreign', locationId: rack, title: 'Foreign evidence', photos: [{ objectPath: protectedPath('foreign-photo'), position: 0 }] },
        ] });
      }
      if (pathname.startsWith('/api/storage/objects/')) {
        if (!searchParams.has('reportSessionId')) return route.fulfill({ status: 404 });
        photosRead.push({ pathname, id: searchParams.get('reportSessionId'), yard: route.request().headers()['x-workspace-id'] });
        if (pathname.endsWith('missing-photo')) return route.fulfill({ status: 404 });
        return route.fulfill({ contentType: 'image/png', body: pathname.endsWith('corrupt-photo') ? Buffer.from('invalid') : png });
      }
      if (pathname.endsWith('/map')) return route.fulfill({ json: { source: null, pins: [], readOnly: false } });
      return route.fallback();
    });
    const download = async (format, includePhotos = false) => {
      await first.getByTestId('button-export-menu').click();
      const pending = first.waitForEvent('download', { timeout: 45000 });
      await first.getByTestId(`button-export-${format}`).click();
      if (format === 'pdf') {
        const checkbox = first.getByTestId('checkbox-report-photos');
        assert.equal(await checkbox.isChecked(), false);
        if (includePhotos) await checkbox.check();
      }
      if (format === 'pdf') await first.getByTestId('button-download-report-pdf').click();
      return readFile(await (await pending).path());
    };
    const { getDocument, OPS } = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const readPdf = async bytes => {
      const task = getDocument({ data: new Uint8Array(bytes) });
      try {
        const pdf = await task.promise;
        const pages = await Promise.all(Array.from({ length: pdf.numPages }, (_, i) => pdf.getPage(i + 1)));
        const text = await Promise.all(pages.map(async page =>
          (await page.getTextContent()).items.map(item => item.str).join(' ').replace(/\s+/g, ' ')));
        const links = (await Promise.all(pages.map(page => page.getAnnotations()))).flat().filter(annotation => annotation.subtype === 'Link');
        const destinations = await Promise.all(links.filter(link => typeof link.dest === 'string').map(async link => {
          const target = await pdf.getDestination(link.dest);
          return [link.dest, await pdf.getPageIndex(target[0])];
        }));
        const images = (await Promise.all(pages.map(page => page.getOperatorList()))).flatMap(list => list.fnArray)
          .filter(code => [OPS.paintImageXObject, OPS.paintInlineImageXObject].includes(code)).length;
        return { text, links, destinations, images };
      } finally { await task.destroy(); }
    };
    // The existing spreadsheet writer emits stored ZIP entries. Read the XML rather
    // than treating the downloaded file name or size as evidence of numeric parity.
    const sheetXml = (bytes, filename) => {
      for (let offset = 0; bytes.readUInt32LE(offset) === 0x04034b50;) {
        const size = bytes.readUInt32LE(offset + 18), length = bytes.readUInt16LE(offset + 26);
        const start = offset + 30 + length + bytes.readUInt16LE(offset + 28);
        if (bytes.toString('utf8', offset + 30, offset + 30 + length) === filename) return bytes.toString('utf8', start, start + size);
        offset = start + size;
      }
      throw new Error(`Missing sheet ${filename}`);
    };
    await first.goto(`${origin}/sessions/${id}`);
    await first.getByRole('heading', { level: 1, name: 'North-Yard: “A ConduitCount Walk” W/ EMT & PVC', exact: true }).waitFor();
    await first.getByTestId('input-session-item-search').fill('REPORT-00');
    await first.getByTestId('option-session-item-report-item-0').click();
    await first.getByTestId('input-primary-singles-report-item-0').fill('987654');
    await first.getByTestId('photo-pile-counter').waitFor();
    const editorPhotoReads = setsRead;
    const [xlsx, ods] = ['xl/worksheets/sheet1.xml', 'content.xml'];
    const xlsxBefore = sheetXml(await download('xlsx'), xlsx), odsBefore = sheetXml(await download('ods'), ods);
    const compact = await readPdf(await download('pdf'));
    assert.equal(compact.text.length, 1);
    assert.match(compact.text[0], /A workspace exact.*2026-11-19.*IN PROGRESS.*TOTAL PIECES.*3.*TOTAL LINEAR FEET.*30\.375 ft/);
    assert.match(compact.text[0], /north-yard: “a ConduitCount walk” w\/ EMT & PVC/);
    assert.match(compact.text[0], /Rack North.*Subtotal: 0 pieces \/ 0 ft.*REPORT-01/);
    assert.match(compact.text[0], /REPORT-00.*10\.125 ft stock length/);
    assert.doesNotMatch(compact.text[0], /987654|Photo evidence appendix/);
    assert.equal(compact.images, 0);
    assert.equal(setsRead, editorPhotoReads, 'text-only export does not reload photo sets');
    assert.deepEqual(photosRead, []);
    assert.equal(sheetXml(await download('xlsx'), xlsx), xlsxBefore);
    assert.equal(sheetXml(await download('ods'), ods), odsBefore);
    assert.match(xlsxBefore, /<v>30\.375<\/v>/);
    assert.match(odsBefore, /office:value="30\.375"/);
    long = true;
    const withEvidence = await readPdf(await download('pdf', true));
    const text = withEvidence.text.join(' ');
    assert.ok(withEvidence.text.length >= 3);
    assert.match(text, /Contents.*Primary location.*Rack North.*Photo evidence appendix/);
    assert.deepEqual([...new Set(withEvidence.destinations.map(([id]) => id))], ['area-1', 'area-2', 'photo-evidence']);
    for (const [name, page] of withEvidence.destinations) {
      assert.match(withEvidence.text[page], name === 'photo-evidence' ? /Photo evidence appendix.*supporting evidence/ : /Subtotal:/);
    }
    assert.ok(withEvidence.text.filter(page => page.includes('Count breakdown')).length >= 2);
    assert.match(text, /TOTAL PIECES.*27.*TOTAL LINEAR FEET.*270\.375 ft/);
    assert.match(text, /DescriptionTail.*NoteTail/);
    assert.match(text, /Page 1 of \d/);
    assert.match(text, /Rack North \/ Rack photo set \/ Set photo 2.*Photo unavailable or unreadable/);
    assert.match(text, /REPORT-02 \/ Entry photo 1.*Photo unavailable or unreadable/);
    assert.equal(withEvidence.images, 2);
    assert.equal(setsRead, editorPhotoReads + 1);
    assert.deepEqual(photosRead.map(photo => photo.pathname.split('/').at(-1)), ['saved-entry', 'missing-photo', 'saved-set', 'corrupt-photo']);
    assert.ok(photosRead.every(photo => photo.id === id && photo.yard === yardA));
    assert.doesNotMatch(text, /\/objects\/|Foreign evidence|987654/);
    assert.ok(withEvidence.links.every(link => !link.url));
    assert.deepEqual(errors, []);
  });
});

test("two internal scans select exact shelf counts, recover without writes, and generate readable labels", { timeout: 180000 }, async t => {
  await yardSyncFixture(async ({ first, context, origin, errors }) => {
    const itemId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const sessionId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const shelfA = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
    const shelfB = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
    const otherShelf = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
    const itemCode = `CC1:I:${itemId}`;
    const shelfCode = id => `CC1:S:${id}`;
    const item = { id: itemId, vendor: 'Scan & Supply', sku: 'SKU-SHELF-20', description: 'Shelf counting fixture',
      unitLength: 20, liftSizes: [], images: [], createdAt: '2026-11-19', updatedAt: '2026-11-19' };
    const shelves = [
      { id: shelfA, name: 'North rack', barcode: shelfCode(shelfA), retired: false },
      { id: shelfB, name: 'South rack', barcode: shelfCode(shelfB), retired: false },
    ];
    const session = { id: sessionId, title: 'Two scan count', status: 'in_progress', countMethod: 'primary_only',
      countDate: '2026-11-19', currentLocationId: null, createdAt: '2026-11-19', updatedAt: '2026-11-19',
      locations: [{ id: null, name: 'Primary location', kind: 'primary', position: 0 }], lines: [] };
    const selections = [], writes = [], resolutions = [], decoderRequests = [];
    await context.addInitScript(() => { window.print = () => {}; });
    await context.addInitScript(installBarcodeCamera);
    first.on('request', request => {
      const url = new URL(request.url());
      if (/zxing.*\.wasm$/.test(url.pathname) && request.resourceType() !== 'script') decoderRequests.push([request.method(), url.origin]);
    });
    await context.route('**/api/yard/**', async route => {
      const req = route.request(), pathname = new URL(req.url()).pathname, method = req.method();
      const data = req.postDataJSON();
      const scope = req.headers()['x-workspace-id'];
      const reply = (json, status = 200) => route.fulfill({ status, json });
      if (pathname === '/api/yard/items' && method === 'GET') return reply(scope === yardA ? [item] : []);
      if (pathname === '/api/yard/shelves') {
        if (scope !== yardA) return reply([]);
        if (method === 'GET') return reply(shelves);
        const id = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
        const shelf = { id, name: data.name, barcode: shelfCode(id), retired: false };
        shelves.push(shelf);
        return reply(shelf, 201);
      }
      if (pathname.startsWith('/api/yard/shelves/')) {
        const shelf = shelves.find(entry => entry.id === pathname.split('/').at(-1));
        if (!shelf || scope !== yardA) return reply({ error: 'Shelf not found' }, 404);
        Object.assign(shelf, data);
        return reply(shelf);
      }
      if (pathname === '/api/yard/barcodes/resolve') {
        resolutions.push({ scope, data });
        if (scope !== yardA) return reply({ error: 'Different Yard' }, 404);
        if (data.code === itemCode) return reply({ type: 'item', id: itemId, name: `${item.vendor} / ${item.sku}` });
        // The UI must also reject an item absent from its active catalog.
        if (data.code === 'stale-item') return reply({ type: 'item', id: otherShelf, name: 'Unavailable SKU' });
        const shelf = shelves.find(entry => entry.barcode === data.code && !entry.retired);
        return shelf ? reply({ type: 'shelf', id: shelf.id, name: shelf.name }) : reply({ error: 'Unknown or retired shelf' }, 404);
      }
      if (pathname === `/api/yard/sessions/${sessionId}/scan-shelf`) {
        if (scope !== yardA || data.itemId !== itemId || !shelves.some(s => s.id === data.shelfId && !s.retired)) return reply({ error: 'Out of scope' }, 404);
        selections.push(data);
        let location = session.locations.find(l => l.shelfId === data.shelfId);
        if (!location) {
          location = { id: `loc-${data.shelfId}`, shelfId: data.shelfId, name: shelves.find(s => s.id === data.shelfId).name,
            kind: 'area', position: session.locations.length };
          session.locations.push(location);
        }
        session.currentLocationId = location.id;
        return reply(location);
      }
      if (pathname === `/api/yard/sessions/${sessionId}`) {
        if (method === 'PATCH') Object.assign(session, data);
        return reply(session);
      }
      if (method === 'GET' && pathname === `/api/yard/sessions/${sessionId}/photo-sets`) return reply([]);
      const locationSave = new RegExp(`/api/yard/sessions/${sessionId}/locations/([^/]+)/items/${itemId}$`).exec(pathname);
      if (locationSave) {
        assert.equal(scope, yardA);
        const location = session.locations.find(l => l.id === locationSave[1]);
        assert.ok(location);
        writes.push({ locationId: location.id, itemId, ...data });
        const line = { ...data, locationId: location.id, itemId, locationName: location.name, locationKind: 'area',
          unitLengthSnapshot: 20, totalPieces: data.primarySingles, totalLinearFeet: data.primarySingles * 20 };
        session.lines = [...session.lines.filter(l => l.locationId !== location.id), line];
        return reply(line);
      }
      return route.fallback();
    });
    await first.goto(`${origin}/sessions/${sessionId}`);
    const open = () => first.getByTestId('button-open-scan').click();
    const scan = async code => {
      const input = first.getByTestId('input-barcode-scan');
      await input.fill(code);
      await input.press('Enter');
    };
    await open();
    await scan(shelfCode(shelfA));
    await first.getByTestId('text-scan-error').filter({ hasText: 'SKU label first' }).waitFor();
    await scan('0123456789012');
    await first.getByTestId('text-scan-error').filter({ hasText: 'not recognised' }).waitFor();
    await scan('stale-item');
    await first.getByTestId('text-scan-error').filter({ hasText: 'active catalog' }).waitFor();
    await scan(itemCode);
    await first.getByTestId('status-scan-item').filter({ hasText: item.sku }).waitFor();
    await scan(itemCode);
    await first.getByTestId('text-scan-error').filter({ hasText: 'INTERNAL SHELF' }).waitFor();
    await scan(shelfCode(otherShelf));
    await first.getByTestId('text-scan-error').filter({ hasText: 'could not be confirmed' }).waitFor();
    assert.equal(selections.length, 0);
    assert.equal(writes.length, 0, 'unknown, out-of-scope and wrong-order scans never save counts');
    await first.getByTestId('button-reset-scan').click();
    await first.getByTestId('status-scan-item').filter({ hasText: 'Waiting for SKU' }).waitFor();
    await first.getByTestId('button-start-camera').click();
    await first.getByTestId('text-camera-note').filter({ hasText: 'Camera permission was denied' }).waitFor();
    await scan(itemCode);
    await first.getByTestId('status-scan-item').filter({ hasText: item.sku }).waitFor();
    assert.equal(await first.evaluate(() => window.barcodeCamera.streams.length), 0);
    await first.getByTestId('button-close-scanner').click();
    assert.equal(selections.length, 0, 'cancel does not select a prior item or shelf');

    const countAt = async (shelf, quantity) => {
      await open();
      await scan(itemCode);
      await first.getByTestId('status-scan-item').filter({ hasText: item.sku }).waitFor();
      await scan(shelfCode(shelf));
      await first.getByTestId('text-scan-done').waitFor();
      await first.getByTestId('button-close-scanner').click();
      const input = first.getByTestId(`input-primary-singles-${itemId}`);
      await input.fill(String(quantity));
      await first.getByTestId(`button-save-line-${itemId}`).click();
      await first.getByText(`Saved · ${quantity * 20} ft`, { exact: true }).waitFor();
    };
    await countAt(shelfA, 7);
    await countAt(shelfB, 11);
    await countAt(shelfA, 9);
    assert.deepEqual(writes.map(w => [w.itemId, w.locationId, w.primarySingles]), [
      [itemId, `loc-${shelfA}`, 7], [itemId, `loc-${shelfB}`, 11], [itemId, `loc-${shelfA}`, 9],
    ]);
    await first.reload();
    await first.getByTestId('input-session-item-search').fill(item.sku);
    await first.getByTestId(`option-session-item-${itemId}`).click();
    assert.equal(await first.getByTestId(`input-primary-singles-${itemId}`).inputValue(), '9');
    await first.getByTestId(`button-location-loc-${shelfB}`).click();
    assert.equal(await first.getByTestId(`input-primary-singles-${itemId}`).inputValue(), '11');
    assert.equal(session.lines.length, 2);
    assert.equal(writes.length, 3);

    await first.goto(`${origin}/catalog`);
    await first.getByTestId('button-open-barcode-tools').click();
    await first.getByTestId(`row-shelf-${shelfA}`).waitFor();
    const preview = first.getByTestId(`preview-label-shelf-${shelfA}`);
    assert.match(await preview.innerHTML(), /INTERNAL SHELF/);
    assert.match(await preview.innerHTML(), /not a manufacturer code/);
    assert.ok(await preview.locator('rect').count() > 30, 'label contains CODE128 bars rather than text alone');
    const downloadPromise = first.waitForEvent('download');
    await first.getByTestId(`button-download-item-label-${itemId}`).click();
    const download = await downloadPromise;
    assert.match(download.suggestedFilename(), /internal-sku.*\.svg$/);
    const svg = readFileSync(await download.path(), 'utf8');
    assert.match(svg, /INTERNAL SKU/);
    assert.match(svg, /Scan &amp; Supply/);
    assert.match(svg, /SKU-SHELF-20/);
    assert.match(svg, new RegExp(itemCode));
    assert.doesNotMatch(svg, /<script/i);
    const wideText = await first.evaluate(async fixtureItem => {
      const { itemLabel } = await import('/src/lib/barcode-labels.ts');
      const label = itemLabel({ ...fixtureItem, sku: 'W'.repeat(80) });
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      ctx.font = 'bold 36px Helvetica, Arial, sans-serif';
      return { joined: label.lines.join(''), widest: Math.max(...label.lines.map(line => ctx.measureText(line).width)) };
    }, item);
    assert.ok(wideText.joined.endsWith('W'.repeat(80)), 'long human-readable SKU is not truncated');
    assert.ok(wideText.widest <= 920, 'even wide SKU glyphs fit inside the label margins');
    const sheetPromise = first.waitForEvent('download');
    await first.getByTestId('button-download-label-sheet').click();
    const sheet = await sheetPromise;
    assert.equal(sheet.suggestedFilename(), 'conduitcount-internal-labels.html');
    const html = readFileSync(await sheet.path(), 'utf8');
    assert.match(html, /@page/);
    assert.equal((html.match(/class="label"/g) ?? []).length, 3);
    assert.doesNotMatch(html, /<script|(?:src|href)=["']https?:/i, 'downloaded sheet is self-contained and inert');
    await first.getByTestId(`button-rename-shelf-${shelfA}`).click();
    await first.getByTestId(`input-rename-shelf-${shelfA}`).fill('North rack renamed');
    await first.getByTestId(`button-save-shelf-${shelfA}`).click();
    await first.getByTestId(`text-shelf-name-${shelfA}`).filter({ hasText: 'North rack renamed' }).waitFor();
    await first.getByTestId('input-new-shelf-name').fill('Spare rack');
    await first.getByTestId('button-add-shelf').click();
    await first.getByTestId('text-shelf-counts').filter({ hasText: '3 active' }).waitFor();
    const popupPromise = first.waitForEvent('popup');
    await first.getByTestId('button-print-all-labels').click();
    const popup = await popupPromise;
    await popup.waitForLoadState();
    assert.equal(await popup.locator('.label').count(), 4, 'print sheet includes active catalog and all active shelves');
    assert.match(await popup.locator('body').innerText(), /North rack renamed/);
    await popup.close();
    await first.getByTestId(`button-retire-shelf-${shelfA}`).click();
    await first.getByTestId(`button-confirm-retire-shelf-${shelfA}`).click();
    await first.getByTestId(`row-shelf-${shelfA}`).waitFor({ state: 'hidden' });
    await first.getByTestId('button-close-dialog').click();
    await first.goto(`${origin}/sessions/${sessionId}`);
    await open();
    await scan(itemCode);
    await first.getByTestId('status-scan-item').filter({ hasText: item.sku }).waitFor();
    await scan(shelfCode(shelfA));
    await first.getByTestId('text-scan-error').waitFor();
    assert.equal(writes.length, 3, 'retired labels cannot change a saved quantity');
    assert.equal(selections.length, 3);
    t.diagnostic('Existing manual scans and label tools passed; starting controlled camera frames.');

    const showFrame = (kind, id) => first.evaluate(([kind, id]) => window.barcodeCamera.show(kind, id), [kind, id]);
    const startCamera = () => first.getByTestId('button-start-camera').click();
    const expectCameraScan = async locator => {
      try { await locator.waitFor(); }
      catch (cause) {
        const diagnostic = await first.evaluate(() => {
          const video = document.querySelector('[data-testid="video-barcode-camera"]');
          return {
            camera: document.querySelector('[data-testid="text-camera-note"]')?.textContent,
            error: document.querySelector('[data-testid="text-scan-error"]')?.textContent,
            streamCount: window.barcodeCamera.streams.length,
            framesRead: window.barcodeCamera.framesRead,
            video: [video?.readyState, video?.videoWidth, video?.videoHeight],
          };
        });
        throw new Error(`Camera scan did not finish: ${JSON.stringify({ ...diagnostic, decoderRequests })}`, { cause });
      }
    };
    const assertStopped = async () => assert.deepEqual(await first.evaluate(() => ({
      allEnded: window.barcodeCamera.streams.every(track => track.readyState === 'ended'),
      detached: !document.querySelector('[data-testid="video-barcode-camera"]')?.srcObject,
      allStoppedOnce: window.barcodeCamera.stops === window.barcodeCamera.streams.length,
    })), { allEnded: true, detached: true, allStoppedOnce: true });
    await first.getByTestId('button-reset-scan').click();
    const beforeCamera = resolutions.length;
    await showFrame('item', itemId); // No BarcodeDetector at all.
    await startCamera();
    await expectCameraScan(first.getByTestId('status-scan-item').filter({ hasText: item.sku }));
    await assertStopped();
    await first.evaluate(() => {
      // A browser can expose BarcodeDetector while only supporting other formats.
      window.BarcodeDetector = class {
        static async getSupportedFormats() { return ['qr_code']; }
        constructor() { throw new Error('A non-CODE128 native reader must not be used'); }
      };
    });
    await showFrame('shelf', shelfB);
    await startCamera();
    await expectCameraScan(first.getByTestId('text-scan-done'));
    await assertStopped();
    assert.deepEqual(resolutions.slice(beforeCamera), [itemCode, shelfCode(shelfB)].map(code => ({ scope: yardA, data: { code } })));
    assert.deepEqual(selections.at(-1), { itemId, shelfId: shelfB });
    assert.equal(writes.length, 3, 'camera scans select the count form but never save a quantity');
    assert.deepEqual(decoderRequests, [['GET', origin]], 'the real decoder is loaded once from the app, never a CDN');
    t.diagnostic('The on-device decoder selected the exact SKU and shelf.');

    for (const closeButton of ['button-close-scanner', 'button-close-dialog']) {
      await first.getByTestId('button-reset-scan').click();
      await scan(itemCode);
      await first.getByTestId('status-scan-item').filter({ hasText: item.sku }).waitFor();
      const beforeClose = resolutions.length;
      await first.evaluate(button => {
        window.barcodeCamera.interruptionComplete = false;
        window.barcodeCamera.afterNextFrame = () => {
          document.querySelector(`[data-testid="${button}"]`).click();
          setTimeout(() => { window.barcodeCamera.interruptionComplete = true; }, 0);
        };
      }, closeButton);
      await startCamera();
      await first.waitForFunction(() => window.barcodeCamera.interruptionComplete);
      await first.getByTestId('panel-barcode-scanner').waitFor({ state: 'hidden' });
      await assertStopped();
      assert.equal(resolutions.length, beforeClose, 'an in-flight shelf frame is ignored after the scanner closes');
      assert.equal(selections.length, 4);
      assert.equal(writes.length, 3);
      await open();
    }

    await first.evaluate(code => {
      window.BarcodeDetector = class {
        static async getSupportedFormats() { return ['code_128']; }
        async detect() { window.nativeCameraUsed = true; return [{ rawValue: code }]; }
      };
    }, itemCode);
    await startCamera();
    await first.getByTestId('status-scan-item').filter({ hasText: item.sku }).waitFor();
    assert.equal(await first.evaluate(() => window.nativeCameraUsed), true);
    await assertStopped();

    // Check capture synchronously in the old document just after the Yard
    // switch is accepted, before pagehide or unmount can stop it.
    const beforeYardChange = resolutions.length;
    await first.evaluate(nextYard => {
      window.BarcodeDetector = undefined;
      window.barcodeCamera.afterNextFrame = () => {
        const key = 'pipeyard.activeWorkspaceId';
        const track = window.barcodeCamera.streams.at(-1);
        const video = document.querySelector('[data-testid="video-barcode-camera"]');
        const wasLive = track.readyState === 'live' && Boolean(video.srcObject);
        localStorage.setItem(key, nextYard);
        window.dispatchEvent(new StorageEvent('storage', { key, newValue: nextYard, storageArea: localStorage }));
        sessionStorage.setItem('fixture.cameraAtYardSwitch', JSON.stringify({
          wasLive, ended: track.readyState === 'ended', detached: !video.srcObject,
        }));
      };
    }, yardB);
    await startCamera();
    await first.getByTestId('button-yard-menu').filter({ hasText: 'B workspace exact' }).waitFor();
    assert.deepEqual(await first.evaluate(() => JSON.parse(sessionStorage.getItem('fixture.cameraAtYardSwitch'))),
      { wasLive: true, ended: true, detached: true });
    assert.equal(resolutions.length, beforeYardChange, 'a frame finishing during the Yard switch never resolves');
    assert.equal(selections.length, 4);
    assert.equal(writes.length, 3);
    assert.deepEqual(errors, []);
  });
});

test("photo-count deltas rebase the right count category without replacing saved values", () => {
  assert.deepEqual(
    getPhotoCountDeltas(
      [{ itemId: "item-1", quantity: 12 }],
      [{ itemId: "item-1", quantity: 17 }, { itemId: "item-2", quantity: 4 }],
      "overstockSingles",
      "overstockSingles",
    ),
    [
      { itemId: "item-1", kind: "overstockSingles", delta: 5 },
      { itemId: "item-2", kind: "overstockSingles", delta: 4 },
    ],
  );
  assert.deepEqual(
    getPhotoCountDeltas(
      [{ itemId: "item-1", quantity: 8 }],
      [{ itemId: "item-1", quantity: 3 }],
      "primarySingles",
      "damagedSingles",
    ),
    [
      { itemId: "item-1", kind: "primarySingles", delta: -8 },
      { itemId: "item-1", kind: "damagedSingles", delta: 3 },
    ],
  );
});

test("a second tab cannot retarget a dirty count; keep, review and discard are recoverable", { timeout: 180000 }, async () => {
  await yardSyncFixture(async ({ first, second, origin, select, requests, errors }) => {
    await first.goto(`${origin}/sessions/${syncSession}?selectItem=${syncItem}`);
    const input = first.getByTestId(`input-primary-singles-${syncItem}`);
    await input.fill('17');
    await select(second, yardB);
    await first.getByRole('dialog', { name: 'Yard selection changed', exact: true }).waitFor();
    assert.equal(await input.inputValue(), '17');
    assert.equal(await first.getByTestId('button-yard-menu').innerText(), 'A workspace exact');
    await first.getByTestId('button-review-yard').click();
    await first.getByTestId(`button-save-line-${syncItem}`).click();
    await first.waitForFunction(id => {
      const button = document.querySelector(`[data-testid="button-save-line-${id}"]`);
      return button && !button.disabled && button.textContent === 'Save count';
    }, syncItem);
    assert.equal(await input.inputValue(), '17');
    assert.match(await first.getByRole('status').innerText(), /Saving is paused/);
    assert.equal(requests.filter(r => r.method !== 'GET').length, 0);
    await first.getByTestId('button-keep-yard').click();
    await first.getByTestId(`button-save-line-${syncItem}`).click();
    await first.getByText('Saved · 340 ft', { exact: true }).waitFor();
    const writes = requests.filter(r => r.method !== 'GET');
    assert.equal(writes.length, 1);
    assert.equal(writes[0].scope, yardA);
    assert.equal(writes[0].data.primarySingles, 17);
    await input.fill('29');
    // Toggle through A because the other tab is already in B.
    await select(second, yardA);
    await second.getByTestId('button-yard-menu').filter({ hasText: 'A workspace exact' }).waitFor();
    await select(second, yardB);
    await first.getByRole('dialog', { name: 'Yard selection changed', exact: true }).waitFor();
    first.once('dialog', dialog => dialog.dismiss());
    await first.getByTestId('button-discard-yard').click();
    assert.equal(await input.inputValue(), '29', 'cancel discard preserves exact input and context');
    assert.equal(await first.getByTestId('button-yard-menu').innerText(), 'A workspace exact');
    first.once('dialog', dialog => dialog.accept());
    await first.getByTestId('button-discard-yard').click();
    await first.waitForURL(`${origin}/sessions`);
    await first.getByTestId('button-yard-menu').filter({ hasText: 'B workspace exact' }).waitFor();
    await first.getByText('B saved count', { exact: true }).waitFor();
    assert.equal(requests.filter(r => r.method !== 'GET').length, 1, 'discard does not save the old draft');
    assert.deepEqual(errors, []);
  }, { withSecondTab: true });
});

test("dirty count reload warns without adding a second prompt to a Yard switch", { timeout: 180000 }, async () => {
  await yardSyncFixture(async ({ first, origin, select, requests, errors }) => {
    const session = `${origin}/sessions/${syncSession}`;
    const yard = first.getByTestId('button-yard-menu');
    const quantity = first.getByTestId(`input-primary-singles-${syncItem}`);
    const selectItem = async () => {
      await first.getByTestId('input-session-item-search').fill('SYNC-1');
      await first.getByTestId(`option-session-item-${syncItem}`).click();
      await quantity.waitFor();
    };
    const writes = () => requests.filter(request => request.method !== 'GET');
    const assertYard = async () => {
      assert.equal(await yard.innerText(), 'A workspace exact');
      assert.equal(await first.evaluate(() => localStorage.getItem('pipeyard.activeWorkspaceId')), yardA);
    };
    const dialogs = [];
    let stay = true;
    first.on('dialog', async dialog => {
      dialogs.push(dialog.type());
      if (stay) await dialog.dismiss();
      else await dialog.accept();
    });

    await first.getByRole('link', { name: /A saved count/ }).click();
    await selectItem();
    await quantity.fill('4');
    await first.getByTestId(`button-save-line-${syncItem}`).click();
    await first.getByText('Saved · 80 ft', { exact: true }).waitFor();
    assert.equal(writes().length, 1);
    assert.equal(writes()[0].data.primarySingles, 4);

    await quantity.fill('17');
    // Wait for the real dialog, not a load event: staying cancels navigation.
    await Promise.all([
      first.waitForEvent('dialog', { timeout: 10000 }),
      first.evaluate(() => { setTimeout(() => window.location.reload(), 0); }),
    ]);
    assert.deepEqual(dialogs, ['beforeunload']);
    assert.equal(first.url(), session);
    assert.equal(await quantity.inputValue(), '17');
    await assertYard();

    stay = false;
    await first.reload({ waitUntil: 'domcontentloaded' });
    assert.deepEqual(dialogs, ['beforeunload', 'beforeunload']);
    assert.equal(first.url(), session);
    await selectItem();
    assert.equal(await quantity.inputValue(), '4');
    await assertYard();

    await first.reload({ waitUntil: 'domcontentloaded' });
    assert.deepEqual(dialogs, ['beforeunload', 'beforeunload'], 'a clean count reload never shows a dialog');
    await selectItem();
    assert.equal(await quantity.inputValue(), '4');

    await quantity.fill('29');
    await select(first, yardB);
    await first.getByRole('dialog', { name: 'Yard selection changed', exact: true }).waitFor();
    await first.getByTestId('button-discard-yard').click();
    await first.waitForURL(`${origin}/sessions`, { waitUntil: 'domcontentloaded' });
    await yard.filter({ hasText: 'B workspace exact' }).waitFor();
    await first.getByText('B saved count', { exact: true }).waitFor();
    assert.deepEqual(dialogs, ['beforeunload', 'beforeunload', 'confirm'], 'a confirmed Yard switch adds no browser unload prompt');
    assert.equal(writes().length, 1, 'reload and discard never write unsaved counts');
    assert.deepEqual(errors, []);
  });
});

test("dirty-session navigation stays in both areas or discards without writing counts", { timeout: 180000 }, async () => {
  await yardSyncFixture(async ({ first, origin, configureSession, requests, errors }) => {
    const north = 'area-north', south = 'area-south';
    const savedLine = (locationId, quantity) => ({
      id: `saved-${locationId}`, itemId: syncItem, locationId, locationKind: 'area',
      revision: '1', primarySingles: quantity, primaryBundleCount: 0, primaryBundleSize: 5,
      overstockSingles: 0, overstockLifts: [], damagedSingles: 0, entryNote: '', entryPhotos: [],
      totalPieces: quantity, totalLinearFeet: quantity * 20,
    });
    configureSession({
      countMethod: 'areas_first', currentLocationId: north,
      locations: [
        { id: north, name: 'North Rack', kind: 'area', position: 0 },
        { id: south, name: 'South Rack', kind: 'area', position: 1 },
      ],
      lines: [savedLine(north, 4), savedLine(south, 9)],
    });
    const list = `${origin}/sessions`, session = `${list}/${syncSession}`;
    const open = () => first.getByRole('link', { name: /A saved count/ }).click();
    const allSessions = first.getByRole('link', { name: 'All sessions', exact: true });
    const warning = first.getByRole('alertdialog', { name: 'Leave this count?' });
    const quantity = first.getByTestId(`input-primary-singles-${syncItem}`);
    const area = first.getByTestId('select-count-area');
    const writes = () => requests.filter(request => request.method !== 'GET');
    const assertContext = async (location, expected) => {
      assert.equal(first.url(), session);
      assert.equal(await area.inputValue(), location);
      assert.equal(await quantity.inputValue(), expected);
      assert.equal(await first.getByTestId('button-yard-menu').innerText(), 'A workspace exact');
      assert.equal(await first.evaluate(() => localStorage.getItem('pipeyard.activeWorkspaceId')), yardA);
    };
    const switchArea = async (id, name) => {
      await area.selectOption(id);
      await first.getByRole('heading', { name, exact: true }).waitFor();
      await first.waitForFunction(() => !document.querySelector('[data-testid="select-count-area"]').disabled);
    };
    const chooseItem = async () => {
      await first.getByTestId('input-session-item-search').fill('SYNC-1');
      await first.getByTestId(`option-session-item-${syncItem}`).click();
    };

    await open();
    await first.getByTestId('button-count-mode-area').click();
    await chooseItem();
    await quantity.fill('17');
    await switchArea(south, 'South Rack');
    await quantity.fill('29');
    const beforeLeaving = writes().length;

    await allSessions.click();
    await warning.waitFor();
    assert.equal(first.url(), session, 'the route must not change before a decision');
    await first.getByTestId('button-stay-in-count').click();
    await warning.waitFor({ state: 'hidden' });
    await assertContext(south, '29');

    await first.evaluate(() => history.back());
    await warning.waitFor();
    await first.keyboard.press('Escape');
    await warning.waitFor({ state: 'hidden' });
    await assertContext(south, '29');
    assert.equal(writes().length, beforeLeaving, 'neither navigation attempt makes any writes');
    await switchArea(north, 'North Rack');
    await assertContext(north, '17');
    await switchArea(south, 'South Rack');
    await assertContext(south, '29');

    const beforeDiscard = writes().length;
    await first.evaluate(() => history.back());
    await warning.waitFor();
    await first.getByTestId('button-discard-count-and-leave').click();
    await first.waitForURL(list);
    assert.equal(writes().length, beforeDiscard);

    // Forward must still lead to the same history entry after confirming Back.
    await first.evaluate(() => history.forward());
    await first.waitForURL(session);
    await first.getByTestId('button-count-mode-area').click();
    await chooseItem();
    await assertContext(south, '9');
    await switchArea(north, 'North Rack');
    await assertContext(north, '4');
    assert.ok(writes().every(request => request.method === 'PATCH' && request.pathname === `/api/yard/sessions/${syncSession}` && request.scope === yardA),
      'only deliberate area-selection writes are allowed, never count writes');
    await allSessions.click();
    await first.waitForURL(list);
    assert.equal(await warning.count(), 0);
    assert.deepEqual(errors, []);
  });
});

test("photo-only session exits warn and keep capture and pin edits without adding photo writes", { timeout: 180000 }, async () => {
  await yardSyncFixture(async ({ first, origin, requests, errors, photoSets, select }) => {
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j0ZsAAAAASUVORK5CYII=", "base64");
    const sessionUrl = `${origin}/sessions/${syncSession}`;
    const sessionListUrl = `${origin}/sessions`;
    const stagedSet = {
      id: "photo-only-exit-review",
      sessionId: syncSession,
      title: "Exit review",
      locationId: "primary",
      compositionMode: "horizontal",
      photos: [],
      pins: [{ id: "exit-pin", itemId: syncItem, label: "Saved pin", quantity: 3, x: 50, y: 50 }],
      appliedTotals: [],
      appliedCountKind: null,
      revision: "1",
      updatedAt: "2026-10-27T00:00:00.000Z",
    };
    photoSets.push(stagedSet);
    const writes = () => requests.filter(request => request.method !== "GET");
    const nativeDialogs = [];
    first.on("dialog", async dialog => {
      nativeDialogs.push(dialog.type());
      if (dialog.type() === "beforeunload") await dialog.dismiss();
      else await dialog.accept();
    });

    await first.goto(sessionUrl);
    await first.getByTestId("button-open-photo-capture").click();
    await first.getByTestId("input-capture-detail").setInputFiles({
      name: "unsubmitted.png", mimeType: "image/png", buffer: png,
    });
    const captureRow = first.getByTestId("row-capture-photo-0").filter({ hasText: "unsubmitted.png" });
    await captureRow.waitFor();
    const beforeCaptureExit = writes().length;

    const beforeUnload = first.waitForEvent("dialog", { timeout: 10000 });
    await first.evaluate(() => { setTimeout(() => window.location.reload(), 0); });
    await beforeUnload;
    assert.deepEqual(nativeDialogs, ["beforeunload"]);
    await captureRow.waitFor();
    assert.equal(writes().length, beforeCaptureExit, "canceling actual unload does not write staged photos");

    const warning = first.getByRole("alertdialog", { name: "Leave this count?" });
    await first.getByTestId("link-back-sessions").click();
    await warning.waitFor();
    await first.getByTestId("button-stay-in-count").click();
    await warning.waitFor({ state: "hidden" });
    assert.equal(first.url(), sessionUrl);
    await captureRow.waitFor();
    assert.equal(writes().length, beforeCaptureExit, "staying keeps the staged file without a photo write");

    await first.getByTestId("link-back-sessions").click();
    await warning.waitFor();
    await first.getByTestId("button-discard-count-and-leave").click();
    await first.waitForURL(sessionListUrl);
    assert.equal(writes().length, beforeCaptureExit, "confirmed discard never uploads or saves the staged photo");
    assert.deepEqual(nativeDialogs, ["beforeunload"]);

    await first.getByRole("link", { name: /A saved count/ }).click();
    await first.waitForURL(sessionUrl);
    await first.getByTestId("photo-pile-counter").waitFor();
    const label = first.getByTestId("input-pin-label-exit-pin");
    const quantity = first.getByTestId("input-pin-quantity-exit-pin");
    await label.fill("Exact unsaved pin label");
    await quantity.fill("17");
    const beforePinExit = writes().length;
    const beforePinUnload = first.waitForEvent("dialog", { timeout: 10000 });
    await first.evaluate(() => { setTimeout(() => window.location.reload(), 0); });
    await beforePinUnload;
    assert.deepEqual(nativeDialogs, ["beforeunload", "beforeunload"]);
    assert.equal(await label.inputValue(), "Exact unsaved pin label");
    assert.equal(await quantity.inputValue(), "17");
    await first.getByTestId("link-back-sessions").click();
    await warning.waitFor();
    assert.equal(first.url(), sessionUrl, "photo review edits use the shared count-session guard");
    await first.getByTestId("button-stay-in-count").click();
    await warning.waitFor({ state: "hidden" });
    assert.equal(await label.inputValue(), "Exact unsaved pin label");
    assert.equal(await quantity.inputValue(), "17");
    assert.equal(writes().length, beforePinExit, "staying after a pin edit does not save the photo set");

    await first.getByTestId("link-back-sessions").click();
    await warning.waitFor();
    await first.getByTestId("button-discard-count-and-leave").click();
    await first.waitForURL(sessionListUrl);
    assert.equal(writes().length, beforePinExit, "confirmed discard never writes the edited pin values");

    await first.getByRole("link", { name: /A saved count/ }).click();
    await first.waitForURL(sessionUrl);
    await first.getByTestId("photo-pile-counter").waitFor();
    await first.getByTestId("link-back-sessions").click();
    await first.waitForURL(sessionListUrl);
    assert.deepEqual(nativeDialogs, ["beforeunload", "beforeunload"], "clean in-app exits do not add browser prompts");

    await first.getByRole("link", { name: /A saved count/ }).click();
    await first.waitForURL(sessionUrl);
    await first.getByTestId("button-open-photo-capture").click();
    await first.getByTestId("input-capture-detail").setInputFiles({
      name: "yard-switch.png", mimeType: "image/png", buffer: png,
    });
    const beforeYardSwitch = nativeDialogs.length;
    await select(first, yardB);
    await first.getByRole("dialog", { name: "Yard selection changed", exact: true }).waitFor();
    await first.getByTestId("button-discard-yard").click();
    await first.waitForURL(sessionListUrl);
    assert.deepEqual(nativeDialogs.slice(beforeYardSwitch), ["confirm"], "the Yard switch keeps its one existing discard confirmation");
    assert.equal(writes().length, beforePinExit, "Yard discard does not upload or save staged photos");

    await first.getByRole("link", { name: /B saved count/ }).click();
    await first.waitForURL(sessionUrl);
    await first.getByTestId("button-open-photo-capture").click();
    await first.getByTestId("input-capture-detail").setInputFiles({
      name: "completed-capture.png", mimeType: "image/png", buffer: png,
    });
    await first.getByTestId("button-save-capture").click();
    await first.getByTestId("status-capture-ready").waitFor();
    const writesAfterCompletedCapture = writes().length;
    const dialogsBeforeCompletedExit = nativeDialogs.length;
    await first.getByTestId("link-back-sessions").click();
    await first.waitForURL(sessionListUrl);
    assert.equal(await first.getByRole("alertdialog", { name: "Leave this count?" }).count(), 0,
      "a successfully saved capture does not trigger the unsaved-work warning");
    assert.equal(nativeDialogs.length, dialogsBeforeCompletedExit,
      "a successfully saved capture does not add a browser-unload prompt");
    assert.equal(writes().length, writesAfterCompletedCapture,
      "leaving after a successful capture does not repeat its photo writes");
    assert.deepEqual(errors, []);
  });
});

test("photo pile uploads, manual pins, reviewed totals, and saved coordinates survive reopening", { timeout: 180000 }, async () => {
  await yardSyncFixture(async ({ first, origin, errors, requests }) => {
    let failFirstUpload = true;
    let uploadAttempts = 0;
    let urlRequests = 0;
    let releaseSecondUrl;
    let secondUrlStarted;
    const secondUrlPending = new Promise(resolve => { releaseSecondUrl = resolve; });
    const secondUrlRequested = new Promise(resolve => { secondUrlStarted = resolve; });
    await first.route("**/api/storage/uploads/request-url", async route => {
      if (++urlRequests === 2) {
        secondUrlStarted();
        await secondUrlPending;
      }
      await route.fallback();
    });
    await first.route(`${origin}/fake-upload/**`, async route => {
      uploadAttempts += 1;
      if (failFirstUpload) {
        failFirstUpload = false;
        await route.fulfill({ status: 500, body: "controlled upload failure" });
      } else {
        await route.fulfill({ status: 200, body: "" });
      }
    });
    await first.goto(`${origin}/sessions/${syncSession}`);
    await first.getByRole("heading", { name: "Saved Sync Count", exact: true }).waitFor();
    await first.getByTestId("input-session-item-search").fill("SYNC-1");
    await first.getByTestId(`option-session-item-${syncItem}`).click();
    await first.getByTestId(`card-count-item-${syncItem}`).waitFor();
    await first.getByTestId("photo-pile-counter").waitFor();

    await first.getByTestId("input-new-photo-set-title").fill("North rack");
    await first.getByTestId("button-create-photo-set").click();
    await first.getByTestId("input-photo-set-title").waitFor();
    await first.getByTestId("button-layout-manual").click();
    const tinyPng = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j0ZsAAAAASUVORK5CYII=", "base64");
    await first.getByTestId("input-photo-files").setInputFiles([
      { name: "rack-front.png", mimeType: "image/png", buffer: tinyPng },
      { name: "rack-side.png", mimeType: "image/png", buffer: tinyPng },
    ]);
    await first.getByTestId("button-retry-photo-upload").waitFor({ state: "visible" });
    await secondUrlRequested;
    assert.equal(uploadAttempts, 1, "the second signed URL is held before its transfer");
    // A new selection and a retry overlap the still-pending URL request.
    await first.getByTestId("input-photo-files").setInputFiles([
      { name: "rack-end.png", mimeType: "image/png", buffer: tinyPng },
    ]);
    await first.getByTestId("img-pile-photo-2").waitFor({ state: "visible" });
    await first.getByTestId("button-retry-photo-upload").click();
    await first.getByTestId("img-pile-photo-0").waitFor({ state: "visible" });
    releaseSecondUrl();
    await first.getByTestId("img-pile-photo-1").waitFor({ state: "visible" });
    assert.equal(uploadAttempts, 4, "overlapping selections and retry settle every protected upload independently");

    await first.getByTestId("button-layout-horizontal").click();
    await first.getByTestId("photo-layout-horizontal").waitFor();
    await first.getByTestId("button-layout-vertical").click();
    await first.getByTestId("photo-layout-vertical").waitFor();
    await first.getByTestId("button-layout-manual").click();
    const board = first.getByTestId("photo-board");
    await first.getByTestId("button-place-pin").click();
    const bounds = await board.boundingBox();
    assert.ok(bounds);
    await board.click({ position: { x: bounds.width * 0.55, y: bounds.height * 0.48 } });
    const pinLabel = first.locator('[data-testid^="input-pin-label-"]').first();
    const pinId = (await pinLabel.getAttribute("data-testid")).replace("input-pin-label-", "");
    await pinLabel.fill("Upper row");
    await first.getByTestId(`input-pin-quantity-${pinId}`).fill("42");
    await first.getByTestId(`select-pin-item-${pinId}`).selectOption(syncItem);
    const pinMarker = first.getByTestId(`button-photo-pin-${pinId}`);
    const originalPosition = await pinMarker.evaluate(element => ({ left: element.style.left, top: element.style.top }));
    await pinMarker.focus();
    await pinMarker.press("ArrowRight");
    const movedPosition = await pinMarker.evaluate(element => ({ left: element.style.left, top: element.style.top }));
    assert.notDeepEqual(movedPosition, originalPosition, "keyboard movement changes the normalized pin position");
    await first.getByTestId("button-save-photo-set").click();
    await first.getByText("All photo, pin, and mapping changes are saved.").waitFor();
    await first.getByTestId(`text-pin-total-${syncItem}`).getByText("42").waitFor();
    const savedPosition = await pinMarker.evaluate(element => ({ left: element.style.left, top: element.style.top }));
    assert.notEqual(savedPosition.left, "50%");

    await first.getByTestId("button-review-photo-apply").click();
    await first.getByTestId("button-apply-pin-totals").click();
    await first.getByText("Applied 1 grouped catalog total to this count.").waitFor();
    const primaryCount = first.getByTestId(`input-primary-singles-${syncItem}`);
    await first.waitForFunction(id => document.querySelector(`[data-testid="input-primary-singles-${id}"]`)?.value === "42", syncItem);
    assert.equal(await primaryCount.inputValue(), "42", "photo application rebases the open count draft instead of leaving stale values");

    await first.setViewportSize({ width: 390, height: 844 });
    assert.deepEqual(
      await first.getByTestId(`button-photo-pin-${pinId}`).evaluate(element => ({ left: element.style.left, top: element.style.top })),
      savedPosition,
    );
    await first.reload();
    await first.getByTestId("photo-pile-counter").waitFor();
    await first.getByTestId("button-layout-manual").waitFor();
    assert.equal(await first.getByTestId("input-pin-label-" + pinId).inputValue(), "Upper row");
    assert.equal(await first.getByTestId("input-pin-quantity-" + pinId).inputValue(), "42");
    assert.equal(await first.getByTestId("select-pin-item-" + pinId).inputValue(), syncItem);
    assert.deepEqual(
      await first.getByTestId(`button-photo-pin-${pinId}`).evaluate(element => ({ left: element.style.left, top: element.style.top })),
      savedPosition,
    );
    assert.ok(requests.some(request => request.method === "POST" && request.pathname.endsWith("/photo-sets")));
    assert.ok(requests.some(request => request.method === "PUT" && request.pathname === `/api/yard/photo-sets/photo-set-1`));
    assert.ok(requests.some(request => request.method === "POST" && request.pathname.endsWith("/apply")));
    assert.deepEqual(errors, []);
  });
});

const photoGpsTiff = () => {
  const tiff = Buffer.alloc(128);
  tiff.write('II'); tiff.writeUInt16LE(42, 2); tiff.writeUInt32LE(8, 4);
  const tag = (offset, id, type, count, value) => {
    tiff.writeUInt16LE(id, offset); tiff.writeUInt16LE(type, offset + 2);
    tiff.writeUInt32LE(count, offset + 4); tiff.writeUInt32LE(value, offset + 8);
  };
  tiff.writeUInt16LE(1, 8); tag(10, 0x8825, 4, 1, 26);
  tiff.writeUInt16LE(4, 26);
  tag(28, 1, 2, 2, 'N'.charCodeAt(0)); tag(40, 2, 5, 3, 80);
  tag(52, 3, 2, 2, 'W'.charCodeAt(0)); tag(64, 4, 5, 3, 104);
  for (const [index, n] of [41, 30, 0, 87, 15, 0].entries()) {
    tiff.writeUInt32LE(n, 80 + index * 8); tiff.writeUInt32LE(1, 84 + index * 8);
  }
  return tiff;
};
const jpegGps = tiff => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0, tiff.length + 8]), Buffer.from('Exif\0\0'), tiff, Buffer.from([0xff, 0xd9])]);

test('gallery photo GPS reads supported EXIF containers and ignores invalid or discarded metadata', async () => {
  const tiff = photoGpsTiff();
  const pngHeader = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const pngExif = Buffer.alloc(8); pngExif.writeUInt32BE(tiff.length); pngExif.write('eXIf', 4);
  const webp = Buffer.alloc(20); webp.write('RIFF'); webp.writeUInt32LE(tiff.length + 12, 4);
  webp.write('WEBPEXIF', 8); webp.writeUInt32LE(tiff.length, 16);
  const signal = new AbortController().signal;
  for (const [type, bytes] of [['image/jpeg', jpegGps(tiff)], ['image/png', Buffer.concat([pngHeader, pngExif, tiff, Buffer.alloc(4)])],
    ['image/webp', Buffer.concat([webp, tiff])]]) {
    assert.deepEqual(await readGalleryLocation(new File([bytes], 'fixture', { type }), signal), { lat: 41.5, lng: -87.25 });
  }
  assert.equal(await readGalleryLocation(new File([jpegGps(tiff)], 'fixture', { type: 'image/jpeg' }), AbortSignal.abort()), undefined);
  for (const [offset, value] of [[18, 0xffffffff], [84, 0], [80, 86], [88, 60], [104, 181]]) {
    const invalid = Buffer.from(tiff); invalid.writeUInt32LE(value, offset);
    assert.equal(await readGalleryLocation(new File([jpegGps(invalid)], 'fixture', { type: 'image/jpeg' }), signal), undefined);
  }
});

test("phone photo location is optional and only verified selections reach the map", { timeout: 120000 }, async () => {
  await yardSyncFixture(async ({ first, origin, requests, errors, photoSets, configureSession }) => {
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j0ZsAAAAASUVORK5CYII=", "base64");
    const sessionUrl = `${origin}/sessions/${syncSession}`;
    const pins = [];
    let imagePins = [];
    configureSession({ locations: [
      { id: 'primary', name: 'Primary location', kind: 'primary', position: 0 },
      { id: 'north', name: 'North', kind: 'area', position: 1 },
    ] });
    await first.addInitScript(() => {
      window.captureLocationCalls = [];
      Object.defineProperty(navigator, 'geolocation', { configurable: true, value: {
        getCurrentPosition(success, failure, options) { window.captureLocationCalls.push({ success, failure, options }); },
      } });
    });
    await first.route('**/api/yard/**/maps/satellite', route => route.fulfill({ json: { source: null, pins: [], readOnly: false } }));
    await first.route('**/api/yard/**/maps/image', route => route.fulfill({ json: { source: { id: 'image-id', kind: 'image', viewport: null }, pins: imagePins, readOnly: false } }));
    await first.route('**/api/yard/maps/image-id/image', route => route.fulfill({ contentType: 'image/png', body: png }));
    await first.route('**/api/yard/**/map-sources/*/pins', route => {
      const input = route.request().postDataJSON();
      pins.push({ scope: route.request().headers()['x-workspace-id'], input, url: route.request().url() });
      const pin = { ...input, sessionId: syncSession, sourceId: 'image-id', id: 'image-pin' };
      imagePins = [pin];
      return route.fulfill({ status: 201, json: pin });
    });
    await first.setViewportSize({ width: 390, height: 844 });
    await first.goto(sessionUrl);
    const id = value => first.getByTestId(value);
    const open = () => id('button-open-photo-capture').click();
    const save = async () => {
      await id('button-save-capture').click();
      await id('status-capture-ready').waitFor();
    };
    const addCamera = kind => id(`input-capture-${kind}`).setInputFiles({ name: `${kind}.png`, mimeType: 'image/png', buffer: png });
    const geoCount = () => first.evaluate(() => window.captureLocationCalls.length);
    const gallery = files => id('input-capture-gallery').setInputFiles(files);
    const consent = () => id('input-allow-capture-location').check();
    await open();
    await addCamera('wide');
    assert.equal(await geoCount(), 0);
    await consent();
    await addCamera('detail');
    assert.equal(await geoCount(), 1);
    assert.equal(await id('input-allow-capture-location').isChecked(), false);
    await id('button-remove-capture-photo-1').click();
    await first.evaluate(() => window.captureLocationCalls[0].success({ coords: { latitude: 30, longitude: -92 } }));
    const invalid = photoGpsTiff(); invalid.writeUInt32LE(0, 84);
    await gallery([{ name: 'invalid.jpg', mimeType: 'image/jpeg', buffer: jpegGps(invalid) },
      { name: 'no-gps.png', mimeType: 'image/png', buffer: png }]);
    assert.equal(await geoCount(), 1, 'gallery never requests device location');
    await consent();
    await addCamera('detail');
    await first.evaluate(() => window.captureLocationCalls[1].failure({ code: 1 }));
    await save();
    await id('status-capture-ready').getByText(/No usable photo location/).waitFor();
    assert.equal(photoSets[0].photos.length, 4);
    assert.equal(await id('button-open-photo-pin-draft').count(), 0);
    assert.equal(pins.length, 0);

    await id('button-start-another-capture').click();
    await id('select-capture-location').selectOption('north');
    await consent();
    await addCamera('wide');
    await first.evaluate(() => window.captureLocationCalls[2].success({ coords: { latitude: 40, longitude: -90 } }));
    await gallery([{ name: 'location.jpg', mimeType: 'image/jpeg', buffer: jpegGps(photoGpsTiff()) }]);
    assert.equal(await id('select-photo-pin-source').count(), 0, 'no handoff before verified save');
    await save();
    const choices = id('select-photo-pin-source');
    await choices.getByRole('option', { name: /location.jpg/ }).waitFor({ state: 'attached' });
    assert.equal(await choices.getByRole('option').count(), 3);
    await choices.selectOption({ label: 'Photo 1: wide.png' });
    await id('status-capture-ready').getByText(/Approximate current device location after the camera picker returned/).waitFor();
    await choices.selectOption({ label: 'Photo 2: location.jpg' });
    await id('status-capture-ready').getByText(/GPS embedded in the selected photo/).waitFor();
    await id('button-open-photo-pin-draft').click();
    await id('panel-photo-pin-draft').getByText(/location.jpg/).waitFor();
    await first.getByText(/No google satellite is set up/).waitFor();
    assert.equal(pins.length, 0);
    await first.getByRole('button', { name: 'Uploaded site map', exact: true }).click();
    await id('yard-image-map').waitFor();
    assert.equal(await id('panel-photo-pin-draft').count(), 0);
    await first.getByLabel('Material for new pin').selectOption(syncItem);
    await first.getByLabel('Count location for new pin').selectOption('north');
    await first.getByRole('button', { name: 'Add pin', exact: true }).click();
    await first.getByRole('button', { name: 'Use crosshair position' }).click();
    await first.getByText('Pin saved.', { exact: true }).waitFor();
    assert.deepEqual(pins, [{ scope: yardA, url: `${origin}/api/yard/sessions/${syncSession}/map-sources/image-id/pins`,
      input: { itemId: syncItem, locationId: 'north', coordinates: { kind: 'image', x: 0.5, y: 0.5 } } }]);
    assert.ok(requests.filter(request => ['PUT', 'POST'].includes(request.method)).every(request =>
      !/(\"lat\"|\"lng\"|\"coordinates\"|\"source\":\"(device|embedded)\")/.test(JSON.stringify(request.data))),
    'photo API bodies contain no separate GPS fields');
    assert.deepEqual(errors, []);
  });
});

test("phone capture hands off only verified photos to a teammate for exact manual apply", { timeout: 150000 }, async () => {
  await yardSyncFixture(async ({ first, origin, errors, requests, photoSets, configureSession, newDevice, loseNextPhotoSaveResponse }) => {
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j0ZsAAAAASUVORK5CYII=", "base64");
    const locationId = "north-shelf";
    const sessionUrl = `${origin}/sessions/${syncSession}`;
    configureSession({ locations: [
      { id: 'primary', name: 'Primary location', kind: 'primary', position: 0 },
      { id: locationId, name: 'North shelf', kind: 'area', position: 1, shelfId: 'shelf-a' },
    ] });
    const { page: desktop } = await newDevice();
    await first.setViewportSize({ width: 390, height: 844 });
    await Promise.all([first.goto(sessionUrl), desktop.goto(sessionUrl)]);
    await first.getByTestId('button-open-photo-capture').click();
    const area = first.getByTestId('select-capture-location');
    await area.selectOption(locationId);
    await first.getByTestId('text-capture-scope').filter({ hasText: /A workspace exact · Saved sync count · North shelf/ }).waitFor();
    assert.equal(await first.getByTestId('input-capture-wide').getAttribute('capture'), 'environment');
    assert.equal(await first.getByTestId('input-capture-detail').getAttribute('capture'), 'environment');
    assert.equal(await first.getByTestId('input-capture-gallery').getAttribute('capture'), null);
    await first.getByTestId('input-capture-set-name').fill('North shelf handoff');
    await first.getByTestId('input-capture-wide').setInputFiles({ name: 'overview.png', mimeType: 'image/png', buffer: png });
    first.once('dialog', dialog => dialog.dismiss());
    await area.selectOption('primary');
    await first.waitForFunction(() => document.querySelector('[data-testid="select-capture-location"]')?.value === 'north-shelf');
    await first.getByTestId('input-capture-gallery').setInputFiles({ name: 'label.png', mimeType: 'image/png', buffer: png });
    let release, reached;
    const held = new Promise(resolve => { release = resolve; });
    const started = new Promise(resolve => { reached = resolve; });
    let transfers = 0;
    await first.route(`${origin}/fake-upload/**`, async route => {
      if (++transfers === 1) return route.fulfill({ status: 503, body: 'Transfer failed' });
      if (transfers === 3) { reached(); await held; }
      await route.fulfill({ status: 200, body: '' });
    });
    const save = first.getByTestId('button-save-capture');
    await save.click();
    await first.getByTestId('text-capture-error').filter({ hasText: /did not upload/ }).waitFor();
    assert.match(await first.getByTestId('row-capture-photo-0').innerText(), /Failed/);
    assert.match(await first.getByTestId('row-capture-photo-1').innerText(), /Uploaded — not yet saved/);
    assert.equal(photoSets.length, 1);
    const set = photoSets[0];
    const review = desktop.getByTestId(`button-review-photo-set-${set.id}`);
    assert.equal(set.photos.length, 0);
    await desktop.getByTestId('button-refresh-photo-review').click();
    assert.equal(await review.count(), 0, 'an empty reservation does not enter the saved review list');
    assert.equal(await first.getByTestId('status-capture-ready').count(), 0);

    loseNextPhotoSaveResponse();
    await save.click();
    await started;
    assert.equal(await area.isDisabled(), true, 'pending transfers cannot be redirected to another area');
    assert.equal(await first.getByTestId('button-close-photo-capture').isDisabled(), true);
    assert.equal(await first.getByTestId('status-capture-ready').count(), 0);
    assert.equal(set.photos.length, 0);
    release();
    await first.getByTestId('status-capture-ready').filter({ hasText: /2 saved photos/ }).waitFor();
    assert.equal(transfers, 3, 'only the failed photo was retried');
    assert.equal(photoSets.length, 1, 'a lost save response does not create a duplicate set');
    assert.equal(set.locationId, locationId);
    const grants = requests.filter(request => request.pathname === '/api/storage/uploads/request-url');
    assert.equal(grants.length, 3);
    assert.ok(grants.every(request => request.scope === yardA && request.data.locationId === locationId && request.data.photoSetId === set.id));
    assert.equal(requests.filter(request => request.method === 'PUT' && request.pathname === `/api/yard/photo-sets/${set.id}`).length, 1,
      'a lost acknowledgement is reconciled from durable state without rewriting the set');

    await desktop.route('**/api/storage/objects/**', route => route.fulfill({ status: 200, contentType: 'image/png', body: png }));
    await desktop.getByTestId('button-refresh-photo-review').click();
    await review.filter({ hasText: /North shelf · 2 photos/ }).click();
    await desktop.getByTestId('button-inspect-photo-details').click();
    const detail = desktop.getByTestId('dialog-count-photo-detail');
    await detail.getByText('Photo 1 of 2.', { exact: false }).waitFor();
    await desktop.getByTestId('button-zoom-in-detail-photo').click();
    assert.equal(await desktop.getByTestId('img-count-photo-detail').evaluate(img => img.style.width), '150%');
    await desktop.getByTestId('button-next-detail-photo').click();
    await detail.getByText('Photo 2 of 2.', { exact: false }).waitFor();
    await desktop.keyboard.press('Escape');
    await detail.waitFor({ state: 'hidden' });
    await desktop.getByTestId('button-layout-vertical').click();
    await desktop.getByTestId('button-place-pin').click();
    await desktop.getByTestId('photo-board').click({ position: { x: 35, y: 35 } });
    const label = desktop.locator('[data-testid^="input-pin-label-"]').first();
    const pinId = (await label.getAttribute('data-testid')).slice('input-pin-label-'.length);
    await label.fill('North shelf loose pieces');
    await desktop.getByTestId(`input-pin-quantity-${pinId}`).fill('7');
    await desktop.getByTestId(`select-pin-item-${pinId}`).selectOption(syncItem);
    await desktop.getByTestId('button-save-photo-set').click();
    await desktop.getByTestId('status-photo-pile-success').filter({ hasText: /changes are saved/ }).waitFor();
    const getLines = async () => desktop.evaluate(async ({ id, yard }) => (await (await fetch(`/api/yard/sessions/${id}`, { headers: { 'x-workspace-id': yard } })).json()).lines, { id: syncSession, yard: yardA });
    assert.deepEqual(await getLines(), [], 'uploading, composing and saving a mapped pin never alter inventory');
    assert.equal(await desktop.getByTestId('button-apply-pin-totals').isDisabled(), true);
    await desktop.getByTestId('button-review-photo-apply').click();
    await desktop.getByTestId('button-apply-pin-totals').click();
    await desktop.getByTestId('status-photo-pile-success').filter({ hasText: /Applied/ }).waitFor();
    const [line] = await getLines();
    assert.deepEqual([line.locationId, line.primarySingles, line.totalLinearFeet], [locationId, 7, 140]);
    await desktop.getByTestId('button-review-photo-apply').click();
    const [reapplied] = await Promise.all([
      desktop.waitForResponse(response => response.url().endsWith(`/photo-sets/${set.id}/apply`)),
      desktop.getByTestId('button-apply-pin-totals').click(),
    ]);
    assert.ok(reapplied.ok());
    assert.equal((await getLines())[0].primarySingles, 7, 'applying the same saved totals again adds no pieces');

    await first.getByTestId('button-start-another-capture').click();
    await first.getByTestId('input-capture-detail').setInputFiles({ name: 'unsubmitted.png', mimeType: 'image/png', buffer: png });
    let denied = true;
    await first.route(`**/api/yard/sessions/${syncSession}`, route => denied
      ? route.fulfill({ status: 404, json: { error: 'Yard access lost' } }) : route.fallback());
    await first.getByTestId('session-access-lost').waitFor({ timeout: 10000 });
    assert.equal(await save.count(), 0);
    assert.equal(photoSets.length, 1);
    denied = false;
    await first.getByTestId('button-reload-capture-access').click();
    await first.getByTestId('row-capture-photo-0').filter({ hasText: 'unsubmitted.png' }).waitFor();

    const unrelatedSet = { ...set, id: 'other-north-shelf-set', title: 'Different set at the same shelf', pins: [], appliedTotals: [] };
    await desktop.route(`**/api/yard/sessions/${syncSession}/photo-sets`, route => route.fulfill({ json: [unrelatedSet] }));
    await desktop.getByTestId('button-refresh-photo-review').click();
    await desktop.getByTestId('text-requested-photo-set-missing').waitFor();
    assert.equal(await desktop.getByTestId('select-photo-set').inputValue(), '', 'a removed handoff never opens a different set automatically');
    assert.deepEqual(errors, []);
  });
});

test("photo editors survive populated location switches, deletion, and late saves without losing newer edits", { timeout: 180000 }, async () => {
  await yardSyncFixture(async ({ first, origin, errors, photoSets, configureSession }) => {
    configureSession({
      countMethod: "areas_first",
      currentLocationId: "area-north",
      locations: [
        { id: "area-north", name: "North", kind: "area", position: 0 },
        { id: "area-south", name: "South", kind: "area", position: 1 },
      ],
    });
    const makeSet = (id, title, locationId) => ({
      id, title, locationId, sessionId: syncSession, compositionMode: "horizontal",
      photos: [], pins: [], appliedTotals: [], appliedCountKind: null,
      createdAt: "2026-10-27T00:00:00.000Z", updatedAt: "2026-10-27T00:00:00.000Z",
    });
    photoSets.push(makeSet("north-a", "North A", "area-north"),
      makeSet("north-b", "North B", "area-north"), makeSet("south-a", "South A", "area-south"));
    await first.goto(`${origin}/sessions/${syncSession}`);
    const title = first.getByTestId("input-photo-set-title");
    await title.waitFor();
    assert.equal(await title.inputValue(), "North A");
    await first.getByTestId("button-location-area-south").click();
    await first.waitForFunction(() => document.querySelector('[data-testid="input-photo-set-title"]')?.value === "South A");
    await first.getByTestId("button-location-area-north").click();
    await first.waitForFunction(() => document.querySelector('[data-testid="input-photo-set-title"]')?.value === "North A");

    let releaseSave;
    let saveStarted;
    let holdNext = true;
    let savePending = new Promise(resolve => { releaseSave = resolve; });
    let saveRequested = new Promise(resolve => { saveStarted = resolve; });
    await first.route("**/api/yard/photo-sets/north-a", async route => {
      if (route.request().method() === "PUT" && holdNext) {
        holdNext = false;
        saveStarted();
        await savePending;
      }
      await route.fallback();
    });
    await title.fill("North A submitted");
    await first.getByTestId("button-save-photo-set").click();
    await saveRequested;
    first.once("dialog", dialog => dialog.accept());
    await first.getByTestId("select-photo-set").selectOption("north-b");
    await first.waitForFunction(() => document.querySelector('[data-testid="input-photo-set-title"]')?.value === "North B");
    const lateResponse = first.waitForResponse(response => response.url().endsWith("/photo-sets/north-a") && response.request().method() === "PUT");
    releaseSave();
    await lateResponse;
    // Wait for mutation settlement rather than checking before its callback.
    await first.waitForFunction(() => !document.querySelector('[data-testid="button-save-photo-set"]')?.textContent.includes("Saving"));
    assert.equal(await title.inputValue(), "North B", "A's late response cannot replace B's editor");
    assert.equal(photoSets.find(set => set.id === "north-b").title, "North B");

    await first.getByTestId("select-photo-set").selectOption("north-a");
    await first.waitForFunction(() => document.querySelector('[data-testid="input-photo-set-title"]')?.value === "North A submitted");
    holdNext = true;
    savePending = new Promise(resolve => { releaseSave = resolve; });
    saveRequested = new Promise(resolve => { saveStarted = resolve; });
    await title.fill("North A saved");
    await first.getByTestId("button-save-photo-set").click();
    await saveRequested;
    await title.fill("North A newer unsaved");
    releaseSave();
    await first.getByText("Earlier edits saved. Your newer changes are still unsaved.").waitFor();
    assert.equal(await title.inputValue(), "North A newer unsaved");
    assert.equal(await first.getByTestId("button-save-photo-set").isEnabled(), true);
    await first.getByTestId("button-save-photo-set").click();
    await first.getByText("All photo, pin, and mapping changes are saved.").waitFor();
    assert.equal(photoSets.find(set => set.id === "north-a").title, "North A newer unsaved");

    first.once("dialog", dialog => dialog.accept());
    await first.getByTestId("button-delete-photo-set").click();
    await first.waitForFunction(() => document.querySelector('[data-testid="input-photo-set-title"]')?.value === "North B");
    assert.equal(await first.getByTestId("select-photo-set").inputValue(), "north-b");
    assert.deepEqual(errors, []);
  });
});

test("personal count defaults save to the account and start new sessions with that method", { timeout: 180000 }, async () => {
  await yardSyncFixture(async ({ first, errors, requests }) => {
    await first.goto(`${new URL(first.url()).origin}/settings`);
    await first.getByRole("heading", { name: "Personal Settings", exact: true }).waitFor();
    await first.getByTestId("settings-radio-areas-first").check();
    await first.getByTestId("button-save-personal-settings").click();
    await first.getByTestId("status-settings-save-success").waitFor();
    assert.ok(errors.length === 0, errors.join("\n"));

    await first.goto(`${new URL(first.url()).origin}/sessions`);
    await first.getByTestId("button-new-session").click();
    await first.getByRole("dialog", { name: "Start a count", exact: true }).waitFor();
    assert.equal(await first.getByTestId("radio-areas-first").isChecked(), true);
    assert.equal(await first.getByTestId("radio-primary-only").isChecked(), false);
    await first.getByTestId("input-area-name-0").waitFor();
    await first.getByTestId("input-area-name-0").fill("North section");
    await first.getByTestId("button-create-session").click();
    await first.waitForURL(/\/sessions\/created-session$/);
    const created = requests.find(request => request.method === "POST" && request.pathname === "/api/yard/sessions");
    assert.equal(created?.data.countMethod, "areas_first");
    assert.deepEqual(created?.data.areaNames, ["North section"]);
    assert.ok(errors.length === 0, errors.join("\n"));
  });
});

test("personal count preference remains selected and can be saved after a failed request", { timeout: 180000 }, async () => {
  await yardSyncFixture(async ({ first, errors, requests, failNextPersonalSettingsSave }) => {
    await first.goto(`${new URL(first.url()).origin}/settings`);
    await first.getByRole("heading", { name: "Personal Settings", exact: true }).waitFor();
    await first.getByTestId("settings-radio-areas-first").check();
    failNextPersonalSettingsSave();
    await first.getByTestId("button-save-personal-settings").click();

    const saveError = first.getByRole("alert").filter({ hasText: "Your preference could not be saved. Check your connection and try again." });
    await saveError.waitFor();
    assert.equal(await first.getByTestId("settings-radio-areas-first").isChecked(), true);
    assert.equal(await first.getByTestId("settings-radio-primary-only").isChecked(), false);
    assert.equal(await first.getByTestId("button-save-personal-settings").isEnabled(), true);

    await first.getByTestId("button-save-personal-settings").click();
    await first.getByTestId("status-settings-save-success").waitFor();
    await saveError.waitFor({ state: "hidden" });
    assert.deepEqual(requests.filter(request => request.method !== "GET" && request.pathname === "/api/yard/personal-settings")
      .map(request => request.data.defaultCountMethod), ["areas_first", "areas_first"]);
    assert.ok(errors.length === 0, errors.join("\n"));
  });
});

test("Clerk account and security controls stay reachable in personal settings on desktop and mobile", { timeout: 180000 }, async () => {
  await yardSyncFixture(async ({ first }) => {
    for (const viewport of [{ width: 1280, height: 800 }, { width: 360, height: 640 }]) {
      await first.setViewportSize(viewport);
      await first.goto(`${new URL(first.url()).origin}/settings`);
      await first.getByRole("heading", { name: "Personal Settings", exact: true }).waitFor();

      const accountControls = first.getByRole("tab", { name: "Profile", exact: true });
      await accountControls.waitFor({ state: "visible" });
      await first.getByLabel("Name", { exact: true }).waitFor({ state: "visible" });
      await first.getByRole("tab", { name: "Security", exact: true }).click();
      await first.getByRole("button", { name: "Manage password", exact: true }).waitFor({ state: "visible" });
      await first.getByRole("button", { name: "Manage two-step verification", exact: true }).waitFor({ state: "visible" });

      const dimensions = await first.evaluate(() => ({
        viewport: document.documentElement.clientWidth,
        document: document.documentElement.scrollWidth,
      }));
      assert.ok(dimensions.document <= dimensions.viewport,
        `Account controls overflow at ${viewport.width}px: ${JSON.stringify(dimensions)}`);
    }
  });
});

test("explicit custom-item save returns to the count with the created item selected after a retry", { timeout: 180_000 }, async () => {
  const root = fileURLToPath(new URL("../", import.meta.url));
  const clerkFixture = fileURLToPath(new URL("./fixtures/mobile-clerk.tsx", import.meta.url));
  const entry = `${root}tests/fixtures/mobile-entry.tsx`;
  const sessionId = "custom-item-retry-session";
  const session = {
    id: sessionId,
    title: "Custom item retry count",
    status: "in_progress",
    countMethod: "primary_only",
    currentLocationId: "primary",
    countDate: "2026-10-24",
    createdAt: "2026-10-24T12:00:00.000Z",
    updatedAt: "2026-10-24T12:00:00.000Z",
    lines: [],
    locations: [{ id: "primary", name: "Primary location", kind: "primary", position: 0 }],
  };
  const createdItem = {
    id: "custom-item-retry-created",
    vendor: "North Supply",
    sku: "CUSTOM-RETRY-42",
    description: "Schedule 40 conduit for the retry fixture",
    expandedDescription: "Fixture detail retained through a rejected save",
    unitLength: 20,
    liftSizes: [50],
    idNotes: "Fixture identification note",
    images: [],
    createdAt: "2026-10-24T12:00:00.000Z",
    updatedAt: "2026-10-24T12:00:00.000Z",
  };
  const oldPort = process.env.PORT;
  const oldBase = process.env.BASE_PATH;
  const cacheDir = await mkdtemp(path.join(tmpdir(), "pipeyard-custom-item-retry-"));
  process.env.PORT = "5001";
  process.env.BASE_PATH = "/";
  let vite;
  let browser;
  let createAttempts = 0;
  let releaseFirstCreate;
  let firstCreateStartedResolve;
  const firstCreateResponse = new Promise(resolve => { releaseFirstCreate = resolve; });
  const firstCreateStarted = new Promise(resolve => { firstCreateStartedResolve = resolve; });
  const submittedPayloads = [];
  const fixtureErrors = [];
  const server = createHttpServer(async (req, res) => {
    if (req.url?.startsWith("/api/")) {
      res.writeHead(500);
      res.end("API requests must be handled by the controlled browser fixture");
    } else if (req.headers.accept?.includes("text/html")) {
      res.setHeader("Content-Type", "text/html");
      res.end(await vite.transformIndexHtml(
        req.url,
        '<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><div id="root"></div><script type="module" src="/tests/fixtures/mobile-entry.tsx"></script></body></html>',
      ));
    } else {
      vite.middlewares(req, res);
    }
  });

  try {
    vite = await createViteServer({
      root,
      cacheDir,
      configFile: `${root}vite.config.ts`,
      logLevel: "error",
      resolve: {
        alias: [
          { find: /^@clerk\/react(?:\/internal)?$/, replacement: clerkFixture },
          { find: "@", replacement: `${root}src` },
        ],
      },
      server: { middlewareMode: { server }, hmr: { server } },
      optimizeDeps: { entries: [entry] },
      appType: "custom",
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const origin = `http://127.0.0.1:${server.address().port}`;
    const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ||
      (existsSync("/repl/tools/bin/chromium") ? "/repl/tools/bin/chromium" : undefined);
    browser = await chromium.launch({ executablePath, headless: true, args: ["--no-sandbox"] });

    const context = await browser.newContext({ serviceWorkers: "block" });
    const page = await context.newPage();
    page.setDefaultTimeout(15_000);
    const pageErrors = [];
    page.on("pageerror", error => pageErrors.push(error.message));
    await context.addInitScript(() => localStorage.setItem("layout.signedIn", "yes"));
    await page.route("**/api/**", async route => {
      const request = route.request();
      const pathname = new URL(request.url()).pathname;
      try {
        if (request.method() === "GET" && pathname === "/api/yard/me") {
          await route.fulfill({ json: { role: "member", userId: "custom-item-retry-fixture" } });
        } else if (request.method() === "GET" && pathname === "/api/yard/items") {
          await route.fulfill({ json: createAttempts > 1 ? [createdItem] : [] });
        } else if (request.method() === "GET" && pathname === `/api/yard/sessions/${sessionId}/photo-sets`) {
          await route.fulfill({ json: [] });
        } else if (request.method() === "GET" && pathname === `/api/yard/sessions/${sessionId}`) {
          await route.fulfill({ json: session });
        } else if (request.method() === "GET" && pathname === "/api/yard/items/supplied") {
          await route.fulfill({ json: [] });
        } else if (request.method() === "GET" && pathname === "/api/yard/personal-name") {
          await route.fulfill({ json: { name: "Company Yard" } });
        } else if (request.method() === "GET" && pathname === "/api/yard/personal-settings") {
          await route.fulfill({ json: { defaultCountMethod: "primary_only" } });
        } else if (request.method() === "GET" && pathname === "/api/yard/catalog-group-preferences") {
          await route.fulfill({ json: expandedCatalogView });
        } else if (request.method() === "GET" && pathname === "/api/yard/catalog-layout") {
          await route.fulfill({ json: { revision: 0, layout: { groups: [], assignments: [], groupOrderMode: "default", groupOrder: [], itemOrders: [] } } });
        } else if (request.method() === "GET" && pathname === "/api/yard/workspaces") {
          await route.fulfill({ json: [] });
        } else if (request.method() === "GET" && pathname === "/api/yard/summary") {
          await route.fulfill({ json: { catalogItemCount: 0, activeSessionCount: 1, totalPieces: 0, totalLinearFeet: 0, latestSession: null } });
        } else if (request.method() === "POST" && pathname === "/api/yard/items") {
          createAttempts += 1;
          submittedPayloads.push(request.postDataJSON());
          if (createAttempts === 1) {
            firstCreateStartedResolve();
            await route.fulfill(await firstCreateResponse);
          } else {
            await route.fulfill({ status: 201, json: createdItem });
          }
        } else {
          throw new Error(`Unexpected custom-item retry fixture request: ${request.method()} ${pathname}`);
        }
      } catch (error) {
        fixtureErrors.push(error.message);
        await route.fulfill({ status: 500, json: { error: error.message } });
      }
    });

    try {
      await page.goto(`${origin}/sessions/${sessionId}`);
      await page.getByRole("heading", { name: "Custom Item Retry Count", exact: true }).waitFor();
      await page.getByTestId("button-count-first-item").click();
      await page.getByTestId("button-add-custom-first-item").click();

      const form = page.getByRole("dialog", { name: "Add catalog item", exact: true });
      await form.waitFor({ state: "visible" });
      assert.equal(new URL(page.url()).pathname, "/catalog");
      assert.equal(new URL(page.url()).searchParams.get("returnTo"), sessionId);

      const values = {
        vendor: "North Supply",
        sku: "CUSTOM-RETRY-42",
        description: "Schedule 40 conduit for the retry fixture",
        expandedDescription: "Fixture detail retained through a rejected save",
        liftSizes: "50",
        idNotes: "Fixture identification note",
      };
      await page.getByTestId("input-item-vendor").fill(values.vendor);
      await page.getByTestId("input-item-sku").fill(values.sku);
      await page.getByTestId("input-item-description").fill(values.description);
      await page.getByTestId("input-item-expanded-description").fill(values.expandedDescription);
      await page.getByTestId("select-item-length").selectOption("20");
      await page.getByTestId("input-item-lift-sizes").fill(values.liftSizes);
      await page.getByTestId("input-item-id-notes").fill(values.idNotes);
      assert.equal(createAttempts, 0, "opening and filling the form does not create an item");

      const save = page.getByTestId("button-save-item");
      await save.click();
      await firstCreateStarted;
      assert.equal(await form.isVisible(), true, "the custom-item form remains open while create is unresolved");
      await page.keyboard.press("Escape");
      assert.equal(await form.isVisible(), true, "Escape cannot dismiss the form while create is pending");
      await page.mouse.click(5, 5);
      assert.equal(await form.isVisible(), true, "outside click cannot dismiss the form while create is pending");
      assert.equal(await page.getByTestId("input-item-vendor").inputValue(), values.vendor);
      assert.equal(await page.getByTestId("input-item-sku").inputValue(), values.sku);
      assert.equal(await page.getByTestId("input-item-description").inputValue(), values.description);
      assert.equal(await page.getByTestId("input-item-expanded-description").inputValue(), values.expandedDescription);
      assert.equal(await page.getByTestId("select-item-length").inputValue(), "20");
      assert.equal(await page.getByTestId("input-item-lift-sizes").inputValue(), values.liftSizes);
      assert.equal(await page.getByTestId("input-item-id-notes").inputValue(), values.idNotes);
      assert.equal(await save.isDisabled(), true, "another create cannot start while the request is pending");
      releaseFirstCreate({ status: 500, json: { error: "Controlled create rejection" } });
      const error = page.getByRole("alert");
      await error.getByText("Could not add this item. Please try again.", { exact: true }).waitFor();

      assert.equal(await form.isVisible(), true, "the custom-item form remains open after the failed create");
      assert.equal(new URL(page.url()).pathname, "/catalog", "failure does not navigate away from the catalog form");
      assert.equal(new URL(page.url()).searchParams.get("returnTo"), sessionId);
      assert.equal(await page.getByTestId("input-item-vendor").inputValue(), values.vendor);
      assert.equal(await page.getByTestId("input-item-sku").inputValue(), values.sku);
      assert.equal(await page.getByTestId("input-item-description").inputValue(), values.description);
      assert.equal(await page.getByTestId("input-item-expanded-description").inputValue(), values.expandedDescription);
      assert.equal(await page.getByTestId("select-item-length").inputValue(), "20");
      assert.equal(await page.getByTestId("input-item-lift-sizes").inputValue(), values.liftSizes);
      assert.equal(await page.getByTestId("input-item-id-notes").inputValue(), values.idNotes);
      assert.equal(await save.isEnabled(), true, "the explicit retry action remains available");
      assert.equal(createAttempts, 1, "the first failure does not trigger an automatic retry");

      await save.click();
      await page.waitForURL(url =>
        new URL(url).pathname === `/sessions/${sessionId}` &&
        new URL(url).searchParams.get("selectItem") === createdItem.id,
      );
      await page.getByTestId(`input-primary-singles-${createdItem.id}`).waitFor({ state: "visible" });
      assert.equal(await page.getByTestId("input-session-item-search").count(), 1);
      assert.equal(createAttempts, 2, "one explicit retry produced the successful create");
      assert.deepEqual(submittedPayloads, [
        {
          vendor: values.vendor,
          sku: values.sku,
          description: values.description,
          expandedDescription: values.expandedDescription,
          unitLength: 20,
          liftSizes: [50],
          idNotes: values.idNotes,
          images: [],
        },
        {
          vendor: values.vendor,
          sku: values.sku,
          description: values.description,
          expandedDescription: values.expandedDescription,
          unitLength: 20,
          liftSizes: [50],
          idNotes: values.idNotes,
          images: [],
        },
      ]);
    } finally {
      await context.close();
      assert.deepEqual(pageErrors, [], "the real application renders without uncaught browser errors");
      assert.deepEqual(fixtureErrors, [], "all requests use the local controlled API fixture");
    }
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

test("session workflow keeps expanded SKU-first progress labels correct at phone and desktop widths", { timeout: 180_000 }, async () => {
  const root = fileURLToPath(new URL("../", import.meta.url));
  const clerkFixture = fileURLToPath(new URL("./fixtures/mobile-clerk.tsx", import.meta.url));
  const entry = `${root}tests/fixtures/mobile-entry.tsx`;
  const sessionId = "session-sections-fixture";
  const selectedItemId = "session-sections-counted-item";
  const uncountedItemId = "session-sections-uncounted-item";
  const longSkuItemId = "session-sections-long-sku-item";
  const longSku = "B54SH120GLV-EXTREMELY-LONG-IDENTIFIER-1234567890-ABCDEF";
  const items = [
    {
      id: selectedItemId,
      vendor: "BLI",
      sku: "B54SH120GLV",
      description: "Saved conduit count",
      unitLength: 10,
      liftSizes: [],
      images: [],
      createdAt: "2026-10-24T12:00:00.000Z",
      updatedAt: "2026-10-24T12:00:00.000Z",
    },
    {
      id: uncountedItemId,
      vendor: "North Supply",
      sku: "R-20",
      description: "Uncounted conduit",
      unitLength: 20,
      liftSizes: [],
      images: [],
      createdAt: "2026-10-24T12:00:00.000Z",
      updatedAt: "2026-10-24T12:00:00.000Z",
    },
    {
      id: longSkuItemId,
      vendor: "BLI",
      sku: longSku,
      description: "Long identifier wrapping fixture",
      unitLength: 20,
      liftSizes: [],
      images: [],
      createdAt: "2026-10-24T12:00:00.000Z",
      updatedAt: "2026-10-24T12:00:00.000Z",
    },
  ];
  const session = {
    id: sessionId,
    title: "Section order count",
    status: "in_progress",
    countMethod: "primary_only",
    currentLocationId: "primary",
    countDate: "2026-10-24",
    createdAt: "2026-10-24T12:00:00.000Z",
    updatedAt: "2026-10-24T12:00:00.000Z",
    lines: [{
      id: "saved-line",
      itemId: selectedItemId,
      locationId: "primary",
      unitLengthSnapshot: 10,
      primarySingles: 12,
      primaryBundleCount: 0,
      primaryBundleSize: 5,
      overstockSingles: 0,
      overstockLifts: [],
      damagedSingles: 0,
      entryNote: "",
      entryPhotos: [],
      totalPieces: 12,
      totalLinearFeet: 120,
    }],
    locations: [{ id: "primary", name: "Primary location", kind: "primary", position: 0 }],
  };
  const oldPort = process.env.PORT;
  const oldBase = process.env.BASE_PATH;
  const cacheDir = await mkdtemp(path.join(tmpdir(), "pipeyard-session-sections-"));
  process.env.PORT = "5001";
  process.env.BASE_PATH = "/";
  let vite;
  let browser;
  const pageErrors = [];
  const fixtureErrors = [];
  const mutations = [];
  const server = createHttpServer(async (req, res) => {
    if (req.url?.startsWith("/api/")) {
      res.writeHead(500);
      res.end("API requests must be handled by the controlled browser fixture");
    } else if (req.headers.accept?.includes("text/html")) {
      res.setHeader("Content-Type", "text/html");
      res.end(await vite.transformIndexHtml(
        req.url,
        '<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><div id="root"></div><script type="module" src="/tests/fixtures/mobile-entry.tsx"></script></body></html>',
      ));
    } else {
      vite.middlewares(req, res);
    }
  });

  try {
    vite = await createViteServer({
      root,
      cacheDir,
      configFile: `${root}vite.config.ts`,
      logLevel: "error",
      resolve: {
        alias: [
          { find: /^@clerk\/react(?:\/internal)?$/, replacement: clerkFixture },
          { find: "@", replacement: `${root}src` },
        ],
      },
      server: { middlewareMode: { server }, hmr: { server } },
      optimizeDeps: { entries: [entry] },
      appType: "custom",
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const origin = `http://127.0.0.1:${server.address().port}`;
    const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ||
      (existsSync("/repl/tools/bin/chromium") ? "/repl/tools/bin/chromium" : undefined);
    browser = await chromium.launch({ executablePath, headless: true, args: ["--no-sandbox"] });
    const context = await browser.newContext({ serviceWorkers: "block" });
    const page = await context.newPage();
    page.setDefaultTimeout(15_000);
    page.on("pageerror", error => pageErrors.push(error.message));
    await context.addInitScript(() => localStorage.setItem("layout.signedIn", "yes"));
    await page.route("**/api/**", async route => {
      const request = route.request();
      const pathname = new URL(request.url()).pathname;
      try {
        if (request.method() !== "GET") mutations.push(`${request.method()} ${pathname}`);
        if (request.method() === "GET" && pathname === "/api/yard/me") {
          await route.fulfill({ json: { role: "member", userId: "session-sections-fixture" } });
        } else if (request.method() === "GET" && pathname === "/api/yard/items") {
          await route.fulfill({ json: items });
        } else if (request.method() === "GET" && pathname === `/api/yard/sessions/${sessionId}/photo-sets`) {
          await route.fulfill({ json: [] });
        } else if (request.method() === "GET" && pathname === `/api/yard/sessions/${sessionId}`) {
          await route.fulfill({ json: session });
        } else if (request.method() === "GET" && pathname === "/api/yard/sessions") {
          await route.fulfill({ json: [session] });
        } else if (request.method() === "GET" && pathname === "/api/yard/personal-name") {
          await route.fulfill({ json: { name: "Company Yard" } });
        } else if (request.method() === "GET" && pathname === "/api/yard/personal-settings") {
          await route.fulfill({ json: { defaultCountMethod: "primary_only" } });
        } else if (request.method() === "GET" && pathname === "/api/yard/catalog-group-preferences") {
          await route.fulfill({ json: expandedCatalogView });
        } else if (request.method() === "GET" && pathname === "/api/yard/catalog-layout") {
          await route.fulfill({ json: { revision: 0, layout: { groups: [], assignments: [], groupOrderMode: "default", groupOrder: [], itemOrders: [] } } });
        } else if (request.method() === "GET" && pathname === "/api/yard/workspaces") {
          await route.fulfill({ json: [] });
        } else if (request.method() === "GET" && pathname === "/api/yard/summary") {
          await route.fulfill({ json: { catalogItemCount: items.length, activeSessionCount: 1, totalPieces: 12, totalLinearFeet: 120, latestSession: session } });
        } else {
          throw new Error(`Unexpected session sections fixture request: ${request.method()} ${pathname}`);
        }
      } catch (error) {
        fixtureErrors.push(error.message);
        await route.fulfill({ status: 500, json: { error: error.message } });
      }
    });

    try {
      await page.goto(`${origin}/sessions/${sessionId}`);
      await page.getByRole("heading", { name: "Section Order Count", exact: true }).waitFor();
      const chooser = page.getByLabel("Choose a catalog item", { exact: true });
      const areas = page.locator('[aria-label="Location totals"]');
      const countingMethod = page.locator('[aria-label="Counting method"]');
      const disclosure = page.getByTestId("session-items-disclosure");
      const summary = disclosure.locator("summary");
      const itemProgress = page.getByTestId("session-item-progress");
      await chooser.waitFor({ state: "visible" });
      await areas.waitFor({ state: "visible" });
      await page.getByTestId("input-session-item-search").fill("B54SH120GLV");
      await page.getByTestId(`option-session-item-${selectedItemId}`).click();
      await page.getByTestId(`card-count-item-${selectedItemId}`).waitFor({ state: "visible" });
      const selectedCountInput = page.getByTestId(`input-primary-singles-${selectedItemId}`);

      assert.equal(await selectedCountInput.inputValue(), "12", "the chosen item's saved quantity is visible");
      assert.equal(await disclosure.evaluate(element => element.open), false, "session progress starts collapsed");
      assert.equal(await itemProgress.isVisible(), false, "progress details are hidden until expanded");
      assert.equal(await page.getByTestId("button-session-progress-" + selectedItemId).count(), 1);
      assert.equal(await chooser.evaluate(element => {
        const chooserSection = element.closest(".relative.mb-5");
        return chooserSection?.nextElementSibling?.getAttribute("aria-label");
      }), "Counting method", "Choose how to count follows the catalog chooser");
      assert.equal(await countingMethod.evaluate(element => element.nextElementSibling?.getAttribute("aria-label")),
        "Location totals", "Count areas immediately follows Choose how to count");
      assert.equal(await disclosure.evaluate(element => {
        const actions = document.querySelector('[aria-label="Session actions"]');
        return Boolean(actions && (actions.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING));
      }), true, "Session Items follows the session actions at the bottom of the visible page");

      for (const viewport of [{ width: 390, height: 844 }, { width: 1280, height: 900 }]) {
        await page.setViewportSize(viewport);
        await page.evaluate(() => window.scrollTo(0, 0));
        assert.equal(await chooser.isVisible(), true, "the catalog chooser remains visible at each viewport");
        assert.equal(await areas.isVisible(), true, "Count Areas remains visible at each viewport");
        assert.equal(await chooser.evaluate(element => element.getBoundingClientRect().width > 0), true);
        assert.equal(await areas.evaluate(element => element.getBoundingClientRect().width > 0), true);
        assert.equal(await page.getByTestId("session-header-status").innerText(), "In progress");
        const startedDate = await page.evaluate(value => new Date(value).toLocaleDateString(undefined, {
          month: "short", day: "numeric", year: "numeric",
        }), session.countDate);
        const savedDate = await page.evaluate(value => new Date(value).toLocaleDateString(undefined, {
          month: "short", day: "numeric", year: "numeric",
        }), session.updatedAt);
        assert.equal(await page.getByTestId("session-header-count-started").innerText(), `Count Started: ${startedDate}`);
        assert.equal(await page.getByTestId("session-header-last-saved").innerText(), `Last Saved: ${savedDate}`);

        const backLink = page.getByRole("link", { name: "All sessions", exact: true });
        const calculatorButton = page.getByRole("button", { name: "Calculator", exact: true });
        assert.equal((await backLink.innerText()).trim(), "", "All sessions is icon-only");
        assert.equal(await backLink.locator("svg").count(), 1, "All sessions uses its navigation icon");
        assert.equal(await calculatorButton.locator("svg").count(), 1, "Calculator is an icon control with an accessible name");
        assert.equal(await backLink.evaluate(element => {
          const group = element.parentElement;
          return group?.getAttribute("aria-label") === "Session controls" &&
            element.getBoundingClientRect().left < group.querySelector('[data-testid="button-toggle-calculator"]').getBoundingClientRect().left;
        }), true, "All sessions and Calculator are grouped together on the header's left side");
        for (const control of [backLink, calculatorButton]) {
          const box = await control.boundingBox();
          assert.ok(box && box.x >= 0 && box.x + box.width <= viewport.width,
            `Header control stays within the ${viewport.width}px viewport`);
          assert.ok(box.height >= 44, "Header controls provide a touch-sized target");
        }
        await calculatorButton.click();
        assert.equal(await calculatorButton.getAttribute("aria-expanded"), "true", "the header Calculator control opens the existing calculator");
        await page.getByTestId("calculator-key-=").waitFor({ state: "visible" });
        await calculatorButton.click();
        assert.equal(await calculatorButton.getAttribute("aria-expanded"), "false", "the header Calculator control closes the calculator");
        assert.equal(await disclosure.evaluate(element => element.open), false, "the disclosure stays collapsed while resizing");

        await summary.focus();
        await summary.press("Enter");
        assert.equal(await disclosure.evaluate(element => element.open), true, "the native disclosure opens from the keyboard");
        await page.getByTestId(`button-session-progress-${selectedItemId}`).waitFor({ state: "visible" });
        await page.getByTestId(`button-session-progress-${uncountedItemId}`).waitFor({ state: "visible" });
        await page.getByTestId(`button-session-progress-${longSkuItemId}`).waitFor({ state: "visible" });
        await page.getByTestId("button-show-all-session-items").waitFor({ state: "visible" });
        await page.getByTestId("button-show-uncounted-session-items").waitFor({ state: "visible" });
        assert.equal(await page.getByTestId(`button-session-progress-${selectedItemId}`).getAttribute("aria-pressed"), "true");
        assert.equal(await page.getByTestId("button-session-progress-" + uncountedItemId).isVisible(), true);
        const selectedProgressRow = page.getByTestId(`button-session-progress-${selectedItemId}`);
        const uncountedProgressRow = page.getByTestId(`button-session-progress-${uncountedItemId}`);
        assert.equal(await selectedProgressRow.getByText("Saved conduit count", { exact: true }).isVisible(), true, "progress-row descriptions remain visible");
        assert.equal(await selectedProgressRow.getByText("Counted", { exact: true }).isVisible(), true, "counted status remains visible");
        assert.equal(await selectedProgressRow.getByText("12 pcs", { exact: true }).isVisible(), true, "saved quantity remains visible");
        assert.equal(await uncountedProgressRow.getByText("Not yet counted", { exact: true }).isVisible(), true, "uncounted status remains visible");

        const skuLabel = page.getByTestId(`text-session-progress-label-${selectedItemId}`);
        const skuText = page.getByTestId(`text-session-progress-sku-${selectedItemId}`);
        const vendorText = page.getByTestId(`text-session-progress-vendor-${selectedItemId}`);
        assert.equal(
          (await skuLabel.innerText()).replace(/\s+/g, " ").trim(),
          "B54SH120GLV - BLI",
          "the expanded progress row itself presents SKU before vendor",
        );
        assert.equal(await skuLabel.evaluate(element => element.children[0].getAttribute("data-testid")), `text-session-progress-sku-${selectedItemId}`, "SKU is the first progress-row label");
        assert.equal(await skuLabel.evaluate(element => element.children[1].getAttribute("data-testid")), `text-session-progress-vendor-${selectedItemId}`, "vendor follows the SKU in the progress-row label");
        const typography = await Promise.all([
          skuText.evaluate(element => ({ size: getComputedStyle(element).fontSize, weight: getComputedStyle(element).fontWeight })),
          vendorText.evaluate(element => ({ size: getComputedStyle(element).fontSize, weight: getComputedStyle(element).fontWeight })),
        ]);
        assert.equal(parseFloat(typography[0].size), 22, "progress-row SKU uses the 22px count-card heading size");
        assert.equal(parseFloat(typography[1].size), 11, "progress-row vendor uses the 11px secondary size");
        assert.equal(parseFloat(typography[0].size) / parseFloat(typography[1].size), 2, "progress-row SKU is twice the vendor-code size");
        assert.ok(Number(typography[0].weight) >= 700, "progress-row SKU is bold");
        assert.equal(Number(typography[1].weight), 400, "progress-row vendor code remains normal weight");
        const longSkuLabel = page.getByTestId(`text-session-progress-label-${longSkuItemId}`);
        assert.equal(
          (await longSkuLabel.innerText()).replace(/\s+/g, " ").trim(),
          `${longSku} - BLI`,
          "the full long identifier remains readable in the progress row",
        );
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, `expanded labels do not cause horizontal page overflow at ${viewport.width}px`);

        await page.getByTestId("button-show-uncounted-session-items").click();
        assert.equal(await page.getByTestId(`button-session-progress-${selectedItemId}`).isVisible(), false, "the existing uncounted filter still works");
        assert.equal(await page.getByTestId(`button-session-progress-${uncountedItemId}`).isVisible(), true);
        await page.getByTestId("button-show-all-session-items").click();
        assert.equal(await selectedCountInput.inputValue(), "12", "expanding and filtering does not change saved count data");
        assert.equal(await page.getByTestId(`card-count-item-${selectedItemId}`).isVisible(), true, "the selected item remains unchanged");
        assert.equal(await page.getByTestId(`button-session-progress-${selectedItemId}`).getAttribute("aria-pressed"), "true");

        await page.getByTestId(`button-session-progress-${uncountedItemId}`).click();
        await page.getByTestId(`card-count-item-${uncountedItemId}`).waitFor({ state: "visible" });
        assert.equal(await page.getByTestId(`button-session-progress-${uncountedItemId}`).getAttribute("aria-pressed"), "true", "expanded progress items retain their selection action");
        await page.getByTestId("input-session-item-search").fill("B54SH120GLV");
        await page.getByTestId(`option-session-item-${selectedItemId}`).click();
        assert.equal(await page.getByTestId(`input-primary-singles-${selectedItemId}`).inputValue(), "12", "returning to a saved item restores its count");

        await summary.press("Enter");
        assert.equal(await disclosure.evaluate(element => element.open), false, "the disclosure can be collapsed again from the keyboard");
      }
      assert.deepEqual(mutations, [], "section navigation and filters do not write count data");
      await page.getByRole("link", { name: "All sessions", exact: true }).click();
      await page.waitForURL(`${origin}/sessions`);
      assert.equal(new URL(page.url()).pathname, "/sessions", "All sessions keeps its existing destination");
    } finally {
      await context.close();
      assert.deepEqual(pageErrors, [], "the real session page renders without uncaught browser errors");
      assert.deepEqual(fixtureErrors, [], "all requests use the controlled API fixture");
    }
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

test("catalog search matches vendor, SKU, and description without creating selections", () => {
  const items = [
    { id: "a", vendor: "Acme", sku: "R-10", description: "Rigid conduit" },
    { id: "b", vendor: "North", sku: "EMT-20", description: "Electrical tubing" },
  ];
  assert.deepEqual(searchCountCatalogItems(items, "acme"), [items[0]]);
  assert.deepEqual(searchCountCatalogItems(items, " EMT-20 "), [items[1]]);
  assert.deepEqual(searchCountCatalogItems(items, "tubing"), [items[1]]);
  assert.deepEqual(searchCountCatalogItems(items, "no match"), []);
  assert.deepEqual(searchCountCatalogItems(items, ""), items);
  assert.match(app, /role="combobox"/);
  assert.match(app, /role="option"/);
  assert.match(app, /selectCatalogItem\(item\)/);
  assert.match(app, /onKeyDown=\{event => \{/);
  assert.match(app, /onChange=\{event => \{setItemSearch\(event\.target\.value\)/);
});

test("administrator catalog search matches expanded descriptions without changing account scoping", () => {
  const items = [
    {
      id: "expanded-only",
      vendor: "Acme",
      sku: "R-10",
      description: "Rigid conduit",
      expandedDescription: "Hot-dip galvanized steel",
    },
    {
      id: "other",
      vendor: "North",
      sku: "EMT-20",
      description: "Electrical tubing",
      expandedDescription: "Thin wall",
    },
  ];

  assert.deepEqual(filterAdminCatalogItems(items, "galvanized"), [items[0]]);
  assert.deepEqual(filterAdminCatalogItems(items, "acme"), [items[0]]);
  assert.deepEqual(filterAdminCatalogItems(items, "emt-20"), [items[1]]);
  assert.deepEqual(filterAdminCatalogItems(items, "electrical tubing"), [items[1]]);
  assert.deepEqual(filterAdminCatalogItems(items, ""), items);
  assert.deepEqual(filterAdminCatalogItems(items, "not present"), []);
  assert.match(admin, /useListYardItems\(q\(userId\)/);
  assert.match(admin, /filterAdminCatalogItems\(items\.data \?\? \[\], search\)/);
});

test("session progress uses saved lines for the active location and distinguishes saved zero from uncounted", () => {
  const items = [
    { id: "counted", vendor: "Acme", sku: "R-10", description: "Rigid conduit" },
    { id: "zero", vendor: "Acme", sku: "R-20", description: "EMT conduit" },
    { id: "uncounted", vendor: "North", sku: "S-30", description: "Strut channel" },
  ];
  const lines = [
    { itemId: "counted", locationId: "north-yard", totalPieces: 12 },
    { itemId: "counted", locationId: "south-yard", totalPieces: 7 },
    { itemId: "zero", locationId: "north-yard", totalPieces: 0 },
  ];

  assert.deepEqual(
    getCountSessionProgress(items, lines, "north-yard"),
    [
      { item: items[0], counted: true, quantity: 12 },
      { item: items[1], counted: true, quantity: 0 },
      { item: items[2], counted: false, quantity: 0 },
    ],
  );
  assert.deepEqual(
    getCountSessionProgress(items, lines, "south-yard").map(({ counted, quantity }) => ({ counted, quantity })),
    [
      { counted: true, quantity: 7 },
      { counted: false, quantity: 0 },
      { counted: false, quantity: 0 },
    ],
  );
  assert.deepEqual(
    filterUncountedSessionProgress(getCountSessionProgress(items, lines, "north-yard"), true).map(({ item }) => item.id),
    ["uncounted"],
  );
  assert.deepEqual(
    filterUncountedSessionProgress(getCountSessionProgress(items, lines, "south-yard"), true).map(({ item }) => item.id),
    ["zero", "uncounted"],
  );
  const northProgress = getCountSessionProgress(items, lines, "north-yard");
  assert.equal(filterUncountedSessionProgress(northProgress, false), northProgress);

  assert.match(sessionPage, /getCountSessionProgress\(items, lines, activeLocation\?\.id \?\? null\)/);
  assert.match(sessionPage, /filterUncountedSessionProgress\(sessionProgress, showOnlyUncounted\)/);
  assert.match(sessionPage, /aria-label="Filter session items"/);
  assert.match(sessionPage, /data-testid="button-show-all-session-items"/);
  assert.match(sessionPage, /data-testid="button-show-uncounted-session-items"/);
  assert.match(sessionPage, /sessionProgress\.filter\(progress => progress\.counted\)\.length} of \{sessionProgress\.length} counted/);
  assert.match(sessionPage, /visibleSessionProgress\.map\(\(\{ item, counted, quantity \}\)/);
  assert.match(sessionPage, /aria-label="Session item progress"/);
  assert.match(sessionPage, /data-testid=\{`button-session-progress-\$\{item\.id\}`\}/);
  assert.match(sessionPage, /onClick=\{\(\) => selectCatalogItem\(item\)\}/);
  assert.match(sessionPage, /counted \? 'Counted' : 'Not yet counted'/);
  assert.match(sessionPage, /fmt\(quantity\)/);
  const selectItem = sessionPage.match(/const selectCatalogItem =[\s\S]*?const moveToLocation/)?.[0];
  assert.ok(selectItem, "the progress action uses the existing item-selection handler");
  assert.match(selectItem, /setSelectedItemId\(item\.id\)/);
  assert.match(selectItem, /card-count-item-\$\{item\.id\}/);
  assert.doesNotMatch(selectItem, /saveCount|saveLocationLine|setLines|setCount/);
  assert.match(sessionPage, /existing=\{existingLine\}/);
});

test("session header exposes status, dates, icon-only navigation, and calculator", () => {
  assert.match(sessionPage, /headerMeta=\{!accessLost && detail\.data && <div[^>]*data-testid="session-header-metadata"/);
  assert.match(sessionPage, /data-testid="session-header-status"[^>]*>[\s\S]*?\{statusLabel\(detail\.data\.status\)\}/);
  assert.match(sessionPage, /data-testid="session-header-count-started">Count Started: \{dateLabel\(detail\.data\.countDate\)\}<\/span>/);
  assert.match(sessionPage, /data-testid="session-header-last-saved">Last Saved: \{dateLabel\(detail\.data\.updatedAt\)\}<\/span>/);
  assert.match(sessionPage, /<Link href="\/sessions" aria-label="All sessions"[^>]*data-testid="link-back-sessions"><ArrowLeft/);
  assert.match(sessionPage, /aria-label="Calculator"[^>]*aria-expanded=\{calculator\}[^>]*data-testid="button-toggle-calculator"/);
  assert.doesNotMatch(sessionPage, /Count Started: \{dateLabel\(detail\.data\.countDate\)\}<\/span>[\s\S]*?data-testid="button-toggle-calculator"/,
    "session metadata and calculator are no longer in the in-page action row");
});

test("session item cards show the SKU first with twice-sized bold text", () => {
  const heading = app.match(/<h3 className="min-w-0">([\s\S]*?)<\/h3>/)?.[0];
  assert.ok(heading, "the count card has a dedicated item heading");
  assert.match(
    heading,
    /<span className="text-\[22px\] font-bold">\{item\.sku\}<\/span><span className="mono text-\[11px\] font-normal text-\[#69736d\]"> - \{item\.vendor\}<\/span>/,
    "the SKU comes first in bold 22px text, followed by a secondary 11px vendor code",
  );
  assert.equal(22 / 11, 2, "the SKU is twice the vendor-code text size");
});

test("session progress search matches item details and composes with remaining-only filters", () => {
  const items = [
    { id: "counted", vendor: "Acme", sku: "R-10", description: "Rigid conduit", expandedDescription: "Galvanized steel" },
    { id: "zero", vendor: "Acme", sku: "R-20", description: "EMT conduit" },
    { id: "uncounted", vendor: "North", sku: "S-30", description: "Strut channel" },
  ];
  const lines = [
    { itemId: "counted", locationId: "north-yard", totalPieces: 12 },
    { itemId: "counted", locationId: "south-yard", totalPieces: 7 },
    { itemId: "zero", locationId: "north-yard", totalPieces: 0 },
  ];
  const northProgress = getCountSessionProgress(items, lines, "north-yard");
  const southProgress = getCountSessionProgress(items, lines, "south-yard");

  assert.deepEqual(searchCountSessionProgress(northProgress, "acme").map(({ item }) => item.id), ["counted", "zero"]);
  assert.deepEqual(searchCountSessionProgress(northProgress, " R-20 ").map(({ item }) => item.id), ["zero"]);
  assert.deepEqual(searchCountSessionProgress(northProgress, "strut").map(({ item }) => item.id), ["uncounted"]);
  assert.deepEqual(searchCountSessionProgress(northProgress, "galvanized"), [], "expanded descriptions are not searched");
  assert.deepEqual(searchCountSessionProgress(northProgress, "missing"), []);
  assert.equal(searchCountSessionProgress(northProgress, "  "), northProgress);

  assert.deepEqual(
    searchCountSessionProgress(filterUncountedSessionProgress(northProgress, true), "acme"),
    [],
    "search combines with the active location's remaining-only filter",
  );
  assert.deepEqual(
    searchCountSessionProgress(filterUncountedSessionProgress(southProgress, true), "conduit").map(({ item }) => item.id),
    ["zero"],
    "a zero quantity saved in another location remains uncounted here",
  );
  assert.equal(northProgress.filter(progress => progress.counted).length, 2);
  assert.equal(northProgress.length, 3);
  assert.equal(northProgress[0].quantity, 12);
  assert.equal(northProgress[1].quantity, 0);

  assert.match(sessionPage, /searchCountSessionProgress\(\s*filterUncountedSessionProgress\(sessionProgress, showOnlyUncounted\),\s*sessionProgressSearch/);
  assert.match(sessionPage, /data-testid="input-session-progress-search"/);
  assert.match(sessionPage, /aria-label="Search session items by vendor, SKU, or description"/);
  assert.match(sessionPage, /No session items match your search and selected filters\./);
  assert.match(sessionPage, /sessionProgress\.filter\(progress => progress\.counted\)\.length} of \{sessionProgress\.length} counted/);
  assert.match(sessionPage, /visibleSessionProgress\.map\(\(\{ item, counted, quantity \}\)/);
  assert.match(sessionPage, /onClick=\{\(\) => selectCatalogItem\(item\)\}/);
  const selectItem = sessionPage.match(/const selectCatalogItem =[\s\S]*?const moveToLocation/)?.[0];
  assert.ok(selectItem);
  assert.doesNotMatch(selectItem, /saveCount|saveLocationLine|setLines|setCount/);
});

test("first-item search filters supplied fields, preserves vendor groups, clears, and requires explicit selection", () => {
  const entries = [
    { vendor: "Acme", sku: "R-10", description: "Rigid conduit", expandedDescription: "Galvanized steel" },
    { vendor: "North", sku: "EMT-20", description: "Electrical tubing", expandedDescription: "Thin wall" },
    { vendor: "Acme", sku: "S-30", description: "Strut channel", expandedDescription: "Slotted steel" },
  ];

  assert.deepEqual(filterCatalogItems(entries, "acme"), [entries[0], entries[2]]);
  assert.deepEqual(filterCatalogItems(entries, " EMT-20 "), [entries[1]]);
  assert.deepEqual(filterCatalogItems(entries, "electrical tubing"), [entries[1]]);
  assert.deepEqual(filterCatalogItems(entries, "missing item"), []);
  assert.deepEqual(filterCatalogItems(entries, ""), entries);
  assert.deepEqual(groupSuppliedCatalogByVendor(filterCatalogItems(entries, "acme")), [
    { vendor: "Acme", items: [entries[0], entries[2]] },
  ]);
  assert.deepEqual(entries.map(entry => entry.sku), ["R-10", "EMT-20", "S-30"]);

  assert.match(app, /const visibleSuppliedItems = useMemo\(\s*\(\) => filterCatalogItems\(availableSuppliedItems, suppliedSearch\)/);
  assert.match(app, /groupSuppliedCatalogByVendor\(visibleSuppliedItems\)/);
  assert.match(suppliedChooser, /<label htmlFor="supplied-item-search"/);
  assert.match(suppliedChooser, /onChange=\{event => setSuppliedSearch\(event\.target\.value\)\}/);
  assert.match(suppliedChooser, /aria-label="Clear supplied item search"/);
  assert.match(suppliedChooser, /onClick=\{\(\) => setSuppliedSearch\(''\)\}/);
  assert.match(suppliedChooser, /No supplied items match/);
  assert.match(suppliedChooser, /No supplied items are available yet/);
  assert.match(suppliedChooser, /Loading supplied items/);
  assert.match(suppliedChooser, /supplied catalog could not be loaded/);

  const searchInput = suppliedChooser.match(/<input id="supplied-item-search"[\s\S]*?\/>/)?.[0];
  assert.ok(searchInput, "the supplied item search input is present");
  assert.doesNotMatch(searchInput, /countSuppliedItem|createItem|suppliedEntryToCatalogInput/);
  assert.match(suppliedChooser, /<Button type="button" onClick=\{\(\) => countSuppliedItem\(entry\)\}/);
});

test("a session can add a second supplied item while retaining the first saved count", () => {
  assert.match(sessionPage, /enabled: suppliedPickerOpen/);
  assert.match(sessionPage, /data-testid="button-add-supplied-item"/);
  assert.match(sessionPage, /detail\.data\.status === 'in_progress' && <Button type="button" variant="outline" onClick=\{openSuppliedPicker\}/);
  assert.match(sessionPage, /const availableSuppliedItems = useMemo/);
  assert.match(sessionPage, /filterAvailableSuppliedItems\(suppliedQuery\.data \?\? \[\], items\)/);

  const addSuppliedItem = sessionPage.match(/const countSuppliedItem =[\s\S]*?const openSuppliedPicker/)?.[0];
  assert.ok(addSuppliedItem, "the explicit supplied-item action is wired");
  assert.match(addSuppliedItem, /createItem\.mutate/);
  assert.match(addSuppliedItem, /setSelectedItemId\(created\.id\)/);
  assert.match(addSuppliedItem, /setSuppliedPickerOpen\(false\)/);
  assert.doesNotMatch(addSuppliedItem, /setLines|setCount|saveCountLine/);

  assert.match(sessionPage, /const lines = detail\.data\?\.lines \?\? \[\]/);
  assert.match(sessionPage, /const existingLine = lineByLocationAndItem\.get\(lineKey\(activeLocation\?\.id \?\? null, item\.id\)\)/);
  assert.match(sessionPage, /existing=\{existingLine\}/);
  assert.match(suppliedChooser, /onClick=\{\(\) => countSuppliedItem\(entry\)\}/);
});

test("first-item no-match offers the existing custom-item form without saving from search", () => {
  const noMatchState = suppliedChooser.match(/\{suppliedGroups\.length === 0 \?([\s\S]*?):\s*suppliedGroups\.map/)?.[1];
  assert.ok(noMatchState, "the supplied chooser has an explicit no-match state");
  assert.match(noMatchState, /No supplied items match/);
  assert.match(noMatchState, /button-add-custom-first-item/);
  assert.match(noMatchState, /Add a custom item/);
  assert.match(noMatchState, /setLocation\(`\/catalog\?returnTo=/);
  assert.doesNotMatch(noMatchState, /createItem\.mutate|countSuppliedItem|suppliedEntryToCatalogInput/);

  const searchInput = suppliedChooser.match(/<input id="supplied-item-search"[\s\S]*?\/>/)?.[0];
  assert.ok(searchInput);
  assert.doesNotMatch(searchInput, /createItem\.mutate|countSuppliedItem|suppliedEntryToCatalogInput/);
});

test("custom item is saved explicitly and returns selected in the count session", () => {
  assert.match(app, /const \[adding, setAdding\] = useState\(\(\) => Boolean\(returnSessionId\)\)/);
  assert.match(app, /<Button onClick=\{save\}[^>]*data-testid="button-save-item"/);
  assert.match(app, /create\.mutate\(\{ data: payload \}, \{ onSuccess: created => success\(created\.id\)/);
  assert.match(app, /setLocation\(`\/sessions\/\$\{encodeURIComponent\(returnSessionId\)\}\$\{itemQuery\}`\)/);
  assert.match(sessionPage, /const requestedSelectItemId = new URLSearchParams\(window\.location\.search\)\.get\('selectItem'\)/);
  assert.match(sessionPage, /const requestedItem = itemsQuery\.data\.find\(item => item\.id === requestedSelectItemId\)/);
  assert.match(sessionPage, /selectCatalogItem\(requestedItem\)/);
});

test("supplied chooser selections are explicit and batch addition continues after item failures", async () => {
  const first = { vendor: "Acme", sku: "R-10" };
  const second = { vendor: "North", sku: "EMT-20" };
  const key = suppliedCatalogKey(first);
  const secondKey = suppliedCatalogKey(second);
  const selectedOnce = toggleSuppliedCatalogSelection(new Set(), key);
  assert.deepEqual([...selectedOnce], [key]);
  assert.deepEqual([...toggleSuppliedCatalogSelection(selectedOnce, secondKey)], [key, secondKey]);
  assert.deepEqual([...toggleSuppliedCatalogSelection(selectedOnce, key)], []);
  assert.match(suppliedChooser, /type="checkbox" checked=\{selectedSuppliedKeys\.has\(key\)\}/);
  assert.match(suppliedChooser, /onChange=\{\(\) => setSelectedSuppliedKeys\(current => toggleSuppliedCatalogSelection\(current, key\)\)\}/);
  assert.match(suppliedChooser, /onClick=\{addSelectedSuppliedItems\}/);
  assert.match(suppliedChooser, /Add selected items/);
  const checkbox = suppliedChooser.match(/<input type="checkbox"[\s\S]*?\/>/)?.[0];
  assert.ok(checkbox, "a separate checkbox selects each supplied product");
  assert.doesNotMatch(checkbox, /countSuppliedItem|\.mutate|addSelectedSuppliedItems/);

  const addBatch = sessionPage.match(/const addSelectedSuppliedItems =[\s\S]*?const openSuppliedPicker/)?.[0];
  assert.ok(addBatch, "the explicit batch action is wired");
  assert.match(addBatch, /addSuppliedCatalogBatch\(selectedEntries/);
  assert.match(addBatch, /createItem\.mutateAsync/);
  assert.match(addBatch, /setSelectedItemId\(batch\.added\[0\]\.result\.id\)/);
  assert.match(addBatch, /setItemSearch\(''\)/);
  assert.match(addBatch, /setPickerOpen\(false\)/);
  assert.match(addBatch, /Added \$\{batch\.added\.length\} supplied item/);
  assert.match(addBatch, /Could not add any of the/);
  assert.match(addBatch, /Failed items remain selected/);
  assert.match(addBatch, /setSelectedSuppliedKeys\(new Set\(failedKeys\)\)/);
  assert.match(addBatch, /setSelectedSuppliedKeys\(new Set\(selectedEntries\.map\(suppliedCatalogKey\)\)\)/);
  assert.doesNotMatch(addBatch, /setLines|setCount|saveCountLine/);

  const existing = [{ vendor: "Acme", sku: "R-10" }];
  const supplied = [first, { ...first }, second];
  assert.deepEqual(filterAvailableSuppliedItems(supplied, []), [first, second], "duplicate vendor/SKU rows in supplied data appear once");
  assert.deepEqual(filterAvailableSuppliedItems(supplied, existing), [second], "rows already in the yard are unavailable");

  const duplicate = { vendor: "Acme", sku: "R-10 duplicate" };
  const attempted = [];
  const result = await addSuppliedCatalogBatch([duplicate, second, first], async entry => {
    attempted.push(entry.sku);
    if (entry === duplicate || entry === first) throw new Error("duplicate row");
    return { id: `created-${entry.sku}` };
  });
  assert.deepEqual(attempted, ["R-10 duplicate", "EMT-20", "R-10"]);
  assert.deepEqual(result.added.map(value => value.result.id), ["created-EMT-20"]);
  assert.deepEqual(result.failed.map(value => value.entry.sku), ["R-10 duplicate", "R-10"]);
  assert.equal(result.added[0].result.id, "created-EMT-20", "the first successful item is selected even when an earlier item fails");
  assert.deepEqual(selectedOnce, new Set([key]), "selection state changes without adding an item");
});

test("visible supplied selection controls preserve hidden selections and never create items", () => {
  const acmeRigid = { vendor: "Acme", sku: "R-10" };
  const acmeStrut = { vendor: "Acme", sku: "S-30" };
  const northEmt = { vendor: "North", sku: "EMT-20" };
  const existing = { vendor: "North", sku: "ALREADY-COUNTED" };
  const available = filterAvailableSuppliedItems(
    [acmeRigid, acmeStrut, northEmt, existing],
    [existing],
  );
  const hiddenNorthKey = suppliedCatalogKey(northEmt);
  const selected = new Set([hiddenNorthKey]);
  const visibleAcme = filterCatalogItems(available, "Acme");

  assert.deepEqual(visibleAcme, [acmeRigid, acmeStrut]);
  const selectedWithVisible = selectVisibleSuppliedCatalogItems(selected, visibleAcme);
  assert.deepEqual([...selectedWithVisible], [
    hiddenNorthKey,
    suppliedCatalogKey(acmeRigid),
    suppliedCatalogKey(acmeStrut),
  ], "select-visible adds only the current filtered available rows and keeps hidden selections");
  assert.deepEqual([...selected], [hiddenNorthKey], "selection helpers do not mutate the prior selection");

  const clearedVisible = clearVisibleSuppliedCatalogItems(selectedWithVisible, visibleAcme);
  assert.deepEqual([...clearedVisible], [hiddenNorthKey], "clear-visible leaves hidden selections intact");
  const visibleAfterSearchChange = filterCatalogItems(available, "North");
  assert.deepEqual(visibleAfterSearchChange, [northEmt], "a matching existing vendor/SKU row remains unavailable");
  assert.ok(clearedVisible.has(suppliedCatalogKey(northEmt)), "the hidden selection remains selected after search changes");

  const selectVisibleButton = suppliedChooser.match(/<Button[\s\S]*?data-testid="button-select-visible-supplied-items"[\s\S]*?<\/Button>/)?.[0];
  const clearVisibleButton = suppliedChooser.match(/<Button[\s\S]*?data-testid="button-clear-visible-supplied-items"[\s\S]*?<\/Button>/)?.[0];
  assert.ok(selectVisibleButton, "the chooser has a select-visible control");
  assert.ok(clearVisibleButton, "the chooser has a clear-visible control");
  assert.match(selectVisibleButton, /selectVisibleSuppliedCatalogItems\(current, visibleSuppliedItems\)/);
  assert.match(clearVisibleButton, /clearVisibleSuppliedCatalogItems\(current, visibleSuppliedItems\)/);
  for (const control of [selectVisibleButton, clearVisibleButton]) {
    assert.doesNotMatch(control, /countSuppliedItem|createItem\.mutate|addSelectedSuppliedItems|suppliedEntryToCatalogInput/);
  }
  assert.match(sessionPage, /filterCatalogItems\(availableSuppliedItems, suppliedSearch\)/);

  const searchInput = suppliedChooser.match(/<input id="supplied-item-search"[\s\S]*?\/>/)?.[0];
  assert.ok(searchInput);
  assert.match(searchInput, /onChange=\{event => setSuppliedSearch\(event\.target\.value\)\}/);
  assert.doesNotMatch(searchInput, /setSelectedSuppliedKeys|countSuppliedItem|createItem\.mutate/);
  assert.match(suppliedChooser, /onClick=\{addSelectedSuppliedItems\}/, "creation remains behind the separate batch-add action");
});

test("count arithmetic adds damaged singles and excludes disabled or unselected bundles", () => {
  const line = {
    primarySingles: 2,
    primaryBundleCount: 3,
    primaryBundleSize: 5,
    overstockSingles: 4,
    overstockLifts: [{ piecesPerLift: 20, liftCount: 2 }],
    damagedSingles: 6,
  };
  assert.equal(calculateCountEntryPieces(line, true, true), 67);
  assert.equal(calculateCountEntryPieces(line, false, true), 52);
  assert.equal(calculateCountEntryPieces(line, true, false), 52);
  assert.equal(countAfterBundleToggle(false, 3), 0);
  assert.equal(countAfterBundleToggle(true, 3), 3);
  assert.match(
    validateCountEntryForm({ primarySingles: "1000001" }, { bundlesEnabled: false, bundleSizeChosen: false, liftSizes: [], photosReady: true }),
    /whole-number counts from 0 to 1,000,000/,
  );
});

test("blank required quantities and incomplete photo or bundle state block saves explicitly", () => {
  assert.match(
    validateCountEntryForm({}, { bundlesEnabled: false, bundleSizeChosen: false, liftSizes: [], photosReady: true }),
    /primary-location piece count/,
  );
  assert.match(
    validateCountEntryForm({ primarySingles: "0" }, { bundlesEnabled: true, bundleSizeChosen: false, liftSizes: [], photosReady: true }),
    /bundle size/,
  );
  assert.match(
    validateCountEntryForm({ primarySingles: "0" }, { bundlesEnabled: true, bundleSizeChosen: true, liftSizes: [], photosReady: true }),
    /bundle count/,
  );
  assert.match(
    validateCountEntryForm({ primarySingles: "0" }, { bundlesEnabled: false, bundleSizeChosen: false, liftSizes: [50], photosReady: true }),
    /lift quantity/,
  );
  assert.match(
    validateCountEntryForm({}, { bundlesEnabled: false, bundleSizeChosen: false, liftSizes: [], photosReady: false }),
    /photo that has not finished/,
  );
  assert.equal(
    validateCountEntryForm({ primarySingles: "0", "lift-50": "0" }, { bundlesEnabled: false, bundleSizeChosen: false, liftSizes: [50], photosReady: true }),
    null,
  );
  assert.equal(hasUnsavedCountEntryDraft(false, "", 0), false);
  assert.equal(hasUnsavedCountEntryDraft(true, "", 0), true);
  assert.equal(hasUnsavedCountEntryDraft(false, "50", 0), true);
  assert.equal(hasUnsavedCountEntryDraft(false, "", 1), true);
});

test("typed area navigation order and area-keyed drafts stay independent across both modes", () => {
  const locations = [
    { id: "damage-1", name: "Damaged #1", kind: "damaged", position: 2 },
    { id: "named-1", name: "North rack", kind: "area", position: 3 },
    { id: "overstock-2", name: "Overstock #2", kind: "overstock", position: 0 },
    { id: "primary", name: "Primary location", kind: "primary", position: 9 },
    { id: "overstock-1", name: "Overstock #1", kind: "overstock", position: 1 },
  ];
  const ordered = orderCountLocations(locations);
  assert.deepEqual(ordered.map(location => location.name), [
    "Primary location",
    "Overstock #1",
    "Overstock #2",
    "Damaged #1",
    "North rack",
  ]);
  assert.equal(canMoveToCountLocation(ordered, "primary", "overstock-1", "guided"), true);
  assert.equal(canMoveToCountLocation(ordered, "primary", "damaged-1", "guided"), false);
  assert.equal(canMoveToCountLocation(ordered, "overstock-2", "primary", "guided"), true);
  assert.equal(canMoveToCountLocation(ordered, "primary", "damage-1", "area"), true);

  const drafts = new Map();
  drafts.set(countDraftKey("session-1", "primary", "item-1"), "primary draft");
  drafts.set(countDraftKey("session-1", "overstock-1", "item-1"), "overstock draft");
  drafts.set(countDraftKey("session-1", "damaged-1", "item-1"), "damaged draft");
  assert.equal(drafts.size, 3);
  assert.equal(drafts.get(countDraftKey("session-1", "primary", "item-1")), "primary draft");
  assert.equal(drafts.get(countDraftKey("session-1", "overstock-1", "item-1")), "overstock draft");
  assert.equal(drafts.get(countDraftKey("session-1", "damaged-1", "item-1")), "damaged draft");
  const savedLines = new Map([
    [countLocationItemKey("primary", "item-1"), 4],
    [countLocationItemKey("overstock-1", "item-1"), 13],
    [countLocationItemKey("damaged-1", "item-1"), 2],
  ]);
  assert.equal(savedLines.size, 3);
  assert.equal(savedLines.get(countLocationItemKey("primary", "item-1")), 4);
  assert.equal(savedLines.get(countLocationItemKey("overstock-1", "item-1")), 13);
  assert.equal(savedLines.get(countLocationItemKey("damaged-1", "item-1")), 2);
  assert.equal(nextNumberedAreaName("overstock", locations), "Overstock #3");
  assert.equal(nextNumberedAreaName("damaged", locations), "Damaged #2");
  assert.equal(nextNumberedAreaName("overstock", [
    ...locations,
    { id: "named-collision", name: "Overstock #3", kind: "area", position: 4 },
  ]), "Overstock #4");

  assert.match(app, /button-count-mode-guided/);
  assert.match(app, /button-count-mode-area/);
  assert.match(app, /select-count-area/);
  assert.match(app, /countDraftKey\(sessionId, locationId, item\.id\)/);
});

test("typed area count forms require their own quantity field", () => {
  assert.match(
    validateCountEntryForm({}, { bundlesEnabled: false, bundleSizeChosen: false, liftSizes: [], photosReady: true, countKind: "overstock" }),
    /overstock piece count/,
  );
  assert.match(
    validateCountEntryForm({}, { bundlesEnabled: false, bundleSizeChosen: false, liftSizes: [], photosReady: true, countKind: "damaged" }),
    /damaged piece count/,
  );
  assert.equal(
    validateCountEntryForm({ overstockSingles: "0", "lift-25": "0" }, { bundlesEnabled: false, bundleSizeChosen: false, liftSizes: [25], photosReady: true, countKind: "overstock" }),
    null,
  );
});

test("count form keeps the required section order, collapsed metadata controls, and explicit stats toggle", () => {
  const labels = [">Primary Location</h4>", ">Other Loose Pieces</h4>", ">Overstock Lift Counts</h4>", ">Damaged</h4>"];
  const positions = labels.map(label => app.indexOf(label));
  assert.ok(positions.every(position => position >= 0));
  assert.deepEqual([...positions].sort((a, b) => a - b), positions);
  assert.match(app, /const \[noteOpen, setNoteOpen\] = useState\(false\)/);
  assert.match(app, /const \[photosOpen, setPhotosOpen\] = useState\(false\)/);
  assert.match(app, /Show stats/);
  assert.match(app, /Hide stats/);
  assert.match(app, /const \[calculator, setCalculator\] = useState\(false\)/);
  assert.match(app, /aria-expanded=\{calculator\} aria-controls="session-calculator"/);
  assert.match(app, /locationKind === 'overstock'/);
  assert.match(app, /locationKind === 'damaged'/);
  const sessionPage = app.slice(app.indexOf("function SessionPage"), app.indexOf("function EmptyCountSession"));
  assert.ok(sessionPage.indexOf("<CountCard") < sessionPage.indexOf('aria-label="Session actions"'));
  assert.ok(sessionPage.indexOf("<ExportMenu") > sessionPage.indexOf('aria-label="Session actions"'));
  assert.ok(sessionPage.indexOf("button-complete-session") > sessionPage.indexOf('aria-label="Session actions"'));
  assert.doesNotMatch(app, />Total footage</);
  assert.match(app, /Save to attach the uploaded photos/);
  assert.match(app, /text-\[1\.75rem\] font-bold/);
  assert.match(app, /line\?\.unitLengthSnapshot \?\? item\.unitLength/);
  assert.match(app, /unitLengthOverride=\{existingLine\?\.unitLengthSnapshot/);
});

test("new catalog and count-entry forms start empty while saved numeric values are restored", () => {
  assert.match(app, /unitLength: ''/);
  assert.match(admin, /unitLength: ''/);
  assert.match(app, /primarySingles: String\(line\.primarySingles\)/);
  assert.match(app, /fields: existing \? fieldsForLine\(line\) : \{\}/);
  assert.match(app, /value=\{draft\.fields\.primarySingles \?\? ''\}/);
});

test("entry photos report upload progress and numeric inputs suppress browser spinners", () => {
  assert.match(app, /role="progressbar"/);
  assert.match(app, /Upload failed\. Retry or remove this file before saving\./);
  assert.match(app, /putEntryPhoto\(result\.uploadURL, file/);
  assert.match(styles, /input\[type=number\]::-webkit-inner-spin-button/);
  assert.match(styles, /input\[type=number\]\s*\{\s*appearance:textfield;\s*-moz-appearance:textfield;/);
  assert.match(app, /text-\[1\.75rem\] font-bold/);
});

test("catalog update failure keeps edited fields available for an explicit retry", { timeout: 180_000 }, async () => {
  const root = fileURLToPath(new URL("../", import.meta.url));
  const clerkFixture = fileURLToPath(new URL("./fixtures/mobile-clerk.tsx", import.meta.url));
  const entry = `${root}tests/fixtures/mobile-entry.tsx`;
  const itemId = "catalog-update-retry-item";
  const originalItem = {
    id: itemId,
    vendor: "Original Supply",
    sku: "ORIGINAL-10",
    description: "Original conduit description",
    expandedDescription: "Original fixture details",
    unitLength: 10,
    liftSizes: [40],
    idNotes: "Original identification note",
    images: [],
    createdAt: "2026-10-24T12:00:00.000Z",
    updatedAt: "2026-10-24T12:00:00.000Z",
  };
  const updatedItem = {
    ...originalItem,
    vendor: "Updated Supply",
    sku: "UPDATED-42",
    description: "Revised conduit description",
    expandedDescription: "Revised fixture details",
    unitLength: 16,
    liftSizes: [25, 75],
    idNotes: "Revised identification note",
    updatedAt: "2026-10-25T12:00:00.000Z",
  };
  const values = {
    vendor: updatedItem.vendor,
    sku: updatedItem.sku,
    description: updatedItem.description,
    expandedDescription: updatedItem.expandedDescription,
    liftSizes: "25, 75",
    idNotes: updatedItem.idNotes,
  };
  const submittedPayload = {
    vendor: values.vendor,
    sku: values.sku,
    description: values.description,
    expandedDescription: values.expandedDescription,
    unitLength: 16,
    liftSizes: [25, 75],
    idNotes: values.idNotes,
    images: [],
  };
  const oldPort = process.env.PORT;
  const oldBase = process.env.BASE_PATH;
  const cacheDir = await mkdtemp(path.join(tmpdir(), "pipeyard-catalog-update-retry-"));
  process.env.PORT = "5001";
  process.env.BASE_PATH = "/";
  let vite;
  let browser;
  let updateAttempts = 0;
  const submittedPayloads = [];
  const fixtureErrors = [];
  const server = createHttpServer(async (req, res) => {
    if (req.url?.startsWith("/api/")) {
      res.writeHead(500);
      res.end("API requests must be handled by the controlled browser fixture");
    } else if (req.headers.accept?.includes("text/html")) {
      res.setHeader("Content-Type", "text/html");
      res.end(await vite.transformIndexHtml(
        req.url,
        '<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><div id="root"></div><script type="module" src="/tests/fixtures/mobile-entry.tsx"></script></body></html>',
      ));
    } else {
      vite.middlewares(req, res);
    }
  });

  try {
    vite = await createViteServer({
      root,
      cacheDir,
      configFile: `${root}vite.config.ts`,
      logLevel: "error",
      resolve: {
        alias: [
          { find: /^@clerk\/react(?:\/internal)?$/, replacement: clerkFixture },
          { find: "@", replacement: `${root}src` },
        ],
      },
      server: { middlewareMode: { server }, hmr: { server } },
      optimizeDeps: { entries: [entry] },
      appType: "custom",
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const origin = `http://127.0.0.1:${server.address().port}`;
    const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ||
      (existsSync("/repl/tools/bin/chromium") ? "/repl/tools/bin/chromium" : undefined);
    browser = await chromium.launch({ executablePath, headless: true, args: ["--no-sandbox"] });

    const context = await browser.newContext({ serviceWorkers: "block" });
    const page = await context.newPage();
    page.setDefaultTimeout(15_000);
    const pageErrors = [];
    page.on("pageerror", error => pageErrors.push(error.message));
    await context.addInitScript(() => localStorage.setItem("layout.signedIn", "yes"));
    await page.route("**/api/**", async route => {
      const request = route.request();
      const pathname = new URL(request.url()).pathname;
      try {
        if (request.method() === "GET" && pathname === "/api/yard/me") {
          await route.fulfill({ json: { role: "member", userId: "catalog-update-retry-fixture" } });
        } else if (request.method() === "GET" && pathname === "/api/yard/items") {
          await route.fulfill({ json: updateAttempts > 1 ? [updatedItem] : [originalItem] });
        } else if (request.method() === "GET" && pathname === "/api/yard/items/supplied") {
          await route.fulfill({ json: [] });
        } else if (request.method() === "GET" && pathname === "/api/yard/personal-name") {
          await route.fulfill({ json: { name: "Company Yard" } });
        } else if (request.method() === "GET" && pathname === "/api/yard/catalog-group-preferences") {
          await route.fulfill({ json: expandedCatalogView });
        } else if (request.method() === "GET" && pathname === "/api/yard/catalog-layout") {
          await route.fulfill({ json: { revision: 0, layout: { groups: [], assignments: [], groupOrderMode: "default", groupOrder: [], itemOrders: [] } } });
        } else if (request.method() === "GET" && pathname === "/api/yard/workspaces") {
          await route.fulfill({ json: [] });
        } else if (request.method() === "GET" && pathname === "/api/yard/summary") {
          await route.fulfill({ json: { catalogItemCount: 1, activeSessionCount: 0, totalPieces: 0, totalLinearFeet: 0, latestSession: null } });
        } else if (request.method() === "PATCH" && pathname === `/api/yard/items/${itemId}`) {
          updateAttempts += 1;
          submittedPayloads.push(request.postDataJSON());
          if (updateAttempts === 1) {
            await route.fulfill({ status: 500, json: { error: "Controlled update rejection" } });
          } else {
            await route.fulfill({ status: 200, json: updatedItem });
          }
        } else {
          throw new Error(`Unexpected catalog update retry fixture request: ${request.method()} ${pathname}`);
        }
      } catch (error) {
        fixtureErrors.push(error.message);
        await route.fulfill({ status: 500, json: { error: error.message } });
      }
    });

    try {
      await page.goto(`${origin}/catalog`);
      await page.getByRole("heading", { name: "Item Catalog", exact: true }).waitFor();
      await page.getByTestId(`button-edit-item-${itemId}`).click();

      const form = page.getByRole("dialog", { name: "Edit catalog item", exact: true });
      await form.waitFor({ state: "visible" });
      await page.getByTestId("input-item-vendor").fill(values.vendor);
      await page.getByTestId("input-item-sku").fill(values.sku);
      await page.getByTestId("input-item-description").fill(values.description);
      await page.getByTestId("input-item-expanded-description").fill(values.expandedDescription);
      await page.getByTestId("select-item-length").selectOption("16");
      await page.getByTestId("input-item-lift-sizes").fill(values.liftSizes);
      await page.getByTestId("input-item-id-notes").fill(values.idNotes);

      const save = page.getByTestId("button-save-item");
      await save.click();
      await form.getByRole("alert").getByText("Could not save this item. Please try again.", { exact: true }).waitFor();

      assert.equal(await form.isVisible(), true, "the existing edit form remains open after the rejected update");
      assert.equal(await page.getByTestId("input-item-vendor").inputValue(), values.vendor);
      assert.equal(await page.getByTestId("input-item-sku").inputValue(), values.sku);
      assert.equal(await page.getByTestId("input-item-description").inputValue(), values.description);
      assert.equal(await page.getByTestId("input-item-expanded-description").inputValue(), values.expandedDescription);
      assert.equal(await page.getByTestId("select-item-length").inputValue(), "16");
      assert.equal(await page.getByTestId("input-item-lift-sizes").inputValue(), values.liftSizes);
      assert.equal(await page.getByTestId("input-item-id-notes").inputValue(), values.idNotes);
      assert.equal(await save.isEnabled(), true, "the explicit retry action remains available");
      assert.equal(updateAttempts, 1, "the rejected update does not trigger an automatic retry");

      await save.click();
      await form.waitFor({ state: "hidden" });
      await page.getByRole("status").getByText("Item details saved.", { exact: true }).waitFor();
      assert.equal(updateAttempts, 2, "one explicit retry completed the update");
      assert.deepEqual(submittedPayloads, [submittedPayload, submittedPayload]);
    } finally {
      await context.close();
      assert.deepEqual(pageErrors, [], "the real application renders without uncaught browser errors");
      assert.deepEqual(fixtureErrors, [], "all requests use the local controlled API fixture");
    }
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

test("an accepted catalog edit survives delayed, failed, and stale catalog reads", { timeout: 90_000 }, async t => {
  await yardSyncFixture(async ({ first, context, origin, errors }) => {
    const target = {
      id: "be370000-0000-4000-8000-000000000001", vendor: "CON", sku: "EMT34",
      description: '3/4" EMT conduit', idNotes: "Original tag", unitLength: 10,
      expandedDescription: null, liftSizes: [500], images: [],
      createdAt: "2026-11-19T12:00:00.000Z", updatedAt: "2026-11-19T12:00:00.000Z",
    };
    const neighbor = { ...target, id: "be370000-0000-4000-8000-000000000002",
      sku: "EMT34RED", description: "Red EMT conduit", idNotes: "Red tag" };
    let stored = target, readMode = "fresh", freshReads = 0;
    const writes = [];
    const payload = ({ id, createdAt, updatedAt, ...fields }) => fields;
    let releaseRead, readStarted;
    const readGate = new Promise(resolve => { releaseRead = resolve; });
    const delayedRead = new Promise(resolve => { readStarted = resolve; });
    await context.route("**/api/yard/items**", async route => {
      const req = route.request();
      const pathname = new URL(req.url()).pathname;
      const scope = req.headers()["x-workspace-id"];
      if (req.method() === "GET" && pathname === "/api/yard/items") {
        if (scope !== yardA) return route.fulfill({ json: [] });
        if (readMode === "failed") {
          readStarted();
          await readGate;
          return route.fulfill({ status: 503, json: { error: "Catalog unavailable" } });
        }
        if (readMode === "fresh") freshReads++;
        return route.fulfill({ json: [readMode === "stale" ? target : stored, neighbor] });
      }
      if (req.method() !== "PATCH") return route.fallback();
      writes.push({ pathname, scope, data: req.postDataJSON() });
      if (pathname !== `/api/yard/items/${target.id}` || scope !== yardA) return route.fulfill({ status: 404 });
      // The PATCH result is authoritative; do not just echo the form draft.
      stored = { ...target, ...req.postDataJSON(), idNotes: "Verified fixture tag",
        updatedAt: "2026-11-19T12:01:00.000Z" };
      return route.fulfill({ json: stored });
    });
    await first.goto(`${origin}/catalog`);
    const search = first.getByTestId("input-search-catalog");
    const form = first.getByRole("dialog", { name: "Edit catalog item", exact: true });
    const input = field => form.getByTestId(`input-item-${field}`);
    const card = row => first.getByTestId(`card-item-${row.id}`);
    const open = row => card(row).getByTestId(`button-edit-item-${row.id}`).click();
    const expectCard = async row => {
      await card(row).getByRole("heading", { name: row.description, exact: true }).waitFor({ timeout: 6000 });
      await card(row).getByText(row.idNotes, { exact: true }).waitFor({ timeout: 6000 });
    };
    const expectEditor = async row => {
      await open(row);
      assert.equal(await input("vendor").inputValue(), row.vendor);
      assert.equal(await input("sku").inputValue(), row.sku);
      assert.equal(await input("description").inputValue(), row.description);
      assert.equal(await input("id-notes").inputValue(), row.idNotes);
      await form.getByTestId("button-close-dialog").click();
    };

    await search.fill("emt34");
    await expectCard(neighbor);
    await open(target);
    assert.equal(await input("vendor").inputValue(), "CON");
    assert.equal(await input("sku").inputValue(), "EMT34");
    await input("description").fill("  Verified EMT conduit  ");
    await input("id-notes").fill("  New tag  ");
    const data = { ...payload(target), description: "Verified EMT conduit", idNotes: "New tag" };
    readMode = "failed";
    await form.getByTestId("button-save-item").click();
    try {
      await delayedRead;
      assert.deepEqual(writes, [{ pathname: `/api/yard/items/${target.id}`, scope: yardA, data }]);
      assert.equal(stored.description, data.description);
      assert.equal(stored.idNotes, "Verified fixture tag");
      t.diagnostic("PATCH accepted both edits for CON / EMT34; the post-save catalog GET is still pending.");
      await form.waitFor({ state: "hidden", timeout: 6000 });
      await first.getByRole("status").getByText("Item details saved.", { exact: true }).waitFor();
      await expectCard(stored);
      await expectEditor(stored);
    } finally {
      releaseRead();
    }
    const refreshWarning = first.getByTestId("text-catalog-refresh-error");
    await refreshWarning.filter({ hasText: "The catalog could not be refreshed." }).waitFor();
    await expectCard(stored);
    await expectCard(neighbor);
    await expectEditor(stored);
    readMode = "stale";
    await first.getByTestId("button-retry-catalog-refresh").click();
    await refreshWarning.waitFor({ state: "hidden" });
    await expectCard(stored);
    await expectEditor(stored);
    readMode = "fresh";
    const readsBeforeReload = freshReads;
    await first.reload();
    await search.fill("emt34");
    await expectCard(stored);
    await expectEditor(stored);
    await expectCard(neighbor);
    await expectEditor(neighbor);
    assert.ok(freshReads > readsBeforeReload);
    assert.equal(writes.length, 1, "refresh retries never resend the accepted write");
    assert.deepEqual(errors, []);
  });
});

test("sequential EMT edits preserve untouched ID Notes, reject invalid details, and allow explicit clearing", { timeout: 180_000 }, async t => {
  await yardSyncFixture(async ({ first, context, origin, errors }) => {
    const lengthNote = "The lift sheet lists footage. Presets use footage divided by the item's 10-foot stock length; verify the stock length if the label differs.";
    const basis = " Supplier lift-sheet footage is converted to pieces per lift using the item's 10-foot stock length.";
    const customCapNotes = "\n  Custom note: look for the stamped size.\nCheck the cap color against the conduit label.  \n";
    const rows = [
      ["EMT12", '1/2" EMT CONDUIT', `1/2-inch electrical metallic tubing conduit.${basis}`, [700], customCapNotes],
      ["EMT34", '3/4" EMT CONDUIT', `3/4-inch electrical metallic tubing conduit.${basis}`, [500], lengthNote],
      ["EMT34RED", '3/4" EMT RED', "3/4-inch electrical metallic tubing conduit with a red finish.", [], null],
    ].map(([sku, description, expandedDescription, liftSizes, idNotes], index) => ({
      id: `e3700000-0000-4000-8000-00000000000${index + 1}`,
      vendor: "CON", sku, description, expandedDescription, unitLength: 10, liftSizes, idNotes,
      images: [],
      createdAt: "2026-11-19T12:00:00.000Z",
      updatedAt: "2026-11-19T12:00:00.000Z",
    }));
    const [knownGood, target, neighbor] = rows;
    // Intentionally inject a legacy invalid value; the supplied EMT34 is valid.
    target.expandedDescription = target.expandedDescription.padEnd(2001, "x");
    const stored = new Map(rows.map(item => [item.id, structuredClone(item)]));
    const attempts = [], fixtureErrors = [];
    let reads = 0;
    const payload = ({ vendor, sku, description, expandedDescription, unitLength, liftSizes, idNotes, images }) =>
      ({ vendor, sku, description, expandedDescription, unitLength, liftSizes, idNotes, images });

    await context.route("**/api/yard/items**", async route => {
      const req = route.request();
      const { pathname } = new URL(req.url());
      if (req.method() === "GET" && pathname === "/api/yard/items") {
        reads++;
        return route.fulfill({ json: [...stored.values()] });
      }
      const match = /^\/api\/yard\/items\/([^/]+)$/.exec(pathname);
      if (req.method() !== "PATCH") return route.fallback();
      const id = match?.[1], data = req.postDataJSON();
      attempts.push({ id, data });
      if (!stored.has(id)) {
        fixtureErrors.push(pathname);
        return route.fulfill({ status: 404, json: { error: "Catalog item not found" } });
      }
      if (data.expandedDescription?.length > 2000) {
        return route.fulfill({ status: 400, json: {
          error: "Invalid catalog item fields", invalidFields: ["expandedDescription"], detail: "private diagnostic",
        } });
      }
      const saved = { ...stored.get(id), ...data };
      stored.set(id, saved);
      return route.fulfill({ json: saved });
    });

    await first.goto(`${origin}/catalog`);
    const search = first.getByTestId("input-search-catalog");
    const form = first.getByRole("dialog", { name: "Edit catalog item", exact: true });
    const input = name => form.getByTestId(`input-item-${name}`);
    const card = item => first.getByTestId(`card-item-${item.id}`);
    const open = item => card(item).getByTestId(`button-edit-item-${item.id}`).click();
    const save = form.getByTestId("button-save-item");
    const success = first.getByText("Item details saved.", { exact: true });

    await search.fill("EMT12");
    await open(knownGood);
    await input("description").fill("  Half-inch EMT fixture edit  ");
    await save.click();
    await form.waitFor({ state: "hidden" });
    await success.waitFor();
    const firstSaved = { ...knownGood, description: "Half-inch EMT fixture edit" };
    const firstPatch = payload(firstSaved);
    delete firstPatch.idNotes;
    assert.deepEqual(attempts, [{ id: knownGood.id, data: firstPatch }]);
    assert.deepEqual(stored.get(knownGood.id), firstSaved);

    const readsBeforeNotesReload = reads;
    await first.reload();
    await search.fill("EMT12");
    await open(knownGood);
    assert.ok(reads > readsBeforeNotesReload, "the editor read the catalog again after reload");
    assert.equal(await input("description").inputValue(), firstSaved.description);
    assert.equal(await input("id-notes").inputValue(), customCapNotes);
    await first.keyboard.press("Escape");
    await form.waitFor({ state: "hidden" });

    await search.fill("emt34");
    for (const item of [neighbor, target]) {
      const identifier = card(item).getByTestId(`text-item-identifier-${item.id}`);
      await identifier.waitFor();
      assert.equal(await identifier.textContent(), `${item.sku} -${item.vendor}`);
    }
    await open(target);
    assert.equal(await input("vendor").inputValue(), "CON");
    assert.equal(await input("sku").inputValue(), "EMT34");
    assert.equal(await input("description").inputValue(), target.description);
    assert.equal(await input("expanded-description").inputValue(), target.expandedDescription);
    assert.equal(await form.getByTestId("select-item-length").inputValue(), "10");
    assert.equal(await input("lift-sizes").inputValue(), "500");
    assert.equal(await input("id-notes").inputValue(), target.idNotes);
    await input("description").fill("  Three-quarter EMT fixture edit  ");
    await input("id-notes").fill(" ");
    const rejected = { ...target, description: "Three-quarter EMT fixture edit", idNotes: null };
    await save.click();
    await form.getByRole("alert").getByText("Item not saved. Shorten the expanded description to 2,000 characters or fewer.", { exact: true }).waitFor();
    assert.deepEqual(attempts.slice(1), [{ id: target.id, data: payload(rejected) }]);
    assert.deepEqual(stored.get(target.id), target, "validation rejection did not change fixture storage");
    assert.equal(await input("sku").inputValue(), target.sku);
    assert.equal(await input("description").inputValue(), "  Three-quarter EMT fixture edit  ");
    assert.equal(await input("id-notes").inputValue(), " ");
    assert.equal(await input("expanded-description").inputValue(), target.expandedDescription);
    assert.equal(await success.count(), 0, "an earlier success must not appear to confirm this rejection");
    assert.equal(await save.isEnabled(), true);

    const corrected = { ...rejected, expandedDescription: "3/4-inch electrical metallic tubing conduit." };
    await input("expanded-description").fill(corrected.expandedDescription);
    await save.click();
    await form.waitFor({ state: "hidden" });
    await success.waitFor();
    assert.deepEqual(attempts.slice(2), [{ id: target.id, data: payload(corrected) }]);
    const readsBeforeReload = reads;
    await first.reload();
    await search.fill("emt34");
    await open(target);
    assert.ok(reads > readsBeforeReload, "the reopened editor used a fresh catalog response");
    assert.equal(await input("description").inputValue(), corrected.description);
    assert.equal(await input("expanded-description").inputValue(), corrected.expandedDescription);
    assert.equal(await input("id-notes").inputValue(), "");
    assert.deepEqual([...stored.values()], [firstSaved, corrected, neighbor]);
    assert.deepEqual(fixtureErrors, []);
    assert.deepEqual(errors, []);
    t.diagnostic(`First PATCH ${knownGood.id} preserved exact ID Notes through reload; ${target.id} rejected at fixture field validation (400 expandedDescription), then accepted and read back with notes cleared; ${neighbor.id} unchanged.`);
  });
});

test("a stale shared-Yard catalog editor preserves a teammate's newer ID Notes when saving lift sizes", { timeout: 90_000 }, async () => {
  await yardSyncFixture(async ({ first, context, origin, errors, newDevice }) => {
    const itemId = "ee370000-0000-4000-8000-000000000001";
    const originalNotes = "Original tag: verify the stamped size.";
    const updatedNotes = "Updated tag: verify the stamped 3/4-inch size.\nCheck the red stripe.";
    let stored = {
      id: itemId, vendor: "CON", sku: "STALE-EMT34", description: '3/4" EMT conduit',
      expandedDescription: null, unitLength: 10, liftSizes: [25], idNotes: originalNotes,
      images: [], createdAt: "2026-11-19T12:00:00.000Z", updatedAt: "2026-11-19T12:00:00.000Z",
    };
    const reads = [];
    const writes = [];
    const handleCatalog = async route => {
      const request = route.request();
      const { pathname } = new URL(request.url());
      const scope = request.headers()["x-workspace-id"];
      if (pathname === "/api/yard/items" && request.method() === "GET") {
        reads.push(scope);
        return route.fulfill({ json: scope === yardA ? [{ ...stored }] : [] });
      }
      if (pathname === `/api/yard/items/${itemId}` && request.method() === "PATCH") {
        const data = request.postDataJSON();
        writes.push({ scope, data });
        if (scope !== yardA) return route.fulfill({ status: 404, json: { error: "Catalog item not found" } });
        stored = { ...stored, ...data };
        return route.fulfill({ json: { ...stored } });
      }
      return route.fallback();
    };
    await context.route("**/api/yard/items**", handleCatalog);
    const teammate = await newDevice({ userId: "catalog-notes-teammate" });
    teammate.page.setDefaultTimeout(15_000);
    teammate.page.setDefaultNavigationTimeout(45_000);
    await teammate.device.route("**/api/yard/items**", handleCatalog);

    await Promise.all([first.goto(`${origin}/catalog`), teammate.page.goto(`${origin}/catalog`)]);
    const pageState = page => {
      const form = page.getByRole("dialog", { name: "Edit catalog item", exact: true });
      return {
        form,
        input: name => form.getByTestId(`input-item-${name}`),
        search: page.getByTestId("input-search-catalog"),
        open: () => page.getByTestId(`card-item-${itemId}`).getByTestId(`button-edit-item-${itemId}`).click(),
      };
    };
    const current = pageState(first);
    const stale = pageState(teammate.page);
    await Promise.all([current.search.fill(stored.sku), stale.search.fill(stored.sku)]);
    await Promise.all([current.open(), stale.open()]);
    assert.equal(await current.input("id-notes").inputValue(), originalNotes);
    assert.equal(await stale.input("id-notes").inputValue(), originalNotes);

    await current.input("id-notes").fill(updatedNotes);
    await current.form.getByTestId("button-save-item").click();
    await current.form.waitFor({ state: "hidden" });
    await first.getByText("Item details saved.", { exact: true }).waitFor();
    assert.equal(writes.length, 1);
    assert.equal(writes[0].scope, yardA);
    assert.equal(writes[0].data.idNotes, updatedNotes);
    assert.equal(stored.idNotes, updatedNotes);

    await stale.input("lift-sizes").fill("25, 50");
    await stale.form.getByTestId("button-save-item").click();
    await stale.form.waitFor({ state: "hidden" });
    await teammate.page.getByText("Item details saved.", { exact: true }).waitFor();
    assert.equal(writes.length, 2);
    assert.equal(writes[1].scope, yardA);
    assert.equal(Object.hasOwn(writes[1].data, "idNotes"), false, "the older editor omits notes it did not change");
    assert.deepEqual(writes[1].data.liftSizes, [25, 50]);
    assert.equal(stored.idNotes, updatedNotes, "the stale lift save does not replace newer notes");
    assert.deepEqual(stored.liftSizes, [25, 50]);

    const readsBeforeReload = reads.length;
    await teammate.page.reload();
    await stale.search.fill(stored.sku);
    await stale.open();
    assert.ok(reads.length > readsBeforeReload, "the older editor reloaded the catalog from the shared Yard");
    assert.equal(await stale.input("id-notes").inputValue(), updatedNotes);
    assert.equal(await stale.input("lift-sizes").inputValue(), "25, 50");
    assert.deepEqual(errors, []);
  });
});

test('two devices refresh shared counts without replacing exact local inputs or old-Yard results', { timeout: 120000 }, async () => {
  await yardSyncFixture(async ({ first, origin, requests, errors, select, newDevice, configureSession, photoSets }) => {
    const { page: teammate, device } = await newDevice();
    const url = `${origin}/sessions/${syncSession}`;
    const refreshOnFocus = () => first.evaluate(() => window.dispatchEvent(new Event('visibilitychange')));
    const pick = async page => {
      await page.goto(url, { waitUntil: 'domcontentloaded' });
      const search = page.getByTestId('input-session-item-search');
      await search.fill('SYNC-1');
      await page.getByTestId(`option-session-item-${syncItem}`).click();
    };
    const singles = `input-primary-singles-${syncItem}`;
    const save = `button-save-line-${syncItem}`;
    const note = `textarea-entry-note-${syncItem}`;
    const photo = { id: 'shared-set', sessionId: syncSession, locationId: 'primary', title: 'Shared rack', revision: 'photo-one',
      compositionMode: 'horizontal', photos: [], pins: [{ id: 'pin-one', x: 50, y: 50, label: 'Stack', quantity: 2, itemId: syncItem }],
      appliedTotals: [], appliedCountKind: null, createdAt: '2026-10-27', updatedAt: '2026-10-27' };
    photoSets.push(photo);
    await Promise.all([pick(first), pick(teammate)]);
    await first.getByTestId(singles).fill('09');
    await first.getByTestId(`button-toggle-note-${syncItem}`).click();
    await first.getByTestId(note).fill('  Rack note\nwith exact spacing  ');
    await teammate.getByTestId(singles).fill('7');
    await teammate.getByTestId(save).click();
    await teammate.getByText('Saved · 140 ft').waitFor();
    const conflict = first.getByTestId(`count-conflict-${syncItem}`);
    await conflict.getByText(/Singles: 7/).waitFor({ timeout: 10000 });
    assert.equal(await first.getByTestId(singles).inputValue(), '09');
    assert.equal(await first.getByTestId(note).inputValue(), '  Rack note\nwith exact spacing  ');
    assert.equal(await first.getByTestId(save).isDisabled(), true);
    await conflict.getByRole('button', { name: 'Keep my inputs for the next save' }).click();
    await first.getByTestId(save).click();
    await first.getByText('Saved · 180 ft').waitFor();
    // A device that reconnects catches up without a navigation or form reset.
    await device.setOffline(true);
    await device.setOffline(false);
    await teammate.evaluate(() => window.dispatchEvent(new Event('online')));
    await teammate.waitForFunction(id => document.querySelector(`[data-testid="${id}"]`)?.value === '9', singles, { timeout: 10000 });
    await first.getByTestId('button-review-photo-apply').click();
    await teammate.getByTestId(singles).fill('11');
    await teammate.getByTestId(save).click();
    await teammate.getByText('Saved · 220 ft').waitFor();
    await refreshOnFocus();
    await first.getByTestId('photo-apply-inputs').getByText(/11 → 13/).waitFor({ timeout: 10000 });
    assert.equal(await first.getByTestId('button-apply-pin-totals').isDisabled(), true, 'changed count input invalidates the reviewed apply');
    const photoTitle = first.getByTestId('input-photo-set-title');
    await photoTitle.fill('  Unsaved layout  ');
    await teammate.getByTestId('input-photo-set-title').fill('Saved from teammate');
    await teammate.getByTestId('button-save-photo-set').click();
    await teammate.getByTestId('status-photo-pile-success').filter({ hasText: /saved/i }).waitFor();
    await refreshOnFocus();
    await first.getByTestId('photo-set-conflict').getByText(/Saved from teammate/).waitFor({ timeout: 10000 });
    assert.equal(await photoTitle.inputValue(), '  Unsaved layout  ');
    await first.getByRole('button', { name: 'Use saved photo sets' }).click();
    await first.waitForFunction(() => document.querySelector('[data-testid="input-photo-set-title"]')?.value === 'Saved from teammate');
    configureSession({ status: 'completed' });
    await refreshOnFocus();
    await first.getByTestId('session-header-status').getByText('Complete', { exact: true }).waitFor({ timeout: 10000 });
    assert.equal(await first.getByTestId(singles).isDisabled(), true);
    assert.equal(await photoTitle.isDisabled(), true);
    const oldReads = requests.filter(x => x.method === 'GET' && x.scope === yardA && x.pathname === `/api/yard/sessions/${syncSession}`).length;
    let release, reached;
    const waiting = new Promise(resolve => { release = resolve; });
    const started = new Promise(resolve => { reached = resolve; });
    await first.route(`**/api/yard/sessions/${syncSession}`, async route => {
      if (route.request().headers()['x-workspace-id'] !== yardA) return route.fallback();
      reached();
      await waiting;
      await route.fulfill({ json: { title: 'Late old-Yard result' } }).catch(() => {});
    });
    await refreshOnFocus();
    await started;
    await select(first, yardB);
    release();
    await first.getByText('B saved count').waitFor();
    assert.equal(await first.getByText('Late old-Yard result').count(), 0);
    assert.ok(oldReads > 1, 'the open session fetched more than its initial result');
    assert.deepEqual(errors, []);
  });
});
