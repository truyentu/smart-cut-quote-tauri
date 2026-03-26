import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { initDatabase } from '@smart-cut/core/database/connection';
import { tauriDatabase } from './platform/TauriDatabase';

// Initialize platform adapters BEFORE React renders
initDatabase(tauriDatabase);

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
