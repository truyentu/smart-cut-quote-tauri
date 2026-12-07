/// <reference types="@cloudflare/vitest-pool-workers/types" />

import { describe, it, expect } from 'vitest';
import { env, SELF } from 'cloudflare:test';

const ADMIN_H = { 'content-type': 'application/json', 'x-admin-secret': env.ADMIN_SECRET };

describe('feedback & crash endpoints', () => {
  it('stores user feedback, enriches customer info from licenses, and works without Telegram secrets', async () => {
    await env.DB.prepare(
      `INSERT OR REPLACE INTO licenses (key, customer_email, customer_name, plan, max_machines, issued_at, expires_at)
       VALUES ('SCQ-FB01-TEST-0001-AAAA', 'xuong@demo.vn', 'Xưởng Cơ Khí Demo', 'yearly', 2, 1000, 9999999999)`,
    ).run();

    const res = await SELF.fetch('http://x/feedback', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '10.0.0.11' },
      body: JSON.stringify({
        kind: 'feature',
        title: 'Thêm tính công chấn CNC',
        message: 'Xưởng cần thêm công thức tính số đường chấn trên mỗi chi tiết.',
        contact: '0909123456',
        license_key: 'SCQ-FB01-TEST-0001-AAAA',
        app_version: '0.1.0',
        os_info: 'Windows 10',
        route: '/library',
        screenshot_data: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
        dxf_name: 'bracket.dxf',
        dxf_content: '0\nSECTION\n2\nEOF\n',
      }),
    });

    expect(res.status).toBe(200);
    const body = await res.json<{ ok: boolean; id: string; telegram_sent: boolean }>();
    expect(body.ok).toBe(true);
    expect(body.id).toMatch(/^FB-/);
    // Telegram secrets intentionally unset before publish
    expect(body.telegram_sent).toBe(false);

    // Admin list & detail endpoints
    const listRes = await SELF.fetch('http://x/admin/feedback?kind=feature', { headers: ADMIN_H });
    expect(listRes.status).toBe(200);
    const listJson = await listRes.json<{ items: any[]; summary: any }>();
    const found = listJson.items.find((r) => r.id === body.id);
    expect(found).toBeDefined();
    expect(found.customer_name).toBe('Xưởng Cơ Khí Demo');
    expect(found.customer_email).toBe('xuong@demo.vn');
    expect(found.has_screenshot).toBe(1);
    expect(found.has_dxf).toBe(1);

    const detailRes = await SELF.fetch(`http://x/admin/feedback/${body.id}`, { headers: ADMIN_H });
    expect(detailRes.status).toBe(200);
    const detailJson = await detailRes.json<{ item: any }>();
    expect(detailJson.item.dxf_name).toBe('bracket.dxf');
    expect(detailJson.item.dxf_content).toContain('SECTION');

    // Admin update status & note
    const patchRes = await SELF.fetch(`http://x/admin/feedback/${body.id}`, {
      method: 'PATCH',
      headers: ADMIN_H,
      body: JSON.stringify({ status: 'in_progress', admin_note: 'Đưa vào sprint tới' }),
    });
    expect(patchRes.status).toBe(200);

    const afterRes = await SELF.fetch(`http://x/admin/feedback/${body.id}`, { headers: ADMIN_H });
    const afterJson = await afterRes.json<{ item: any }>();
    expect(afterJson.item.status).toBe('in_progress');
    expect(afterJson.item.admin_note).toBe('Đưa vào sprint tới');
  });

  it('stores auto crash reports and deduplicates repeated error signatures without spamming', async () => {
    const payload = {
      layer: 'react',
      message: 'Cannot read properties of undefined (reading width)',
      stack: 'TypeError: Cannot read properties\n    at Nesting.tsx:412\n    at renderWithHooks',
      app_version: '0.1.0',
      os_info: 'Windows 11',
      route: '/nesting',
    };

    const first = await SELF.fetch('http://x/crash', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '10.0.0.22' },
      body: JSON.stringify(payload),
    });
    expect(first.status).toBe(200);
    const firstJson = await first.json<{ ok: boolean; id: string; deduplicated: boolean; occurrences: number }>();
    expect(firstJson.ok).toBe(true);
    expect(firstJson.id).toMatch(/^CR-/);
    expect(firstJson.deduplicated).toBe(false);
    expect(firstJson.occurrences).toBe(1);

    // Same crash reported again -> increments occurrences, deduplicated=true
    const second = await SELF.fetch('http://x/crash', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '10.0.0.22' },
      body: JSON.stringify(payload),
    });
    expect(second.status).toBe(200);
    const secondJson = await second.json<{ ok: boolean; id: string; deduplicated: boolean; occurrences: number }>();
    expect(secondJson.id).toBe(firstJson.id);
    expect(secondJson.deduplicated).toBe(true);
    expect(secondJson.occurrences).toBe(2);
  });

  it('rejects unauthenticated access to /admin/feedback', async () => {
    const res = await SELF.fetch('http://x/admin/feedback');
    expect(res.status).toBe(401);
  });

  it('enforces per-IP rate limit on /feedback even when rotating random license_key values', async () => {
    const spamIp = '10.99.99.99';
    for (let i = 0; i < 10; i++) {
      const res = await SELF.fetch('http://x/feedback', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'cf-connecting-ip': spamIp },
        body: JSON.stringify({
          kind: 'feedback',
          message: `Test message ${i}`,
          license_key: `FAKE-KEY-${i}-${Math.random()}`,
        }),
      });
      expect(res.status).toBe(200);
    }
    const blocked = await SELF.fetch('http://x/feedback', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': spamIp },
      body: JSON.stringify({
        kind: 'feedback',
        message: '11th message with another fake key',
        license_key: 'FAKE-KEY-BYPASS-ATTEMPT',
      }),
    });
    expect(blocked.status).toBe(429);
  });

  it('enforces .dxf suffix on dangerous dxf_name extensions, anchors base64 screenshots, and enforces bodyLimit (HIGH-03 + HIGH-07)', async () => {
    const cases: Array<[string, string]> = [
      ['../../invoice.hta', 'invoice_hta.dxf'],
      ['dropper.bat', 'dropper_bat.dxf'],
      ['CON.v1.cmd', 'part_CON_v1_cmd.dxf'],
    ];

    for (let i = 0; i < cases.length; i++) {
      const [maliciousName, expectedSafeName] = cases[i];
      const res = await SELF.fetch('http://x/feedback', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'cf-connecting-ip': `10.55.0.${i + 1}` },
        body: JSON.stringify({
          kind: 'bug',
          message: 'Test dangerous attachment name',
          dxf_name: maliciousName,
          dxf_content: '0\nEOF\n',
        }),
      });
      expect(res.status).toBe(200);
      const { id } = await res.json<{ id: string }>();
      const detailRes = await SELF.fetch(`http://x/admin/feedback/${id}`, { headers: ADMIN_H });
      const { item } = await detailRes.json<{ item: { dxf_name: string } }>();
      expect(item.dxf_name).toBe(expectedSafeName);
      expect(item.dxf_name.endsWith('.dxf')).toBe(true);
    }

    // Unanchored base64 screenshot payload with trailing HTML/script must be rejected (400)
    const badImg = await SELF.fetch('http://x/feedback', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '10.55.1.99' },
      body: JSON.stringify({
        kind: 'bug',
        message: 'Bad screenshot',
        screenshot_data: 'data:image/png;base64,iVBORw0KGgo=<script>alert(1)</script>',
      }),
    });
    expect(badImg.status).toBe(400);

    // Oversized body (> 16 KB) to /verify is rejected with 413 by bodyLimit middleware
    const hugeVerify = await SELF.fetch('http://x/verify', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '10.55.2.1' },
      body: JSON.stringify({ key: 'X'.repeat(20_000), fingerprint: 'fp' }),
    });
    expect(hugeVerify.status).toBe(413);
  });

  it('supports browser CORS preflight and allowed Web SaaS origins on /feedback and /crash while blocking evil origins', async () => {
    const preflightFb = await SELF.fetch('http://x/feedback', {
      method: 'OPTIONS',
      headers: {
        origin: 'https://smartcut-app.pages.dev',
        'access-control-request-method': 'POST',
        'access-control-request-headers': 'content-type',
      },
    });
    expect(preflightFb.status).toBe(204);
    expect(preflightFb.headers.get('access-control-allow-origin')).toBe(
      'https://smartcut-app.pages.dev',
    );

    const postCrashWeb = await SELF.fetch('http://x/crash', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: 'http://localhost:4173',
        'cf-connecting-ip': '10.77.0.1',
      },
      body: JSON.stringify({
        layer: 'web-wasm',
        message: 'Simulated Web SaaS crash telemetry check',
        app_version: '0.2.0-web',
      }),
    });
    expect(postCrashWeb.status).toBe(200);
    expect(postCrashWeb.headers.get('access-control-allow-origin')).toBe('http://localhost:4173');

    const evilFb = await SELF.fetch('http://x/feedback', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: 'https://evil-spammer.example.org',
        'cf-connecting-ip': '10.77.0.2',
      },
      body: JSON.stringify({ kind: 'feedback', message: 'Cross-site spam' }),
    });
    expect(evilFb.status).toBe(403);
  });

  it('enriches customer_name from linked SaaS workshop when commercial license customer_name is NULL', async () => {
    const reg = await SELF.fetch('http://x/saas/auth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '10.88.0.1' },
      body: JSON.stringify({
        email: 'linked-fb@smartcut.vn',
        phone: '0908880001',
        password: 'StrongPassword#2026',
        company_name: 'Xưởng Laser Liên Kết Key',
        consent: { version: '2026-08-pdpl-v1', license_account: true },
      }),
    });
    expect(reg.status).toBe(201);
    const { access_token } = await reg.json<{ access_token: string }>();

    // Admin creates a commercial key WITHOUT customer_name (name omitted -> NULL in licenses)
    const createLic = await SELF.fetch('http://x/admin/licenses', {
      method: 'POST',
      headers: ADMIN_H,
      body: JSON.stringify({
        email: 'reseller@smartcut.vn',
        plan: 'subscription_1y',
        days: 365,
        max_machines: 1,
      }),
    });
    expect(createLic.status).toBe(200);
    const { key: commercialKey } = await createLic.json<{ key: string }>();

    const linkRes = await SELF.fetch('http://x/saas/license/link', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${access_token}`,
        'cf-connecting-ip': '10.88.0.1',
      },
      body: JSON.stringify({ license_key: commercialKey }),
    });
    expect(linkRes.status).toBe(200);

    const fbRes = await SELF.fetch('http://x/feedback', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: 'https://smartcut-app.pages.dev',
        'cf-connecting-ip': '10.88.0.1',
      },
      body: JSON.stringify({
        kind: 'feedback',
        message: 'Kiểm tra điền tên xưởng từ saas_users khi licenses.customer_name NULL',
        license_key: commercialKey,
      }),
    });
    expect(fbRes.status).toBe(200);
    const { id } = await fbRes.json<{ id: string }>();

    const detailRes = await SELF.fetch(`http://x/admin/feedback/${id}`, { headers: ADMIN_H });
    const { item } = await detailRes.json<{ item: { customer_name: string; customer_email: string } }>();
    expect(item.customer_name).toBe('Xưởng Laser Liên Kết Key');
    expect(item.customer_email).toBe('reseller@smartcut.vn');
  });
});
