import assert from 'node:assert/strict';
import test from 'node:test';
import * as XLSX from 'xlsx';
import {
  CATALOG_IMPORT_MAX_FILE_BYTES,
  CATALOG_IMPORT_MAX_ROWS,
  guessColumnMapping,
  parseCatalogFile,
  parseDelimitedText,
} from './catalog-import';

function fileWithBytes(name: string, bytes: Uint8Array, type = ''): File {
  return new File([bytes], name, { type });
}

function textFile(name: string, contents: string, type = 'text/plain'): File {
  return fileWithBytes(name, new TextEncoder().encode(contents), type);
}

function workbookBytes(bookType: 'xlsx' | 'ods'): Uint8Array {
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
    ['Vendor', 'SKU', 'Description', 'Length', 'Lift Sizes'],
    ['North Pipe', 'NP-100', 'EMT, galvanized', 10, '25, 50'],
  ]), 'Catalog');
  return new Uint8Array(XLSX.write(workbook, { type: 'array', bookType }));
}

function makeTextPdf(rows: string[][]): Uint8Array {
  const pdfEscape = (value: string) => value.replaceAll('\\', '\\\\').replaceAll('(', '\\(').replaceAll(')', '\\)');
  const operations = rows.flatMap((row, rowIndex) =>
    row.map((value, columnIndex) =>
      `BT /F1 12 Tf ${20 + columnIndex * 90} ${450 - rowIndex * 24} Td (${pdfEscape(value)}) Tj ET`,
    ),
  ).join('\n');
  const objects = [
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj',
    '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 600 500] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >> endobj',
    '4 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj',
    `5 0 obj << /Length ${new TextEncoder().encode(operations).length} >> stream\n${operations}\nendstream endobj`,
  ];
  let document = '%PDF-1.4\n';
  const offsets = [0];
  for (const object of objects) {
    offsets.push(new TextEncoder().encode(document).length);
    document += `${object}\n`;
  }
  const xrefOffset = new TextEncoder().encode(document).length;
  document += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  document += offsets.slice(1).map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('');
  document += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  return new TextEncoder().encode(document);
}

test('CSV and TSV parsing supports quotes, embedded delimiters, and exact cell text', async () => {
  const csv = await parseCatalogFile(textFile(
    'yard.csv',
    'Vendor,SKU,Description,Length,Lift Sizes\r\nNorth Pipe,NP-100,"EMT, galvanized",10,"25, 50"\r\n',
    'application/octet-stream',
  ));
  const tsv = await parseCatalogFile(textFile(
    'yard.tsv',
    'Vendor\tSKU\tDescription\tLength\nNorth Pipe\tNP-200\t"Rigid\tconduit"\t20\n',
  ));

  assert.equal(csv.rows[0]?.cells[2], 'EMT, galvanized');
  assert.equal(csv.rows[0]?.cells[4], '25, 50');
  assert.equal(tsv.rows[0]?.cells[1], 'NP-200');
  assert.equal(tsv.rows[0]?.cells[2], 'Rigid\tconduit');
  assert.deepEqual(guessColumnMapping(csv.headers), {
    vendor: 0,
    sku: 1,
    description: 2,
    expandedDescription: -1,
    unitLength: 3,
    liftSizes: 4,
    idNotes: -1,
  });
});

test('XLSX and ODS files are parsed from their workbook structure', async () => {
  for (const extension of ['xlsx', 'ods'] as const) {
    const parsed = await parseCatalogFile(fileWithBytes(`yard.${extension}`, workbookBytes(extension)));
    assert.deepEqual(parsed.headers.slice(0, 5), ['Vendor', 'SKU', 'Description', 'Length', 'Lift Sizes']);
    assert.deepEqual(parsed.rows[0]?.cells.slice(0, 5), ['North Pipe', 'NP-100', 'EMT, galvanized', '10', '25, 50']);
  }
});

test('text-based PDF rows are extracted and scanned-only PDFs are rejected', async () => {
  const pdf = fileWithBytes('yard.pdf', makeTextPdf([
    ['Vendor', 'SKU', 'Description', 'Length'],
    ['North Pipe', 'NP-100', 'EMT conduit', '10'],
  ]), 'application/pdf');
  const pdfWorkerUrl = import.meta.resolve('pdfjs-dist/legacy/build/pdf.worker.min.mjs');
  const parsed = await parseCatalogFile(pdf, pdfWorkerUrl);
  assert.deepEqual(parsed.headers.slice(0, 4), ['Vendor', 'SKU', 'Description', 'Length']);
  assert.deepEqual(parsed.rows[0]?.cells.slice(0, 4), ['North Pipe', 'NP-100', 'EMT conduit', '10']);

  const scanned = fileWithBytes('scanned.pdf', makeTextPdf([]), 'application/pdf');
  await assert.rejects(parseCatalogFile(scanned, pdfWorkerUrl), /no usable selectable text|Scanned\/image-only PDFs are not supported/i);
});

test('malformed, deceptive, unsupported, oversized, and over-row-limit files fail clearly', async () => {
  const pdfWorkerUrl = import.meta.resolve('pdfjs-dist/legacy/build/pdf.worker.min.mjs');
  await assert.rejects(parseCatalogFile(textFile('fake.pdf', 'Vendor,SKU\nNorth Pipe,NP-1'), pdfWorkerUrl), /contents do not match a PDF/i);
  await assert.rejects(parseCatalogFile(textFile('wrong.xlsx', 'Vendor,SKU\nNorth Pipe,NP-1')), /contents do not match an XLSX or ODS/i);
  await assert.rejects(
    parseCatalogFile(fileWithBytes('damaged.xlsx', Uint8Array.from([0x50, 0x4b, 0x03, 0x04]))),
    /archive is incomplete or malformed/i,
  );
  await assert.rejects(parseCatalogFile(textFile('bad.csv', 'Vendor,SKU\n"unclosed,NP-1')), /unclosed quoted value/i);
  await assert.rejects(parseCatalogFile(textFile('bad.xls', 'Vendor,SKU\nA,B')), /Choose a PDF, XLSX, ODS, CSV or TSV/i);
  await assert.rejects(
    parseCatalogFile(textFile('large.csv', 'x'.repeat(CATALOG_IMPORT_MAX_FILE_BYTES + 1))),
    /10 MB or smaller/i,
  );
  const rows = ['Vendor,SKU,Description,Length', ...Array.from(
    { length: CATALOG_IMPORT_MAX_ROWS + 1 },
    (_, index) => `North Pipe,NP-${index},Item ${index},10`,
  )].join('\n');
  await assert.rejects(parseCatalogFile(textFile('too-many.csv', rows)), /more than 500 item rows/i);
  await assert.rejects(
    parseCatalogFile(textFile('too-many-columns.csv', `${Array.from({ length: 65 }, (_, i) => `H${i}`).join(',')}\n${Array(65).fill('x').join(',')}`)),
    /at most 64 columns/i,
  );
  assert.throws(() => parseDelimitedText('a,b\n"broken,c', ','), /unclosed quoted value/i);
});
