import type { WebFileService } from './WebFileService';
import type { WebSqliteDatabaseInstance } from './WebSqliteDatabase';
import { gzipDecompress, sha256Hex } from './gzipUtils';
import {
  SaasApiError,
  loadStoredSaasSession,
  saasDeleteWorkspaceCloudCopy,
  saasDownloadWorkspaceDb,
  saasDownloadWorkspaceFile,
  saasGetMe,
  saasLogin,
  saasRegister,
  saveStoredSaasSession,
  type SaasAuthResponse,
  type SaasConsentInput,
  type SaasMeResponse,
} from './saasApiClient';

export type CloudSyncStatus =
  | 'idle'
  | 'local'
  | 'synced'
  | 'syncing'
  | 'offline'
  | 'conflict'
  | 'readonly';

export interface CloudConflictInfo {
  expectedRevision: number;
  latestRevision: number;
  latestSha256: string | null;
  updatedAt: number;
}

export interface CloudSyncState {
  status: CloudSyncStatus;
  workspaceId: string | null;
  revision: number;
  hasPendingChanges: boolean;
  isSyncing: boolean;
  lastSyncedAt: number | null;
  lastError: string | null;
  conflict: CloudConflictInfo | null;
  storageUsedBytes: number;
  storageQuotaBytes: number;
  hasLegacyCloudCopy?: boolean;
}

const ACTIVE_WORKSPACE_KEY = 'smartcut_saas_active_workspace_id';
const REV_KEY_PREFIX = 'smartcut_saas_rev_';
const LEGACY_PULLED_KEY_PREFIX = 'smartcut_legacy_pulled_rev_';
const VFS_HASH_URL_RE = /vfs:\/\/workspace\/([0-9a-f]{64})\/[^\s"',}\]]+/g;

function isNetworkFailure(err: unknown): boolean {
  if (err instanceof SaasApiError) {
    return err.status >= 500 || err.status === 429;
  }
  return true;
}

function isLicenseWritable(me: SaasMeResponse): boolean {
  return me.license.status === 'Active' || me.license.status === 'Trial';
}

function computeHasLegacyCloudCopy(me: SaasMeResponse): boolean {
  if (typeof me.workspace.has_legacy_cloud_copy === 'boolean') {
    return me.workspace.has_legacy_cloud_copy;
  }
  return me.workspace.db_revision > 0 || me.workspace.storage_used_bytes > 0;
}

function readLocalWorkspaceRevision(workspaceId: string): number {
  try {
    const raw = localStorage.getItem(`${REV_KEY_PREFIX}${workspaceId}`);
    const n = raw ? Number.parseInt(raw, 10) : 0;
    return Number.isFinite(n) && n >= 0 ? n : 0;
  } catch {
    return 0;
  }
}

function writeLocalWorkspaceRevision(workspaceId: string, rev: number): void {
  try {
    localStorage.setItem(`${REV_KEY_PREFIX}${workspaceId}`, String(rev));
  } catch {
    // Ignore storage error
  }
}

function readLegacyPulledRev(workspaceId: string): number {
  try {
    const raw = localStorage.getItem(`${LEGACY_PULLED_KEY_PREFIX}${workspaceId}`);
    const n = raw ? Number.parseInt(raw, 10) : 0;
    return Number.isFinite(n) && n >= 0 ? n : 0;
  } catch {
    return 0;
  }
}

function writeLegacyPulledRev(workspaceId: string, rev: number): void {
  try {
    localStorage.setItem(`${LEGACY_PULLED_KEY_PREFIX}${workspaceId}`, String(rev));
  } catch {
    // Ignore storage error
  }
}

/**
 * Local-First Session & Legacy Cloud Migration Manager (PDPL Luật 91/2025 & NĐ 356/2025).
 *
 * Architectural guarantees:
 * 1. ZERO uploads of workshop SQLite databases or CAD files to SmartCut servers.
 * 2. 100% of quotes, clients, pricing, remnants, settings, and DXF files persist locally
 *    in browser IndexedDB (`smartcut_sqlite_v1` & `smartcut_vfs_v1`).
 * 3. Signing out or JWT expiry NEVER wipes local browser workshop data — data is only cleared
 *    when the user explicitly invokes `wipeLocalBrowserDataConfirmed()`.
 * 4. Existing Early Access users who had a pre-migration snapshot (`db_revision > 0`) can
 *    perform a one-time Migration Pull (`pullLegacyCloudCopy`) and permanently wipe the
 *    server-side copy (`deleteLegacyCloudCopy`).
 */
export class CloudSyncManager {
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
  private isHydrating = false;
  private loadedDbRevision = 0;
  private readonly onRemoteDataApplied?: (options?: {
    resetDraft?: boolean;
  }) => Promise<void> | void;
  private readonly onAuthInvalidated?: () => void;

  constructor(
    private readonly db: WebSqliteDatabaseInstance,
    private readonly files: WebFileService,
    options?: {
      debounceMs?: number;
      onRemoteDataApplied?: (options?: { resetDraft?: boolean }) => Promise<void> | void;
      onAuthInvalidated?: () => void;
    },
  ) {
    this.onRemoteDataApplied = options?.onRemoteDataApplied;
    this.onAuthInvalidated = options?.onAuthInvalidated;

    // Allow lazy read-only fallback ONLY for legacy pre-migration VFS blobs still on server
    this.files.setRemoteFallbackResolver(async (vfsPath) => {
      return this.lazyResolveRemoteFile(vfsPath);
    });

    if (typeof window !== 'undefined') {
      window.addEventListener('online', this.handleOnline);
      window.addEventListener('offline', this.handleOffline);
      window.addEventListener('storage', this.handleStorageEvent);
    }
  }

  dispose(): void {
    this.files.setRemoteFallbackResolver(null);
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', this.handleOnline);
      window.removeEventListener('offline', this.handleOffline);
      window.removeEventListener('storage', this.handleStorageEvent);
    }
  }

  getState(): CloudSyncState {
    return { ...this.state };
  }

  subscribe(listener: (state: CloudSyncState) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  shouldWarnBeforeUnload(): boolean {
    return this.state.isSyncing;
  }

  private readonly handleOnline = (): void => {
    const session = loadStoredSaasSession();
    if (!session) return;
    if (this.state.status === 'offline') {
      this.updateState({
        status: isLicenseWritable(session.me) ? 'local' : 'readonly',
      });
    }
  };

  private readonly handleOffline = (): void => {
    const session = loadStoredSaasSession();
    if (!session) return;
    this.updateState({ status: 'offline' });
  };

  /**
   * Under Local-First storage, local IndexedDB always belongs to this device and is never
   * locked or wiped merely because a session signed out.
   */
  hasDetachedAuthenticatedWorkspace(): boolean {
    return false;
  }

  private readonly handleStorageEvent = (event: StorageEvent): void => {
    if (event.key !== 'smartcut_saas_session_v1' && event.key !== null) {
      return;
    }
    const session = loadStoredSaasSession();
    if (!session) {
      this.updateState({
        status: 'idle',
        workspaceId: null,
        isSyncing: false,
        hasPendingChanges: false,
        conflict: null,
        hasLegacyCloudCopy: false,
      });
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('smartcut-saas-session-cleared'));
      }
      return;
    }

    if (this.state.workspaceId !== session.me.workspace.id) {
      void this.initializeFromStoredSession().then(() => {
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('smartcut-saas-session-changed'));
        }
      });
    }
  };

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

  private async hasLocalUserQuotes(): Promise<boolean> {
    try {
      const rows = await this.db.query<{ cnt: number }>(
        'SELECT COUNT(*) AS cnt FROM quotes WHERE COALESCE(deleted, 0) = 0',
      );
      return Number(rows[0]?.cnt ?? 0) > 0;
    } catch {
      return false;
    }
  }

  async initializeFromStoredSession(): Promise<void> {
    const session = loadStoredSaasSession();
    if (!session) {
      this.loadedDbRevision = 0;
      this.updateState({
        status: 'idle',
        workspaceId: null,
        revision: 0,
        hasPendingChanges: false,
        conflict: null,
        hasLegacyCloudCopy: false,
      });
      return;
    }

    const wid = session.me.workspace.id;
    this.loadedDbRevision = readLocalWorkspaceRevision(wid);
    const hasLegacy = computeHasLegacyCloudCopy(session.me);

    this.updateState({
      workspaceId: wid,
      revision: this.loadedDbRevision,
      hasPendingChanges: false,
      storageUsedBytes: session.me.workspace.storage_used_bytes,
      storageQuotaBytes: session.me.workspace.storage_quota_bytes,
      hasLegacyCloudCopy: hasLegacy,
      status: !isLicenseWritable(session.me) ? 'readonly' : 'local',
    });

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
        this.updateState({ isSyncing: false, status: 'offline' });
      }
    }
  }

  async registerAccount(input: {
    phone: string;
    password: string;
    company_name: string;
    email?: string;
    consent?: SaasConsentInput;
  }): Promise<SaasAuthResponse> {
    const auth = await saasRegister(input);
    await this.activateAuthenticatedWorkspace(auth, true);
    return auth;
  }

  async loginAccount(
    input:
      | { identifier: string; password: string }
      | { email: string; password: string },
  ): Promise<SaasAuthResponse> {
    const auth = await saasLogin(input);
    await this.activateAuthenticatedWorkspace(auth, false);
    return auth;
  }

  private async activateAuthenticatedWorkspace(
    auth: SaasAuthResponse,
    isNewRegistration: boolean,
  ): Promise<void> {
    const { access_token: accessToken, ...me } = auth;
    const wid = me.workspace.id;
    const hasLegacy = computeHasLegacyCloudCopy(me);
    const localHasQuotes = await this.hasLocalUserQuotes();
    const alreadyPulledRev = readLegacyPulledRev(wid);

    // One-time Migration Pull: if an existing user signs into a fresh browser (0 local quotes)
    // and still has a pre-migration legacy cloud snapshot, recover it automatically ONCE!
    const shouldAutoPullLegacy =
      !isNewRegistration &&
      me.workspace.db_revision > 0 &&
      !localHasQuotes &&
      alreadyPulledRev < me.workspace.db_revision;

    this.isHydrating = true;
    try {
      if (shouldAutoPullLegacy) {
        await this.pullRemoteWorkspaceInternal(accessToken, me, {
          deferSessionPersistence: true,
        });
        writeLegacyPulledRev(wid, me.workspace.db_revision);
      } else {
        await this.seedCompanyInfoSilent(me);
      }

      try {
        localStorage.setItem(ACTIVE_WORKSPACE_KEY, wid);
      } catch {
        // Ignore
      }
      saveStoredSaasSession({
        accessToken,
        me,
        fetchedAtMs: Date.now(),
      });

      this.updateState({
        workspaceId: wid,
        revision: this.loadedDbRevision,
        isSyncing: false,
        hasPendingChanges: false,
        conflict: null,
        lastError: null,
        storageUsedBytes: me.workspace.storage_used_bytes,
        storageQuotaBytes: me.workspace.storage_quota_bytes,
        hasLegacyCloudCopy: hasLegacy,
        status: isLicenseWritable(me) ? 'local' : 'readonly',
      });

      await this.notifyRemoteDataApplied({ resetDraft: shouldAutoPullLegacy });
    } finally {
      this.isHydrating = false;
    }
  }

  private async seedCompanyInfoSilent(me: SaasMeResponse): Promise<void> {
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
        await this.db.flushPersistence();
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
          await this.db.flushPersistence();
        }
      }
    } catch {
      // Non-fatal if company_info schema differs
    }
  }

  async reconcileWithMe(token: string, me: SaasMeResponse): Promise<void> {
    const wid = me.workspace.id;
    const hasLegacy = computeHasLegacyCloudCopy(me);
    const alreadyPulledRev = readLegacyPulledRev(wid);
    const localHasQuotes = await this.hasLocalUserQuotes();

    // Auto-recover legacy cloud copy ONCE only if local browser has 0 quotes yet
    if (
      me.workspace.db_revision > 0 &&
      !localHasQuotes &&
      alreadyPulledRev < me.workspace.db_revision
    ) {
      this.isHydrating = true;
      try {
        await this.pullRemoteWorkspaceInternal(token, me);
        writeLegacyPulledRev(wid, me.workspace.db_revision);
      } finally {
        this.isHydrating = false;
      }
    }

    this.updateState({
      workspaceId: wid,
      revision: this.loadedDbRevision,
      hasPendingChanges: false,
      isSyncing: false,
      conflict: null,
      storageUsedBytes: me.workspace.storage_used_bytes,
      storageQuotaBytes: me.workspace.storage_quota_bytes,
      hasLegacyCloudCopy: hasLegacy,
      status: isLicenseWritable(me) ? 'local' : 'readonly',
    });
  }

  /**
   * Explicit 1-click One-Time Migration Pull for existing users who still have a legacy cloud
   * copy stored prior to the Local-First transition.
   */
  async pullLegacyCloudCopy(): Promise<{ revision: number; filesRestored: number }> {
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

    this.isHydrating = true;
    try {
      const result = await this.pullRemoteWorkspaceInternal(session.accessToken, freshMe, {
        resetDraft: true,
      });
      writeLegacyPulledRev(freshMe.workspace.id, result.revision);
      return result;
    } finally {
      this.isHydrating = false;
    }
  }

  /**
   * Permanently deletes the user's legacy cloud DB snapshot & CAD blobs from the server
   * (`DELETE /saas/workspace/cloud-copy`) while preserving 100% of local IndexedDB data.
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
    this.updateState({
      revision: 0,
      hasLegacyCloudCopy: false,
      storageUsedBytes: 0,
      status: isLicenseWritable(updatedMe) ? 'local' : 'readonly',
    });

    return { deletedFiles: res.deleted_files };
  }

  private async pullRemoteWorkspaceInternal(
    token: string,
    me: SaasMeResponse,
    options?: { deferSessionPersistence?: boolean; resetDraft?: boolean },
  ): Promise<{ revision: number; filesRestored: number }> {
    if (!options?.deferSessionPersistence) {
      this.updateState({
        workspaceId: me.workspace.id,
        isSyncing: true,
        status: 'syncing',
        lastError: null,
      });
    }

    const previousDbBytes = this.db.exportBytes();
    let dbReplaced = false;

    try {
      const downloaded = await saasDownloadWorkspaceDb(token);
      if (!downloaded) {
        if (me.workspace.db_revision > 0) {
          throw new SaasApiError(
            'Không tìm thấy bản chụp dữ liệu đám mây cũ của xưởng.',
            404,
            'workspace_db_not_found',
          );
        }
        return { revision: 0, filesRestored: 0 };
      }

      if (downloaded.sha256) {
        const actualGzHash = await sha256Hex(downloaded.gzBytes);
        if (actualGzHash !== downloaded.sha256.toLowerCase()) {
          throw new Error('Mã kiểm tra toàn vẹn SHA-256 của bản chụp đám mây không khớp.');
        }
      }

      const sqliteBytes = await gzipDecompress(downloaded.gzBytes);
      await this.db.replaceDatabaseBytes(sqliteBytes, { silent: true });
      dbReplaced = true;

      const pathToSha = new Map<string, string>();
      const manifestRequiredHashes = new Set<string>();
      for (const entry of this.db.readVfsManifest()) {
        if (entry.vfsPath && entry.sha256) {
          const lower = entry.sha256.toLowerCase();
          pathToSha.set(entry.vfsPath, lower);
          manifestRequiredHashes.add(lower);
        }
      }

      try {
        const quoteRows = await this.db.query<{ data: string | null }>(
          'SELECT data FROM quotes WHERE data IS NOT NULL',
        );
        for (const row of quoteRows) {
          if (!row.data) continue;
          for (const match of row.data.matchAll(VFS_HASH_URL_RE)) {
            const fullPath = match[0];
            const hash = match[1].toLowerCase();
            if (!pathToSha.has(fullPath)) {
              pathToSha.set(fullPath, hash);
            }
          }
        }
      } catch {
        // Ignore if quotes table query fails
      }

      const uniqueHashes = new Set<string>(pathToSha.values());
      const downloadedBlobs = new Map<string, Uint8Array>();

      for (const sha of uniqueHashes) {
        try {
          const bytes = await saasDownloadWorkspaceFile(token, sha);
          const actualSha = await sha256Hex(bytes);
          if (actualSha !== sha) {
            throw new Error(`File CAD tải về không khớp SHA-256 (${sha.slice(0, 12)}...).`);
          }
          downloadedBlobs.set(sha, bytes);
        } catch (fileErr) {
          if (
            !manifestRequiredHashes.has(sha) &&
            fileErr instanceof SaasApiError &&
            fileErr.status === 404
          ) {
            continue;
          }
          throw fileErr;
        }
      }

      for (const [vfsPath, sha] of pathToSha.entries()) {
        const blob = downloadedBlobs.get(sha);
        if (blob) {
          await this.files.putSilentEntry(vfsPath, blob);
        }
      }

      const rev = downloaded.revision || me.workspace.db_revision;
      this.loadedDbRevision = rev;
      writeLocalWorkspaceRevision(me.workspace.id, rev);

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
        await this.notifyRemoteDataApplied({ resetDraft: Boolean(options?.resetDraft) });
      }
      return { revision: rev, filesRestored: downloadedBlobs.size };
    } catch (err) {
      if (dbReplaced) {
        try {
          await this.db.replaceDatabaseBytes(previousDbBytes, { silent: true });
        } catch {
          // Best-effort rollback
        }
      }
      if (!options?.deferSessionPersistence) {
        this.updateState({
          isSyncing: false,
          status: isLicenseWritable(me) ? 'local' : 'readonly',
        });
      }
      throw err;
    }
  }

  private async lazyResolveRemoteFile(vfsPath: string): Promise<Uint8Array | null> {
    const session = loadStoredSaasSession();
    if (!session) return null;

    let expectedSha: string | null = null;
    for (const entry of this.db.readVfsManifest()) {
      if (entry.vfsPath === vfsPath) {
        expectedSha = entry.sha256.toLowerCase();
        break;
      }
    }
    if (!expectedSha) {
      const m = /^vfs:\/\/workspace\/([0-9a-f]{64})\//i.exec(vfsPath);
      if (m) {
        expectedSha = m[1].toLowerCase();
      }
    }
    if (!expectedSha) return null;

    try {
      const bytes = await saasDownloadWorkspaceFile(session.accessToken, expectedSha);
      const actualSha = await sha256Hex(bytes);
      if (actualSha !== expectedSha) {
        return null;
      }
      return bytes;
    } catch {
      return null;
    }
  }

  /**
   * Local-First persistence flush (NEVER uploads workshop DB or CAD files to SmartCut servers).
   */
  async syncNow(): Promise<void> {
    await this.db.flushPersistence();
    const session = loadStoredSaasSession();
    if (!session) {
      this.updateState({ status: 'idle', isSyncing: false, hasPendingChanges: false });
      return;
    }
    this.updateState({
      workspaceId: session.me.workspace.id,
      isSyncing: false,
      hasPendingChanges: false,
      lastSyncedAt: Date.now(),
      hasLegacyCloudCopy: computeHasLegacyCloudCopy(session.me),
      status: isLicenseWritable(session.me) ? 'local' : 'readonly',
    });
  }

  async resolveConflictUseRemote(): Promise<void> {
    await this.pullLegacyCloudCopy();
  }

  async resolveConflictKeepLocalForcePush(): Promise<void> {
    // Local-First mode never pushes local DB to SmartCut servers; simply clear conflict & keep local.
    const session = loadStoredSaasSession();
    this.updateState({
      conflict: null,
      hasPendingChanges: false,
      isSyncing: false,
      status: session ? (isLicenseWritable(session.me) ? 'local' : 'readonly') : 'idle',
    });
  }

  /**
   * When JWT expires (`401`), detach session WITHOUT wiping local IndexedDB workshop data!
   */
  async handleUnauthorizedSession(): Promise<void> {
    saveStoredSaasSession(null);
    this.updateState({
      status: 'idle',
      workspaceId: null,
      hasPendingChanges: false,
      isSyncing: false,
      conflict: null,
      hasLegacyCloudCopy: false,
    });
    this.onAuthInvalidated?.();
  }

  /**
   * Sign out of license session while PRESERVING 100% of local IndexedDB quotes, clients,
   * pricing, and CAD files on this device!
   * (Name kept for backward compatibility with callers; use `wipeLocalBrowserDataConfirmed()`
   * only when the user explicitly requests clearing a shared computer.)
   */
  async logoutAndClearLocal(): Promise<void> {
    await this.db.flushPersistence();
    saveStoredSaasSession(null);
    try {
      localStorage.removeItem(ACTIVE_WORKSPACE_KEY);
    } catch {
      // Ignore
    }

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
      hasLegacyCloudCopy: false,
    });
  }

  /**
   * Explicit destructive local wipe (ONLY called after explicit user confirmation on a shared PC).
   */
  async wipeLocalBrowserDataConfirmed(): Promise<void> {
    this.isHydrating = true;
    try {
      this.loadedDbRevision = 0;
      await this.db.resetToFreshDatabaseSilent();
      await this.files.clearAllSilent();
    } finally {
      this.isHydrating = false;
    }

    await this.notifyRemoteDataApplied({ resetDraft: true });
  }
}
