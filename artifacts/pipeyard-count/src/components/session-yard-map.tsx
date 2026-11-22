import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ApiError, beginProcess, createSessionMapPin, deleteSessionMapPin, getGetCountSessionForAccountQueryKey, getSelectedYard, getSessionMap, getYardMapImage, moveSessionMapPin,
  type CatalogItem, type CountLocation, type YardMapCoordinates, type YardMapKind, type SessionMap,
} from '@workspace/api-client-react';
import { Link } from 'wouter';
import { Button } from '@/components/ui/button';
import { googleMapsKey } from '@/lib/google-yard-map';
import { photoLocationSource, validPhotoPoint, type PhotoPinDraft } from '@/lib/photo-pin-location';
import { deniedCountAccess } from '@/lib/shared-count';
import { mapScopeHeader } from './yard-map-settings';
import { YardSatelliteBoard, type MapMarker } from './yard-satellite-board';
import { invalidateForProcess, processAccepted, processFailure, useProcessControl } from '@/lib/process-debug';

const labels: Record<YardMapKind, string> = { image: 'Uploaded site map', satellite: 'Google satellite' };
const sessionMapKey = (yard: string | null, sessionId: string, kind: YardMapKind) => ['session-yard-map', yard, sessionId, kind] as const;

type Props = {
  yard: string | null; sessionId: string; title: string; readOnly: boolean;
  items: CatalogItem[]; locations: CountLocation[]; activeItemId?: string | null; activeLocationId: string | null;
  openedFromCapture?: boolean; draft?: PhotoPinDraft; onDiscardDraft?: () => void;
};

export function SessionYardMap(props: Props) {
  const [open, setOpen] = useState(!!props.openedFromCapture);
  const [kind, setKind] = useState<YardMapKind>(props.draft ? 'satellite' : 'image');
  const section = useRef<HTMLElement>(null);
  const draft = props.draft;
  const draftAllowed = !!draft && !props.readOnly && draft.yard === props.yard && draft.sessionId === props.sessionId &&
    validPhotoPoint(draft.point) && (props.locations.some(location => location.id === draft.locationId) || (!props.locations.length && draft.locationId === null));
  useEffect(() => {
    if (draft && !draftAllowed) props.onDiscardDraft?.();
  }, [draft, draftAllowed, props.onDiscardDraft]);
  useEffect(() => {
    if (props.openedFromCapture) {
      section.current?.focus({ preventScroll: true });
      section.current?.scrollIntoView({ block: 'start' });
    }
  }, [props.openedFromCapture]);
  return <section ref={section} tabIndex={-1} aria-label="Session Yard map" className="mb-5 min-w-0 scroll-mt-36 space-y-3 rounded-xl border border-[#dedbd1] bg-[#fbfaf6] p-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div><h2 className="brand font-bold">Yard map</h2><p className="text-xs text-[#69736d]">Mark where you found materials without changing count quantities.</p></div>
      <Button type="button" variant="outline" aria-expanded={open} className="min-h-11" onClick={() => { if (open && draft) props.onDiscardDraft?.(); setOpen(!open); }}>{open ? 'Hide Yard map' : 'Open Yard map'}</Button>
    </div>
    {open && <>
      <p className="break-words text-sm font-semibold" data-testid="yard-map-session">{props.title} · {props.readOnly ? 'View only' : 'In progress'}</p>
      <div role="group" aria-label="Map source" className="flex flex-wrap gap-2">
        {(['image', 'satellite'] as const).map(option => <Button key={option} type="button" className="min-h-11" variant={kind === option ? 'default' : 'outline'} aria-pressed={kind === option} onClick={() => {
          if (option === 'image' && draft) props.onDiscardDraft?.();
          setKind(option);
        }}>{labels[option]}</Button>)}
      </div>
      {kind === 'satellite' && draftAllowed && <div className="space-y-2 rounded-lg border border-[#c9d8c8] bg-[#edf4ea] p-3" data-testid="panel-photo-pin-draft">
        <p className="break-all text-sm font-semibold">Unsaved photo pin: {draft.photoLabel}</p>
        <p className="text-xs">{photoLocationSource(draft.source)}. This is where the phone may have been, not necessarily where the pile is.</p>
        <Button type="button" variant="outline" data-testid="button-discard-photo-pin-draft" onClick={props.onDiscardDraft}>Discard draft</Button>
      </div>}
      <SessionMapView key={`${props.yard ?? 'private'}:${props.sessionId}:${kind}`} {...props} draft={kind === 'satellite' && draftAllowed ? draft : undefined} kind={kind}/>
    </>}
  </section>;
}

function SessionMapView(props: Props & { kind: YardMapKind }) {
  const { yard, sessionId, kind, draft, onDiscardDraft } = props;
  const query = useQuery({ queryKey: sessionMapKey(yard, sessionId, kind), queryFn: ({ signal }) => getSessionMap(sessionId, kind, { ...mapScopeHeader(yard), signal }) });
  const boundSource = useRef<string | undefined>(undefined);
  const sourceId = query.data?.source?.id;
  const sourceChanged = boundSource.current !== undefined && sourceId !== boundSource.current;
  useEffect(() => {
    if (!draft) { boundSource.current = undefined; return; }
    if (sourceChanged || deniedCountAccess(query.error) || query.data?.readOnly) onDiscardDraft?.();
    else if (sourceId) boundSource.current = sourceId;
  }, [draft, onDiscardDraft, query.error, query.data?.readOnly, sourceChanged, sourceId]);
  if (query.isError) return <p role="alert" className="text-sm">This map could not be loaded. <Button type="button" variant="outline" onClick={() => void query.refetch()}>Retry</Button></p>;
  if (!query.data) return <p role="status" className="text-sm">Loading {labels[kind].toLowerCase()}…</p>;
  if (!query.data.source) return <p className="text-sm">No {labels[kind].toLowerCase()} is set up for this Yard. A Yard owner or manager can configure it in Yard settings.</p>;
  return <SessionMapEditor key={query.data.source.id} {...props} draft={sourceChanged ? undefined : draft} map={query.data} source={query.data.source}/>;
}

function SessionMapEditor({ yard, sessionId, map, source, items, locations, activeItemId, activeLocationId, readOnly, draft, onDiscardDraft }: Props & { map: SessionMap; source: NonNullable<SessionMap['source']> }) {
  const client = useQueryClient();
  const [choice, setChoice] = useState(activeItemId ?? '');
  const [location, setLocation] = useState(activeLocationId ?? '');
  const [draftMaterial, setDraftMaterial] = useState('');
  const [adjustedPoint, setAdjustedPoint] = useState<{ lat: number; lng: number }>();
  const [selected, setSelected] = useState<string | null>(null);
  const [placement, setPlacement] = useState<'add' | 'move' | null>(null);
  const [pending, setPending] = useState(false);
  const [boardReady, setBoardReady] = useState(false);
  const [notice, setNotice] = useState<{ error: boolean; text: string } | null>(null);
  const lock = useRef(false);
  const noWrites = readOnly || map.readOnly;
  const draftPoint = draft && !noWrites ? adjustedPoint ?? draft.point : undefined;
  const itemId = draft ? draftMaterial : choice;
  const locationId = draft ? draft.locationId : location || null;
  const validTarget = items.some(item => item.id === itemId) &&
    (draft ? locations.some(loc => loc.id === locationId) || (!locations.length && locationId === null) : locations.some(loc => (loc.id ?? '') === location));
  useEffect(() => {
    if (!draft) { setAdjustedPoint(undefined); setDraftMaterial(''); }
  }, [draft]);
  const mapPins = map.pins;
  const markers = useMemo(() => {
    const itemLabels = new Map(items.map(item => [item.id, `${item.vendor} / ${item.sku} · ${item.description}`]));
    const locationLabels = new Map(locations.map(loc => [loc.id, loc.name]));
    return mapPins.map((pin, index) => ({ ...pin, number: index + 1,
      title: `${itemLabels.get(pin.itemId) ?? 'Material'} — ${locationLabels.get(pin.locationId ?? null) ?? 'Primary location'}` }));
  }, [items, locations, mapPins]);
  const focusPin = markers.find(marker => marker.id === selected);
  const opts = mapScopeHeader(yard);
  async function run(action: 'add' | 'move' | 'remove', coordinates?: YardMapCoordinates, confirmingDraft = false) {
    const trace = beginProcess('map-pin'); trace('start');
    if (lock.current || noWrites || (action !== 'remove' && (!coordinates || coordinates.kind !== source.kind))) {
      trace('blocked', noWrites ? 'permission' : lock.current ? 'pending' : 'validation'); return;
    }
    if (draft && (!confirmingDraft || action !== 'add' || !boardReady || !validTarget || getSelectedYard() !== yard ||
        coordinates?.kind !== 'satellite' || !validPhotoPoint(coordinates))) { trace('blocked', 'validation'); return; }
    if (action !== 'add' && !focusPin) { trace('blocked', 'not-ready'); return; }
    trace('validated');
    lock.current = true; setPending(true); setNotice(null);
    try {
      const request = { ...opts, processTrace: trace };
      const pin = action === 'add' && coordinates ? await createSessionMapPin(sessionId, source.id, { itemId, locationId, coordinates }, request)
        : action === 'move' && coordinates && focusPin ? await moveSessionMapPin(sessionId, source.id, focusPin.id, coordinates, request) : null;
      if (action === 'remove' && focusPin) await deleteSessionMapPin(sessionId, source.id, focusPin.id, request);
      processAccepted(trace, pin);
      const queryKey = sessionMapKey(yard, sessionId, source.kind);
      client.setQueryData<SessionMap>(queryKey, previous => {
        if (!previous || previous.source?.id !== source.id) return previous;
        return { ...previous, pins: pin ? [...previous.pins.filter(p => p.id !== pin.id), pin].sort((a,b) => a.id.localeCompare(b.id)) : previous.pins.filter(p => p.id !== focusPin?.id) };
      });
      void invalidateForProcess(trace, client, queryKey, getGetCountSessionForAccountQueryKey(sessionId));
      setSelected(pin?.id ?? null); setPlacement(null);
      if (confirmingDraft) onDiscardDraft?.();
      setNotice({ error: false, text: action === 'remove' ? 'Pin removed.' : 'Pin saved.' });
      trace('ui-updated');
    } catch (error) {
      processFailure(trace, error);
      setNotice({ error: true, text: error instanceof Error ? error.message : 'Could not save the pin.' });
      if (confirmingDraft && (deniedCountAccess(error) || (error instanceof ApiError && error.status === 409))) onDiscardDraft?.();
      void client.invalidateQueries({ queryKey: sessionMapKey(yard, sessionId, source.kind) });
    } finally { lock.current = false; setPending(false); }
  }
  const onPlace = (coords: YardMapCoordinates) => {
    if (draft) {
      if (!lock.current && !noWrites && coords.kind === 'satellite' && validPhotoPoint(coords)) setAdjustedPoint({ lat: coords.lat, lng: coords.lng });
    } else if (placement) void run(placement, coords);
  };
  const onSelect = (id: string) => { if (!lock.current && !draft) { setSelected(id); setPlacement(null); setNotice(null); } };
  const placing = !!(draftPoint || placement) && !pending && !noWrites;
  useProcessControl('map-pin', true, noWrites ? 'permission' : pending ? 'pending' : !boardReady ? 'not-ready' :
    !validTarget ? 'validation' : undefined);
  return <div className="min-w-0 space-y-3">
    {!noWrites && <div className="space-y-2 rounded-lg border border-[#e4e1d8] p-3">
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="min-w-0 text-xs font-semibold">Material for new pin<select value={itemId} className="form-field mt-1 min-h-11" onChange={event => { if (draft) setDraftMaterial(event.target.value); else setChoice(event.target.value); setPlacement(null); }} disabled={pending}>
          <option value="">Choose a material</option>{items.map(item => <option key={item.id} value={item.id}>{item.vendor} / {item.sku} · {item.description}</option>)}
        </select></label>
        {draft ? <p className="text-xs font-semibold" data-testid="text-photo-pin-count-location">Confirm count location: <span className="block pt-1 text-sm">{locations.find(loc => loc.id === draft.locationId)?.name ?? 'Primary location'}</span></p> :
        <label className="min-w-0 text-xs font-semibold">Count location for new pin<select value={location} className="form-field mt-1 min-h-11" onChange={event => { setLocation(event.target.value); setPlacement(null); }} disabled={pending}>
          {locations.map(loc => <option key={loc.id ?? 'primary'} value={loc.id ?? ''}>{loc.name}</option>)}
        </select></label>}
      </div>
      {draft ? <div className="space-y-2">
        <p className="text-sm">Tap the map or use its center to adjust the draft. Confirm the material and count location before sharing this pin.</p>
        <Button type="button" className="min-h-11" data-testid="button-confirm-photo-pin" disabled={pending || !boardReady || !validTarget || !draftPoint}
          onClick={() => { if (draftPoint) void run('add', { kind: 'satellite', ...draftPoint }, true); }}>Confirm and save pin</Button>
      </div> : <div className="flex flex-wrap gap-2">
        <Button type="button" className="min-h-11" disabled={pending || !boardReady || !validTarget} onClick={() => { setSelected(null); setPlacement('add'); setNotice(null); }}>Add pin</Button>
        {focusPin && <>
          <Button type="button" className="min-h-11" variant="outline" disabled={pending || !boardReady} onClick={() => { setPlacement('move'); setNotice(null); }}>Move pin {focusPin.number}</Button>
          <Button type="button" className="min-h-11" variant="outline" disabled={pending} onClick={() => void run('remove')}>Remove pin {focusPin.number}</Button>
        </>}
        {placement && <Button type="button" className="min-h-11" variant="outline" disabled={pending} onClick={() => setPlacement(null)}>Cancel placement</Button>}
      </div>}
      {placing && !draft && <p role="status" className="text-sm">{placement === 'add' ? 'Tap or click the map to place the pin.' : 'Tap or click the pin’s new position.'}</p>}
    </div>}
    {pending && <p role="status" className="text-sm">Saving map pins…</p>}
    {notice && <p role={notice.error ? 'alert' : 'status'} className="break-words text-sm">{notice.text}</p>}
    {source.kind === 'image' ? <ImageBoard yard={yard} sourceId={source.id} markers={markers} selected={selected} placing={placing} onSelect={onSelect} onPlace={onPlace} onReady={setBoardReady}/>
      : googleMapsKey && source.viewport ? <YardSatelliteBoard apiKey={googleMapsKey} viewport={source.viewport} markers={markers} selected={selected} placing={placing} onSelect={onSelect} onPlace={onPlace} onReady={setBoardReady} draftPoint={draftPoint} draftOrigin={draftPoint ? draft?.point : undefined}/>
      : <p role="status" className="text-sm">Google satellite is not available. You can switch to the uploaded site map.</p>}
    {source.kind === 'satellite' && <p className="text-xs"><Link href="/maps-terms" className="underline">Maps terms</Link> · <Link href="/maps-privacy" className="underline">Maps privacy</Link></p>}
    <ul aria-label="Saved material pins" className="grid gap-2 sm:grid-cols-2">
      {markers.map(pin => <li key={pin.id} className="min-w-0"><button type="button" aria-pressed={selected === pin.id} onClick={() => onSelect(pin.id)} className="block min-h-11 w-full break-words rounded-lg border border-[#dedbd1] px-3 py-2 text-left text-sm aria-pressed:bg-[#e9f0e6]">{pin.number}. {pin.title}</button></li>)}
    </ul>
    {!markers.length && <p className="text-xs text-[#69736d]">No material pins on this session map yet.</p>}
  </div>;
}

function ImageBoard({ yard, sourceId, markers, selected, placing, onSelect, onPlace, onReady }: {
  yard: string | null; sourceId: string; markers: MapMarker[]; selected: string | null; placing: boolean;
  onSelect: (id: string) => void; onPlace: (coords: YardMapCoordinates) => void; onReady: (value: boolean) => void;
}) {
  const [url, setUrl] = useState('');
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [keyboardPoint, setKeyboardPoint] = useState({ x: 0.5, y: 0.5 });
  useEffect(() => {
    const controller = new AbortController();
    const trace = beginProcess('map-view');
    trace(retry ? 'retry' : 'start');
    let objectUrl: string | undefined;
    onReady(false);
    void getYardMapImage(sourceId, { ...mapScopeHeader(yard), signal: controller.signal, processTrace: trace }).then(blob => {
      if (controller.signal.aborted) return;
      objectUrl = URL.createObjectURL(blob); setUrl(objectUrl);
      trace('prepared');
    }).catch(error => { if (!controller.signal.aborted) { processFailure(trace, error); setFailed(true); } else trace('cancelled', 'cancelled'); });
    return () => { controller.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [yard, sourceId, retry, onReady]);
  if (failed) return <div role="alert" className="space-y-2 text-sm"><p>The protected site map could not be displayed.</p><Button type="button" variant="outline" onClick={() => { setFailed(false); setUrl(''); setRetry(v => v + 1); }}>Retry site map</Button></div>;
  if (!url) return <p role="status" className="text-sm">Opening protected site map…</p>;
  return <div className="space-y-2">
    <div className="relative mx-auto w-fit max-w-full overflow-hidden rounded-lg" data-testid="yard-image-map">
      <img src={url} alt="Uploaded Yard site map" draggable={false} className={`block h-auto max-h-[65vh] max-w-full ${placing ? 'cursor-crosshair' : ''}`} onLoad={() => onReady(true)} onError={() => { setFailed(true); onReady(false); }} onClick={event => {
        if (!placing) return;
        const rect = event.currentTarget.getBoundingClientRect();
        onPlace({ kind: 'image', x: clamp((event.clientX - rect.left) / rect.width), y: clamp((event.clientY - rect.top) / rect.height) });
      }}/>
      {markers.map(pin => pin.coordinates.kind === 'image' && <button type="button" key={pin.id} aria-label={`Pin ${pin.number}: ${pin.title}`} aria-pressed={selected === pin.id}
        onClick={() => onSelect(pin.id)} style={{ left: `${pin.coordinates.x * 100}%`, top: `${pin.coordinates.y * 100}%` }}
        className="absolute grid h-11 w-11 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-[#21302d]/80 text-sm font-bold text-white outline-offset-[-3px] aria-pressed:bg-[#9b4b2c]">{pin.number}</button>)}
      {placing && <span aria-hidden="true" className="pointer-events-none absolute h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-[#315e45]" style={{ left: `${keyboardPoint.x * 100}%`, top: `${keyboardPoint.y * 100}%` }}/>}
    </div>
    {placing && <div className="flex flex-wrap gap-2" aria-label="Position a pin using controls">
      {([['Left', -0.05, 0], ['Right', 0.05, 0], ['Up', 0, -0.05], ['Down', 0, 0.05]] as const).map(([label, dx, dy]) => <Button key={label} type="button" className="min-h-11" variant="outline" onClick={() => setKeyboardPoint(point => ({ x: clamp(point.x + dx), y: clamp(point.y + dy) }))}>{label}</Button>)}
      <Button type="button" className="min-h-11" variant="outline" onClick={() => onPlace({ kind: 'image', ...keyboardPoint })}>Use crosshair position</Button>
    </div>}
  </div>;
}
function clamp(value: number) { return Math.min(1, Math.max(0, value)); }
