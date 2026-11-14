/// <reference types="@cloudflare/vitest-pool-workers/types" />

import { describe, it, expect, afterEach, vi } from 'vitest';
import { env } from 'cloudflare:test';
import type { D1Migration } from 'cloudflare:test';
import { getLicense, insertLicense, getMachine, addMachine, touchMachine, countMachines, revokeLicense, audit } from '../src/lib/db';

declare module 'vitest' {
  export interface ProvidedContext {
    d1Migrations: D1Migration[];
  }
}

declare global {
  namespace Cloudflare {
    interface Env {
      DB: D1Database;
    }
  }
}

const db = env.DB;

const seedLicense = async (overrides?: Partial<Parameters<typeof insertLicense>[1]>) => {
  const license = {
    key: 'K1',
    email: 'a@b',
    name: 'Alice',
    plan: 'subscription_1y',
    maxMachines: 1,
    issuedAt: 1,
    expiresAt: 9999999999,
    notes: 'seeded-note',
    ...overrides,
  };

  await insertLicense(db, license);
  return license;
};

afterEach(() => {
  vi.useRealTimers();
});

describe('db', () => {
  it('inserts & reads license', async () => {
    await seedLicense({ key: 'K-LICENSE-1' });

    const lic = await getLicense(db, 'K-LICENSE-1');

    expect(lic).toEqual({
      key: 'K-LICENSE-1',
      customer_email: 'a@b',
      customer_name: 'Alice',
      plan: 'subscription_1y',
      max_machines: 1,
      issued_at: 1,
      expires_at: 9999999999,
      revoked: 0,
      notes: 'seeded-note',
    });
  });

  it('binds a machine to a license', async () => {
    await seedLicense({ key: 'K-MACHINE-1', email: 'machine@b' });

    await addMachine(db, 'K-MACHINE-1', 'fp-xyz', 'windows', 'pc1');

    expect(await countMachines(db, 'K-MACHINE-1')).toBe(1);
    expect(await getMachine(db, 'K-MACHINE-1', 'fp-xyz')).toEqual({
      id: expect.any(Number),
      license_key: 'K-MACHINE-1',
      fingerprint: 'fp-xyz',
      activated_at: expect.any(Number),
      last_verified_at: expect.any(Number),
      os: 'windows',
      hostname: 'pc1',
    });
  });

  it('touches a machine verification timestamp', async () => {
    await seedLicense({ key: 'K2', email: 'touch@b' });

    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
    await addMachine(db, 'K2', 'fp-touch', 'linux', 'box1');

    vi.setSystemTime(new Date('2026-01-01T00:05:00Z'));
    await touchMachine(db, 'K2', 'fp-touch');

    expect(await getMachine(db, 'K2', 'fp-touch')).toEqual({
      id: expect.any(Number),
      license_key: 'K2',
      fingerprint: 'fp-touch',
      activated_at: 1767225600,
      last_verified_at: 1767225900,
      os: 'linux',
      hostname: 'box1',
    });
  });

  it('revokes a license', async () => {
    await seedLicense({ key: 'K-REVOKE', email: 'revoke@b' });

    await revokeLicense(db, 'K-REVOKE');

    expect(await getLicense(db, 'K-REVOKE')).toMatchObject({
      key: 'K-REVOKE',
      revoked: 1,
    });
  });

  it('writes audit log rows', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));

    await audit(db, 'activate', false, 'K-AUDIT', 'fp-audit', '127.0.0.1', 'not_found');

    const row = await db.prepare('SELECT * FROM audit_log WHERE license_key=?').bind('K-AUDIT').first();
    expect(row).toEqual({
      id: expect.any(Number),
      ts: 1767225600,
      event: 'activate',
      license_key: 'K-AUDIT',
      fingerprint: 'fp-audit',
      ip: '127.0.0.1',
      ok: 0,
      detail: 'not_found',
    });
  });
});
