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
      RATELIMIT: KVNamespace;
      ED25519_PRIVATE_KEY: string;
      LEASE_SECONDS?: string;
    }
  }
}

describe('POST /verify', () => {
  it('reissues lease for bound machine', async () => {
    await env.DB.prepare(
      `INSERT INTO licenses (key,customer_email,plan,max_machines,issued_at,expires_at)
       VALUES ('V-1','x@y','subscription_1y',1,1,9999999999)`,
    ).run();
    await env.DB.prepare(
      `INSERT INTO machines (license_key,fingerprint,activated_at) VALUES ('V-1','fp',1)`,
    ).run();

    const res = await SELF.fetch('http://x/verify', {
      method: 'POST',
      body: JSON.stringify({ key: 'V-1', fingerprint: 'fp' }),
      headers: { 'content-type': 'application/json' },
    });

    expect(res.status).toBe(200);
    expect((await res.json<{ lease: string }>()).lease).toBeTruthy();
  });

  it('uses configured short lease period and returns server time', async () => {
    await env.DB.prepare(
      `INSERT INTO licenses (key,customer_email,plan,max_machines,issued_at,expires_at)
       VALUES ('V-LEASE','x@y','subscription_1y',1,1,9999999999)`,
    ).run();
    await env.DB.prepare(
      `INSERT INTO machines (license_key,fingerprint,activated_at) VALUES ('V-LEASE','fp-lease',1)`,
    ).run();

    const res = await SELF.fetch('http://x/verify', {
      method: 'POST',
      body: JSON.stringify({ key: 'V-LEASE', fingerprint: 'fp-lease' }),
      headers: { 'content-type': 'application/json' },
    });

    expect(res.status).toBe(200);
    const j = await res.json<{ expires_at: number; server_time: number }>();
    expect(j.server_time).toBeGreaterThan(0);
    expect(j.expires_at - j.server_time).toBeLessThanOrEqual(300);
    expect(j.expires_at - j.server_time).toBeGreaterThan(0);
  });

  it('rejects unbound fingerprint', async () => {
    await env.DB.prepare(
      `INSERT INTO licenses (key,customer_email,plan,max_machines,issued_at,expires_at)
       VALUES ('V-UNBOUND','x@y','subscription_1y',1,1,9999999999)`,
    ).run();
    await env.DB.prepare(
      `INSERT INTO machines (license_key,fingerprint,activated_at) VALUES ('V-UNBOUND','fp',1)`,
    ).run();

    const res = await SELF.fetch('http://x/verify', {
      method: 'POST',
      body: JSON.stringify({ key: 'V-UNBOUND', fingerprint: 'other' }),
      headers: { 'content-type': 'application/json' },
    });

    expect(res.status).toBe(403);
  });
});
