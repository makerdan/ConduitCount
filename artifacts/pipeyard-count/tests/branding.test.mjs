import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import test from 'node:test';
import ts from 'typescript';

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

test('product-authored UI copy and visible API errors use Yard, not workspace terminology', async () => {
  async function files(url) {
    const entries = await readdir(url, { withFileTypes: true });
    return (await Promise.all(entries.map(entry => entry.isDirectory()
      ? files(new URL(`${entry.name}/`, url))
      : /\.(tsx?|html)$/.test(entry.name) && !entry.name.includes('.test.') ? [new URL(entry.name, url)] : []))).flat();
  }
  const targets = [...await files(new URL('../src/', import.meta.url)),
    new URL('../index.html', import.meta.url)];
  const forbidden = [];
  for (const url of targets) {
    const source = ts.createSourceFile(url.pathname, await readFile(url, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    function visit(node) {
      // Inspect rendered JSX text, accessibility/input hints and authored prose
      // literals. Imports, routes, keys, IDs, data-testid and identifiers are
      // contracts, not product copy; never scan/replace runtime user data.
      let text = '';
      if (ts.isJsxText(node)) text = node.text;
      if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
        if (ts.isJsxAttribute(node.parent)) {
          if (/^(aria-label|title|placeholder|label|text|content|message|eyebrow)$/.test(node.parent.name.getText(source))) text = node.text;
        } else if (/\s/.test(node.text) && !ts.isImportDeclaration(node.parent)) text = node.text;
      }
      if (/\bworkspaces?\b/i.test(text)) forbidden.push(`${url.pathname}: ${text.trim()}`);
      ts.forEachChild(node, visit);
    }
    visit(source);
  }
  for (const filename of ['pipeyard.ts', 'storage.ts']) {
    const text = await readFile(new URL(`../../api-server/src/routes/${filename}`, import.meta.url), 'utf8');
    for (const match of text.matchAll(/error:\s*["'`]([^"'`]+)["'`]/g)) {
      if (/\bworkspaces?\b/i.test(match[1])) forbidden.push(`${filename}: ${match[1]}`);
    }
  }
  assert.deepEqual(forbidden, [], 'internal identifiers are allowed, product-owned prose is not');
});

test('shared brand label and landing page footer use the ConduitCount brand', () => {
  const brandLabel = app.match(
    /function Brand\([^)]*\)\s*\{[\s\S]*?<span className="brand[^"]*">([^<]+)<\/span>/,
  )?.[1];
  const footerBrand = app.match(/<footer\b[^>]*>[\s\S]*?<span>([^<]*)<\/span>/)?.[1];

  assert.equal(brandLabel, 'ConduitCount');
  assert.ok(footerBrand?.includes('ConduitCount'), 'footer should include ConduitCount');
});

test('page description uses Yard terminology and social descriptions retain exact arithmetic', () => {
  assert.equal(
    metaContent('name', 'description'),
    'A straightforward inventory tool for pipe and strut Yards. Count singles, bundles and vendor lifts with exact pieces and linear feet.',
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
