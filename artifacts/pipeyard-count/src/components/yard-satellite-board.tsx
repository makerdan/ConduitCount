import { useEffect, useRef, useState } from 'react';
import type { YardMapCoordinates, YardMapViewport } from '@workspace/api-client-react';
import { beginProcess } from '@workspace/api-client-react';
import { Button } from '@/components/ui/button';
import { createGoogleYardMap, loadGoogleYardMaps, locateOnce, watchGoogleMapsAuth, type GeographicPoint, type GoogleYardMap, type YardMapsSdk } from '@/lib/google-yard-map';

export type MapMarker = { id: string; title: string; number: number; coordinates: YardMapCoordinates };

export function YardSatelliteBoard({ apiKey, viewport, markers, selected, placing, onPlace, onSelect, onReady, draftPoint, draftOrigin }: {
  apiKey: string; viewport: YardMapViewport; markers: MapMarker[]; selected: string | null; placing: boolean;
  onPlace: (coordinates: YardMapCoordinates) => void; onSelect: (id: string) => void; onReady: (value: boolean) => void;
  draftPoint?: GeographicPoint; draftOrigin?: GeographicPoint;
}) {
  const container = useRef<HTMLDivElement>(null);
  const cancelLocation = useRef<(() => void) | null>(null);
  const handlers = useRef({ onPlace, onSelect, placing });
  const [loaded, setLoaded] = useState<{ sdk: YardMapsSdk; map: GoogleYardMap } | null>(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [locating, setLocating] = useState(false);
  const [locationNotice, setLocationNotice] = useState('');
  useEffect(() => { onReady(!!loaded && !error); }, [loaded, error, onReady]);
  useEffect(() => { handlers.current = { onPlace, onSelect, placing }; }, [onPlace, onSelect, placing]);
  useEffect(() => {
    const element = container.current;
    if (!element) return;
    const trace = beginProcess('map-view');
    trace(retry ? 'retry' : 'start');
    let active = true;
    let click: { remove(): void } | undefined;
    const stop = watchGoogleMapsAuth(() => {
      trace('failed', 'permission');
      cancelLocation.current?.();
      setLocating(false);
      setLoaded(null);
      setError('Google Maps could not authenticate. Check the Maps JavaScript API, billing, and website key restrictions.');
    });
    void loadGoogleYardMaps(apiKey).then(sdk => {
      if (!active) return;
      const map = createGoogleYardMap(sdk, element, viewport);
      click = map.addListener('click', event => {
        const point = event.latLng?.toJSON();
        if (point && handlers.current.placing) handlers.current.onPlace({ kind: 'satellite', ...point });
      });
      setLoaded({ sdk, map });
      trace('prepared');
    }).catch(() => { if (active) { trace('failed', 'network'); setError('Google satellite map is unavailable. Try again or switch to the uploaded site map.'); } });
    return () => { active = false; stop(); click?.remove(); cancelLocation.current?.(); element.replaceChildren(); };
  }, [apiKey, viewport, retry]);
  useEffect(() => {
    if (!loaded) return;
    const displayed = markers.flatMap(pin => {
      if (pin.coordinates.kind !== 'satellite') return [];
      const { lat, lng } = pin.coordinates;
      const marker = new loaded.sdk.Marker({ map: loaded.map, position: { lat, lng }, title: pin.title, label: String(pin.number), zIndex: pin.id === selected ? 1000 : 1 });
      const click = marker.addListener('click', () => handlers.current.onSelect(pin.id));
      return [{ marker, click }];
    });
    return () => displayed.forEach(({ marker, click }) => { click.remove(); marker.setMap(null); });
  }, [loaded, markers, selected]);
  useEffect(() => {
    if (loaded && !error && draftOrigin) loaded.map.panTo(draftOrigin);
  }, [loaded, error, draftOrigin]);
  useEffect(() => {
    if (!loaded || error || !draftPoint) return;
    const marker = new loaded.sdk.Marker({ map: loaded.map, position: draftPoint, title: 'Unsaved photo pin draft',
      label: 'Draft', zIndex: 2000, clickable: false });
    return () => marker.setMap(null);
  }, [loaded, error, draftPoint]);

  return <div className="min-w-0 space-y-2">
    {error && <div role="alert" className="space-y-2 text-sm text-[#9b3d33]"><p>{error}</p><Button type="button" variant="outline" onClick={() => { setLoaded(null); setError(''); setRetry(v => v + 1); }}>Retry satellite map</Button></div>}
    {!loaded && !error && <p role="status" className="text-sm">Loading satellite map…</p>}
    <div ref={container} hidden={!!error} className="h-80 min-w-0 rounded-lg bg-[#e6e7df] sm:h-96" aria-label="Google satellite map" data-testid="yard-satellite-map"/>
    <div className="flex flex-wrap items-center gap-2">
      <Button type="button" variant="outline" disabled={!loaded || locating} className="min-h-11" onClick={() => {
        if (!loaded) return;
        const trace = beginProcess('map-view'); trace('start');
        setLocating(true);
        setLocationNotice('Finding your location…');
        cancelLocation.current?.();
        cancelLocation.current = locateOnce(navigator.geolocation, point => { loaded.map.panTo(point); trace('ui-updated'); }, (message, reason) => {
          if (reason) trace('failed', reason);
          setLocating(false); setLocationNotice(message);
        });
      }}>Center on my location</Button>
      {placing && <Button type="button" variant="outline" disabled={!loaded} className="min-h-11" onClick={() => {
        const center = loaded?.map.getCenter()?.toJSON();
        if (center) onPlace({ kind: 'satellite', ...center });
      }}>Use map center for pin</Button>}
    </div>
    <p className="text-xs text-[#69736d]">Location is used once to move the map. It is not saved by ConduitCount. Google receives map-view information to display the map.</p>
    {locationNotice && <p role="status" className="text-sm">{locationNotice}</p>}
  </div>;
}
