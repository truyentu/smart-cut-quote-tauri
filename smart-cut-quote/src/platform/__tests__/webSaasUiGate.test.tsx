import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const licenseMocks = vi.hoisted(() => ({
  getLicenseState: vi.fn(),
  getLicenseConfig: vi.fn(),
  activateLicense: vi.fn(),
  recheckLicense: vi.fn(),
  deactivateLicense: vi.fn(),
}));

vi.mock('../../pages/Dashboard', () => ({
  default: ({ readOnlyExpired }: { readOnlyExpired?: boolean }) => (
    <div data-testid="web-dashboard" data-readonly={String(Boolean(readOnlyExpired))}>
      Web Dashboard
    </div>
  ),
}));
vi.mock('../../pages/MiniCad', () => ({
  default: () => <div data-testid="web-minicad">Web MiniCad</div>,
}));
vi.mock('../../pages/ClientSelection', () => ({ default: () => <div /> }));
vi.mock('../../pages/FileUpload', () => ({
  default: () => <div data-testid="web-fileupload">Web FileUpload</div>,
}));
vi.mock('../../pages/PartLibrary', () => ({ default: () => <div /> }));
vi.mock('../../pages/Nesting', () => ({
  default: () => <div data-testid="web-nesting">Web Nesting</div>,
}));
vi.mock('../../pages/Summary', () => ({ default: () => <div /> }));
vi.mock('../../pages/Settings', () => ({
  default: () => <div data-testid="web-settings">Web Settings</div>,
}));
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
  getCompanyInfo: vi.fn().mockResolvedValue({ company_name: 'Xưởng Test UI' }),
  getDatabase: vi.fn().mockResolvedValue({}),
}));
vi.mock('../../services/databaseBackupService', () => ({
  backupDatabaseWithDialog: vi.fn().mockResolvedValue({
    destinationPath: 'SmartCut_Backup.db',
    sizeBytes: 8192,
    sha256: 'abc',
  }),
  formatBytes: (n: number) => `${n} B`,
}));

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
import CloudSyncBadge from '../../components/SaaS/CloudSyncBadge';
import CloudConflictDialog from '../../components/SaaS/CloudConflictDialog';
import SaasAccountDialog from '../../components/SaaS/SaasAccountDialog';
import { useI18n } from '../../i18n';
import { setPlatformModeForTests, setWebCloudSyncManagerForTests } from '../index';
import type { CloudSyncManager, CloudSyncState } from '../web/CloudSyncManager';
import {
  loadStoredSaasSession,
  saveStoredSaasSession,
  setSaasApiBaseUrlForTests,
} from '../web/saasApiClient';

function createFakeSyncManager(initial?: Partial<CloudSyncState>) {
  let state: CloudSyncState = {
    status: 'synced',
    workspaceId: 'ws_ui_1',
    revision: 3,
    hasPendingChanges: false,
    isSyncing: false,
    lastSyncedAt: Date.now(),
    lastError: null,
    conflict: null,
    storageUsedBytes: 1024,
    storageQuotaBytes: 524_288_000,
    ...initial,
  };
  const listeners = new Set<(s: CloudSyncState) => void>();

  const mgr = {
    getState: () => ({ ...state }),
    subscribe: (fn: (s: CloudSyncState) => void) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    emit(patch: Partial<CloudSyncState>) {
      state = { ...state, ...patch };
      for (const fn of listeners) fn({ ...state });
    },
    loginAccount: vi.fn(),
    registerAccount: vi.fn(),
    syncNow: vi.fn().mockResolvedValue(undefined),
    resolveConflictUseRemote: vi.fn().mockResolvedValue(undefined),
    resolveConflictKeepLocalForcePush: vi.fn().mockResolvedValue(undefined),
  };

  return mgr as unknown as CloudSyncManager & {
    emit: (patch: Partial<CloudSyncState>) => void;
    loginAccount: ReturnType<typeof vi.fn>;
    registerAccount: ReturnType<typeof vi.fn>;
    resolveConflictUseRemote: ReturnType<typeof vi.fn>;
    resolveConflictKeepLocalForcePush: ReturnType<typeof vi.fn>;
  };
}

describe('Phase 2 Web SaaS Auth Gate, Cloud Status Badge, Conflict Dialog & Expired Read-Only Mode', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    useI18n.getState().setLanguage('vi');
    window.history.pushState({}, '', '/');
    setPlatformModeForTests('web');
    licenseMocks.getLicenseConfig.mockResolvedValue({
      check_interval_seconds: 300,
      fail_closed_on_verify_error: false,
      server_url: 'http://mock-saas.local',
      release_channel: 'web-saas',
    });
  });

  afterEach(() => {
    cleanup();
    setWebCloudSyncManagerForTests(null);
    setPlatformModeForTests(null);
  });

  it('enters Guest Mode directly when NotActivated in web mode, opens in-app Auth Modal without Email field, and transitions into Trial upon registration', async () => {
    const nowSec = Math.floor(Date.now() / 1000);
    const fakeMgr = createFakeSyncManager({ status: 'idle' });
    fakeMgr.registerAccount.mockResolvedValue({
      access_token: 'tok_new',
      user: {
        id: 'u1',
        email: null,
        company_name: 'Xưởng Mới 30 Ngày',
        phone: '0909999888',
        phone_display: '0909999888',
      },
      license: {
        key: 'SCQ-WEB-TRIAL-01',
        plan: 'trial_30d',
        status: 'Trial',
        issued_at: nowSec,
        expires_at: nowSec + 30 * 86400,
        days_left: 30,
        revoked: false,
      },
      workspace: {
        id: 'ws_1',
        db_revision: 1,
        db_sha256: null,
        db_size_bytes: 0,
        storage_used_bytes: 0,
        storage_quota_bytes: 524_288_000,
        updated_at: nowSec,
      },
      server_time: nowSec,
    });
    setWebCloudSyncManagerForTests(fakeMgr);
    licenseMocks.getLicenseState.mockResolvedValue({ state: 'NotActivated' });

    render(<App />);

    // Guest enters app directly without being blocked at fullscreen SaasAuthGate
    await waitFor(() => {
      expect(screen.getByTestId('web-dashboard')).toBeInTheDocument();
      expect(screen.getByTestId('web-guest-badge')).toBeInTheDocument();
      expect(screen.getByTestId('web-guest-auth-btn')).toBeInTheDocument();
    });
    expect(screen.queryByTestId('saas-auth-gate')).not.toBeInTheDocument();

    // Open in-app Auth Modal from Header CTA -> Register tab has NO Email field
    fireEvent.click(screen.getByTestId('web-guest-auth-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('saas-auth-gate')).toBeInTheDocument();
    });
    expect(screen.queryByTestId('saas-reg-email')).not.toBeInTheDocument();

    fireEvent.change(screen.getByTestId('saas-reg-company'), {
      target: { value: 'Xưởng Mới 30 Ngày' },
    });
    fireEvent.change(screen.getByTestId('saas-reg-phone'), {
      target: { value: '0909999888' },
    });
    fireEvent.change(screen.getByTestId('saas-reg-password'), {
      target: { value: 'MatKhauManh#2026' },
    });
    fireEvent.change(screen.getByTestId('saas-reg-confirm-password'), {
      target: { value: 'MatKhauManh#2026' },
    });
    expect(screen.getByTestId('saas-reg-submit')).toBeDisabled();
    fireEvent.click(screen.getByTestId('saas-reg-consent-checkbox'));
    fireEvent.click(screen.getByTestId('saas-reg-submit'));

    await waitFor(() => {
      expect(screen.queryByTestId('saas-auth-gate')).not.toBeInTheDocument();
      expect(screen.queryByTestId('web-guest-badge')).not.toBeInTheDocument();
      expect(screen.getByTestId('web-dashboard')).toBeInTheDocument();
    });
    expect(fakeMgr.registerAccount).toHaveBeenCalledTimes(1);
    expect(fakeMgr.registerAccount).toHaveBeenCalledWith({
      phone: '0909999888',
      password: 'MatKhauManh#2026',
      company_name: 'Xưởng Mới 30 Ngày',
      consent: {
        version: '2026-08-pdpl-v1',
        license_account: true,
      },
    });
  });

  it('preserves read-only access to Dashboard & Settings when Expired on Web while locking /upload & /nesting (Spec 6.1.4)', async () => {
    const fakeMgr = createFakeSyncManager({ status: 'readonly' });
    setWebCloudSyncManagerForTests(fakeMgr);
    licenseMocks.getLicenseState.mockResolvedValue({
      state: 'Expired',
      reason: 'Hết hạn dùng thử 30 ngày.',
    });

    const { unmount } = render(<App />);

    await waitFor(() => {
      expect(screen.getByTestId('web-dashboard')).toBeInTheDocument();
      expect(screen.getByTestId('web-expired-readonly-banner')).toBeInTheDocument();
    });
    expect(screen.getByTestId('web-dashboard').getAttribute('data-readonly')).toBe('true');
    unmount();

    // Visiting /upload while Expired shows WebReadOnlyLockedFeature instead of mounting FileUpload
    window.history.pushState({}, '', '/upload');
    const { unmount: unmountUpload } = render(<App />);
    await waitFor(() => {
      expect(screen.getByTestId('web-readonly-locked-feature')).toBeInTheDocument();
    });
    expect(screen.queryByTestId('web-fileupload')).not.toBeInTheDocument();
    unmountUpload();

    // Visiting /library (where WASM Sparrow Nesting runs!) while Expired MUST also be locked (Spec 6.1.4)
    window.history.pushState({}, '', '/library');
    const { unmount: unmountLib } = render(<App />);
    await waitFor(() => {
      expect(screen.getByTestId('web-readonly-locked-feature')).toBeInTheDocument();
    });
    unmountLib();

    // Visiting /cad while Expired MUST lock MiniCad AND still render AppLayout/Header so Renew/Link Key opens SaasAccountDialog!
    localStorage.setItem(
      'smartcut_saas_session_v1',
      JSON.stringify({
        accessToken: 'tok_exp',
        fetchedAtMs: Date.now(),
        me: {
          user: { id: 'u1', email: 'exp@example.com', company_name: 'Xưởng Hết Hạn', phone: null },
          license: {
            key: 'SCQ-WEB-EXP1',
            plan: 'trial_30d',
            status: 'Expired',
            issued_at: 1000,
            expires_at: 2000,
            days_left: 0,
            revoked: false,
          },
          workspace: {
            id: 'ws_exp',
            db_revision: 1,
            db_sha256: null,
            db_size_bytes: 0,
            storage_used_bytes: 0,
            storage_quota_bytes: 524_288_000,
            updated_at: 2000,
          },
          server_time: 3000,
        },
      }),
    );
    window.history.pushState({}, '', '/cad');
    render(<App />);
    await waitFor(() => {
      expect(screen.getByTestId('web-readonly-locked-feature')).toBeInTheDocument();
    });
    expect(screen.queryByTestId('web-minicad')).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('Gia hạn / Liên kết Key'));
    await waitFor(() => {
      expect(screen.getByTestId('saas-account-dialog')).toBeInTheDocument();
    });
  });

  it('renders exact CloudSyncBadge labels and triggers CloudConflictDialog resolution actions', async () => {
    const onConflictClick = vi.fn();
    const baseState: CloudSyncState = {
      status: 'synced',
      workspaceId: 'ws_1',
      revision: 5,
      hasPendingChanges: false,
      isSyncing: false,
      lastSyncedAt: Date.now(),
      lastError: null,
      conflict: null,
      storageUsedBytes: 0,
      storageQuotaBytes: 524_288_000,
    };

    const { rerender } = render(
      <CloudSyncBadge syncState={baseState} onConflictClick={onConflictClick} />,
    );
    expect(screen.getByText('Lưu trên máy này')).toBeInTheDocument();

    rerender(
      <CloudSyncBadge
        syncState={{ ...baseState, status: 'local', hasLegacyCloudCopy: true }}
        onConflictClick={onConflictClick}
      />,
    );
    expect(screen.getByText('Còn bản sao Cloud cũ')).toBeInTheDocument();

    rerender(
      <CloudSyncBadge
        syncState={{ ...baseState, status: 'syncing' }}
        onConflictClick={onConflictClick}
      />,
    );
    expect(screen.getByText('Đang tải dữ liệu cũ...')).toBeInTheDocument();

    rerender(
      <CloudSyncBadge
        syncState={{ ...baseState, status: 'offline' }}
        onConflictClick={onConflictClick}
      />,
    );
    expect(screen.getByText('Lưu trên máy (Offline)')).toBeInTheDocument();

    rerender(
      <CloudSyncBadge
        syncState={{
          ...baseState,
          status: 'conflict',
          conflict: {
            expectedRevision: 5,
            latestRevision: 6,
            latestSha256: 'abc',
            updatedAt: 1000,
          },
        }}
        onConflictClick={onConflictClick}
      />,
    );
    const conflictChip = screen.getByText('Cần xem bản sao cũ');
    fireEvent.click(conflictChip);
    expect(onConflictClick).toHaveBeenCalledTimes(1);

    // Test CloudConflictDialog actions
    const fakeMgr = createFakeSyncManager({
      status: 'conflict',
      conflict: {
        expectedRevision: 5,
        latestRevision: 6,
        latestSha256: 'abc',
        updatedAt: 1000,
      },
    });
    setWebCloudSyncManagerForTests(fakeMgr);
    const onClose = vi.fn();

    render(
      <CloudConflictDialog
        open={true}
        conflict={fakeMgr.getState().conflict}
        onClose={onClose}
      />,
    );

    fireEvent.click(screen.getByTestId('conflict-use-remote'));
    await waitFor(() => {
      expect(fakeMgr.resolveConflictUseRemote).toHaveBeenCalledTimes(1);
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });

  it('preserves concurrent stored workspace metadata (db_revision) when changing password in SaasAccountDialog', async () => {
    const originalFetch = globalThis.fetch;
    setSaasApiBaseUrlForTests('http://mock-saas.local');
    try {
      const initialMe = {
        user: { id: 'u1', email: 'pw@example.com', company_name: 'Xưởng PW', phone: null },
        license: {
          key: 'SCQ-WEB-PW01',
          plan: 'trial_30d',
          status: 'Trial' as const,
          issued_at: 1000,
          expires_at: 9999999999,
          days_left: 30,
          revoked: false,
        },
        workspace: {
          id: 'ws_pw',
          db_revision: 1,
          db_sha256: 'sha1',
          db_size_bytes: 100,
          storage_used_bytes: 100,
          storage_quota_bytes: 524_288_000,
          updated_at: 1000,
        },
        server_time: 1000,
      };
      saveStoredSaasSession({
        accessToken: 'tok_v1',
        me: initialMe,
        fetchedAtMs: Date.now(),
      });

      const baseState: CloudSyncState = {
        status: 'synced',
        workspaceId: 'ws_pw',
        revision: 1,
        hasPendingChanges: false,
        isSyncing: false,
        lastSyncedAt: Date.now(),
        lastError: null,
        conflict: null,
        storageUsedBytes: 100,
        storageQuotaBytes: 524_288_000,
      };

      render(
        <SaasAccountDialog
          open={true}
          onClose={() => {}}
          syncState={baseState}
          onLicenseStateUpdated={() => {}}
        />,
      );

      // Simulate CloudSyncManager completing a background sync (advancing stored db_revision 1 -> 5)
      // DURING the in-flight /saas/auth/change-password request (after the last React render)!
      globalThis.fetch = vi.fn().mockImplementation(async () => {
        saveStoredSaasSession({
          accessToken: 'tok_v1',
          me: {
            ...initialMe,
            workspace: {
              ...initialMe.workspace,
              db_revision: 5,
              db_sha256: 'sha5',
              storage_used_bytes: 4096,
            },
          },
          fetchedAtMs: Date.now(),
        });
        return Response.json({ ok: true, access_token: 'tok_v2_rotated', token_version: 2 });
      }) as unknown as typeof fetch;

      fireEvent.change(screen.getByLabelText('Mật khẩu hiện tại'), {
        target: { value: 'OldPass#123' },
      });
      fireEvent.change(screen.getByLabelText('Mật khẩu mới (>= 8 ký tự)'), {
        target: { value: 'NewPass#456' },
      });
      fireEvent.change(screen.getByLabelText('Xác nhận mật khẩu mới'), {
        target: { value: 'NewPass#456' },
      });
      fireEvent.click(screen.getByText('Cập nhật mật khẩu'));

      await waitFor(() => {
        expect(loadStoredSaasSession()?.accessToken).toBe('tok_v2_rotated');
      });
      expect(loadStoredSaasSession()?.me.workspace.db_revision).toBe(5);
      expect(loadStoredSaasSession()?.me.workspace.storage_used_bytes).toBe(4096);
    } finally {
      globalThis.fetch = originalFetch;
      setSaasApiBaseUrlForTests(null);
    }
  });

  it('blocks Guest routes behind session_expired Auth Modal when a detached authenticated workspace remains after 401 and wipes local data before entering Guest Mode', async () => {
    setPlatformModeForTests('web');
    licenseMocks.getLicenseState.mockResolvedValue({ state: 'NotActivated' });

    let detached = true;
    const logoutAndClearLocal = vi.fn().mockImplementation(async () => {
      detached = false;
    });

    setWebCloudSyncManagerForTests({
      getState: () => ({
        status: 'idle',
        workspaceId: null,
        revision: 0,
        hasPendingChanges: detached,
        isSyncing: false,
        lastSyncedAt: null,
        lastError: null,
        conflict: null,
        storageUsedBytes: 0,
        storageQuotaBytes: 524_288_000,
      }),
      subscribe: () => () => {},
      hasDetachedAuthenticatedWorkspace: () => detached,
      logoutAndClearLocal,
    } as unknown as CloudSyncManager);

    render(<App />);

    // MUST open session_expired Auth Modal AND MUST NOT render Dashboard behind it!
    await waitFor(() => {
      expect(screen.getByTestId('saas-auth-gate')).toBeInTheDocument();
    });
    expect(screen.queryByTestId('web-dashboard')).not.toBeInTheDocument();
    expect(screen.getByTestId('saas-auth-close-btn')).toHaveTextContent(/Xóa dữ liệu cục bộ/i);

    // Dismissing to Guest Mode MUST invoke logoutAndClearLocal() FIRST, then reveal clean Guest Dashboard
    fireEvent.click(screen.getByTestId('saas-auth-close-btn'));

    await waitFor(() => {
      expect(logoutAndClearLocal).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId('web-dashboard')).toBeInTheDocument();
    });
  });
});
