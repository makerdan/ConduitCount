import React from 'react';
import { createRoot } from 'react-dom/client';
import App from '../../src/App';
import { configureProcessTrace } from '@workspace/api-client-react';
import '../../src/index.css';

if (import.meta.env.DEV && sessionStorage.getItem('pipeyard.processDebug') === '1') {
  configureProcessTrace(true, true, event => console.debug('[pipeyard-process]', event));
}
createRoot(document.getElementById('root')!).render(<App/>);
