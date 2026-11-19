import { useState } from 'react';
import { getSelectedYard } from '@workspace/api-client-react';
import { Link2 } from 'lucide-react';
import { photoReviewPath } from '@/lib/photo-review-link';

export function CopyPhotoReviewLink({ sessionId, setId, title }: {
  sessionId: string; setId: string; title: string;
}) {
  const [result, setResult] = useState<{ copied: true } | { copied: false; url: string }>();
  const copy = async () => {
    const path = photoReviewPath(getSelectedYard(), sessionId, setId);
    const url = new URL(`${import.meta.env.BASE_URL.replace(/\/$/, '')}${path}`, window.location.origin).href;
    try {
      await navigator.clipboard.writeText(url);
      setResult({ copied: true });
    } catch {
      setResult({ copied: false, url });
    }
  };

  return <div className="mt-1 px-1">
    <button type="button" onClick={() => void copy()} aria-label={`Copy review link for ${title}`}
      className="inline-flex min-h-10 items-center gap-1.5 rounded-md px-2 text-xs font-bold text-[#315e45] hover:bg-[#edf2e9] focus-ring"
      data-testid={`button-copy-photo-review-link-${setId}`}><Link2 size={15} aria-hidden="true"/>Copy review link</button>
    {result?.copied && <p role="status" className="px-2 text-xs text-[#315e45]" data-testid={`status-photo-review-link-${setId}`}>Link copied. Only people with Yard access can open it.</p>}
    {result?.copied === false && <label className="block px-2 text-xs text-[#59655e]">
      Clipboard unavailable. Copy this private link:
      <input readOnly value={result.url} onFocus={event => event.currentTarget.select()} className="form-field"
        data-testid={`input-photo-review-link-${setId}`}/>
    </label>}
  </div>;
}
