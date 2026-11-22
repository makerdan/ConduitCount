import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { CatalogItem } from '@workspace/api-client-react';
import { SessionYardMap } from '../../src/components/session-yard-map';
import type { PhotoPinDraft } from '../../src/lib/photo-pin-location';
import '../../src/index.css';

const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
const items: CatalogItem[] = ['1','2'].map(n => ({
  id: `material-${n}`, vendor: 'Map vendor', sku: `SKU-${n}`, description: `Material ${n}`, images: [],
  unitLength: 10, liftSizes: [], idNotes: null, createdAt: '', updatedAt: '',
}));
function Fixture() {
  const [session, setSession] = useState('A');
  const [done, setDone] = useState(false);
  const [request, setRequest] = useState<{ index: number; draft?: PhotoPinDraft }>({ index: 0 });
  const switchSession = (id: string) => { setRequest({ index: 0 }); setSession(id); };
  return <main className="max-w-full p-3"><div className="mb-3 flex flex-wrap gap-3">
    <button onClick={() => switchSession('A')}>Open session A</button>
    <button onClick={() => switchSession('B')}>Open session B</button>
    <button onClick={() => setDone(v => !v)}>Toggle completed</button>
    <button onClick={() => setRequest(previous => ({ index: previous.index + 1,
      draft: { point: { lat: 40, lng: -86 }, yard: 'test-yard', sessionId: session, locationId: `area-${session}`,
        source: 'embedded', photoId: 'test-photo', photoLabel: 'Gallery photo.jpg' },
    }))}>Open photo suggestion</button>
  </div><SessionYardMap key={`${session}:${request.index}`} yard="test-yard" sessionId={session} title={`Count ${session}`} readOnly={done}
    openedFromCapture={request.index > 0} draft={request.draft} onDiscardDraft={() => setRequest(previous => ({ index: previous.index }))}
    items={items} locations={[{ id: `area-${session}`, kind: 'area', name: `Area ${session}`, position: 0 }]}
    activeItemId="material-1" activeLocationId={`area-${session}`}/></main>;
}
localStorage.setItem('pipeyard.activeWorkspaceId', 'test-yard');
createRoot(document.getElementById('root')!).render(<QueryClientProvider client={client}><Fixture/></QueryClientProvider>);
