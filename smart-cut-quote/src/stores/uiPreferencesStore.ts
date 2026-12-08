/**
 * UI Preferences Store (Zustand + localStorage)
 * Holds local-only UX preferences such as Smart Hover Tooltips & Workflow Hints.
 */

import { create } from 'zustand';

export const WORKFLOW_HINTS_STORAGE_KEY = 'smartcut_show_workflow_hints_v1';

export function readStoredWorkflowHintsEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = window.localStorage.getItem(WORKFLOW_HINTS_STORAGE_KEY);
    if (raw === null) return true; // Default ON for new & existing users
    return raw !== 'false' && raw !== '0';
  } catch {
    return true;
  }
}

function writeStoredWorkflowHintsEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(WORKFLOW_HINTS_STORAGE_KEY, enabled ? 'true' : 'false');
  } catch {
    // Ignore storage quota or sandbox errors
  }
}

export interface UiPreferencesState {
  showWorkflowHints: boolean;
  setShowWorkflowHints: (enabled: boolean) => void;
  toggleWorkflowHints: () => void;
  hydrateFromStorage: () => void;
}

export const useUiPreferencesStore = create<UiPreferencesState>((set) => ({
  showWorkflowHints: readStoredWorkflowHintsEnabled(),

  setShowWorkflowHints: (enabled: boolean) => {
    writeStoredWorkflowHintsEnabled(enabled);
    set({ showWorkflowHints: enabled });
  },

  toggleWorkflowHints: () => {
    set((state) => {
      const next = !state.showWorkflowHints;
      writeStoredWorkflowHintsEnabled(next);
      return { showWorkflowHints: next };
    });
  },

  hydrateFromStorage: () => {
    set({ showWorkflowHints: readStoredWorkflowHintsEnabled() });
  },
}));
