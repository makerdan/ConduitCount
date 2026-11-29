import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as XLSX from 'xlsx';

// Patched floors for the 26 advisories remediated in November 2026.
// Check every resolution, not only direct dependencies or the first match.
const patchedFloors = {
  'proxy-addr': '2.0.8',
  'body-parser': '2.4.0',
  vite: '7.3.7',
  'source-map-js': '1.2.2',
  'brace-expansion': '5.0.12',
  'markdown-it': '14.3.3',
  zod: '4.6.6',
  qs: '6.16.1',
  minimatch: '11.0.1',
  'fast-uri': '3.1.9',
  'postcss-selector-parser': '6.1.5',
  'fast-xml-parser': '5.12.0',
};
const sheetJsUrl = 'https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz';
const lockfile = readFileSync(new URL('../../../../pnpm-lock.yaml', import.meta.url), 'utf8');

function atLeast(version: string, floor: string): boolean {
  if (!/^\d+\.\d+\.\d+$/.test(version)) return false;
  const actual = version.split('.').map(Number);
  const minimum = floor.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    if (actual[i] !== minimum[i]) return actual[i] > minimum[i];
  }
  return true;
}

function checkLockedPackages(text: string): void {
  // pnpm v9 package keys are two-space-indented; snapshots are deliberately
  // excluded so peer suffixes cannot hide an additional vulnerable resolution.
  const packages = text.match(/^packages:\n([\s\S]*?)(?=^snapshots:)/m)?.[1];
  assert.ok(packages, 'Expected a pnpm v9 packages section');
  const entries = [...packages.matchAll(/^  ['"]?([^ \n]+?)['"]?:\n((?: {4}[^\n]*\n|\n)*)/gm)];
  assert.ok(entries.length > 0, 'Expected resolved dependency entries');
  for (const [, key, metadata] of entries) {
    for (const [name, minimum] of Object.entries(patchedFloors)) {
      if (!key.startsWith(`${name}@`)) continue;
      const version = key.slice(name.length + 1);
      assert.ok(atLeast(version, minimum), `${name}@${version} must be >= ${minimum}`);
    }
    if (key.startsWith('xlsx@')) {
      assert.equal(key, `xlsx@${sheetJsUrl}`, 'Use the supported patched SheetJS distribution');
      assert.match(metadata, /integrity: sha512-[A-Za-z0-9+/=]+/, 'Pin SheetJS tarball integrity');
    }
  }
}

test('locked dependencies cannot reintroduce the 26 reported advisories', () => {
  checkLockedPackages(lockfile);
});

test('dependency guard rejects each former vulnerable release, even beside a patched release', () => {
  const vulnerable = {
    'proxy-addr': '2.0.7', 'body-parser': '2.3.0', vite: '7.3.6',
    'source-map-js': '1.2.1', 'brace-expansion': '5.0.9', 'markdown-it': '14.3.1',
    zod: '3.25.76', qs: '6.16.0', minimatch: '10.2.6', 'fast-uri': '3.1.7',
    'postcss-selector-parser': '6.0.10', 'fast-xml-parser': '5.11.2', xlsx: '0.18.5',
  };
  for (const [name, version] of Object.entries(vulnerable)) {
    const fixture = lockfile.replace(/^snapshots:/m, `  ${name}@${version}:\n    resolution: {integrity: sha512-fixture}\n\nsnapshots:`);
    assert.throws(() => checkLockedPackages(fixture), { name: 'AssertionError' }, `${name} downgrade must fail`);
  }
  assert.throws(() => checkLockedPackages('packages:\nsnapshots:\n'));
});

test('spreadsheet importer loads the patched, integrity-locked official SheetJS release', () => {
  const manifest = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  assert.equal(manifest.dependencies.xlsx, sheetJsUrl);
  assert.equal(XLSX.version, '0.20.3');
  assert.match(lockfile, /xlsx@https:\/\/cdn\.sheetjs\.com\/xlsx-0\.20\.3\/xlsx-0\.20\.3\.tgz:/);
});
