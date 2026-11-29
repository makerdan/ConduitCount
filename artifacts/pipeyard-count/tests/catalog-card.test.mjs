import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { renderToStaticMarkup } from 'react-dom/server';
import React from 'react';
import test from 'node:test';

process.env.PORT ??= '5001';
process.env.BASE_PATH ??= '/';

const vite = await createServer({
  configFile: new URL('../vite.config.ts', import.meta.url).pathname,
  logLevel: 'error',
  server: { middlewareMode: true, ws: false },
  optimizeDeps: { noDiscovery: true },
  appType: 'custom',
});

try {
  const { CatalogItemCard } = await vite.ssrLoadModule(
    '/src/components/catalog-item-card.tsx',
  );
  const { CatalogItemGroups } = await vite.ssrLoadModule(
    '/src/components/catalog-item-groups.tsx',
  );
  const { emptyCatalogLayout } = await vite.ssrLoadModule(
    '/src/lib/catalog-layout.ts',
  );
  const { filterCatalogItems } = await vite.ssrLoadModule(
    '/src/lib/supplied-catalog.ts',
  );

  function renderCard(overrides) {
    const item = {
      id: 'test-item',
      vendor: 'PVC',
      sku: 'PVC2X20',
      description: 'Schedule 40, 2-inch, 20-foot PVC conduit.',
      expandedDescription: '',
      unitLength: 20,
      liftSizes: [140],
      idNotes: null,
      images: [],
      createdAt: '',
      updatedAt: '',
      ...overrides,
    };

    return renderToStaticMarkup(
      React.createElement(CatalogItemCard, {
        item,
        imageUrl: (path) => path,
        onEdit: () => {},
        onDelete: () => {},
      }),
    );
  }

  function liftSummary(html, id = 'test-item') {
    const match = html.match(
      new RegExp(`data-testid="lift-sizes-summary-${id}">([^<]*)</`),
    );
    assert.ok(match, `expected rendered lift summary for ${id}`);
    return match[1];
  }

  test('catalog cards show exact bundle footage independently from vendor lifts', () => {
    for (const [unitLength, bundleFootage, liftFootage] of [
      [10, 50, '1,400 ft'],
      [16, 80, '2,240 ft'],
      [20, 100, '2,800 ft'],
    ]) {
      const html = renderCard({ bundleSize: 5, unitLength });
      assert.match(html, /data-testid="bundle-size-test-item">5 sticks</);
      assert.match(html, new RegExp(`data-testid="bundle-feet-test-item">${bundleFootage} ft<`));
      assert.match(html, />Vendor lift sizes \(ft per lift\)<\/span>/);
      assert.equal(liftSummary(html), liftFootage);
    }
    for (const bundleSize of [undefined, null]) {
      const html = renderCard({ bundleSize });
      assert.match(html, /data-testid="bundle-size-test-item">Not set</);
      assert.doesNotMatch(html, /Feet per bundle|bundle-feet-test-item/);
    }
  });

  test('EMT tape reference names exactly the recognized sizes without inferring a bundle', () => {
    for (const [code, size, color] of [
      ['12', '½', 'Black'], ['34', '¾', 'Red'], ['1', '1', 'Blue'],
      ['114', '1¼', 'Red'], ['112', '1½', 'Black'], ['2', '2', 'Blue'],
      ['212', '2½', 'Black'], ['3', '3', 'Blue'], ['312', '3½', 'Black'], ['4', '4', 'Blue'],
    ]) {
      for (const item of [{ sku: `EMT${code}`, description: 'EMT conduit' }, { sku: 'CUSTOM', description: `${size}″ EMT conduit` }]) {
        const html = renderCard({ ...item, bundleSize: null });
        assert.match(html, new RegExp(`data-testid="emt-tape-test-item">${color}<`));
        assert.match(html, /data-testid="bundle-size-test-item">Not set</);
        assert.doesNotMatch(html, /bundle-feet-test-item/);
      }
    }
    for (const [sku, description, color] of [
      ['EMT34RED', '3/4" EMT RED', 'Red'], ['EMT1BLUE', '1" EMT BLUE', 'Blue'],
      ['CUSTOM', '1-1/4-inch electrical metallic tubing', 'Red'],
      ['CUSTOM', '2 1/2 in. EMT conduit', 'Black'], ['CUSTOM', 'EMT conduit, 1.25 inches', 'Red'],
    ]) {
      assert.match(renderCard({ sku, description }), new RegExp(`data-testid="emt-tape-test-item">${color}<`));
    }
    for (const [sku, description] of [
      ['PVC12', '1/2" PVC conduit'], ['EMT12', '1/2" rigid conduit'], ['EMT12', '1/2" EMT coupling'],
      ['CUSTOM', '1/2" EMT conduit clamp'], ['EMT1-ELBOW', '1" EMT'], ['CUSTOM', 'EMT conduit'],
      ['EMT20', 'EMT conduit'], ['CUSTOM', '5/8" EMT conduit'], ['CUSTOM', '11/2" EMT conduit'],
      ['CUSTOM', '12" EMT conduit'], ['CUSTOM', '1/2" or 3/4" EMT conduit'],
      ['CUSTOM', '1–2" EMT conduit'], ['CUSTOM', '1 to 2" EMT conduit'], ['EMT1', '4" EMT conduit'],
      ['CUSTOM', '1/2 & 3/4" EMT conduit'], ['CUSTOM', '1/2, 3/4" EMT conduit'],
      ['CUSTOM', '2" EMT conduit body'], ['CUSTOM', '2" EMT expansion joint'],
    ]) {
      assert.doesNotMatch(renderCard({ sku, description }), /EMT tape color/, description);
    }
  });

  test('10-foot preset renders its supplier reference and lift conversion', () => {
    const html = renderCard({
      id: 'rigid-10',
      vendor: 'CON',
      sku: 'GAL12',
      description: '1/2-inch rigid conduit.',
      expandedDescription:
        "1/2-inch galvanized rigid conduit. Supplier lift-sheet footage is converted to pieces per lift using the item's 10-foot stock length.",
      unitLength: 10,
      liftSizes: [250],
      idNotes:
        'The lift sheet lists footage. Presets use footage divided by the item’s 10-foot stock length; verify the stock length if the label differs.',
    });

    assert.match(html, />GAL12 -CON<\/p>/);
    assert.equal(liftSummary(html, 'rigid-10'), '2,500 ft');
    assert.match(html, /aria-expanded="false"/);
    assert.match(html, /aria-controls="catalog-item-details-/);
    assert.match(html, /<ul[^>]*hidden[^>]*data-testid="catalog-expanded-description-rigid-10"/);
    assert.match(
      html,
      /Listed footage ÷ 10 ft stock = pieces per lift\./,
    );
    assert.match(html, /250 pcs × 10 ft = 2500 ft per lift/);
  });

  test('expanded description is not rendered when the item has no details', () => {
    const html = renderCard({
      id: 'no-details',
      sku: 'PVC12',
      expandedDescription: '',
    });

    assert.equal((html.match(/<h3\b/g) ?? []).length, 1);
    assert.match(html, /<h3\b[^>]*>2-inch PVC conduit\.<\/h3><p\b[^>]*>PVC12 -PVC<\/p>/);
    assert.doesNotMatch(html, /aria-(expanded|controls)=/);
    assert.doesNotMatch(html, /button-item-description-no-details/);
    assert.doesNotMatch(html, /catalog-expanded-description-no-details/);
  });

  test('description disclosure starts collapsed and keeps its details associated', () => {
    const html = renderCard({
      id: 'description-bullets',
      sku: 'eMt34',
      vendor: 'CoN',
      expandedDescription:
        '- First existing note.\n• Second existing note. Supplier lift-sheet footage is converted to pieces per lift.',
    });

    assert.match(html, /aria-expanded="false"/);
    assert.match(html, /aria-controls="catalog-item-details-/);
    assert.match(html, /<ul[^>]*hidden[^>]*data-testid="catalog-expanded-description-description-bullets"/);
    const heading = html.match(/<h3\b[^>]*>(.*?)<\/h3>/);
    assert.ok(heading);
    assert.equal((html.match(/<h3\b/g) ?? []).length, 1);
    assert.match(heading[1], /^<button\b.*>2-inch PVC conduit\.<\/span>.*<\/button>$/);
    const controlledId = heading[1].match(/aria-controls="([^"]+)"/)?.[1];
    const afterHeading = html.slice(heading.index + heading[0].length);
    const detailsTag = afterHeading.match(
      /^<p\b[^>]*>eMt34 -CoN<\/p>(<ul\b[^>]*>)/,
    )?.[1];
    assert.ok(controlledId);
    assert.ok(detailsTag, 'the SKU and vendor identifier sits between the heading and details');
    const detailsId = detailsTag.match(/\sid="([^"]+)"/)?.[1];
    assert.equal(detailsId, controlledId);
    assert.match(html, />First existing note\.<\/li>/);
    assert.match(html, />Second existing note\.<\/li>/);
    assert.match(html, />Supplier lift-sheet footage is converted to pieces per lift\.<\/li>/);
  });

  test('20-foot preset renders the stock length and exact equivalent footage', () => {
    const html = renderCard({
      id: 'pvc-20',
      sku: 'PVC2X20',
      unitLength: 20,
      liftSizes: [140],
    });

    assert.match(html, />20 ft</);
    assert.equal(liftSummary(html, 'pvc-20'), '2,800 ft');
    assert.match(html, />Schedule 40</);
    assert.match(html, /Listed footage ÷ 20 ft stock = pieces per lift\./);
    assert.match(html, /140 pcs × 20 ft = 2800 ft per lift/);
  });

  test('abbreviated PVC titles keep diameter while schedules and stock lengths appear in details', () => {
    for (const [schedule, length, liftFootage] of [
      [40, 10, '1,400 ft'],
      [80, 20, '2,800 ft'],
    ]) {
      const html = renderCard({
        description: `SCH ${schedule} 3/4" ${length}' PVC CONDUIT`,
        unitLength: length,
      });
      assert.match(html, /<h3\b[^>]*>3\/4&quot; PVC CONDUIT<\/h3>/);
      assert.match(html, new RegExp(`>Schedule ${schedule}</`));
      assert.match(html, new RegExp(`>${length} ft</`));
      assert.equal(liftSummary(html), liftFootage);
    }
  });

  test('non-PVC titles retain their stock wording and do not show a conduit schedule', () => {
    const html = renderCard({ description: `1/2" 10' RIGID CONDUIT`, vendor: 'CON' });
    assert.match(html, /<h3\b[^>]*>1\/2&quot; 10&#x27; RIGID CONDUIT<\/h3>/);
    assert.doesNotMatch(html, />Conduit schedule</);
  });

  test('preset with multiple lift sizes renders every exact footage equivalent', () => {
    const html = renderCard({
      id: 'pvc-multiple-lifts',
      sku: 'PVC2X20',
      unitLength: 20,
      liftSizes: [100, 140, 225],
    });

    assert.match(html, />Vendor lift sizes \(ft per lift\)<\/span>/);
    assert.equal(liftSummary(html, 'pvc-multiple-lifts'), '2,000 ft, 2,800 ft, 4,500 ft');
    assert.match(html, /100 pcs × 20 ft = 2000 ft per lift/);
    assert.match(html, /140 pcs × 20 ft = 2800 ft per lift/);
    assert.match(html, /225 pcs × 20 ft = 4500 ft per lift/);
  });

  test('catalog cards keep the explicit unset value when no lift presets exist', () => {
    const html = renderCard({ id: 'unset-lifts', liftSizes: [] });

    assert.match(html, />Vendor lift sizes \(ft per lift\)<\/span>/);
    assert.equal(liftSummary(html, 'unset-lifts'), 'Not set');
    assert.doesNotMatch(html, /lift-basis-unset-lifts/);
  });

  test('search-filtered catalog renders sorted cards under only their matching type headings', () => {
    const items = [
      {
        id: 'emt-2',
        vendor: 'CON',
        sku: 'EMT2',
        description: '2-inch EMT conduit, blue finish.',
        expandedDescription: '',
        unitLength: 10,
        liftSizes: [],
        idNotes: null,
        images: [],
        createdAt: '',
        updatedAt: '',
      },
      {
        id: 'pvc-34',
        vendor: 'PVC',
        sku: 'PVC34',
        description: '3/4-inch Schedule 40 PVC conduit, blue finish.',
        expandedDescription: '',
        unitLength: 10,
        liftSizes: [],
        idNotes: null,
        images: [],
        createdAt: '',
        updatedAt: '',
      },
      {
        id: 'emt-12',
        vendor: 'CON',
        sku: 'EMT12',
        description: '1/2-inch EMT conduit, blue finish.',
        expandedDescription: '',
        unitLength: 10,
        liftSizes: [],
        idNotes: null,
        images: [],
        createdAt: '',
        updatedAt: '',
      },
      {
        id: 'emt-no-match',
        vendor: 'CON',
        sku: 'EMT4',
        description: '4-inch EMT conduit, green finish.',
        expandedDescription: '',
        unitLength: 10,
        liftSizes: [],
        idNotes: null,
        images: [],
        createdAt: '',
        updatedAt: '',
      },
    ];
    const filtered = filterCatalogItems(items, 'blue');
    const html = renderToStaticMarkup(
      React.createElement(CatalogItemGroups, {
        items: filtered,
        layout: emptyCatalogLayout,
        query: '',
        layoutDisabled: false,
        imageUrl: (path) => path,
        onEdit: () => {},
        onDelete: () => {},
        onGroupModeChange: () => {},
        onItemModeChange: () => {},
        onMoveGroup: () => {},
        onMoveItem: () => {},
        expandedGroupIds: new Set(),
        groupPreferenceStatus: {},
        onToggleGroup: () => {},
        onRetryGroupPreference: () => {},
      }),
    );

    assert.match(html, /catalog-group-emt/);
    assert.match(html, /catalog-group-pvc-schedule-40/);
    assert.doesNotMatch(html, /catalog-group-pvc-schedule-80/);
    assert.doesNotMatch(html, /emt-no-match/);
    assert.ok(html.indexOf('EMT12') < html.indexOf('EMT2'));
    assert.ok(html.indexOf('catalog-group-emt') < html.indexOf('catalog-group-pvc-schedule-40'));
  });

  test('rigid conduit card renders its stock-label verification note', () => {
    const html = renderCard({
      id: 'rigid-note',
      vendor: 'CON',
      sku: 'GAL12',
      unitLength: 10,
      liftSizes: [250],
      idNotes:
        'The lift sheet lists footage. Presets use footage divided by the item’s 10-foot stock length; verify the stock length if the label differs.',
    });

    assert.match(html, />ID notes</);
    assert.match(html, /verify the stock length if the label differs\./);
  });
} finally {
  await vite.close();
}
