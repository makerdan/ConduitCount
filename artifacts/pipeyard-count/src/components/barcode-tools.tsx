import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Archive, Download, Pencil, Plus, Printer, Search, X } from 'lucide-react';
import { getListYardShelvesQueryKey, useCreateYardShelf, useListYardShelves, useUpdateYardShelf } from '@workspace/api-client-react';
import type { CatalogItem, YardShelf } from '@workspace/api-client-react';
import { beginProcess } from '@workspace/api-client-react';
import { processAccepted, processFailure, observeRefresh, useProcessControl } from '@/lib/process-debug';
import { Button } from '@/components/ui/button';
import { downloadLabel, downloadLabelSheet, itemLabel, printLabels, renderLabelSvg, shelfLabel, type LabelSpec } from '@/lib/barcode-labels';

function LabelPreview({ label }: { label: LabelSpec }) {
  const markup = useMemo(() => { try { return renderLabelSvg(label); } catch { return ''; } }, [label]);
  return markup
    ? <div className="w-full max-w-[260px] [&_svg]:h-auto [&_svg]:w-full" dangerouslySetInnerHTML={{ __html: markup }} data-testid={`preview-label-${label.key}`}/>
    : <p className="text-xs text-[#9b3d33]">Preview unavailable.</p>;
}

export function BarcodeTools({ items, onDirtyChange }: { items: CatalogItem[]; onDirtyChange?: (dirty: boolean) => void }) {
  const client = useQueryClient();
  const shelves = useListYardShelves({ query: { queryKey: getListYardShelvesQueryKey() } });
  const create = useCreateYardShelf();
  const update = useUpdateYardShelf();
  const [newName, setNewName] = useState('');
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const [retireTarget, setRetireTarget] = useState<YardShelf | null>(null);
  const [feedback, setFeedback] = useState<{ kind: 'status' | 'error'; message: string } | null>(null);
  const [filter, setFilter] = useState('');
  const dirtyRef = useRef(onDirtyChange);
  dirtyRef.current = onDirtyChange;
  const dirty = newName.trim().length > 0 || editing !== null;
  useEffect(() => { dirtyRef.current?.(dirty); }, [dirty]);
  useEffect(() => () => { dirtyRef.current?.(false); }, []);

  const activeShelves = useMemo(() => (shelves.data ?? []).filter(shelf => !shelf.retired), [shelves.data]);
  const retiredCount = (shelves.data ?? []).length - activeShelves.length;
  const q = filter.trim().toLocaleLowerCase();
  const visibleItems = useMemo(() => items.filter(item => !q || `${item.vendor} ${item.sku} ${item.description}`.toLocaleLowerCase().includes(q)), [items, q]);
  const visibleShelves = useMemo(() => activeShelves.filter(shelf => !q || shelf.name.toLocaleLowerCase().includes(q)), [activeShelves, q]);
  const busy = create.isPending || update.isPending;
  const refresh = () => client.invalidateQueries({ queryKey: getListYardShelvesQueryKey() });

  const addShelf = (event: FormEvent) => {
    event.preventDefault();
    const trace = beginProcess('shelf-save'); trace('start');
    const name = newName.trim();
    if (!name) { trace('blocked', 'validation'); setFeedback({ kind: 'error', message: 'Enter a shelf name.' }); return; }
    trace('validated');
    setFeedback(null);
    create.mutate({ data: { name } }, {
      onSuccess: async shelf => { processAccepted(trace, shelf); setNewName(''); await observeRefresh(trace, client, [getListYardShelvesQueryKey()], refresh); setFeedback({ kind: 'status', message: `Shelf "${shelf.name}" added. Download or print its label below.` }); trace('ui-updated'); },
      onError: error => { processFailure(trace, error); setFeedback({ kind: 'error', message: 'The shelf could not be added. Check your connection and try again.' }); },
    });
  };
  const saveRename = (event: FormEvent) => {
    event.preventDefault();
    const trace = beginProcess('shelf-save'); trace('start');
    if (!editing) { trace('blocked', 'not-ready'); return; }
    const name = editing.name.trim();
    if (!name) { trace('blocked', 'validation'); setFeedback({ kind: 'error', message: 'Enter a shelf name.' }); return; }
    trace('validated');
    update.mutate({ shelfId: editing.id, data: { name } }, {
      onSuccess: async shelf => { processAccepted(trace, shelf); setEditing(null); await observeRefresh(trace, client, [getListYardShelvesQueryKey()], refresh); setFeedback({ kind: 'status', message: 'Shelf renamed. Reprint its label so the readable name matches.' }); trace('ui-updated'); },
      onError: error => { processFailure(trace, error); setFeedback({ kind: 'error', message: 'The shelf could not be renamed. Try again.' }); },
    });
  };
  const retire = () => {
    if (!retireTarget) return;
    update.mutate({ shelfId: retireTarget.id, data: { retired: true } }, {
      onSuccess: async () => { setRetireTarget(null); await refresh(); setFeedback({ kind: 'status', message: 'Shelf retired. Its label will no longer scan into new counts; saved counts are unchanged.' }); },
      onError: () => setFeedback({ kind: 'error', message: 'The shelf could not be retired. Try again.' }),
    });
  };
  const printAll = () => {
    const trace = beginProcess('label-output'); trace('start');
    const labels = [...items.map(itemLabel), ...activeShelves.map(shelfLabel)];
    if (!labels.length) { trace('blocked', 'not-ready'); setFeedback({ kind: 'error', message: 'There are no catalog items or active shelves to print.' }); return; }
    try {
      if (!printLabels(labels, `ConduitCount internal labels - ${items.length} SKUs, ${activeShelves.length} shelves`)) {
        trace('blocked', 'popup-blocked');
        setFeedback({ kind: 'error', message: 'Your browser blocked the print window. Allow pop-ups for this site and try again.' });
      } else trace('prepared');
    } catch { trace('failed', 'unexpected'); setFeedback({ kind: 'error', message: 'Labels could not be prepared for printing.' }); }
  };
  const download = (label: LabelSpec) => {
    const trace = beginProcess('label-output'); trace('start');
    try { downloadLabel(label); trace('done'); }
    catch { trace('failed', 'unexpected'); setFeedback({ kind: 'error', message: 'That label could not be generated.' }); }
  };
  useProcessControl('shelf-save', true, busy ? 'pending' : undefined);

  return <div className="space-y-5" data-testid="panel-barcode-tools">
    <div className="rounded-xl border border-[#d9d6cc] bg-[#e9ece4] p-4 text-sm leading-6 text-[#4f5c55]" data-testid="text-label-usage">
      <p className="mono text-[10px] font-semibold uppercase tracking-[.15em] text-[#55705e]">How internal labels work</p>
      <p className="mt-1">These are ConduitCount labels for this Yard only, not manufacturer barcodes. Stick an <strong>INTERNAL SKU</strong> label on each stock rack face and an <strong>INTERNAL SHELF</strong> label on each shelf or bay. During a count, scan the SKU label first, then the shelf label; the count form opens for that item at that shelf. Quantities are always entered and saved by hand.</p>
    </div>

    <section aria-labelledby="shelves-heading">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h3 id="shelves-heading" className="brand text-lg font-bold">Shelves</h3>
        <span className="text-xs text-[#69736d]" data-testid="text-shelf-counts">{activeShelves.length} active{retiredCount ? ` · ${retiredCount} retired` : ''}</span>
      </div>
      <form onSubmit={addShelf} className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <label className="flex-1 text-sm font-semibold">New shelf name
          <input value={newName} onChange={e => setNewName(e.target.value)} maxLength={80} placeholder="e.g. Rack B, bay 4 upper" className="form-field" disabled={busy} data-testid="input-new-shelf-name"/>
        </label>
        <Button type="submit" disabled={busy} className="bg-[#315e45] text-white" data-testid="button-add-shelf"><Plus size={16}/>{create.isPending ? 'Adding...' : 'Add shelf'}</Button>
      </form>
      {feedback && <p className={`mt-3 text-sm ${feedback.kind === 'error' ? 'text-[#9b3d33]' : 'text-[#315e45]'}`} role={feedback.kind === 'error' ? 'alert' : 'status'} data-testid="text-barcode-tools-feedback">{feedback.message}</p>}
    </section>

    <div className="flex flex-col gap-3 border-t border-[#e4e1d8] pt-4 sm:flex-row sm:items-end sm:justify-between">
      <label className="block w-full text-sm font-semibold sm:max-w-xs">Filter labels
        <span className="relative mt-1.5 block"><Search size={16} className="absolute left-3 top-3.5 text-[#788079]" aria-hidden="true"/><input type="search" value={filter} onChange={e => setFilter(e.target.value)} placeholder="Vendor, SKU or shelf" className="form-field !mt-0 pl-9" data-testid="input-filter-labels"/></span>
      </label>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" disabled={shelves.isLoading || shelves.isError || items.length + activeShelves.length === 0} data-testid="button-download-label-sheet" onClick={() => {
           const trace = beginProcess('label-output'); trace('start');
           try { downloadLabelSheet([...items.map(itemLabel), ...activeShelves.map(shelfLabel)], 'ConduitCount internal Yard labels'); trace('done'); }
           catch { trace('failed', 'unexpected'); setFeedback({ kind: 'error', message: 'The label sheet could not be generated. Try again.' }); }
        }}><Download size={16}/>Download sheet</Button>
        <Button type="button" onClick={printAll} disabled={shelves.isLoading || shelves.isError || items.length + activeShelves.length === 0} className="bg-[#21302d] text-white" data-testid="button-print-all-labels"><Printer size={16}/>Print all Yard labels ({items.length + activeShelves.length})</Button>
      </div>
    </div>

    <section aria-label="Shelf labels">
      <h3 className="mb-2 text-sm font-bold">Shelf labels</h3>
      {shelves.isLoading ? <div className="space-y-2"><div className="h-16 animate-pulse rounded-lg bg-[#e2e0d7]"/><div className="h-16 animate-pulse rounded-lg bg-[#e2e0d7]"/></div>
        : shelves.isError ? <div role="alert" className="rounded-lg border border-[#ddb9ae] bg-[#fbf1ed] p-3 text-sm text-[#8e3b32]">Shelves could not be loaded. <button type="button" onClick={() => shelves.refetch()} className="font-bold underline" data-testid="button-retry-shelves">Retry</button></div>
        : visibleShelves.length === 0 ? <p className="rounded-lg border border-dashed border-[#d7d3c8] px-3 py-4 text-sm text-[#69736d]">{activeShelves.length ? 'No shelves match this filter.' : 'No shelves yet. Add the first one above, then print its label.'}</p>
        : <ul className="space-y-2">{visibleShelves.map(shelf => {
          const label = shelfLabel(shelf);
          const isEditing = editing?.id === shelf.id;
          return <li key={shelf.id} className="flex flex-col gap-3 rounded-lg border border-[#dedbd1] bg-white p-3 sm:flex-row sm:items-center" data-testid={`row-shelf-${shelf.id}`}>
            <LabelPreview label={label}/>
            <div className="min-w-0 flex-1">
              {isEditing ? <form onSubmit={saveRename} className="flex flex-col gap-2">
                <label className="text-xs font-semibold">Rename shelf<input value={editing.name} onChange={e => setEditing({ id: shelf.id, name: e.target.value })} maxLength={80} autoFocus className="form-field" data-testid={`input-rename-shelf-${shelf.id}`}/></label>
                <div className="flex flex-wrap gap-2"><Button type="submit" disabled={busy} className="bg-[#315e45] text-white" data-testid={`button-save-shelf-${shelf.id}`}>{update.isPending ? 'Saving...' : 'Save name'}</Button><Button type="button" variant="outline" onClick={() => setEditing(null)} disabled={busy}>Cancel</Button></div>
              </form> : <>
                <p className="font-bold [overflow-wrap:anywhere]" data-testid={`text-shelf-name-${shelf.id}`}>{shelf.name}</p>
                <p className="mono mt-1 text-[11px] text-[#69736d] [overflow-wrap:anywhere]">{label.code}</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <Button type="button" variant="outline" onClick={() => download(label)} data-testid={`button-download-shelf-label-${shelf.id}`}><Download size={15}/>Download</Button>
                  <Button type="button" variant="outline" onClick={() => { setFeedback(null); setEditing({ id: shelf.id, name: shelf.name }); }} disabled={busy} data-testid={`button-rename-shelf-${shelf.id}`}><Pencil size={15}/>Rename</Button>
                  <Button type="button" variant="outline" onClick={() => setRetireTarget(shelf)} disabled={busy} className="text-[#86594d]" data-testid={`button-retire-shelf-${shelf.id}`}><Archive size={15}/>Retire</Button>
                </div>
              </>}
              {retireTarget?.id === shelf.id && <div role="alertdialog" aria-label={`Retire ${shelf.name}`} className="mt-3 rounded-lg border border-[#ddb9ae] bg-[#fbf1ed] p-3 text-sm">
                <p>Retire <strong>{shelf.name}</strong>? Its label stops working for new scans. Saved counts at this shelf stay intact. This cannot be undone here.</p>
                <div className="mt-2 flex flex-wrap gap-2"><Button type="button" onClick={retire} disabled={busy} className="bg-[#9b4035] text-white" data-testid={`button-confirm-retire-shelf-${shelf.id}`}>{update.isPending ? 'Retiring...' : 'Retire shelf'}</Button><Button type="button" variant="outline" onClick={() => setRetireTarget(null)} disabled={busy}><X size={15}/>Keep shelf</Button></div>
              </div>}
            </div>
          </li>;
        })}</ul>}
    </section>

    <section aria-label="Catalog SKU labels">
      <h3 className="mb-2 text-sm font-bold">Catalog SKU labels</h3>
      {visibleItems.length === 0 ? <p className="rounded-lg border border-dashed border-[#d7d3c8] px-3 py-4 text-sm text-[#69736d]">{items.length ? 'No catalog items match this filter.' : 'Add catalog items to generate SKU labels.'}</p>
        : <ul className="max-h-[45vh] space-y-2 overflow-y-auto pr-1">{visibleItems.map(item => {
          const label = itemLabel(item);
          return <li key={item.id} className="flex flex-col gap-2 rounded-lg border border-[#dedbd1] bg-white p-3 sm:flex-row sm:items-center sm:justify-between" data-testid={`row-item-label-${item.id}`}>
            <div className="min-w-0"><p className="font-bold [overflow-wrap:anywhere]">{item.vendor} <span className="mono">{item.sku}</span></p><p className="text-xs text-[#69736d] [overflow-wrap:anywhere]">{item.description}</p></div>
            <Button type="button" variant="outline" onClick={() => download(label)} className="shrink-0" data-testid={`button-download-item-label-${item.id}`}><Download size={15}/>Download label</Button>
          </li>;
        })}</ul>}
    </section>
  </div>;
}
