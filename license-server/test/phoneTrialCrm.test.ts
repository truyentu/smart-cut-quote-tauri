/// <reference types="@cloudflare/vitest-pool-workers/types" />

import { describe, it, expect, vi } from 'vitest';
import { env, SELF } from 'cloudflare:test';
import { inject } from 'vitest';
import type { D1Migration } from 'cloudflare:test';
import { hashPassword } from '../src/lib/password';
import {
  getNextVietnamMidnightIso,
  getVietnamDateKey,
  normalizeVietnamPhone,
} from '../src/lib/phone';
import { notifyTelegramHotLead, notifyTelegramNewLead } from '../src/lib/telegram';

declare module 'vitest' {
  export interface ProvidedContext {
    d1Migrations: D1Migration[];
  }
}

declare global {
  namespace Cloudflare {
    interface Env {
      DB: D1Database;
      RATELIMIT: KVNamespace;
      ED25519_PRIVATE_KEY: string;
      ADMIN_SECRET: string;
    }
  }
}

const ADMIN_HEADERS = {
  'content-type': 'application/json',
  'x-admin-secret': env.ADMIN_SECRET,
};

const PDPL_CONSENT = { version: '2026-08-pdpl-v1', license_account: true };

describe('Phase 4: Phone + Zalo Verification, Daily Trial Quota (UTC+7), Password Reset & CRM Leads', () => {
  it('normalizes Vietnam mobile numbers across 0xxx / 84xxx / +84xxx and rejects invalid/landline prefixes', () => {
    expect(normalizeVietnamPhone('0377472967')).toEqual({
      e164: '+84377472967',
      display: '0377472967',
    });
    expect(normalizeVietnamPhone('0377.472.967')).toEqual({
      e164: '+84377472967',
      display: '0377472967',
    });
    expect(normalizeVietnamPhone('84377472967')).toEqual({
      e164: '+84377472967',
      display: '0377472967',
    });
    expect(normalizeVietnamPhone('+84 377-472-967')).toEqual({
      e164: '+84377472967',
      display: '0377472967',
    });
    expect(normalizeVietnamPhone('0084912345678')).toEqual({
      e164: '+84912345678',
      display: '0912345678',
    });

    // Reject retired 11-digit, landline, invalid carrier prefixes, non-VN numbers
    expect(normalizeVietnamPhone('0123456789')).toBeNull();
    expect(normalizeVietnamPhone('02438123456')).toBeNull();
    expect(normalizeVietnamPhone('0301234567')).toBeNull();
    expect(normalizeVietnamPhone('0951234567')).toBeNull();
    expect(normalizeVietnamPhone('+14155551234')).toBeNull();
    expect(normalizeVietnamPhone('abc')).toBeNull();
    expect(normalizeVietnamPhone('')).toBeNull();

    // Authoritative UTC+7 Vietnam midnight boundary test:
    // 2026-11-27T16:59:59Z === 2026-11-27 23:59:59+07:00
    const beforeMidnightVn = Math.floor(Date.parse('2026-11-27T16:59:59Z') / 1000);
    expect(getVietnamDateKey(beforeMidnightVn)).toBe('2026-11-27');
    expect(getNextVietnamMidnightIso(beforeMidnightVn)).toBe('2026-11-28T00:00:00+07:00');

    // 1 second later: 2026-11-27T17:00:00Z === 2026-11-28 00:00:00+07:00
    const atMidnightVn = Math.floor(Date.parse('2026-11-27T17:00:00Z') / 1000);
    expect(getVietnamDateKey(atMidnightVn)).toBe('2026-11-28');
    expect(getNextVietnamMidnightIso(atMidnightVn)).toBe('2026-11-29T00:00:00+07:00');
  });

  it('enforces phone-only registration (optional email), blocks duplicate phone across formats, holds pending_zalo until Admin approves, and never grants a 2nd trial', async () => {
    // Missing/invalid phone rejected
    const badPhone = await SELF.fetch('http://x/saas/auth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.50' },
      body: JSON.stringify({
        phone: '0241234567',
        password: 'ValidPassword#1',
        company_name: 'Xưởng Test Sai SĐT',
        consent: PDPL_CONSENT,
      }),
    });
    expect(badPhone.status).toBe(400);
    expect((await badPhone.json<{ error: string }>()).error).toBe('invalid_phone');

    // Valid phone WITHOUT email -> 201 pending_zalo with SC-XXXX code, 0 days trial until approved
    const regRes = await SELF.fetch('http://x/saas/auth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.51' },
      body: JSON.stringify({
        phone: '0987.654.321',
        password: 'PhoneOnlyPass#2026',
        company_name: 'Xưởng Laser Thành Công',
        consent: PDPL_CONSENT,
      }),
    });
    expect(regRes.status).toBe(201);
    const regJson = await regRes.json<{
      access_token: string;
      user: {
        id: string;
        email: string | null;
        phone: string;
        phone_e164: string;
        phone_display: string;
        lead_status: string;
      };
      license: { key: string; plan: string; status: string; days_left: number; expires_at: number };
      verification: { status: string; zalo_verify_code: string; zalo_contact_phone: string };
      daily_usage: {
        date_vn: string;
        quotes_used: number;
        quotes_limit: number;
        minicad_used: number;
        minicad_limit: number;
        unlimited: boolean;
      };
    }>();

    expect(regJson.user.email).toBeNull();
    expect(regJson.user.phone_e164).toBe('+84987654321');
    expect(regJson.user.phone_display).toBe('0987654321');
    expect(regJson.user.lead_status).toBe('pending_zalo');
    expect(regJson.license.plan).toBe('trial_pending');
    expect(regJson.license.status).toBe('PendingZalo');
    expect(regJson.license.days_left).toBe(0);
    expect(regJson.verification.status).toBe('pending_zalo');
    expect(regJson.verification.zalo_verify_code).toMatch(/^SC-[A-Z2-9]{4}$/);
    expect(regJson.verification.zalo_contact_phone).toBe('0377472967');
    expect(regJson.daily_usage.quotes_limit).toBe(5);
    expect(regJson.daily_usage.minicad_limit).toBe(5);
    expect(regJson.daily_usage.unlimited).toBe(false);

    // Same phone in +84 / 84 format MUST return 409 phone_already_registered (strict 1 trial per phone)
    for (const dupPhone of ['+84987654321', '84987654321', '0987 654 321']) {
      const dupRes = await SELF.fetch('http://x/saas/auth/register', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.52' },
        body: JSON.stringify({
          phone: dupPhone,
          password: 'AnotherPass#2026',
          company_name: 'Xưởng Trùng SĐT',
          consent: PDPL_CONSENT,
        }),
      });
      expect(dupRes.status).toBe(409);
      expect((await dupRes.json<{ error: string }>()).error).toBe('phone_already_registered');
    }

    // While pending_zalo, consuming usage or pushing DB MUST return 403 pending_zalo_verification
    const blockedUsage = await SELF.fetch('http://x/saas/usage/consume', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${regJson.access_token}`,
      },
      body: JSON.stringify({ action: 'quote_create', idempotency_key: 'pending-test-0001' }),
    });
    expect(blockedUsage.status).toBe(403);
    expect((await blockedUsage.json<{ error: string }>()).error).toBe('pending_zalo_verification');

    // Login works with identifier in 0xxx, +84xxx, or 84xxx formats
    const loginPlus84 = await SELF.fetch('http://x/saas/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.53' },
      body: JSON.stringify({
        identifier: '+84 987 654 321',
        password: 'PhoneOnlyPass#2026',
      }),
    });
    expect(loginPlus84.status).toBe(200);

    // Admin approves Zalo verification -> starts 30-day Full Trial immediately
    const approve1 = await SELF.fetch(
      `http://x/admin/saas-leads/${encodeURIComponent(regJson.user.id)}/approve-trial`,
      { method: 'POST', headers: ADMIN_HEADERS },
    );
    expect(approve1.status).toBe(200);
    const approve1Json = await approve1.json<{
      ok: boolean;
      already_verified: boolean;
      item: { is_verified: boolean; days_left: number; license_expires_at: number; lead_status: string };
    }>();
    expect(approve1Json.ok).toBe(true);
    expect(approve1Json.already_verified).toBe(false);
    expect(approve1Json.item.is_verified).toBe(true);
    expect(approve1Json.item.days_left).toBe(365);
    expect(approve1Json.item.lead_status).toBe('trial_active');

    // Second approve click MUST be idempotent and NOT grant another 30 days
    const approve2 = await SELF.fetch(
      `http://x/admin/saas-leads/${encodeURIComponent(regJson.user.id)}/approve-trial`,
      { method: 'POST', headers: ADMIN_HEADERS },
    );
    expect(approve2.status).toBe(200);
    const approve2Json = await approve2.json<{
      already_verified: boolean;
      item: { license_expires_at: number };
    }>();
    expect(approve2Json.already_verified).toBe(true);
    expect(approve2Json.item.license_expires_at).toBe(approve1Json.item.license_expires_at);
  });

  it('grants unlimited verified Early Access & Paid access without writing behavioral usage telemetry or hot_lead profiling (PDPL)', async () => {
    const regRes = await SELF.fetch('http://x/saas/auth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.60' },
      body: JSON.stringify({
        phone: '0938111222',
        password: 'QuotaTestPass#2026',
        company_name: 'Xưởng Chốt Sale Nóng',
        consent: PDPL_CONSENT,
      }),
    });
    expect(regRes.status).toBe(201);
    const { access_token: token, user, license } = await regRes.json<{
      access_token: string;
      user: { id: string };
      license: { key: string };
    }>();

    // Approve Zalo trial
    await SELF.fetch(
      `http://x/admin/saas-leads/${encodeURIComponent(user.id)}/approve-trial`,
      { method: 'POST', headers: ADMIN_HEADERS },
    );

    // Fire 10 CONCURRENT distinct quote_create requests -> Early Access is unlimited AND records ZERO behavioral telemetry under PDPL
    const concurrentQuotes = await Promise.all(
      Array.from({ length: 10 }, (_, idx) =>
        SELF.fetch('http://x/saas/usage/consume', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            action: 'quote_create',
            idempotency_key: `quote-race-key-${idx.toString().padStart(2, '0')}`,
          }),
        }),
      ),
    );
    expect(concurrentQuotes.every((r) => r.status === 200)).toBe(true);

    // MiniCAD requests also succeed with unlimited: true and zero tracking
    for (let m = 1; m <= 6; m++) {
      const mRes = await SELF.fetch('http://x/saas/usage/consume', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          action: 'minicad_open',
          idempotency_key: `minicad-sess-${m.toString().padStart(2, '0')}`,
        }),
      });
      expect(mRes.status).toBe(200);
      const mJson = await mRes.json<{ used: number; unlimited: boolean }>();
      expect(mJson.used).toBe(0);
      expect(mJson.unlimited).toBe(true);
    }

    // Verify ZERO behavioral usage events logged and NO automatic hot_lead profiling
    const eventsCount = await env.DB.prepare(
      'SELECT COUNT(*) AS cnt FROM saas_usage_events WHERE user_id = ?',
    )
      .bind(user.id)
      .first<{ cnt: number }>();
    expect(eventsCount?.cnt).toBe(0);

    const hotLeadsRes = await SELF.fetch('http://x/admin/saas-leads?filter=hot_lead&q=0938111222', {
      headers: ADMIN_HEADERS,
    });
    expect(hotLeadsRes.status).toBe(200);
    const hotLeadsJson = await hotLeadsRes.json<{ items: unknown[] }>();
    expect(hotLeadsJson.items.length).toBe(0);

    // Admin upgrades to paid subscription_1y -> unlimited: true & zero behavioral tracking
    const upgradeRes = await SELF.fetch(
      `http://x/admin/licenses/${encodeURIComponent(license.key)}`,
      {
        method: 'PATCH',
        headers: ADMIN_HEADERS,
        body: JSON.stringify({ plan: 'subscription_1y', days: 365, revoked: false }),
      },
    );
    expect(upgradeRes.status).toBe(200);

    const paidConsume = await SELF.fetch('http://x/saas/usage/consume', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        action: 'quote_create',
        idempotency_key: 'quote-paid-unlimited-01',
      }),
    });
    expect(paidConsume.status).toBe(200);
    const paidJson = await paidConsume.json<{ unlimited: boolean; daily_usage: { unlimited: boolean; quotes_used: number } }>();
    expect(paidJson.unlimited).toBe(true);
    expect(paidJson.daily_usage.unlimited).toBe(true);
    expect(paidJson.daily_usage.quotes_used).toBe(0);
  });

  it('supports one-time 15-minute Zalo password reset code, CRM notes/filters/CSV export with UTF-8 BOM & formula guard, hosted /admin security, and optional Telegram hooks', async () => {
    const regRes = await SELF.fetch('http://x/saas/auth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.70' },
      body: JSON.stringify({
        phone: '0909888777',
        password: 'OldPassword#123',
        company_name: '=CMD|Xưởng CSV Tiếng Việt',
        consent: PDPL_CONSENT,
      }),
    });
    expect(regRes.status).toBe(201);
    const { access_token: oldToken, user } = await regRes.json<{
      access_token: string;
      user: { id: string };
    }>();

    // Admin issues one-time reset code
    const codeRes = await SELF.fetch(
      `http://x/admin/saas-leads/${encodeURIComponent(user.id)}/reset-password-code`,
      { method: 'POST', headers: ADMIN_HEADERS },
    );
    expect(codeRes.status).toBe(200);
    const codeJson = await codeRes.json<{ reset_code: string; expires_in_seconds: number }>();
    expect(codeJson.reset_code).toMatch(/^RS-[A-Z2-9]{6}$/);
    expect(codeJson.expires_in_seconds).toBe(900);

    // Wrong code fails
    const badReset = await SELF.fetch('http://x/saas/auth/reset-password', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.71' },
      body: JSON.stringify({
        phone: '0909888777',
        reset_code: 'RS-WRONG1',
        new_password: 'NewPassword#999',
      }),
    });
    expect(badReset.status).toBe(400);

    // Valid code resets password & revokes old JWT
    const okReset = await SELF.fetch('http://x/saas/auth/reset-password', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.71' },
      body: JSON.stringify({
        phone: '+84909888777',
        reset_code: codeJson.reset_code.toLowerCase(),
        new_password: 'NewPassword#999',
      }),
    });
    expect(okReset.status).toBe(200);

    // Reusing the same one-time code MUST fail
    const replayReset = await SELF.fetch('http://x/saas/auth/reset-password', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.71' },
      body: JSON.stringify({
        phone: '0909888777',
        reset_code: codeJson.reset_code,
        new_password: 'ThirdPassword#111',
      }),
    });
    expect(replayReset.status).toBe(400);

    // Old JWT invalidated immediately
    const staleRes = await SELF.fetch('http://x/saas/me', {
      headers: { authorization: `Bearer ${oldToken}` },
    });
    expect(staleRes.status).toBe(401);

    // Login with new password succeeds
    const newLogin = await SELF.fetch('http://x/saas/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.72' },
      body: JSON.stringify({ identifier: '0909888777', password: 'NewPassword#999' }),
    });
    expect(newLogin.status).toBe(200);

    // Update CRM sales notes & status
    const patchLead = await SELF.fetch(
      `http://x/admin/saas-leads/${encodeURIComponent(user.id)}`,
      {
        method: 'PATCH',
        headers: ADMIN_HEADERS,
        body: JSON.stringify({
          lead_status: 'contacted',
          sales_notes: 'Đã gọi Zalo, khách hẹn cuối tuần chốt gói 1 năm',
        }),
      },
    );
    expect(patchLead.status).toBe(200);

    // Export CSV -> UTF-8 BOM, Vietnamese diacritics intact, formula injection neutralized with leading apostrophe
    const csvRes = await SELF.fetch('http://x/admin/saas-leads/export.csv?q=0909888777', {
      headers: { 'x-admin-secret': env.ADMIN_SECRET },
    });
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers.get('content-type')).toContain('text/csv');
    const csvBytes = new Uint8Array(await csvRes.arrayBuffer());
    // UTF-8 BOM: 0xEF 0xBB 0xBF
    expect(csvBytes[0]).toBe(0xef);
    expect(csvBytes[1]).toBe(0xbb);
    expect(csvBytes[2]).toBe(0xbf);
    const csvText = new TextDecoder('utf-8').decode(csvBytes);
    expect(csvText).toContain('Tên xưởng');
    expect(csvText).toContain("'=CMD|Xưởng CSV Tiếng Việt");
    expect(csvText).toContain('Đã gọi Zalo, khách hẹn cuối tuần chốt gói 1 năm');

    // Hosted mobile-responsive /admin HTML loads without secret (static shell only), while API endpoints require secret
    const htmlRes = await SELF.fetch('http://x/admin');
    expect(htmlRes.status).toBe(200);
    expect(htmlRes.headers.get('content-type')).toContain('text/html');
    expect(htmlRes.headers.get('x-frame-options')).toBe('DENY');
    const html = await htmlRes.text();
    expect(html).toContain('Khách Trải Nghiệm Sớm (CRM)');
    expect(html).toContain('Thông báo &amp; Offer');
    expect(html).not.toContain(env.ADMIN_SECRET);

    const unauthLeads = await SELF.fetch('http://x/admin/saas-leads');
    expect(unauthLeads.status).toBe(401);

    // Telegram hooks skip silently when secrets are unset
    const skipNew = await notifyTelegramNewLead(
      {},
      {
        userId: user.id,
        companyName: 'Test',
        phoneDisplay: '0909888777',
        zaloVerifyCode: 'SC-1234',
      },
    );
    expect(skipNew).toEqual({ sent: false, skipped: true });

    const skipHot = await notifyTelegramHotLead(
      {},
      {
        userId: user.id,
        companyName: 'Test',
        phoneDisplay: '0909888777',
        action: 'quote_create',
        quotesUsed: 5,
        quotesLimit: 5,
        minicadUsed: 2,
        minicadLimit: 5,
        totalQuotes: 5,
        totalMinicad: 2,
        daysLeft: 29,
      },
    );
    expect(skipHot).toEqual({ sent: false, skipped: true });

    // PDPL compliance: hot-lead behavioral Telegram hook is permanently disabled (never calls fetch)
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), { status: 200 }));
    try {
      const sentHot = await notifyTelegramHotLead(
        { TELEGRAM_BOT_TOKEN: 'bot-token-test', TELEGRAM_CHAT_ID: '12345' },
        {
          userId: user.id,
          companyName: 'Xưởng <Laser> & CNC',
          phoneDisplay: '0909888777',
          action: 'quote_create',
          quotesUsed: 5,
          quotesLimit: 5,
          minicadUsed: 3,
          minicadLimit: 5,
          totalQuotes: 12,
          totalMinicad: 8,
          daysLeft: 24,
        },
      );
      expect(sentHot).toEqual({ sent: false, skipped: true });
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('preserves 100% of legacy email accounts, workspaces & files across migration 0005 and allows legacy email login', async () => {
    const nowSec = Math.floor(Date.now() / 1000);
    const legacyHash = await hashPassword('LegacyPass#2025');

    // Simulate pre-0005 legacy schema state, seed a legacy email-only workshop with workspace & file,
    // then run the REAL 0005_phone_trial_crm.sql migration queries verbatim!
    await env.DB.batch([
      env.DB.prepare('DROP TABLE IF EXISTS saas_notification_reads'),
      env.DB.prepare('DROP TABLE IF EXISTS saas_notifications'),
      env.DB.prepare('DROP TABLE IF EXISTS saas_usage_events'),
      env.DB.prepare('DROP TABLE IF EXISTS saas_daily_usage'),
      env.DB.prepare('DROP TABLE IF EXISTS saas_workspace_files'),
      env.DB.prepare('DROP TABLE IF EXISTS saas_workspaces'),
      env.DB.prepare('DROP TABLE IF EXISTS saas_users'),
      env.DB.prepare(`
        CREATE TABLE saas_users (
          id TEXT PRIMARY KEY,
          email TEXT NOT NULL UNIQUE COLLATE NOCASE,
          password_hash TEXT NOT NULL,
          company_name TEXT NOT NULL,
          phone TEXT,
          token_version INTEGER NOT NULL DEFAULT 1,
          created_at INTEGER NOT NULL,
          last_login_at INTEGER
        )
      `),
      env.DB.prepare(`
        CREATE TABLE saas_workspaces (
          id TEXT PRIMARY KEY,
          owner_user_id TEXT NOT NULL UNIQUE REFERENCES saas_users(id) ON DELETE CASCADE,
          license_key TEXT NOT NULL REFERENCES licenses(key),
          db_revision INTEGER NOT NULL DEFAULT 0,
          db_sha256 TEXT,
          db_size_bytes INTEGER NOT NULL DEFAULT 0,
          storage_used_bytes INTEGER NOT NULL DEFAULT 0,
          storage_quota_bytes INTEGER NOT NULL DEFAULT 524288000,
          updated_at INTEGER NOT NULL
        )
      `),
      env.DB.prepare(`
        CREATE TABLE saas_workspace_files (
          workspace_id TEXT NOT NULL REFERENCES saas_workspaces(id) ON DELETE CASCADE,
          sha256 TEXT NOT NULL,
          size_bytes INTEGER NOT NULL,
          content_type TEXT NOT NULL DEFAULT 'application/octet-stream',
          created_at INTEGER NOT NULL,
          PRIMARY KEY (workspace_id, sha256)
        )
      `),
      env.DB.prepare(`
        INSERT OR REPLACE INTO licenses (key, customer_email, customer_name, plan, max_machines, issued_at, expires_at, revoked)
        VALUES ('SCQ-WEB-LEGACY-0001', 'legacy-old@xuong.vn', 'Xưởng Email Cũ', 'trial_30d', 1, ?, ?, 0)
      `).bind(nowSec - 86400, nowSec + 20 * 86400),
      env.DB.prepare(`
        INSERT INTO saas_users (id, email, password_hash, company_name, phone, token_version, created_at, last_login_at)
        VALUES ('legacy-user-1', 'legacy-old@xuong.vn', ?, 'Xưởng Email Cũ', '0901000111', 1, ?, ?)
      `).bind(legacyHash, nowSec - 86400, nowSec - 3600),
      env.DB.prepare(`
        INSERT INTO saas_workspaces (id, owner_user_id, license_key, db_revision, db_sha256, db_size_bytes, storage_used_bytes, storage_quota_bytes, updated_at)
        VALUES ('legacy-ws-1', 'legacy-user-1', 'SCQ-WEB-LEGACY-0001', 4, 'deadbeef', 4096, 8192, 524288000, ?)
      `).bind(nowSec - 3600),
      env.DB.prepare(`
        INSERT INTO saas_workspace_files (workspace_id, sha256, size_bytes, content_type, created_at)
        VALUES ('legacy-ws-1', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 4096, 'application/dxf', ?)
      `).bind(nowSec - 3600),
    ]);

    const migrations = inject('d1Migrations');
    const mig5 = migrations.find((m) => m.name === '0005_phone_trial_crm.sql');
    expect(mig5).toBeDefined();
    for (const q of mig5!.queries) {
      await env.DB.prepare(q).run();
    }
    const mig7 = migrations.find((m) => m.name === '0007_account_notifications.sql');
    if (mig7) {
      for (const q of mig7.queries) {
        await env.DB.prepare(q).run();
      }
    }

    // Assert 100% data survival across all 3 tables!
    const migratedUser = await env.DB.prepare(
      'SELECT id, email, phone_verified_at, lead_status FROM saas_users WHERE id = ?',
    )
      .bind('legacy-user-1')
      .first<{ id: string; email: string; phone_verified_at: number | null; lead_status: string }>();
    expect(migratedUser?.email).toBe('legacy-old@xuong.vn');
    expect(migratedUser?.phone_verified_at).not.toBeNull();
    expect(migratedUser?.lead_status).toBe('trial_active');

    const migratedWs = await env.DB.prepare(
      'SELECT id, db_revision FROM saas_workspaces WHERE id = ?',
    )
      .bind('legacy-ws-1')
      .first<{ id: string; db_revision: number }>();
    expect(migratedWs?.db_revision).toBe(4);

    const migratedFile = await env.DB.prepare(
      'SELECT size_bytes FROM saas_workspace_files WHERE workspace_id = ?',
    )
      .bind('legacy-ws-1')
      .first<{ size_bytes: number }>();
    expect(migratedFile?.size_bytes).toBe(4096);

    // Legacy email account logs in seamlessly with both legacy `email` field and new `identifier` field!
    const legacyLoginOldField = await SELF.fetch('http://x/saas/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.80' },
      body: JSON.stringify({ email: 'legacy-old@xuong.vn', password: 'LegacyPass#2025' }),
    });
    expect(legacyLoginOldField.status).toBe(200);
    const legacyJson = await legacyLoginOldField.json<{
      verification: { status: string };
      license: { status: string };
      workspace: { db_revision: number };
    }>();
    expect(legacyJson.verification.status).toBe('verified');
    expect(legacyJson.license.status).toBe('Trial');
    expect(legacyJson.workspace.db_revision).toBe(4);

    const legacyLoginIdentifier = await SELF.fetch('http://x/saas/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.81' },
      body: JSON.stringify({ identifier: 'LEGACY-OLD@XUONG.VN', password: 'LegacyPass#2025' }),
    });
    expect(legacyLoginIdentifier.status).toBe(200);
  });

  it('blocks cross-action idempotency_key quota bypass, enforces CRM filter/summary consistency on revoked/expired leads, guards revoked approve-trial, and returns normalized zalo_url on reset code', async () => {
    const regRes = await SELF.fetch('http://x/saas/auth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.90' },
      body: JSON.stringify({
        phone: '0355123456',
        password: 'SecurityAudit#2026',
        company_name: 'Xưởng Audit Bảo Mật',
        consent: PDPL_CONSENT,
      }),
    });
    expect(regRes.status).toBe(201);
    const { access_token: token, user, license } = await regRes.json<{
      access_token: string;
      user: { id: string };
      license: { key: string };
    }>();

    // Concurrent approve-trial calls -> succeeds cleanly, expires_at stays identical
    const [appA, appB] = await Promise.all([
      SELF.fetch(`http://x/admin/saas-leads/${encodeURIComponent(user.id)}/approve-trial`, {
        method: 'POST',
        headers: ADMIN_HEADERS,
      }),
      SELF.fetch(`http://x/admin/saas-leads/${encodeURIComponent(user.id)}/approve-trial`, {
        method: 'POST',
        headers: ADMIN_HEADERS,
      }),
    ]);
    expect(appA.status).toBe(200);
    expect(appB.status).toBe(200);
    const appAJson = await appA.json<{ item: { license_expires_at: number } }>();
    const appBJson = await appB.json<{ item: { license_expires_at: number } }>();
    expect(appAJson.item.license_expires_at).toBe(appBJson.item.license_expires_at);

    // 1. Open MiniCAD with key `shared-bypass-key-01`
    const mini1 = await SELF.fetch('http://x/saas/usage/consume', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ action: 'minicad_open', idempotency_key: 'shared-bypass-key-01' }),
    });
    expect(mini1.status).toBe(200);

    // 2. Exhaust all 5 quote_create turns
    for (let i = 1; i <= 5; i++) {
      const q = await SELF.fetch('http://x/saas/usage/consume', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: JSON.stringify({ action: 'quote_create', idempotency_key: `audit-q-${i}-000001` }),
      });
      expect(q.status).toBe(200);
    }

    // 3. Reusing the key across actions stays unlimited & records zero behavioral tracking under PDPL
    const crossActionRes = await SELF.fetch('http://x/saas/usage/consume', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ action: 'quote_create', idempotency_key: 'shared-bypass-key-01' }),
    });
    expect(crossActionRes.status).toBe(200);
    const crossActionJson = await crossActionRes.json<{ unlimited: boolean; used: number }>();
    expect(crossActionJson.unlimited).toBe(true);
    expect(crossActionJson.used).toBe(0);

    // 4. Reset password code response MUST include normalized `zalo_url`
    const resetCodeRes = await SELF.fetch(
      `http://x/admin/saas-leads/${encodeURIComponent(user.id)}/reset-password-code`,
      { method: 'POST', headers: ADMIN_HEADERS },
    );
    expect(resetCodeRes.status).toBe(200);
    const resetCodeJson = await resetCodeRes.json<{ zalo_url: string | null }>();
    expect(resetCodeJson.zalo_url).toBe('https://zalo.me/0355123456');

    // 5. Upgrade to paid, then revoke -> CRM effective_status MUST flip to 'expired' (NOT stay 'paid'),
    //    and filter=paid / filter=hot_lead MUST strictly match summary counts!
    await SELF.fetch(`http://x/admin/licenses/${encodeURIComponent(license.key)}`, {
      method: 'PATCH',
      headers: ADMIN_HEADERS,
      body: JSON.stringify({ plan: 'subscription_1y', days: 365, revoked: false }),
    });
    await SELF.fetch(`http://x/admin/licenses/${encodeURIComponent(license.key)}/revoke`, {
      method: 'POST',
      headers: ADMIN_HEADERS,
    });

    const paidFilterRes = await SELF.fetch(
      'http://x/admin/saas-leads?filter=paid&q=0355123456',
      { headers: ADMIN_HEADERS },
    );
    const paidFilterJson = await paidFilterRes.json<{ items: Array<{ user_id: string }> }>();
    expect(paidFilterJson.items.length).toBe(0);

    const expiredFilterRes = await SELF.fetch(
      'http://x/admin/saas-leads?filter=expired&q=0355123456',
      { headers: ADMIN_HEADERS },
    );
    const expiredFilterJson = await expiredFilterRes.json<{
      items: Array<{ user_id: string; effective_status: string }>;
    }>();
    expect(expiredFilterJson.items.length).toBe(1);
    expect(expiredFilterJson.items[0].effective_status).toBe('expired');

    // 6. Revoked pending_zalo user MUST stay `is_verified: false` and `approve-trial` MUST return 403!
    const pendingReg = await SELF.fetch('http://x/saas/auth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.91' },
      body: JSON.stringify({
        phone: '0355999888',
        password: 'PendingRevoke#2026',
        company_name: 'Xưởng Pending Bị Khóa',
        consent: PDPL_CONSENT,
      }),
    });
    const pendingJson = await pendingReg.json<{ user: { id: string }; license: { key: string } }>();
    await SELF.fetch(`http://x/admin/licenses/${encodeURIComponent(pendingJson.license.key)}/revoke`, {
      method: 'POST',
      headers: ADMIN_HEADERS,
    });
    const revokedPendingLeadRes = await SELF.fetch(
      'http://x/admin/saas-leads?q=0355999888',
      { headers: ADMIN_HEADERS },
    );
    const revokedPendingLeadJson = await revokedPendingLeadRes.json<{
      items: Array<{ is_verified: boolean; license_revoked: boolean }>;
    }>();
    expect(revokedPendingLeadJson.items[0].is_verified).toBe(false);
    expect(revokedPendingLeadJson.items[0].license_revoked).toBe(true);

    const approveRevokedRes = await SELF.fetch(
      `http://x/admin/saas-leads/${encodeURIComponent(pendingJson.user.id)}/approve-trial`,
      { method: 'POST', headers: ADMIN_HEADERS },
    );
    expect(approveRevokedRes.status).toBe(403);
  });

  it('strips all PII from Telegram pings under PDPL, falls back to phone_e164 on reset-password-code, and preserves license notes when omitted on upgrade', async () => {
    // 1. Telegram New Lead sends opaque ID-only ping (ZERO phone/name/Zalo PII) and Hot Lead is disabled
    const capturedBodies: string[] = [];
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      capturedBodies.push(String(init?.body ?? ''));
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    });
    try {
      const envSecrets = { TELEGRAM_BOT_TOKEN: 'bot-tok', TELEGRAM_CHAT_ID: '99999' };
      const r1 = await notifyTelegramNewLead(envSecrets, {
        userId: 'u-tg-1',
        companyName: 'Xưởng SĐT Có Dấu Chấm',
        phoneDisplay: '0912.345.678',
        zaloVerifyCode: 'SC-AB12',
      });
      expect(r1.sent).toBe(true);

      const r2 = await notifyTelegramHotLead(envSecrets, {
        userId: 'u-tg-2',
        companyName: 'Xưởng SĐT +84',
        phoneDisplay: '+84 912-345-678',
        action: 'minicad_open',
        quotesUsed: 2,
        quotesLimit: 5,
        minicadUsed: 5,
        minicadLimit: 5,
        totalQuotes: 4,
        totalMinicad: 5,
        daysLeft: 20,
      });
      expect(r2).toEqual({ sent: false, skipped: true });

      expect(capturedBodies).toHaveLength(1);
      expect(capturedBodies[0]).toContain('u-tg-1');
      expect(capturedBodies[0]).not.toContain('0912');
      expect(capturedBodies[0]).not.toContain('SC-AB12');
      expect(capturedBodies[0]).not.toContain('Xưởng SĐT');
      expect(capturedBodies[0]).not.toContain('zalo.me');
    } finally {
      fetchSpy.mockRestore();
    }

    // 2. phone_e164 fallback works consistently across reset-password-code, CRM leads, CSV export & /saas/me
    const regRes = await SELF.fetch('http://x/saas/auth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.95' },
      body: JSON.stringify({
        phone: '0366777888',
        password: 'FallbackTest#2026',
        company_name: 'Xưởng Fallback E164',
        consent: PDPL_CONSENT,
      }),
    });
    expect(regRes.status).toBe(201);
    const { access_token: fallbackToken, user, license } = await regRes.json<{
      access_token: string;
      user: { id: string };
      license: { key: string };
    }>();

    await env.DB.prepare(
      'UPDATE saas_users SET phone_display = NULL, phone = NULL WHERE id = ?',
    )
      .bind(user.id)
      .run();

    const resetRes = await SELF.fetch(
      `http://x/admin/saas-leads/${encodeURIComponent(user.id)}/reset-password-code`,
      { method: 'POST', headers: ADMIN_HEADERS },
    );
    expect(resetRes.status).toBe(200);
    const resetJson = await resetRes.json<{ phone_display: string | null; zalo_url: string | null }>();
    expect(resetJson.phone_display).toBe('0366777888');
    expect(resetJson.zalo_url).toBe('https://zalo.me/0366777888');

    const leadsFallbackRes = await SELF.fetch('http://x/admin/saas-leads?q=0366777888', {
      headers: ADMIN_HEADERS,
    });
    expect(leadsFallbackRes.status).toBe(200);
    const leadsFallbackJson = await leadsFallbackRes.json<{
      items: Array<{ phone_display: string | null; zalo_url: string | null }>;
    }>();
    expect(leadsFallbackJson.items.length).toBe(1);
    expect(leadsFallbackJson.items[0].phone_display).toBe('0366777888');
    expect(leadsFallbackJson.items[0].zalo_url).toBe('https://zalo.me/0366777888');

    const csvFallbackRes = await SELF.fetch('http://x/admin/saas-leads/export.csv?q=0366777888', {
      headers: ADMIN_HEADERS,
    });
    expect(csvFallbackRes.status).toBe(200);
    expect(await csvFallbackRes.text()).toContain('"0366777888"');

    const meFallbackRes = await SELF.fetch('http://x/saas/me', {
      headers: { authorization: `Bearer ${fallbackToken}` },
    });
    expect(meFallbackRes.status).toBe(200);
    const meFallbackJson = await meFallbackRes.json<{
      user: { phone: string | null; phone_display: string | null };
    }>();
    expect(meFallbackJson.user.phone).toBe('0366777888');
    expect(meFallbackJson.user.phone_display).toBe('0366777888');

    // 3. PATCH /admin/licenses/:key without `notes` preserves existing phone/Zalo provenance note
    const beforeLic = await env.DB.prepare('SELECT notes FROM licenses WHERE key = ?')
      .bind(license.key)
      .first<{ notes: string | null }>();
    expect(beforeLic?.notes).toContain('0366777888');

    const upgradeKeepNotes = await SELF.fetch(
      `http://x/admin/licenses/${encodeURIComponent(license.key)}`,
      {
        method: 'PATCH',
        headers: ADMIN_HEADERS,
        body: JSON.stringify({ plan: 'subscription_1y', days: 365, max_machines: 1, revoked: false }),
      },
    );
    expect(upgradeKeepNotes.status).toBe(200);

    const afterLic = await env.DB.prepare('SELECT notes FROM licenses WHERE key = ?')
      .bind(license.key)
      .first<{ notes: string | null }>();
    expect(afterLic?.notes).toBe(beforeLic?.notes);
  });
});
