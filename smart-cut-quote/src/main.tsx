import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { initDatabase } from '@smart-cut/core/database/connection';
import { initFileService } from '@smart-cut/core/platform';
import { tauriDatabase } from './platform/TauriDatabase';
import { tauriFileService } from './platform/TauriFileService';

// Initialize platform adapters BEFORE React renders
initDatabase(tauriDatabase);
initFileService(tauriFileService);

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
