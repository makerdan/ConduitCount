import { useMemo, useRef, useState } from 'react';
import { beginProcess, useImportCatalogItems, type ProcessTrace } from '@workspace/api-client-react';
import { processAccepted, processFailure, useProcessControl } from '@/lib/process-debug';
import type { CatalogImportItemInput, CatalogItem } from '@workspace/api-client-react';
import pdfWorkerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
import { Button } from '@/components/ui/button';
import {
  CATALOG_FIELDS,
  guessColumnMapping,
  parseCatalogFile,
  type CatalogColumnMapping,
  type CatalogField,
  type ParsedCatalogGrid,
} from '@/lib/catalog-import';

type CheckedRow = {
  sourceRow: number;
  item: CatalogImportItemInput | null;
  issues: string[];
  existing: boolean;
  inFileDuplicate: boolean;
};

type Props = {
  existingItems: CatalogItem[];
  close: () => void;
  onImported: (result: { created: number; existing: number }, trace: ProcessTrace) => void;
};

function parseLength(value: string): 10 | 16 | 20 | null {
  const match = value.match(/^\s*(10|16|20)\s*(?:ft|feet|')?\s*$/i);
  return match ? Number(match[1]) as 10 | 16 | 20 : null;
}

function parseLiftSizes(value: string): { values: number[]; error?: string } {
  if (!value.trim()) return { values: [] };
  const tokens = value.split(/[,\s;|]+/).filter(Boolean);
  const values = tokens.map((token) => /^\d+$/.test(token) ? Number(token) : NaN);
  if (values.some((size) => !Number.isInteger(size) || size < 1 || size > 10_000)) {
    return { values: [], error: 'Lift sizes must be whole numbers from 1 to 10,000.' };
  }
  return { values };
}

function valueAt(row: { cells: string[] }, mapping: CatalogColumnMapping, field: CatalogField): string {
  const index = mapping[field];
  return index >= 0 ? row.cells[index] ?? '' : '';
}

function validateRows(grid: ParsedCatalogGrid, mapping: CatalogColumnMapping, existing: CatalogItem[]): CheckedRow[] {
  const rows = grid.rows.map((row) => {
    const issues: string[] = [];
    const requiredFields: CatalogField[] = ['vendor', 'sku', 'description', 'unitLength'];
    for (const field of requiredFields) {
      if (mapping[field] < 0) {
        issues.push(`Map a column to ${CATALOG_FIELDS.find((item) => item.key === field)?.label}.`);
      } else if (!valueAt(row, mapping, field).trim()) {
        issues.push(`${CATALOG_FIELDS.find((item) => item.key === field)?.label} is required.`);
      }
    }

    const vendor = valueAt(row, mapping, 'vendor');
    const sku = valueAt(row, mapping, 'sku');
    const description = valueAt(row, mapping, 'description');
    const expandedDescription = valueAt(row, mapping, 'expandedDescription');
    const idNotes = valueAt(row, mapping, 'idNotes');
    const unitLength = parseLength(valueAt(row, mapping, 'unitLength'));
    if (mapping.unitLength >= 0 && valueAt(row, mapping, 'unitLength').trim() && unitLength == null) {
      issues.push('Length must be 10, 16 or 20 feet.');
    }
    const liftResult = mapping.liftSizes >= 0
      ? parseLiftSizes(valueAt(row, mapping, 'liftSizes'))
      : { values: [] as number[] };
    if (liftResult.error) issues.push(liftResult.error);
    if (vendor.length > 20) issues.push('Vendor must be 20 characters or fewer.');
    if (sku.length > 100) issues.push('SKU must be 100 characters or fewer.');
    if (description.length > 1000) issues.push('Description must be 1,000 characters or fewer.');
    if (expandedDescription.length > 2000) issues.push('Expanded description must be 2,000 characters or fewer.');
    if (idNotes.length > 5000) issues.push('ID notes must be 5,000 characters or fewer.');

    const item: CatalogImportItemInput | null = unitLength == null
      ? null
      : {
          vendor,
          sku,
          description,
          expandedDescription: expandedDescription || null,
          unitLength,
          liftSizes: liftResult.values,
          idNotes: idNotes || null,
        };
    return {
      sourceRow: row.sourceRow,
      item,
      issues,
      existing: !!item && existing.some((catalogItem) => catalogItem.vendor === vendor && catalogItem.sku === sku),
      inFileDuplicate: false,
    };
  });

  const firstRowByKey = new Map<string, number>();
  for (const row of rows) {
    if (!row.item || row.issues.length > 0) continue;
    const key = JSON.stringify([row.item.vendor, row.item.sku]);
    if (firstRowByKey.has(key)) {
      row.inFileDuplicate = true;
      row.issues.push(`Duplicates vendor/SKU in row ${firstRowByKey.get(key)} of this file.`);
    } else {
      firstRowByKey.set(key, row.sourceRow);
    }
  }
  return rows;
}

export function CatalogImportDialog({ existingItems, close, onImported }: Props) {
  const fileInput = useRef<HTMLInputElement>(null);
  const importMutation = useImportCatalogItems();
  const [fileName, setFileName] = useState('');
  const [grid, setGrid] = useState<ParsedCatalogGrid | null>(null);
  const [mapping, setMapping] = useState<CatalogColumnMapping | null>(null);
  const [removedRows, setRemovedRows] = useState<Set<number>>(new Set());
  const [parsing, setParsing] = useState(false);
  const [error, setError] = useState('');
  const rows = useMemo(() => grid && mapping ? validateRows(grid, mapping, existingItems) : [], [grid, mapping, existingItems]);
  const readyRows = rows.filter((row) => row.item && row.issues.length === 0 && !removedRows.has(row.sourceRow));
  const invalidRows = rows.filter((row) => row.issues.length > 0 && !removedRows.has(row.sourceRow));
  const matches = rows.filter((row) => row.existing && row.issues.length === 0 && !removedRows.has(row.sourceRow)).length;

  const selectFile = async (file?: File) => {
    if (!file) return;
    const trace = beginProcess('catalog-import');
    trace('start');
    setError('');
    setGrid(null);
    setMapping(null);
    setRemovedRows(new Set());
    setFileName(file.name);
    setParsing(true);
    try {
      const parsed = await parseCatalogFile(file, pdfWorkerUrl);
      setGrid(parsed);
      setMapping(guessColumnMapping(parsed.headers));
      trace('prepared');
    } catch (cause) {
      trace('failed', 'decode');
      setError(cause instanceof Error ? cause.message : 'This file could not be parsed. Try another supported file.');
    } finally {
      setParsing(false);
      if (fileInput.current) fileInput.current.value = '';
    }
  };

  const importRows = () => {
    const trace = beginProcess('catalog-import');
    trace('start');
    if (readyRows.length === 0 || importMutation.isPending) { trace('blocked', importMutation.isPending ? 'pending' : 'validation'); return; }
    trace('validated');
    setError('');
    importMutation.mutate({ data: { items: readyRows.map((row) => row.item!) } }, {
      onSuccess: (result) => { processAccepted(trace, result); onImported({ created: result.created, existing: result.existing }, trace); },
      onError: (cause) => {
        processFailure(trace, cause);
        const responseData = cause instanceof Error ? (cause as Error & { data?: unknown }).data : undefined;
        const serverMessage = responseData && typeof responseData === 'object' && 'error' in responseData
          ? (responseData as { error?: unknown }).error
          : undefined;
        const message = typeof serverMessage === 'string'
          ? serverMessage
          : 'The catalog import failed. No rows were changed; check the file and try again.';
        setError(message);
      },
    });
  };
  useProcessControl('catalog-import', true, parsing || importMutation.isPending ? 'pending' : readyRows.length === 0 ? 'validation' : undefined);

  const updateMapping = (field: CatalogField, value: string) => {
    setMapping((current) => current ? { ...current, [field]: Number(value) } : current);
  };

  const toggleRemoved = (sourceRow: number) => {
    setRemovedRows((current) => {
      const next = new Set(current);
      if (next.has(sourceRow)) next.delete(sourceRow);
      else next.add(sourceRow);
      return next;
    });
  };

  return <section className="space-y-5">
    <div className="rounded-lg border border-[#e1ded4] bg-[#f7f6f0] p-4">
      <p className="text-sm leading-6 text-[#5e6962]">Import a text PDF, XLSX, ODS, CSV or TSV file. Files are parsed in your browser and are not saved. Limit: 10 MB and 500 item rows. Required columns: vendor, SKU, description and item length (10, 16 or 20 ft).</p>
      <input
        ref={fileInput}
        type="file"
        accept=".pdf,.xlsx,.ods,.csv,.tsv"
        className="sr-only"
        onChange={(event) => void selectFile(event.target.files?.[0])}
        data-testid="input-catalog-import-file"
      />
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <Button type="button" variant="outline" onClick={() => fileInput.current?.click()} disabled={parsing || importMutation.isPending} data-testid="button-select-catalog-file">
          {parsing ? 'Reading file…' : fileName ? 'Choose another file' : 'Choose file'}
        </Button>
        {fileName && <span className="break-all text-sm text-[#68736b]">{fileName}</span>}
      </div>
      {error && <p className="mt-3 text-sm text-[#9b3d33]" role="alert">{error}</p>}
    </div>

    {grid && mapping && <>
      <div className="rounded-lg border border-[#dedbd1] bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-bold">Match your columns</h3>
          <p className="text-xs text-[#6d7770]">First row is used as the column headings.</p>
        </div>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {CATALOG_FIELDS.map(({ key, label, required }) => <label key={key} className="text-xs font-semibold text-[#5d6961]">
            {label}{required ? ' *' : ''}
            <select value={mapping[key]} onChange={(event) => updateMapping(key, event.target.value)} className="mt-1 block w-full rounded-md border border-[#d5d2c8] bg-[#fffefa] px-2 py-2 text-sm text-[#26332f]" data-testid={`select-import-map-${key}`}>
              <option value={-1}>Not mapped</option>
              {grid.headers.map((header, index) => <option key={`${index}-${header}`} value={index}>{header || `Column ${index + 1}`}</option>)}
            </select>
          </label>)}
        </div>
      </div>

      <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm" aria-live="polite">
        <span className="font-semibold text-[#315e45]">{readyRows.length} valid to import</span>
        <span className="font-semibold text-[#9b4035]">{invalidRows.length} need attention</span>
        <span className="font-semibold text-[#7b622c]">{matches} already in your catalog</span>
      </div>

      <div className="max-h-[42dvh] overflow-auto rounded-lg border border-[#dedbd1]">
        <table className="w-full min-w-[900px] border-collapse text-left text-xs">
          <thead className="sticky top-0 bg-[#eeede5] text-[#56635a]">
            <tr>
              <th className="px-3 py-2">File row</th>
              {CATALOG_FIELDS.map(({ key, label }) => <th key={key} className="px-3 py-2">{label}</th>)}
              <th className="px-3 py-2">Review</th>
              <th className="px-3 py-2">Action</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => <tr key={row.sourceRow} className="border-t border-[#e9e6dc] align-top">
              <td className="px-3 py-2 mono">{row.sourceRow}</td>
              {CATALOG_FIELDS.map(({ key }) => <td key={key} className="max-w-[180px] whitespace-pre-wrap break-words px-3 py-2">
                {mapping[key] >= 0 ? valueAt(grid.rows.find((item) => item.sourceRow === row.sourceRow)!, mapping, key) || '—' : '—'}
              </td>)}
              <td className="min-w-[230px] px-3 py-2">
                {removedRows.has(row.sourceRow)
                  ? <span className="text-[#778079]">Skipped</span>
                  : row.issues.length > 0
                    ? <ul className="list-inside list-disc space-y-1 text-[#9b4035]">{row.issues.map((issue) => <li key={issue}>{issue}</li>)}</ul>
                    : row.existing
                      ? <span className="font-semibold text-[#7b622c]">Match exists; will stay unchanged</span>
                      : <span className="font-semibold text-[#315e45]">Ready</span>}
              </td>
              <td className="px-3 py-2">
                <button type="button" onClick={() => toggleRemoved(row.sourceRow)} className="font-semibold text-[#315e45] underline underline-offset-2">
                  {removedRows.has(row.sourceRow) ? 'Restore' : 'Remove'}
                </button>
              </td>
            </tr>)}
          </tbody>
        </table>
      </div>
    </>}

    <div className="flex flex-wrap justify-end gap-2 border-t border-[#e4e1d7] pt-4">
      <Button variant="outline" onClick={() => { beginProcess('catalog-import')('cancelled', 'cancelled'); close(); }} disabled={importMutation.isPending || parsing}>Cancel</Button>
      <Button onClick={importRows} disabled={readyRows.length === 0 || importMutation.isPending || parsing} className="bg-[#315e45] text-white" data-testid="button-confirm-catalog-import">
        {importMutation.isPending ? 'Importing…' : `Import ${readyRows.length} valid row${readyRows.length === 1 ? '' : 's'}`}
      </Button>
    </div>
  </section>;
}
