/// <reference types="@cloudflare/vitest-pool-workers/types" />

import { describe, it, expect } from 'vitest';
import { env, SELF } from 'cloudflare:test';
import type { D1Migration } from 'cloudflare:test';
import { createBlobStore, D1BlobStore, R2BlobStore } from '../src/lib/blobStore';
import { signSaasToken } from '../src/lib/jwt';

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

async function gunzipBytes(gz: Uint8Array): Promise<Uint8Array> {
  const ds = new DecompressionStream('gzip');
  const writer = ds.writable.getWriter();
  await writer.write(gz.slice().buffer);
  await writer.close();
  const ab = await new Response(ds.readable).arrayBuffer();
  return new Uint8Array(ab);
}

const PDPL_CONSENT = { version: '2026-08-pdpl-v1', license_account: true };

async function seedLegacyWorkspaceDb(workspaceId: string, gzBytes: Uint8Array, revision = 1) {
  const store = new D1BlobStore(env.DB);
  const sha = await sha256Hex(gzBytes);
  await store.put(`workspaces/${workspaceId}/smart_cut_quote.db.gz`, gzBytes, {
    contentType: 'application/gzip',
    etag: sha,
  });
  await env.DB.prepare(
    `UPDATE saas_workspaces
     SET db_revision = ?, db_sha256 = ?, db_size_bytes = ?, storage_used_bytes = storage_used_bytes + ?
     WHERE id = ?`,
  )
    .bind(revision, sha, gzBytes.byteLength, gzBytes.byteLength, workspaceId)
    .run();
}

async function seedLegacyWorkspaceFile(
  workspaceId: string,
  fileBytes: Uint8Array,
  contentType = 'application/dxf',
): Promise<string> {
  const store = new D1BlobStore(env.DB);
  const sha = await sha256Hex(fileBytes);
  await store.put(`workspaces/${workspaceId}/files/${sha}`, fileBytes, {
    contentType,
    etag: sha,
  });
  await env.DB.prepare(
    `INSERT OR REPLACE INTO saas_workspace_files (workspace_id, sha256, size_bytes, content_type, created_at)
     VALUES (?, ?, ?, ?, ?)`,
  )
    .bind(workspaceId, sha, fileBytes.byteLength, contentType, Math.floor(Date.now() / 1000))
    .run();
  await env.DB.prepare(
    'UPDATE saas_workspaces SET storage_used_bytes = storage_used_bytes + ? WHERE id = ?',
  )
    .bind(fileBytes.byteLength, workspaceId)
    .run();
  return sha;
}

async function approveLeadTrial(userId: string) {
  const res = await SELF.fetch(
    `http://x/admin/saas-leads/${encodeURIComponent(userId)}/approve-trial`,
    {
      method: 'POST',
      headers: { 'x-admin-secret': env.ADMIN_SECRET },
    },
  );
  expect(res.status).toBe(200);
}

describe('Phase 2 SaaS Auth, Unified License, Tenant Isolation & Cloud Sync (/saas/*)', () => {
  it('registers workshop, auto-provisions trial after Zalo approval in unified licenses table, hashes password with PBKDF2, and enforces 5/hr IP rate limit', async () => {
    const ip = '203.0.113.10';
    const regRes = await SELF.fetch('http://x/saas/auth/register', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'cf-connecting-ip': ip,
        origin: 'https://baogianhanh.pages.dev',
      },
      body: JSON.stringify({
        email: 'XuongLaserA@Example.com',
        password: 'StrongPassword#2026',
        company_name: 'Xưởng Cơ Khí Laser Ánh Dương',
        phone: '0901234567',
        consent: PDPL_CONSENT,
      }),
    });

    expect(regRes.status).toBe(201);
    expect(regRes.headers.get('access-control-allow-origin')).toBe('https://baogianhanh.pages.dev');

    const regJson = await regRes.json<{
      access_token: string;
      user: { id: string; email: string; company_name: string; phone: string };
      license: { key: string; plan: string; status: string; days_left: number; revoked: boolean };
      verification: { status: string; zalo_verify_code: string; zalo_contact_phone: string };
      workspace: { id: string; db_revision: number; storage_quota_bytes: number };
    }>();

    expect(regJson.access_token).toMatch(/\./);
    expect(regJson.user.email).toBe('xuonglasera@example.com');
    expect(regJson.user.company_name).toBe('Xưởng Cơ Khí Laser Ánh Dương');
    expect(regJson.license.key).toMatch(/^SCQ-WEB-/);
    expect(regJson.license.plan).toBe('trial_pending');
    expect(regJson.license.status).toBe('PendingZalo');
    expect(regJson.license.days_left).toBe(0);
    expect(regJson.verification.status).toBe('pending_zalo');
    expect(regJson.verification.zalo_verify_code).toMatch(/^SC-[A-Z2-9]{4}$/);
    expect(regJson.workspace.db_revision).toBe(0);
    expect(regJson.workspace.storage_quota_bytes).toBe(524_288_000);

    // Admin approves Zalo verification -> unlocks full 30-day trial
    await approveLeadTrial(regJson.user.id);
    const meAfterApprove = await SELF.fetch('http://x/saas/me', {
      headers: { authorization: `Bearer ${regJson.access_token}` },
    });
    const meApproved = await meAfterApprove.json<{
      license: { plan: string; status: string; days_left: number };
      verification: { status: string };
    }>();
    expect(meApproved.license.plan).toBe('early_access');
    expect(meApproved.license.status).toBe('Active');
    expect(meApproved.license.days_left).toBeGreaterThanOrEqual(364);
    expect(meApproved.verification.status).toBe('verified');

    // Verify password stored in D1 uses pbkdf2_sha256$100000$...
    const dbUser = await env.DB.prepare('SELECT password_hash FROM saas_users WHERE id = ?')
      .bind(regJson.user.id)
      .first<{ password_hash: string }>();
    expect(dbUser?.password_hash).toMatch(/^pbkdf2_sha256\$100000\$/);
    expect(dbUser?.password_hash).not.toContain('StrongPassword#2026');

    // Verify unified visibility in /admin/licenses (used by license-admin-desktop)
    const adminRes = await SELF.fetch('http://x/admin/licenses', {
      headers: { 'x-admin-secret': env.ADMIN_SECRET },
    });
    expect(adminRes.status).toBe(200);
    const adminList = await adminRes.json<{
      items: Array<{ key: string; customer_email: string; customer_name: string; plan: string }>;
    }>();
    const foundInAdmin = adminList.items.find((i) => i.key === regJson.license.key);
    expect(foundInAdmin).toBeDefined();
    expect(foundInAdmin?.customer_email).toBe('xuonglasera@example.com');
    expect(foundInAdmin?.customer_name).toBe('Xưởng Cơ Khí Laser Ánh Dương');
    expect(foundInAdmin?.plan).toBe('early_access');

    // Case-insensitive duplicate email rejected with 409
    const dupRes = await SELF.fetch('http://x/saas/auth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': ip },
      body: JSON.stringify({
        email: 'XUONGLASERA@example.com',
        phone: '0901234599',
        password: 'AnotherPassword#1',
        company_name: 'Duplicate Co',
        consent: PDPL_CONSENT,
      }),
    });
    expect(dupRes.status).toBe(409);

    // Consume remaining 3 attempts for this IP (total 5 allowed/hr), 6th must return 429
    for (let i = 0; i < 3; i++) {
      const r = await SELF.fetch('http://x/saas/auth/register', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'cf-connecting-ip': ip },
        body: JSON.stringify({
          email: `extra-${i}@example.com`,
          phone: `090123450${i}`,
          password: 'ValidPassword#123',
          company_name: `Xưởng ${i}`,
          consent: PDPL_CONSENT,
        }),
      });
      expect(r.status).toBe(201);
    }

    const sixthRes = await SELF.fetch('http://x/saas/auth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': ip },
      body: JSON.stringify({
        email: 'sixth@example.com',
        phone: '0901234509',
        password: 'ValidPassword#123',
        company_name: 'Xưởng 6',
        consent: PDPL_CONSENT,
      }),
    });
    expect(sixthRes.status).toBe(429);
  });

  it('enforces login brute-force rate limit and invalidates old JWT immediately via token_version on password change', async () => {
    const regRes = await SELF.fetch('http://x/saas/auth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '198.51.100.21' },
      body: JSON.stringify({
        email: 'security-pw@example.com',
        phone: '0912000021',
        password: 'InitialPassword!99',
        company_name: 'Xưởng Bảo Mật',
        consent: PDPL_CONSENT,
      }),
    });
    expect(regRes.status).toBe(201);
    const { access_token: oldToken } = await regRes.json<{ access_token: string }>();

    // Change password with wrong current password -> 401
    const badChange = await SELF.fetch('http://x/saas/auth/change-password', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${oldToken}`,
      },
      body: JSON.stringify({
        current_password: 'WrongPassword!00',
        new_password: 'UpdatedPassword!2026',
      }),
    });
    expect(badChange.status).toBe(401);

    // Valid password change -> increments token_version and returns fresh token
    const okChange = await SELF.fetch('http://x/saas/auth/change-password', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${oldToken}`,
      },
      body: JSON.stringify({
        current_password: 'InitialPassword!99',
        new_password: 'UpdatedPassword!2026',
      }),
    });
    expect(okChange.status).toBe(200);
    const { access_token: newToken, token_version } = await okChange.json<{
      access_token: string;
      token_version: number;
    }>();
    expect(token_version).toBe(2);

    // Old token MUST immediately fail with 401 token_revoked
    const staleMe = await SELF.fetch('http://x/saas/me', {
      headers: { authorization: `Bearer ${oldToken}` },
    });
    expect(staleMe.status).toBe(401);

    // New token succeeds
    const freshMe = await SELF.fetch('http://x/saas/me', {
      headers: { authorization: `Bearer ${newToken}` },
    });
    expect(freshMe.status).toBe(200);

    // Brute-force wrong password 10 times across rotating IPs -> 11th attempt hits per-email 429
    for (let i = 0; i < 10; i++) {
      const failLogin = await SELF.fetch('http://x/saas/auth/login', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'cf-connecting-ip': `198.51.100.${50 + i}`,
        },
        body: JSON.stringify({
          email: 'security-pw@example.com',
          password: `GuessWrong#${i}`,
        }),
      });
      expect(failLogin.status).toBe(401);
    }

    const lockedOut = await SELF.fetch('http://x/saas/auth/login', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'cf-connecting-ip': '198.51.100.99',
      },
      body: JSON.stringify({
        email: 'security-pw@example.com',
        password: 'UpdatedPassword!2026',
      }),
    });
    expect(lockedOut.status).toBe(429);
  });

  it('prevents cross-context JWT confusion, tampered signatures, untrusted CORS origins, and cross-tenant data access', async () => {
    // Register Workshop A & Workshop B
    const regA = await SELF.fetch('http://x/saas/auth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '192.0.2.1' },
      body: JSON.stringify({
        email: 'tenant-a@example.com',
        phone: '0912000101',
        password: 'TenantAPassword!1',
        company_name: 'Tenant A Workshop',
        consent: PDPL_CONSENT,
      }),
    });
    const dataA = await regA.json<{ access_token: string; user: { id: string }; workspace: { id: string } }>();
    await approveLeadTrial(dataA.user.id);

    const regB = await SELF.fetch('http://x/saas/auth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '192.0.2.2' },
      body: JSON.stringify({
        email: 'tenant-b@example.com',
        phone: '0912000102',
        password: 'TenantBPassword!1',
        company_name: 'Tenant B Workshop',
        consent: PDPL_CONSENT,
      }),
    });
    const dataB = await regB.json<{
      access_token: string;
      user: { id: string };
      workspace: { id: string };
    }>();
    await approveLeadTrial(dataB.user.id);

    // Local-First P0: new PUT uploads are permanently disabled (410)
    const secretSqlite = new TextEncoder().encode('SQLite format 3\0SECRET_QUOTE_TENANT_A_ONLY');
    const gzA = await gzipBytes(secretSqlite);
    const putDbA = await SELF.fetch('http://x/saas/workspace/db', {
      method: 'PUT',
      headers: {
        authorization: `Bearer ${dataA.access_token}`,
        'content-type': 'application/gzip',
        'x-expected-revision': '0',
      },
      body: gzA.slice().buffer,
    });
    expect(putDbA.status).toBe(410);

    const secretCad = new TextEncoder().encode('0\nSECTION\n2\nENTITIES\n999\nTENANT_A_SECRET\n0\nEOF\n');
    const cadSha = await sha256Hex(secretCad);
    const putFileA = await SELF.fetch(`http://x/saas/workspace/files/${cadSha}`, {
      method: 'PUT',
      headers: {
        authorization: `Bearer ${dataA.access_token}`,
        'content-type': 'application/dxf',
      },
      body: secretCad.slice().buffer,
    });
    expect(putFileA.status).toBe(410);

    // Seed pre-migration legacy blobs for Tenant A to verify strict tenant isolation on GET recovery endpoints!
    await seedLegacyWorkspaceDb(dataA.workspace.id, gzA, 1);
    await seedLegacyWorkspaceFile(dataA.workspace.id, secretCad, 'application/dxf');

    // Attack 1: Workshop B attempts to read Workshop A's DB & CAD file (even passing ?workspace_id=A)
    const crossDb = await SELF.fetch(
      `http://x/saas/workspace/db?workspace_id=${encodeURIComponent(dataA.workspace.id)}`,
      {
        headers: {
          authorization: `Bearer ${dataB.access_token}`,
          'x-workspace-id': dataA.workspace.id,
        },
      },
    );
    expect(crossDb.status).toBe(404);

    const crossFile = await SELF.fetch(
      `http://x/saas/workspace/files/${cadSha}?workspace_id=${encodeURIComponent(dataA.workspace.id)}`,
      {
        headers: { authorization: `Bearer ${dataB.access_token}` },
      },
    );
    expect(crossFile.status).toBe(404);

    // Attack 2: Tamper JWT payload to swap wid = Tenant A while keeping Tenant B's signature
    const [h, , s] = dataB.access_token.split('.');
    const forgedPayload = btoa(
      JSON.stringify({
        kind: 'saas_access',
        sub: dataB.user.id,
        wid: dataA.workspace.id,
        ver: 1,
        iat: Math.floor(Date.now() / 1000),
        exp: Math.floor(Date.now() / 1000) + 3600,
      }),
    )
      .replace(/=/g, '')
      .replace(/\+/g, '-')
      .replace(/\//g, '_');
    const tamperedJwt = `${h}.${forgedPayload}.${s}`;
    const tamperedRes = await SELF.fetch('http://x/saas/workspace/db', {
      headers: { authorization: `Bearer ${tamperedJwt}` },
    });
    expect(tamperedRes.status).toBe(401);

    // Attack 3: Even if user_id=B + wid=A were somehow signed, DB ownership join (w.owner_user_id = u.id) rejects it!
    const mismatchedOwnerToken = await signSaasToken(
      {
        kind: 'saas_access',
        sub: dataB.user.id,
        wid: dataA.workspace.id,
        ver: 1,
        iat: Math.floor(Date.now() / 1000),
        exp: Math.floor(Date.now() / 1000) + 3600,
      },
      env.ED25519_PRIVATE_KEY,
    );
    const mismatchedRes = await SELF.fetch('http://x/saas/workspace/db', {
      headers: { authorization: `Bearer ${mismatchedOwnerToken}` },
    });
    expect(mismatchedRes.status).toBe(401);

    // Attack 4: Real server-signed Desktop Lease JWT used against /saas/me -> rejected (401)
    await env.DB.prepare(
      `INSERT INTO licenses (key,customer_email,plan,max_machines,issued_at,expires_at)
       VALUES ('SCQ-DESK-0001','desk@example.com','subscription_1y',1,1,9999999999)`,
    ).run();
    const actRes = await SELF.fetch('http://x/activate', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ key: 'SCQ-DESK-0001', fingerprint: 'fp-desk-1' }),
    });
    const { lease: desktopLease } = await actRes.json<{ lease: string }>();
    const confusionRes = await SELF.fetch('http://x/saas/me', {
      headers: { authorization: `Bearer ${desktopLease}` },
    });
    expect(confusionRes.status).toBe(401);

    // Attack 5: Untrusted browser Origin & lookalike Pages domains blocked with 403, while smartcut-app.pages.dev + preview alias allowed
    for (const untrustedOrigin of [
      'https://evil-phishing.example.com',
      'https://evil-smartcut-app.pages.dev',
      'https://smartcut-app.pages.dev.evil.com',
    ]) {
      const evilCors = await SELF.fetch('http://x/saas/me', {
        headers: {
          authorization: `Bearer ${dataA.access_token}`,
          origin: untrustedOrigin,
        },
      });
      expect(evilCors.status).toBe(403);
      expect(evilCors.headers.get('access-control-allow-origin')).toBeNull();
    }

    for (const trustedOrigin of [
      'https://smartcut-app.pages.dev',
      'https://main.smartcut-app.pages.dev',
      'https://baogianhanh.pages.dev',
    ]) {
      const okCors = await SELF.fetch('http://x/saas/me', {
        headers: {
          authorization: `Bearer ${dataA.access_token}`,
          origin: trustedOrigin,
        },
      });
      expect(okCors.status).toBe(200);
      expect(okCors.headers.get('access-control-allow-origin')).toBe(trustedOrigin);
    }
  });

  it('rejects cloud PUT uploads with 410 Local-First while serving multi-chunk D1BlobStore legacy downloads for one-time migration', async () => {
    const reg = await SELF.fetch('http://x/saas/auth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '192.0.2.55' },
      body: JSON.stringify({
        email: 'sync-conflict@example.com',
        phone: '0912000155',
        password: 'SyncPassword!2026',
        company_name: 'Xưởng Đồng Bộ',
        consent: PDPL_CONSENT,
      }),
    });
    const { access_token: token, user, workspace } = await reg.json<{
      access_token: string;
      user: { id: string };
      workspace: { id: string };
    }>();
    await approveLeadTrial(user.id);

    // PUT /saas/workspace/db & PUT /saas/workspace/files/:sha return 410 cloud_sync_local_first_migrated
    const v1Plain = new TextEncoder().encode('SQLite format 3\0REVISION_ONE_SNAPSHOT');
    const v1Gz = await gzipBytes(v1Plain);
    const putRev1 = await SELF.fetch('http://x/saas/workspace/db', {
      method: 'PUT',
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/gzip',
        'x-expected-revision': '0',
      },
      body: v1Gz.slice().buffer,
    });
    expect(putRev1.status).toBe(410);
    expect((await putRev1.json<{ error: string }>()).error).toBe('cloud_sync_local_first_migrated');

    // Seed pre-migration DB snapshot + multi-chunk (> 1.25 MB = 3 chunks in D1BlobStore) CAD file
    await seedLegacyWorkspaceDb(workspace.id, v1Gz, 1);

    const getRev1 = await SELF.fetch('http://x/saas/workspace/db', {
      headers: { authorization: `Bearer ${token}` },
    });
    expect(getRev1.status).toBe(200);
    expect(getRev1.headers.get('x-db-revision')).toBe('1');
    const downloadedPlain = await gunzipBytes(new Uint8Array(await getRev1.arrayBuffer()));
    expect(new TextDecoder().decode(downloadedPlain)).toBe(
      'SQLite format 3\0REVISION_ONE_SNAPSHOT',
    );

    const largeCad = new Uint8Array(1_300_000);
    for (let i = 0; i < largeCad.byteLength; i++) {
      largeCad[i] = (i * 31 + 17) & 0xff;
    }
    const largeSha = await seedLegacyWorkspaceFile(workspace.id, largeCad, 'application/acad');

    const putLargeBlocked = await SELF.fetch(`http://x/saas/workspace/files/${largeSha}`, {
      method: 'PUT',
      headers: { authorization: `Bearer ${token}` },
      body: largeCad.slice().buffer,
    });
    expect(putLargeBlocked.status).toBe(410);

    // Download multi-chunk legacy CAD file and verify exact SHA-256
    const dlLarge = await SELF.fetch(`http://x/saas/workspace/files/${largeSha}`, {
      headers: { authorization: `Bearer ${token}` },
    });
    expect(dlLarge.status).toBe(200);
    const dlBytes = new Uint8Array(await dlLarge.arrayBuffer());
    expect(dlBytes.byteLength).toBe(largeCad.byteLength);
    expect(await sha256Hex(dlBytes)).toBe(largeSha);
  });

  it('supports unified Admin upgrade, license linking (/saas/license/link), and Expired/Revoked read-only recovery', async () => {
    const reg = await SELF.fetch('http://x/saas/auth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '192.0.2.88' },
      body: JSON.stringify({
        email: 'lifecycle@example.com',
        phone: '0912000188',
        password: 'LifecyclePassword!1',
        company_name: 'Xưởng Vòng Đời',
        consent: PDPL_CONSENT,
      }),
    });
    const { access_token: token, user: lifecycleUser, license, workspace } = await reg.json<{
      access_token: string;
      user: { id: string };
      license: { key: string };
      workspace: { id: string };
    }>();
    await approveLeadTrial(lifecycleUser.id);

    // Seed legacy DB snapshot before revoke to verify read-only recovery still works
    const snapGz = await gzipBytes(new TextEncoder().encode('SQLite format 3\0SAVED_BEFORE_EXPIRY'));
    await seedLegacyWorkspaceDb(workspace.id, snapGz, 1);

    // Admin revokes license -> user can STILL login & GET /saas/workspace/db, while PUT is gone (410)
    const revRes = await SELF.fetch(
      `http://x/admin/licenses/${encodeURIComponent(license.key)}/revoke`,
      {
        method: 'POST',
        headers: { 'x-admin-secret': env.ADMIN_SECRET },
      },
    );
    expect(revRes.status).toBe(200);

    const loginWhileRevoked = await SELF.fetch('http://x/saas/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '192.0.2.88' },
      body: JSON.stringify({
        email: 'lifecycle@example.com',
        password: 'LifecyclePassword!1',
      }),
    });
    expect(loginWhileRevoked.status).toBe(200);
    const revokedMe = await loginWhileRevoked.json<{ license: { status: string } }>();
    expect(revokedMe.license.status).toBe('Revoked');

    const getDbWhileRevoked = await SELF.fetch('http://x/saas/workspace/db', {
      headers: { authorization: `Bearer ${token}` },
    });
    expect(getDbWhileRevoked.status).toBe(200);

    const putDbWhileRevoked = await SELF.fetch('http://x/saas/workspace/db', {
      method: 'PUT',
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/gzip',
        'x-expected-revision': '1',
      },
      body: snapGz.slice().buffer,
    });
    expect(putDbWhileRevoked.status).toBe(410);

    // Admin upgrades the existing license directly (un-revoke + subscription_1y) -> instant Active!
    const upgradeRes = await SELF.fetch(
      `http://x/admin/licenses/${encodeURIComponent(license.key)}`,
      {
        method: 'PATCH',
        headers: {
          'content-type': 'application/json',
          'x-admin-secret': env.ADMIN_SECRET,
        },
        body: JSON.stringify({
          plan: 'subscription_1y',
          days: 365,
          revoked: false,
        }),
      },
    );
    expect(upgradeRes.status).toBe(200);

    const meAfterUpgrade = await SELF.fetch('http://x/saas/me', {
      headers: { authorization: `Bearer ${token}` },
    });
    const meJson = await meAfterUpgrade.json<{ license: { status: string; plan: string } }>();
    expect(meJson.license.status).toBe('Active');
    expect(meJson.license.plan).toBe('subscription_1y');

    // Customer links a pre-purchased license key via POST /saas/license/link
    const createPrepaid = await SELF.fetch('http://x/admin/licenses', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-admin-secret': env.ADMIN_SECRET,
      },
      body: JSON.stringify({
        email: 'prepaid@example.com',
        name: 'Prepaid Pro Key',
        plan: 'workshop_pro_1y',
        days: 365,
        max_machines: 1,
      }),
    });
    const { key: prepaidKey } = await createPrepaid.json<{ key: string }>();

    const linkRes = await SELF.fetch('http://x/saas/license/link', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ license_key: prepaidKey.toLowerCase() }),
    });
    expect(linkRes.status).toBe(200);
    const linkedJson = await linkRes.json<{ license: { key: string; plan: string; status: string } }>();
    expect(linkedJson.license.key).toBe(prepaidKey);
    expect(linkedJson.license.plan).toBe('workshop_pro_1y');
    expect(linkedJson.license.status).toBe('Active');

    // Second workshop attempting to link the same 1-seat prepaid key is rejected with 409
    const reg2 = await SELF.fetch('http://x/saas/auth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '192.0.2.89' },
      body: JSON.stringify({
        email: 'hijacker@example.com',
        phone: '0912000189',
        password: 'HijackPassword!1',
        company_name: 'Hijack Co',
        consent: PDPL_CONSENT,
      }),
    });
    const { access_token: token2 } = await reg2.json<{ access_token: string }>();
    const hijackLink = await SELF.fetch('http://x/saas/license/link', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${token2}`,
      },
      body: JSON.stringify({ license_key: prepaidKey }),
    });
    expect(hijackLink.status).toBe(409);
  });

  it('prevents trial key linking abuse, concurrent license link TOCTOU, and concurrent file/DB quota drift', async () => {
    // 1. Register Workshop 1 & Workshop 2 (each gets a trial key)
    const reg1 = await SELF.fetch('http://x/saas/auth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '198.51.100.201' },
      body: JSON.stringify({
        email: 'race-ws1@example.com',
        phone: '0912000201',
        password: 'PasswordRace#1',
        company_name: 'Race WS 1',
        consent: PDPL_CONSENT,
      }),
    });
    const ws1 = await reg1.json<{
      access_token: string;
      user: { id: string };
      license: { key: string };
      workspace: { id: string };
    }>();
    await approveLeadTrial(ws1.user.id);

    const reg2 = await SELF.fetch('http://x/saas/auth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '198.51.100.202' },
      body: JSON.stringify({
        email: 'race-ws2@example.com',
        phone: '0912000202',
        password: 'PasswordRace#2',
        company_name: 'Race WS 2',
        consent: PDPL_CONSENT,
      }),
    });
    const ws2 = await reg2.json<{
      access_token: string;
      user: { id: string };
      license: { key: string };
    }>();
    await approveLeadTrial(ws2.user.id);

    // Admin creates a standalone trial key -> Expired Workshop 1 MUST NOT be able to link a trial key to get free extensions!
    const createTrial = await SELF.fetch('http://x/admin/licenses', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-admin-secret': env.ADMIN_SECRET },
      body: JSON.stringify({
        email: 'promo@example.com',
        name: 'Promo Trial',
        plan: 'trial_30d',
        days: 30,
        max_machines: 5,
      }),
    });
    const { key: extraTrialKey } = await createTrial.json<{ key: string }>();

    const linkTrialAttempt = await SELF.fetch('http://x/saas/license/link', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${ws1.access_token}`,
      },
      body: JSON.stringify({ license_key: extraTrialKey }),
    });
    expect(linkTrialAttempt.status).toBe(403);

    // 1b. Approved Early Access key (SCQ-WEB-... + early_access) IS allowed on Desktop (max_machines=1, 30-day lease),
    // while a 2nd machine on the same phone is strictly blocked (409 max machines reached) and unapproved trial_pending is blocked (403)!
    const desktopEarlyRes1 = await SELF.fetch('http://x/activate', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '198.51.100.205' },
      body: JSON.stringify({
        key: ws2.license.key,
        fingerprint: 'fp-early-desktop-pc-1',
        os: 'windows',
        hostname: 'cnc-pc-1',
      }),
    });
    expect(desktopEarlyRes1.status).toBe(200);
    const desktopEarlyJson = await desktopEarlyRes1.json<{ expires_at: number; server_time: number }>();
    expect(desktopEarlyJson.expires_at - desktopEarlyJson.server_time).toBe(30 * 86400);

    const desktopEarlyRes2 = await SELF.fetch('http://x/activate', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '198.51.100.205' },
      body: JSON.stringify({
        key: ws2.license.key,
        fingerprint: 'fp-early-desktop-pc-2',
        os: 'windows',
        hostname: 'cnc-pc-2',
      }),
    });
    expect(desktopEarlyRes2.status).toBe(409);

    const upgradeWs2Res = await SELF.fetch(
      `http://x/admin/licenses/${encodeURIComponent(ws2.license.key)}`,
      {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', 'x-admin-secret': env.ADMIN_SECRET },
        body: JSON.stringify({ plan: 'subscription_1y', days: 365, max_machines: 2 }),
      },
    );
    expect(upgradeWs2Res.status).toBe(200);

    const desktopPaidActivateRes = await SELF.fetch('http://x/activate', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '198.51.100.205' },
      body: JSON.stringify({
        key: ws2.license.key,
        fingerprint: 'fp-expired-desktop-pc',
        os: 'windows',
        hostname: 'cnc-pc',
      }),
    });
    expect(desktopPaidActivateRes.status).toBe(200);

    // 2. Concurrent link of a 1-seat paid key by WS1 & WS2: at most ONE may succeed (200), the other MUST get 409!
    const createPaid1Seat = await SELF.fetch('http://x/admin/licenses', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-admin-secret': env.ADMIN_SECRET },
      body: JSON.stringify({
        email: 'paid-1seat@example.com',
        name: 'Paid 1 Seat',
        plan: 'subscription_1y',
        days: 365,
        max_machines: 1,
      }),
    });
    const { key: paid1SeatKey } = await createPaid1Seat.json<{ key: string }>();

    const [linkA, linkB] = await Promise.all([
      SELF.fetch('http://x/saas/license/link', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${ws1.access_token}`,
        },
        body: JSON.stringify({ license_key: paid1SeatKey }),
      }),
      SELF.fetch('http://x/saas/license/link', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${ws2.access_token}`,
        },
        body: JSON.stringify({ license_key: paid1SeatKey }),
      }),
    ]);
    const statuses = [linkA.status, linkB.status].sort();
    expect(statuses).toEqual([200, 409]);

    // 3. Local-First P0: workspace file & DB PUT endpoints reject writes with 410 and never grow server storage
    const dupFile = new Uint8Array(4096).fill(0x2a);
    const dupSha = await sha256Hex(dupFile);
    const putFileBlocked = await SELF.fetch(`http://x/saas/workspace/files/${dupSha}`, {
      method: 'PUT',
      headers: { authorization: `Bearer ${ws1.access_token}` },
      body: dupFile.slice().buffer,
    });
    expect(putFileBlocked.status).toBe(410);

    const dbGz = await gzipBytes(new TextEncoder().encode('SQLite format 3\0LOCAL_FIRST_ONLY'));
    const putDbRes = await SELF.fetch('http://x/saas/workspace/db', {
      method: 'PUT',
      headers: {
        authorization: `Bearer ${ws1.access_token}`,
        'content-type': 'application/gzip',
        'x-expected-revision': '0',
      },
      body: dbGz.slice().buffer,
    });
    expect(putDbRes.status).toBe(410);

    const wsRowAfterDb = await env.DB.prepare(
      'SELECT storage_used_bytes, db_size_bytes FROM saas_workspaces WHERE id = ?',
    )
      .bind(ws1.workspace.id)
      .first<{ storage_used_bytes: number; db_size_bytes: number }>();
    expect(wsRowAfterDb?.db_size_bytes).toBe(0);
    expect(wsRowAfterDb?.storage_used_bytes).toBe(0);
  });

  it('verifies R2BlobStore adapter put/head/get/delete contract', async () => {
    const storeMap = new Map<
      string,
      { bytes: Uint8Array; contentType: string; sha256?: string }
    >();
    const mockBucket = {
      async put(
        key: string,
        value: ArrayBuffer,
        opts?: { httpMetadata?: { contentType?: string }; customMetadata?: { sha256?: string } },
      ) {
        storeMap.set(key, {
          bytes: new Uint8Array(value),
          contentType: opts?.httpMetadata?.contentType || 'application/octet-stream',
          sha256: opts?.customMetadata?.sha256,
        });
      },
      async get(key: string) {
        const entry = storeMap.get(key);
        if (!entry) return null;
        return {
          body: new Response(entry.bytes.slice().buffer).body!,
          size: entry.bytes.byteLength,
          etag: entry.sha256 || 'etag',
          httpMetadata: { contentType: entry.contentType },
          customMetadata: entry.sha256 ? { sha256: entry.sha256 } : undefined,
        };
      },
      async head(key: string) {
        const entry = storeMap.get(key);
        if (!entry) return null;
        return {
          size: entry.bytes.byteLength,
          etag: entry.sha256 || 'etag',
          httpMetadata: { contentType: entry.contentType },
          customMetadata: entry.sha256 ? { sha256: entry.sha256 } : undefined,
        };
      },
      async delete(key: string) {
        storeMap.delete(key);
      },
    } as unknown as R2Bucket;

    const r2Store = new R2BlobStore(mockBucket);
    const sample = new Uint8Array([1, 2, 3, 4, 5]);
    await r2Store.put('workspaces/w1/files/hash1', sample, {
      contentType: 'application/dxf',
      etag: 'hash1',
    });

    const head = await r2Store.head('workspaces/w1/files/hash1');
    expect(head).toEqual({ size: 5, contentType: 'application/dxf', etag: 'hash1' });

    const got = await r2Store.get('workspaces/w1/files/hash1');
    expect(got).not.toBeNull();
    expect(Array.from(new Uint8Array(await new Response(got!.body).arrayBuffer()))).toEqual([
      1, 2, 3, 4, 5,
    ]);

    await r2Store.delete('workspaces/w1/files/hash1');
    expect(await r2Store.head('workspaces/w1/files/hash1')).toBeNull();

    // Zero-downtime D1BlobStore -> R2BlobStore upgrade via createBlobStore(env) (TieredBlobStore):
    // 1) Pre-existing workshop stored snapshot & CAD blob in D1BlobStore before R2 was enabled
    const d1OnlyStore = createBlobStore({ DB: env.DB });
    const legacyDbKey = 'workspaces/ws-upgrade-1/smart_cut_quote.db.gz';
    const legacyCadKey = 'workspaces/ws-upgrade-1/files/aaaa1111';
    const legacyDbBytes = new Uint8Array(600 * 1024); // > 512 KB -> 2 D1 chunks
    legacyDbBytes.fill(0x5a);
    const legacyCadBytes = new TextEncoder().encode('0\nSECTION\n2\nENTITIES\n0\nEOF\n');

    await d1OnlyStore.put(legacyDbKey, legacyDbBytes, {
      contentType: 'application/gzip',
      etag: 'legacy-sha-rev1',
    });
    await d1OnlyStore.put(legacyCadKey, legacyCadBytes, {
      contentType: 'application/dxf',
      etag: 'aaaa1111',
    });

    const chunksBefore = await env.DB.prepare(
      'SELECT COUNT(*) AS cnt FROM saas_blob_chunks WHERE blob_key = ?',
    )
      .bind(legacyDbKey)
      .first<{ cnt: number }>();
    expect(chunksBefore?.cnt).toBe(2);

    // 2) Operator enables WORKSPACE_BUCKET (R2) -> existing D1 blobs remain 100% readable without 404!
    const tieredStore = createBlobStore({ DB: env.DB, WORKSPACE_BUCKET: mockBucket });
    const fallbackHead = await tieredStore.head(legacyDbKey);
    expect(fallbackHead).toEqual({
      size: legacyDbBytes.byteLength,
      contentType: 'application/gzip',
      etag: 'legacy-sha-rev1',
    });

    const fallbackDbObj = await tieredStore.get(legacyDbKey);
    expect(fallbackDbObj).not.toBeNull();
    const readBackDb = new Uint8Array(await new Response(fallbackDbObj!.body).arrayBuffer());
    expect(readBackDb.byteLength).toBe(legacyDbBytes.byteLength);
    expect(readBackDb[0]).toBe(0x5a);

    const fallbackCadObj = await tieredStore.get(legacyCadKey);
    expect(fallbackCadObj).not.toBeNull();
    expect(new TextDecoder().decode(await new Response(fallbackCadObj!.body).arrayBuffer())).toContain(
      'ENTITIES',
    );

    // 3) Next put() writes to R2 and automatically cleans up superseded D1 fallback chunks
    const nextDbBytes = new Uint8Array([0x1f, 0x8b, 0x08, 0x00, 0xaa, 0xbb]);
    await tieredStore.put(legacyDbKey, nextDbBytes, {
      contentType: 'application/gzip',
      etag: 'r2-sha-rev2',
    });
    expect(storeMap.has(legacyDbKey)).toBe(true);

    const chunksAfterOverwrite = await env.DB.prepare(
      'SELECT COUNT(*) AS cnt FROM saas_blob_chunks WHERE blob_key = ?',
    )
      .bind(legacyDbKey)
      .first<{ cnt: number }>();
    expect(chunksAfterOverwrite?.cnt).toBe(0);

    const fromR2 = await tieredStore.get(legacyDbKey);
    expect(fromR2?.etag).toBe('r2-sha-rev2');
    expect(Array.from(new Uint8Array(await new Response(fromR2!.body).arrayBuffer()))).toEqual(
      Array.from(nextDbBytes),
    );
  });
});
