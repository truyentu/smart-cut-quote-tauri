import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const licenseMocks = vi.hoisted(() => ({
  getLicenseState: vi.fn(),
  getLicenseConfig: vi.fn(),
  activateLicense: vi.fn(),
  recheckLicense: vi.fn(),
  deactivateLicense: vi.fn(),
}));

vi.mock('../../pages/Dashboard', () => ({
  default: () => <div data-testid="protected-dashboard">Protected Dashboard</div>,
}));
vi.mock('../../pages/MiniCad', () => ({
  default: () => <div data-testid="protected-minicad">Protected MiniCad</div>,
}));
vi.mock('../../pages/ClientSelection', () => ({ default: () => <div /> }));
vi.mock('../../pages/FileUpload', () => ({ default: () => <div /> }));
vi.mock('../../pages/PartLibrary', () => ({ default: () => <div /> }));
vi.mock('../../pages/Nesting', () => ({ default: () => <div /> }));
vi.mock('../../pages/Summary', () => ({ default: () => <div /> }));
vi.mock('../../pages/Settings', () => ({ default: () => <div /> }));
vi.mock('../../pages/Reports', () => ({ default: () => <div /> }));
vi.mock('../../components/Layout/AppLayout', () => ({
  default: ({ children }: { children: any }) => <div data-testid="app-layout">{children}</div>,
}));
vi.mock('@mui/x-data-grid/locales', () => ({ viVN: {}, enUS: {} }));
vi.mock('../feedbackService', () => ({
  installGlobalCrashListeners: () => () => {},
  reportCrashSilently: vi.fn(),
}));

vi.mock('../licenseService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../licenseService')>();
  return {
    ...actual,
    getLicenseState: licenseMocks.getLicenseState,
    getLicenseConfig: licenseMocks.getLicenseConfig,
    activateLicense: licenseMocks.activateLicense,
    recheckLicense: licenseMocks.recheckLicense,
    deactivateLicense: licenseMocks.deactivateLicense,
  };
});

import { isLicenseBlocking, type LicenseState } from '../licenseService';
import ActivationDialog from '../../components/License/ActivationDialog';
import App from '../../App';

describe('CRIT-01 — Frontend License Gate & Trial Activation Dialog', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    window.history.pushState({}, '', '/');
    licenseMocks.getLicenseConfig.mockResolvedValue({
      check_interval_seconds: 604800,
      fail_closed_on_verify_error: false,
      server_url: 'https://smartcut-license.truyentungoc.workers.dev',
      release_channel: 'production',
    });
  });

  afterEach(() => {
    cleanup();
  });

  it('evaluates isLicenseBlocking accurately across null and all 5 LicenseState variants', () => {
    expect(isLicenseBlocking(null)).toBe(true);
    expect(isLicenseBlocking({ state: 'NotActivated' })).toBe(true);
    expect(isLicenseBlocking({ state: 'Expired', reason: 'Hết hạn thuê bao' })).toBe(true);
    expect(isLicenseBlocking({ state: 'Blocked', reason: 'Bị thu hồi' })).toBe(true);

    expect(
      isLicenseBlocking({
        state: 'Trial',
        started_at: 1000,
        trial_end: 605800,
        days_left: 7,
      }),
    ).toBe(false);

    expect(
      isLicenseBlocking({
        state: 'Active',
        license_key: 'SCQ-TEST-0001',
        plan: 'yearly',
        lease_exp: 2000,
        license_exp: 999999,
        next_verify_due_at: 1900,
      }),
    ).toBe(false);
  });

  it('allows closing ActivationDialog when blocking=false (Trial/Active) and prevents closing when blocking=true', () => {
    const onClose = vi.fn();
    const { rerender } = render(
      <ActivationDialog
        open={true}
        blocking={false}
        onClose={onClose}
        onActivated={vi.fn()}
      />,
    );

    const closeBtn = screen.getByRole('button', { name: /đóng|close/i });
    fireEvent.click(closeBtn);
    expect(onClose).toHaveBeenCalledTimes(1);

    onClose.mockClear();
    rerender(
      <ActivationDialog
        open={true}
        blocking={true}
        onClose={onClose}
        onActivated={vi.fn()}
      />,
    );

    expect(screen.queryByRole('button', { name: /đóng|close/i })).not.toBeInTheDocument();
  });

  it('does not mount protected routes while license check is pending or when NotActivated/Blocked', async () => {
    let resolveInitialCheck!: (s: LicenseState) => void;
    licenseMocks.getLicenseState.mockImplementation(
      () =>
        new Promise<LicenseState>((resolve) => {
          resolveInitialCheck = resolve;
        }),
    );

    render(<App />);
    // Pending initial license check: protected routes MUST NOT be mounted
    expect(screen.queryByTestId('protected-dashboard')).not.toBeInTheDocument();

    // Resolve to NotActivated: protected routes STILL MUST NOT be mounted, ActivationDialog MUST open
    resolveInitialCheck({ state: 'NotActivated' });
    await waitFor(() => {
      expect(screen.getByRole('dialog')).toBeInTheDocument();
    });
    expect(screen.queryByTestId('protected-dashboard')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /đóng|close/i })).not.toBeInTheDocument();
  });

  it('blocks /cad MiniCad route as well when license is Blocked', async () => {
    window.history.pushState({}, '', '/cad');
    licenseMocks.recheckLicense.mockResolvedValue({
      state: 'Blocked',
      reason: 'License bị từ chối bởi máy chủ: revoked',
    });

    render(<App />);
    await waitFor(() => {
      expect(screen.getByRole('dialog')).toBeInTheDocument();
    });
    expect(screen.queryByTestId('protected-minicad')).not.toBeInTheDocument();
    expect(screen.getByText(/revoked/i)).toBeInTheDocument();
  });

  it('allows Trial user to open ActivationDialog from TrialBanner and close it back to workspace', async () => {
    licenseMocks.recheckLicense.mockResolvedValue({
      state: 'Trial',
      started_at: 1000,
      trial_end: 605800,
      days_left: 5,
    });

    render(<App />);
    await waitFor(() => {
      expect(screen.getByTestId('protected-dashboard')).toBeInTheDocument();
    });

    // Click Activate button in TrialBanner
    const activateBannerBtn = screen.getByRole('button', { name: /kích hoạt|activate/i });
    fireEvent.click(activateBannerBtn);

    await waitFor(() => {
      expect(screen.getByRole('dialog')).toBeInTheDocument();
    });

    // Trial user can close the dialog without getting trapped
    const closeBtn = screen.getByRole('button', { name: /đóng|close/i });
    fireEvent.click(closeBtn);

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(screen.getByTestId('protected-dashboard')).toBeInTheDocument();
  });

  it('uses getLicenseState startup fast-path without forcing online recheckLicense on launch', async () => {
    licenseMocks.getLicenseState.mockResolvedValue({
      state: 'Active',
      license_key: 'SCQ-FAST-0001',
      plan: 'yearly',
      lease_exp: 900_000,
      license_exp: 9_999_999,
      next_verify_due_at: 800_000,
    });

    render(<App />);
    await waitFor(() => {
      expect(screen.getByTestId('protected-dashboard')).toBeInTheDocument();
    });
    expect(licenseMocks.getLicenseState).toHaveBeenCalledTimes(1);
    expect(licenseMocks.recheckLicense).not.toHaveBeenCalled();
  });

  it('locks protected routes within <= 1 hour on a 24/7 machine when Trial/License expires even if check_interval_seconds is 7 days', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      licenseMocks.getLicenseState
        .mockResolvedValueOnce({
          state: 'Trial',
          started_at: 1000,
          trial_end: 2000,
          days_left: 1,
        })
        .mockResolvedValue({
          state: 'NotActivated',
        });

      render(<App />);
      await waitFor(() => {
        expect(screen.getByTestId('protected-dashboard')).toBeInTheDocument();
      });

      // Advance 1 hour + 1 second (well below the 7-day 604800s check_interval_seconds!)
      await act(async () => {
        await vi.advanceTimersByTimeAsync(3_601_000);
      });

      await waitFor(() => {
        expect(screen.getByRole('dialog')).toBeInTheDocument();
      });
      expect(screen.queryByTestId('protected-dashboard')).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
});
