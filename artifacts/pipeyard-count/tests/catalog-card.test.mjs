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

    assert.match(html, />CON</);
    assert.match(html, />GAL12</);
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
      expandedDescription: '',
    });

    assert.equal((html.match(/<h3\b/g) ?? []).length, 1);
    assert.match(html, /<h3\b[^>]*>2-inch PVC conduit\.<\/h3><div[^>]*><span[^>]*>PVC<\/span><span[^>]*>PVC2X20<\/span>/);
    assert.doesNotMatch(html, /aria-(expanded|controls)=/);
    assert.doesNotMatch(html, /button-item-description-no-details/);
    assert.doesNotMatch(html, /catalog-expanded-description-no-details/);
  });

  test('description disclosure starts collapsed and keeps its details associated', () => {
    const html = renderCard({
      id: 'description-bullets',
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
      /^<div[^>]*><span[^>]*>PVC<\/span><span[^>]*>PVC2X20<\/span><\/div>(<ul\b[^>]*>)/,
    )?.[1];
    assert.ok(controlledId);
    assert.ok(detailsTag, 'the vendor and SKU row sits between the heading and details');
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
    assert.match(html, />Schedule 40</);
    assert.match(html, /Listed footage ÷ 20 ft stock = pieces per lift\./);
    assert.match(html, /140 pcs × 20 ft = 2800 ft per lift/);
  });

  test('abbreviated PVC titles keep diameter while schedules and stock lengths appear in details', () => {
    for (const [schedule, length] of [[40, 10], [80, 20]]) {
      const html = renderCard({
        description: `SCH ${schedule} 3/4" ${length}' PVC CONDUIT`,
        unitLength: length,
      });
      assert.match(html, /<h3\b[^>]*>3\/4&quot; PVC CONDUIT<\/h3>/);
      assert.match(html, new RegExp(`>Schedule ${schedule}</`));
      assert.match(html, new RegExp(`>${length} ft</`));
      assert.match(html, />Vendor lift sizes<\/span><span[^>]*>140</);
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

    assert.match(html, /100, 140, 225/);
    assert.match(html, /100 pcs × 20 ft = 2000 ft per lift/);
    assert.match(html, /140 pcs × 20 ft = 2800 ft per lift/);
    assert.match(html, /225 pcs × 20 ft = 4500 ft per lift/);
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
        imageUrl: (path) => path,
        onEdit: () => {},
        onDelete: () => {},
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
