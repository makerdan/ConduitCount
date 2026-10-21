import * as XLSX from 'xlsx';
import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist/legacy/build/pdf.mjs';

export const CATALOG_IMPORT_MAX_FILE_BYTES = 10 * 1024 * 1024;
export const CATALOG_IMPORT_MAX_ROWS = 500;
const MAX_COLUMNS = 64;
const MAX_CELL_CHARS = 10_000;
const MAX_ZIP_ENTRIES = 5_000;
const MAX_ZIP_EXPANDED_BYTES = 50 * 1024 * 1024;
const MAX_ZIP_ENTRY_BYTES = 20 * 1024 * 1024;

export type ParsedCatalogGrid = {
  headers: string[];
  rows: Array<{ sourceRow: number; cells: string[] }>;
};

export type CatalogField =
  | 'vendor'
  | 'sku'
  | 'description'
  | 'expandedDescription'
  | 'unitLength'
  | 'liftSizes'
  | 'idNotes';

export const CATALOG_FIELDS: Array<{ key: CatalogField; label: string; required: boolean }> = [
  { key: 'vendor', label: 'Vendor', required: true },
  { key: 'sku', label: 'SKU', required: true },
  { key: 'description', label: 'Description', required: true },
  { key: 'expandedDescription', label: 'Expanded description', required: false },
  { key: 'unitLength', label: 'Item length', required: true },
  { key: 'liftSizes', label: 'Lift sizes', required: false },
  { key: 'idNotes', label: 'ID notes', required: false },
];

export type CatalogColumnMapping = Record<CatalogField, number>;

export function parseDelimitedText(text: string, delimiter: ',' | '\t'): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const pushCell = () => {
    if (row.length >= MAX_COLUMNS) throw new Error(`Files may contain at most ${MAX_COLUMNS} columns.`);
    row.push(cell);
    cell = '';
  };

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (quoted) {
      if (char === '"') {
        if (text[index + 1] === '"') {
          cell += '"';
          index += 1;
        } else {
          quoted = false;
        }
      } else {
        cell += char;
      }
      if (cell.length > MAX_CELL_CHARS) throw new Error('A cell exceeds the 10,000-character limit.');
      continue;
    }

    if (char === '"' && cell.length === 0) {
      quoted = true;
    } else if (char === delimiter) {
      pushCell();
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[index + 1] === '\n') index += 1;
      pushCell();
      if (row.some((value) => value.trim() !== '')) {
        rows.push(row);
        if (rows.length > CATALOG_IMPORT_MAX_ROWS + 1) {
          throw new Error(`This file has more than ${CATALOG_IMPORT_MAX_ROWS} item rows. Split it into smaller files.`);
        }
      }
      row = [];
    } else {
      cell += char;
    }

    if (cell.length > MAX_CELL_CHARS) throw new Error('A cell exceeds the 10,000-character limit.');
  }

  if (quoted) throw new Error('The file has an unclosed quoted value. Check its delimiter formatting.');
  if (cell.length > MAX_CELL_CHARS) throw new Error('A cell exceeds the 10,000-character limit.');
  pushCell();
  if (row.some((value) => value.trim() !== '')) {
    rows.push(row);
    if (rows.length > CATALOG_IMPORT_MAX_ROWS + 1) {
      throw new Error(`This file has more than ${CATALOG_IMPORT_MAX_ROWS} item rows. Split it into smaller files.`);
    }
  }
  return rows;
}

function validateGrid(rows: string[][]): ParsedCatalogGrid {
  if (rows.length < 2) throw new Error('No item rows were found. Include a header row and at least one item.');
  if (rows.length - 1 > CATALOG_IMPORT_MAX_ROWS) {
    throw new Error(`This file has more than ${CATALOG_IMPORT_MAX_ROWS} item rows. Split it into smaller files.`);
  }
  const width = Math.max(...rows.map((row) => row.length));
  if (width > MAX_COLUMNS) throw new Error(`Files may contain at most ${MAX_COLUMNS} columns.`);
  const headers = Array.from({ length: width }, (_, index) => String(rows[0]?.[index] ?? ''));
  const dataRows = rows.slice(1).map((cells, index) => ({
    sourceRow: index + 2,
    cells: Array.from({ length: width }, (_, column) => String(cells[column] ?? '')),
  }));
  return { headers, rows: dataRows };
}

function parseTextBytes(bytes: Uint8Array): string {
  if (bytes.includes(0)) throw new Error('This file is not plain text. Choose a valid CSV or TSV file.');
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^\uFEFF/, '');
  } catch {
    throw new Error('This file is not valid UTF-8 text. Save it as UTF-8 CSV or TSV and try again.');
  }
}

function zipFileNames(bytes: Uint8Array): Set<string> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const minimumTail = Math.max(0, bytes.length - 65_557);
  let eocd = -1;
  for (let offset = bytes.length - 22; offset >= minimumTail; offset -= 1) {
    if (view.getUint32(offset, true) === 0x06054b50) {
      eocd = offset;
      break;
    }
  }
  if (eocd < 0) throw new Error('The spreadsheet archive is incomplete or malformed.');

  const entries = view.getUint16(eocd + 10, true);
  const centralSize = view.getUint32(eocd + 12, true);
  let offset = view.getUint32(eocd + 16, true);
  if (entries === 0xffff || centralSize === 0xffffffff || offset === 0xffffffff) {
    throw new Error('ZIP64 spreadsheets are not supported. Save the file as a standard XLSX or ODS file.');
  }
  if (entries > MAX_ZIP_ENTRIES || offset + centralSize > eocd) {
    throw new Error('The spreadsheet contains an invalid or unusually large archive structure.');
  }

  const names = new Set<string>();
  let expandedBytes = 0;
  for (let entry = 0; entry < entries; entry += 1) {
    if (offset + 46 > bytes.length || view.getUint32(offset, true) !== 0x02014b50) {
      throw new Error('The spreadsheet archive contains a malformed file entry.');
    }
    const flags = view.getUint16(offset + 8, true);
    const uncompressedSize = view.getUint32(offset + 24, true);
    const nameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    const nextOffset = offset + 46 + nameLength + extraLength + commentLength;
    if ((flags & 1) !== 0) throw new Error('Encrypted spreadsheets are not supported.');
    if (uncompressedSize === 0xffffffff || uncompressedSize > MAX_ZIP_ENTRY_BYTES) {
      throw new Error('A spreadsheet archive entry exceeds the supported size.');
    }
    expandedBytes += uncompressedSize;
    if (expandedBytes > MAX_ZIP_EXPANDED_BYTES || nextOffset > bytes.length) {
      throw new Error('The spreadsheet expands beyond the supported size.');
    }
    const name = new TextDecoder().decode(bytes.subarray(offset + 46, offset + 46 + nameLength));
    if (name.startsWith('/') || name.split('/').includes('..')) {
      throw new Error('The spreadsheet archive contains an unsafe file path.');
    }
    names.add(name);
    offset = nextOffset;
  }
  return names;
}

function parseSpreadsheet(bytes: Uint8Array, extension: string): string[][] {
  if (bytes.length < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
    throw new Error('The file contents do not match an XLSX or ODS spreadsheet.');
  }
  const files = zipFileNames(bytes);
  if (extension === 'xlsx' && !files.has('xl/workbook.xml')) {
    throw new Error('The file is not a valid XLSX workbook. Choose an XLSX file or correct its extension.');
  }
  if (extension === 'ods' && (!files.has('content.xml') || !files.has('mimetype'))) {
    throw new Error('The file is not a valid ODS workbook. Choose an ODS file or correct its extension.');
  }

  let workbook: XLSX.WorkBook;
  try {
    workbook = XLSX.read(bytes, { type: 'array', bookFiles: true, cellFormula: true });
  } catch {
    throw new Error('The spreadsheet could not be opened. Check that it is not damaged or password-protected.');
  }
  if (workbook.SheetNames.length === 0) throw new Error('The spreadsheet contains no worksheets.');
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  if (!sheet) throw new Error('The first worksheet could not be read.');
  const range = XLSX.utils.decode_range(sheet['!ref'] ?? 'A1');
  if (range.e.r - range.s.r > CATALOG_IMPORT_MAX_ROWS) {
    throw new Error(`This file has more than ${CATALOG_IMPORT_MAX_ROWS} item rows. Split it into smaller files.`);
  }
  if (range.e.c - range.s.c + 1 > MAX_COLUMNS) throw new Error(`Files may contain at most ${MAX_COLUMNS} columns.`);
  const cells = Object.values(sheet).filter((cell): cell is XLSX.CellObject => !!cell && typeof cell === 'object' && 't' in cell);
  if (cells.some((cell) => 'f' in cell)) {
    throw new Error('Formula cells are not imported. Replace formulas with their displayed values and try again.');
  }
  if (cells.some((cell) => typeof cell.v === 'string' && cell.v.length > MAX_CELL_CHARS)) {
    throw new Error('A cell exceeds the 10,000-character limit.');
  }
  return XLSX.utils.sheet_to_json<string[]>(sheet, { header: 1, raw: true, defval: '' })
    .map((row) => row.map((value) => (value == null ? '' : String(value))));
}

async function parsePdf(bytes: Uint8Array, workerUrl: string): Promise<string[][]> {
  if (bytes.length < 20 || new TextDecoder().decode(bytes.subarray(0, 5)) !== '%PDF-') {
    throw new Error('The file contents do not match a PDF. Choose a valid PDF or correct its extension.');
  }
  const end = new TextDecoder().decode(bytes.subarray(Math.max(0, bytes.length - 2048)));
  if (!end.includes('%%EOF')) throw new Error('The PDF appears incomplete or damaged.');

  GlobalWorkerOptions.workerSrc = workerUrl;
  let pdf;
  let loadingTask;
  try {
    loadingTask = getDocument({ data: bytes });
    pdf = await loadingTask.promise;
  } catch {
    throw new Error('The PDF could not be opened. Check that it is readable and not password-protected.');
  }
  if (pdf.numPages > 100) {
    await loadingTask.destroy();
    throw new Error('PDF imports are limited to 100 pages.');
  }

  const rows: string[][] = [];
  let textItemCount = 0;
  for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
    const page = await pdf.getPage(pageNumber);
    const content = await page.getTextContent();
    const positioned = content.items.filter((item): item is typeof item & { str: string; transform: number[] } =>
      'str' in item && 'transform' in item && Boolean(item.str.trim()),
    );
    textItemCount += positioned.length;
    if (textItemCount > 50_000) {
      await loadingTask.destroy();
      throw new Error('The PDF contains too much text to import safely. Split it into smaller files.');
    }
    const lines: Array<{ y: number; parts: Array<{ x: number; text: string }> }> = [];
    for (const item of positioned) {
      const x = item.transform[4] ?? 0;
      const y = item.transform[5] ?? 0;
      let line = lines.find((candidate) => Math.abs(candidate.y - y) <= 2);
      if (!line) {
        line = { y, parts: [] };
        lines.push(line);
      }
      line.parts.push({ x, text: item.str });
    }
    for (const line of lines.sort((a, b) => b.y - a.y)) {
      const parts = line.parts.sort((a, b) => a.x - b.x);
      const row: string[] = [];
      let cell = '';
      let previousX: number | null = null;
      for (const part of parts) {
        const gap = previousX == null ? 0 : part.x - previousX;
        if (previousX != null && gap > 20) {
          row.push(cell);
          cell = part.text;
        } else {
          cell += `${cell && gap > 3 ? ' ' : ''}${part.text}`;
        }
        previousX = part.x + Math.max(4, part.text.length * 3);
      }
      if (cell) row.push(cell);
      if (row.some((value) => value.trim() !== '')) {
        rows.push(row);
        if (rows.length > CATALOG_IMPORT_MAX_ROWS + 1) {
          await loadingTask.destroy();
          throw new Error(`This file has more than ${CATALOG_IMPORT_MAX_ROWS} item rows. Split it into smaller files.`);
        }
      }
    }
  }
  await loadingTask.destroy();
  if (textItemCount === 0 || rows.length < 2) {
    throw new Error('This PDF has no usable selectable text. Scanned/image-only PDFs are not supported; export a text-based PDF or spreadsheet.');
  }
  return rows;
}

export async function parseCatalogFile(file: File, pdfWorkerUrl?: string): Promise<ParsedCatalogGrid> {
  const extension = file.name.split('.').pop()?.toLowerCase() ?? '';
  if (!['pdf', 'xlsx', 'ods', 'csv', 'tsv'].includes(extension)) {
    throw new Error('Choose a PDF, XLSX, ODS, CSV or TSV file.');
  }
  if (file.size === 0) throw new Error('The selected file is empty.');
  if (file.size > CATALOG_IMPORT_MAX_FILE_BYTES) {
    throw new Error('Files must be 10 MB or smaller. Split this file into smaller files and try again.');
  }

  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(await file.arrayBuffer());
  } catch {
    throw new Error('The file could not be read. Try selecting it again.');
  }

  if (extension === 'csv' || extension === 'tsv') {
    return validateGrid(parseDelimitedText(parseTextBytes(bytes), extension === 'csv' ? ',' : '\t'));
  }
  if (extension === 'xlsx' || extension === 'ods') {
    return validateGrid(parseSpreadsheet(bytes, extension));
  }
  if (!pdfWorkerUrl) throw new Error('PDF parsing is not available in this browser session. Try exporting the file as XLSX or CSV.');
  return validateGrid(await parsePdf(bytes, pdfWorkerUrl));
}

function normalizedHeader(header: string): string {
  return header.toLowerCase().replace(/[^a-z0-9]/g, '');
}

const HEADER_HINTS: Record<CatalogField, string[]> = {
  vendor: ['vendor', 'manufacturer', 'brand', 'supplier'],
  sku: ['sku', 'itemnumber', 'itemno', 'partnumber', 'partno', 'productcode'],
  description: ['description', 'itemdescription', 'shortdescription', 'product'],
  expandedDescription: ['expandeddescription', 'longdescription', 'details', 'fulldescription'],
  unitLength: ['unitlength', 'length', 'itemlength', 'piece length', 'feet'],
  liftSizes: ['liftsizes', 'liftsize', 'vendorlifts', 'bundlesize'],
  idNotes: ['idnotes', 'identificationnotes', 'notes', 'idnote'],
};

export function guessColumnMapping(headers: string[]): CatalogColumnMapping {
  const mapping = {} as CatalogColumnMapping;
  for (const { key } of CATALOG_FIELDS) {
    const hints = HEADER_HINTS[key].map(normalizedHeader);
    mapping[key] = headers.findIndex((header) => hints.includes(normalizedHeader(header)));
  }
  return mapping;
}
