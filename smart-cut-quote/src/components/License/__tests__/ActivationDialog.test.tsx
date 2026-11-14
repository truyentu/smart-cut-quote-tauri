import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../../i18n', () => ({
  useI18n: () => ({
    t: {
      common: { cancel: 'Cancel' },
      license: {
        activationTitle: 'Activate Smart Cut Quote',
        activationDesc: 'Enter your license key to continue using the desktop app.',
        enterKey: 'License key',
        activate: 'Activate',
        activating: 'Activating...',
        recheck: 'Recheck license',
        checking: 'Checking...',
        invalidKey: 'License activation failed. Check the key or network connection.',
        blockedNeedsOnline: 'Connect to the license server to continue.',
        enterNewKeyOptional: 'Or enter a new key if you want to switch license.',
      },
    },
  }),
}));

const serviceMocks = vi.hoisted(() => ({ activateLicense: vi.fn(), recheckLicense: vi.fn() }));
vi.mock('../../../services/licenseService', () => ({
  activateLicense: serviceMocks.activateLicense,
  recheckLicense: serviceMocks.recheckLicense,
}));

import ActivationDialog from '../ActivationDialog';

describe('ActivationDialog', () => {
  it('submits entered key and returns activated state', async () => {
    const state = { state: 'Active', license_key: 'SCQ-1', plan: 'subscription_1y', lease_exp: 1, license_exp: 2, next_verify_due_at: 3 } as const;
    serviceMocks.activateLicense.mockResolvedValueOnce(state);
    const onActivated = vi.fn();

    render(<ActivationDialog open onActivated={onActivated} />);
    fireEvent.change(screen.getByLabelText('License key'), { target: { value: 'SCQ-1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Activate' }));

    await waitFor(() => expect(serviceMocks.activateLicense).toHaveBeenCalledWith('SCQ-1'));
    expect(onActivated).toHaveBeenCalledWith(state);
  });

  it('rechecks cached license without requiring key entry', async () => {
    const state = { state: 'Active', license_key: 'SCQ-1', plan: 'subscription_1y', lease_exp: 1, license_exp: 2, next_verify_due_at: 3 } as const;
    serviceMocks.recheckLicense.mockResolvedValueOnce(state);
    const onActivated = vi.fn();

    render(<ActivationDialog open onActivated={onActivated} canRecheck blockingReason="network error" />);
    fireEvent.click(screen.getByRole('button', { name: 'Recheck license' }));

    await waitFor(() => expect(serviceMocks.recheckLicense).toHaveBeenCalled());
    expect(onActivated).toHaveBeenCalledWith(state);
  });
});
