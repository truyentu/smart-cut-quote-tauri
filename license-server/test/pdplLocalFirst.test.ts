/// <reference types="@cloudflare/vitest-pool-workers/types" />

import { describe, expect, it, vi } from 'vitest';
import { env, SELF } from 'cloudflare:test';
import { D1BlobStore } from '../src/lib/blobStore';
import {
  formatTelegramReportMessage,
  notifyTelegram,
  notifyTelegramHotLead,
  notifyTelegramNewLead,
} from '../src/lib/telegram';

const ADMIN_HEADERS = {
  'content-type': 'application/json',
  'x-admin-secret': env.ADMIN_SECRET,
};

const VALID_CONSENT = {
  version: '2026-08-pdpl-v1',
  license_account: true,
};

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes.slice().buffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function gzipBytes(raw: Uint8Array): Promise<Uint8Array> {
  const cs = new CompressionStream('gzip');
  const writer = cs.writable.getWriter();
  await writer.write(raw.slice().buffer);
  await writer.close();
  const ab = await new Response(cs.readable).arrayBuffer();
  return new Uint8Array(ab);
}

describe('PDPL P0 + P1 Compliance (Local-First, Consent Ledger, Zero Behavioral Tracking, Zero PII Telegram, Self-Service Rights)', () => {
  it('requires explicit unchecked-by-default consent on registration and records verifiable consent log', async () => {
    // Missing consent -> 400 consent_required
    const noConsentRes = await SELF.fetch('http://x/saas/auth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '198.51.100.201' },
      body: JSON.stringify({
        phone: '0933111001',
        password: 'PdplPassword#2026',
        company_name: 'Xưởng Không Đồng Ý',
      }),
    });
    expect(noConsentRes.status).toBe(400);
    expect((await noConsentRes.json<{ error: string }>()).error).toBe('consent_required');

    // Explicitly false consent -> 400 consent_required
    const falseConsentRes = await SELF.fetch('http://x/saas/auth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '198.51.100.201' },
      body: JSON.stringify({
        phone: '0933111001',
        password: 'PdplPassword#2026',
        company_name: 'Xưởng Không Đồng Ý',
        consent: { version: '2026-08-pdpl-v1', license_account: false },
      }),
    });
    expect(falseConsentRes.status).toBe(400);

    // Valid explicit consent -> 201 + logged in saas_consent_logs
    const okRes = await SELF.fetch('http://x/saas/auth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '198.51.100.201' },
      body: JSON.stringify({
        phone: '0933111001',
        password: 'PdplPassword#2026',
        company_name: 'Xưởng Cơ Khí Tuân Thủ',
        consent: VALID_CONSENT,
      }),
    });
    expect(okRes.status).toBe(201);
    const data = await okRes.json<{
      user: { id: string };
      workspace: { storage_mode: string; has_legacy_cloud_copy: boolean };
    }>();
    expect(data.workspace.storage_mode).toBe('local_first');
    expect(data.workspace.has_legacy_cloud_copy).toBe(false);

    const log = await env.DB.prepare(
      'SELECT consent_version, purposes_json FROM saas_consent_logs WHERE user_id = ?',
    )
      .bind(data.user.id)
      .first<{ consent_version: string; purposes_json: string }>();
    expect(log?.consent_version).toBe('2026-08-pdpl-v1');
    expect(JSON.parse(log?.purposes_json || '{}')).toMatchObject({
      license_account: true,
      local_first_storage_ack: true,
    });
  });

  it('blocks new workspace DB/CAD uploads with 410, supports one-time legacy pull, and allows self-service DELETE /saas/workspace/cloud-copy', async () => {
    const reg = await SELF.fetch('http://x/saas/auth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '198.51.100.202' },
      body: JSON.stringify({
        phone: '0933111002',
        password: 'PdplPassword#2026',
        company_name: 'Xưởng Di Dời Local-First',
        consent: VALID_CONSENT,
      }),
    });
    expect(reg.status).toBe(201);
    const { access_token: token, user, workspace } = await reg.json<{
      access_token: string;
      user: { id: string };
      workspace: { id: string };
    }>();

    await SELF.fetch(`http://x/admin/saas-leads/${user.id}/approve-trial`, {
      method: 'POST',
      headers: ADMIN_HEADERS,
    });

    // 1. New uploads MUST be rejected with 410 cloud_sync_local_first_migrated
    const gz = await gzipBytes(new TextEncoder().encode('SQLite format 3\0SHOULD_NOT_UPLOAD'));
    const putDb = await SELF.fetch('http://x/saas/workspace/db', {
      method: 'PUT',
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/gzip',
        'x-expected-revision': '0',
      },
      body: gz.slice().buffer,
    });
    expect(putDb.status).toBe(410);
    expect((await putDb.json<{ error: string }>()).error).toBe('cloud_sync_local_first_migrated');

    const cadBytes = new TextEncoder().encode('0\nSECTION\n2\nEOF\n');
    const cadSha = await sha256Hex(cadBytes);
    const putFile = await SELF.fetch(`http://x/saas/workspace/files/${cadSha}`, {
      method: 'PUT',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/dxf' },
      body: cadBytes.slice().buffer,
    });
    expect(putFile.status).toBe(410);
    expect((await putFile.json<{ error: string }>()).error).toBe('cloud_sync_local_first_migrated');

    // 2. Seed a pre-migration legacy snapshot in D1BlobStore -> GET pull works & /saas/me flags has_legacy_cloud_copy=true
    const store = new D1BlobStore(env.DB);
    const gzSha = await sha256Hex(gz);
    await store.put(`workspaces/${workspace.id}/smart_cut_quote.db.gz`, gz, {
      contentType: 'application/gzip',
      etag: gzSha,
    });
    await store.put(`workspaces/${workspace.id}/files/${cadSha}`, cadBytes, {
      contentType: 'application/dxf',
      etag: cadSha,
    });
    await env.DB.batch([
      env.DB.prepare(
        `UPDATE saas_workspaces
         SET db_revision = 3, db_sha256 = ?, db_size_bytes = ?, storage_used_bytes = ?
         WHERE id = ?`,
      ).bind(gzSha, gz.byteLength, gz.byteLength + cadBytes.byteLength, workspace.id),
      env.DB.prepare(
        `INSERT INTO saas_workspace_files (workspace_id, sha256, size_bytes, content_type, created_at)
         VALUES (?, ?, ?, 'application/dxf', 1700000000)`,
      ).bind(workspace.id, cadSha, cadBytes.byteLength),
    ]);

    const meBefore = await (
      await SELF.fetch('http://x/saas/me', { headers: { authorization: `Bearer ${token}` } })
    ).json<{ workspace: { has_legacy_cloud_copy: boolean; db_revision: number } }>();
    expect(meBefore.workspace.has_legacy_cloud_copy).toBe(true);
    expect(meBefore.workspace.db_revision).toBe(3);

    const getDb = await SELF.fetch('http://x/saas/workspace/db', {
      headers: { authorization: `Bearer ${token}` },
    });
    expect(getDb.status).toBe(200);

    const getFile = await SELF.fetch(`http://x/saas/workspace/files/${cadSha}`, {
      headers: { authorization: `Bearer ${token}` },
    });
    expect(getFile.status).toBe(200);

    // 3. Self-service DELETE /saas/workspace/cloud-copy wipes all server blobs & resets flags
    const delCloud = await SELF.fetch('http://x/saas/workspace/cloud-copy', {
      method: 'DELETE',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(delCloud.status).toBe(200);
    const delJson = await delCloud.json<{
      ok: boolean;
      deleted_files: number;
      db_revision: number;
      storage_used_bytes: number;
      has_legacy_cloud_copy: boolean;
    }>();
    expect(delJson).toEqual({
      ok: true,
      deleted_files: 1,
      db_revision: 0,
      storage_used_bytes: 0,
      has_legacy_cloud_copy: false,
    });

    const leftoverChunks = await env.DB.prepare(
      'SELECT COUNT(*) AS cnt FROM saas_blob_chunks WHERE blob_key LIKE ?',
    )
      .bind(`workspaces/${workspace.id}/%`)
      .first<{ cnt: number }>();
    expect(Number(leftoverChunks?.cnt ?? 0)).toBe(0);
  });

  it('disables behavioral tracking for verified users and strips all PII from outbound Telegram alerts', async () => {
    const reg = await SELF.fetch('http://x/saas/auth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '198.51.100.203' },
      body: JSON.stringify({
        phone: '0933111003',
        email: 'bi-mat@xuong.vn',
        password: 'PdplPassword#2026',
        company_name: 'Xưởng Bí Mật 123',
        consent: VALID_CONSENT,
      }),
    });
    const { access_token: token, user } = await reg.json<{
      access_token: string;
      user: { id: string };
    }>();
    await SELF.fetch(`http://x/admin/saas-leads/${user.id}/approve-trial`, {
      method: 'POST',
      headers: ADMIN_HEADERS,
    });

    // Verified account usage consume must NOT write behavioral rows or promote hot_lead
    const usageRes = await SELF.fetch('http://x/saas/usage/consume', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ action: 'quote_create', idempotency_key: 'no-track-key-0001' }),
    });
    expect(usageRes.status).toBe(200);
    const usageEventsCount = await env.DB.prepare(
      'SELECT COUNT(*) AS cnt FROM saas_usage_events WHERE user_id = ?',
    )
      .bind(user.id)
      .first<{ cnt: number }>();
    expect(Number(usageEventsCount?.cnt ?? 0)).toBe(0);

    // Outbound Telegram formatters MUST contain ZERO PII, screenshots, or DXF data
    const reportMsg = formatTelegramReportMessage({
      id: 'FB-TEST-99',
      kind: 'bug',
      source: 'user_feedback',
      title: 'Lỗi bí mật',
      message: 'Khách Nguyễn Văn A SĐT 0933111003',
      contact: '0933111003',
      customerName: 'Xưởng Bí Mật 123',
      customerEmail: 'bi-mat@xuong.vn',
      licenseKey: 'SCQ-WEB-SECRET',
      appVersion: '0.1.0',
      dxfName: 'secret.dxf',
      dxfContent: '0\nEOF\n',
    });
    expect(reportMsg).toContain('FB-TEST-99');
    expect(reportMsg).not.toContain('0933111003');
    expect(reportMsg).not.toContain('Xưởng Bí Mật 123');
    expect(reportMsg).not.toContain('bi-mat@xuong.vn');
    expect(reportMsg).not.toContain('SCQ-WEB-SECRET');
    expect(reportMsg).not.toContain('Nguyễn Văn A');

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), { status: 200 }),
    );
    try {
      const fakeEnv = { TELEGRAM_BOT_TOKEN: 'dummy-token', TELEGRAM_CHAT_ID: '12345' };
      const leadRes = await notifyTelegramNewLead(fakeEnv, {
        userId: user.id,
        companyName: 'Xưởng Bí Mật 123',
        phoneDisplay: '0933111003',
        zaloVerifyCode: 'SC-9999',
        email: 'bi-mat@xuong.vn',
      });
      expect(leadRes.sent).toBe(true);
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      const sentLeadBody = String(fetchSpy.mock.calls[0]?.[1]?.body ?? '');
      expect(sentLeadBody).not.toContain('0933111003');
      expect(sentLeadBody).not.toContain('Xưởng Bí Mật 123');
      expect(sentLeadBody).not.toContain('bi-mat@xuong.vn');
      expect(sentLeadBody).not.toContain('SC-9999');

      // Hot-lead alert is permanently disabled (0 network calls)
      const hotRes = await notifyTelegramHotLead(fakeEnv, {
        userId: user.id,
        action: 'quote_create',
        quotesUsed: 5,
        quotesLimit: 5,
        minicadUsed: 0,
        minicadLimit: 5,
        totalQuotes: 5,
        totalMinicad: 0,
        daysLeft: 30,
      });
      expect(hotRes).toEqual({ sent: false, skipped: true });
      expect(fetchSpy).toHaveBeenCalledTimes(1);

      // notifyTelegram never calls sendPhoto or sendDocument
      await notifyTelegram(fakeEnv, {
        id: 'FB-SAFE-1',
        kind: 'bug',
        source: 'user_feedback',
        screenshotData: 'data:image/png;base64,AAAA',
        dxfName: 'part.dxf',
        dxfContent: '0\nEOF\n',
      });
      expect(fetchSpy).toHaveBeenCalledTimes(2);
      expect(String(fetchSpy.mock.calls[1]?.[0])).toContain('/sendMessage');
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('supports PDPL self-service Export (GET /saas/account/export), Rectification (PATCH /saas/account), Erasure (DELETE /saas/account), and CORS methods', async () => {
    // CORS preflight allows PATCH & DELETE for smartcut-app.pages.dev
    const corsRes = await SELF.fetch('http://x/saas/account', {
      method: 'OPTIONS',
      headers: {
        origin: 'https://smartcut-app.pages.dev',
        'access-control-request-method': 'DELETE',
      },
    });
    expect(corsRes.status).toBe(204);
    expect(corsRes.headers.get('access-control-allow-methods')).toContain('PATCH');
    expect(corsRes.headers.get('access-control-allow-methods')).toContain('DELETE');

    const reg = await SELF.fetch('http://x/saas/auth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '198.51.100.204' },
      body: JSON.stringify({
        phone: '0933111004',
        password: 'MyAccountPass#2026',
        company_name: 'Xưởng Ban Đầu',
        consent: VALID_CONSENT,
      }),
    });
    expect(reg.status).toBe(201);
    const { access_token: token, user, license } = await reg.json<{
      access_token: string;
      user: { id: string };
      license: { key: string };
    }>();

    // 1. Rectification (PATCH /saas/account)
    const patchRes = await SELF.fetch('http://x/saas/account', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({
        company_name: 'Xưởng Đã Cập Nhật',
        email: 'lienhe@xuongcapnhat.vn',
        phone: '0933111999',
      }),
    });
    expect(patchRes.status).toBe(200);
    const patched = await patchRes.json<{
      user: { company_name: string; email: string; phone_display: string };
    }>();
    expect(patched.user.company_name).toBe('Xưởng Đã Cập Nhật');
    expect(patched.user.email).toBe('lienhe@xuongcapnhat.vn');
    expect(patched.user.phone_display).toBe('0933111999');

    // 2. Data Portability / Access Export (GET /saas/account/export)
    const exportRes = await SELF.fetch('http://x/saas/account/export', {
      headers: { authorization: `Bearer ${token}` },
    });
    expect(exportRes.status).toBe(200);
    const exported = await exportRes.json<{
      storage_mode: string;
      account: { company_name: string; email: string; phone_display: string };
      consent_logs: Array<{ consent_version: string }>;
      legacy_cloud_copy: { has_copy: boolean };
    }>();
    expect(exported.storage_mode).toBe('local_first');
    expect(exported.account.company_name).toBe('Xưởng Đã Cập Nhật');
    expect(exported.account.phone_display).toBe('0933111999');
    expect(exported.consent_logs.length).toBeGreaterThanOrEqual(1);
    expect(exported.consent_logs[0].consent_version).toBe('2026-08-pdpl-v1');
    expect(exported.legacy_cloud_copy.has_copy).toBe(false);

    // 3. Permanent Erasure (DELETE /saas/account)
    // Wrong password rejected (401)
    const badDel = await SELF.fetch('http://x/saas/account', {
      method: 'DELETE',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ password: 'WrongPassword!', confirm_delete: true }),
    });
    expect(badDel.status).toBe(401);

    // Valid password + confirm_delete -> 200 & wipes all PII
    const okDel = await SELF.fetch('http://x/saas/account', {
      method: 'DELETE',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ password: 'MyAccountPass#2026', confirm_delete: true }),
    });
    expect(okDel.status).toBe(200);

    // Token is immediately invalid
    const afterMe = await SELF.fetch('http://x/saas/me', {
      headers: { authorization: `Bearer ${token}` },
    });
    expect(afterMe.status).toBe(401);

    // User, consent logs, and license PII are completely wiped/scrubbed
    const userRow = await env.DB.prepare('SELECT id FROM saas_users WHERE id = ?')
      .bind(user.id)
      .first();
    expect(userRow).toBeNull();

    const licRow = await env.DB.prepare(
      'SELECT customer_email, customer_name, revoked FROM licenses WHERE key = ?',
    )
      .bind(license.key)
      .first<{ customer_email: string; customer_name: string | null; revoked: number }>();
    expect(licRow?.customer_email).toBe('deleted');
    expect(licRow?.customer_name).toBeNull();
    expect(licRow?.revoked).toBe(1);
  });
});
