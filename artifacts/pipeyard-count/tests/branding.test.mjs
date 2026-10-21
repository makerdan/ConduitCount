import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const app = await readFile(new URL('../src/App.tsx', import.meta.url), 'utf8');

function metaContent(attribute, value) {
  const escapedValue = value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const escapedAttribute = attribute.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(
    `<meta\\s+${escapedAttribute}="${escapedValue}"\\s+content="([^"]*)"\\s*\\/?>`,
  );
  return html.match(pattern)?.[1];
}

test('document and social titles use the ConduitCount brand', () => {
  assert.match(html, /<title>ConduitCount<\/title>/);
  assert.equal(metaContent('property', 'og:title'), 'ConduitCount');
  assert.equal(metaContent('name', 'twitter:title'), 'ConduitCount');
});

test('shared brand label and landing page footer use the ConduitCount brand', () => {
  const brandLabel = app.match(
    /function Brand\(\)\s*\{[\s\S]*?<span className="brand[^"]*">([^<]+)<\/span>/,
  )?.[1];
  const footerBrand = app.match(/<footer\b[^>]*>[\s\S]*?<span>([^<]*)<\/span>/)?.[1];

  assert.equal(brandLabel, 'ConduitCount');
  assert.ok(footerBrand?.includes('ConduitCount'), 'footer should include ConduitCount');
});

test('existing page and social descriptions remain unchanged', () => {
  assert.equal(
    metaContent('name', 'description'),
    'A straightforward counting workspace for pipe and strut yards. Count singles, bundles and vendor lifts with exact pieces and linear feet.',
  );
  assert.equal(
    metaContent('property', 'og:description'),
    'Count singles, bundles and vendor lifts with exact pieces and linear feet.',
  );
  assert.equal(
    metaContent('name', 'twitter:description'),
    'Count singles, bundles and vendor lifts with exact pieces and linear feet.',
  );
});
