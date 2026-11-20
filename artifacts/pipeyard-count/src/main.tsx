import { createRoot } from 'react-dom/client';
import { configureProcessTrace } from '@workspace/api-client-react';

import App from './App';
import { ErrorBoundary } from '@/components/error-boundary';

import './index.css';

if (import.meta.env.DEV && !import.meta.env.PROD) {
  try {
    configureProcessTrace(true, sessionStorage.getItem('pipeyard.processDebug') === '1',
      event => console.debug('[pipeyard-process]', event));
  } catch { /* Storage can be blocked in an embedded preview. */ }
}

createRoot(document.getElementById('root')!, {
  // Keeps caught errors off reportError(), which would raise the dev overlay.
  onCaughtError: (error, errorInfo) => {
    console.error(error, errorInfo.componentStack);
  },
}).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>,
);
