/// <reference types="@cloudflare/vitest-pool-workers/types" />

import { describe, it, expect } from 'vitest';
import { env, SELF } from 'cloudflare:test';
import type { D1Migration } from 'cloudflare:test';

declare module 'vitest' {
  export interface ProvidedContext {
    d1Migrations: D1Migration[];
  }
}

declare global {
  namespace Cloudflare {
    interface Env {
      DB: D1Database;
      ED25519_PRIVATE_KEY: string;
      LEASE_SECONDS?: string;
    }
  }
}

describe('POST /activate', () => {
  it('activates fresh license + binds machine + returns lease', async () => {
    await env.DB.prepare(
      `INSERT INTO licenses (key,customer_email,plan,max_machines,issued_at,expires_at)
       VALUES ('K-OK','x@y','subscription_1y',1,1,9999999999)`,
    ).run();

    const res = await SELF.fetch('http://x/activate', {
      method: 'POST',
      body: JSON.stringify({ key: 'K-OK', fingerprint: 'fp1', os: 'windows', hostname: 'pc' }),
      headers: { 'content-type': 'application/json' },
    });

    expect(res.status).toBe(200);
    const j = await res.json<{ lease: string }>();
    expect(j.lease).toMatch(/\./);
  });

  it('uses configured short lease period and returns server time', async () => {
    await env.DB.prepare(
      `INSERT INTO licenses (key,customer_email,plan,max_machines,issued_at,expires_at)
       VALUES ('K-LEASE','x@y','subscription_1y',1,1,9999999999)`,
    ).run();

    const res = await SELF.fetch('http://x/activate', {
      method: 'POST',
      body: JSON.stringify({ key: 'K-LEASE', fingerprint: 'fp-lease', os: 'windows', hostname: 'pc' }),
      headers: { 'content-type': 'application/json' },
    });

    expect(res.status).toBe(200);
    const j = await res.json<{ expires_at: number; server_time: number }>();
    expect(j.server_time).toBeGreaterThan(0);
    expect(j.expires_at - j.server_time).toBeLessThanOrEqual(300);
    expect(j.expires_at - j.server_time).toBeGreaterThan(0);
  });

  it('rejects unknown key', async () => {
    const res = await SELF.fetch('http://x/activate', {
      method: 'POST',
      body: JSON.stringify({ key: 'NOPE', fingerprint: 'fp' }),
      headers: { 'content-type': 'application/json' },
    });

    expect(res.status).toBe(404);
  });

  it('rejects when max_machines exceeded', async () => {
    await env.DB.prepare(
      `INSERT INTO licenses (key,customer_email,plan,max_machines,issued_at,expires_at)
       VALUES ('K-1','x@y','subscription_1y',1,1,9999999999)`,
    ).run();
    await env.DB.prepare(
      `INSERT INTO machines (license_key,fingerprint,activated_at) VALUES ('K-1','fpA',1)`,
    ).run();

    const res = await SELF.fetch('http://x/activate', {
      method: 'POST',
      body: JSON.stringify({ key: 'K-1', fingerprint: 'fpB' }),
      headers: { 'content-type': 'application/json' },
    });

    expect(res.status).toBe(409);
  });
});
