import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { CatalogItem } from '@workspace/api-client-react';
import { SessionYardMap } from '../../src/components/session-yard-map';
import '../../src/index.css';

const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
const items: CatalogItem[] = ['1','2'].map(n => ({
  id: `material-${n}`, vendor: 'Map vendor', sku: `SKU-${n}`, description: `Material ${n}`, images: [],
  unitLength: 10, liftSizes: [], idNotes: null, createdAt: '', updatedAt: '',
}));
function Fixture() {
  const [session, setSession] = useState('A');
  const [done, setDone] = useState(false);
  return <main className="max-w-full p-3"><div className="mb-3 flex flex-wrap gap-3">
    <button onClick={() => setSession('A')}>Open session A</button>
    <button onClick={() => setSession('B')}>Open session B</button>
    <button onClick={() => setDone(v => !v)}>Toggle completed</button>
  </div><SessionYardMap key={session} yard="test-yard" sessionId={session} title={`Count ${session}`} readOnly={done}
    items={items} locations={[{ id: `area-${session}`, kind: 'area', name: `Area ${session}`, position: 0 }]}
    activeItemId="material-1" activeLocationId={`area-${session}`}/></main>;
}
createRoot(document.getElementById('root')!).render(<QueryClientProvider client={client}><Fixture/></QueryClientProvider>);
