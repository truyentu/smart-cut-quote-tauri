import { invoke } from '@tauri-apps/api/core';
import type { IDatabase } from '@smart-cut/core/interfaces';
import type { BackupResult } from '../../services/databaseBackupService';
import type {
  CloudSyncState,
  CloudSyncStatus,
} from '../web/CloudSyncManager';
import {
  SaasApiError,
  loadStoredSaasSession,
  mapSaasErrorCodeToMessage,
  saasDeleteWorkspaceCloudCopy,
  saasGetMe,
  saasLogin,
  saasRegister,
  saveStoredSaasSession,
  type SaasAuthResponse,
  type SaasConsentInput,
  type SaasMeResponse,
} from '../web/saasApiClient';

export interface LocalUserDataSummary {
  exists: boolean;
  quotesCount: number;
  customClientsCount: number;
  remnantsCount: number;
  hasUserData: boolean;
}

export type DesktopPushIpcResult =
  | {
      kind: 'ok';
      dbRevision: number;
      dbSha256: string;
      dbSizeBytes: number;
      storageUsedBytes: number;
      updatedAt: number;
      logicalFingerprint: string;
      uploadedHashes: string[];
      safetyBackupPath: string | null;
    }
  | {
      kind: 'conflict';
      expectedRevision: number;
      latestRevision: number;
      latestSha256: string | null;
      updatedAt: number;
      uploadedHashes?: string[];
      safetyBackupPath: string | null;
    }
  | {
      kind: 'httpError';
      status: number;
      code: string;
      uploadedHashes?: string[];
      safetyBackupPath: string | null;
    }
  | {
      kind: 'networkError';
      message: string;
      uploadedHashes?: string[];
      safetyBackupPath: string | null;
    };

export interface DesktopPullIpcResult {
  kind: 'ok' | 'http_error';
  status: number;
  errorCode: string | null;
  dbRevision: number;
  materializedFiles: number;
  logicalFingerprint: string;
  cachedHashes: string[];
  safetyBackupPath: string | null;
}

export interface IDesktopSyncBackend {
  inspectLocalDatabase(): Promise<LocalUserDataSummary>;
  computeLogicalFingerprint(): Promise<string>;
  createSafetyBackup(): Promise<BackupResult | null>;
  pushWorkspace(args: {
    token: string;
    expectedRevision: number;
    knownUploadedHashes: string[];
    takeSafetyBackup: boolean;
  }): Promise<DesktopPushIpcResult>;
  pullWorkspace(args: {
    token: string;
    expectedMinRevision: number;
    takeSafetyBackup: boolean;
  }): Promise<DesktopPullIpcResult>;
  withExclusiveDbAccess<T>(fn: () => Promise<T>): Promise<T>;
}

export type DesktopAuthAttemptResult =
  | {
      outcome: 'completed';
      auth: SaasAuthResponse;
      safetyBackupPath: string | null;
    }
  | {
      outcome: 'needs_initial_direction';
      auth: SaasAuthResponse;
      localSummary: LocalUserDataSummary;
    };

const ACTIVE_WORKSPACE_KEY = 'smartcut_saas_active_workspace_id';
const REV_KEY_PREFIX = 'smartcut_saas_rev_';
const PENDING_KEY_PREFIX = 'smartcut_saas_pending_';
const FINGERPRINT_KEY_PREFIX = 'smartcut_desktop_fp_';
const SAFETY_BACKUP_KEY_PREFIX = 'smartcut_desktop_safety_bak_';

function isLicenseWritable(me: SaasMeResponse): boolean {
  return me.license.status === 'Active' || me.license.status === 'Trial';
}

function computeHasLegacyCloudCopy(me: SaasMeResponse): boolean {
  if (typeof me.workspace.has_legacy_cloud_copy === 'boolean') {
    return me.workspace.has_legacy_cloud_copy;
  }
  return me.workspace.db_revision > 0 || me.workspace.storage_used_bytes > 0;
}

function isNetworkFailure(err: unknown): boolean {
  if (err instanceof SaasApiError) {
    return err.status >= 500 || err.status === 429;
  }
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes('NETWORK_ERROR')) return true;
  return true;
}

function writeActiveWorkspaceId(wid: string | null): void {
  try {
    if (wid) {
      localStorage.setItem(ACTIVE_WORKSPACE_KEY, wid);
    } else {
      localStorage.removeItem(ACTIVE_WORKSPACE_KEY);
    }
  } catch {
    // Ignore storage error
  }
}

function readLocalWorkspaceRevision(wid: string): number {
  try {
    const raw = localStorage.getItem(`${REV_KEY_PREFIX}${wid}`);
    const n = raw ? Number.parseInt(raw, 10) : 0;
    return Number.isFinite(n) && n >= 0 ? n : 0;
  } catch {
    return 0;
  }
}

function writeLocalWorkspaceRevision(wid: string, rev: number): void {
  try {
    localStorage.setItem(`${REV_KEY_PREFIX}${wid}`, String(rev));
  } catch {
    // Ignore
  }
}

function writeLocalPendingFlag(wid: string, pending: boolean): void {
  try {
    if (pending) {
      localStorage.setItem(`${PENDING_KEY_PREFIX}${wid}`, '1');
    } else {
      localStorage.removeItem(`${PENDING_KEY_PREFIX}${wid}`);
    }
  } catch {
    // Ignore
  }
}

function readLocalFingerprint(wid: string): string | null {
  try {
    return localStorage.getItem(`${FINGERPRINT_KEY_PREFIX}${wid}`);
  } catch {
    return null;
  }
}

function writeLocalFingerprint(wid: string, fp: string | null): void {
  try {
    if (fp) {
      localStorage.setItem(`${FINGERPRINT_KEY_PREFIX}${wid}`, fp);
    } else {
      localStorage.removeItem(`${FINGERPRINT_KEY_PREFIX}${wid}`);
    }
  } catch {
    // Ignore
  }
}

function readSafetyBackupDone(wid: string): string | null {
  try {
    return localStorage.getItem(`${SAFETY_BACKUP_KEY_PREFIX}${wid}`);
  } catch {
    return null;
  }
}

function writeSafetyBackupDone(wid: string, backupPath: string): void {
  try {
    localStorage.setItem(`${SAFETY_BACKUP_KEY_PREFIX}${wid}`, backupPath);
  } catch {
    // Ignore
  }
}

export function createDefaultTauriSyncBackend(
  withExclusiveDbAccess: <T>(fn: () => Promise<T>) => Promise<T>,
): IDesktopSyncBackend {
  return {
    inspectLocalDatabase: () => invoke<LocalUserDataSummary>('inspect_local_database_for_sync'),
    computeLogicalFingerprint: () => invoke<string>('compute_desktop_db_fingerprint'),
    createSafetyBackup: () => invoke<BackupResult | null>('create_cloud_sync_safety_backup'),
    pushWorkspace: (args) =>
      invoke<DesktopPushIpcResult>('push_desktop_workspace_to_cloud', {
        token: args.token,
        expectedRevision: args.expectedRevision,
        knownUploadedHashes: args.knownUploadedHashes,
        takeSafetyBackup: args.takeSafetyBackup,
      }),
    pullWorkspace: (args) =>
      invoke<DesktopPullIpcResult>('pull_cloud_workspace_to_desktop', {
        token: args.token,
        expectedMinRevision: args.expectedMinRevision,
        takeSafetyBackup: args.takeSafetyBackup,
      }),
    withExclusiveDbAccess,
  };
}

export class DesktopCloudSyncManager {
  private state: CloudSyncState = {
    status: 'idle',
    workspaceId: null,
    revision: 0,
    hasPendingChanges: false,
    isSyncing: false,
    lastSyncedAt: null,
    lastError: null,
    conflict: null,
    storageUsedBytes: 0,
    storageQuotaBytes: 524_288_000,
    hasLegacyCloudCopy: false,
  };

  private readonly listeners = new Set<(state: CloudSyncState) => void>();
  private readonly uploadedFileHashes = new Set<string>();
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private inFlightSync: Promise<void> | null = null;
  private isHydrating = false;
  private loadedDbRevision = 0;
  private lastSyncedFingerprint: string | null = null;
  private lastSafetyBackupPath: string | null = null;
  private mutationSeq = 0;
  private lastWindowFocusCheckMs = 0;
  private pendingInitialChoice: {
    auth: SaasAuthResponse;
    localSummary: LocalUserDataSummary;
  } | null = null;

  private readonly unsubDb: (() => void) | null;
  private readonly onRemoteDataApplied?: (options?: {
    resetDraft?: boolean;
  }) => Promise<void> | void;

  constructor(
    private readonly db: IDatabase,
    private readonly backend: IDesktopSyncBackend,
    subscribeDbMutations: (listener: () => void) => () => void,
    options?: {
      debounceMs?: number;
      pollIntervalMs?: number;
      onRemoteDataApplied?: (options?: { resetDraft?: boolean }) => Promise<void> | void;
    },
  ) {
    this.onRemoteDataApplied = options?.onRemoteDataApplied;
    this.unsubDb = subscribeDbMutations(() => {
      this.handleLocalMutation();
    });

    if (typeof window !== 'undefined') {
      window.addEventListener('beforeunload', this.handleBeforeUnload);
      window.addEventListener('online', this.handleOnline);
      window.addEventListener('offline', this.handleOffline);
      window.addEventListener('focus', this.handleWindowFocus);
      if (typeof document !== 'undefined') {
        document.addEventListener('visibilitychange', this.handleVisibilityChange);
      }
      const pollMs = options?.pollIntervalMs ?? 30_000;
      if (pollMs > 0) {
        this.pollTimer = setInterval(() => {
          this.handleBackgroundPoll();
        }, pollMs);
      }
    }
  }

  dispose(): void {
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    if (this.retryTimer) clearTimeout(this.retryTimer);
    if (this.pollTimer) clearInterval(this.pollTimer);
    this.unsubDb?.();
    if (typeof window !== 'undefined') {
      window.removeEventListener('beforeunload', this.handleBeforeUnload);
      window.removeEventListener('online', this.handleOnline);
      window.removeEventListener('offline', this.handleOffline);
      window.removeEventListener('focus', this.handleWindowFocus);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', this.handleVisibilityChange);
      }
    }
  }

  getState(): CloudSyncState {
    return { ...this.state };
  }

  getLastSafetyBackupPath(): string | null {
    if (this.lastSafetyBackupPath) return this.lastSafetyBackupPath;
    const session = loadStoredSaasSession();
    return session ? readSafetyBackupDone(session.me.workspace.id) : null;
  }

  getPendingInitialChoice(): {
    auth: SaasAuthResponse;
    localSummary: LocalUserDataSummary;
  } | null {
    return this.pendingInitialChoice;
  }

  cancelPendingInitialChoice(): void {
    this.pendingInitialChoice = null;
  }

  subscribe(listener: (state: CloudSyncState) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  shouldWarnBeforeUnload(): boolean {
    if (this.state.status === 'readonly' || this.state.status === 'idle') {
      return false;
    }
    return this.state.isSyncing;
  }

  private updateState(patch: Partial<CloudSyncState>): void {
    this.state = { ...this.state, ...patch };
    const snap = this.getState();
    for (const listener of this.listeners) {
      try {
        listener(snap);
      } catch {
        // Ignore subscriber error
      }
    }
  }

  private async notifyRemoteDataApplied(options?: { resetDraft?: boolean }): Promise<void> {
    if (this.onRemoteDataApplied) {
      await this.onRemoteDataApplied(options);
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('smartcut-cloud-hydrated'));
    }
  }

  private readonly handleBeforeUnload = (event: BeforeUnloadEvent): string | undefined => {
    if (!this.shouldWarnBeforeUnload()) {
      return undefined;
    }
    event.preventDefault();
    event.returnValue = '';
    return '';
  };

  private readonly handleOnline = (): void => {
    const session = loadStoredSaasSession();
    if (!session) return;
    if (this.state.status === 'offline' || this.state.hasPendingChanges) {
      void this.reconcileNow();
    }
  };

  private readonly handleOffline = (): void => {
    const session = loadStoredSaasSession();
    if (!session) return;
    if (this.state.status !== 'conflict' && this.state.status !== 'readonly') {
      this.updateState({ status: 'offline' });
    }
  };

  private readonly handleWindowFocus = (): void => {
    const session = loadStoredSaasSession();
    if (!session) return;
    const now = Date.now();
    if (now - this.lastWindowFocusCheckMs < 5_000) return;
    this.lastWindowFocusCheckMs = now;
    if (!this.inFlightSync && !this.isHydrating && this.state.status !== 'conflict') {
      void this.reconcileNow();
    }
  };

  private readonly handleVisibilityChange = (): void => {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      this.handleWindowFocus();
    }
  };

  private handleBackgroundPoll(): void {
    const session = loadStoredSaasSession();
    if (!session) return;
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    if (
      !this.inFlightSync &&
      !this.isHydrating &&
      this.state.status === 'synced' &&
      !this.state.hasPendingChanges
    ) {
      void this.reconcileNow();
    }
  }

  private handleLocalMutation(): void {
    // Local-First PDPL Architecture: Desktop keeps 100% of quotes, clients, and CAD files
    // strictly on the workshop's local PC — never pushes database mutations to SmartCut servers.
    if (this.isHydrating) return;
    this.mutationSeq += 1;
  }

  async initializeFromStoredSession(): Promise<void> {
    const session = loadStoredSaasSession();
    if (!session) {
      this.loadedDbRevision = 0;
      this.lastSyncedFingerprint = null;
      this.updateState({
        status: 'idle',
        workspaceId: null,
        revision: 0,
        hasPendingChanges: false,
        isSyncing: false,
        conflict: null,
        hasLegacyCloudCopy: false,
      });
      return;
    }

    const wid = session.me.workspace.id;
    this.loadedDbRevision = readLocalWorkspaceRevision(wid);
    this.lastSyncedFingerprint = readLocalFingerprint(wid);
    this.lastSafetyBackupPath = readSafetyBackupDone(wid);
    writeLocalPendingFlag(wid, false);

    const initialStatus: CloudSyncStatus = !isLicenseWritable(session.me) ? 'readonly' : 'local';

    this.updateState({
      workspaceId: wid,
      revision: this.loadedDbRevision,
      hasPendingChanges: false,
      storageUsedBytes: session.me.workspace.storage_used_bytes,
      storageQuotaBytes: session.me.workspace.storage_quota_bytes,
      hasLegacyCloudCopy: computeHasLegacyCloudCopy(session.me),
      status: initialStatus,
    });

    await this.reconcileNow();
  }

  /**
   * Poll `/saas/me` once and reconcile bidirectional changes:
   * - Pulls remote snapshot if Web SaaS advanced `db_revision` (and local has no conflicting edits).
   * - Pushes local snapshot if local has real business data mutations.
   * - Does 0 uploads when neither side changed!
   */
  async reconcileNow(): Promise<void> {
    const session = loadStoredSaasSession();
    if (!session) return;

    try {
      const freshMe = await saasGetMe(session.accessToken);
      const latestSession = loadStoredSaasSession();
      const activeToken =
        latestSession && latestSession.me.workspace.id === freshMe.workspace.id
          ? latestSession.accessToken
          : session.accessToken;
      saveStoredSaasSession({
        accessToken: activeToken,
        me: freshMe,
        fetchedAtMs: Date.now(),
      });
      await this.reconcileWithMe(activeToken, freshMe);
    } catch (err) {
      if (err instanceof SaasApiError && err.status === 401) {
        await this.handleUnauthorizedSession();
        return;
      }
      if (isNetworkFailure(err)) {
        this.updateState({
          isSyncing: false,
          status: this.state.status === 'conflict' ? 'conflict' : 'offline',
        });
      }
    }
  }

  async reconcileWithMe(_token: string, me: SaasMeResponse): Promise<void> {
    const wid = me.workspace.id;
    const hasLegacy = computeHasLegacyCloudCopy(me);
    writeLocalPendingFlag(wid, false);

    this.updateState({
      workspaceId: wid,
      revision: this.loadedDbRevision,
      isSyncing: false,
      hasPendingChanges: false,
      conflict: null,
      storageUsedBytes: me.workspace.storage_used_bytes,
      storageQuotaBytes: me.workspace.storage_quota_bytes,
      hasLegacyCloudCopy: hasLegacy,
      status: isLicenseWritable(me) ? 'local' : 'readonly',
    });
  }

  /**
   * Explicit 1-click One-Time Migration Pull on Desktop (creates an automatic `.pre_cloud_sync_*.bak`
   * safety backup BEFORE downloading the legacy cloud copy).
   */
  async pullLegacyCloudCopy(): Promise<{ revision: number; safetyBackupPath: string | null }> {
    const session = loadStoredSaasSession();
    if (!session) {
      throw new Error('Vui lòng đăng nhập tài khoản trước khi tải bản sao cũ.');
    }

    const freshMe = await saasGetMe(session.accessToken);
    saveStoredSaasSession({
      accessToken: session.accessToken,
      me: freshMe,
      fetchedAtMs: Date.now(),
    });

    if (freshMe.workspace.db_revision <= 0) {
      this.updateState({
        hasLegacyCloudCopy: false,
        storageUsedBytes: freshMe.workspace.storage_used_bytes,
      });
      throw new Error('Không còn bản sao dữ liệu cũ nào trên máy chủ SmartCut.');
    }

    const safetyBackupPath = await this.pullRemoteWorkspaceInternal(session.accessToken, freshMe, {
      takeSafetyBackup: true,
      resetDraft: true,
    });
    return { revision: this.loadedDbRevision, safetyBackupPath };
  }

  /**
   * Permanently deletes the legacy cloud snapshot & CAD files on SmartCut server
   * (`DELETE /saas/workspace/cloud-copy`) while keeping 100% of local Desktop SQLite data intact.
   */
  async deleteLegacyCloudCopy(): Promise<{ deletedFiles: number }> {
    const session = loadStoredSaasSession();
    if (!session) {
      throw new Error('Vui lòng đăng nhập tài khoản trước khi xóa bản sao trên máy chủ.');
    }

    const res = await saasDeleteWorkspaceCloudCopy(session.accessToken);
    const updatedMe: SaasMeResponse = {
      ...session.me,
      workspace: {
        ...session.me.workspace,
        has_legacy_cloud_copy: false,
        db_revision: 0,
        db_sha256: null,
        db_size_bytes: 0,
        storage_used_bytes: 0,
      },
    };
    saveStoredSaasSession({
      accessToken: session.accessToken,
      me: updatedMe,
      fetchedAtMs: Date.now(),
    });

    this.loadedDbRevision = 0;
    writeLocalWorkspaceRevision(session.me.workspace.id, 0);
    this.updateState({
      revision: 0,
      hasLegacyCloudCopy: false,
      storageUsedBytes: 0,
      status: isLicenseWritable(updatedMe) ? 'local' : 'readonly',
    });

    return { deletedFiles: res.deleted_files };
  }

  /**
   * Desktop Account Registration (Local-First — NEVER pushes local PC database to SmartCut servers).
   */
  async registerDesktopAccount(input: {
    phone: string;
    password: string;
    company_name: string;
    email?: string;
    consent?: SaasConsentInput;
  }): Promise<DesktopAuthAttemptResult> {
    const auth = await saasRegister(input);
    const { access_token: accessToken, ...me } = auth;
    const wid = me.workspace.id;

    await this.seedCompanyInfoIfEmptySilent(me);
    this.loadedDbRevision = 0;
    writeLocalWorkspaceRevision(wid, 0);
    writeLocalPendingFlag(wid, false);
    writeActiveWorkspaceId(wid);
    saveStoredSaasSession({
      accessToken,
      me,
      fetchedAtMs: Date.now(),
    });

    this.updateState({
      workspaceId: wid,
      revision: 0,
      hasPendingChanges: false,
      isSyncing: false,
      conflict: null,
      hasLegacyCloudCopy: computeHasLegacyCloudCopy(me),
      storageUsedBytes: me.workspace.storage_used_bytes,
      storageQuotaBytes: me.workspace.storage_quota_bytes,
      status: isLicenseWritable(me) ? 'local' : 'readonly',
    });

    return {
      outcome: 'completed',
      auth,
      safetyBackupPath: null,
    };
  }

  /**
   * Desktop Account Sign-In (Local-First):
   * - NEVER pushes local Desktop database to SmartCut servers.
   * - If the account has a pre-migration legacy cloud snapshot (`db_revision > 0`) AND local Desktop
   *   has no user data yet, offers/performs safe one-time pull (taking automatic safety backup first).
   */
  async loginDesktopAccount(
    input:
      | { identifier: string; password: string }
      | { email: string; password: string },
  ): Promise<DesktopAuthAttemptResult> {
    const auth = await saasLogin(input);
    const { access_token: accessToken, ...me } = auth;
    const wid = me.workspace.id;
    const hasLegacy = computeHasLegacyCloudCopy(me);
    const localSummary = await this.backend.inspectLocalDatabase();

    // If BOTH local Desktop has quotes AND legacy cloud snapshot exists, let user explicitly choose
    if (localSummary.hasUserData && me.workspace.db_revision > 0) {
      this.pendingInitialChoice = { auth, localSummary };
      return {
        outcome: 'needs_initial_direction',
        auth,
        localSummary,
      };
    }

    if (me.workspace.db_revision > 0 && !localSummary.hasUserData) {
      const safetyPath = await this.pullRemoteWorkspaceInternal(accessToken, me, {
        takeSafetyBackup: true,
        deferSessionPersistence: true,
      });
      writeActiveWorkspaceId(wid);
      saveStoredSaasSession({
        accessToken,
        me,
        fetchedAtMs: Date.now(),
      });
      await this.notifyRemoteDataApplied({ resetDraft: true });
      return {
        outcome: 'completed',
        auth,
        safetyBackupPath: safetyPath,
      };
    }

    await this.seedCompanyInfoIfEmptySilent(me);
    writeActiveWorkspaceId(wid);
    writeLocalPendingFlag(wid, false);
    saveStoredSaasSession({
      accessToken,
      me,
      fetchedAtMs: Date.now(),
    });
    this.updateState({
      workspaceId: wid,
      revision: this.loadedDbRevision,
      hasPendingChanges: false,
      isSyncing: false,
      conflict: null,
      hasLegacyCloudCopy: hasLegacy,
      storageUsedBytes: me.workspace.storage_used_bytes,
      storageQuotaBytes: me.workspace.storage_quota_bytes,
      status: isLicenseWritable(me) ? 'local' : 'readonly',
    });

    await this.notifyRemoteDataApplied();
    return {
      outcome: 'completed',
      auth,
      safetyBackupPath: null,
    };
  }

  /**
   * Complete initial sync after the user selects a direction in `InitialCloudSyncDialog`:
   * - `'pull_remote'`: Takes automatic `.pre_cloud_sync_*.bak` of local DB, then pulls Cloud workspace.
   * - `'push_local'`: Takes automatic `.pre_cloud_sync_*.bak` of local DB, then pushes local Desktop DB over Cloud.
   */
  async completeInitialSyncDirection(
    direction: 'pull_remote' | 'push_local',
  ): Promise<{ safetyBackupPath: string | null }> {
    const choice = this.pendingInitialChoice;
    if (!choice) {
      throw new Error('Không có phiên xác nhận đồng bộ ban đầu nào đang chờ.');
    }

    const { access_token: accessToken, ...me } = choice.auth;
    const wid = me.workspace.id;

    if (direction === 'pull_remote') {
      const safetyPath = await this.pullRemoteWorkspaceInternal(accessToken, me, {
        takeSafetyBackup: true,
        deferSessionPersistence: true,
      });
      this.pendingInitialChoice = null;
      const syncedMe: SaasMeResponse = {
        ...me,
        workspace: {
          ...me.workspace,
          db_revision: this.loadedDbRevision,
        },
      };
      writeActiveWorkspaceId(wid);
      saveStoredSaasSession({
        accessToken,
        me: syncedMe,
        fetchedAtMs: Date.now(),
      });
      await this.notifyRemoteDataApplied({ resetDraft: true });
      return { safetyBackupPath: safetyPath };
    }

    // direction === 'push_local' -> Under Local-First PDPL mode, keep local Desktop DB without uploading to server
    this.pendingInitialChoice = null;
    await this.seedCompanyInfoIfEmptySilent(me);
    writeLocalPendingFlag(wid, false);
    writeActiveWorkspaceId(wid);
    saveStoredSaasSession({
      accessToken,
      me,
      fetchedAtMs: Date.now(),
    });
    this.updateState({
      workspaceId: wid,
      revision: this.loadedDbRevision,
      hasPendingChanges: false,
      isSyncing: false,
      conflict: null,
      hasLegacyCloudCopy: computeHasLegacyCloudCopy(me),
      storageUsedBytes: me.workspace.storage_used_bytes,
      storageQuotaBytes: me.workspace.storage_quota_bytes,
      status: isLicenseWritable(me) ? 'local' : 'readonly',
    });
    await this.notifyRemoteDataApplied();
    return { safetyBackupPath: null };
  }

  // Compatibility wrappers matching `CloudSyncManager` signature
  async registerAccount(input: {
    phone: string;
    password: string;
    company_name: string;
    email?: string;
    consent?: SaasConsentInput;
  }): Promise<SaasAuthResponse> {
    const res = await this.registerDesktopAccount(input);
    return res.auth;
  }

  async loginAccount(
    input:
      | { identifier: string; password: string }
      | { email: string; password: string },
  ): Promise<SaasAuthResponse> {
    const res = await this.loginDesktopAccount(input);
    return res.auth;
  }

  private async seedCompanyInfoIfEmptySilent(me: SaasMeResponse): Promise<void> {
    const prevHydrating = this.isHydrating;
    this.isHydrating = true;
    try {
      const existing = await this.db.query<{ id: number; company_name: string }>(
        'SELECT id, company_name FROM company_info LIMIT 1',
      );
      if (existing.length === 0) {
        await this.db.execute(
          'INSERT INTO company_info (company_name, email, phone, country) VALUES (?, ?, ?, ?)',
          [
            me.user.company_name,
            me.user.email || '',
            me.user.phone_display || me.user.phone || '',
            'Việt Nam',
          ],
        );
      } else {
        const currentName = (existing[0].company_name || '').trim().toLowerCase();
        if (
          !currentName ||
          currentName === 'your company name' ||
          currentName === '[company name]'
        ) {
          await this.db.execute(
            'UPDATE company_info SET company_name = ?, email = ?, phone = ? WHERE id = ?',
            [
              me.user.company_name,
              me.user.email || '',
              me.user.phone_display || me.user.phone || '',
              existing[0].id,
            ],
          );
        }
      }
    } catch {
      // Non-fatal
    } finally {
      this.isHydrating = prevHydrating;
    }
  }

  private async pullRemoteWorkspaceInternal(
    token: string,
    me: SaasMeResponse,
    options?: {
      takeSafetyBackup?: boolean;
      deferSessionPersistence?: boolean;
      resetDraft?: boolean;
    },
  ): Promise<string | null> {
    if (!options?.deferSessionPersistence) {
      this.updateState({
        workspaceId: me.workspace.id,
        isSyncing: true,
        status: 'syncing',
        lastError: null,
      });
    }

    this.isHydrating = true;
    try {
      const takeBak = Boolean(
        options?.takeSafetyBackup || !readSafetyBackupDone(me.workspace.id),
      );

      const pullRes = await this.backend.withExclusiveDbAccess(() =>
        this.backend.pullWorkspace({
          token,
          expectedMinRevision: me.workspace.db_revision,
          takeSafetyBackup: takeBak,
        }),
      );

      if (pullRes.kind === 'http_error') {
        const code = pullRes.errorCode || `http_${pullRes.status}`;
        throw new SaasApiError(
          mapSaasErrorCodeToMessage(code, pullRes.status),
          pullRes.status,
          code,
        );
      }

      if (pullRes.safetyBackupPath) {
        this.lastSafetyBackupPath = pullRes.safetyBackupPath;
        writeSafetyBackupDone(me.workspace.id, pullRes.safetyBackupPath);
      }

      this.uploadedFileHashes.clear();
      for (const h of pullRes.cachedHashes) {
        this.uploadedFileHashes.add(h.toLowerCase());
      }

      const rev = pullRes.dbRevision || me.workspace.db_revision;
      this.loadedDbRevision = rev;
      this.lastSyncedFingerprint = pullRes.logicalFingerprint || null;
      writeLocalWorkspaceRevision(me.workspace.id, rev);
      writeLocalFingerprint(me.workspace.id, this.lastSyncedFingerprint);
      writeLocalPendingFlag(me.workspace.id, false);

      this.updateState({
        workspaceId: me.workspace.id,
        revision: rev,
        isSyncing: false,
        hasPendingChanges: false,
        conflict: null,
        lastSyncedAt: Date.now(),
        lastError: null,
        storageUsedBytes: me.workspace.storage_used_bytes,
        storageQuotaBytes: me.workspace.storage_quota_bytes,
        hasLegacyCloudCopy: computeHasLegacyCloudCopy(me),
        status: isLicenseWritable(me) ? 'local' : 'readonly',
      });

      if (!options?.deferSessionPersistence) {
        saveStoredSaasSession({
          accessToken: token,
          me: {
            ...me,
            workspace: {
              ...me.workspace,
              db_revision: rev,
            },
          },
          fetchedAtMs: Date.now(),
        });
        await this.notifyRemoteDataApplied({ resetDraft: Boolean(options?.resetDraft) });
      }

      return pullRes.safetyBackupPath;
    } catch (err) {
      if (!options?.deferSessionPersistence) {
        this.updateState({ isSyncing: false });
      }
      throw err;
    } finally {
      this.isHydrating = false;
    }
  }

  /**
   * Local-First mode: refreshes account/license status only — NEVER pushes local PC DB to server.
   */
  async syncNow(): Promise<void> {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    await this.reconcileNow();
  }

  async resolveConflictUseRemote(): Promise<void> {
    await this.pullLegacyCloudCopy();
  }

  async syncAfterLocalRestore(): Promise<void> {
    // Local-First mode: restored `.db` stays strictly on this PC; never pushed to server.
    const session = loadStoredSaasSession();
    if (!session) return;
    this.updateState({
      hasPendingChanges: false,
      conflict: null,
      isSyncing: false,
      status: isLicenseWritable(session.me) ? 'local' : 'readonly',
    });
  }

  async resolveConflictKeepLocalForcePush(): Promise<void> {
    const session = loadStoredSaasSession();
    this.updateState({
      conflict: null,
      hasPendingChanges: false,
      isSyncing: false,
      status: session ? (isLicenseWritable(session.me) ? 'local' : 'readonly') : 'idle',
    });
  }

  /**
   * When SaaS JWT expires or password changes on another device (`401`), detach session
   * cleanly WITHOUT deleting any local Desktop database or CAD files!
   */
  async handleUnauthorizedSession(): Promise<void> {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }

    const prevSession = loadStoredSaasSession();
    if (prevSession) {
      const wid = prevSession.me.workspace.id;
      writeLocalWorkspaceRevision(wid, this.loadedDbRevision);
    }
    saveStoredSaasSession(null);

    this.updateState({
      status: 'idle',
      workspaceId: null,
      isSyncing: false,
      conflict: null,
    });
  }

  /**
   * Requirement 1: Disconnect Cloud Sync on Desktop while preserving 100% of local
   * SQLite data, local CAD files, and the Desktop MachineGuid license!
   */
  async disconnectCloudKeepLocal(): Promise<void> {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }

    const prevSession = loadStoredSaasSession();
    if (prevSession) {
      writeLocalPendingFlag(prevSession.me.workspace.id, false);
    }
    this.pendingInitialChoice = null;
    this.uploadedFileHashes.clear();
    this.loadedDbRevision = 0;
    this.lastSyncedFingerprint = null;

    saveStoredSaasSession(null);
    writeActiveWorkspaceId(null);

    this.updateState({
      status: 'idle',
      workspaceId: null,
      revision: 0,
      hasPendingChanges: false,
      isSyncing: false,
      lastSyncedAt: null,
      lastError: null,
      conflict: null,
      storageUsedBytes: 0,
    });
  }

  async logoutAndClearLocal(): Promise<void> {
    // On Desktop, signing out of Cloud Sync MUST keep local data intact!
    await this.disconnectCloudKeepLocal();
  }
}
