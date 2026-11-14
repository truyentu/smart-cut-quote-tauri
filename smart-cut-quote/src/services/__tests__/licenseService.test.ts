import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));

import { invoke } from '@tauri-apps/api/core';
import { activateLicense, getLicenseConfig, getLicenseState, recheckLicense, deactivateLicense } from '../licenseService';

const mockedInvoke = vi.mocked(invoke);

describe('licenseService', () => {
  beforeEach(() => mockedInvoke.mockReset());

  it('calls Tauri license_state command', async () => {
    mockedInvoke.mockResolvedValueOnce({ state: 'Trial', started_at: 100, trial_end: 200, days_left: 1 });
    await expect(getLicenseState()).resolves.toEqual({ state: 'Trial', started_at: 100, trial_end: 200, days_left: 1 });
    expect(mockedInvoke).toHaveBeenCalledWith('license_state');
  });

  it('calls Tauri license_config command', async () => {
    mockedInvoke.mockResolvedValueOnce({
      check_interval_seconds: 300,
      fail_closed_on_verify_error: true,
      server_url: 'http://127.0.0.1:8787',
      release_channel: 'dev',
    });
    await expect(getLicenseConfig()).resolves.toEqual({
      check_interval_seconds: 300,
      fail_closed_on_verify_error: true,
      server_url: 'http://127.0.0.1:8787',
      release_channel: 'dev',
    });
    expect(mockedInvoke).toHaveBeenCalledWith('license_config');
  });

  it('trims activation key before invoking license_activate', async () => {
    mockedInvoke.mockResolvedValueOnce({
      state: 'Active',
      license_key: 'SCQ-1',
      plan: 'subscription_1y',
      lease_exp: 200,
      license_exp: 300,
      next_verify_due_at: 250,
    });
    await activateLicense('  scq-1  ');
    expect(mockedInvoke).toHaveBeenCalledWith('license_activate', { key: 'scq-1' });
  });

  it('calls recheck and deactivate commands', async () => {
    mockedInvoke.mockResolvedValue({ state: 'NotActivated' });
    await recheckLicense();
    await deactivateLicense();
    expect(mockedInvoke).toHaveBeenNthCalledWith(1, 'license_recheck');
    expect(mockedInvoke).toHaveBeenNthCalledWith(2, 'license_deactivate');
  });
});
