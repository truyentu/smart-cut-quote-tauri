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
      ADMIN_SECRET: string;
    }
  }
}

const H = { 'content-type': 'application/json', 'x-admin-secret': env.ADMIN_SECRET };

describe('admin', () => {
  it('creates a license', async () => {
    const res = await SELF.fetch('http://x/admin/licenses', {
      method: 'POST',
      headers: H,
      body: JSON.stringify({ email: 'c@d', plan: 'subscription_1y', days: 365, max_machines: 1 }),
    });

    expect(res.status).toBe(200);
    const j = await res.json<{ key: string }>();
    expect(j.key).toMatch(/^SCQ-/);
  });

  it('rejects missing secret', async () => {
    const res = await SELF.fetch('http://x/admin/licenses', { method: 'POST' });

    expect(res.status).toBe(401);
  });

  it('revokes a license', async () => {
    await env.DB.prepare(
      `INSERT INTO licenses (key,customer_email,plan,max_machines,issued_at,expires_at)
       VALUES ('R-1','e','p',1,1,9999999999)`,
    ).run();

    const res = await SELF.fetch('http://x/admin/licenses/R-1/revoke', { method: 'POST', headers: H });

    expect(res.status).toBe(200);
  });

  it('rejects invalid days or max_machines and returns security headers', async () => {
    const res = await SELF.fetch('http://x/admin/licenses', {
      method: 'POST',
      headers: H,
      body: JSON.stringify({ email: 'c@d', plan: 'subscription_1y', days: -5, max_machines: 1 }),
    });
    expect(res.status).toBe(400);
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('cache-control')).toBe('no-store');
  });
});
