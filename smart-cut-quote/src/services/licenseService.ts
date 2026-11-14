import { invoke } from '@tauri-apps/api/core';

export type LicenseState =
  | {
      state: 'Active';
      license_key: string;
      plan: string;
      lease_exp: number;
      license_exp: number;
      next_verify_due_at: number;
    }
  | {
      state: 'Trial';
      started_at: number;
      trial_end: number;
      days_left: number;
    }
  | { state: 'NotActivated' }
  | { state: 'Expired'; reason: string }
  | { state: 'Blocked'; reason: string };

export interface LicenseConfig {
  check_interval_seconds: number;
  fail_closed_on_verify_error: boolean;
  server_url: string;
  release_channel: string;
}

export const getLicenseState = () => invoke<LicenseState>('license_state');

export const getLicenseConfig = () => invoke<LicenseConfig>('license_config');

export const activateLicense = (key: string) =>
  invoke<LicenseState>('license_activate', { key: key.trim() });

export const recheckLicense = () => invoke<LicenseState>('license_recheck');

export const deactivateLicense = () => invoke<LicenseState>('license_deactivate');

export function isLicenseBlocking(state: LicenseState | null): boolean {
  // TODO: restore after testing
  return false;
  // return state?.state === 'NotActivated' || state?.state === 'Expired' || state?.state === 'Blocked';
}
