import { useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { beginProcess, configureYardMap, getGetYardMapsQueryKey, getSelectedYard, requestYardMapUpload, uploadYardMapImage, useGetYardMaps, type ProcessTrace, type YardMapUploadInputContentType, type YardMapViewport } from '@workspace/api-client-react';
import { processAccepted, processFailure, invalidateForProcess, useProcessControl } from '@/lib/process-debug';
import { Button } from '@/components/ui/button';
import { googleMapsKey } from '@/lib/google-yard-map';

export const mapScopeHeader = (yard: string | null) => ({ headers: { 'x-workspace-id': yard ?? '' } });
export const yardMapsKey = (yard: string | null) => [...getGetYardMapsQueryKey(), yard] as const;
const coordinateFields = [ ['lat', 'Latitude', -85, 85], ['lng', 'Longitude', -180, 180], ['zoom', 'Zoom level', 1, 22] ] as const;

export function YardMapSettings({ yard }: { yard: string | null }) {
  const client = useQueryClient();
  const opts = mapScopeHeader(yard);
  const maps = useGetYardMaps({ request: opts, query: { queryKey: yardMapsKey(yard) } });
  const [file, setFile] = useState<File | null>(null);
  const [fileInputKey, setFileInputKey] = useState(0);
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState<{ error: boolean; text: string } | null>(null);
  const image = maps.data?.sources.find(source => source.kind === 'image');
  const satellite = maps.data?.sources.find(source => source.kind === 'satellite');
  function ensureYard() { if (getSelectedYard() !== yard) throw new Error('The selected Yard changed. Reopen Yard settings and try again.'); }
  function refresh(trace: ProcessTrace) {
    void invalidateForProcess(trace, client, yardMapsKey(yard), ['session-yard-map', yard]);
  }
  const upload = async () => {
    const trace = beginProcess('map-site-save');
    trace('start');
    if (!file || busy) { trace('blocked', busy ? 'pending' : 'validation'); return; }
    setNotice(null);
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size < 1 || file.size > 10 * 1024 * 1024) {
      trace('blocked', 'validation');
      setNotice({ error: true, text: 'Choose a JPG, PNG, or WebP image up to 10 MB.' }); return;
    }
    setBusy('Uploading site map…');
    trace('validated');
    try {
      ensureYard();
      const request = { ...opts, processTrace: trace };
      const { uploadId, objectPath } = await requestYardMapUpload({ name: file.name, size: file.size, contentType: file.type as YardMapUploadInputContentType }, request);
      ensureYard();
      trace('transfer-start');
      await uploadYardMapImage(uploadId, file, {
        headers: { 'Content-Type': file.type, ...opts.headers },
        signal: AbortSignal.timeout(65000),
        processTrace: trace,
      });
      trace('prepared');
      setBusy('Verifying and saving site map…');
      ensureYard();
      const saved = await configureYardMap({ kind: 'image', objectPath }, request);
      processAccepted(trace, saved);
      setFile(null); setFileInputKey(v => v + 1); refresh(trace);
      setNotice({ error: false, text: 'Site map saved.' });
      trace('ui-updated');
    } catch (error) {
      if (getSelectedYard() !== yard) trace('cancelled', 'yard-change'); else processFailure(trace, error);
      setNotice({ error: true, text: error instanceof Error ? error.message : 'The site map could not be saved.' }); }
    finally { setBusy(''); }
  };
  async function saveSatellite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trace = beginProcess('map-satellite-save');
    trace('start');
    if (busy) { trace('blocked', 'pending'); return; }
    const form = new FormData(event.currentTarget);
    const viewport: YardMapViewport = { lat: Number(form.get('lat')), lng: Number(form.get('lng')), zoom: Number(form.get('zoom')) };
    setBusy('Saving satellite view…'); setNotice(null);
    try {
      ensureYard();
      const saved = await configureYardMap({ kind: 'satellite', viewport }, { ...opts, processTrace: trace });
      processAccepted(trace, saved);
      refresh(trace); setNotice({ error: false, text: 'Satellite view saved.' });
      trace('ui-updated');
    } catch (error) {
      if (getSelectedYard() !== yard) trace('cancelled', 'yard-change'); else processFailure(trace, error);
      setNotice({ error: true, text: error instanceof Error ? error.message : 'The satellite view could not be saved.' }); }
    finally { setBusy(''); }
  }
  useProcessControl('map-site-save', !!maps.data, busy ? 'pending' : !file ? 'validation' : undefined);
  useProcessControl('map-satellite-save', !!maps.data, busy ? 'pending' : undefined);
  return <section aria-label="Yard map sources" className="min-w-0 space-y-4 border-t border-[#e4e1d8] pt-4">
    <div><h3 className="font-bold">Yard map sources</h3><p className="text-xs text-[#69736d]">Set up either or both maps. Sessions with saved associations keep their original map when you replace a source.</p></div>
    {maps.isPending && <p role="status" className="text-sm">Loading map settings…</p>}
    {maps.isError && <p role="alert" className="text-sm">Map settings could not be loaded. <Button type="button" variant="outline" onClick={() => void maps.refetch()}>Retry</Button></p>}
    {maps.data && <>
      <div className="space-y-2">
        <label className="block text-sm font-semibold">{image ? 'Replace uploaded site map' : 'Upload a site map'}<input className="mt-1 block w-full min-w-0 text-xs" key={fileInputKey} type="file" accept="image/jpeg,image/png,image/webp" disabled={!!busy} onChange={event => setFile(event.target.files?.[0] ?? null)}/></label>
        <p className="text-xs text-[#69736d]">Use a JPG, PNG, or WebP you own or have permission to use. Do not upload screenshots of Google Maps.</p>
        <Button type="button" variant="outline" disabled={!!busy || !file} className="min-h-11" onClick={() => void upload()}>Save site map</Button>
      </div>
      <form className="space-y-2" key={satellite?.id ?? 'new'} onSubmit={saveSatellite}
        onInvalidCapture={() => beginProcess('map-satellite-save')('blocked', 'validation')}>
        <h4 className="text-sm font-semibold">Google satellite view</h4>
        {!googleMapsKey && <p className="text-xs text-[#69736d]">You can save a view now. It won’t display until Google Maps is configured for the app.</p>}
        <div className="grid gap-2 sm:grid-cols-3">{coordinateFields.map(([key, label, min, max]) => <label key={key} className="min-w-0 text-xs font-semibold">{label}
          <input name={key} type="number" inputMode={key === 'zoom' ? 'numeric' : 'decimal'} step={key === 'zoom' ? 1 : 'any'} min={min} max={max} required defaultValue={satellite?.viewport?.[key] ?? (key === 'zoom' ? 18 : '')} disabled={!!busy} className="form-field mt-1"/>
        </label>)}</div>
        <Button type="submit" variant="outline" disabled={!!busy} className="min-h-11">Save satellite view</Button>
      </form>
    </>}
    {busy && <p role="status" className="text-sm">{busy}</p>}
    {notice && <p role={notice.error ? 'alert' : 'status'} className={notice.error ? 'text-sm text-[#9b3d33]' : 'text-sm text-[#315e45]'}>{notice.text}</p>}
  </section>;
}
