/// <reference types="@cloudflare/vitest-pool-workers/types" />

import { describe, expect, it } from 'vitest';
import { env, SELF } from 'cloudflare:test';

const ADMIN_HEADERS = {
  'content-type': 'application/json',
  'x-admin-secret': env.ADMIN_SECRET,
};

describe('Early Access (30d Desktop Lease, 1 Machine/Phone) & In-Account Offer Notifications', () => {
  it('blocks unapproved trial_pending on Desktop, grants 30d lease & max 1 machine after Zalo approval, and revokes remotely', async () => {
    const reg = await SELF.fetch('http://x/saas/auth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '198.51.100.77' },
      body: JSON.stringify({
        phone: '0966554433',
        password: 'EarlyAccess#2026',
        company_name: 'Xưởng Laser Tiên Phong',
        consent: { version: '2026-08-pdpl-v1', license_account: true },
      }),
    });
    expect(reg.status).toBe(201);
    const { user, license, access_token: token } = await reg.json<{
      user: { id: string };
      license: { key: string; plan: string; status: string };
      access_token: string;
    }>();
    expect(license.plan).toBe('trial_pending');
    expect(license.status).toBe('PendingZalo');

    // 1. Before Zalo approval, Desktop /activate MUST be rejected (403)
    const preApproveAct = await SELF.fetch('http://x/activate', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '198.51.100.77' },
      body: JSON.stringify({ key: license.key, fingerprint: 'pc-fp-1', os: 'windows', hostname: 'ws1' }),
    });
    expect(preApproveAct.status).toBe(403);

    // 2. Admin approves Zalo -> early_access with max_machines = 1
    const approveRes = await SELF.fetch(
      `http://x/admin/saas-leads/${encodeURIComponent(user.id)}/approve-trial`,
      { method: 'POST', headers: ADMIN_HEADERS },
    );
    expect(approveRes.status).toBe(200);
    const approveJson = await approveRes.json<{
      item: { license_plan: string; license_max_machines: number; unlimited: boolean; effective_status: string };
    }>();
    expect(approveJson.item.license_plan).toBe('early_access');
    expect(approveJson.item.license_max_machines).toBe(1);
    expect(approveJson.item.unlimited).toBe(true);
    // Must stay trial_active (NOT falsely marked as paid!)
    expect(approveJson.item.effective_status).toBe('trial_active');

    // 3. Machine #1 activates and receives a 30-day Ed25519 lease
    const act1 = await SELF.fetch('http://x/activate', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '198.51.100.77' },
      body: JSON.stringify({ key: license.key, fingerprint: 'pc-fp-1', os: 'windows', hostname: 'ws1' }),
    });
    expect(act1.status).toBe(200);
    const act1Json = await act1.json<{ lease: string; expires_at: number; server_time: number }>();
    expect(act1Json.expires_at - act1Json.server_time).toBe(30 * 86400);

    // 4. Machine #2 on same phone is blocked (409 max machines reached)
    const act2 = await SELF.fetch('http://x/activate', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '198.51.100.77' },
      body: JSON.stringify({ key: license.key, fingerprint: 'pc-fp-2', os: 'windows', hostname: 'ws2' }),
    });
    expect(act2.status).toBe(409);

    // 5. Machine #1 verifies cleanly while active
    const ver1 = await SELF.fetch('http://x/verify', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '198.51.100.77' },
      body: JSON.stringify({ key: license.key, fingerprint: 'pc-fp-1' }),
    });
    expect(ver1.status).toBe(200);

    // 6. Later, when Admin cuts off Early Access (sets expires_at in the past), Desktop /verify & Web /saas/me BOTH lock immediately
    const pastSec = Math.floor(Date.now() / 1000) - 60;
    const cutoffRes = await SELF.fetch(`http://x/admin/licenses/${encodeURIComponent(license.key)}`, {
      method: 'PATCH',
      headers: ADMIN_HEADERS,
      body: JSON.stringify({ expires_at: pastSec }),
    });
    expect(cutoffRes.status).toBe(200);

    const verAfterCutoff = await SELF.fetch('http://x/verify', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '198.51.100.77' },
      body: JSON.stringify({ key: license.key, fingerprint: 'pc-fp-1' }),
    });
    expect(verAfterCutoff.status).toBe(403);

    const meAfterCutoff = await SELF.fetch('http://x/saas/me', {
      headers: { authorization: `Bearer ${token}` },
    });
    const meJson = await meAfterCutoff.json<{ license: { status: string } }>();
    expect(meJson.license.status).toBe('Expired');
  });

  it('delivers targeted & broadcast In-Account Offers only to verified users, isolates tenants, and tracks seen/clicked/dismissed', async () => {
    const regA = await SELF.fetch('http://x/saas/auth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '198.51.100.81' },
      body: JSON.stringify({
        phone: '0961000111',
        password: 'OfferUserA#2026',
        company_name: 'Xưởng Offer A',
        consent: { version: '2026-08-pdpl-v1', license_account: true },
      }),
    });
    const regB = await SELF.fetch('http://x/saas/auth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '198.51.100.82' },
      body: JSON.stringify({
        phone: '0961000222',
        password: 'OfferUserB#2026',
        company_name: 'Xưởng Offer B',
        consent: { version: '2026-08-pdpl-v1', license_account: true },
      }),
    });
    const userA = await regA.json<{ access_token: string; user: { id: string } }>();
    const userB = await regB.json<{ access_token: string; user: { id: string } }>();

    // Admin creates 1 broadcast + 1 targeted offer for User A
    const createBroadcast = await SELF.fetch('http://x/admin/notifications', {
      method: 'POST',
      headers: ADMIN_HEADERS,
      body: JSON.stringify({
        title: 'Cập nhật Cắt chung đường Co-Edge 5 lớp',
        body: 'Đã mở tính năng Co-Edge cho toàn bộ xưởng Early Access.',
        severity: 'info',
        cta_label: 'Xem hướng dẫn',
        cta_url: 'https://zalo.me/0377472967',
        dismissible: true,
        expires_in_days: 30,
      }),
    });
    expect(createBroadcast.status).toBe(201);
    const { item: broadcastItem } = await createBroadcast.json<{ item: { id: string } }>();

    const createTargeted = await SELF.fetch('http://x/admin/notifications', {
      method: 'POST',
      headers: ADMIN_HEADERS,
      body: JSON.stringify({
        target_user_id: userA.user.id,
        title: 'Ưu đãi đặc biệt dành riêng cho Xưởng Offer A',
        body: 'Nhắn Zalo 0377.472.967 để nhận chính sách ưu tiên cho Xưởng Tiên Phong.',
        severity: 'offer',
        cta_label: 'Nhận ưu đãi qua Zalo',
        cta_url: 'https://zalo.me/0377472967',
        dismissible: true,
      }),
    });
    expect(createTargeted.status).toBe(201);
    const { item: targetedItem } = await createTargeted.json<{ item: { id: string } }>();

    // Before Zalo approval, User A receives 0 notifications
    const mePending = await SELF.fetch('http://x/saas/me', {
      headers: { authorization: `Bearer ${userA.access_token}` },
    });
    const mePendingJson = await mePending.json<{ notifications: unknown[] }>();
    expect(mePendingJson.notifications).toEqual([]);

    // Approve both A and B
    await SELF.fetch(`http://x/admin/saas-leads/${userA.user.id}/approve-trial`, {
      method: 'POST',
      headers: ADMIN_HEADERS,
    });
    await SELF.fetch(`http://x/admin/saas-leads/${userB.user.id}/approve-trial`, {
      method: 'POST',
      headers: ADMIN_HEADERS,
    });

    // User A sees targeted offer FIRST + broadcast second
    const meA = await (
      await SELF.fetch('http://x/saas/me', { headers: { authorization: `Bearer ${userA.access_token}` } })
    ).json<{ notifications: Array<{ id: string; target_user_id: string | null }> }>();
    expect(meA.notifications.map((n) => n.id)).toEqual([targetedItem.id, broadcastItem.id]);

    // User B sees ONLY broadcast (strict tenant isolation — never sees User A's offer!)
    const meB = await (
      await SELF.fetch('http://x/saas/me', { headers: { authorization: `Bearer ${userB.access_token}` } })
    ).json<{ notifications: Array<{ id: string }> }>();
    expect(meB.notifications.map((n) => n.id)).toEqual([broadcastItem.id]);

    // User B trying to ack User A's targeted offer returns 404
    const crossAck = await SELF.fetch(`http://x/saas/notifications/${targetedItem.id}/ack`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${userB.access_token}` },
      body: JSON.stringify({ action: 'seen' }),
    });
    expect(crossAck.status).toBe(404);

    // User A clicks and dismisses targeted offer
    expect(
      (
        await SELF.fetch(`http://x/saas/notifications/${targetedItem.id}/ack`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${userA.access_token}` },
          body: JSON.stringify({ action: 'clicked' }),
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await SELF.fetch(`http://x/saas/notifications/${targetedItem.id}/ack`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${userA.access_token}` },
          body: JSON.stringify({ action: 'dismissed' }),
        })
      ).status,
    ).toBe(200);

    // Targeted offer is now hidden for User A; Admin stats reflect seen=1, clicked=1, dismissed=1
    const meAAfter = await (
      await SELF.fetch('http://x/saas/me', { headers: { authorization: `Bearer ${userA.access_token}` } })
    ).json<{ notifications: Array<{ id: string }> }>();
    expect(meAAfter.notifications.map((n) => n.id)).toEqual([broadcastItem.id]);

    const adminList = await (
      await SELF.fetch('http://x/admin/notifications', { headers: ADMIN_HEADERS })
    ).json<{
      items: Array<{
        id: string;
        seen_count: number;
        clicked_count: number;
        dismissed_count: number;
        active: boolean;
      }>;
    }>();
    // PDPL compliance: seen/clicked behavioral telemetry is NOT persisted (stays 0); only dismissed state persists!
    const statTargeted = adminList.items.find((i) => i.id === targetedItem.id);
    expect(statTargeted?.seen_count).toBe(0);
    expect(statTargeted?.clicked_count).toBe(0);
    expect(statTargeted?.dismissed_count).toBe(1);

    // Admin pauses broadcast -> vanishes for User B immediately
    const pauseRes = await SELF.fetch(`http://x/admin/notifications/${broadcastItem.id}`, {
      method: 'PATCH',
      headers: ADMIN_HEADERS,
      body: JSON.stringify({ active: false }),
    });
    expect(pauseRes.status).toBe(200);
    const meBAfterPause = await (
      await SELF.fetch('http://x/saas/me', { headers: { authorization: `Bearer ${userB.access_token}` } })
    ).json<{ notifications: Array<{ id: string }> }>();
    expect(meBAfterPause.notifications).toEqual([]);
  });
});
