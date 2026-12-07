import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { bootstrapPlatform } from './platform';
import { enforceOfficialWebRuntime } from './platform/web/domainGuard';

async function start() {
  if (!enforceOfficialWebRuntime()) {
    return;
  }
  await bootstrapPlatform();
  ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  );
}

void start();
