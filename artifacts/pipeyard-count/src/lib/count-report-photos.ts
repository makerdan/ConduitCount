import { getProtectedImageAsset, listCountPhotoSets } from '@workspace/api-client-react';
import { imageSize } from 'image-size';
import type { CountReport } from './count-report-data';

const maxPhotos = 24;
const maxSourceBytes = 10 * 1024 * 1024;
const maxEmbeddedChars = 6 * 1024 * 1024;
const objectPattern = /^\/objects\/uploads\/[A-Za-z0-9_-]+$/;
type Photo = { caption: string; image?: string; unavailable?: string };
export type ReportPhotos = { photos: Photo[]; notices: string[] };

async function toReportImage(blob: Blob) {
  if (blob.size === 0 || blob.size > maxSourceBytes) throw new Error('Image size is not supported');
  const { type, width, height } = imageSize(new Uint8Array(await blob.arrayBuffer()));
  if (!type || !['jpg', 'png', 'webp'].includes(type) || width * height > 32_000_000 || width < 1 || height < 1) {
    throw new Error('Image format or resolution is not supported');
  }
  const bitmap = await createImageBitmap(blob);
  try {
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 1200 / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Image processing is unavailable');
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    // Re-encode pixels only: no source URL or embedded camera metadata.
    const image = canvas.toDataURL('image/jpeg', 0.78);
    if (!image.startsWith('data:image/jpeg;base64,')) throw new Error('Image encoding failed');
    return image;
  } finally {
    bitmap.close();
  }
}

export async function loadReportPhotos(
  report: CountReport, sessionId: string, headers: HeadersInit, signal: AbortSignal,
): Promise<ReportPhotos> {
  const notices: string[] = [];
  const candidates: Array<{ path: string; caption: string }> = [];
  let omitted = 0;
  const add = (path: string, caption: string) => {
    if (candidates.length < maxPhotos) candidates.push({ path, caption });
    else omitted++;
  };
  for (const group of report.groups.values()) {
    for (const row of group.rows) {
      row.entryPhotos?.forEach((path, index) => add(path, `${group.name} / ${row.vendor} ${row.sku} / Entry photo ${index + 1}`));
    }
  }
  try {
    const sets = await listCountPhotoSets(sessionId, {
      headers, cache: 'no-store', signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
    });
    for (const set of sets) {
      if (set.sessionId !== sessionId || !report.groups.has(set.locationId)) continue;
      const area = report.groups.get(set.locationId)!.name;
      [...set.photos].sort((a, b) => a.position - b.position).forEach((photo, index) => {
        add(photo.objectPath, `${area} / ${set.title} / Set photo ${index + 1}`);
      });
    }
  } catch {
    signal.throwIfAborted();
    notices.push('Saved photo sets could not be loaded.');
  }
  if (omitted) notices.push(`${omitted} additional saved photo(s) were omitted. The report limit is ${maxPhotos}.`);
  const photos: Photo[] = [];
  let embeddedChars = 0;
  const budget = AbortSignal.timeout(25000);
  for (const { path, caption } of candidates) {
    signal.throwIfAborted();
    if (budget.aborted || embeddedChars >= maxEmbeddedChars) {
      photos.push({ caption, unavailable: 'Omitted: appendix time or size limit reached.' });
      continue;
    }
    try {
      if (!objectPattern.test(path)) throw new Error('Not a protected photo path');
      const blob = await getProtectedImageAsset(path.slice('/objects/'.length), { reportSessionId: sessionId }, {
        headers, cache: 'no-store', redirect: 'error', responseType: 'blob',
        signal: AbortSignal.any([signal, budget, AbortSignal.timeout(6000)]),
      });
      const image = await toReportImage(blob);
      if (embeddedChars + image.length > maxEmbeddedChars) {
        photos.push({ caption, unavailable: 'Omitted: appendix size limit reached.' });
      } else {
        embeddedChars += image.length;
        photos.push({ caption, image });
      }
    } catch {
      signal.throwIfAborted();
      photos.push({ caption, unavailable: 'Photo unavailable or unreadable.' });
    }
  }
  return { photos, notices };
}
