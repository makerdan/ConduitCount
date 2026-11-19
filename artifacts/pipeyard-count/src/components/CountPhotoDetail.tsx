import { useState } from 'react';
import type { CountPhotoPlacement } from '@workspace/api-client-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { ArrowLeft, ArrowRight, Minus, Plus } from 'lucide-react';

export function CountPhotoDetail({ photos, initialIndex, title, imageUrl, onClose }: {
  photos: CountPhotoPlacement[];
  initialIndex: number;
  title: string;
  imageUrl: (path: string) => string;
  onClose: () => void;
}) {
  const [index, setIndex] = useState(initialIndex);
  const [zoom, setZoom] = useState(1);
  const [failed, setFailed] = useState(false);
  const photo = photos[index];
  if (!photo) return null;
  const move = (next: number) => { setIndex(next); setFailed(false); setZoom(1); };

  return <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
    <DialogContent className="w-[96vw] max-w-[960px] bg-[#fbfaf6] p-4 sm:p-6" data-testid="dialog-count-photo-detail">
      <div className="min-w-0 pr-8">
        <DialogTitle className="brand break-words">{title}</DialogTitle>
        <DialogDescription>Photo {index + 1} of {photos.length}. Zoom and scroll to inspect details without changing the layout.</DialogDescription>
      </div>
      <div className="flex flex-wrap justify-between gap-2">
        <div className="flex gap-2">
          <Button type="button" variant="outline" disabled={index === 0} onClick={() => move(index - 1)} aria-label="Previous photo" data-testid="button-previous-detail-photo"><ArrowLeft size={16}/></Button>
          <Button type="button" variant="outline" disabled={index + 1 === photos.length} onClick={() => move(index + 1)} aria-label="Next photo" data-testid="button-next-detail-photo"><ArrowRight size={16}/></Button>
        </div>
        <div className="flex items-center gap-2">
          <Button type="button" variant="outline" disabled={zoom === 1} onClick={() => setZoom(zoom - 0.5)} aria-label="Zoom out" data-testid="button-zoom-out-detail-photo"><Minus size={16}/></Button>
          <Button type="button" variant="outline" onClick={() => setZoom(1)} aria-label="Reset photo zoom" data-testid="button-reset-detail-zoom">{zoom * 100}%</Button>
          <Button type="button" variant="outline" disabled={zoom === 4} onClick={() => setZoom(zoom + 0.5)} aria-label="Zoom in" data-testid="button-zoom-in-detail-photo"><Plus size={16}/></Button>
        </div>
      </div>
      <div key={photo.objectPath} tabIndex={0} aria-label="Scrollable photo detail" className="max-h-[56dvh] min-h-24 overflow-auto rounded-lg bg-[#24332d] focus-ring" data-testid="pane-count-photo-detail">
        {failed ? <p role="alert" className="p-4 text-sm text-white">This photo could not be loaded. Check your connection and Yard access.</p> :
          <img key={photo.objectPath} src={imageUrl(photo.objectPath)} alt={`Detail photo ${index + 1}`} onError={() => setFailed(true)}
            className="block h-auto max-w-none" style={{ width: `${zoom * 100}%` }} data-testid="img-count-photo-detail"/>}
      </div>
    </DialogContent>
  </Dialog>;
}
