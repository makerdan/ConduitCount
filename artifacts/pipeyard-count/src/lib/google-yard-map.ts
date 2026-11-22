import type { YardMapViewport } from '@workspace/api-client-react';

export type GeographicPoint = { lat: number; lng: number };
type LatLng = { toJSON(): GeographicPoint };
type Listener = { remove(): void };
type MapEvent = { latLng?: LatLng | null };
export type GoogleYardMap = {
  addListener(event: 'click', listener: (event: MapEvent) => void): Listener;
  getCenter(): LatLng | undefined;
  panTo(position: GeographicPoint): void;
};
type Marker = { addListener(event: 'click', listener: () => void): Listener; setMap(map: null): void };
export type YardMapsSdk = {
  Map: new (element: HTMLElement, options: { center: GeographicPoint; zoom: number; mapTypeId: 'satellite'; mapTypeControl: boolean; streetViewControl: boolean; fullscreenControl: boolean; zoomControl: boolean; gestureHandling: 'cooperative'; clickableIcons: boolean }) => GoogleYardMap;
  Marker: new (options: { map: GoogleYardMap; position: GeographicPoint; title: string; label: string; zIndex: number; clickable?: boolean }) => Marker;
};
type GoogleWindow = Window & { google?: { maps?: YardMapsSdk }; gm_authFailure?: () => void; conduitCountMapsReady?: () => void };
let pending: Promise<YardMapsSdk> | undefined;
let authError = false;
const authListeners = new Set<() => void>();
export const googleMapsKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY?.trim() as string | undefined;

export function watchGoogleMapsAuth(listener: () => void) {
  authListeners.add(listener);
  if (authError) listener();
  return () => { authListeners.delete(listener); };
}

export function loadGoogleYardMaps(key: string): Promise<YardMapsSdk> {
  if (authError) return Promise.reject(new Error('Google Maps credentials were rejected.'));
  if (pending) return pending;
  const host = window as GoogleWindow;
  if (host.google?.maps?.Map && host.google.maps.Marker) return Promise.resolve(host.google.maps);
  pending = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    const timeout = window.setTimeout(() => fail('Google Maps took too long to load.'), 15000);
    function cleanup() { clearTimeout(timeout); delete host.conduitCountMapsReady; }
    function fail(message: string) { cleanup(); script.remove(); pending = undefined; reject(new Error(message)); }
    host.conduitCountMapsReady = () => {
      if (!host.google?.maps?.Map || !host.google.maps.Marker) { fail('Google Maps could not start.'); return; }
      cleanup();
      resolve(host.google.maps);
    };
    host.gm_authFailure = () => {
      authError = true;
      fail('Google Maps credentials were rejected.');
      for (const notify of authListeners) notify();
    };
    const url = new URL('https://maps.googleapis.com/maps/api/js');
    url.search = new URLSearchParams({ key, loading: 'async', callback: 'conduitCountMapsReady', v: 'quarterly', auth_referrer_policy: 'origin' }).toString();
    script.src = url.toString();
    script.async = true;
    script.referrerPolicy = 'strict-origin-when-cross-origin';
    script.onerror = () => fail('Google Maps could not load.');
    document.head.append(script);
  });
  return pending;
}

export function createGoogleYardMap(sdk: YardMapsSdk, element: HTMLElement, viewport: YardMapViewport) {
  const { lat, lng, zoom } = viewport;
  return new sdk.Map(element, {
    center: { lat, lng }, zoom, mapTypeId: 'satellite', mapTypeControl: false, streetViewControl: false,
    fullscreenControl: false, zoomControl: true, gestureHandling: 'cooperative', clickableIcons: false,
  });
}

export function locateOnce(geo: Pick<Geolocation, 'getCurrentPosition'> | undefined, center: (point: GeographicPoint) => void, finish: (message: string, reason?: 'not-ready' | 'validation' | 'permission' | 'timeout' | 'unexpected') => void) {
  let active = true;
  if (!geo) finish('Location is unavailable here. You can still navigate the map manually.', 'not-ready');
  else {
    try {
      geo.getCurrentPosition(({ coords }) => {
        if (!active) return;
        if (!Number.isFinite(coords.latitude) || Math.abs(coords.latitude) > 85 || !Number.isFinite(coords.longitude) || Math.abs(coords.longitude) > 180) {
          finish('Your location is outside the supported map area. Navigate the map manually.', 'validation');
          return;
        }
        center({ lat: coords.latitude, lng: coords.longitude });
        finish('Map centered on your location. No pin was added.');
      }, error => {
        if (!active) return;
        finish(error.code === 1 ? 'Location permission was denied. You can still navigate the map manually.'
          : 'Could not determine your location. Try again or navigate the map manually.',
          error.code === 1 ? 'permission' : error.code === 3 ? 'timeout' : 'unexpected');
      }, { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 });
    } catch {
      finish('Location is unavailable here. You can still navigate the map manually.', 'not-ready');
    }
  }
  return () => { active = false; };
}
