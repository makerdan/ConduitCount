import type { CountPhotoSet } from '@workspace/api-client-react';

export const privatePhotoReviewYard = 'personal';

export function hasSavedReviewContent(set: CountPhotoSet) {
  return set.photos.length > 0 || set.pins.length > 0;
}

export function photoReviewPath(yard: string | null, sessionId: string, setId: string) {
  return `/photo-review/${[yard ?? privatePhotoReviewYard, sessionId, setId].map(encodeURIComponent).join('/')}`;
}
