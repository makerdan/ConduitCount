import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Camera, CameraOff, RotateCcw, ScanLine, X } from 'lucide-react';
import { useResolveYardBarcode, useSelectCountShelf, getSelectedYard } from '@workspace/api-client-react';
import type { CatalogItem, CountLocation } from '@workspace/api-client-react';
import { Button } from '@/components/ui/button';

type Step = 'item' | 'shelf' | 'selecting' | 'done';
type DetectorLike = { detect: (source: HTMLVideoElement) => Promise<Array<{ rawValue: string }>> };
type DetectorCtor = { new (options: { formats: string[] }): DetectorLike; getSupportedFormats?: () => Promise<string[]> };

function detectorCtor(): DetectorCtor | null {
  const ctor = (window as unknown as { BarcodeDetector?: DetectorCtor }).BarcodeDetector;
  return typeof ctor === 'function' ? ctor : null;
}

export type ScanSelection = { itemId: string; location: CountLocation };

export function BarcodeScanner({ sessionId, items, hasUnsavedDrafts, onSelected, onClose }: {
  sessionId: string;
  items: CatalogItem[];
  hasUnsavedDrafts: () => boolean;
  onSelected: (selection: ScanSelection, isCurrent: () => boolean) => void | Promise<void>;
  onClose: () => void;
}) {
  const resolve = useResolveYardBarcode();
  const select = useSelectCountShelf();
  const [step, setStep] = useState<Step>('item');
  const [code, setCode] = useState('');
  const [item, setItem] = useState<{ id: string; name: string } | null>(null);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const [cameraOn, setCameraOn] = useState(false);
  const [cameraNote, setCameraNote] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<number | null>(null);
  const cameraRun = useRef(0);
  const run = useRef(0);
  const scope = useRef({ sessionId, yard: getSelectedYard() });
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const onSelectedRef = useRef(onSelected);
  onSelectedRef.current = onSelected;
  const draftsRef = useRef(hasUnsavedDrafts);
  draftsRef.current = hasUnsavedDrafts;
  const resolveRef = useRef(resolve.mutateAsync);
  resolveRef.current = resolve.mutateAsync;
  const selectRef = useRef(select.mutateAsync);
  selectRef.current = select.mutateAsync;

  const stopCamera = useCallback(() => {
    cameraRun.current += 1;
    if (timerRef.current !== null) { window.clearTimeout(timerRef.current); timerRef.current = null; }
    streamRef.current?.getTracks().forEach(track => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setCameraOn(false);
  }, []);

  const reset = useCallback(() => {
    run.current += 1;
    stopCamera();
    setStep('item'); setItem(null); setCode(''); setError(''); setPending(false);
    window.requestAnimationFrame(() => inputRef.current?.focus());
  }, [stopCamera]);

  // Any session/Yard change invalidates in-flight work.
  useEffect(() => {
    scope.current = { sessionId, yard: getSelectedYard() };
    reset();
  }, [sessionId, reset]);
  useEffect(() => () => { run.current += 1; stopCamera(); }, [stopCamera]);
  useEffect(() => { if (!pending && (step === 'item' || step === 'shelf')) inputRef.current?.focus(); }, [pending, step]);

  const stillCurrent = (token: number) => token === run.current
    && scope.current.sessionId === sessionId && scope.current.yard === getSelectedYard();

  const submitCode = async (raw: string) => {
    const value = raw.trim();
    if (!value || pending) return;
    if (draftsRef.current()) { setError('Save or discard the open count changes before scanning. Scanning will not move unsaved quantities.'); return; }
    const token = ++run.current;
    setPending(true); setError('');
    try {
      const match = await resolveRef.current({ data: { code: value } });
      if (!stillCurrent(token)) return;
      if (step === 'item') {
        if (match.type !== 'item') { setError('That is a shelf label. Scan the INTERNAL SKU label first.'); setCode(''); return; }
        if (!itemsRef.current.some(entry => entry.id === match.id)) { setError('That SKU is not in this Yard\u2019s active catalog. Refresh the catalog or scan another label.'); setCode(''); return; }
        setItem({ id: match.id, name: match.name }); setCode(''); setStep('shelf');
        return;
      }
      if (step === 'shelf' && item) {
        if (match.type !== 'shelf') { setError('That is a SKU label. Scan the INTERNAL SHELF label for where this stock sits.'); setCode(''); return; }
        if (draftsRef.current()) { setError('Save or discard the open count changes before finishing this scan.'); return; }
        setStep('selecting');
        const location = await selectRef.current({ sessionId, data: { itemId: item.id, shelfId: match.id } });
        if (!stillCurrent(token)) return;
        if (draftsRef.current()) { setStep('shelf'); setError('Count changes were started while scanning. Save or discard them, then scan the shelf again.'); return; }
        await onSelectedRef.current({ itemId: item.id, location }, () => stillCurrent(token));
        if (!stillCurrent(token)) return;
        setStep('done');
      }
    } catch {
      if (!stillCurrent(token)) return;
      setStep(current => current === 'selecting' ? 'shelf' : current);
      setError(step === 'item'
        ? 'That code was not recognised in this Yard. Check the label and scan again.'
        : 'The shelf could not be confirmed for this count. The shelf may be retired or the item removed; scan again or reset.');
      setCode('');
    } finally {
      if (token === run.current) setPending(false);
    }
  };
  const submitRef = useRef(submitCode);
  submitRef.current = submitCode;

  const onSubmit = (event: FormEvent) => { event.preventDefault(); void submitCode(code); };

  const startCamera = async () => {
    stopCamera();
    const myRun = cameraRun.current;
    setCameraNote(''); setError('');
    const Ctor = detectorCtor();
    if (!Ctor || !navigator.mediaDevices?.getUserMedia) {
      setCameraNote('This browser does not offer built-in barcode detection. Use a handheld wedge scanner or type the code printed under the bars into the field above.');
      return;
    }
    try {
      const formats = Ctor.getSupportedFormats ? await Ctor.getSupportedFormats() : ['code_128'];
      if (!formats.includes('code_128')) { setCameraNote('This device cannot read CODE128 labels with the camera. Use a wedge scanner or type the code instead.'); return; }
    } catch {
      if (myRun === cameraRun.current) setCameraNote('Camera barcode support could not be checked. Use a wedge scanner or typed code.');
      return;
    }
    if (myRun !== cameraRun.current) return;
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
    } catch (err) {
      if (myRun !== cameraRun.current) return;
      const name = (err as { name?: string })?.name;
      setCameraNote(name === 'NotAllowedError' || name === 'SecurityError'
        ? 'Camera permission was denied. Allow camera access in your browser settings, or use a wedge scanner or typed code.'
        : name === 'NotFoundError' ? 'No camera was found on this device. Use a wedge scanner or typed code.'
        : 'The camera could not be started. Use a wedge scanner or typed code.');
      return;
    }
    if (myRun !== cameraRun.current) { stream.getTracks().forEach(track => track.stop()); return; }
    streamRef.current = stream;
    setCameraOn(true);
    const video = videoRef.current;
    if (!video) { stopCamera(); return; }
    video.srcObject = stream;
    try { await video.play(); } catch { /* autoplay may resolve later */ }
    let detector: DetectorLike;
    try { detector = new Ctor({ formats: ['code_128'] }); }
    catch {
      stopCamera();
      setCameraNote('Camera barcode scanning could not start. Use a wedge scanner or typed code.');
      return;
    }
    const tick = async () => {
      timerRef.current = null;
      if (myRun !== cameraRun.current || !videoRef.current) return;
      try {
        const found = await detector.detect(videoRef.current);
        if (myRun !== cameraRun.current) return;
        const value = found.find(entry => entry.rawValue)?.rawValue;
        if (value) { stopCamera(); setCode(value); void submitRef.current(value); return; }
      } catch { /* frame not ready */ }
      if (myRun === cameraRun.current) timerRef.current = window.setTimeout(() => { void tick(); }, 250);
    };
    timerRef.current = window.setTimeout(() => { void tick(); }, 250);
  };

  const close = () => { run.current += 1; stopCamera(); onClose(); };
  const inputLabel = step === 'shelf' || step === 'selecting' ? 'Step 2: scan the INTERNAL SHELF label' : 'Step 1: scan the INTERNAL SKU label';

  return <div className="space-y-4" data-testid="panel-barcode-scanner">
    <p className="text-sm leading-6 text-[#69736d]">Scan the item first, then its shelf. The count form opens for that item at that shelf, in any area order. Quantities are never filled in for you.</p>
    <ol className="grid gap-2 sm:grid-cols-2" aria-label="Scan progress">
      <li className={`rounded-lg border px-3 py-2 text-sm ${item ? 'border-[#315e45] bg-[#e9f0e6]' : step === 'item' ? 'border-[#d9a247] bg-[#fbf3e2]' : 'border-[#dedbd1] bg-white'}`} data-testid="status-scan-item">
        <span className="mono block text-[10px] uppercase tracking-[.14em] text-[#69736d]">1 · SKU</span>
        <span className="font-semibold [overflow-wrap:anywhere]">{item ? item.name : 'Waiting for SKU label'}</span>
      </li>
      <li className={`rounded-lg border px-3 py-2 text-sm ${step === 'done' ? 'border-[#315e45] bg-[#e9f0e6]' : step === 'shelf' || step === 'selecting' ? 'border-[#d9a247] bg-[#fbf3e2]' : 'border-[#dedbd1] bg-white'}`} data-testid="status-scan-shelf">
        <span className="mono block text-[10px] uppercase tracking-[.14em] text-[#69736d]">2 · Shelf</span>
        <span className="font-semibold">{step === 'done' ? 'Shelf confirmed' : step === 'selecting' ? 'Confirming shelf...' : 'Waiting for shelf label'}</span>
      </li>
    </ol>
    {step !== 'done' && <form onSubmit={onSubmit}>
      <label htmlFor="barcode-scan-input" className="block text-sm font-semibold">{inputLabel}</label>
      <div className="mt-1.5 flex gap-2">
        <span className="relative block flex-1"><ScanLine size={17} className="pointer-events-none absolute left-3 top-3.5 text-[#788079]" aria-hidden="true"/>
          <input id="barcode-scan-input" ref={inputRef} value={code} onChange={e => setCode(e.target.value)} disabled={pending} autoComplete="off" autoCapitalize="off" spellCheck={false} maxLength={100} placeholder="Scan, or type CC1:..." className="form-field !mt-0 mono !pl-10" aria-describedby="barcode-scan-help" data-testid="input-barcode-scan"/></span>
        <Button type="submit" disabled={pending || !code.trim()} className="bg-[#315e45] text-white" data-testid="button-submit-barcode">{pending ? 'Checking...' : 'Enter'}</Button>
      </div>
      <p id="barcode-scan-help" className="mt-1.5 text-xs text-[#69736d]">Handheld scanners type into this field and press Enter automatically.</p>
    </form>}
    {error && <p role="alert" className="rounded-lg border border-[#ddb9ae] bg-[#fbf1ed] px-3 py-2 text-sm text-[#8e3b32]" data-testid="text-scan-error">{error}</p>}
    {step === 'done' && <p role="status" className="rounded-lg border border-[#c6d5c5] bg-[#edf4eb] px-3 py-2 text-sm font-semibold text-[#315e45]" data-testid="text-scan-done">Ready to count. Enter the quantity in the count form and save it.</p>}
    {step !== 'done' && <div className="rounded-lg border border-[#dedbd1] bg-white p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm font-semibold">Camera scanning</span>
        {cameraOn ? <Button type="button" variant="outline" onClick={stopCamera} data-testid="button-stop-camera"><CameraOff size={15}/>Stop camera</Button>
          : <Button type="button" variant="outline" onClick={() => void startCamera()} disabled={pending} data-testid="button-start-camera"><Camera size={15}/>Use camera</Button>}
      </div>
      <video ref={videoRef} muted playsInline className={cameraOn ? 'mt-3 aspect-video w-full rounded-md bg-[#17211f] object-cover' : 'hidden'} aria-label="Camera preview for barcode scanning" data-testid="video-barcode-camera"/>
      {cameraNote && <p role="status" className="mt-2 text-xs leading-5 text-[#866125]" data-testid="text-camera-note">{cameraNote}</p>}
      {!cameraNote && !cameraOn && <p className="mt-1 text-xs text-[#69736d]">Uses the browser's built-in barcode reader where available. Otherwise a wedge scanner or typed code works the same way.</p>}
    </div>}
    <div className="flex flex-wrap justify-end gap-2 border-t border-[#e4e1d8] pt-4">
      <Button type="button" variant="outline" onClick={reset} data-testid="button-reset-scan"><RotateCcw size={15}/>{step === 'done' ? 'Scan another' : 'Start over'}</Button>
      <Button type="button" onClick={close} className="bg-[#21302d] text-white" data-testid="button-close-scanner"><X size={15}/>{step === 'done' ? 'Done' : 'Cancel'}</Button>
    </div>
  </div>;
}
