import { getAppPlatform } from '../platform';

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
  | {
      state: 'PendingZalo';
      zalo_verify_code: string;
      zalo_contact_phone: string;
      phone_display: string;
      company_name: string;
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

export const getLicenseState = () => getAppPlatform().license.getState();

export const getLicenseConfig = () => getAppPlatform().license.getConfig();

export const activateLicense = (key: string) =>
  getAppPlatform().license.activate(key.trim());

export const recheckLicense = () => getAppPlatform().license.recheck();

export const deactivateLicense = () => getAppPlatform().license.deactivate();

export function isLicenseBlocking(state: LicenseState | null): boolean {
  if (!state) return true;
  return (
    state.state === 'NotActivated' ||
    state.state === 'PendingZalo' ||
    state.state === 'Expired' ||
    state.state === 'Blocked'
  );
}
