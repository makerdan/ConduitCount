import type { ImageUploadInput } from '@workspace/api-client-react';

export const maxPhotoBytes = 10 * 1024 * 1024;
export const maxSetPhotos = 12;
export const acceptedPhotoTypes = ['image/jpeg', 'image/png', 'image/webp'] as const;

export function photoContentType(file: File): ImageUploadInput['contentType'] | undefined {
  const type = acceptedPhotoTypes.find(value => value === file.type);
  return file.size > 0 && file.size <= maxPhotoBytes ? type : undefined;
}

export function putPhoto(url: string, file: File, onProgress: (value: number) => void, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    signal?.throwIfAborted();
    const request = new XMLHttpRequest();
    const abort = () => request.abort();
    const finish = (error?: Error) => {
      signal?.removeEventListener('abort', abort);
      if (error) reject(error);
      else resolve();
    };
    request.open('PUT', url);
    request.setRequestHeader('Content-Type', file.type);
    request.timeout = 120000;
    request.upload.onprogress = event => {
      if (event.lengthComputable && event.total > 0) onProgress(Math.floor(event.loaded * 100 / event.total));
    };
    request.onload = () => finish(request.status >= 200 && request.status < 300 ? undefined : new Error(`Upload failed (${request.status})`));
    request.onerror = () => finish(new Error('Network error during upload'));
    request.ontimeout = () => finish(new Error('Upload timed out'));
    request.onabort = () => finish(new Error('Upload was interrupted'));
    signal?.addEventListener('abort', abort, { once: true });
    try { request.send(file); }
    catch (error) { finish(error instanceof Error ? error : new Error('Could not start upload')); }
  });
}
