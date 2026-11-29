import React from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AccountStatusBoundary } from "../../src/components/account-status-boundary";
import { AdminAccountLifecycle } from "../../src/components/admin-account-lifecycle";
import { createYardItem, listYardItems } from "@workspace/api-client-react";
import "../../src/index.css";

const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
Object.assign(window, {
  fixtureCacheSize: () => client.getQueryCache().getAll().length,
  fixtureQueuedWrite: () => createYardItem({ vendor: "Fixture", sku: "QUEUED", description: "Must not send after denial", unitLength: 10, liftSizes: [], images: [] }).catch(() => {}),
});
function ProtectedContent() {
  React.useEffect(() => { client.setQueryData(["protected-retained-data"], "private-inventory"); }, []);
  return <section data-testid="protected-screen">
    <h1>Private inventory · {window.location.pathname}</h1>
    <button onClick={() => void listYardItems().catch(() => {})}>Refresh protected records</button>
  </section>;
}
createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={client}><AccountStatusBoundary>
    {window.location.pathname === "/admin"
      ? <AdminAccountLifecycle onSelect={account => { document.body.dataset.inspected = account.userId; }}/>
      : <ProtectedContent/>}
  </AccountStatusBoundary></QueryClientProvider>,
);
