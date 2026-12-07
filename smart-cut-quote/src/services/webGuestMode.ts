import { useSyncExternalStore } from 'react';
import { isWebPlatform } from '../platform';
import {
  loadStoredSaasSession,
  subscribeSaasSession,
  type StoredSaasSession,
} from '../platform/web/saasApiClient';
import type { LicenseState } from './licenseService';

export type WebGuestMode = 'none' | 'guest' | 'pending_zalo';

export type WebGuestPromptReason =
  | 'header_cta'
  | 'view_price'
  | 'export_pdf'
  | 'export_excel'
  | 'copy_zalo'
  | 'export_jobsheet'
  | 'export_dxf'
  | 'edit_cost'
  | 'minicad_export'
  | 'export_report'
  | 'step_guest_limit'
  | 'session_expired'
  | 'pending_zalo_badge';

export interface WebGuestPromptRequest {
  reason?: WebGuestPromptReason;
  initialTab?: 'register' | 'login';
  notice?: string;
}

export const WEB_AUTH_MODAL_EVENT = 'smartcut-open-web-auth-modal';

let syncedLicenseState: LicenseState | null | undefined = undefined;
let authModalOpenFlag = false;
const modeListeners = new Set<() => void>();
const modalOpenListeners = new Set<() => void>();

function notifyModeListeners(): void {
  for (const listener of modeListeners) {
    try {
      listener();
    } catch {
      // Ignore subscriber errors
    }
  }
}

function notifyModalOpenListeners(): void {
  for (const listener of modalOpenListeners) {
    try {
      listener();
    } catch {
      // Ignore subscriber errors
    }
  }
}

subscribeSaasSession((_session: StoredSaasSession | null) => {
  notifyModeListeners();
});

export function setWebGuestLicenseState(state: LicenseState | null): void {
  syncedLicenseState = state;
  notifyModeListeners();
}

export function resetWebGuestModeForTests(): void {
  syncedLicenseState = undefined;
  authModalOpenFlag = false;
  notifyModeListeners();
  notifyModalOpenListeners();
}

export function resolveWebGuestModeFromLicense(state: LicenseState | null): WebGuestMode {
  if (!isWebPlatform()) {
    return 'none';
  }
  if (!state) {
    return 'none';
  }
  if (state.state === 'NotActivated') {
    return 'guest';
  }
  if (state.state === 'PendingZalo') {
    return 'pending_zalo';
  }
  return 'none';
}

/**
 * Single source of truth for Web SaaS Guest / PendingZalo preview restriction.
 * - Desktop Windows (`.EXE` / `.MSI`): ALWAYS returns `'none'` (never hides prices or locks exports).
 * - Web SaaS: returns `'guest'` when unauthenticated (`NotActivated`) or `'pending_zalo'` while
 *   awaiting Zalo approval; returns `'none'` for `Trial`, `Active`, `Expired`, and `Blocked`.
 */
export function getWebGuestMode(): WebGuestMode {
  if (!isWebPlatform()) {
    return 'none';
  }

  if (syncedLicenseState !== undefined) {
    return resolveWebGuestModeFromLicense(syncedLicenseState);
  }

  // Fallback when a page/component is rendered standalone without <App /> (e.g. unit tests)
  const session = loadStoredSaasSession();
  if (!session) {
    return 'guest';
  }
  if (
    session.me.license.status === 'PendingZalo' ||
    session.me.verification?.status === 'pending_zalo'
  ) {
    return 'pending_zalo';
  }
  return 'none';
}

export function isWebGuestRestricted(): boolean {
  return getWebGuestMode() !== 'none';
}

export function getWebPendingZaloCode(): string | null {
  if (!isWebPlatform()) {
    return null;
  }
  if (syncedLicenseState !== undefined) {
    return syncedLicenseState?.state === 'PendingZalo'
      ? syncedLicenseState.zalo_verify_code || null
      : null;
  }
  const session = loadStoredSaasSession();
  if (
    session &&
    (session.me.license.status === 'PendingZalo' ||
      session.me.verification?.status === 'pending_zalo')
  ) {
    return session.me.verification?.zalo_verify_code || null;
  }
  return null;
}

export function useWebPendingZaloCode(): string | null {
  return useSyncExternalStore(
    subscribeWebGuestMode,
    getWebPendingZaloCode,
    getWebPendingZaloCode,
  );
}

export function subscribeWebGuestMode(listener: () => void): () => void {
  modeListeners.add(listener);
  return () => {
    modeListeners.delete(listener);
  };
}

export function useWebGuestMode(): WebGuestMode {
  return useSyncExternalStore(subscribeWebGuestMode, getWebGuestMode, getWebGuestMode);
}

export function setWebAuthModalOpen(open: boolean): void {
  if (authModalOpenFlag === open) return;
  authModalOpenFlag = open;
  notifyModalOpenListeners();
}

export function isWebAuthModalOpen(): boolean {
  return authModalOpenFlag;
}

export function subscribeWebAuthModalOpen(listener: () => void): () => void {
  modalOpenListeners.add(listener);
  return () => {
    modalOpenListeners.delete(listener);
  };
}

export function useWebAuthModalOpen(): boolean {
  return useSyncExternalStore(
    subscribeWebAuthModalOpen,
    isWebAuthModalOpen,
    isWebAuthModalOpen,
  );
}

export function openWebAuthModal(request: WebGuestPromptRequest = {}): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent<WebGuestPromptRequest>(WEB_AUTH_MODAL_EVENT, { detail: request }),
  );
}

export function subscribeWebAuthModal(
  listener: (request: WebGuestPromptRequest) => void,
): () => void {
  if (typeof window === 'undefined') {
    return () => {};
  }
  const handler = (event: Event) => {
    const custom = event as CustomEvent<WebGuestPromptRequest>;
    listener(custom.detail ?? {});
  };
  window.addEventListener(WEB_AUTH_MODAL_EVENT, handler);
  return () => {
    window.removeEventListener(WEB_AUTH_MODAL_EVENT, handler);
  };
}
