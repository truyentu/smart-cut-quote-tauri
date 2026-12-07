import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import {
  createWorkshopBackupZip,
  parseWorkshopBackupPayload,
} from '../../services/workshopBackupBundle';
import { getAutoCrashReportEnabled } from '../../services/feedbackService';
import { createWebSqliteDatabase } from '../web/WebSqliteDatabase';
import { WebFileService } from '../web/WebFileService';
import { CloudSyncManager } from '../web/CloudSyncManager';
import {
  saveStoredSaasSession,
  setSaasApiBaseUrlForTests,
} from '../web/saasApiClient';
import SaasAuthGate from '../../components/SaaS/SaasAuthGate';
import FeedbackDialog from '../../components/Feedback/FeedbackDialog';
import SaasAccountDialog from '../../components/SaaS/SaasAccountDialog';
import { resolve } from 'node:path';

const SQL_WASM_DIR = resolve(process.cwd(), 'public/wasm');

describe('PDPL P0 + P1 Frontend Compliance (Local-First, Complete .smartcut.zip Backup, Opt-In Consent & Data Rights)', () => {
  beforeEach(() => {
    window.localStorage.clear();
    setSaasApiBaseUrlForTests(null);
    saveStoredSaasSession(null);
  });

  it('defaults Auto-Crash reporting to OFF (false) for PDPL opt-in compliance', () => {
    expect(getAutoCrashReportEnabled()).toBe(false);
  });

  it('packs & verifies complete .smartcut.zip workshop backup (SQLite DB + VFS CAD files, excluding temp-step/.glb) and preserves raw .db backward compatibility', async () => {
    const db = await createWebSqliteDatabase({
      disableIndexedDb: true,
      locateFile: (file) => resolve(SQL_WASM_DIR, file),
    });
    await db.execute(
      `INSERT INTO clients (id, company_name, phone, email) VALUES ('c1', 'Công ty Minh Long', '0909111222', 'ml@test.vn')`,
    );
    const dbBytes = db.exportBytes();

    const dxfBytes = new TextEncoder().encode('0\nSECTION\n2\nENTITIES\n0\nEOF\n');
    const stepBytes = new TextEncoder().encode('ISO-10303-21;STEP_HEAVY_PAYLOAD');
    const glbBytes = new TextEncoder().encode('glTF_PREVIEW_MESH');

    const { zipBytes, manifest } = await createWorkshopBackupZip(dbBytes, [
      { path: 'vfs://workspace/abc123/bracket.dxf', bytes: dxfBytes },
      { path: 'vfs://temp-step/tmp/model.step', bytes: stepBytes },
      { path: 'vfs://workspace/xyz/preview.glb', bytes: glbBytes },
    ]);

    expect(manifest.vfsEntries).toHaveLength(1);
    expect(manifest.vfsEntries[0].vfsPath).toBe('vfs://workspace/abc123/bracket.dxf');

    // Parse & verify full ZIP bundle
    const parsedZip = await parseWorkshopBackupPayload(zipBytes);
    expect(parsedZip.kind).toBe('zip_bundle');
    expect(parsedZip.dbBytes.byteLength).toBe(dbBytes.byteLength);
    expect(parsedZip.vfsFiles).toHaveLength(1);
    expect(parsedZip.vfsFiles[0].vfsPath).toBe('vfs://workspace/abc123/bracket.dxf');
    expect(new TextDecoder().decode(parsedZip.vfsFiles[0].bytes)).toContain('ENTITIES');

    // Backward-compatible raw SQLite `.db` still parses cleanly
    const parsedRaw = await parseWorkshopBackupPayload(dbBytes);
    expect(parsedRaw.kind).toBe('raw_sqlite');
    expect(parsedRaw.dbBytes.byteLength).toBe(dbBytes.byteLength);
    expect(parsedRaw.vfsFiles).toHaveLength(0);
  });

  it('keeps Web CloudSyncManager strictly Local-First: ZERO uploads, preserves IndexedDB on sign-out/401, and wipes local only on explicit confirmation', async () => {
    const db = await createWebSqliteDatabase({
      disableIndexedDb: true,
      locateFile: (file) => resolve(SQL_WASM_DIR, file),
    });
    const files = new WebFileService({ disableIndexedDb: true });
    const mgr = new CloudSyncManager(db, files);

    setSaasApiBaseUrlForTests('https://api.example.test');
    saveStoredSaasSession({
      accessToken: 'jwt-local-first',
      fetchedAtMs: Date.now(),
      me: {
        user: {
          id: 'u-lf-1',
          email: null,
          company_name: 'Xưởng Local First',
          phone: '0909888777',
          phone_display: '0909888777',
        },
        license: {
          key: 'SCQ-WEB-LF01-AAAA-BBBB',
          plan: 'early_access',
          status: 'Active',
          issued_at: 1700000000,
          expires_at: 2000000000,
          days_left: 365,
          revoked: false,
        },
        workspace: {
          id: 'w-lf-1',
          storage_mode: 'local_first',
          has_legacy_cloud_copy: true,
          db_revision: 2,
          db_sha256: 'abc',
          db_size_bytes: 512,
          storage_used_bytes: 1024,
          storage_quota_bytes: 524288000,
          updated_at: 1700000100,
        },
        server_time: 1700000100,
      },
    });

    // Save local quote + DXF file
    await db.execute(
      `INSERT INTO quotes (id, quote_number, status, total) VALUES ('q-local-1', 'Q-001', 'draft', 500000)`,
    );
    await files.writeTextFile('vfs://workspace/deadbeef/part.dxf', '0\nEOF\n');

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      const method = (init?.method || 'GET').toUpperCase();
      if (url.endsWith('/saas/workspace/cloud-copy') && method === 'DELETE') {
        return new Response(
          JSON.stringify({
            ok: true,
            deleted_files: 1,
            db_revision: 0,
            storage_used_bytes: 0,
            has_legacy_cloud_copy: false,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      throw new Error(`Unexpected network call: ${method} ${url}`);
    });

    try {
      // syncNow() MUST NEVER PUT DB or CAD files to server
      await mgr.syncNow();
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(mgr.getState().status).toBe('local');
      expect(mgr.getState().hasLegacyCloudCopy).toBe(true);

      // deleteLegacyCloudCopy() wipes server copy & keeps local quotes untouched
      const delRes = await mgr.deleteLegacyCloudCopy();
      expect(delRes.deletedFiles).toBe(1);
      expect(mgr.getState().hasLegacyCloudCopy).toBe(false);

      // Sign-out (`logoutAndClearLocal`) MUST PRESERVE local IndexedDB quotes & VFS files!
      await mgr.logoutAndClearLocal();
      const quotesAfterLogout = await db.query<{ id: string }>('SELECT id FROM quotes');
      expect(quotesAfterLogout.map((q) => q.id)).toContain('q-local-1');
      expect(await files.readTextFile('vfs://workspace/deadbeef/part.dxf')).toBe('0\nEOF\n');

      // Only explicit `wipeLocalBrowserDataConfirmed()` clears local browser data
      await mgr.wipeLocalBrowserDataConfirmed();
      const quotesAfterWipe = await db.query<{ id: string }>('SELECT id FROM quotes');
      expect(quotesAfterWipe).toHaveLength(0);
    } finally {
      fetchSpy.mockRestore();
      mgr.dispose();
    }
  });

  it('enforces unchecked-by-default consent checkboxes in SaasAuthGate & FeedbackDialog and renders PDPL Data Rights in SaasAccountDialog', () => {
    // 1. SaasAuthGate register tab: consent unchecked by default, submit disabled until checked
    const { unmount: unmountAuth } = render(
      <SaasAuthGate onAuthenticated={vi.fn()} initialTab="register" />,
    );
    const regConsent = screen.getByTestId('saas-reg-consent-checkbox') as HTMLInputElement;
    const regSubmit = screen.getByTestId('saas-reg-submit') as HTMLButtonElement;
    expect(regConsent.checked).toBe(false);
    expect(regSubmit.disabled).toBe(true);

    fireEvent.click(regConsent);
    expect(regConsent.checked).toBe(true);
    expect(regSubmit.disabled).toBe(false);

    // Privacy Policy opens cleanly from registration consent link
    fireEvent.click(screen.getByTestId('saas-reg-privacy-link'));
    expect(screen.getByTestId('privacy-policy-dialog')).toBeTruthy();
    unmountAuth();

    // 2. FeedbackDialog: both diagnostics AND consent default to unchecked; submit disabled until checked
    const { unmount: unmountFb } = render(
      <FeedbackDialog open={true} onClose={vi.fn()} />,
    );
    const diagBox = screen.getByTestId('feedback-diagnostics-checkbox') as HTMLInputElement;
    const fbConsent = screen.getByTestId('feedback-consent-checkbox') as HTMLInputElement;
    const fbSubmit = screen.getByTestId('feedback-submit-btn') as HTMLButtonElement;
    expect(diagBox.checked).toBe(false);
    expect(fbConsent.checked).toBe(false);
    expect(fbSubmit.disabled).toBe(true);

    fireEvent.change(screen.getByTestId('feedback-message-input'), {
      target: { value: 'Cần hỗ trợ đọc file DXF' },
    });
    expect(fbSubmit.disabled).toBe(true);
    fireEvent.click(fbConsent);
    expect(fbSubmit.disabled).toBe(false);
    unmountFb();

    // 3. SaasAccountDialog: exposes PDPL Data Rights & legacy cloud copy migration controls
    render(
      <SaasAccountDialog
        open={true}
        onClose={vi.fn()}
        onLicenseStateUpdated={vi.fn()}
        syncState={{
          status: 'local',
          workspaceId: 'w-ui-1',
          revision: 2,
          hasPendingChanges: false,
          isSyncing: false,
          lastSyncedAt: null,
          lastError: null,
          conflict: null,
          storageUsedBytes: 4096,
          storageQuotaBytes: 524288000,
          hasLegacyCloudCopy: true,
        }}
        session={{
          accessToken: 'tok-ui',
          fetchedAtMs: Date.now(),
          me: {
            user: {
              id: 'u-ui-1',
              email: 'xuong@test.vn',
              company_name: 'Xưởng Cơ Khí Đại An',
              phone: '0912345678',
              phone_display: '0912345678',
            },
            license: {
              key: 'SCQ-WEB-UI01-AAAA-BBBB',
              plan: 'early_access',
              status: 'Active',
              issued_at: 1700000000,
              expires_at: 2000000000,
              days_left: 365,
              revoked: false,
            },
            workspace: {
              id: 'w-ui-1',
              storage_mode: 'local_first',
              has_legacy_cloud_copy: true,
              db_revision: 2,
              db_sha256: 'abc',
              db_size_bytes: 2048,
              storage_used_bytes: 4096,
              storage_quota_bytes: 524288000,
              updated_at: 1700000100,
            },
            server_time: 1700000100,
          },
        }}
      />,
    );

    expect(screen.getByTestId('local-first-storage-info')).toBeTruthy();
    expect(screen.getByTestId('legacy-cloud-copy-alert')).toBeTruthy();
    expect(screen.getByTestId('saas-pull-legacy-cloud-btn')).toBeTruthy();
    expect(screen.getByTestId('saas-delete-legacy-cloud-btn')).toBeTruthy();
    expect(screen.getByTestId('saas-edit-profile-btn')).toBeTruthy();
    expect(screen.getByTestId('saas-export-account-btn')).toBeTruthy();
    expect(screen.getByTestId('saas-open-privacy-btn')).toBeTruthy();
    expect(screen.getByTestId('saas-delete-account-toggle-btn')).toBeTruthy();
  });
});
