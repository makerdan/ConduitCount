import { useState } from 'react';
import {
  getCountSessionForAccount, listCountPhotoSets, useGetCountSessionForAccount, useListCountPhotoSets,
} from '@workspace/api-client-react';
import { CountPhotoDetail } from '@/components/CountPhotoDetail';
import { Button } from '@/components/ui/button';
import { hasSavedReviewContent, privatePhotoReviewYard } from '@/lib/photo-review-link';
import { countRefreshSignal, sessionCountKey, sessionPhotoKey, sessionYardHeaders, sharedRefresh } from '@/lib/shared-count';

export function PhotoReviewPage({ yard, sessionId, setId, selectedYard, imageUrl }: {
  yard: string; sessionId: string; setId: string; selectedYard: string | null; imageUrl: (path: string) => string;
}) {
  const [inspecting, setInspecting] = useState(false);
  const matchingYard = yard === (selectedYard ?? privatePhotoReviewYard);
  const headers = sessionYardHeaders();
  const session = useGetCountSessionForAccount(sessionId, { query: {
    ...sharedRefresh(matchingYard), gcTime: 0, queryKey: [...sessionCountKey(sessionId), 'linked-review'],
    enabled: matchingYard,
    queryFn: ({ signal }) => getCountSessionForAccount(sessionId, { headers, signal: countRefreshSignal(signal), cache: 'no-store' }),
  } });
  // Do not start the photo list on a warm cache or when the session is denied.
  const sessionAuthorized = matchingYard && session.isFetchedAfterMount && session.isSuccess && session.data?.id === sessionId;
  const photoSets = useListCountPhotoSets(sessionId, { query: {
    ...sharedRefresh(sessionAuthorized), gcTime: 0, queryKey: [...sessionPhotoKey(sessionId), 'linked-review'],
    enabled: sessionAuthorized,
    queryFn: ({ signal }) => listCountPhotoSets(sessionId, { headers, signal: countRefreshSignal(signal), cache: 'no-store' }),
  } });
  const set = sessionAuthorized && photoSets.isFetchedAfterMount && photoSets.isSuccess
    ? photoSets.data.find(candidate => candidate.id === setId && candidate.sessionId === sessionId && hasSavedReviewContent(candidate))
    : undefined;

  if (matchingYard && (session.isPending || (!session.isFetchedAfterMount && session.isFetching)
      || (sessionAuthorized && (photoSets.isPending || (!photoSets.isFetchedAfterMount && photoSets.isFetching))))) {
    return <p role="status" data-testid="status-photo-review-loading">Opening saved photo set…</p>;
  }
  if (!set) return <section role="status" className="rounded-xl border border-[#dedbd1] bg-[#fbfaf6] p-5" data-testid="status-photo-review-unavailable">
    <h2 className="brand text-lg font-bold">Photo set unavailable</h2>
    <p className="mt-1 text-sm text-[#59655e]">This set may have been removed, or you may not have access in the selected Yard. If needed, choose the correct Yard and reopen the link.</p>
  </section>;

  const location = session.data?.locations.find(entry => entry.id === set.locationId);
  const locationName = location?.name ?? (set.locationId === null ? 'Primary location' : 'Unavailable location');
  return <section className="overflow-hidden rounded-xl border border-[#d8d5ca] bg-[#fbfaf6]" data-testid="saved-photo-review">
    <header className="border-b border-[#e5e2d8] px-4 py-4 sm:px-5">
      <h2 className="brand break-words text-xl font-bold" data-testid="text-photo-review-set-title">{set.title}</h2>
      <p className="mt-1 text-sm text-[#59655e]" data-testid="text-photo-review-location">Saved location: {locationName}</p>
    </header>
    <div className="space-y-4 p-4 sm:p-5">
      {set.photos.length > 0 && <>
        <div className={`relative overflow-hidden rounded-lg bg-[#24332d] ${set.compositionMode === 'vertical' ? 'h-[430px]' : 'h-80'}`} aria-label="Saved photo board">
          <div className={`absolute inset-0 flex ${set.compositionMode === 'vertical' ? 'flex-col' : 'flex-row'}`}>
            {set.photos.map((photo, index) => <img key={photo.position} src={imageUrl(photo.objectPath)}
              alt={`Saved pile photo ${index + 1}`} referrerPolicy="no-referrer" data-testid={`img-linked-pile-photo-${index}`}
              className={set.compositionMode === 'manual' ? 'absolute border border-[#eadbb9] object-contain' : 'min-h-0 min-w-0 flex-1 border border-[#34453c] object-contain'}
              style={set.compositionMode === 'manual'
                ? { left: `${photo.x}%`, top: `${photo.y}%`, width: `${photo.width}%`, height: `${photo.height}%` }
                : { flexBasis: `${100 / set.photos.length}%` }}/>)}
          </div>
          {set.pins.map((pin, index) => <span key={pin.id} aria-hidden="true"
            className="absolute flex size-8 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-white bg-[#f2c261] text-xs font-bold"
            style={{ left: `${pin.x}%`, top: `${pin.y}%` }}>{index + 1}</span>)}
        </div>
        <Button type="button" variant="outline" onClick={() => setInspecting(true)} data-testid="button-inspect-linked-photos">Inspect photos</Button>
      </>}
      <div>
        <h3 className="font-bold">Saved pins</h3>
        {set.pins.length ? <ol className="list-decimal space-y-1 pl-6 text-sm" data-testid="list-linked-photo-pins">
          {set.pins.map(pin => <li key={pin.id}>{pin.label}: {pin.quantity} pcs</li>)}
        </ol> : <p className="mt-1 text-sm text-[#59655e]">No pins were saved in this set.</p>}
      </div>
    </div>
    {inspecting && set.photos.length > 0 && <CountPhotoDetail photos={set.photos} initialIndex={0} title={set.title}
      imageUrl={imageUrl} onClose={() => setInspecting(false)}/>}
  </section>;
}
