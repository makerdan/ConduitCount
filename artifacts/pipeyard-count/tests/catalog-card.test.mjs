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
    assert.match(html, /Supplier lift-sheet footage/);
    assert.match(
      html,
      /Listed footage ÷ 10 ft stock = pieces per lift\./,
    );
    assert.match(html, /250 pcs × 10 ft = 2500 ft per lift/);
  });

  test('20-foot preset renders the stock length and exact equivalent footage', () => {
    const html = renderCard({
      id: 'pvc-20',
      sku: 'PVC2X20',
      unitLength: 20,
      liftSizes: [140],
    });

    assert.match(html, />20 ft</);
    assert.match(html, /Listed footage ÷ 20 ft stock = pieces per lift\./);
    assert.match(html, /140 pcs × 20 ft = 2800 ft per lift/);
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
