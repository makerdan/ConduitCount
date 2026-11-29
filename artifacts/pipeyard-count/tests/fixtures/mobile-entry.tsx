import React from 'react';
import { createRoot } from 'react-dom/client';
import App from '../../src/App';
import { configureProcessTrace } from '@workspace/api-client-react';
import '../../src/index.css';

// These existing suites exercise approved-user inventory/layout behavior.
// Keep this explicit HTTP fixture out of the production entry. Restrictive
// states and real denial propagation are covered by account-lifecycle.test.mjs.
const fixtureFetch = window.fetch.bind(window);
window.fetch = (input, init) => {
  const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  if (new URL(raw, window.location.href).pathname === '/api/account/status') {
    return Promise.resolve(new Response(JSON.stringify({ status: 'active', version: 1 }), {
      headers: { 'Content-Type': 'application/json' },
    }));
  }
  return fixtureFetch(input, init);
};

if (import.meta.env.DEV && sessionStorage.getItem('pipeyard.processDebug') === '1') {
  configureProcessTrace(true, true, event => console.debug('[pipeyard-process]', event));
}
createRoot(document.getElementById('root')!).render(<App/>);
