import { useEffect, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Camera, ImagePlus } from 'lucide-react';
import {
  ApiError, createCountPhotoSet, getSelectedYard, listCountPhotoSets, requestImageUploadUrl,
  updateCountPhotoSet, useGetPersonalYardName, useListYardWorkspaces,
  getGetPersonalYardNameQueryKey, getListYardWorkspacesQueryKey,
  type CountLocation, type CountPhotoSet, type CountPhotoSetInput,
} from '@workspace/api-client-react';
import { Button } from '@/components/ui/button';
import { acceptedPhotoTypes, maxSetPhotos, photoContentType, putPhoto } from '@/lib/physical-photo-upload';
import { photoLocationSource, readCaptureLocation, readGalleryLocation, type PhotoPinDraft, type PhotoPinLocation } from '@/lib/photo-pin-location';
import { countConflict, deniedCountAccess, matchCountRevision, revisionOf, sessionPhotoKey, sessionYardHeaders } from '@/lib/shared-count';

type CaptureFile = { id: string; file: File; label: string; progress?: number; path?: string; failed?: boolean };
type Reservation = { id: string; title: string; revision?: string; locationId: string | null };
type Destination = Pick<CountPhotoSet, 'id' | 'locationId'>;

function CaptureThumbnail({ file }: { file: File }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    const objectUrl = URL.createObjectURL(file);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [file]);
  return url ? <img src={url} alt="" className="h-14 w-16 shrink-0 rounded-md object-cover"/> : null;
}

export function CountPhotoCapture({ sessionId, title, locations, initialLocationId, readOnly, accessLost, onReloadAccess,
  onDirtyChange, onClose, onReview, onOpenMap }: {
  sessionId: string;
  title: string;
  locations: CountLocation[];
  initialLocationId: string | null;
  readOnly: boolean;
  accessLost: boolean;
  onReloadAccess: () => void;
  onDirtyChange: (dirty: boolean) => void;
  onClose: () => void;
  onReview: (target: Destination) => void;
  onOpenMap: (draft?: PhotoPinDraft) => void;
}) {
  const client = useQueryClient();
  const [scope] = useState(() => ({ yard: getSelectedYard(), headers: sessionYardHeaders(), listKey: sessionPhotoKey(sessionId) }));
  const [locationId, setLocationId] = useState(initialLocationId);
  const location = locations.find(entry => entry.id === locationId);
  const [name, setName] = useState('');
  const [files, setFiles] = useState<CaptureFile[]>([]);
  const [ready, setReady] = useState<CountPhotoSet | null>(null);
  const [savedPhotos, setSavedPhotos] = useState<Array<{ id: string; label: string }>>([]);
  const [photoLocations, setPhotoLocations] = useState<Record<string, PhotoPinLocation | null>>({});
  const [photoChoice, setPhotoChoice] = useState('');
  const [useDeviceLocation, setUseDeviceLocation] = useState(false);
  const locationReads = useRef(new Map<string, AbortController>());
  const [message, setMessage] = useState('');
  const [blocked, setBlocked] = useState(false);
  const [checkingSave, setCheckingSave] = useState(false);
  const [creatingReservation, setCreatingReservation] = useState(false);
  const reservation = useRef<Reservation | null>(null);
  const attempted = useRef<CountPhotoSetInput | null>(null);
  const run = useRef<AbortController | null>(null);
  const entry = useRef<HTMLElement>(null);
  const personalName = useGetPersonalYardName({ query: { queryKey: getGetPersonalYardNameQueryKey(), enabled: !scope.yard } });
  const yards = useListYardWorkspaces({ query: { queryKey: getListYardWorkspacesQueryKey(), enabled: !!scope.yard } });
  const yardName = scope.yard ? yards.data?.find(yard => yard.id === scope.yard)?.name ?? 'Shared Yard' : personalName.data?.name ?? 'Company Yard';
  const locationName = location?.name ?? 'Primary location';
  const validLocation = !!location || (locationId === null && locations.length === 0);
  const dirty = !!(files.length || name || checkingSave || creatingReservation) && !ready;
  const unavailable = accessLost || readOnly || !validLocation;
  const current = useRef({ unavailable, initialLocationId });
  current.current = { unavailable, initialLocationId };
  const clearPhotoLocations = () => {
    locationReads.current.forEach(controller => controller.abort());
    locationReads.current.clear();
    setPhotoLocations({});
    setPhotoChoice('');
    setUseDeviceLocation(false);
  };

  useEffect(() => {
    clearPhotoLocations();
  }, [unavailable, initialLocationId]);

  useEffect(() => {
    entry.current?.focus({ preventScroll: true });
    entry.current?.scrollIntoView({ block: 'start' });
    return () => {
      run.current?.abort();
      locationReads.current.forEach(controller => controller.abort());
      locationReads.current.clear();
      onDirtyChange(false);
    };
  }, [onDirtyChange]);
  useEffect(() => { onDirtyChange(dirty); }, [dirty, onDirtyChange]);
  useEffect(() => {
    if (!dirty) return;
    const confirmLeave = () => !run.current && window.confirm('Leave and discard unsaved capture changes? A save already received by the server will remain there.');
    const unload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    const path = window.location.href;
    const back = (event: PopStateEvent) => {
      if (window.location.href === path || confirmLeave()) return;
      event.stopImmediatePropagation();
      window.history.pushState(null, '', path);
    };
    const leave = (event: MouseEvent) => {
      const link = (event.target as Element | null)?.closest('a[href]') as HTMLAnchorElement | null;
      if (!link || link.target === '_blank' || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey ||
          link.href === window.location.href || confirmLeave()) return;
      event.preventDefault();
      event.stopPropagation();
    };
    window.addEventListener('beforeunload', unload);
    window.addEventListener('popstate', back, true);
    document.addEventListener('click', leave, true);
    return () => {
      window.removeEventListener('beforeunload', unload);
      window.removeEventListener('popstate', back, true);
      document.removeEventListener('click', leave, true);
    };
  }, [dirty]);

  const patchFile = (id: string, patch: Partial<CaptureFile>) =>
    setFiles(currentFiles => currentFiles.map(photo => photo.id === id ? { ...photo, ...patch } : photo));

  const save = useMutation({
    mutationKey: ['captureCountPhotoSet', sessionId, scope.yard],
    networkMode: 'always',
    retry: false,
    mutationFn: async () => {
      const controller = run.current;
      if (!controller) throw new Error('The capture was closed.');
      const request = (timeout = 15000) => ({
        headers: scope.headers,
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(timeout)]),
        cache: 'no-store' as const,
      });
      const ensureTarget = () => {
        controller.signal.throwIfAborted();
        if (getSelectedYard() !== scope.yard || current.current.unavailable) throw new Error('This capture location is no longer writable.');
      };
      ensureTarget();
      const target = reservation.current ??= { id: crypto.randomUUID(), title: name.trim() || `${locationName.slice(0, 100)} photos`, locationId };
      const confirmed = (set: CountPhotoSet) =>
        set.id === target.id && set.sessionId === sessionId && set.locationId === target.locationId &&
        !!attempted.current?.photos.length && attempted.current.photos.every(photo => set.photos.some(saved => saved.objectPath === photo.objectPath));
      const existing = async () => (await listCountPhotoSets(sessionId, request())).find(set => set.id === target.id);
      const reserveInput: CountPhotoSetInput = { title: target.title, locationId: target.locationId, compositionMode: 'horizontal', photos: [], pins: [] };
      const conflict = () => {
        setBlocked(true);
        throw new Error('This photo set changed on another device or was removed. Your photos are still here. Review the saved sets before starting a new capture.');
      };
      if (attempted.current || creatingReservation || target.revision) {
        const prior = await existing();
        ensureTarget();
        if (prior && confirmed(prior)) return prior;
        if (target.revision && revisionOf(prior) !== target.revision) conflict();
        if (!target.revision && prior) {
          if (prior.locationId !== target.locationId || prior.title !== target.title || prior.compositionMode !== 'horizontal' ||
              prior.photos.length || prior.pins.length || prior.appliedTotals.length) conflict();
          target.revision = revisionOf(prior);
          setCreatingReservation(false);
        }
      }
      if (!target.revision) {
        setCreatingReservation(true);
        const options = request();
        const reserved = await createCountPhotoSet(sessionId, reserveInput, {
          ...options, headers: { ...options.headers, 'Idempotency-Key': target.id },
        });
        ensureTarget();
        if (reserved.id !== target.id || reserved.sessionId !== sessionId || reserved.locationId !== target.locationId ||
            reserved.photos.length || reserved.pins.length || reserved.appliedTotals.length) conflict();
        target.revision = revisionOf(reserved);
        setCreatingReservation(false);
      }

      let failed = false;
      const paths: string[] = [];
      for (const photo of files) {
        ensureTarget();
        if (photo.path) { paths.push(photo.path); continue; }
        patchFile(photo.id, { progress: 0, failed: false });
        try {
          const upload = await requestImageUploadUrl({
            name: photo.file.name, size: photo.file.size, contentType: photoContentType(photo.file)!,
            sessionId, locationId: target.locationId, photoSetId: target.id,
          }, undefined, request());
          ensureTarget();
          await putPhoto(upload.uploadURL, photo.file, progress => patchFile(photo.id, { progress }), controller.signal);
          ensureTarget();
          paths.push(upload.objectPath);
          patchFile(photo.id, { path: upload.objectPath, progress: undefined });
        } catch (error) {
          ensureTarget();
          if (deniedCountAccess(error) || (error instanceof ApiError && error.status === 409)) throw error;
          failed = true;
          patchFile(photo.id, { progress: undefined, failed: true });
        }
      }
      if (failed) throw new Error('Some photos did not upload. Retry the failed photos or remove them. Nothing is ready for review yet.');
      ensureTarget();
      attempted.current = { ...reserveInput, photos: paths.map((objectPath, position) => {
        const x = position * 100 / paths.length;
        const end = (position + 1) * 100 / paths.length;
        return { objectPath, position, x, y: 0, width: end - x, height: 100 };
      }) };
      setCheckingSave(true);
      const options = request(30000);
      try {
        const saved = await updateCountPhotoSet(target.id, attempted.current, {
          ...options, headers: { ...options.headers, ...matchCountRevision(target.revision!) },
        });
        ensureTarget();
        if (confirmed(saved)) return saved;
      } catch (error) {
        ensureTarget();
        if (deniedCountAccess(error)) throw error;
        if (error instanceof ApiError && [400, 422].includes(error.status)) {
          attempted.current = null;
          setCheckingSave(false);
          setFiles(currentFiles => currentFiles.map(photo => ({ ...photo, path: undefined, failed: true })));
          throw new Error('The server could not verify the uploaded photos. Retry or remove them before saving.');
        }
      }
      const latest = await existing();
      ensureTarget();
      if (latest && confirmed(latest)) return latest;
      if (revisionOf(latest) !== target.revision) conflict();
      throw new Error('The save could not be confirmed. Check and retry to verify or finish this same photo set.');
    },
    onSuccess: saved => {
      if (controllerClosed()) return;
      const verified = attempted.current?.photos ?? [];
      setSavedPhotos(files.flatMap((photo, index) =>
        saved.photos.some(savedPhoto => savedPhoto.objectPath === verified[index]?.objectPath)
          ? [{ id: photo.id, label: `Photo ${index + 1}: ${photo.file.name}` }] : []));
      setFiles([]);
      setName('');
      setReady(saved);
      setCheckingSave(false);
      void client.invalidateQueries({ queryKey: scope.listKey, exact: true });
    },
    onError: error => {
      if (controllerClosed()) return;
      if (deniedCountAccess(error)) {
        clearPhotoLocations();
        setMessage('Access to this Yard or capture changed. No new save has been confirmed; your photos are still here.');
        onReloadAccess();
      } else if (countConflict(error)) {
        setBlocked(true);
        setMessage('The capture reservation changed. Your photos are still here; the saved set was not overwritten.');
      } else {
        setMessage(error instanceof ApiError || !(error instanceof Error)
          ? 'The capture could not be saved. Check the session and try again.'
          : error.message);
      }
    },
    onSettled: () => { run.current = null; },
  });
  const controllerClosed = () => !run.current || run.current.signal.aborted;
  const busy = save.isPending;
  const confirmDiscard = () => !dirty || window.confirm('Discard unsaved capture changes? Any photo set already saved on the server will remain.');
  const reset = () => {
    clearPhotoLocations();
    setSavedPhotos([]);
    reservation.current = null;
    attempted.current = null;
    setCheckingSave(false);
    setCreatingReservation(false);
    setFiles([]);
    setName('');
    setReady(null);
    setBlocked(false);
    setMessage('');
  };
  const add = (incoming: FileList | null, label: string, gallery: boolean) => {
    const useDevice = !gallery && useDeviceLocation;
    if (!gallery) setUseDeviceLocation(false);
    if (!incoming || run.current || unavailable || ready || checkingSave || blocked) return;
    const next: CaptureFile[] = [];
    const rejected: string[] = [];
    for (const file of Array.from(incoming)) {
      if (!photoContentType(file)) { rejected.push(`${file.name}: choose JPG, PNG, or WebP up to 10 MB.`); continue; }
      if (files.length + next.length === maxSetPhotos) { rejected.push(`One set can hold up to ${maxSetPhotos} photos.`); break; }
      next.push({ id: crypto.randomUUID(), file, label });
    }
    setFiles(previous => [...previous, ...next]);
    setMessage(rejected.join(' '));
    for (const photo of gallery ? next : useDevice ? next.slice(0, 1) : []) {
      const controller = new AbortController();
      locationReads.current.set(photo.id, controller);
      setPhotoLocations(previous => ({ ...previous, [photo.id]: null }));
      const read = gallery ? readGalleryLocation(photo.file, controller.signal) : readCaptureLocation(navigator.geolocation, controller.signal);
      void read.then(point => {
        if (locationReads.current.get(photo.id) !== controller || controller.signal.aborted) return;
        locationReads.current.delete(photo.id);
        if (current.current.unavailable || current.current.initialLocationId !== initialLocationId || getSelectedYard() !== scope.yard) return;
        setPhotoLocations(previous => {
          if (point) return { ...previous, [photo.id]: { point, source: gallery ? 'embedded' : 'device' } };
          const remaining = { ...previous }; delete remaining[photo.id]; return remaining;
        });
      });
    }
  };
  const fileActionsDisabled = busy || unavailable || !!ready || checkingSave || blocked;
  const suggestedPhotos = savedPhotos.filter(photo => photoLocations[photo.id]);
  const chosenPhoto = suggestedPhotos.find(photo => photo.id === photoChoice);

  return <section ref={entry} tabIndex={-1} aria-labelledby="capture-heading" className="mb-5 scroll-mt-36 space-y-4 rounded-xl border border-[#d8d5ca] bg-[#fbfaf6] p-4 sm:p-5" data-testid="panel-count-photo-capture">
    <header className="flex flex-wrap items-start justify-between gap-2">
      <div><h2 id="capture-heading" className="brand text-xl font-bold">Capture count photos</h2>
        {!accessLost && <p className="mt-1 text-sm text-[#59655e]" data-testid="text-capture-scope">{yardName} · {title} · {locationName}</p>}
      </div>
      <Button type="button" variant="outline" disabled={busy} onClick={() => { if (!run.current && confirmDiscard()) onClose(); }} data-testid="button-close-photo-capture">Close capture</Button>
    </header>
    {accessLost ? <div role="alert">This Yard is unavailable. Unsaved photos are kept here until you leave. <Button type="button" variant="outline" onClick={onReloadAccess} data-testid="button-reload-capture-access">Check access</Button></div> : <>
      <label className="block text-sm font-semibold">Area or shelf
        <select className="form-field min-h-11" value={locationId ?? ''} disabled={busy || readOnly} onChange={event => {
          if (run.current || !confirmDiscard()) return;
          reset();
          setLocationId(event.target.value || null);
        }} data-testid="select-capture-location">
          {!locations.length && <option value="">Primary location</option>}
          {!validLocation && !!locations.length && <option value={locationId ?? ''} disabled>Location no longer available</option>}
          {locations.map(option => <option value={option.id ?? ''} key={option.id ?? 'legacy'}>{option.name}{option.shelfId ? ' (shelf)' : ''}</option>)}
        </select>
      </label>
      {readOnly && <p role="status">This count is complete and read-only. Unsaved photos have not been added.</p>}
      {ready ? <div role="status" className="rounded-lg border border-[#c9d8c8] bg-[#edf4ea] p-4" data-testid="status-capture-ready">
        <p className="font-bold">Ready for review</p><p className="mb-3 text-sm">{ready.title} · {ready.photos.length} saved {ready.photos.length === 1 ? 'photo' : 'photos'}. Counts are unchanged.</p>
        <div className="flex flex-wrap gap-2"><Button type="button" onClick={() => onReview(ready)} data-testid="button-open-captured-set">Open saved set</Button>
          <Button type="button" variant="outline" disabled={readOnly} onClick={reset} data-testid="button-start-another-capture">Capture another set</Button>
          {!unavailable && <Button type="button" variant="outline" onClick={() => onOpenMap()} data-testid="button-open-manual-photo-map">Place a pin manually</Button>}</div>
        {!unavailable && <div className="mt-3 space-y-2">
          {!!suggestedPhotos.length && <>
            <label className="block text-sm font-semibold">Photo for a suggested map pin
              <select className="form-field min-h-11" value={photoChoice} onChange={event => setPhotoChoice(event.target.value)} data-testid="select-photo-pin-source">
                <option value="">Choose a photo</option>
                {suggestedPhotos.map(photo => <option key={photo.id} value={photo.id}>{photo.label}</option>)}
              </select>
            </label>
            {chosenPhoto && <p className="text-xs">{photoLocationSource(photoLocations[chosenPhoto.id]!.source)}. The photo may show a pile away from the phone.</p>}
            <p className="text-xs">Google receives viewport information when the satellite map opens. No pin is shared until you confirm it.</p>
            <Button type="button" variant="outline" disabled={!chosenPhoto} data-testid="button-open-photo-pin-draft" onClick={() => {
              const suggestion = chosenPhoto && photoLocations[chosenPhoto.id];
              if (!chosenPhoto || !suggestion || getSelectedYard() !== scope.yard || ready.locationId !== locationId) return;
              onOpenMap({ ...suggestion, photoId: chosenPhoto.id, photoLabel: chosenPhoto.label, yard: scope.yard, sessionId, locationId: ready.locationId });
            }}>Review suggested satellite pin</Button>
          </>}
          {savedPhotos.some(photo => photoLocations[photo.id] === null) && <p className="text-sm">Checking photo location. You can place a pin manually without waiting.</p>}
          {!suggestedPhotos.length && !savedPhotos.some(photo => photoLocations[photo.id] === null) && <p className="text-sm">No usable photo location. You can still place a pin manually.</p>}
        </div>}
      </div> : <>
        <label className="block text-sm font-semibold">Photo set name <span className="font-normal text-[#69736d]">(optional)</span>
          <input value={name} maxLength={120} placeholder={`${locationName} photos`} disabled={fileActionsDisabled || !!reservation.current} onChange={event => setName(event.target.value)} className="form-field min-h-11" data-testid="input-capture-set-name"/>
        </label>
        <p className="text-sm text-[#59655e]">Start with a wide shot, then get close enough to read labels and see individual pieces. Save the set for a teammate to review.</p>
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" checked={useDeviceLocation} disabled={fileActionsDisabled || files.length >= maxSetPhotos}
            onChange={event => setUseDeviceLocation(event.target.checked)} data-testid="input-allow-capture-location"/>
          Use approximate device location for the next camera photo
        </label>
        <p className="text-xs text-[#59655e]">If you opt in, one reading is requested after the camera picker returns, not at the shutter. “Choose photos” checks for embedded GPS on this device; original uploads may retain that metadata.</p>
        <div className="grid gap-2 sm:grid-cols-3">
          {[['wide', 'Take wide shot'], ['detail', 'Take close-up'], ['gallery', 'Choose photos']].map(([kind, label]) =>
            <label key={kind} className="relative flex min-h-12 items-center justify-center gap-2 rounded-md border border-[#cdd5c9] px-3 text-sm font-bold text-[#315e45] focus-within:ring-2 focus-within:ring-[#315e45] has-[:disabled]:opacity-50">
              {kind === 'gallery' ? <ImagePlus size={17}/> : <Camera size={17}/>} {label}
              <input type="file" accept={acceptedPhotoTypes.join(',')} capture={kind === 'gallery' ? undefined : 'environment'} multiple={kind === 'gallery'}
                 disabled={fileActionsDisabled || files.length >= maxSetPhotos} onChange={event => { add(event.target.files, kind === 'wide' ? 'Wide shot' : kind === 'detail' ? 'Close-up' : 'Gallery', kind === 'gallery'); event.target.value = ''; }}
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed" data-testid={`input-capture-${kind}`}/>
            </label>)}
        </div>
        <p className="text-xs text-[#69736d]">JPG, PNG or WebP · 10 MB each · {files.length}/{maxSetPhotos} photos</p>
        {!!files.length && <ol className="space-y-2" aria-label="Photos in this capture">
          {files.map((photo, index) => <li key={photo.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-[#e4e1d8] p-2" data-testid={`row-capture-photo-${index}`}>
            <CaptureThumbnail file={photo.file}/>
            <div className="min-w-0 flex-1 break-all text-sm"><p className="font-semibold">{photo.label}: {photo.file.name}</p>
              <p className="text-xs" role="status">{photo.failed ? 'Failed — retry or remove' : photo.path ? 'Uploaded — not yet saved' : photo.progress !== undefined ? `Uploading ${photo.progress}%` : 'Waiting to upload'}</p>
            </div>
            <Button type="button" variant="outline" disabled={fileActionsDisabled} onClick={() => {
              locationReads.current.get(photo.id)?.abort();
              locationReads.current.delete(photo.id);
              setPhotoLocations(previous => { const remaining = { ...previous }; delete remaining[photo.id]; return remaining; });
              setFiles(previous => previous.filter(value => value.id !== photo.id));
            }} aria-label={`Remove ${photo.file.name}`} data-testid={`button-remove-capture-photo-${index}`}>Remove</Button>
          </li>)}
        </ol>}
        {message && <p role="alert" className="rounded-md bg-[#fbf1ed] p-3 text-sm text-[#753d32]" data-testid="text-capture-error">{message}</p>}
        {busy && <p role="status" data-testid="status-capture-saving">{checkingSave ? 'Verifying and saving this set…' : 'Preparing and transferring photos…'}</p>}
        <Button type="button" disabled={busy || unavailable || blocked || !files.length} onClick={() => {
          if (run.current) return;
          run.current = new AbortController();
          setMessage('');
          save.mutate();
        }} data-testid="button-save-capture">{busy ? 'Saving…' : checkingSave ? 'Check and retry save' : files.some(photo => photo.failed) ? 'Retry and save photo set' : 'Save for review'}</Button>
      </>}
    </>}
  </section>;
}
