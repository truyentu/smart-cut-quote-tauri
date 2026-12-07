import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const licenseMocks = vi.hoisted(() => ({
  getLicenseState: vi.fn(),
  getLicenseConfig: vi.fn(),
  activateLicense: vi.fn(),
  recheckLicense: vi.fn(),
  deactivateLicense: vi.fn(),
}));

const quoteSvcMocks = vi.hoisted(() => ({
  saveQuote: vi.fn(),
  updateSavedQuote: vi.fn(),
  loadQuote: vi.fn(),
  getAllSavedQuotes: vi.fn().mockResolvedValue([]),
  deleteSavedQuote: vi.fn(),
}));

vi.mock('../../pages/Dashboard', () => ({
  default: () => <div data-testid="web-dashboard">Web Dashboard</div>,
}));
vi.mock('../../pages/MiniCad', () => ({
  default: () => <div data-testid="web-minicad">Web MiniCad</div>,
}));
vi.mock('../../pages/ClientSelection', () => ({ default: () => <div /> }));
vi.mock('../../pages/FileUpload', () => ({ default: () => <div /> }));
vi.mock('../../pages/PartLibrary', () => ({ default: () => <div /> }));
vi.mock('../../pages/Nesting', () => ({ default: () => <div /> }));
vi.mock('../../pages/Summary', () => ({ default: () => <div /> }));
vi.mock('../../pages/Settings', () => ({ default: () => <div /> }));
vi.mock('../../pages/Reports', () => ({ default: () => <div /> }));
vi.mock('@mui/x-data-grid/locales', () => ({ viVN: {}, enUS: {} }));
vi.mock('../../services/feedbackService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../services/feedbackService')>();
  return {
    ...actual,
    installGlobalCrashListeners: () => () => {},
    reportCrashSilently: vi.fn(),
  };
});
vi.mock('../../services/database', () => ({
  getCompanyInfo: vi.fn().mockResolvedValue({ company_name: 'Xưởng Cơ Khí Laser VN' }),
  getDatabase: vi.fn().mockResolvedValue({}),
}));
vi.mock('../../services/quoteService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../services/quoteService')>();
  return {
    ...actual,
    saveQuote: quoteSvcMocks.saveQuote,
    updateSavedQuote: quoteSvcMocks.updateSavedQuote,
    loadQuote: quoteSvcMocks.loadQuote,
    getAllSavedQuotes: quoteSvcMocks.getAllSavedQuotes,
    deleteSavedQuote: quoteSvcMocks.deleteSavedQuote,
  };
});
vi.mock('../../services/licenseService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../services/licenseService')>();
  return {
    ...actual,
    getLicenseState: licenseMocks.getLicenseState,
    getLicenseConfig: licenseMocks.getLicenseConfig,
    activateLicense: licenseMocks.activateLicense,
    recheckLicense: licenseMocks.recheckLicense,
    deactivateLicense: licenseMocks.deactivateLicense,
  };
});

import App from '../../App';
import { useI18n } from '../../i18n';
import { useQuoteStore } from '../../stores/quoteStore';
import { setPlatformModeForTests, setWebCloudSyncManagerForTests } from '../index';
import type { CloudSyncManager, CloudSyncState } from '../web/CloudSyncManager';
import {
  saveStoredSaasSession,
  setSaasApiBaseUrlForTests,
  type SaasMeResponse,
} from '../web/saasApiClient';
import {
  TrialDailyLimitError,
  getMsUntilNextVietnamMidnight,
  getVietnamDateKeyFromSec,
  resolveDisplayDailyUsage,
} from '../../services/webTrialUsageService';

function createFakeSyncManager(initial?: Partial<CloudSyncState>) {
  const state: CloudSyncState = {
    status: 'synced',
    workspaceId: 'ws_phone_1',
    revision: 1,
    hasPendingChanges: false,
    isSyncing: false,
    lastSyncedAt: Date.now(),
    lastError: null,
    conflict: null,
    storageUsedBytes: 1024,
    storageQuotaBytes: 524_288_000,
    ...initial,
  };
  return {
    getState: () => ({ ...state }),
    subscribe: () => () => {},
    loginAccount: vi.fn(),
    registerAccount: vi.fn(),
    syncNow: vi.fn().mockResolvedValue(undefined),
  } as unknown as CloudSyncManager & {
    loginAccount: ReturnType<typeof vi.fn>;
    registerAccount: ReturnType<typeof vi.fn>;
  };
}

function makeTrialMe(overrides?: {
  status?: 'Active' | 'Trial' | 'PendingZalo';
  quotesUsed?: number;
  minicadUsed?: number;
  unlimited?: boolean;
  serverTimeSec?: number;
  dateVn?: string;
}): SaasMeResponse {
  const nowSec = overrides?.serverTimeSec ?? Math.floor(Date.now() / 1000);
  const status = overrides?.status ?? 'Trial';
  const unlimited = overrides?.unlimited ?? status === 'Active';
  const dateVn = overrides?.dateVn ?? getVietnamDateKeyFromSec(nowSec);
  const nextDayVn = getVietnamDateKeyFromSec(nowSec + 86_400);
  return {
    user: {
      id: 'u_phone_1',
      email: null,
      company_name: 'Xưởng Laser Hùng Vương',
      phone: '0912345678',
      phone_e164: '+84912345678',
      phone_display: '0912345678',
      lead_status: status === 'PendingZalo' ? 'pending_zalo' : status === 'Active' ? 'paid' : 'trial_active',
    },
    license: {
      key: 'SCQ-WEB-PH01',
      plan: status === 'Active' ? 'subscription_1y' : status === 'PendingZalo' ? 'trial_pending' : 'trial_30d',
      status,
      issued_at: nowSec,
      expires_at: status === 'PendingZalo' ? nowSec : nowSec + 30 * 86400,
      days_left: status === 'PendingZalo' ? 0 : 30,
      revoked: false,
    },
    verification: {
      status: status === 'PendingZalo' ? 'pending_zalo' : 'verified',
      zalo_verify_code: 'SC-7K4M',
      zalo_contact_phone: '0377472967',
      verified_at: status === 'PendingZalo' ? null : nowSec,
    },
    daily_usage: {
      date_vn: dateVn,
      quotes_used: overrides?.quotesUsed ?? 0,
      quotes_limit: 5,
      minicad_used: overrides?.minicadUsed ?? 0,
      minicad_limit: 5,
      unlimited,
      reset_at_vn: `${nextDayVn}T00:00:00+07:00`,
    },
    workspace: {
      id: 'ws_phone_1',
      db_revision: 1,
      db_sha256: null,
      db_size_bytes: 0,
      storage_used_bytes: 0,
      storage_quota_bytes: 524_288_000,
      updated_at: nowSec,
    },
    server_time: nowSec,
  };
}

describe('Phase 4 Web SaaS Phone Registration, Zalo Waiting Screen, Password Reset & 5/5 Daily Quota', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.clearAllMocks();
    licenseMocks.recheckLicense.mockReset();
    localStorage.clear();
    useI18n.getState().setLanguage('vi');
    useQuoteStore.getState().resetQuote();
    window.history.pushState({}, '', '/');
    setPlatformModeForTests('web');
    setSaasApiBaseUrlForTests('http://mock-saas.local');
    licenseMocks.getLicenseConfig.mockResolvedValue({
      check_interval_seconds: 300,
      fail_closed_on_verify_error: false,
      server_url: 'http://mock-saas.local',
      release_channel: 'web-saas',
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    cleanup();
    globalThis.fetch = originalFetch;
    setSaasApiBaseUrlForTests(null);
    setWebCloudSyncManagerForTests(null);
    setPlatformModeForTests(null);
    saveStoredSaasSession(null);
    localStorage.clear();
  });

  it('registers by VN phone without email, holds at SaasPendingZaloScreen (SC-XXXX + Zalo QR), and unlocks immediately upon Admin approval', async () => {
    const pendingMe = makeTrialMe({ status: 'PendingZalo' });
    const fakeMgr = createFakeSyncManager({ status: 'readonly' });
    fakeMgr.registerAccount.mockResolvedValue({
      access_token: 'tok_pending',
      ...pendingMe,
    });
    setWebCloudSyncManagerForTests(fakeMgr);
    licenseMocks.getLicenseState.mockResolvedValue({ state: 'NotActivated' });

    const nowSec = Math.floor(Date.now() / 1000);
    licenseMocks.recheckLicense.mockResolvedValueOnce({
      state: 'Trial',
      started_at: nowSec,
      trial_end: nowSec + 30 * 86400,
      days_left: 30,
    });

    render(<App />);
    // Web SaaS opens straight into Guest mode (NOT blocked by fullscreen SaasAuthGate!)
    await waitFor(() => {
      expect(screen.getByTestId('web-dashboard')).toBeInTheDocument();
      expect(screen.getByTestId('web-guest-badge')).toBeInTheDocument();
      expect(screen.getByTestId('web-guest-auth-btn')).toBeInTheDocument();
    });

    // Click Header Guest CTA -> opens in-app Auth Modal on Register tab (NO Email field!)
    fireEvent.click(screen.getByTestId('web-guest-auth-btn'));
    await waitFor(() => expect(screen.getByTestId('saas-auth-gate')).toBeInTheDocument());
    expect(screen.queryByTestId('saas-reg-email')).not.toBeInTheDocument();

    // Register with VN phone ONLY
    fireEvent.change(screen.getByTestId('saas-reg-company'), {
      target: { value: 'Xưởng Laser Hùng Vương' },
    });
    fireEvent.change(screen.getByTestId('saas-reg-phone'), {
      target: { value: '0912345678' },
    });
    fireEvent.change(screen.getByTestId('saas-reg-password'), {
      target: { value: 'MatKhauAnToan#2026' },
    });
    fireEvent.change(screen.getByTestId('saas-reg-confirm-password'), {
      target: { value: 'MatKhauAnToan#2026' },
    });
    // PDPL compliance: submit stays disabled until explicit consent checkbox is checked
    expect(screen.getByTestId('saas-reg-submit')).toBeDisabled();
    fireEvent.click(screen.getByTestId('saas-reg-consent-checkbox'));
    expect(screen.getByTestId('saas-reg-submit')).not.toBeDisabled();
    fireEvent.click(screen.getByTestId('saas-reg-submit'));

    // Opens 2-column PC PendingZalo modal with SC-7K4M, QR Zalo 0377.472.967 & close-to-preview option
    await waitFor(() => {
      expect(screen.getByTestId('saas-pending-zalo-screen')).toBeInTheDocument();
    });
    expect(screen.getByTestId('pending-zalo-code')).toHaveTextContent('SC-7K4M');
    expect(screen.getByTestId('pending-zalo-col-pc')).toBeInTheDocument();
    expect(screen.getByTestId('pending-zalo-col-mobile')).toBeInTheDocument();
    expect(screen.getByTestId('pending-zalo-close-preview-btn')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /Zalo QR 0377472967/i })).toBeInTheDocument();

    // User clicks "Tôi đã nhắn Zalo — Kiểm tra kích hoạt ngay" after Admin approves -> unlocks straight in place!
    saveStoredSaasSession({
      accessToken: 'tok_pending',
      me: makeTrialMe({ status: 'Trial', quotesUsed: 0, minicadUsed: 0 }),
      fetchedAtMs: Date.now(),
    });
    fireEvent.click(screen.getByTestId('pending-zalo-check-btn'));

    await waitFor(() => {
      expect(screen.getByTestId('web-dashboard')).toBeInTheDocument();
      expect(screen.getByTestId('web-trial-usage-badge')).toHaveTextContent(
        'Dùng thử còn 30 ngày • Báo giá 0/5 • MiniCAD 0/5',
      );
    });
  });

  it('supports Forgot Password via Zalo one-time reset code inside SaasAuthGate', async () => {
    const fakeMgr = createFakeSyncManager({ status: 'idle' });
    setWebCloudSyncManagerForTests(fakeMgr);
    licenseMocks.getLicenseState.mockResolvedValue({ state: 'NotActivated' });

    globalThis.fetch = vi.fn().mockResolvedValueOnce(
      Response.json({ ok: true }),
    ) as unknown as typeof fetch;

    render(<App />);
    await waitFor(() => expect(screen.getByTestId('web-guest-auth-btn')).toBeInTheDocument());
    fireEvent.click(screen.getByTestId('web-guest-auth-btn'));
    await waitFor(() => expect(screen.getByTestId('saas-auth-gate')).toBeInTheDocument());
    fireEvent.click(screen.getByTestId('saas-tab-login'));

    fireEvent.click(screen.getByTestId('saas-forgot-password-btn'));
    await waitFor(() => expect(screen.getByTestId('saas-forgot-form')).toBeInTheDocument());

    fireEvent.change(screen.getByTestId('saas-reset-phone'), { target: { value: '0912345678' } });
    fireEvent.change(screen.getByTestId('saas-reset-code'), { target: { value: 'RS-AB12CD' } });
    fireEvent.change(screen.getByTestId('saas-reset-new-password'), {
      target: { value: 'NewStrongPass#2026' },
    });
    fireEvent.change(screen.getByTestId('saas-reset-confirm-password'), {
      target: { value: 'NewStrongPass#2026' },
    });
    fireEvent.click(screen.getByTestId('saas-reset-submit'));

    await waitFor(() => {
      expect(screen.getByTestId('saas-auth-success')).toHaveTextContent(
        /Đặt lại mật khẩu thành công/i,
      );
    });
  });

  it('consumes 1 quote_create turn on NEW quote save, opens polite Zalo upgrade dialog at 5/5, NEVER deducts on editing existing quote, and hides counters on Paid Active plan', async () => {
    const nowSec = Math.floor(Date.now() / 1000);
    saveStoredSaasSession({
      accessToken: 'tok_trial',
      me: makeTrialMe({ status: 'Trial', quotesUsed: 4, minicadUsed: 1 }),
      fetchedAtMs: Date.now(),
    });
    setWebCloudSyncManagerForTests(createFakeSyncManager());
    licenseMocks.getLicenseState.mockResolvedValue({
      state: 'Trial',
      started_at: nowSec,
      trial_end: nowSec + 25 * 86400,
      days_left: 25,
    });

    quoteSvcMocks.saveQuote.mockResolvedValue({
      id: 'q-1',
      quoteNumber: 'Q00005',
      clientId: 'c-1',
      clientName: 'Khách A',
      company: 'CTY A',
      files: [],
      status: 'sent',
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    quoteSvcMocks.updateSavedQuote.mockResolvedValue(undefined);

    const todayVn = getVietnamDateKeyFromSec(nowSec);
    const nextDayResetVn = `${getVietnamDateKeyFromSec(nowSec + 86_400)}T00:00:00+07:00`;

    const consumeSpy = vi
      .fn()
      // 5th quote succeeds -> 5/5
      .mockResolvedValueOnce(
        Response.json({
          ok: true,
          deduplicated: false,
          action: 'quote_create',
          used: 5,
          limit: 5,
          unlimited: false,
          reset_at_vn: nextDayResetVn,
          daily_usage: {
            date_vn: todayVn,
            quotes_used: 5,
            quotes_limit: 5,
            minicad_used: 1,
            minicad_limit: 5,
            unlimited: false,
            reset_at_vn: nextDayResetVn,
          },
        }),
      )
      // 6th new quote returns 429 daily_trial_limit_reached
      .mockResolvedValueOnce(
        Response.json(
          {
            error: 'daily_trial_limit_reached',
            action: 'quote_create',
            used: 5,
            limit: 5,
            reset_at_vn: nextDayResetVn,
            zalo_contact_phone: '0377472967',
            daily_usage: {
              date_vn: todayVn,
              quotes_used: 5,
              quotes_limit: 5,
              minicad_used: 1,
              minicad_limit: 5,
              unlimited: false,
              reset_at_vn: nextDayResetVn,
            },
          },
          { status: 429 },
        ),
      );
    globalThis.fetch = consumeSpy as unknown as typeof fetch;

    const { unmount } = render(<App />);
    await waitFor(() => {
      expect(screen.getByTestId('web-trial-usage-badge')).toHaveTextContent(
        'Dùng thử còn 25 ngày • Báo giá 4/5 • MiniCAD 1/5',
      );
    });

    // Save 5th new quote -> calls /saas/usage/consume once and updates badge to 5/5!
    useQuoteStore.getState().setClient({ id: 'c-1', name: 'Khách A' });
    await useQuoteStore.getState().saveCurrentQuote('Ghi chú 5');
    expect(consumeSpy).toHaveBeenCalledTimes(1);
    await waitFor(() => {
      expect(screen.getByTestId('web-trial-usage-badge')).toHaveTextContent(
        'Dùng thử còn 25 ngày • Báo giá 5/5 • MiniCAD 1/5',
      );
    });

    // Editing & re-saving the EXISTING quote (`updateCurrentQuote`) MUST NOT call /saas/usage/consume and MUST succeed at 5/5!
    await useQuoteStore.getState().updateCurrentQuote({ notes: 'Chỉnh sửa lại báo giá cũ' });
    expect(consumeSpy).toHaveBeenCalledTimes(1); // Still 1!
    expect(quoteSvcMocks.updateSavedQuote).toHaveBeenCalledTimes(1);

    // Starting a BRAND NEW 6th quote -> MUST fail with TrialDailyLimitError & pop up polite Zalo upgrade dialog!
    useQuoteStore.getState().resetQuote();
    useQuoteStore.getState().setClient({ id: 'c-1', name: 'Khách A' });
    await expect(useQuoteStore.getState().saveCurrentQuote('Báo giá 6')).rejects.toBeInstanceOf(
      TrialDailyLimitError,
    );
    expect(consumeSpy).toHaveBeenCalledTimes(2);
    expect(quoteSvcMocks.saveQuote).toHaveBeenCalledTimes(1); // 6th quote NOT saved!

    await waitFor(() => {
      expect(screen.getByTestId('trial-limit-reached-dialog')).toBeInTheDocument();
      expect(screen.queryByText(/99\.000đ/i)).not.toBeInTheDocument();
      expect(screen.getByText(/Hỗ trợ mở rộng hạn mức qua Zalo/i)).toBeInTheDocument();
      expect(screen.getByTestId('trial-limit-zalo-btn')).toHaveAttribute(
        'href',
        'https://zalo.me/0377472967',
      );
    });
    unmount();

    // Paid Active plan hides the 5/5 daily usage badge completely!
    saveStoredSaasSession({
      accessToken: 'tok_paid',
      me: makeTrialMe({ status: 'Active', unlimited: true }),
      fetchedAtMs: Date.now(),
    });
    licenseMocks.getLicenseState.mockResolvedValue({
      state: 'Active',
      license_key: 'SCQ-PAID-001',
      plan: 'subscription_1y',
      lease_exp: nowSec + 365 * 86400,
      license_exp: nowSec + 365 * 86400,
      next_verify_due_at: nowSec + 300,
    });
    render(<App />);
    await waitFor(() => expect(screen.getByTestId('web-dashboard')).toBeInTheDocument());
    expect(screen.queryByTestId('web-trial-usage-badge')).not.toBeInTheDocument();
  });

  it('enforces MiniCAD 5-sessions/day limit on Web Trial (/cad) and allows Desktop MiniCAD with ZERO network calls', async () => {
    const nowSec = Math.floor(Date.now() / 1000);
    saveStoredSaasSession({
      accessToken: 'tok_trial',
      me: makeTrialMe({ status: 'Trial', quotesUsed: 1, minicadUsed: 4 }),
      fetchedAtMs: Date.now(),
    });
    setWebCloudSyncManagerForTests(createFakeSyncManager());
    licenseMocks.getLicenseState.mockResolvedValue({
      state: 'Trial',
      started_at: nowSec,
      trial_end: nowSec + 29 * 86400,
      days_left: 29,
    });

    const fetchSpy = vi
      .fn()
      // 5th MiniCAD session allowed
      .mockResolvedValueOnce(
        Response.json({
          ok: true,
          deduplicated: false,
          action: 'minicad_open',
          used: 5,
          limit: 5,
          unlimited: false,
          reset_at_vn: '2026-11-29T00:00:00+07:00',
          daily_usage: {
            date_vn: '2026-11-28',
            quotes_used: 1,
            quotes_limit: 5,
            minicad_used: 5,
            minicad_limit: 5,
            unlimited: false,
            reset_at_vn: '2026-11-29T00:00:00+07:00',
          },
        }),
      )
      // 6th MiniCAD session returns 429
      .mockResolvedValueOnce(
        Response.json(
          {
            error: 'daily_trial_limit_reached',
            action: 'minicad_open',
            used: 5,
            limit: 5,
            reset_at_vn: '2026-11-29T00:00:00+07:00',
            zalo_contact_phone: '0377472967',
          },
          { status: 429 },
        ),
      );
    globalThis.fetch = fetchSpy as unknown as typeof fetch;

    window.history.pushState({}, '', '/cad');
    const { unmount: unmount5th } = render(<App />);
    await waitFor(() => expect(screen.getByTestId('web-minicad')).toBeInTheDocument());
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    unmount5th();

    // Opening a 6th MiniCAD session -> blocked by polite Zalo upgrade screen!
    const { unmount: unmount6th } = render(<App />);
    await waitFor(() =>
      expect(screen.getByTestId('minicad-trial-limit-screen')).toBeInTheDocument(),
    );
    expect(screen.queryByTestId('web-minicad')).not.toBeInTheDocument();
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    unmount6th();

    // On Desktop (.EXE / Tauri mode), opening MiniCAD MUST NEVER call /saas/usage/consume!
    setPlatformModeForTests('tauri');
    render(<App />);
    await waitFor(() => expect(screen.getByTestId('web-minicad')).toBeInTheDocument());
    expect(fetchSpy).toHaveBeenCalledTimes(2); // ZERO extra calls on Desktop!
  });

  it('opens Zalo synchronously on Copy & Open click, resets stale Header usage counter across VN 00:00 rollover, and retries transient MiniCAD errors', async () => {
    // 1. Synchronous window.open on PendingZalo screen (never delayed behind clipboard promise)
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);
    const pendingMe = makeTrialMe({ status: 'PendingZalo' });
    setWebCloudSyncManagerForTests(createFakeSyncManager({ status: 'readonly' }));
    licenseMocks.getLicenseState.mockResolvedValue({
      state: 'PendingZalo',
      zalo_verify_code: pendingMe.verification!.zalo_verify_code!,
      zalo_contact_phone: '0377472967',
      phone_display: '0912345678',
      company_name: 'Xưởng Laser Hùng Vương',
    });

    const { unmount: unmountPending } = render(<App />);
    await waitFor(() =>
      expect(screen.getByTestId('pending-zalo-copy-open-btn')).toBeInTheDocument(),
    );
    fireEvent.click(screen.getByTestId('pending-zalo-copy-open-btn'));
    expect(openSpy).toHaveBeenCalledWith(
      'https://zalo.me/0377472967',
      '_blank',
      'noopener,noreferrer',
    );
    openSpy.mockRestore();
    unmountPending();

    // 2. Midnight UTC+7 rollover: session fetched 24h ago with 5/5 MUST display 0/5 on Header!
    const nowSec = Math.floor(Date.now() / 1000);
    const yesterdayMe = makeTrialMe({
      status: 'Trial',
      quotesUsed: 5,
      minicadUsed: 5,
      serverTimeSec: nowSec - 86_400,
    });
    saveStoredSaasSession({
      accessToken: 'tok_rollover',
      me: yesterdayMe,
      fetchedAtMs: Date.now() - 86_400_000,
    });
    licenseMocks.getLicenseState.mockResolvedValue({
      state: 'Trial',
      started_at: nowSec - 86_400,
      trial_end: nowSec + 29 * 86_400,
      days_left: 29,
    });
    const { unmount: unmountRollover } = render(<App />);
    await waitFor(() => {
      expect(screen.getByTestId('web-trial-usage-badge')).toHaveTextContent(
        'Dùng thử còn 29 ngày • Báo giá 0/5 • MiniCAD 0/5',
      );
    });
    unmountRollover();

    // 3. Transient MiniCAD quota error shows Retry button and recovers cleanly on click
    const freshMe = makeTrialMe({ status: 'Trial', quotesUsed: 0, minicadUsed: 0 });
    saveStoredSaasSession({
      accessToken: 'tok_retry',
      me: freshMe,
      fetchedAtMs: Date.now(),
    });
    const retryFetch = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(
        Response.json({
          ok: true,
          deduplicated: false,
          action: 'minicad_open',
          used: 1,
          limit: 5,
          unlimited: false,
          reset_at_vn: '2026-11-29T00:00:00+07:00',
          daily_usage: {
            date_vn: '2026-11-28',
            quotes_used: 0,
            quotes_limit: 5,
            minicad_used: 1,
            minicad_limit: 5,
            unlimited: false,
            reset_at_vn: '2026-11-29T00:00:00+07:00',
          },
        }),
      );
    globalThis.fetch = retryFetch as unknown as typeof fetch;

    window.history.pushState({}, '', '/cad');
    render(<App />);
    await waitFor(() =>
      expect(screen.getByTestId('minicad-quota-retry-btn')).toBeInTheDocument(),
    );
    fireEvent.click(screen.getByTestId('minicad-quota-retry-btn'));
    await waitFor(() => expect(screen.getByTestId('web-minicad')).toBeInTheDocument());
    expect(retryFetch).toHaveBeenCalledTimes(2);
  });

  it('handles VN 00:00 rollover accurately in resolveDisplayDailyUsage, Header & SaasAccountDialog both before and immediately after post-midnight consume, and validates empty phone/email in Forgot Password', async () => {
    // A. Pure boundary tests for resolveDisplayDailyUsage around 00:00 UTC+7
    // 2026-11-28 23:55:00+07:00 === 2026-11-28T16:55:00Z
    const preMidnightMs = Date.parse('2026-11-28T16:55:00Z');
    const preMidnightSec = Math.floor(preMidnightMs / 1000);
    const preMidnightSession = {
      accessToken: 'tok_boundary',
      fetchedAtMs: preMidnightMs,
      me: makeTrialMe({
        status: 'Trial',
        quotesUsed: 5,
        minicadUsed: 3,
        serverTimeSec: preMidnightSec,
        dateVn: '2026-11-28',
      }),
    };

    // 1 second before midnight VN (23:59:59+07:00) -> still 5/5 & 3/5 on 2026-11-28
    expect(resolveDisplayDailyUsage(preMidnightSession, Date.parse('2026-11-28T16:59:59Z'))).toEqual({
      dateVn: '2026-11-28',
      quotesUsed: 5,
      quotesLimit: 5,
      minicadUsed: 3,
      minicadLimit: 5,
      unlimited: false,
    });

    // Exact midnight VN (2026-11-29 00:00:00+07:00) BEFORE any new consume -> resets to 0/5 on 2026-11-29
    expect(resolveDisplayDailyUsage(preMidnightSession, Date.parse('2026-11-28T17:00:00Z'))).toEqual({
      dateVn: '2026-11-29',
      quotesUsed: 0,
      quotesLimit: 5,
      minicadUsed: 0,
      minicadLimit: 5,
      unlimited: false,
    });

    // 5 minutes AFTER midnight VN (2026-11-29 00:05:00+07:00) RIGHT AFTER consume updates daily_usage.date_vn to 2026-11-29
    // while server_time / fetchedAtMs are STILL from 2026-11-28 23:55 -> MUST display 1/5 immediately (NOT 0/5)!
    const postMidnightConsumedSession = {
      ...preMidnightSession,
      me: {
        ...preMidnightSession.me,
        daily_usage: {
          date_vn: '2026-11-29',
          quotes_used: 1,
          quotes_limit: 5,
          minicad_used: 0,
          minicad_limit: 5,
          unlimited: false,
          reset_at_vn: '2026-11-30T00:00:00+07:00',
        },
      },
    };
    expect(
      resolveDisplayDailyUsage(postMidnightConsumedSession, Date.parse('2026-11-28T17:05:00Z')),
    ).toEqual({
      dateVn: '2026-11-29',
      quotesUsed: 1,
      quotesLimit: 5,
      minicadUsed: 0,
      minicadLimit: 5,
      unlimited: false,
    });

    // B. UI integration: Header badge AND SaasAccountDialog both reset across 00:00 VN AND update immediately to 1/5 after consume
    const nowMs = Date.now();
    const nowSec = Math.floor(nowMs / 1000);
    const todayVn = getVietnamDateKeyFromSec(nowSec);
    const tomorrowVn = getVietnamDateKeyFromSec(nowSec + 86_400);
    const staleYesterdayMe = makeTrialMe({
      status: 'Trial',
      quotesUsed: 5,
      minicadUsed: 4,
      serverTimeSec: nowSec - 86_400,
    });
    saveStoredSaasSession({
      accessToken: 'tok_ui_rollover',
      me: staleYesterdayMe,
      fetchedAtMs: nowMs - 86_400_000,
    });
    setWebCloudSyncManagerForTests(createFakeSyncManager());
    licenseMocks.getLicenseState.mockResolvedValue({
      state: 'Trial',
      started_at: nowSec - 86_400,
      trial_end: nowSec + 29 * 86_400,
      days_left: 29,
    });
    quoteSvcMocks.saveQuote.mockResolvedValue({
      id: 'q-after-midnight',
      quoteNumber: 'Q00006',
      clientId: 'c-1',
      clientName: 'Khách B',
      company: 'CTY B',
      files: [],
      status: 'sent',
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    globalThis.fetch = vi.fn().mockResolvedValueOnce(
      Response.json({
        ok: true,
        deduplicated: false,
        action: 'quote_create',
        used: 1,
        limit: 5,
        unlimited: false,
        reset_at_vn: `${tomorrowVn}T00:00:00+07:00`,
        daily_usage: {
          date_vn: todayVn,
          quotes_used: 1,
          quotes_limit: 5,
          minicad_used: 0,
          minicad_limit: 5,
          unlimited: false,
          reset_at_vn: `${tomorrowVn}T00:00:00+07:00`,
        },
      }),
    ) as unknown as typeof fetch;

    const { unmount: unmountUi } = render(<App />);
    await waitFor(() => {
      expect(screen.getByTestId('web-trial-usage-badge')).toHaveTextContent(
        'Dùng thử còn 29 ngày • Báo giá 0/5 • MiniCAD 0/5',
      );
    });

    // Open SaasAccountDialog BEFORE consume -> MUST also show rolled-over 0/5 & todayVn
    fireEvent.click(screen.getByTestId('saas-open-account-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('saas-account-daily-usage')).toHaveTextContent(
        `Hôm nay (${todayVn}): Báo giá 0/5 • MiniCAD 0/5`,
      );
    });

    // Save 1 new quote after midnight (updates daily_usage.date_vn = todayVn while server_time remains yesterday!)
    useQuoteStore.getState().setClient({ id: 'c-1', name: 'Khách B' });
    await useQuoteStore.getState().saveCurrentQuote('Sau 00:00 VN');

    await waitFor(() => {
      expect(screen.getByTestId('web-trial-usage-badge')).toHaveTextContent(
        'Dùng thử còn 29 ngày • Báo giá 1/5 • MiniCAD 0/5',
      );
      expect(screen.getByTestId('saas-account-daily-usage')).toHaveTextContent(
        `Hôm nay (${todayVn}): Báo giá 1/5 • MiniCAD 0/5`,
      );
    });
    unmountUi();

    // C. Forgot password empty input validation mentions both Phone and legacy Email
    saveStoredSaasSession(null);
    licenseMocks.getLicenseState.mockResolvedValue({ state: 'NotActivated' });
    render(<App />);
    await waitFor(() => expect(screen.getByTestId('web-guest-auth-btn')).toBeInTheDocument());
    fireEvent.click(screen.getByTestId('web-guest-auth-btn'));
    await waitFor(() => expect(screen.getByTestId('saas-auth-gate')).toBeInTheDocument());
    fireEvent.click(screen.getByTestId('saas-tab-login'));
    fireEvent.click(screen.getByTestId('saas-forgot-password-btn'));
    await waitFor(() => expect(screen.getByTestId('saas-forgot-form')).toBeInTheDocument());
    fireEvent.click(screen.getByTestId('saas-reset-submit'));
    await waitFor(() => {
      expect(screen.getByTestId('saas-auth-error')).toHaveTextContent(
        /Số điện thoại \(hoặc Email\) đã đăng ký/i,
      );
    });
  });

  it('keeps VN 00:00 rollover intact after changing password in SaasAccountDialog and auto-flips idle Header badge across midnight', async () => {
    // 1. Pure getMsUntilNextVietnamMidnight boundary tests
    const preMidnightMs = Date.parse('2026-11-28T16:59:59Z'); // 23:59:59+07:00
    const preMidnightSec = Math.floor(preMidnightMs / 1000);
    const boundarySession = {
      accessToken: 'tok_mid',
      fetchedAtMs: preMidnightMs,
      me: makeTrialMe({
        status: 'Trial',
        quotesUsed: 5,
        minicadUsed: 5,
        serverTimeSec: preMidnightSec,
        dateVn: '2026-11-28',
      }),
    };
    expect(getMsUntilNextVietnamMidnight(boundarySession, preMidnightMs)).toBe(2_000);
    expect(
      getMsUntilNextVietnamMidnight(boundarySession, Date.parse('2026-11-28T17:00:00Z')),
    ).toBe(86_401_000);
    expect(getMsUntilNextVietnamMidnight(null, preMidnightMs)).toBeNull();

    // 2. Changing password in SaasAccountDialog after 00:00 VN MUST preserve fetchedAtMs so 0/5 never snaps back to yesterday's 5/5!
    const nowMs = Date.now();
    const nowSec = Math.floor(nowMs / 1000);
    const yesterdayMs = nowMs - 86_400_000;
    const yesterdaySec = Math.floor(yesterdayMs / 1000);
    const todayVn = getVietnamDateKeyFromSec(nowSec);

    saveStoredSaasSession({
      accessToken: 'tok_old_pw',
      fetchedAtMs: yesterdayMs,
      me: makeTrialMe({
        status: 'Trial',
        quotesUsed: 5,
        minicadUsed: 4,
        serverTimeSec: yesterdaySec,
      }),
    });
    setWebCloudSyncManagerForTests(createFakeSyncManager());
    licenseMocks.getLicenseState.mockResolvedValue({
      state: 'Trial',
      started_at: yesterdaySec,
      trial_end: nowSec + 29 * 86_400,
      days_left: 29,
    });
    globalThis.fetch = vi.fn().mockResolvedValueOnce(
      Response.json({ ok: true, access_token: 'tok_new_pw', token_version: 2 }),
    ) as unknown as typeof fetch;

    const { unmount: unmountPw } = render(<App />);
    await waitFor(() => {
      expect(screen.getByTestId('web-trial-usage-badge')).toHaveTextContent(
        'Dùng thử còn 29 ngày • Báo giá 0/5 • MiniCAD 0/5',
      );
    });

    fireEvent.click(screen.getByTestId('saas-open-account-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('saas-account-daily-usage')).toHaveTextContent(
        `Hôm nay (${todayVn}): Báo giá 0/5 • MiniCAD 0/5`,
      );
    });

    fireEvent.change(screen.getByLabelText('Mật khẩu hiện tại'), {
      target: { value: 'OldPass#2026' },
    });
    fireEvent.change(screen.getByLabelText('Mật khẩu mới (>= 8 ký tự)'), {
      target: { value: 'NewPass#2026' },
    });
    fireEvent.change(screen.getByLabelText('Xác nhận mật khẩu mới'), {
      target: { value: 'NewPass#2026' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Cập nhật mật khẩu' }));

    await waitFor(() => {
      expect(screen.getByText(/Đã đổi mật khẩu thành công/i)).toBeInTheDocument();
    });
    // MUST still show 0/5 on todayVn (NOT revert to yesterday's 5/5!)
    expect(screen.getByTestId('web-trial-usage-badge')).toHaveTextContent(
      'Dùng thử còn 29 ngày • Báo giá 0/5 • MiniCAD 0/5',
    );
    expect(screen.getByTestId('saas-account-daily-usage')).toHaveTextContent(
      `Hôm nay (${todayVn}): Báo giá 0/5 • MiniCAD 0/5`,
    );
    unmountPw();

    // 3. Idle tab left open at 23:59:58 VN automatically flips Header from 5/5 to 0/5 at 00:00:01 VN without user interaction!
    vi.useFakeTimers();
    try {
      const twoSecBeforeMidnightMs = Date.parse('2026-11-28T16:59:58Z');
      vi.setSystemTime(twoSecBeforeMidnightMs);
      const sec = Math.floor(twoSecBeforeMidnightMs / 1000);
      saveStoredSaasSession({
        accessToken: 'tok_idle_midnight',
        fetchedAtMs: twoSecBeforeMidnightMs,
        me: makeTrialMe({
          status: 'Trial',
          quotesUsed: 5,
          minicadUsed: 5,
          serverTimeSec: sec,
          dateVn: '2026-11-28',
        }),
      });
      licenseMocks.getLicenseState.mockResolvedValue({
        state: 'Trial',
        started_at: sec - 86_400,
        trial_end: sec + 29 * 86_400,
        days_left: 29,
      });

      render(<App />);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(100);
      });
      expect(screen.getByTestId('web-trial-usage-badge')).toHaveTextContent(
        'Dùng thử còn 29 ngày • Báo giá 5/5 • MiniCAD 5/5',
      );

      // Advance 3.5 seconds across 00:00:01 VN -> Header MUST automatically reset to 0/5!
      await act(async () => {
        await vi.advanceTimersByTimeAsync(3_500);
      });
      expect(screen.getByTestId('web-trial-usage-badge')).toHaveTextContent(
        'Dùng thử còn 29 ngày • Báo giá 0/5 • MiniCAD 0/5',
      );
    } finally {
      vi.useRealTimers();
    }
  }, 15_000);

  it('allows closing PendingZalo modal into draft preview (badge + banner), reopens on badge click, and auto-unlocks on 10s silent poll when Admin approves', async () => {
    vi.useFakeTimers();
    try {
      const fakeMgr = createFakeSyncManager({ status: 'readonly' });
      setWebCloudSyncManagerForTests(fakeMgr);
      const pendingState = {
        state: 'PendingZalo' as const,
        zalo_verify_code: 'SC-9Q2W',
        zalo_contact_phone: '0377472967',
        phone_display: '0912345678',
        company_name: 'Xưởng Test Preview',
      };
      saveStoredSaasSession({
        accessToken: 'tok_preview',
        me: makeTrialMe({ status: 'PendingZalo' }),
        fetchedAtMs: Date.now(),
      });
      licenseMocks.getLicenseState.mockResolvedValue(pendingState);

      const nowSec = Math.floor(Date.now() / 1000);
      // First 10s tick still pending, second 10s tick Admin approved!
      licenseMocks.recheckLicense
        .mockResolvedValueOnce(pendingState)
        .mockResolvedValueOnce({
          state: 'Trial',
          started_at: nowSec,
          trial_end: nowSec + 30 * 86_400,
          days_left: 30,
        });

      render(<App />);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(100);
      });

      // Initially opens 2-column PendingZalo dialog
      expect(screen.getByTestId('saas-pending-zalo-screen')).toBeInTheDocument();

      // Dismiss to preview mode -> Header badge + slim warning banner appear
      fireEvent.click(screen.getByTestId('pending-zalo-close-preview-btn'));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(300);
      });
      expect(screen.queryByTestId('saas-pending-zalo-screen')).not.toBeInTheDocument();
      expect(screen.getByTestId('web-pending-zalo-header-badge')).toHaveTextContent(
        'Chờ duyệt Zalo • SC-9Q2W',
      );
      expect(screen.getByTestId('web-pending-zalo-banner')).toHaveTextContent('SC-9Q2W');

      // Clicking Header badge reopens the 2-column Zalo dialog anytime
      fireEvent.click(screen.getByTestId('web-pending-zalo-header-badge'));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(300);
      });
      expect(screen.getByTestId('saas-pending-zalo-screen')).toBeInTheDocument();

      // Close again to preview & verify 10s background poll auto-unlocks!
      fireEvent.click(screen.getByTestId('pending-zalo-close-preview-btn'));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(10_100);
      });
      // Still pending after 1st tick
      expect(screen.getByTestId('web-pending-zalo-header-badge')).toBeInTheDocument();

      // Admin approves before 2nd 10s tick -> automatically unlocks without any user click!
      saveStoredSaasSession({
        accessToken: 'tok_preview',
        me: makeTrialMe({ status: 'Trial', quotesUsed: 0, minicadUsed: 0 }),
        fetchedAtMs: Date.now(),
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(10_100);
      });

      expect(screen.queryByTestId('web-pending-zalo-header-badge')).not.toBeInTheDocument();
      expect(screen.queryByTestId('web-pending-zalo-banner')).not.toBeInTheDocument();
      expect(screen.getByTestId('web-guest-unlocked-toast')).toBeInTheDocument();
      expect(screen.getByTestId('web-trial-usage-badge')).toHaveTextContent('Dùng thử còn 30 ngày');
    } finally {
      vi.useRealTimers();
    }
  }, 15_000);
});
