import { useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from "react";
import {
  getGetCountSessionForAccountQueryKey,
  getGetYardSummaryQueryKey,
  getListCountSessionsQueryKey,
  useApplyCountPhotoSet,
  useCreateCountPhotoSet,
  useDeleteCountPhotoSet,
  listCountPhotoSets,
  useListCountPhotoSets,
  useRequestImageUploadUrl,
  useUpdateCountPhotoSet,
  type CatalogItem,
  type CountLocation,
  type CountPhotoPin,
  type CountPhotoPlacement,
  type CountLine,
  type CountPhotoReview,
  type CountPhotoSet,
  type CountPhotoSetInput,
  beginProcess,
} from "@workspace/api-client-react";
import { countConflict, countRefreshSignal, deniedCountAccess, matchCountRevision, revisionOf, sessionPhotoKey, sessionYardHeaders, sharedRefresh } from '@/lib/shared-count';
import { maxSetPhotos, photoContentType, putPhoto } from '@/lib/physical-photo-upload';
import { CountPhotoDetail } from '@/components/CountPhotoDetail';
import { CopyPhotoReviewLink } from '@/components/CopyPhotoReviewLink';
import { hasSavedReviewContent } from '@/lib/photo-review-link';
import { useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Check,
  CheckCircle2,
  ChevronDown,
  ImagePlus,
  LoaderCircle,
  MoveDiagonal,
  Move,
  Plus,
  RotateCcw,
  Save,
  Trash2,
  Upload,
  X,
} from "lucide-react";

import { invalidateForProcess, processAccepted, processFailure, useProcessControl } from "@/lib/process-debug";

export type PhotoPileCounterProps = {
  sessionId: string;
  locationId: string | null;
  locationName: string;
  locations: CountLocation[];
  initialSetId?: string;
  onOpenSet: (set: CountPhotoSet) => void;
  items: CatalogItem[];
  readOnly: boolean;
  accessLost: boolean;
  imageUrl: (path: string) => string;
  onBeforeApply?: () => boolean;
  onApplyPendingChange?: (pending: boolean) => void;
  savedLines: CountLine[];
  locationKind: string;
  onDirtyChange?: (dirty: boolean) => void;
};

type Composition = "horizontal" | "vertical" | "manual";
type UploadStatus = { state: "uploading" | "failed"; progress: number; message?: string; file: File };
type Draft = { title: string; compositionMode: Composition; photos: CountPhotoPlacement[]; pins: CountPhotoPin[] };

const rounded = (n: number) => Math.round(n * 100) / 100;
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
const placementDefaults = (position: number, mode: Composition, count: number): Pick<CountPhotoPlacement, "x" | "y" | "width" | "height"> => {
  if (mode === "horizontal") return { x: position * 100 / count, y: 0, width: 100 / count, height: 100 };
  if (mode === "vertical") return { x: 0, y: position * 100 / count, width: 100, height: 100 / count };
  return { x: 4 + (position % 4) * 4, y: 4 + (position % 4) * 4, width: 62, height: 62 };
};

function pinTotals(pins: CountPhotoPin[]) {
  return pins.reduce<Record<string, number>>((totals, pin) => {
    if (pin.itemId) totals[pin.itemId] = (totals[pin.itemId] ?? 0) + pin.quantity;
    return totals;
  }, {});
}

function describeItem(item?: CatalogItem) {
  return item ? `${item.sku} · ${item.vendor}` : "Unmapped item";
}

export function PhotoPileCounter({
  sessionId,
  locationId,
  locationName,
  locations,
  initialSetId,
  onOpenSet,
  items,
  readOnly,
  accessLost,
  imageUrl,
  onBeforeApply,
  onApplyPendingChange,
  savedLines,
  locationKind,
  onDirtyChange,
}: PhotoPileCounterProps) {
  const queryClient = useQueryClient();
  const listKey = sessionPhotoKey(sessionId);
  const yardHeaders = sessionYardHeaders();
  const setsQuery = useListCountPhotoSets(sessionId, { query: {
    ...sharedRefresh(!!yardHeaders['x-workspace-id']), queryKey: listKey, enabled: !accessLost,
    queryFn: ({ signal }) => listCountPhotoSets(sessionId, { headers: yardHeaders, signal: countRefreshSignal(signal), cache: 'no-store' }),
  } });
  const [baseline, setBaseline] = useState('absent');
  const [blockedByConflict, setBlockedByConflict] = useState(false);
  const [refreshingConflict, setRefreshingConflict] = useState(false);
  const [reviewed, setReviewed] = useState<string | null>(null);
  const request = { headers: { ...yardHeaders, ...matchCountRevision(baseline) } };
  const mutation = { networkMode: 'always' as const };
  const createSet = useCreateCountPhotoSet({ request, mutation });
  const updateSet = useUpdateCountPhotoSet({ request, mutation });
  const deleteSet = useDeleteCountPhotoSet({ request, mutation });
  const applySet = useApplyCountPhotoSet({ request, mutation });
  const requestUpload = useRequestImageUploadUrl({ request: { headers: yardHeaders }, mutation });
  const locationSets = useMemo(
    () => (setsQuery.data ?? []).filter(set => set.locationId === locationId),
    [setsQuery.data, locationId],
  );
  const [activeId, setActiveId] = useState(initialSetId ?? "");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [dirty, setDirty] = useState(false);
  const selectedSet = locationSets.find(set => set.id === activeId);
  const missingRequestedSet = !!initialSetId && activeId === initialSetId && !selectedSet;
  const activeSet = selectedSet ?? ((dirty || blockedByConflict || missingRequestedSet) && activeId ? undefined : locationSets[0]);
  const remoteRevision = revisionOf(activeSet);
  const photoConflict = blockedByConflict || (dirty && baseline !== remoteRevision);

  const [uploadStates, setUploadStates] = useState<Record<string, UploadStatus>>({});
  const [status, setStatus] = useState<{ kind: "success" | "error" | "info"; message: string } | null>(null);
  const [newSetTitle, setNewSetTitle] = useState("");
  useEffect(() => { onDirtyChange?.(dirty || !!newSetTitle); }, [dirty, newSetTitle, onDirtyChange]);
  const [showNewSetForm, setShowNewSetForm] = useState(false);
  const [creating, setCreating] = useState(false);
  const [placingPin, setPlacingPin] = useState(false);
  const [selectedPin, setSelectedPin] = useState<string | null>(null);
  const [reviewOpen, setReviewOpen] = useState(true);
  const [detailIndex, setDetailIndex] = useState<number | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const initializedId = useRef("");
  const uploadTarget = useRef(new AbortController());
  const uploadKeys = useRef(new Set<string>());
  const stopDraftUploads = () => {
    uploadTarget.current.abort();
    uploadTarget.current = new AbortController();
    uploadKeys.current.clear();
  };
  useEffect(() => () => {
    uploadTarget.current.abort();
    uploadTarget.current = new AbortController();
    uploadKeys.current.clear();
  }, []);
  const draftRevision = useRef(0);
  const pinDrag = useRef<{ id: string; pointerId: number } | null>(null);
  const photoDrag = useRef<{ position: number; pointerId: number; startX: number; startY: number; x: number; y: number } | null>(null);
  const resizeDrag = useRef<{ position: number; pointerId: number; startX: number; startY: number; width: number; height: number } | null>(null);

  useEffect(() => {
    const nextId = activeSet?.id ?? "";
    if ((dirty || blockedByConflict) && activeId === initializedId.current) return;
    if (initializedId.current === nextId && baseline === remoteRevision) return;
    initializedId.current = nextId;
    draftRevision.current += 1;
    setBaseline(remoteRevision);
    setReviewed(null);
    if (!activeSet) {
      if (!missingRequestedSet) setActiveId("");
      setDraft(null);
      setDirty(false);
      setSelectedPin(null);
      return;
    }
    setActiveId(activeSet.id);
    setDraft({
      title: activeSet.title,
      compositionMode: activeSet.compositionMode,
      photos: activeSet.photos.map(photo => ({ ...photo })),
      pins: activeSet.pins.map(pin => ({ ...pin })),
    });
    setDirty(false);
    setSelectedPin(null);
    setPlacingPin(false);
    setStatus(null);
  }, [activeSet, activeId, baseline, blockedByConflict, dirty, missingRequestedSet, remoteRevision]);

  const changed = (patch: Partial<Draft>) => {
    if (!draft || readOnly) return;
    draftRevision.current += 1;
    setDraft(current => current ? { ...current, ...patch } : current);
    setDirty(true);
    setReviewed(null);
    setStatus(null);
  };

  const switchSet = (id: string) => {
    if (applySet.isPending || creating || deleteSet.isPending) return;
    if (id === activeSet?.id) return;
    if (dirty && !window.confirm("Discard unsaved photo-set edits and switch sets?")) return;
    stopDraftUploads();
    setUploadStates({});
    setDetailIndex(null);
    setBlockedByConflict(false);
    setDirty(false);
    setActiveId(id);
  };

  const createNewSet = () => {
    const trace = beginProcess('photo-set-create');
    trace('start');
    if (readOnly || creating) { trace('blocked', readOnly ? 'permission' : 'pending'); return; }
    const title = newSetTitle.trim();
    if (!title) {
      trace('blocked', 'validation');
      setStatus({ kind: "error", message: "Enter a name for this photo set." });
      return;
    }
    if (title.length > 120) {
      trace('blocked', 'validation');
      setStatus({ kind: "error", message: "Set names must be 120 characters or fewer." });
      return;
    }
    if (dirty && !window.confirm("Discard unsaved edits and create a separate photo set?")) { trace('cancelled', 'cancelled'); return; }
    trace('validated');
    setCreating(true);
    const input: CountPhotoSetInput = { locationId, title, compositionMode: "horizontal", photos: [], pins: [] };
    createSet.mutate({ sessionId, data: input }, {
      onSuccess: saved => {
        processAccepted(trace, saved);
        stopDraftUploads();
        setUploadStates({});
        queryClient.setQueryData<CountPhotoSet[]>(listKey, current => [...(current ?? []).filter(set => set.id !== saved.id), saved]);
        void invalidateForProcess(trace, queryClient, listKey);
        setBlockedByConflict(false);
        setBaseline(revisionOf(saved));
        setReviewed(null);
        initializedId.current = saved.id;
        draftRevision.current += 1;
        setActiveId(saved.id);
        setDraft({ title: saved.title, compositionMode: saved.compositionMode, photos: [...saved.photos], pins: [...saved.pins] });
        setDirty(false);
        setNewSetTitle("");
        setShowNewSetForm(false);
        setStatus({ kind: "success", message: "Photo set created and saved." });
        setCreating(false);
        trace('ui-updated');
      },
      onError: error => {
        processFailure(trace, error);
        setStatus({ kind: "error", message: "Could not create this photo set. Try again." });
        setCreating(false);
      },
    });
  };

  const handleConflict = async () => {
    setBlockedByConflict(true);
    setRefreshingConflict(true);
    setReviewed(null);
    const refreshed = await setsQuery.refetch();
    setRefreshingConflict(refreshed.isError);
    void queryClient.invalidateQueries({ queryKey: getGetCountSessionForAccountQueryKey(sessionId) });
  };

  const save = () => {
    const trace = beginProcess('photo-set-save');
    trace('start');
    if (!activeSet || !draft || readOnly || photoConflict || baseline !== remoteRevision || updateSet.isPending) {
      trace('blocked', readOnly ? 'permission' : photoConflict || baseline !== remoteRevision ? 'conflict' : updateSet.isPending ? 'pending' : 'not-ready'); return;
    }
    if (!draft.title.trim()) {
      trace('blocked', 'validation');
      setStatus({ kind: "error", message: "Give this photo set a name before saving." });
      return;
    }
    if (draft.pins.some(pin => !pin.label.trim() || !pin.itemId || !Number.isInteger(pin.quantity) || pin.quantity < 0)) {
      trace('blocked', 'validation');
      setStatus({ kind: "error", message: "Each pin needs a label, whole-number quantity, and catalog item mapping." });
      return;
    }
    const input: CountPhotoSetInput = {
      locationId,
      title: draft.title.trim(),
      compositionMode: draft.compositionMode,
      photos: draft.photos.map((photo, position) => ({ ...photo, position })),
      pins: draft.pins.map(pin => ({ ...pin, label: pin.label.trim() })),
    };
    const savedSetId = activeSet.id;
    const savedRevision = draftRevision.current;
    trace('validated');
    updateSet.mutate({ photoSetId: savedSetId, data: input }, {
      onSuccess: async saved => {
        processAccepted(trace, saved);
        await queryClient.cancelQueries({ queryKey: listKey, exact: true });
        queryClient.setQueryData<CountPhotoSet[]>(listKey, current => current?.map(set => set.id === saved.id && revisionOf(set) === baseline ? saved : set));
        // Cache the originating set, but never replace another editor or edits
        // made after this request began.
        void invalidateForProcess(trace, queryClient, listKey);
        if (initializedId.current !== savedSetId) { trace('cancelled', 'cancelled'); return; }
        setBaseline(revisionOf(saved));
        setReviewed(null);
        if (draftRevision.current !== savedRevision) {
          trace('draft-updated', 'draft');
          setStatus({ kind: "info", message: "Earlier edits saved. Your newer changes are still unsaved." });
          return;
        }
        setDraft({ title: saved.title, compositionMode: saved.compositionMode, photos: saved.photos.map(photo => ({ ...photo })), pins: saved.pins.map(pin => ({ ...pin })) });
        setDirty(false);
        setStatus({ kind: "success", message: "All photo, pin, and mapping changes are saved." });
        trace('ui-updated');
        void invalidateForProcess(trace, queryClient, listKey);
      },
      onError: error => {
        processFailure(trace, error);
        if (initializedId.current === savedSetId && (countConflict(error) || deniedCountAccess(error))) void handleConflict();
        if (initializedId.current === savedSetId) setStatus({ kind: "error", message: "Save failed. Your edits are still here; retry when connected." });
      },
    });
  };

  const deleteActiveSet = () => {
    if (!activeSet || readOnly || photoConflict || baseline !== remoteRevision || !window.confirm(`Delete “${activeSet.title}” and its pins?`)) return;
    deleteSet.mutate({ photoSetId: activeSet.id }, {
      onSuccess: async () => {
        await queryClient.cancelQueries({ queryKey: listKey, exact: true });
        queryClient.setQueryData<CountPhotoSet[]>(listKey, current => (current ?? []).filter(set => set.id !== activeSet.id));
        if (initializedId.current === activeSet.id) {
          stopDraftUploads();
          setUploadStates({});
          setDirty(false);
          setBlockedByConflict(false);
          setActiveId("");
          setStatus({ kind: "success", message: "Photo set deleted." });
        }
        void queryClient.invalidateQueries({ queryKey: listKey });
      },
      onError: error => {
        if (countConflict(error) || deniedCountAccess(error)) void handleConflict();
        setStatus({ kind: "error", message: "Could not delete this photo set. Review the saved version before trying again." });
      },
    });
  };

  const uploadOne = async (file: File, key: string, signal = uploadTarget.current.signal, retry = false) => {
    const stillCurrent = () => !signal.aborted && uploadKeys.current.has(key);
    const contentType = photoContentType(file);
    const trace = beginProcess('photo-transfer');
    trace(retry ? 'retry' : 'start');
    if (!activeSet || !contentType || !stillCurrent()) {
      if (!stillCurrent()) trace('cancelled', 'cancelled');
      else trace('blocked', contentType ? 'not-ready' : 'validation');
      return;
    }
    let transferring = false;
    setUploadStates(current => ({ ...current, [key]: { state: "uploading", progress: 0, file } }));
    try {
      const result = await requestUpload.mutateAsync({
          data: {
            name: file.name,
            size: file.size,
            contentType,
            sessionId,
            locationId,
            photoSetId: activeSet.id,
          },
      });
      processAccepted(trace, result);
      if (!stillCurrent()) { trace('cancelled', 'cancelled'); return; }
      transferring = true;
      trace('transfer-start');
      await putPhoto(result.uploadURL, file, progress => {
        setUploadStates(current => current[key] ? { ...current, [key]: { ...current[key], progress } } : current);
      }, signal);
      if (!stillCurrent()) { trace('cancelled', 'cancelled'); return; }
      uploadKeys.current.delete(key);
      draftRevision.current += 1;
      setDraft(current => {
        if (!current) return current;
        const photo = current.photos.find(entry => entry.objectPath === key);
        if (!photo) return current;
        return { ...current, photos: current.photos.map(entry => entry.objectPath === key ? { ...entry, objectPath: result.objectPath } : entry) };
      });
      setUploadStates(current => {
        const next = { ...current };
        delete next[key];
        return next;
      });
      setDirty(true);
      setStatus({ kind: "info", message: "Upload complete. Save the set to preserve this photo." });
      trace('draft-updated', 'draft');
    } catch (error) {
      if (!stillCurrent()) { trace('cancelled', 'cancelled'); return; }
      if (transferring) trace('failed', 'storage'); else processFailure(trace, error);
      setUploadStates(current => ({ ...current, [key]: { state: "failed", progress: 0, file, message: "Upload failed. Retry or remove this photo." } }));
      setStatus({ kind: "error", message: `${file.name} did not upload. Retry or remove it.` });
    }
  };

  const addFiles = (files: FileList | null) => {
    if (!files || !draft || !activeSet || readOnly) return;
    const nextPhotos = [...draft.photos];
    const nextUploads: Array<{ file: File; key: string }> = [];
    let invalid = false;
    for (const file of Array.from(files)) {
      if (!photoContentType(file)) {
        invalid = true;
        setStatus({ kind: "error", message: `${file.name}: choose JPG, PNG, or WEBP up to 10 MB.` });
        continue;
      }
      if (nextPhotos.length >= maxSetPhotos) {
        invalid = true;
        setStatus({ kind: "error", message: "A photo set can contain up to 12 photos." });
        break;
      }
      const key = `pending:${crypto.randomUUID()}`;
      uploadKeys.current.add(key);
      const defaults = placementDefaults(nextPhotos.length, draft.compositionMode, nextPhotos.length + 1);
      nextPhotos.push({ objectPath: key, position: nextPhotos.length, ...defaults });
      nextUploads.push({ file, key });
    }
    if (invalid) beginProcess('photo-transfer')('blocked', 'validation');
    if (nextUploads.length) {
      changed({
        photos: nextPhotos.map((photo, index) => ({
          ...photo,
          position: index,
          ...(draft.compositionMode === "manual" ? {} : placementDefaults(index, draft.compositionMode, nextPhotos.length)),
        })),
      });
      const signal = uploadTarget.current.signal;
      void (async () => {
        for (const { file, key } of nextUploads) await uploadOne(file, key, signal);
      })();
    }
    if (fileInput.current) fileInput.current.value = "";
  };

  const removePhoto = (objectPath: string) => {
    if (!draft || readOnly) return;
    if (objectPath.startsWith("pending:")) {
      uploadKeys.current.delete(objectPath);
      setUploadStates(current => {
        const next = { ...current };
        delete next[objectPath];
        return next;
      });
    }
    const remaining = draft.photos.filter(photo => photo.objectPath !== objectPath);
    changed({
      photos: remaining.map((photo, position) => ({
        ...photo,
        position,
        ...(draft.compositionMode === "manual" ? {} : placementDefaults(position, draft.compositionMode, remaining.length)),
      })),
    });
  };

  const reorderPhoto = (position: number, offset: -1 | 1) => {
    if (!draft) return;
    const to = position + offset;
    if (to < 0 || to >= draft.photos.length) return;
    const photos = [...draft.photos];
    [photos[position], photos[to]] = [photos[to], photos[position]];
    const count = photos.length;
    changed({ photos: photos.map((photo, index) => ({
      ...photo,
      position: index,
      ...(draft.compositionMode === "manual" ? {} : placementDefaults(index, draft.compositionMode, count)),
    })) });
  };

  const changeMode = (mode: Composition) => {
    if (!draft) return;
    const photos = mode === "manual"
      ? draft.photos.map((photo, index) => ({ ...photo, position: index }))
      : draft.photos.map((photo, index) => ({ ...photo, position: index, ...placementDefaults(index, mode, draft.photos.length) }));
    changed({ compositionMode: mode, photos });
  };

  const addPinAt = (x: number, y: number) => {
    if (!draft || readOnly || draft.pins.length >= 300) return;
    const id = crypto.randomUUID();
    const pin: CountPhotoPin = { id, x: rounded(clamp(x, 0, 100)), y: rounded(clamp(y, 0, 100)), label: "", quantity: 0, itemId: "" };
    changed({ pins: [...draft.pins, pin] });
    setSelectedPin(id);
    setPlacingPin(false);
  };

  const updatePin = (id: string, patch: Partial<CountPhotoPin>) => {
    if (!draft) return;
    changed({ pins: draft.pins.map(pin => pin.id === id ? { ...pin, ...patch } : pin) });
  };

  const pointerPercent = (event: ReactPointerEvent<HTMLDivElement> | ReactMouseEvent<HTMLDivElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    return {
      x: clamp((event.clientX - bounds.left) / bounds.width * 100, 0, 100),
      y: clamp((event.clientY - bounds.top) / bounds.height * 100, 0, 100),
    };
  };

  const movePinByKeys = (id: string, dx: number, dy: number) => {
    const pin = draft?.pins.find(entry => entry.id === id);
    if (pin) updatePin(id, { x: rounded(clamp(pin.x + dx, 0, 100)), y: rounded(clamp(pin.y + dy, 0, 100)) });
  };

  const destinationKind = locationKind === 'overstock' ? 'overstockSingles' : locationKind === 'damaged' ? 'damagedSingles' : 'primarySingles';
  const reviewedRows = useMemo(() => {
    if (!activeSet) return [];
    const lines = new Map(savedLines.filter(line => line.locationId === locationId).map(line => [line.itemId, line]));
    const pending = pinTotals(activeSet.pins);
    const applied = new Map(activeSet.appliedTotals.map(total => [total.itemId, total.quantity]));
    return [...new Set([...Object.keys(pending), ...applied.keys()])].sort().flatMap(itemId => {
      const item = items.find(candidate => candidate.id === itemId);
      if (!item) return [];
      const line = lines.get(itemId);
      return [{ itemId, revision: revisionOf(line), unitLength: line?.unitLengthSnapshot ?? item.unitLength,
        counts: (['primarySingles', 'overstockSingles', 'damagedSingles'] as const).map(kind => {
          const saved = line?.[kind] ?? 0;
          return { kind, saved, proposed: saved + (kind === destinationKind ? pending[itemId] ?? 0 : 0) -
            (kind === activeSet.appliedCountKind ? applied.get(itemId) ?? 0 : 0) };
        }) }];
    });
  }, [activeSet, items, locationId, savedLines, destinationKind]);
  const applySignature = JSON.stringify([activeId, remoteRevision, destinationKind, reviewedRows]);
  const applyReviewedTotals = () => {
    const trace = beginProcess('photo-apply');
    trace('start');
    if (!activeSet || !draft || readOnly || dirty || photoConflict || baseline !== remoteRevision || applySet.isPending || draft.pins.some(pin => !pin.label.trim() || !pin.itemId)) {
      trace('blocked', readOnly ? 'permission' : photoConflict || baseline !== remoteRevision ? 'conflict' : applySet.isPending ? 'pending' : dirty ? 'draft' : 'validation'); return;
    }
    if (onBeforeApply && !onBeforeApply()) {
      trace('blocked', 'draft');
      setStatus({ kind: "error", message: "Save or remove unsaved count-entry edits before applying photo totals." });
      return;
    }
    if (reviewed !== applySignature) { trace('blocked', 'validation'); return; }
    trace('validated');
    const data: CountPhotoReview = { lines: reviewedRows.map(({ itemId, revision, unitLength }) => ({ itemId, revision, unitLength })) };
    setReviewed(null);
    onApplyPendingChange?.(true);
    applySet.mutate({ photoSetId: activeSet.id, data }, {
      onSuccess: async result => {
        processAccepted(trace, result);
        await queryClient.cancelQueries({ queryKey: listKey, exact: true });
        queryClient.setQueryData<CountPhotoSet[]>(listKey, current => current?.map(set => set.id === result.photoSet.id && revisionOf(set) === baseline ? result.photoSet : set));
        await invalidateForProcess(trace, queryClient, listKey, getGetCountSessionForAccountQueryKey(sessionId),
          getListCountSessionsQueryKey(), getGetYardSummaryQueryKey());
        onApplyPendingChange?.(false);
        setStatus({ kind: "success", message: `Applied ${result.appliedTotals.length} grouped catalog total${result.appliedTotals.length === 1 ? "" : "s"} to this count.` });
        trace('ui-updated');
      },
      onError: error => {
        processFailure(trace, error);
        onApplyPendingChange?.(false);
        void setsQuery.refetch();
        void queryClient.invalidateQueries({ queryKey: getGetCountSessionForAccountQueryKey(sessionId) });
        setStatus({ kind: "error", message: "Could not apply totals. Review the latest saved set and count inputs before applying again." });
      },
    });
  };

  const totals = useMemo(() => pinTotals(draft?.pins ?? []), [draft?.pins]);
  const appliedTotals = activeSet?.appliedTotals ?? [];
  const savedTotals = useMemo(() => new Map(appliedTotals.map(total => [total.itemId, total.quantity])), [appliedTotals]);
  const hasAppliedCounts = appliedTotals.some(total => total.quantity > 0);
  const incompletePins = draft?.pins.filter(pin => !pin.label.trim() || !pin.itemId) ?? [];
  const hasPendingUploads = Object.values(uploadStates).some(upload => upload.state === "uploading");
  const pendingCount = draft?.photos.filter(photo => photo.objectPath.startsWith("pending:")).length ?? 0;
  useProcessControl('photo-set-create', !setsQuery.isLoading && (!setsQuery.isError || !!setsQuery.data) && (!draft || showNewSetForm),
    readOnly ? 'permission' : creating ? 'pending' : !newSetTitle.trim() ? 'validation' : undefined);
  useProcessControl('photo-set-save', !!draft, readOnly ? 'permission' : photoConflict ? 'conflict' :
    updateSet.isPending ? 'pending' : pendingCount ? 'storage' : !dirty ? 'unchanged' : undefined);
  useProcessControl('photo-apply', !!draft && reviewOpen, readOnly ? 'permission' : photoConflict ? 'conflict' :
    applySet.isPending ? 'pending' : dirty ? 'draft' : hasPendingUploads ? 'storage' :
    reviewed !== applySignature || incompletePins.length || (!draft?.pins.length && !hasAppliedCounts) ? 'validation' : undefined);

  if (setsQuery.isLoading) {
    return <section className="overflow-hidden rounded-xl border border-[#dedbd1] bg-[#fbfaf6] p-5" aria-label="Loading photo pile counter" data-testid="photo-pile-loading">
      <div className="h-5 w-52 animate-pulse rounded bg-[#e7e8df]" />
      <div className="mt-4 h-48 animate-pulse rounded-lg bg-[#efeee8]" />
      <div className="mt-4 h-4 w-72 animate-pulse rounded bg-[#e7e8df]" />
    </section>;
  }

  if (accessLost || deniedCountAccess(setsQuery.error) || (setsQuery.isError && !setsQuery.data)) {
    return <section className="rounded-xl border border-[#e6c9bf] bg-[#fbf3ef] p-5" data-testid="photo-pile-query-error">
      <div className="flex items-start gap-3"><AlertTriangle className="mt-0.5 text-[#9a493b]" size={19} aria-hidden="true" /><div>
        <h2 className="brand font-bold text-[#753d32]">Photo sets are unavailable</h2>
        <p className="mt-1 text-sm text-[#74564f]">{dirty ? 'Your unsaved edits are still here. Access must be restored before you can view or save them.' : 'Your saved count photos have not been changed.'}</p>
        {!accessLost && <button type="button" onClick={() => void setsQuery.refetch()} className="mt-3 inline-flex min-h-10 items-center gap-2 rounded-md bg-[#315e45] px-3 text-sm font-bold text-white hover:bg-[#264d38] focus-ring" data-testid="button-retry-photo-sets"><RotateCcw size={15} />Retry loading</button>}
      </div></div>
    </section>;
  }

  const visualPhotos = draft?.photos ?? [];
  const detailPhotos = visualPhotos.filter(photo => !photo.objectPath.startsWith('pending:'));
  const savedSets = (setsQuery.data ?? []).filter(hasSavedReviewContent);
  const boardStyle = draft?.compositionMode === "vertical" ? "min-h-[430px]" : "min-h-[320px]";

  return <section className="overflow-hidden rounded-xl border border-[#d8d5ca] bg-[#fbfaf6] shadow-[0_3px_14px_#23332c0a]" data-testid="photo-pile-counter" aria-label="Manual photo pile counting">
    <header className="flex flex-col gap-4 border-b border-[#e5e2d8] bg-[#f5f4ed] px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
      <div className="flex min-w-0 items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#315e45] text-[#f4c66c]"><ImagePlus size={19} aria-hidden="true" /></div>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="brand text-lg font-bold text-[#263630]">Review count photos</h2>
            <span className="rounded-full border border-[#d4d8cc] bg-[#e9f0e6] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#315e45]">Human-labeled</span>
          </div>
          <p className="mt-0.5 text-xs text-[#69736d]">Protected photos · {locationName} · no automatic image reading</p>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <label className="sr-only" htmlFor="photo-set-select">Select photo set</label>
        <div className="relative min-w-[190px] flex-1 sm:flex-none">
          <select id="photo-set-select" value={activeSet?.id ?? ""} onChange={event => switchSet(event.target.value)} className="form-field mt-0 min-h-10 appearance-none pr-8 text-sm font-semibold" aria-label="Select photo set" data-testid="select-photo-set">
            {!activeSet && <option value="" disabled>{locationSets.length ? "Select an available set" : "No photo sets yet"}</option>}
            {locationSets.map(set => <option value={set.id} key={set.id}>{set.title}{set.photos.length || set.pins.length ? "" : " (empty set)"}</option>)}
          </select>
          <ChevronDown size={15} className="pointer-events-none absolute right-3 top-3 text-[#69736d]" aria-hidden="true" />
        </div>
        {activeSet && <button type="button" disabled={readOnly || photoConflict || deleteSet.isPending || hasAppliedCounts || applySet.isPending} title={hasAppliedCounts ? "Set all pin quantities to zero and apply before deleting this set." : undefined} onClick={deleteActiveSet} className="inline-flex min-h-10 items-center gap-1.5 rounded-md border border-[#e0c9c1] px-3 text-xs font-bold text-[#8c493d] hover:bg-[#f9ece7] disabled:opacity-50 focus-ring" data-testid="button-delete-photo-set"><Trash2 size={14} />{hasAppliedCounts ? "Unapply before delete" : "Delete set"}</button>}
        <button type="button" disabled={readOnly || creating || applySet.isPending} onClick={() => setShowNewSetForm(value => !value)} className="inline-flex min-h-10 items-center gap-1.5 rounded-md border border-[#cdd5c9] bg-white px-3 text-xs font-bold text-[#315e45] hover:bg-[#edf2e9] disabled:opacity-50 focus-ring" data-testid="button-new-photo-set"><Plus size={14} />New set</button>
      </div>
    </header>

    {missingRequestedSet && !setsQuery.isFetching && <p role="status" className="border-b border-[#e5e2d8] px-4 py-3 text-sm text-[#74564f]" data-testid="text-requested-photo-set-missing">
      That photo set is no longer available in this location. Choose another set to review.
    </p>}
    <div className="border-b border-[#e5e2d8] px-4 py-3 sm:px-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-bold text-[#263630]">Saved sets in this session</h3>
        <button type="button" disabled={setsQuery.isFetching} onClick={() => void setsQuery.refetch()} className="min-h-10 rounded-md border px-3 text-xs font-semibold text-[#315e45] disabled:opacity-50" data-testid="button-refresh-photo-review"><RotateCcw size={14} className="mr-1 inline"/>Refresh sets</button>
      </div>
      {!savedSets.length ? <p className="text-sm text-[#69736d]">No saved photos or pins to review yet.</p> :
        <ul className="mt-2 grid max-h-52 gap-2 overflow-auto sm:grid-cols-2" aria-label="Saved photo sets" data-testid="list-saved-photo-sets">
          {savedSets.map(set => <li key={set.id}>
            <button type="button" disabled={applySet.isPending} aria-pressed={set.id === activeSet?.id} onClick={() => {
              if (set.locationId === locationId) switchSet(set.id);
              else onOpenSet(set);
            }} className="w-full rounded-md border border-[#dedbd1] bg-white px-3 py-2 text-left text-sm aria-pressed:border-[#315e45] aria-pressed:bg-[#e9f0e6]" data-testid={`button-review-photo-set-${set.id}`}>
              <span className="block break-words font-semibold">{set.title}</span>
              <span className="block text-xs text-[#59655e]">{set.locationId ? locations.find(location => location.id === set.locationId)?.name ?? 'Unavailable location' : 'Primary location'} · {set.photos.length} {set.photos.length === 1 ? 'photo' : 'photos'} · {set.pins.length} {set.pins.length === 1 ? 'pin' : 'pins'}</span>
            </button>
            <CopyPhotoReviewLink sessionId={sessionId} setId={set.id} title={set.title}/>
          </li>)}
        </ul>}
    </div>

    {photoConflict && <div className="space-y-2 border-b bg-[#fbf6e9] p-4 text-sm" data-testid="photo-set-conflict">
      <p role="alert" className="font-bold">The saved photo set changed. Your unsaved edits are still shown below.</p>
      {activeSet ? <div><p>Saved set: {activeSet.title} · {activeSet.compositionMode}</p><ul>{activeSet.pins.map(pin => <li key={pin.id}>{pin.label}: {pin.quantity} pcs · {describeItem(items.find(item => item.id === pin.itemId))} ({pin.x}%, {pin.y}%)</li>)}</ul><div className="flex flex-wrap gap-2">{activeSet.photos.map(photo => <a key={photo.position} href={imageUrl(photo.objectPath)} target="_blank" rel="noreferrer" className="underline">Saved photo {photo.position + 1}</a>)}</div></div> : <p>This photo set was deleted. Copy any unsaved values you need before leaving the editor.</p>}
      {!readOnly && <div className="flex flex-wrap gap-3">{refreshingConflict ? <button type="button" onClick={() => void handleConflict()} className="underline">Reload saved photo set</button> : <>{activeSet && <button type="button" className="underline" onClick={() => { setBaseline(remoteRevision); setBlockedByConflict(false); }}>Keep my edits for the next save</button>}<button type="button" className="underline" onClick={() => { initializedId.current = ''; setDirty(false); setBlockedByConflict(false); }}>Use saved photo sets</button></>}</div>}
    </div>}
    {hasAppliedCounts && <p role="status" className="border-b border-[#eadbb9] bg-[#fbf6e9] px-4 py-2.5 text-xs leading-5 text-[#765c2d] sm:px-5">
      This set has applied quantities. To delete it, set its pin quantities to zero, save, and apply; this reverses only this set’s contribution.
    </p>}

    {activeSet && (showNewSetForm || !!newSetTitle) && <form className="flex flex-col gap-2 border-b border-[#e5e2d8] bg-[#fbfaf6] px-4 py-3 sm:flex-row sm:items-center sm:px-5" onSubmit={event => { event.preventDefault(); createNewSet(); }}>
      <label className="sr-only" htmlFor="new-photo-set-name">New photo set name</label>
      <input id="new-photo-set-name" value={newSetTitle} onChange={event => setNewSetTitle(event.target.value)} maxLength={120} placeholder="Name the next photo set" disabled={readOnly || creating || applySet.isPending} className="form-field mt-0 min-h-10 flex-1 text-sm" data-testid="input-new-photo-set-title" />
      <button type="submit" disabled={readOnly || creating || !newSetTitle.trim()} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-md bg-[#315e45] px-3.5 text-xs font-bold text-white hover:bg-[#264d38] disabled:opacity-50 focus-ring" data-testid="button-create-photo-set">{creating ? <LoaderCircle size={15} className="animate-spin" /> : <Plus size={15} />}Create set</button>
      <button type="button" onClick={() => { setShowNewSetForm(false); setNewSetTitle(""); }} className="min-h-10 rounded-md px-3 text-xs font-bold text-[#69736d] hover:bg-[#f1f0e9] focus-ring" data-testid="button-cancel-new-photo-set">Cancel</button>
    </form>}

    <div className="grid gap-0 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="min-w-0 p-4 sm:p-5">
        {!draft ? <div className="yard-grid rounded-lg border border-dashed border-[#c9c6bb] bg-[#f7f6f0] px-4 py-8 text-center sm:py-10" data-testid="photo-set-empty">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-[#e8ebe1] text-[#496d51]"><ImagePlus size={21} /></div>
          <h3 className="brand mt-3 text-base font-bold">Start a named photo set</h3>
          <p className="mx-auto mt-1 max-w-md text-sm leading-5 text-[#69736d]">Keep each pile’s protected photos, human pins, and reviewed quantities together for this location.</p>
          <form className="mx-auto mt-4 flex max-w-lg flex-col gap-2 sm:flex-row" onSubmit={event => { event.preventDefault(); createNewSet(); }}>
            <input value={newSetTitle} onChange={event => setNewSetTitle(event.target.value)} maxLength={120} placeholder="For example: North rack · 2-inch pipe" disabled={readOnly || creating || applySet.isPending} className="form-field mt-0 min-h-11 flex-1" aria-label="New photo set name" data-testid="input-new-photo-set-title" />
            <button type="submit" disabled={readOnly || creating || !newSetTitle.trim()} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md bg-[#315e45] px-4 text-sm font-bold text-white hover:bg-[#264d38] disabled:opacity-50 focus-ring" data-testid="button-create-photo-set">{creating ? <LoaderCircle size={16} className="animate-spin" /> : <Plus size={16} />}Create set</button>
          </form>
          {status && <p role={status.kind === "error" ? "alert" : "status"} className={`mx-auto mt-3 max-w-lg rounded-md border px-3 py-2 text-xs font-semibold ${status.kind === "error" ? "border-[#e5c9bf] bg-[#fbf1ed] text-[#8c493d]" : "border-[#c9d8c8] bg-[#edf4ea] text-[#315e45]"}`} data-testid={`status-photo-pile-${status.kind}`}>{status.message}</p>}
          {readOnly && <p className="mt-3 text-xs font-semibold text-[#8c6525]">This session is read-only. Existing photos can be reviewed, but not changed.</p>}
        </div> : <>
          <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <label className="block flex-1 text-[11px] font-bold uppercase tracking-[.12em] text-[#69736d]">Set name
              <input value={draft.title} onChange={event => changed({ title: event.target.value })} maxLength={120} disabled={readOnly} className="form-field mt-1.5 min-h-11 max-w-xl text-sm font-semibold normal-case tracking-normal" data-testid="input-photo-set-title" />
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-lg border border-[#d8d5ca] bg-[#f1f0e9] p-1" role="group" aria-label="Photo layout mode">
                {(["horizontal", "vertical", "manual"] as const).map(mode => <button type="button" key={mode} aria-pressed={draft.compositionMode === mode} disabled={readOnly} onClick={() => changeMode(mode)} className={`min-h-9 rounded-md px-2.5 text-xs font-bold capitalize focus-ring ${draft.compositionMode === mode ? "bg-[#315e45] text-white shadow-sm" : "text-[#59655e] hover:bg-white"}`} data-testid={`button-layout-${mode}`}>{mode}</button>)}
              </div>
              <button type="button" onClick={save} disabled={readOnly || photoConflict || !dirty || updateSet.isPending || pendingCount > 0} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-md bg-[#315e45] px-3.5 text-sm font-bold text-white transition-transform hover:-translate-y-px hover:bg-[#264d38] disabled:translate-y-0 disabled:opacity-50 focus-ring" data-testid="button-save-photo-set">
                {updateSet.isPending ? <LoaderCircle size={16} className="animate-spin" /> : <Save size={16} />}{updateSet.isPending ? "Saving…" : dirty ? "Save edits" : "Saved"}
              </button>
            </div>
          </div>

          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#e3e0d6] bg-[#f7f6f0] px-3 py-2">
            <p className="text-xs text-[#59655e]"><strong className="text-[#315e45]">{draft.photos.length}</strong> / 12 photos <span className="mx-1.5 text-[#b7b5aa]">·</span> <strong className="text-[#315e45]">{draft.pins.length}</strong> pins <span className="mx-1.5 text-[#b7b5aa]">·</span> positions use the photo board’s 0–100% grid</p>
            {!!detailPhotos.length && <button type="button" onClick={() => setDetailIndex(0)} className="inline-flex min-h-10 items-center rounded-md border border-[#cdd5c9] bg-white px-3 text-xs font-bold text-[#315e45]" data-testid="button-inspect-photo-details">Inspect photos</button>}
            <button type="button" onClick={() => fileInput.current?.click()} disabled={readOnly || !activeSet || draft.photos.length >= 12} className="inline-flex min-h-10 items-center gap-2 rounded-md border border-[#cdd5c9] bg-white px-3 text-xs font-bold text-[#315e45] hover:bg-[#edf2e9] disabled:opacity-50 focus-ring" data-testid="button-add-photos"><Upload size={15} />Add photos</button>
            <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden disabled={readOnly} onChange={event => addFiles(event.currentTarget.files)} data-testid="input-photo-files" aria-label="Upload JPG, PNG, or WEBP photos" />
          </div>

          {visualPhotos.length === 0 ? <div className="yard-grid flex min-h-[250px] flex-col items-center justify-center rounded-lg border border-dashed border-[#d3d0c5] bg-[#f7f6f0] px-5 text-center">
            <ImagePlus size={24} className="text-[#728276]" aria-hidden="true" />
            <h3 className="brand mt-2 font-bold">No photos in this set</h3>
            <p className="mt-1 max-w-sm text-xs leading-5 text-[#69736d]">Upload a protected photo of the pile. Place each pin yourself; quantities are never estimated from the image.</p>
            <button type="button" onClick={() => fileInput.current?.click()} disabled={readOnly} className="mt-3 inline-flex min-h-10 items-center gap-2 rounded-md bg-[#315e45] px-3.5 text-xs font-bold text-white hover:bg-[#264d38] disabled:opacity-50 focus-ring" data-testid="button-upload-first-photo"><Upload size={15} />Choose photo</button>
          </div> : <div className={`relative overflow-hidden rounded-lg border border-[#bfc7bb] bg-[#24332d] ${boardStyle}`} data-testid="photo-board" onPointerMove={event => {
            const drag = pinDrag.current;
            if (!drag || drag.pointerId !== event.pointerId) return;
            const bounds = event.currentTarget.getBoundingClientRect();
            const pin = draft.pins.find(entry => entry.id === drag.id);
            if (pin) updatePin(pin.id, { x: rounded(clamp((event.clientX - bounds.left) / bounds.width * 100, 0, 100)), y: rounded(clamp((event.clientY - bounds.top) / bounds.height * 100, 0, 100)) });
          }} onPointerUp={() => { pinDrag.current = null; photoDrag.current = null; resizeDrag.current = null; }} onPointerCancel={() => { pinDrag.current = null; photoDrag.current = null; resizeDrag.current = null; }} onClick={event => {
            if (!placingPin || draft.compositionMode === "manual" || (event.target as HTMLElement).closest("[data-photo-control], [data-pin-marker]")) return;
            const point = pointerPercent(event);
            addPinAt(point.x, point.y);
          }}>
            {draft.compositionMode === "manual" ? <div ref={canvasRef} className="absolute inset-0 overflow-hidden touch-none" onPointerMove={event => {
              const bounds = event.currentTarget.getBoundingClientRect();
              if (pinDrag.current?.pointerId === event.pointerId) {
                const pin = draft.pins.find(entry => entry.id === pinDrag.current?.id);
                if (pin) updatePin(pin.id, { x: rounded(clamp((event.clientX - bounds.left) / bounds.width * 100, 0, 100)), y: rounded(clamp((event.clientY - bounds.top) / bounds.height * 100, 0, 100)) });
              } else if (photoDrag.current?.pointerId === event.pointerId) {
                const drag = photoDrag.current;
                changed({ photos: draft.photos.map((photo, index) => index === drag.position ? { ...photo, x: rounded(clamp(drag.x + (event.clientX - drag.startX) / bounds.width * 100, 0, 100 - photo.width)), y: rounded(clamp(drag.y + (event.clientY - drag.startY) / bounds.height * 100, 0, 100 - photo.height)) } : photo) });
              } else if (resizeDrag.current?.pointerId === event.pointerId) {
                const drag = resizeDrag.current;
                changed({ photos: draft.photos.map((photo, index) => index === drag.position ? { ...photo, width: rounded(clamp(drag.width + (event.clientX - drag.startX) / bounds.width * 100, 8, 100 - photo.x)), height: rounded(clamp(drag.height + (event.clientY - drag.startY) / bounds.height * 100, 8, 100 - photo.y)) } : photo) });
              }
            }} onPointerUp={() => { pinDrag.current = null; photoDrag.current = null; resizeDrag.current = null; }} onPointerCancel={() => { pinDrag.current = null; photoDrag.current = null; resizeDrag.current = null; }} onClick={event => {
              if (!placingPin || (event.target as HTMLElement).closest("[data-photo-control], [data-pin-marker]")) return;
              const point = pointerPercent(event);
              addPinAt(point.x, point.y);
            }} aria-label="Manual photo arrangement board">
              {visualPhotos.map((photo, index) => <div key={`${photo.objectPath}-${index}`} className="absolute overflow-hidden rounded border border-[#eadbb9] bg-[#cdd2c8] shadow-[0_5px_14px_#0c1512aa]" style={{ left: `${photo.x}%`, top: `${photo.y}%`, width: `${photo.width}%`, height: `${photo.height}%`, zIndex: index + 1 }}>
                {photo.objectPath.startsWith("pending:") ? <UploadPlaceholder upload={uploadStates[photo.objectPath]} /> : <img src={imageUrl(photo.objectPath)} alt={`Pile photo ${index + 1}`} draggable={false} className="h-full w-full select-none object-contain" data-testid={`img-pile-photo-${index}`} />}
                {photo.objectPath.startsWith("pending:") && uploadStates[photo.objectPath]?.state === "failed" && !readOnly && <button type="button" data-photo-control="retry" onClick={() => {
                  const failed = uploadStates[photo.objectPath];
                  if (failed) void uploadOne(failed.file, photo.objectPath, undefined, true);
                }} aria-label={`Retry upload for photo ${index + 1}`} className="absolute bottom-1 left-1 z-10 inline-flex min-h-10 items-center gap-1 rounded bg-white px-2 text-[10px] font-bold text-[#315e45] shadow focus-ring" data-testid={`button-retry-photo-${index}`}><RotateCcw size={13} />Retry upload</button>}
                {!readOnly && <button type="button" data-photo-control="move" aria-label={`Move photo ${index + 1}`} onPointerDown={event => {
                  event.stopPropagation();
                  const bounds = canvasRef.current?.getBoundingClientRect();
                  if (!bounds) return;
                  event.currentTarget.setPointerCapture(event.pointerId);
                  photoDrag.current = { position: index, pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, x: photo.x, y: photo.y };
                }} className="absolute left-1 top-1 z-10 inline-flex min-h-11 items-center gap-1 rounded bg-[#24332d]/85 px-2.5 text-[10px] font-bold text-white hover:bg-[#24332d] focus-ring"><Move size={12} />Move</button>}
                {!readOnly && <button type="button" data-photo-control="remove" aria-label={`Remove photo ${index + 1}`} onClick={() => removePhoto(photo.objectPath)} className="absolute right-1 top-1 z-10 flex h-11 w-11 items-center justify-center rounded bg-[#24332d]/85 text-white hover:bg-[#8c493e] focus-ring"><X size={15} /></button>}
                {!readOnly && <button type="button" data-photo-control="resize" aria-label={`Resize photo ${index + 1}`} onPointerDown={event => {
                  event.stopPropagation();
                  event.currentTarget.setPointerCapture(event.pointerId);
                  resizeDrag.current = { position: index, pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, width: photo.width, height: photo.height };
                }} className="absolute bottom-0 right-0 z-10 flex h-11 w-11 items-center justify-center rounded-tl-md bg-[#f4c66c] text-[#263630] focus-ring"><MoveDiagonal size={16} aria-hidden="true" /></button>}
              </div>)}
            </div> : <div className={`absolute inset-0 flex ${draft.compositionMode === "horizontal" ? "flex-row" : "flex-col"} overflow-auto`} data-testid={`photo-layout-${draft.compositionMode}`}>
              {visualPhotos.map((photo, index) => <div key={`${photo.objectPath}-${index}`} className={`relative min-h-0 min-w-0 overflow-hidden border border-[#34453c] bg-[#d3d6cb] ${draft.compositionMode === "horizontal" ? "h-full flex-1" : "w-full flex-1"}`} style={{ flexBasis: `${100 / Math.max(1, visualPhotos.length)}%` }}>
                {photo.objectPath.startsWith("pending:") ? <UploadPlaceholder upload={uploadStates[photo.objectPath]} /> : <img src={imageUrl(photo.objectPath)} alt={`Pile photo ${index + 1}`} draggable={false} className="h-full w-full select-none object-contain" data-testid={`img-pile-photo-${index}`} />}
                <span className="absolute left-2 top-2 rounded bg-[#24332d]/85 px-2 py-1 text-[10px] font-bold text-white">{String(index + 1).padStart(2, "0")} / {String(visualPhotos.length).padStart(2, "0")}</span>
                {!readOnly && <div className="absolute right-1 top-1 flex gap-1" data-photo-control="order">
                  <button type="button" disabled={index === 0} onClick={() => reorderPhoto(index, -1)} aria-label={`Move photo ${index + 1} earlier`} className="flex h-9 w-9 items-center justify-center rounded bg-[#24332d]/85 text-white hover:bg-[#315e45] disabled:opacity-40 focus-ring" data-testid={`button-photo-earlier-${index}`}><ArrowLeft size={15} className={draft.compositionMode === "vertical" ? "-rotate-90" : ""} /></button>
                  <button type="button" disabled={index === visualPhotos.length - 1} onClick={() => reorderPhoto(index, 1)} aria-label={`Move photo ${index + 1} later`} className="flex h-9 w-9 items-center justify-center rounded bg-[#24332d]/85 text-white hover:bg-[#315e45] disabled:opacity-40 focus-ring" data-testid={`button-photo-later-${index}`}><ArrowRight size={15} className={draft.compositionMode === "vertical" ? "rotate-90" : ""} /></button>
                  <button type="button" onClick={() => removePhoto(photo.objectPath)} aria-label={`Remove photo ${index + 1}`} className="flex h-9 w-9 items-center justify-center rounded bg-[#24332d]/85 text-white hover:bg-[#8c493e] focus-ring" data-testid={`button-remove-photo-${index}`}><X size={15} /></button>
                </div>}
              </div>)}
            </div>}

          {draft.pins.map((pin, index) => <button key={pin.id} type="button" data-pin-marker="true" aria-label={`Pin ${index + 1}${pin.label ? `: ${pin.label}` : ""}, ${pin.quantity} pieces. Select to edit; use arrow keys to move.`} aria-pressed={selectedPin === pin.id} onClick={event => { event.stopPropagation(); setSelectedPin(pin.id); setPlacingPin(false); }} onPointerDown={event => {
              if (readOnly) return;
              event.stopPropagation();
              event.currentTarget.setPointerCapture(event.pointerId);
              pinDrag.current = { id: pin.id, pointerId: event.pointerId };
            }} onPointerUp={event => { event.stopPropagation(); pinDrag.current = null; }} onKeyDown={event => {
              const step = event.shiftKey ? 5 : 1;
              if (event.key === "ArrowLeft") { event.preventDefault(); movePinByKeys(pin.id, -step, 0); }
              if (event.key === "ArrowRight") { event.preventDefault(); movePinByKeys(pin.id, step, 0); }
              if (event.key === "ArrowUp") { event.preventDefault(); movePinByKeys(pin.id, 0, -step); }
              if (event.key === "ArrowDown") { event.preventDefault(); movePinByKeys(pin.id, 0, step); }
              if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setSelectedPin(pin.id); }
            }} style={{ left: `${pin.x}%`, top: `${pin.y}%`, transform: "translate(-50%, -50%)", zIndex: 50 + index }} className={`absolute flex h-9 min-w-9 touch-none items-center justify-center rounded-full border-2 border-[#fff7e5] px-2 font-mono text-xs font-bold text-[#24332d] shadow-[0_2px_9px_#1118] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f4c66c] ${selectedPin === pin.id ? "bg-[#f4c66c] ring-2 ring-[#24332d]" : "bg-[#f2c261] hover:bg-[#f7d588]"}`} data-testid={`button-photo-pin-${pin.id}`}>
              {index + 1}
            </button>)}

            {!readOnly && <div className="absolute bottom-2 left-2 z-[80] flex flex-wrap items-center gap-2">
              <button type="button" data-photo-control="place-pin" onClick={() => { setPlacingPin(value => !value); setSelectedPin(null); }} aria-pressed={placingPin} className={`inline-flex min-h-10 items-center gap-2 rounded-md px-3 text-xs font-bold shadow-sm focus-ring ${placingPin ? "bg-[#f4c66c] text-[#263630]" : "bg-[#24332d]/90 text-white hover:bg-[#315e45]"}`} data-testid="button-place-pin">{placingPin ? <X size={14} /> : <Plus size={14} />}{placingPin ? "Cancel placement" : "Place pin"}</button>
              {placingPin && <span className="rounded bg-[#24332d]/90 px-2 py-2 text-[10px] font-semibold text-white" role="status">Tap or click a photo position to place a pin.</span>}
            </div>}
            {draft.compositionMode !== "manual" && <div className="pointer-events-none absolute bottom-2 right-2 rounded bg-[#24332d]/85 px-2.5 py-1.5 text-[10px] font-semibold text-white">Order-based {draft.compositionMode} layout · pins are human placed</div>}
          </div>}

          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#758078]">
            <span>Drag pins with touch or pointer; focus a pin and use arrow keys to move it. Hold Shift for 5% steps.</span>
            <span className="mono">Manual coordinates: 0–100%</span>
          </div>

          {visualPhotos.length > 0 && <ol className="mt-3 grid gap-2 sm:grid-cols-2" aria-label={draft.compositionMode === "manual" ? "Photo layer order" : "Photo order"}>
            {visualPhotos.map((photo, index) => <li key={`${photo.objectPath}-${index}`} className="flex min-w-0 items-center gap-2 rounded-md border border-[#e4e1d8] bg-white px-2.5 py-2" data-testid={`row-photo-${index}`}>
              <span className="mono flex h-7 w-7 shrink-0 items-center justify-center rounded bg-[#e9f0e6] text-[10px] font-bold text-[#315e45]">{String(index + 1).padStart(2, "0")}</span>
              <span className="min-w-0 flex-1 truncate text-xs font-semibold text-[#435148]">{photo.objectPath.startsWith("pending:") ? uploadStates[photo.objectPath]?.file.name ?? "Upload pending" : photo.objectPath.split("/").pop()}</span>
              {photo.objectPath.startsWith("pending:") && <UploadStateActions state={uploadStates[photo.objectPath]} onRetry={() => {
                const retry = uploadStates[photo.objectPath];
                if (retry) void uploadOne(retry.file, photo.objectPath, undefined, true);
              }} onRemove={() => removePhoto(photo.objectPath)} disabled={readOnly} />}
              {!photo.objectPath.startsWith("pending:") && <><button type="button" onClick={() => setDetailIndex(detailPhotos.indexOf(photo))} aria-label={`Inspect photo ${index + 1}`} className="min-h-11 rounded border border-[#dedbd1] px-2 text-xs font-semibold" data-testid={`button-inspect-photo-${index}`}>Inspect</button><button type="button" disabled={readOnly || index === 0} onClick={() => reorderPhoto(index, -1)} aria-label={draft.compositionMode === "manual" ? `Move photo ${index + 1} behind` : `Move photo ${index + 1} earlier in order`} className="flex h-11 w-11 items-center justify-center rounded border border-[#dedbd1] text-[#59655e] hover:bg-[#f3f2eb] disabled:opacity-40 focus-ring" data-testid={`button-order-up-${index}`}>{draft.compositionMode === "vertical" ? <ArrowUp size={14} /> : <ArrowLeft size={14} />}</button><button type="button" disabled={readOnly || index === visualPhotos.length - 1} onClick={() => reorderPhoto(index, 1)} aria-label={draft.compositionMode === "manual" ? `Bring photo ${index + 1} forward` : `Move photo ${index + 1} later in order`} className="flex h-11 w-11 items-center justify-center rounded border border-[#dedbd1] text-[#59655e] hover:bg-[#f3f2eb] disabled:opacity-40 focus-ring" data-testid={`button-order-down-${index}`}>{draft.compositionMode === "vertical" ? <ArrowDown size={14} /> : <ArrowRight size={14} />}</button><button type="button" disabled={readOnly} onClick={() => removePhoto(photo.objectPath)} aria-label={`Remove photo ${index + 1}`} className="flex h-11 w-11 items-center justify-center rounded border border-[#e0c9c1] text-[#8c493d] hover:bg-[#f9ece7] disabled:opacity-40 focus-ring" data-testid={`button-remove-photo-order-${index}`}><Trash2 size={14} /></button></>}
            </li>)}
          </ol>}

          {visualPhotos.some(photo => photo.objectPath.startsWith("pending:")) && <div className="mt-3 rounded-md border border-[#eadbb9] bg-[#fbf6e9] px-3 py-2 text-xs text-[#765c2d]" data-testid="status-photo-upload">
            {hasPendingUploads ? `Uploading ${pendingCount} photo${pendingCount === 1 ? "" : "s"}… changes become saveable when transfer completes.` : "One or more photo uploads failed. Retry or remove the failed upload before saving."}
          </div>}
        </>}

        {status && <div role={status.kind === "error" ? "alert" : "status"} className={`mt-4 flex items-start gap-2 rounded-md border px-3 py-2.5 text-xs font-semibold ${status.kind === "success" ? "border-[#c9d8c8] bg-[#edf4ea] text-[#315e45]" : status.kind === "error" ? "border-[#e5c9bf] bg-[#fbf1ed] text-[#8c493d]" : "border-[#d8d5ca] bg-[#f4f3ed] text-[#59655e]"}`} data-testid={`status-photo-pile-${status.kind}`}>
          {status.kind === "success" ? <CheckCircle2 size={16} className="shrink-0" /> : status.kind === "error" ? <AlertTriangle size={16} className="shrink-0" /> : <Check size={16} className="shrink-0" />}
          <span>{status.message}</span>
          {status.kind === "success" && <span className="ml-auto rounded-full bg-[#dce9d9] px-2 py-0.5 text-[10px] uppercase tracking-wider">Saved</span>}
        </div>}
      </div>

      <aside className="border-t border-[#e5e2d8] bg-[#f7f6f0] p-4 sm:p-5 lg:border-l lg:border-t-0" aria-label="Pin editor and totals review">
        <div className="flex items-start justify-between gap-3">
          <div><p className="mono text-[10px] uppercase tracking-[.14em] text-[#8a9288]">Count review</p><h3 className="brand mt-1 text-base font-bold text-[#263630]">Pin totals</h3></div>
          <button type="button" aria-expanded={reviewOpen} onClick={() => setReviewOpen(value => !value)} className="flex h-9 w-9 items-center justify-center rounded-md border border-[#d8d5ca] bg-white text-[#59655e] hover:bg-[#efeee8] focus-ring" data-testid="button-toggle-pin-review"><ChevronDown size={16} className={reviewOpen ? "" : "-rotate-90"} /><span className="sr-only">{reviewOpen ? "Collapse" : "Expand"} pin total review</span></button>
        </div>
        {reviewOpen && <>
          <p className="mt-1 text-xs leading-5 text-[#69736d]">Check every manual label and catalog mapping. Applying is a separate, deliberate action.</p>
          <div className="mt-3 divide-y divide-[#e3e0d6] rounded-md border border-[#e3e0d6] bg-[#fbfaf6]" data-testid="pin-total-review">
            {!draft?.pins.length ? <div className="px-3 py-4 text-center">
              <p className="text-xs font-semibold text-[#657168]">No pins to total yet</p>
              <p className="mt-1 text-[10px] leading-4 text-[#858d84]">Add a photo, then place pins by hand on the board.</p>
            </div> : items.filter(item => totals[item.id] !== undefined).map(item => <div key={item.id} className="flex items-center justify-between gap-2 px-3 py-2.5" data-testid={`row-pin-total-${item.id}`}>
              <span className="min-w-0"><span className="block truncate text-xs font-bold text-[#405047]">{item.sku}</span><span className="block truncate text-[10px] text-[#7a847c]">{item.vendor}</span></span>
              <span className="mono shrink-0 text-base font-bold text-[#315e45]" data-testid={`text-pin-total-${item.id}`}>{totals[item.id].toLocaleString()} <span className="text-[10px] font-medium text-[#69736d]">pcs</span></span>
            </div>)}
            {draft?.pins.some(pin => !pin.itemId) && <div className="flex items-center gap-2 px-3 py-2 text-[10px] font-semibold text-[#8c6525]" data-testid="status-unmapped-pin"><AlertTriangle size={13} />Some pins need an explicit catalog mapping.</div>}
          </div>

          <div className="mt-3 space-y-2" aria-label="Pin list">
            {draft?.pins.map((pin, index) => <article key={pin.id} className={`rounded-md border bg-white p-2.5 ${selectedPin === pin.id ? "border-[#6f8b70] ring-1 ring-[#d4e2d1]" : "border-[#e1ded4]"}`} data-testid={`card-pin-${pin.id}`}>
              <div className="mb-2 flex items-center justify-between gap-2">
                <button type="button" onClick={() => setSelectedPin(selectedPin === pin.id ? null : pin.id)} className="flex min-h-9 min-w-0 items-center gap-2 text-left focus-ring" aria-label={`Select pin ${index + 1} for editing`} data-testid={`button-select-pin-${pin.id}`}><span className="mono flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#f4c66c] text-[10px] font-bold">{index + 1}</span><span className="truncate text-xs font-bold text-[#46544a]">{pin.label || "New pin — label required"}</span></button>
                {!readOnly && <button type="button" onClick={() => { changed({ pins: draft!.pins.filter(entry => entry.id !== pin.id) }); if (selectedPin === pin.id) setSelectedPin(null); }} aria-label={`Delete pin ${index + 1}`} className="flex h-9 w-9 items-center justify-center rounded text-[#8c493d] hover:bg-[#f9ece7] focus-ring" data-testid={`button-delete-pin-${pin.id}`}><Trash2 size={14} /></button>}
              </div>
              <label className="block text-[10px] font-bold text-[#707a71]">Pin label
                <input value={pin.label} onChange={event => updatePin(pin.id, { label: event.target.value })} maxLength={120} disabled={readOnly} placeholder="e.g. upper loose row" className="form-field mt-1 min-h-10 py-2 text-xs" data-testid={`input-pin-label-${pin.id}`} />
              </label>
              <div className="mt-2 grid grid-cols-[92px_minmax(0,1fr)] gap-2">
            <label className="block text-[10px] font-bold text-[#707a71]">Pieces
                  <input type="number" min="0" max="1000000" step="1" inputMode="numeric" value={pin.quantity} onChange={event => {
                    const entered = event.target.value === "" ? 0 : Number(event.target.value);
                    updatePin(pin.id, { quantity: Number.isFinite(entered) ? clamp(entered, 0, 1000000) : 0 });
                  }} disabled={readOnly} className="count-input mt-1 h-10 w-full text-sm" data-testid={`input-pin-quantity-${pin.id}`} aria-invalid={!Number.isInteger(pin.quantity)} />
                </label>
                {!Number.isInteger(pin.quantity) && <p role="alert" className="col-span-2 text-[10px] font-semibold text-[#8c493d]">Enter a whole number of pieces.</p>}
                <label className="block min-w-0 text-[10px] font-bold text-[#707a71]">Catalog item
                  <select value={pin.itemId} onChange={event => updatePin(pin.id, { itemId: event.target.value })} disabled={readOnly} className="form-field mt-1 h-10 py-2 text-xs" data-testid={`select-pin-item-${pin.id}`}>
                    <option value="">Choose a catalog item</option>
                    {items.map(item => <option value={item.id} key={item.id}>{item.sku} · {item.vendor}</option>)}
                  </select>
                </label>
              </div>
              {!pin.itemId && <p className="mt-1 text-[10px] font-semibold text-[#8c6525]">Mapping required before save or apply.</p>}
            </article>)}
          </div>

          <div className="mt-4 rounded-md border border-[#d9d7cd] bg-white p-3" data-testid="review-saved-totals">
            <div className="flex items-center justify-between gap-2"><h4 className="text-xs font-bold text-[#455349]">Previously applied</h4><span className="mono text-[9px] uppercase tracking-wider text-[#90978f]">server record</span></div>
            {savedTotals.size ? <ul className="mt-2 space-y-1.5">{Array.from(savedTotals, ([itemId, quantity]) => <li key={itemId} className="flex justify-between gap-2 text-[10px]"><span className="truncate text-[#69736d]">{describeItem(items.find(item => item.id === itemId))}</span><span className="mono font-bold text-[#455349]">{quantity.toLocaleString()} pcs</span></li>)}</ul> : <p className="mt-1 text-[10px] text-[#858d84]">Nothing applied from this set yet.</p>}
          </div>
          {!!reviewedRows.length && <div className="mt-3 rounded-md border bg-white p-3 text-xs" data-testid="photo-apply-inputs"><h4 className="font-bold">Saved counts → after apply</h4>{reviewedRows.map(row => <div key={row.itemId} className="mt-1">{describeItem(items.find(item => item.id === row.itemId))} · {row.unitLength} ft stock: {row.counts.filter(count => count.saved !== count.proposed || count.kind === destinationKind).map(count => `${count.kind === 'primarySingles' ? 'Singles' : count.kind === 'overstockSingles' ? 'Overstock' : 'Damaged'} ${count.saved} → ${count.proposed}`).join(' · ')}</div>)}</div>}
          {reviewed !== applySignature && !readOnly && <button type="button" disabled={dirty || photoConflict || applySet.isPending || incompletePins.length > 0 || (!draft?.pins.length && !hasAppliedCounts)} onClick={() => setReviewed(applySignature)} className="mt-3 min-h-10 rounded border px-3 text-xs font-bold disabled:opacity-50" data-testid="button-review-photo-apply">Confirm current counts for apply</button>}
          <button type="button" onClick={applyReviewedTotals} disabled={readOnly || photoConflict || reviewed !== applySignature || (!draft?.pins.length && !hasAppliedCounts) || incompletePins.length > 0 || dirty || hasPendingUploads || applySet.isPending} className="mt-3 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-md bg-[#f0c464] px-3 text-sm font-bold text-[#263630] shadow-[0_2px_0_#c29338] hover:bg-[#f5d17d] disabled:cursor-not-allowed disabled:bg-[#e7e4d9] disabled:text-[#92978e] disabled:shadow-none focus-ring" data-testid="button-apply-pin-totals">
            {applySet.isPending ? <LoaderCircle size={16} className="animate-spin" /> : <Check size={16} />}
            {applySet.isPending ? "Applying reviewed totals…" : "Apply reviewed totals"}
          </button>
          {dirty && <p className="mt-2 text-center text-[10px] font-semibold text-[#8c6525]" data-testid="status-apply-blocked">Save edits before applying totals.</p>}
          {incompletePins.length > 0 && !dirty && <p className="mt-2 text-center text-[10px] font-semibold text-[#8c6525]">Complete all labels and item mappings to apply.</p>}
          {readOnly && <p className="mt-2 text-center text-[10px] font-semibold text-[#8c6525]">Read-only session · changes and apply are disabled.</p>}
        </>}
      </aside>
    </div>

    {detailIndex !== null && draft && <CountPhotoDetail photos={detailPhotos} initialIndex={detailIndex} title={draft.title} imageUrl={imageUrl} onClose={() => setDetailIndex(null)}/>}
    {activeSet && draft && <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-[#e5e2d8] bg-[#f5f4ed] px-4 py-3 text-[10px] text-[#69736d] sm:px-5">
      <span className="flex items-center gap-1.5" data-testid="status-photo-set-save">
        {dirty ? <><AlertTriangle size={13} className="text-[#a07125]" />Unsaved edits</> : <><CheckCircle2 size={13} className="text-[#47724d]" />Saved version · {new Date(activeSet.updatedAt).toLocaleString()}</>}
      </span>
      <span>Human-counted pins only. Review grouped totals before applying.</span>
    </footer>}
  </section>;
}

function UploadPlaceholder({ upload }: { upload?: UploadStatus }) {
  if (!upload) return <div className="flex h-full min-h-[120px] flex-col items-center justify-center gap-2 bg-[#f1f0e9] p-3 text-center text-xs text-[#657168]"><LoaderCircle size={18} className="animate-spin text-[#315e45]" /><span>Preparing protected upload…</span></div>;
  if (upload.state === "failed") return <div className="flex h-full min-h-[120px] flex-col items-center justify-center gap-2 bg-[#fbf1ed] p-3 text-center text-xs font-semibold text-[#8c493d]"><AlertTriangle size={18} />Upload failed<span className="text-[10px] font-normal">{upload.message}</span></div>;
  return <div className="flex h-full min-h-[120px] flex-col items-center justify-center gap-2 bg-[#f1f0e9] p-3 text-center text-xs font-semibold text-[#526157]"><LoaderCircle size={18} className="animate-spin text-[#315e45]" /><span>Uploading protected photo · {upload.progress}%</span><div className="h-1.5 w-full max-w-40 overflow-hidden rounded-full bg-[#d9ded4]"><div className="h-full rounded-full bg-[#315e45] transition-[width] duration-150" style={{ width: `${upload.progress}%` }} /></div></div>;
}

function UploadStateActions({ state, onRetry, onRemove, disabled }: { state?: UploadStatus; onRetry: () => void; onRemove: () => void; disabled: boolean }) {
  if (!state) return <span className="text-[10px] font-semibold text-[#69736d]">Preparing</span>;
  if (state.state === "uploading") return <span className="mono text-[10px] text-[#59655e]" aria-live="polite">{state.progress}%</span>;
  return <span className="flex items-center gap-1">
    <span className="sr-only">Upload failed</span>
    <button type="button" disabled={disabled} onClick={onRetry} aria-label="Retry failed photo upload" className="flex h-9 items-center gap-1 rounded border border-[#d8d5ca] px-2 text-[10px] font-bold text-[#315e45] hover:bg-[#edf2e9] disabled:opacity-50 focus-ring" data-testid="button-retry-photo-upload"><RotateCcw size={12} />Retry</button>
    <button type="button" disabled={disabled} onClick={onRemove} aria-label="Remove failed photo upload" className="flex h-9 w-9 items-center justify-center rounded border border-[#e0c9c1] text-[#8c493d] hover:bg-[#f9ece7] disabled:opacity-50 focus-ring" data-testid="button-remove-failed-photo"><Trash2 size={13} /></button>
  </span>;
}

export default PhotoPileCounter;
