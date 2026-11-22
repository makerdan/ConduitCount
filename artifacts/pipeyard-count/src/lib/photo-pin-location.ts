import type { GeographicPoint } from './google-yard-map';
import { maxPhotoBytes } from './physical-photo-upload';

export type PhotoPinLocation = { point: GeographicPoint; source: 'device' | 'embedded' };
export type PhotoPinDraft = PhotoPinLocation & {
  photoId: string; photoLabel: string; yard: string | null; sessionId: string; locationId: string | null;
};

export const validPhotoPoint = ({ lat, lng }: GeographicPoint) =>
  Number.isFinite(lat) && Math.abs(lat) <= 85 && Number.isFinite(lng) && Math.abs(lng) <= 180;

export const photoLocationSource = (source: PhotoPinLocation['source']) =>
  source === 'device' ? 'Approximate current device location after the camera picker returned' : 'GPS embedded in the selected photo';

// A browser can leave the permission prompt open longer than its own position timeout.
export function readCaptureLocation(geo: Geolocation | undefined, signal: AbortSignal) {
  return new Promise<GeographicPoint | undefined>(resolve => {
    if (!geo || signal.aborted) { resolve(undefined); return; }
    let active = true;
    const finish = (point?: GeographicPoint) => {
      if (!active) return;
      active = false;
      clearTimeout(timer);
      signal.removeEventListener('abort', cancel);
      resolve(point && validPhotoPoint(point) ? point : undefined);
    };
    const cancel = () => finish();
    const timer = setTimeout(cancel, 8000);
    signal.addEventListener('abort', cancel, { once: true });
    try {
      geo.getCurrentPosition(({ coords }) => finish({ lat: coords.latitude, lng: coords.longitude }), cancel,
        { timeout: 8000, maximumAge: 0, enableHighAccuracy: true });
    } catch { cancel(); }
  });
}

function readTiffGps(view: DataView): GeographicPoint | undefined {
  const order = view.getUint16(0);
  if (order !== 0x4949 && order !== 0x4d4d) return;
  const little = order === 0x4949;
  const u16 = (offset: number) => view.getUint16(offset, little);
  const u32 = (offset: number) => view.getUint32(offset, little);
  if (u16(2) !== 42) return;
  const tags = (offset: number, wanted: number[]) => {
    if (offset < 8 || offset > view.byteLength - 2) throw new RangeError('Invalid EXIF directory');
    const count = u16(offset);
    if (count > 512 || offset + 2 + 12 * count + 4 > view.byteLength) throw new RangeError('Invalid EXIF directory size');
    const result = new Map<number, number>();
    for (let i = 0; i < count; i++) {
      const entry = offset + 2 + 12 * i, tag = u16(entry);
      if (!wanted.includes(tag)) continue;
      if (result.has(tag)) throw new RangeError('Duplicate EXIF location tag');
      result.set(tag, entry);
    }
    return result;
  };
  const pointer = tags(u32(4), [0x8825]).get(0x8825);
  if (pointer === undefined || u16(pointer + 2) !== 4 || u32(pointer + 4) !== 1) return;
  const gps = tags(u32(pointer + 8), [1, 2, 3, 4]);
  const axis = (refTag: number, valueTag: number, directions: string, max: number) => {
    const ref = gps.get(refTag), value = gps.get(valueTag);
    if (ref === undefined || value === undefined || u16(ref + 2) !== 2 || u32(ref + 4) !== 2 ||
        view.getUint8(ref + 9) !== 0 || u16(value + 2) !== 5 || u32(value + 4) !== 3) return NaN;
    const sign = directions.indexOf(String.fromCharCode(view.getUint8(ref + 8)));
    const offset = u32(value + 8);
    if (sign < 0 || offset < 8 || offset > view.byteLength - 24) return NaN;
    const rational = (p: number) => u32(p + 4) ? u32(p) / u32(p + 4) : NaN;
    const d = rational(offset), m = rational(offset + 8), s = rational(offset + 16);
    if (d > max || m >= 60 || s >= 60) return NaN;
    return (sign === 0 ? 1 : -1) * (d + m / 60 + s / 3600);
  };
  const point = { lat: axis(1, 2, 'NS', 90), lng: axis(3, 4, 'EW', 180) };
  return validPhotoPoint(point) ? point : undefined;
}

const exifSignature = (view: DataView) => view.byteLength >= 6 && view.getUint32(0) === 0x45786966 && view.getUint16(4) === 0;

// Read only bounded headers and the EXIF block, never decode pixels or inflate metadata.
export async function readGalleryLocation(file: File, signal: AbortSignal): Promise<GeographicPoint | undefined> {
  if (file.size < 12 || file.size > maxPhotoBytes) return;
  const read = async (offset: number, length: number) => {
    signal.throwIfAborted();
    if (offset + length > file.size) throw new RangeError('Truncated photo metadata');
    const data = await file.slice(offset, offset + length).arrayBuffer();
    signal.throwIfAborted();
    return new DataView(data);
  };
  try {
    const header = await read(0, 12);
    const jpeg = file.type === 'image/jpeg' && header.getUint16(0) === 0xffd8;
    const png = file.type === 'image/png' && header.getUint32(0) === 0x89504e47 && header.getUint32(4) === 0x0d0a1a0a;
    const webp = file.type === 'image/webp' && header.getUint32(0) === 0x52494646 && header.getUint32(8) === 0x57454250;
    if (!jpeg && !png && !webp) return;
    const end = webp ? header.getUint32(4, true) + 8 : file.size;
    if (end > file.size) return;
    let cursor = jpeg ? 2 : png ? 8 : 12;
    for (let i = 0; i < 128 && cursor < end; i++) {
      const part = await read(cursor, jpeg ? 4 : 8);
      const marker = part.getUint16(0);
      if (jpeg && marker === 0xffff) { cursor++; continue; } // JPEG fill byte
      if (jpeg && ((marker >>> 8) !== 0xff || marker === 0xffda || marker === 0xffd9)) return;
      const length = jpeg ? part.getUint16(2) - 2 : png ? part.getUint32(0) : part.getUint32(4, true);
      const offset = cursor + (jpeg ? 4 : 8);
      const next = offset + length + (png ? 4 : webp ? length % 2 : 0);
      if (length < 0 || next > end) return;
      if ((jpeg && marker === 0xffe1) || (png && part.getUint32(4) === 0x65584966) || (webp && part.getUint32(0) === 0x45584946)) {
        if (length > 128 * 1024) return;
        const exif = await read(offset, length);
        const prefix = exifSignature(exif) ? 6 : 0;
        if (prefix || !jpeg) return readTiffGps(new DataView(exif.buffer, prefix));
      }
      if (png && part.getUint32(4) === 0x49454e44) return;
      cursor = next;
    }
  } catch {
    // Malformed, unsupported, unreadable, or discarded metadata is not a suggestion.
  }
  return undefined;
}
