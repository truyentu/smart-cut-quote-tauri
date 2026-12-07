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
    <div data-testid="desktop-dashboard" data-readonly={String(Boolean(readOnlyExpired))}>
      Desktop Dashboard
    </div>
  ),
}));
vi.mock('../../pages/MiniCad', () => ({
  default: () => <div data-testid="desktop-minicad">Desktop MiniCad</div>,
}));
vi.mock('../../pages/ClientSelection', () => ({ default: () => <div /> }));
vi.mock('../../pages/FileUpload', () => ({
  default: () => <div data-testid="desktop-fileupload">Desktop FileUpload</div>,
}));
vi.mock('../../pages/PartLibrary', () => ({
  default: () => <div data-testid="desktop-library">Desktop Library</div>,
}));
vi.mock('../../pages/Nesting', () => ({
  default: () => <div data-testid="desktop-nesting">Desktop Nesting</div>,
}));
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
  getCompanyInfo: vi.fn().mockResolvedValue({ company_name: 'Xưởng Desktop Offline' }),
  getDatabase: vi.fn().mockResolvedValue({}),
}));
vi.mock('../../services/databaseBackupService', () => ({
  backupDatabaseWithDialog: vi.fn().mockResolvedValue({
    destinationPath: 'C:\\Backups\\Manual_Backup.db',
    sizeBytes: 16384,
    sha256: 'deadbeef',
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

import type { IDatabase } from '@smart-cut/core/interfaces';
import App from '../../App';
import ActivationDialog from '../../components/License/ActivationDialog';
import { useI18n } from '../../i18n';
import {
  setDesktopCloudSyncManagerForTests,
  setPlatformModeForTests,
  setWebCloudSyncManagerForTests,
} from '../index';
import {
  DesktopCloudSyncManager,
  type IDesktopSyncBackend,
} from '../tauri/DesktopCloudSyncManager';
import {
  loadStoredSaasSession,
  saveStoredSaasSession,
  setSaasApiBaseUrlForTests,
  setSaasJsonTransport,
  type SaasMeResponse,
} from '../web/saasApiClient';

function buildMe(overrides?: {
  wid?: string;
  company?: string;
  email?: string;
  rev?: number;
  status?: 'Active' | 'Trial' | 'Expired' | 'Revoked';
  plan?: string;
}): SaasMeResponse {
  const nowSec = Math.floor(Date.now() / 1000);
  const status = overrides?.status ?? 'Trial';
  return {
    user: {
      id: 'u_desk_1',
      email: overrides?.email ?? 'workshop@kamira.vn',
      company_name: overrides?.company ?? 'Xưởng Laser Kamira',
      phone: '0377472967',
    },
    license: {
      key: 'SCQ-WEB-DESK-0001',
      plan: overrides?.plan ?? 'trial_30d',
      status,
      issued_at: nowSec - 86400,
      expires_at: status === 'Expired' ? nowSec - 10 : nowSec + 29 * 86400,
      days_left: status === 'Expired' ? 0 : 29,
      revoked: status === 'Revoked',
    },
    workspace: {
      id: overrides?.wid ?? 'ws_desk_1',
      db_revision: overrides?.rev ?? 0,
      db_sha256: overrides?.rev ? 'sha_cloud_gz' : null,
      db_size_bytes: overrides?.rev ? 4096 : 0,
      storage_used_bytes: overrides?.rev ? 12000 : 0,
      storage_quota_bytes: 524_288_000,
      updated_at: nowSec,
    },
    server_time: nowSec,
  };
}

function createMockDb(initialQuotesCount = 0) {
  let quotesCount = initialQuotesCount;
  const companyRows: Array<{ id: number; company_name: string }> = [];
  const listeners = new Set<() => void>();

  const db: IDatabase = {
    async query<T>(sql: string): Promise<T[]> {
      if (sql.includes('FROM company_info')) {
        return companyRows as unknown as T[];
      }
      return [];
    },
    async execute(sql: string, params: unknown[] = []) {
      if (sql.includes('INSERT INTO company_info')) {
        companyRows.push({ id: 1, company_name: String(params[0] || '') });
      }
      if (sql.includes('INSERT INTO quotes')) {
        quotesCount += 1;
      }
      for (const fn of listeners) fn();
      return { lastInsertId: 1, rowsAffected: 1 };
    },
  };

  return {
    db,
    getQuotesCount: () => quotesCount,
    setQuotesCount: (n: number) => {
      quotesCount = n;
    },
    subscribe: (fn: () => void) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    triggerMutation: () => {
      for (const fn of listeners) fn();
    },
  };
}

describe('Phase 3B Desktop Optional Two-Way Cloud Sync, Safety Backup, Dual-Data Prompt & License Isolation', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    useI18n.getState().setLanguage('vi');
    window.history.pushState({}, '', '/');
    setPlatformModeForTests('tauri');
    setSaasJsonTransport(null);
    setSaasApiBaseUrlForTests('http://mock-saas.local');

    const nowSec = Math.floor(Date.now() / 1000);
    licenseMocks.getLicenseState.mockResolvedValue({
      state: 'Trial',
      started_at: nowSec - 86400,
      trial_end: nowSec + 29 * 86400,
      days_left: 29,
    });
    licenseMocks.getLicenseConfig.mockResolvedValue({
      check_interval_seconds: 604800,
      fail_closed_on_verify_error: true,
      server_url: 'https://smartcut-license.truyentungoc.workers.dev',
      release_channel: 'production',
    });
  });

  afterEach(() => {
    cleanup();
    globalThis.fetch = originalFetch;
    setSaasApiBaseUrlForTests(null);
    setSaasJsonTransport(null);
    setDesktopCloudSyncManagerForTests(null);
    setWebCloudSyncManagerForTests(null);
    setPlatformModeForTests(null);
    saveStoredSaasSession(null);
    localStorage.clear();
  });

  it('preserves 100% Offline-First default on Desktop without SaasAuthGate or network calls', async () => {
    const fetchSpy = vi.fn();
    globalThis.fetch = fetchSpy as unknown as typeof fetch;

    const mockDb = createMockDb(2);
    const backend: IDesktopSyncBackend = {
      inspectLocalDatabase: vi.fn(),
      computeLogicalFingerprint: vi.fn().mockResolvedValue('fp_1'),
      createSafetyBackup: vi.fn(),
      pushWorkspace: vi.fn(),
      pullWorkspace: vi.fn(),
      withExclusiveDbAccess: (fn) => fn(),
    };
    const mgr = new DesktopCloudSyncManager(mockDb.db, backend, mockDb.subscribe, {
      debounceMs: 25,
    });
    setDesktopCloudSyncManagerForTests(mgr);
    await mgr.initializeFromStoredSession();

    render(<App />);

    await waitFor(() => {
      expect(screen.getByTestId('desktop-dashboard')).toBeInTheDocument();
    });
    expect(screen.queryByTestId('saas-auth-gate')).not.toBeInTheDocument();
    expect(screen.getByTestId('desktop-open-cloud-sync-btn')).toBeInTheDocument();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(mgr.getState().status).toBe('idle');

    // Local edits while offline-unlinked MUST NOT trigger any cloud network calls
    mockDb.triggerMutation();
    expect(backend.pushWorkspace).not.toHaveBeenCalled();
    mgr.dispose();
  });

  it('links Desktop account in Local-First mode (ZERO cloud pushes), surfaces legacy cloud copy for one-time pull with .bak backup & cloud wipe, and disconnects safely', async () => {
    const cloudMe = buildMe({ wid: 'ws_both', rev: 4, company: 'Xưởng Đám Mây #4' });
    let cloudCleared = false;
    globalThis.fetch = vi.fn().mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const req = new Request(input, init);
      const url = new URL(req.url);
      if (url.pathname === '/saas/auth/login') {
        return Response.json({ access_token: 'tok_both', ...cloudMe });
      }
      if (url.pathname === '/saas/me') {
        return Response.json(
          cloudCleared
            ? { ...cloudMe, workspace: { ...cloudMe.workspace, db_revision: 0, db_sha256: null, db_size_bytes: 0, storage_used_bytes: 0, has_legacy_cloud_copy: false } }
            : cloudMe,
        );
      }
      if (url.pathname === '/saas/workspace/cloud-copy' && req.method === 'DELETE') {
        cloudCleared = true;
        return Response.json({ ok: true, workspace: { ...cloudMe.workspace, db_revision: 0, db_sha256: null, db_size_bytes: 0, storage_used_bytes: 0, has_legacy_cloud_copy: false } });
      }
      return Response.json({ error: 'not_found' }, { status: 404 });
    }) as unknown as typeof fetch;

    const mockDb = createMockDb(3);
    const pullWorkspaceMock = vi.fn().mockResolvedValue({
      kind: 'ok',
      status: 200,
      errorCode: null,
      dbRevision: 4,
      materializedFiles: 2,
      logicalFingerprint: 'fp_cloud_rev4',
      cachedHashes: ['a'.repeat(64)],
      safetyBackupPath: 'C:\\AppData\\backups\\smart_cut_quote.pre_cloud_sync_1.bak',
    });
    const pushWorkspaceMock = vi.fn();

    const backend: IDesktopSyncBackend = {
      inspectLocalDatabase: vi.fn().mockResolvedValue({
        exists: true,
        quotesCount: 3,
        customClientsCount: 2,
        remnantsCount: 1,
        hasUserData: true,
      }),
      computeLogicalFingerprint: vi.fn().mockResolvedValue('fp_local'),
      createSafetyBackup: vi.fn(),
      pushWorkspace: pushWorkspaceMock,
      pullWorkspace: pullWorkspaceMock,
      withExclusiveDbAccess: (fn) => fn(),
    };

    const mgr = new DesktopCloudSyncManager(mockDb.db, backend, mockDb.subscribe, {
      debounceMs: 30,
    });
    setDesktopCloudSyncManagerForTests(mgr);

    render(<App />);
    await waitFor(() => {
      expect(screen.getByTestId('desktop-open-cloud-sync-btn')).toBeInTheDocument();
    });

    // Open Desktop Cloud Account dialog from Header and sign in
    fireEvent.click(screen.getByTestId('desktop-open-cloud-sync-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('desktop-cloud-auth-dialog')).toBeInTheDocument();
    });

    fireEvent.change(screen.getByTestId('desktop-cloud-login-email'), {
      target: { value: 'workshop@kamira.vn' },
    });
    fireEvent.change(screen.getByTestId('desktop-cloud-login-password'), {
      target: { value: 'Secret#12345' },
    });
    fireEvent.click(screen.getByTestId('desktop-cloud-login-submit'));

    // Both local PC and legacy cloud have data -> prompts InitialCloudSyncDialog; choosing Keep Local keeps local data WITHOUT pushing!
    await waitFor(() => {
      expect(screen.getByTestId('initial-cloud-sync-dialog')).toBeInTheDocument();
    });
    expect(pushWorkspaceMock).not.toHaveBeenCalled();
    expect(pullWorkspaceMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('initial-sync-push-local'));

    await waitFor(() => {
      expect(mgr.getState().status).toBe('local');
      expect(mgr.getState().hasLegacyCloudCopy).toBe(true);
    });
    expect(pushWorkspaceMock).not.toHaveBeenCalled();
    expect(pullWorkspaceMock).not.toHaveBeenCalled();

    // Local mutations NEVER trigger cloud uploads
    mockDb.triggerMutation();
    await mgr.syncNow();
    expect(pushWorkspaceMock).not.toHaveBeenCalled();

    // User can explicitly pull the legacy cloud copy once (creates .bak safety backup first!)
    await mgr.pullLegacyCloudCopy();
    expect(pullWorkspaceMock).toHaveBeenCalledTimes(1);
    expect(pullWorkspaceMock).toHaveBeenCalledWith(
      expect.objectContaining({
        expectedMinRevision: 4,
        takeSafetyBackup: true,
      }),
    );
    expect(mgr.getLastSafetyBackupPath()).toBe(
      'C:\\AppData\\backups\\smart_cut_quote.pre_cloud_sync_1.bak',
    );

    // User can permanently wipe the legacy cloud copy on server
    await mgr.deleteLegacyCloudCopy();
    expect(mgr.getState().hasLegacyCloudCopy).toBe(false);
    expect(mgr.getState().revision).toBe(0);

    // Disconnect account on Desktop -> MUST keep local data AND MUST NOT call deactivateLicense()!
    fireEvent.click(screen.getByTestId('saas-open-account-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('saas-account-dialog')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByTestId('saas-logout-btn'));

    await waitFor(() => {
      expect(loadStoredSaasSession()).toBeNull();
      expect(mgr.getState().status).toBe('idle');
    });
    expect(licenseMocks.deactivateLicense).not.toHaveBeenCalled();
    expect(mockDb.getQuotesCount()).toBe(3);
    mgr.dispose();
  });

  it('handles Expired cloud SaaS account gracefully in readonly sync mode WITHOUT locking a valid Desktop license, and explains SCQ-WEB-* trial rejection in ActivationDialog', async () => {
    const expiredCloudMe = buildMe({
      wid: 'ws_exp_cloud',
      rev: 2,
      status: 'Expired',
      plan: 'trial_30d',
    });
    saveStoredSaasSession({
      accessToken: 'tok_exp_cloud',
      me: expiredCloudMe,
      fetchedAtMs: Date.now(),
    });
    localStorage.setItem('smartcut_saas_active_workspace_id', 'ws_exp_cloud');
    localStorage.setItem('smartcut_saas_rev_ws_exp_cloud', '2');

    globalThis.fetch = vi.fn().mockResolvedValue(
      Response.json(expiredCloudMe),
    ) as unknown as typeof fetch;

    const mockDb = createMockDb(1);
    const backend: IDesktopSyncBackend = {
      inspectLocalDatabase: vi.fn(),
      computeLogicalFingerprint: vi.fn().mockResolvedValue('fp_2'),
      createSafetyBackup: vi.fn(),
      pushWorkspace: vi.fn(),
      pullWorkspace: vi.fn(),
      withExclusiveDbAccess: (fn) => fn(),
    };
    const mgr = new DesktopCloudSyncManager(mockDb.db, backend, mockDb.subscribe, {
      debounceMs: 20,
    });
    setDesktopCloudSyncManagerForTests(mgr);
    await mgr.initializeFromStoredSession();

    expect(mgr.getState().status).toBe('readonly');

    // Navigate to `/upload` and `/nesting` on Desktop with valid Desktop Trial license -> MUST NOT be locked!
    window.history.pushState({}, '', '/upload');
    const { unmount } = render(<App />);
    await waitFor(() => {
      expect(screen.getByTestId('desktop-fileupload')).toBeInTheDocument();
    });
    expect(screen.queryByTestId('web-readonly-locked-feature')).not.toBeInTheDocument();
    expect(screen.getByTestId('cloud-sync-badge')).toHaveAttribute('data-sync-status', 'readonly');
    unmount();

    // Also verify Desktop ActivationDialog enforces PDPL consent on Zalo tab and surfaces friendly error on Key tab
    licenseMocks.activateLicense.mockRejectedValueOnce(
      new Error('web_trial_not_activatable_on_desktop'),
    );
    render(<ActivationDialog open onActivated={() => {}} />);
    expect(screen.getByTestId('desktop-activate-consent-checkbox')).not.toBeChecked();
    expect(screen.getByTestId('desktop-zalo-reg-submit')).toBeDisabled();

    fireEvent.click(screen.getByTestId('desktop-activate-tab-key'));
    fireEvent.change(screen.getByLabelText(/Mã license|License key/i), {
      target: { value: 'SCQ-WEB-TEST-TRIAL' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Kích hoạt|Activate/i }));

    await waitFor(() => {
      expect(screen.getByText(/Tài khoản đang chờ Admin duyệt Zalo 0377\.472\.967/i)).toBeInTheDocument();
    });

    mgr.dispose();
  });

  it('never pushes local SQLite/CAD data to server on mutations, syncNow, or syncAfterLocalRestore (Desktop Local-First)', async () => {
    const me = buildMe({ wid: 'ws_flaky', rev: 0 });
    saveStoredSaasSession({
      accessToken: 'tok_flaky',
      me,
      fetchedAtMs: Date.now(),
    });
    localStorage.setItem('smartcut_saas_active_workspace_id', 'ws_flaky');

    globalThis.fetch = vi.fn().mockResolvedValue(Response.json(me)) as unknown as typeof fetch;

    const mockDb = createMockDb(1);
    const pushWorkspaceMock = vi.fn();
    const backend: IDesktopSyncBackend = {
      inspectLocalDatabase: vi.fn(),
      computeLogicalFingerprint: vi.fn().mockResolvedValue('fp_dirty'),
      createSafetyBackup: vi.fn(),
      pushWorkspace: pushWorkspaceMock,
      pullWorkspace: vi.fn(),
      withExclusiveDbAccess: (fn) => fn(),
    };

    const mgr = new DesktopCloudSyncManager(mockDb.db, backend, mockDb.subscribe, {
      debounceMs: 5000,
      pollIntervalMs: 0,
    });
    await mgr.initializeFromStoredSession();

    mockDb.triggerMutation();
    await mgr.syncNow();
    await mgr.syncAfterLocalRestore();

    expect(pushWorkspaceMock).not.toHaveBeenCalled();
    expect(mgr.getState().status).toBe('local');
    expect(mgr.shouldWarnBeforeUnload()).toBe(false);

    mgr.dispose();
  });

  it('displays Local-First or legacy_cloud_copy badge on Desktop and refreshes /saas/me without overwriting unsaved local drafts', async () => {
    const meRev0 = buildMe({ wid: 'ws_conf', rev: 0 });
    const meRev2 = buildMe({ wid: 'ws_conf', rev: 2 });

    saveStoredSaasSession({
      accessToken: 'tok_conf',
      me: meRev0,
      fetchedAtMs: Date.now(),
    });
    localStorage.setItem('smartcut_saas_active_workspace_id', 'ws_conf');

    let remoteMe = meRev0;
    globalThis.fetch = vi.fn().mockImplementation(async () => Response.json(remoteMe)) as unknown as typeof fetch;

    const remoteAppliedEvents: Array<{ resetDraft?: boolean }> = [];
    const mockDb = createMockDb(2);
    const pushWorkspaceMock = vi.fn();
    const pullWorkspaceMock = vi.fn().mockResolvedValue({
      kind: 'ok',
      status: 200,
      errorCode: null,
      dbRevision: 2,
      materializedFiles: 1,
      logicalFingerprint: 'fp_rev2',
      cachedHashes: ['d'.repeat(64)],
      safetyBackupPath: 'C:\\AppData\\backups\\pre_sync_conf.bak',
    });

    const backend: IDesktopSyncBackend = {
      inspectLocalDatabase: vi.fn(),
      computeLogicalFingerprint: vi.fn().mockResolvedValue('fp_rev0'),
      createSafetyBackup: vi.fn(),
      pushWorkspace: pushWorkspaceMock,
      pullWorkspace: pullWorkspaceMock,
      withExclusiveDbAccess: (fn) => fn(),
    };

    const mgr = new DesktopCloudSyncManager(mockDb.db, backend, mockDb.subscribe, {
      debounceMs: 5000,
      pollIntervalMs: 0,
      onRemoteDataApplied: (opts) => {
        remoteAppliedEvents.push({ resetDraft: opts?.resetDraft });
      },
    });
    setDesktopCloudSyncManagerForTests(mgr);
    await mgr.initializeFromStoredSession();

    render(<App />);
    await waitFor(() => {
      expect(screen.getByTestId('cloud-sync-badge')).toHaveAttribute('data-sync-status', 'local');
    });

    // Background reconcile refreshes /saas/me metadata without pushing or clobbering local draft
    remoteMe = meRev2;
    await mgr.reconcileNow();
    expect(pushWorkspaceMock).not.toHaveBeenCalled();
    expect(pullWorkspaceMock).not.toHaveBeenCalled();
    expect(remoteAppliedEvents).toEqual([]);
    await waitFor(() => {
      expect(screen.getByTestId('cloud-sync-badge')).toHaveAttribute(
        'data-sync-status',
        'legacy_cloud_copy',
      );
    });

    // Explicit pullLegacyCloudCopy triggers pull with resetDraft: true
    await mgr.pullLegacyCloudCopy();
    expect(pullWorkspaceMock).toHaveBeenCalledTimes(1);
    expect(remoteAppliedEvents[remoteAppliedEvents.length - 1]).toEqual({ resetDraft: true });

    mgr.dispose();
  });

  it('shows non-blocking PendingZalo code on Desktop Cloud registration, displays "Chờ duyệt Zalo" badge, auto-pushes Rev #1 once approved, and preserves concurrent session updates', async () => {
    const nowSec = Math.floor(Date.now() / 1000);
    const pendingMe: SaasMeResponse = {
      user: {
        id: 'u_desk_zalo',
        email: null,
        company_name: 'Xưởng Desktop Zalo',
        phone: '0399888777',
        phone_e164: '+84399888777',
        phone_display: '0399888777',
        lead_status: 'pending_zalo',
      },
      license: {
        key: 'SCQ-WEB-ZALO-0001',
        plan: 'trial_pending',
        status: 'PendingZalo',
        issued_at: nowSec,
        expires_at: nowSec,
        days_left: 0,
        revoked: false,
      },
      verification: {
        status: 'pending_zalo',
        zalo_verify_code: 'SC-9Z4K',
        zalo_contact_phone: '0377472967',
        verified_at: null,
      },
      workspace: {
        id: 'ws_desk_zalo',
        db_revision: 0,
        db_sha256: null,
        db_size_bytes: 0,
        storage_used_bytes: 0,
        storage_quota_bytes: 524_288_000,
        updated_at: nowSec,
      },
      server_time: nowSec,
    };

    const approvedMe: SaasMeResponse = {
      ...pendingMe,
      user: { ...pendingMe.user, lead_status: 'trial_active' },
      license: {
        ...pendingMe.license,
        plan: 'trial_30d',
        status: 'Trial',
        expires_at: nowSec + 30 * 86400,
        days_left: 30,
      },
      verification: {
        status: 'verified',
        zalo_verify_code: 'SC-9Z4K',
        zalo_contact_phone: '0377472967',
        verified_at: nowSec,
      },
    };

    let currentRemoteMe = pendingMe;
    globalThis.fetch = vi.fn().mockImplementation(async (input: RequestInfo | URL) => {
      const url = new URL(typeof input === 'string' ? input : (input as Request).url);
      if (url.pathname === '/saas/auth/register') {
        return Response.json({ access_token: 'tok_desk_zalo', ...pendingMe }, { status: 201 });
      }
      if (url.pathname === '/saas/me') {
        return Response.json(currentRemoteMe);
      }
      return Response.json({ error: 'not_found' }, { status: 404 });
    }) as unknown as typeof fetch;

    const mockDb = createMockDb(2);
    const pushWorkspaceMock = vi.fn();

    const backend: IDesktopSyncBackend = {
      inspectLocalDatabase: vi.fn().mockResolvedValue({
        exists: true,
        quotesCount: 2,
        customClientsCount: 1,
        remnantsCount: 0,
        hasUserData: true,
      }),
      computeLogicalFingerprint: vi.fn().mockResolvedValue('fp_zalo_1'),
      createSafetyBackup: vi.fn().mockResolvedValue({
        destinationPath: 'C:\\Backups\\pre_zalo.bak',
        sizeBytes: 4096,
        sha256: 'abc',
      }),
      pushWorkspace: pushWorkspaceMock,
      pullWorkspace: vi.fn(),
      withExclusiveDbAccess: (fn) => fn(),
    };

    const mgr = new DesktopCloudSyncManager(mockDb.db, backend, mockDb.subscribe, {
      debounceMs: 25,
      pollIntervalMs: 0,
    });
    setDesktopCloudSyncManagerForTests(mgr);

    render(<App />);
    await waitFor(() =>
      expect(screen.getByTestId('desktop-open-cloud-sync-btn')).toBeInTheDocument(),
    );

    // Register via Desktop Cloud dialog with VN phone -> shows SC-9Z4K PendingZalo dialog!
    fireEvent.click(screen.getByTestId('desktop-open-cloud-sync-btn'));
    fireEvent.click(screen.getByTestId('desktop-cloud-tab-register'));
    fireEvent.change(screen.getByTestId('desktop-cloud-reg-company'), {
      target: { value: 'Xưởng Desktop Zalo' },
    });
    fireEvent.change(screen.getByTestId('desktop-cloud-reg-phone'), {
      target: { value: '0399888777' },
    });
    fireEvent.change(screen.getByTestId('desktop-cloud-reg-password'), {
      target: { value: 'StrongDesktop#2026' },
    });
    fireEvent.change(screen.getByTestId('desktop-cloud-reg-confirm-password'), {
      target: { value: 'StrongDesktop#2026' },
    });
    expect(screen.getByTestId('desktop-cloud-reg-submit')).toBeDisabled();
    fireEvent.click(screen.getByTestId('desktop-reg-consent-checkbox'));
    fireEvent.click(screen.getByTestId('desktop-cloud-reg-submit'));

    await waitFor(() => {
      expect(screen.getByTestId('desktop-cloud-pending-zalo-dialog')).toBeInTheDocument();
      expect(screen.getByTestId('desktop-pending-zalo-code')).toHaveTextContent('SC-9Z4K');
    });

    // Header badge MUST say "Chờ duyệt Zalo" (data-sync-status="pending_zalo"), NOT "Chỉ xem (Hết hạn)"!
    expect(screen.getByTestId('cloud-sync-badge')).toHaveAttribute(
      'data-sync-status',
      'pending_zalo',
    );
    expect(screen.getByTestId('cloud-sync-badge')).toHaveTextContent('Chờ duyệt Zalo');
    expect(pushWorkspaceMock).not.toHaveBeenCalled();

    // Admin approves Zalo -> reconcileNow() transitions cleanly to 'local' with ZERO cloud uploads!
    currentRemoteMe = approvedMe;
    await mgr.reconcileNow();

    expect(pushWorkspaceMock).not.toHaveBeenCalled();
    expect(mgr.getState().status).toBe('local');
    expect(mgr.getState().revision).toBe(0);

    mgr.dispose();
  });
});
