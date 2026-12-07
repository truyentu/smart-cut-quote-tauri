import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createWebSqliteDatabase } from '../web/WebSqliteDatabase';
import { WebFileService } from '../web/WebFileService';
import { CloudSyncManager } from '../web/CloudSyncManager';
import { WebLicenseService } from '../web/WebLicenseService';
import { gzipCompress, sha256Hex } from '../web/gzipUtils';
import {
  loadStoredSaasSession,
  saveStoredSaasSession,
  setSaasApiBaseUrlForTests,
  type SaasMeResponse,
} from '../web/saasApiClient';

const testDir = path.dirname(fileURLToPath(import.meta.url));
const sqlWasmPath = path.resolve(testDir, '../../../public/wasm/sql-wasm.wasm');

interface MockWorkspaceRecord {
  userId: string;
  email: string;
  password: string;
  companyName: string;
  phone: string | null;
  workspaceId: string;
  licenseKey: string;
  plan: string;
  status: 'Active' | 'Trial' | 'Expired' | 'Revoked';
  issuedAt: number;
  expiresAt: number;
  revoked: boolean;
  tokenVersion: number;
  dbRevision: number;
  dbSha256: string | null;
  dbGzBytes: Uint8Array | null;
  files: Map<string, Uint8Array>;
  storageQuotaBytes: number;
}

function createStatefulMockSaasServer() {
  const byEmail = new Map<string, MockWorkspaceRecord>();
  const byToken = new Map<string, { email: string; ver: number }>();
  const prepaidLicenses = new Map<
    string,
    { plan: string; expiresAt: number; revoked: boolean }
  >();
  let networkDown = false;
  let putUploadAttemptCount = 0;

  const computeStorageUsed = (rec: MockWorkspaceRecord): number => {
    let total = rec.dbGzBytes ? rec.dbGzBytes.byteLength : 0;
    for (const f of rec.files.values()) {
      total += f.byteLength;
    }
    return total;
  };

  const toMe = (rec: MockWorkspaceRecord): SaasMeResponse => {
    const nowSec = Math.floor(Date.now() / 1000);
    const daysLeft = Math.max(0, Math.ceil((rec.expiresAt - nowSec) / 86400));
    const hasLegacy = rec.dbRevision > 0 || rec.files.size > 0;
    return {
      user: {
        id: rec.userId,
        email: rec.email,
        company_name: rec.companyName,
        phone: rec.phone,
      },
      license: {
        key: rec.licenseKey,
        plan: rec.plan,
        status: rec.revoked
          ? 'Revoked'
          : rec.expiresAt <= nowSec
            ? 'Expired'
            : rec.status,
        issued_at: rec.issuedAt,
        expires_at: rec.expiresAt,
        days_left: daysLeft,
        revoked: rec.revoked,
      },
      workspace: {
        id: rec.workspaceId,
        storage_mode: 'local_first',
        has_legacy_cloud_copy: hasLegacy,
        db_revision: rec.dbRevision,
        db_sha256: rec.dbSha256,
        db_size_bytes: rec.dbGzBytes?.byteLength ?? 0,
        storage_used_bytes: computeStorageUsed(rec),
        storage_quota_bytes: rec.storageQuotaBytes,
        updated_at: nowSec,
      },
      server_time: nowSec,
    };
  };

  const resolveAuth = (req: Request): MockWorkspaceRecord | null => {
    const auth = req.headers.get('Authorization') || req.headers.get('authorization') || '';
    if (!auth.startsWith('Bearer ')) return null;
    const token = auth.slice(7).trim();
    const tokInfo = byToken.get(token);
    if (!tokInfo) return null;
    const rec = byEmail.get(tokInfo.email);
    if (!rec || rec.tokenVersion !== tokInfo.ver) return null;
    return rec;
  };

  const fetchImpl = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    if (networkDown) {
      throw new TypeError('Failed to fetch (simulated offline)');
    }
    const req = new Request(input, init);
    const url = new URL(req.url);
    const pathName = url.pathname;
    const nowSec = Math.floor(Date.now() / 1000);

    if (pathName === '/saas/auth/register' && req.method === 'POST') {
      const body = (await req.json()) as {
        email: string;
        password: string;
        company_name: string;
        phone?: string;
      };
      const email = body.email.trim().toLowerCase();
      if (byEmail.has(email)) {
        return Response.json({ error: 'email_already_registered' }, { status: 409 });
      }
      const rec: MockWorkspaceRecord = {
        userId: `usr_${byEmail.size + 1}`,
        email,
        password: body.password,
        companyName: body.company_name,
        phone: body.phone ?? null,
        workspaceId: `ws_${byEmail.size + 1}`,
        licenseKey: `SCQ-WEB-TEST-000${byEmail.size + 1}`,
        plan: 'trial_30d',
        status: 'Trial',
        issuedAt: nowSec,
        expiresAt: nowSec + 30 * 86400,
        revoked: false,
        tokenVersion: 1,
        dbRevision: 0,
        dbSha256: null,
        dbGzBytes: null,
        files: new Map(),
        storageQuotaBytes: 524_288_000,
      };
      byEmail.set(email, rec);
      const token = `tok_${rec.workspaceId}_v${rec.tokenVersion}_${Math.random()}`;
      byToken.set(token, { email, ver: rec.tokenVersion });
      return Response.json({ access_token: token, ...toMe(rec) }, { status: 201 });
    }

    if (pathName === '/saas/auth/login' && req.method === 'POST') {
      const body = (await req.json()) as { email?: string; identifier?: string; password: string };
      const email = (body.email ?? body.identifier ?? '').trim().toLowerCase();
      const rec = byEmail.get(email);
      if (!rec || rec.password !== body.password) {
        return Response.json({ error: 'invalid_credentials' }, { status: 401 });
      }
      const token = `tok_${rec.workspaceId}_v${rec.tokenVersion}_${Math.random()}`;
      byToken.set(token, { email, ver: rec.tokenVersion });
      return Response.json({ access_token: token, ...toMe(rec) }, { status: 200 });
    }

    const rec = resolveAuth(req);
    if (!rec) {
      return Response.json({ error: 'token_revoked' }, { status: 401 });
    }

    if (pathName === '/saas/me' && req.method === 'GET') {
      return Response.json(toMe(rec), { status: 200 });
    }

    if (pathName === '/saas/license/link' && req.method === 'POST') {
      const body = (await req.json()) as { license_key: string };
      const lic = prepaidLicenses.get(body.license_key.trim().toUpperCase());
      if (!lic) return Response.json({ error: 'license_not_found' }, { status: 404 });
      rec.licenseKey = body.license_key.trim().toUpperCase();
      rec.plan = lic.plan;
      rec.expiresAt = lic.expiresAt;
      rec.revoked = lic.revoked;
      rec.status = 'Active';
      return Response.json(toMe(rec), { status: 200 });
    }

    if (pathName === '/saas/workspace/cloud-copy' && req.method === 'DELETE') {
      rec.dbRevision = 0;
      rec.dbSha256 = null;
      rec.dbGzBytes = null;
      rec.files.clear();
      return Response.json({ ok: true, workspace: toMe(rec).workspace }, { status: 200 });
    }

    if (pathName === '/saas/workspace/db' && req.method === 'GET') {
      if (!rec.dbGzBytes || rec.dbRevision === 0) {
        return Response.json({ error: 'workspace_db_empty' }, { status: 404 });
      }
      return new Response(rec.dbGzBytes.slice().buffer, {
        status: 200,
        headers: {
          'Content-Type': 'application/gzip',
          'X-DB-Revision': String(rec.dbRevision),
          'X-DB-Sha256': rec.dbSha256 || '',
        },
      });
    }

    if (pathName === '/saas/workspace/db' && req.method === 'PUT') {
      putUploadAttemptCount += 1;
      return Response.json({ error: 'cloud_sync_local_first_migrated' }, { status: 410 });
    }

    const fileMatch = /^\/saas\/workspace\/files\/([0-9a-f]{64})$/.exec(pathName);
    if (fileMatch) {
      const sha = fileMatch[1];
      if (req.method === 'PUT') {
        putUploadAttemptCount += 1;
        return Response.json({ error: 'cloud_sync_local_first_migrated' }, { status: 410 });
      }
      if (req.method === 'GET') {
        const found = rec.files.get(sha);
        if (!found) return Response.json({ error: 'file_not_found' }, { status: 404 });
        return new Response(found.slice().buffer, { status: 200 });
      }
    }

    return Response.json({ error: 'not_found' }, { status: 404 });
  };

  return {
    fetchImpl,
    byEmail,
    prepaidLicenses,
    getPutUploadAttemptCount: () => putUploadAttemptCount,
    setNetworkDown(down: boolean) {
      networkDown = down;
    },
  };
}

describe('Local-First CloudSyncManager + WebLicenseService + Legacy Migration & Backup/Restore', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    localStorage.clear();
    setSaasApiBaseUrlForTests('http://mock-saas.local');
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    setSaasApiBaseUrlForTests(null);
    saveStoredSaasSession(null);
    localStorage.clear();
  });

  it('registers workshop in Local-First mode, seeds company_info, NEVER uploads SQLite/CAD to server, and supports WebLicenseService linking', async () => {
    const server = createStatefulMockSaasServer();
    server.prepaidLicenses.set('SCQ-PRO-2026-ABCD-EFGH', {
      plan: 'subscription_1y',
      expiresAt: Math.floor(Date.now() / 1000) + 365 * 86400,
      revoked: false,
    });
    globalThis.fetch = server.fetchImpl as typeof fetch;

    const db = await createWebSqliteDatabase({
      disableIndexedDb: true,
      locateFile: () => sqlWasmPath,
    });
    const vfs = new WebFileService({ disableIndexedDb: true });
    const sync = new CloudSyncManager(db, vfs, { debounceMs: 25 });
    const licService = new WebLicenseService(sync);

    const authA = await sync.registerAccount({
      email: 'workshop-a@example.com',
      password: 'Password#1234',
      company_name: 'Xưởng Laser Minh Phát',
      phone: '0912345678',
    });
    expect(authA.license.plan).toBe('trial_30d');
    expect(sync.getState().status).toBe('local');
    expect(sync.getState().revision).toBe(0);
    expect(sync.shouldWarnBeforeUnload()).toBe(false);

    // company_info automatically pre-seeded from registration
    const companyRows = await db.query<{ company_name: string; phone: string }>(
      'SELECT company_name, phone FROM company_info LIMIT 1',
    );
    expect(companyRows[0]).toEqual({
      company_name: 'Xưởng Laser Minh Phát',
      phone: '0912345678',
    });

    // Save quote + VFS files locally — ZERO PUT uploads sent to server!
    const rawDxf = '0\nSECTION\n2\nENTITIES\n0\nCIRCLE\n10\n50\n20\n50\n40\n25\n0\nENDSEC\n0\nEOF\n';
    const dxfPath = await vfs.ingestTextFile('flange_10mm.dxf', rawDxf);
    await db.execute(
      `INSERT INTO quotes (id, quote_number, client_id, status, subtotal, total, data)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        'q_local_1',
        'Q00088',
        'cash_sales',
        'sent',
        5000000,
        5500000,
        JSON.stringify({ files: [{ id: 'f1', path: dxfPath }] }),
      ],
    );

    await sync.syncNow();
    expect(server.getPutUploadAttemptCount()).toBe(0);
    expect(sync.getState().status).toBe('local');
    expect(sync.shouldWarnBeforeUnload()).toBe(false);

    // Works seamlessly offline without blocking beforeunload
    server.setNetworkDown(true);
    await db.execute(
      `INSERT INTO quotes (id, quote_number, client_id, status, total)
       VALUES ('q_off', 'Q-OFF-1', 'cash_sales', 'draft', 990000)`,
    );
    await sync.syncNow();
    expect(sync.shouldWarnBeforeUnload()).toBe(false);
    server.setNetworkDown(false);

    // Link purchased license via WebLicenseService.activate()
    const linkedState = await licService.activate('scq-pro-2026-abcd-efgh');
    expect(linkedState.state).toBe('Active');
    if (linkedState.state === 'Active') {
      expect(linkedState.plan).toBe('subscription_1y');
      expect(linkedState.license_key).toBe('SCQ-PRO-2026-ABCD-EFGH');
    }

    sync.dispose();
  });

  it('auto-pulls a pre-migration legacy cloud copy ONCE on empty local DB, verifies VFS SHA-256, rolls back on corrupt download, and deletes cloud copy on request', async () => {
    const server = createStatefulMockSaasServer();
    globalThis.fetch = server.fetchImpl as typeof fetch;

    // 1. Seed a pre-migration legacy account on the server with rev=2 gzip SQLite + 1 VFS DXF blob
    const seedDb = await createWebSqliteDatabase({
      disableIndexedDb: true,
      locateFile: () => sqlWasmPath,
    });
    const seedVfs = new WebFileService({ disableIndexedDb: true });
    const dxfContent = '0\nSECTION\n2\nENTITIES\n0\nLINE\n10\n0\n20\n0\n11\n50\n21\n50\n0\nENDSEC\n0\nEOF\n';
    const vfsPath = await seedVfs.ingestTextFile('legacy_part.dxf', dxfContent);
    const dxfBytes = new TextEncoder().encode(dxfContent);
    const dxfSha = await sha256Hex(dxfBytes);

    // Register manifest entry inside legacy DB (matching legacy pre-PDPL snapshot format)
    await seedDb.execute(`
      CREATE TABLE IF NOT EXISTS cloud_vfs_manifest (
        vfs_path TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        sha256 TEXT NOT NULL,
        size_bytes INTEGER NOT NULL,
        mime_type TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )
    `);
    await seedDb.execute(
      `INSERT INTO cloud_vfs_manifest (vfs_path, name, sha256, size_bytes, mime_type, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [vfsPath, 'legacy_part.dxf', dxfSha, dxfBytes.byteLength, 'application/dxf', new Date().toISOString()],
    );
    await seedDb.execute(
      `INSERT INTO quotes (id, quote_number, client_id, status, total, data)
       VALUES (?, ?, 'cash_sales', 'sent', 2500000, ?)`,
      ['q_legacy', 'Q-LEG-1', JSON.stringify({ files: [{ path: vfsPath }] })],
    );
    const legacyGz = await gzipCompress(seedDb.exportBytes());
    const legacySha = await sha256Hex(legacyGz);

    await server.fetchImpl('http://mock-saas.local/saas/auth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        email: 'legacy-migrator@example.com',
        password: 'Password#1234',
        company_name: 'Xưởng Chuyển Đổi Local-First',
      }),
    });
    const rec = server.byEmail.get('legacy-migrator@example.com')!;
    rec.dbRevision = 2;
    rec.dbGzBytes = legacyGz;
    rec.dbSha256 = legacySha;
    rec.files.set(dxfSha, dxfBytes);

    // 2. If VFS blob is corrupted during explicit pullLegacyCloudCopy(), SHA-256 check rejects and rolls back!
    let corruptFile = true;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const req = new Request(input, init);
      const url = new URL(req.url);
      if (corruptFile && url.pathname.startsWith('/saas/workspace/files/') && req.method === 'GET') {
        return new Response(new Uint8Array([0xde, 0xad, 0xbe, 0xef]).buffer, { status: 200 });
      }
      return server.fetchImpl(req);
    }) as typeof fetch;

    const db2 = await createWebSqliteDatabase({
      disableIndexedDb: true,
      locateFile: () => sqlWasmPath,
    });
    const vfs2 = new WebFileService({ disableIndexedDb: true });
    const sync2 = new CloudSyncManager(db2, vfs2, { debounceMs: 5000 });

    // 2. Corrupt VFS blob during auto legacy pull rejects with SHA-256 error and rolls back atomically!
    await expect(
      sync2.loginAccount({
        email: 'legacy-migrator@example.com',
        password: 'Password#1234',
      }),
    ).rejects.toThrow(/SHA-256/);
    expect(loadStoredSaasSession()).toBeNull();
    expect(await db2.query<{ id: string }>('SELECT id FROM quotes')).toEqual([]);

    // 3. Healthy network -> loginAccount() auto-pulls legacy cloud copy ONCE on empty local DB & restores quote + VFS DXF!
    corruptFile = false;
    await sync2.loginAccount({
      email: 'legacy-migrator@example.com',
      password: 'Password#1234',
    });
    expect(sync2.getState().hasLegacyCloudCopy).toBe(true);
    expect(
      await db2.query<{ quote_number: string }>('SELECT quote_number FROM quotes WHERE id = ?', ['q_legacy']),
    ).toEqual([{ quote_number: 'Q-LEG-1' }]);
    expect(await vfs2.readTextFile(vfsPath)).toBe(dxfContent);

    // 4. Customer permanently wipes legacy cloud copy from server while keeping 100% local data!
    await sync2.deleteLegacyCloudCopy();
    expect(sync2.getState().hasLegacyCloudCopy).toBe(false);
    expect(sync2.getState().revision).toBe(0);
    expect(rec.dbGzBytes).toBeNull();
    expect(rec.files.size).toBe(0);
    expect(
      await db2.query<{ quote_number: string }>('SELECT quote_number FROM quotes WHERE id = ?', ['q_legacy']),
    ).toEqual([{ quote_number: 'Q-LEG-1' }]);

    sync2.dispose();
  });

  it('preserves local SQLite/VFS across logout and 401 session expiry, and only wipes on explicit wipeLocalBrowserDataConfirmed()', async () => {
    const server = createStatefulMockSaasServer();
    globalThis.fetch = server.fetchImpl as typeof fetch;

    const db = await createWebSqliteDatabase({
      disableIndexedDb: true,
      locateFile: () => sqlWasmPath,
    });
    const vfs = new WebFileService({ disableIndexedDb: true });
    const sync = new CloudSyncManager(db, vfs, { debounceMs: 5000 });
    const lic = new WebLicenseService(sync);

    await sync.registerAccount({
      email: 'preserve-local@example.com',
      password: 'Password#1234',
      company_name: 'Xưởng Giữ Dữ Liệu Cục Bộ',
    });

    const dxfPath = await vfs.ingestTextFile('workshop_secret.dxf', '0\nEOF\n');
    await db.execute(
      `INSERT INTO quotes (id, quote_number, client_id, status, total)
       VALUES ('q_keep', 'Q-KEEP-1', 'cash_sales', 'draft', 6800000)`,
    );

    // 401 token expiry clears JWT WITHOUT wiping local DB or VFS
    await sync.handleUnauthorizedSession();
    expect(loadStoredSaasSession()).toBeNull();
    expect((await lic.getState()).state).toBe('NotActivated');
    expect(await db.query<{ quote_number: string }>('SELECT quote_number FROM quotes WHERE id = ?', ['q_keep'])).toEqual([
      { quote_number: 'Q-KEEP-1' },
    ]);
    expect(await vfs.readTextFile(dxfPath)).toBe('0\nEOF\n');

    // Normal logout also preserves local DB & VFS
    await sync.loginAccount({ email: 'preserve-local@example.com', password: 'Password#1234' });
    await sync.logoutAndClearLocal();
    expect(loadStoredSaasSession()).toBeNull();
    expect(await db.query<{ quote_number: string }>('SELECT quote_number FROM quotes WHERE id = ?', ['q_keep'])).toEqual([
      { quote_number: 'Q-KEEP-1' },
    ]);

    // Explicit Shared-PC Wipe deletes everything locally
    await sync.wipeLocalBrowserDataConfirmed();
    expect(await db.query<{ id: string }>('SELECT id FROM quotes')).toEqual([]);
    await expect(vfs.readTextFile(dxfPath)).rejects.toThrow();

    sync.dispose();
  });

  it('validates .db backup files without triggering spurious sync/leaks and restores cleanly locally', async () => {
    const server = createStatefulMockSaasServer();
    globalThis.fetch = server.fetchImpl as typeof fetch;

    const { createWebPlatform, getWebCloudSyncManager } = await import('../web/WebPlatform');
    const platform = await createWebPlatform({
      disableIndexedDb: true,
      locateSqlWasm: () => sqlWasmPath,
      syncDebounceMs: 2000,
      skipAutoSessionInit: true,
    });
    const syncMgr = getWebCloudSyncManager()!;

    await syncMgr.registerAccount({
      email: 'backup-restore@example.com',
      password: 'Password#1234',
      company_name: 'Xưởng Sao Lưu',
    });
    expect(syncMgr.getState().status).toBe('local');

    // Build an external .db backup containing a quote
    const externalDb = await createWebSqliteDatabase({
      disableIndexedDb: true,
      locateFile: () => sqlWasmPath,
    });
    await externalDb.execute(
      `INSERT INTO quotes (id, quote_number, client_id, status, total, data)
       VALUES ('q_restored', 'Q-BACKUP-77', 'cash_sales', 'sent', 8900000, ?)`,
      [JSON.stringify({ files: [{ path: 'C:\\Workshop\\legacy_desktop_part.dxf' }] })],
    );
    const backupBytes = externalDb.exportBytes();

    const attachFileOnNextInputClick = (fileName: string, bytes: Uint8Array) => {
      const origClick = HTMLInputElement.prototype.click;
      vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementationOnce(function (
        this: HTMLInputElement,
      ) {
        const file = new File([bytes.slice().buffer], fileName, {
          type: 'application/octet-stream',
        });
        Object.defineProperty(this, 'files', { value: [file], configurable: true });
        this.dispatchEvent(new Event('change'));
        HTMLInputElement.prototype.click = origClick;
      });
    };

    // 1. Invalid .db rejected without leaking into VFS
    attachFileOnNextInputClick('corrupt.db', new TextEncoder().encode('NOT_SQLITE_AT_ALL'));
    const badPick = await platform.backup.pickAndValidateBackupFile();
    expect(badPick?.validation.valid).toBe(false);
    expect(await platform.files.listStoredEntries()).toEqual([]);

    // 2. Valid .db validated without leaking into VFS or pushing to cloud
    attachFileOnNextInputClick('SmartCut_Backup.db', backupBytes);
    const validPick = await platform.backup.pickAndValidateBackupFile();
    expect(validPick?.validation.valid).toBe(true);
    expect(await platform.files.listStoredEntries()).toEqual([]);

    // 3. Restoring replaces local SQLite cleanly with ZERO cloud uploads
    await platform.backup.executeDatabaseRestore(validPick!.filePath);
    expect(server.getPutUploadAttemptCount()).toBe(0);
    expect(syncMgr.getState().status).toBe('local');
    expect(
      await platform.database.query<{ quote_number: string }>(
        'SELECT quote_number FROM quotes WHERE id = ?',
        ['q_restored'],
      ),
    ).toEqual([{ quote_number: 'Q-BACKUP-77' }]);

    syncMgr.dispose();
    setSaasApiBaseUrlForTests('http://mock-saas.local');
  });

  it('transitions Expired licenses to readonly without trapping users in beforeunload', async () => {
    const server = createStatefulMockSaasServer();
    globalThis.fetch = server.fetchImpl as typeof fetch;

    const db1 = await createWebSqliteDatabase({
      disableIndexedDb: true,
      locateFile: () => sqlWasmPath,
    });
    const vfs1 = new WebFileService({ disableIndexedDb: true });
    const sync1 = new CloudSyncManager(db1, vfs1, { debounceMs: 5000 });

    await sync1.registerAccount({
      email: 'noop-readonly@example.com',
      password: 'Password#1234',
      company_name: 'Xưởng Hết Hạn ReadOnly',
    });
    expect(sync1.getState().status).toBe('local');
    expect(sync1.shouldWarnBeforeUnload()).toBe(false);

    // Expire license on server & refresh session into readonly mode
    const rec = server.byEmail.get('noop-readonly@example.com')!;
    rec.expiresAt = Math.floor(Date.now() / 1000) - 3600;
    await sync1.initializeFromStoredSession();
    expect(sync1.getState().status).toBe('readonly');
    expect(sync1.shouldWarnBeforeUnload()).toBe(false);

    sync1.dispose();
  });
});
