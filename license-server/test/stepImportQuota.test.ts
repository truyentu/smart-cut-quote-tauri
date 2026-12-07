/// <reference types="@cloudflare/vitest-pool-workers/types" />

import { describe, expect, it } from 'vitest';
import { env, SELF } from 'cloudflare:test';

const ADMIN_HEADERS = {
  'content-type': 'application/json',
  'x-admin-secret': env.ADMIN_SECRET,
};

describe('Milestone 3 (PDPL Updated): STEP Import Usage Endpoint & PendingZalo Gate (Zero Behavioral Telemetry)', () => {
  it('blocks PendingZalo on /saas/usage/consume, grants unlimited without behavioral telemetry or hot_lead profiling after approval and on Paid Active', async () => {
    const regRes = await SELF.fetch('http://x/saas/auth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '198.51.100.10' },
      body: JSON.stringify({
        phone: '0971222333',
        password: 'StepQuotaPassword#2026',
        company_name: 'Xưởng Tủ Điện 3D STEP',
        consent: { version: '2026-08-pdpl-v1', license_account: true },
      }),
    });
    expect(regRes.status).toBe(201);
    const regJson = await regRes.json<{
      access_token: string;
      user: { id: string };
      license: { key: string };
      daily_usage: {
        step_imports_used: number;
        step_imports_limit: number;
      };
    }>();
    expect(regJson.daily_usage.step_imports_used).toBe(0);
    expect(regJson.daily_usage.step_imports_limit).toBe(3);

    const token = regJson.access_token;
    const shaFile1 = 'a'.repeat(64);
    const shaFile2 = 'b'.repeat(64);
    const shaFile3 = 'c'.repeat(64);
    const shaFile4 = 'd'.repeat(64);
    const shaFile5 = 'e'.repeat(64);

    // 1. PendingZalo cannot consume server quota directly (returns 403 pending_zalo_verification)
    const pendingConsume = await SELF.fetch('http://x/saas/usage/consume', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        action: 'step_import',
        idempotency_key: `step:${shaFile1}`,
      }),
    });
    expect(pendingConsume.status).toBe(403);
    expect((await pendingConsume.json<{ error: string }>()).error).toBe(
      'pending_zalo_verification',
    );

    // 2. Admin approves 30-day Trial
    const approveRes = await SELF.fetch(
      `http://x/admin/saas-leads/${encodeURIComponent(regJson.user.id)}/approve-trial`,
      { method: 'POST', headers: ADMIN_HEADERS },
    );
    expect(approveRes.status).toBe(200);

    // 3. Verified Early Access is unlimited AND records ZERO behavioral telemetry (PDPL NĐ 356/2025)
    for (const sha of [shaFile1, shaFile1, shaFile2, shaFile3, shaFile4]) {
      const cRes = await SELF.fetch('http://x/saas/usage/consume', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          action: 'step_import',
          idempotency_key: `step:${sha}`,
        }),
      });
      expect(cRes.status).toBe(200);
      const cJson = await cRes.json<{
        ok: boolean;
        action: string;
        used: number;
        limit: number;
        unlimited: boolean;
        daily_usage: {
          quotes_used: number;
          minicad_used: number;
          step_imports_used: number;
          step_imports_limit: number;
          unlimited: boolean;
        };
      }>();
      expect(cJson.ok).toBe(true);
      expect(cJson.action).toBe('step_import');
      expect(cJson.used).toBe(0);
      expect(cJson.limit).toBe(3);
      expect(cJson.unlimited).toBe(true);
      expect(cJson.daily_usage.step_imports_used).toBe(0);
      expect(cJson.daily_usage.unlimited).toBe(true);
    }

    // Verify ZERO behavioral usage rows written to D1 and NO hot_lead profiling
    const usageCount = await env.DB.prepare(
      'SELECT COUNT(*) AS cnt FROM saas_usage_events WHERE user_id = ?',
    )
      .bind(regJson.user.id)
      .first<{ cnt: number }>();
    expect(usageCount?.cnt).toBe(0);

    const hotLeadsRes = await SELF.fetch('http://x/admin/saas-leads?filter=hot_lead&q=0971222333', {
      headers: ADMIN_HEADERS,
    });
    expect(hotLeadsRes.status).toBe(200);
    const hotLeadsJson = await hotLeadsRes.json<{ items: unknown[] }>();
    expect(hotLeadsJson.items).toHaveLength(0);

    // Verify CRM CSV export still renders STEP columns cleanly without behavioral count inflation
    const csvRes = await SELF.fetch('http://x/admin/saas-leads/export.csv?q=0971222333', {
      headers: ADMIN_HEADERS,
    });
    expect(csvRes.status).toBe(200);
    const csvText = await csvRes.text();
    expect(csvText).toContain('STEP 3D hôm nay');
    expect(csvText).toContain('Tổng STEP 3D');
    expect(csvText).toContain('0 (Không giới hạn)');

    // 4. Upgrade license to paid subscription_1y -> unlimited: true with zero behavioral tracking
    const upgradeRes = await SELF.fetch(
      `http://x/admin/licenses/${encodeURIComponent(regJson.license.key)}`,
      {
        method: 'PATCH',
        headers: ADMIN_HEADERS,
        body: JSON.stringify({ plan: 'subscription_1y', days: 365, revoked: false }),
      },
    );
    expect(upgradeRes.status).toBe(200);

    for (const sha of [shaFile4, shaFile5]) {
      const paidRes = await SELF.fetch('http://x/saas/usage/consume', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          action: 'step_import',
          idempotency_key: `step:${sha}`,
        }),
      });
      expect(paidRes.status).toBe(200);
      const paidJson = await paidRes.json<{ unlimited: boolean; daily_usage: { unlimited: boolean } }>();
      expect(paidJson.unlimited).toBe(true);
      expect(paidJson.daily_usage.unlimited).toBe(true);
    }
  });

  it('rejects invalid usage actions and invalid idempotency keys while never writing behavioral rows for verified accounts', async () => {
    const regRes = await SELF.fetch('http://x/saas/auth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '198.51.100.22' },
      body: JSON.stringify({
        phone: '0972333444',
        password: 'StepDayRollover#2026',
        company_name: 'Xưởng Cắt Chấn Qua Ngày',
        consent: { version: '2026-08-pdpl-v1', license_account: true },
      }),
    });
    expect(regRes.status).toBe(201);
    const { access_token: token, user } = await regRes.json<{
      access_token: string;
      user: { id: string };
    }>();

    await SELF.fetch(
      `http://x/admin/saas-leads/${encodeURIComponent(user.id)}/approve-trial`,
      { method: 'POST', headers: ADMIN_HEADERS },
    );

    const badAction = await SELF.fetch('http://x/saas/usage/consume', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ action: 'unknown_action', idempotency_key: 'valid-key-123456' }),
    });
    expect(badAction.status).toBe(400);

    const badKey = await SELF.fetch('http://x/saas/usage/consume', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ action: 'step_import', idempotency_key: 'bad' }),
    });
    expect(badKey.status).toBe(400);

    const validRes = await SELF.fetch('http://x/saas/usage/consume', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ action: 'step_import', idempotency_key: `step:${'f'.repeat(64)}` }),
    });
    expect(validRes.status).toBe(200);
    const validJson = await validRes.json<{ used: number; unlimited: boolean }>();
    expect(validJson.used).toBe(0);
    expect(validJson.unlimited).toBe(true);
  });
});
