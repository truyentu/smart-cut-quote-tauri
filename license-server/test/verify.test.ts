/// <reference types="@cloudflare/vitest-pool-workers/types" />

import { describe, it, expect } from 'vitest';
import { env, SELF } from 'cloudflare:test';
import type { D1Migration } from 'cloudflare:test';
import { signLease, verifyLease, derivePublicKeyB64FromPriv } from '../src/lib/jwt';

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

  it('migrates legacy 4-field fingerprint to 5-field MachineGuid fingerprint only when presented with a valid server-signed previous_lease (HIGH-06)', async () => {
    await env.DB.prepare(
      `INSERT INTO licenses (key,customer_email,plan,max_machines,issued_at,expires_at)
       VALUES ('V-MIGRATE','x@y','yearly',1,1,9999999999)`,
    ).run();

    // Step 1: Activate under legacy fingerprint (1/1 machine slots used)
    const actRes = await SELF.fetch('http://x/activate', {
      method: 'POST',
      body: JSON.stringify({
        key: 'V-MIGRATE',
        fingerprint: 'scq-legacy-4field',
        os: 'windows',
        hostname: 'cnc-shop',
      }),
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '10.77.0.1' },
    });
    expect(actRes.status).toBe(200);
    const { lease: legacyLease } = await actRes.json<{ lease: string }>();

    // Forged previous_lease MUST be rejected with 403
    const forgedRes = await SELF.fetch('http://x/verify', {
      method: 'POST',
      body: JSON.stringify({
        key: 'V-MIGRATE',
        fingerprint: 'scq-guid-5field',
        previous_lease: `${legacyLease}tampered`,
      }),
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '10.77.0.2' },
    });
    expect(forgedRes.status).toBe(403);

    // Valid server-signed previous_lease migrates slot in-place to scq-guid-5field
    const migRes = await SELF.fetch('http://x/verify', {
      method: 'POST',
      body: JSON.stringify({
        key: 'V-MIGRATE',
        fingerprint: 'scq-guid-5field',
        previous_lease: legacyLease,
      }),
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '10.77.0.3' },
    });
    expect(migRes.status).toBe(200);

    // Total machine count remains 1 (no extra slot minted!)
    const row = await env.DB.prepare('SELECT COUNT(*) AS c FROM machines WHERE license_key = ?')
      .bind('V-MIGRATE')
      .first<{ c: number }>();
    expect(row?.c).toBe(1);

    // Replaying the consumed previous_lease from a 3rd attacker machine MUST fail (403)
    const replayRes = await SELF.fetch('http://x/verify', {
      method: 'POST',
      body: JSON.stringify({
        key: 'V-MIGRATE',
        fingerprint: 'scq-attacker-3rd',
        previous_lease: legacyLease,
      }),
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '10.77.0.4' },
    });
    expect(replayRes.status).toBe(403);
  });

  it('migrates legacy 4-field fingerprint even when the short-lived previous_lease has already expired (exp < serverTime)', async () => {
    await env.DB.prepare(
      `INSERT INTO licenses (key,customer_email,plan,max_machines,issued_at,expires_at)
       VALUES ('V-MIG-EXP','x@y','yearly',1,1,9999999999)`,
    ).run();
    await env.DB.prepare(
      `INSERT INTO machines (license_key,fingerprint,activated_at) VALUES ('V-MIG-EXP','scq-legacy-expired',100)`,
    ).run();

    //Genuine historical server-signed lease whose 7-day window expired in the past (exp: 800 < serverTime)
    const expiredPreviousLease = await signLease(
      {
        sub: 'V-MIG-EXP',
        fp: 'scq-legacy-expired',
        iat: 100,
        exp: 800,
        plan: 'yearly',
      },
      env.ED25519_PRIVATE_KEY,
    );

    const migRes = await SELF.fetch('http://x/verify', {
      method: 'POST',
      body: JSON.stringify({
        key: 'V-MIG-EXP',
        fingerprint: 'scq-guid-upgraded',
        previous_lease: expiredPreviousLease,
      }),
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '10.77.1.1' },
    });
    expect(migRes.status).toBe(200);

    const row = await env.DB.prepare(
      'SELECT fingerprint FROM machines WHERE license_key = ?',
    )
      .bind('V-MIG-EXP')
      .first<{ fingerprint: string }>();
    expect(row?.fingerprint).toBe('scq-guid-upgraded');
  });

  it('blocks previous_lease ping-pong seat-sharing (A -> B -> C and A -> B -> A) and signs lic_exp in JWT', async () => {
    await env.DB.prepare(
      `INSERT INTO licenses (key,customer_email,plan,max_machines,issued_at,expires_at)
       VALUES ('V-PINGPONG','x@y','yearly',1,1,9999999999)`,
    ).run();

    // Machine A activates (1/1 slots)
    const actRes = await SELF.fetch('http://x/activate', {
      method: 'POST',
      body: JSON.stringify({
        key: 'V-PINGPONG',
        fingerprint: 'fp-machine-A',
        os: 'windows',
        hostname: 'shop-a',
      }),
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '10.88.0.1' },
    });
    expect(actRes.status).toBe(200);
    const { lease: leaseA } = await actRes.json<{ lease: string }>();

    const pubB64 = await derivePublicKeyB64FromPriv(env.ED25519_PRIVATE_KEY);
    const claimsA = await verifyLease(leaseA, pubB64);
    expect(claimsA.lic_exp).toBe(9999999999);

    // One-time legacy upgrade A -> B succeeds once
    const migAB = await SELF.fetch('http://x/verify', {
      method: 'POST',
      body: JSON.stringify({
        key: 'V-PINGPONG',
        fingerprint: 'fp-machine-B',
        previous_lease: leaseA,
      }),
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '10.88.0.2' },
    });
    expect(migAB.status).toBe(200);
    const { lease: leaseB } = await migAB.json<{ lease: string }>();
    const claimsB = await verifyLease(leaseB, pubB64);
    expect(claimsB.lic_exp).toBe(9999999999);

    // Chained hop B -> C using newly issued leaseB MUST be rejected (403)
    const migBC = await SELF.fetch('http://x/verify', {
      method: 'POST',
      body: JSON.stringify({
        key: 'V-PINGPONG',
        fingerprint: 'fp-machine-C',
        previous_lease: leaseB,
      }),
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '10.88.0.3' },
    });
    expect(migBC.status).toBe(403);

    // Ping-pong hop B -> A using newly issued leaseB MUST also be rejected (403)
    const migBA = await SELF.fetch('http://x/verify', {
      method: 'POST',
      body: JSON.stringify({
        key: 'V-PINGPONG',
        fingerprint: 'fp-machine-A',
        previous_lease: leaseB,
      }),
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '10.88.0.1' },
    });
    expect(migBA.status).toBe(403);

    // Even on a multi-seat license (max_machines = 3), a single seat cannot chain A -> B -> C
    await env.DB.prepare(
      `INSERT INTO licenses (key,customer_email,plan,max_machines,issued_at,expires_at)
       VALUES ('V-MULTISEAT','x@y','yearly',3,1,9999999999)`,
    ).run();
    const actMulti = await SELF.fetch('http://x/activate', {
      method: 'POST',
      body: JSON.stringify({
        key: 'V-MULTISEAT',
        fingerprint: 'seat1-fp-v1',
        os: 'windows',
        hostname: 'shop-1',
      }),
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '10.88.1.1' },
    });
    const { lease: seat1LeaseV1 } = await actMulti.json<{ lease: string }>();
    const seat1Mig1 = await SELF.fetch('http://x/verify', {
      method: 'POST',
      body: JSON.stringify({
        key: 'V-MULTISEAT',
        fingerprint: 'seat1-fp-v2',
        previous_lease: seat1LeaseV1,
      }),
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '10.88.1.2' },
    });
    expect(seat1Mig1.status).toBe(200);
    const { lease: seat1LeaseV2 } = await seat1Mig1.json<{ lease: string }>();

    const seat1Mig2 = await SELF.fetch('http://x/verify', {
      method: 'POST',
      body: JSON.stringify({
        key: 'V-MULTISEAT',
        fingerprint: 'seat1-fp-v3',
        previous_lease: seat1LeaseV2,
      }),
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '10.88.1.3' },
    });
    expect(seat1Mig2.status).toBe(403);

    // Concurrent race on the same previous_lease with 2 target fingerprints (even when max_machines = 2)
    // must admit at most 1 target and leave fp_migrations_used == 1 (rollback contention check)
    await env.DB.prepare(
      `INSERT INTO licenses (key,customer_email,plan,max_machines,issued_at,expires_at)
       VALUES ('V-MIG-RACE','race@y','yearly',2,1,9999999999)`,
    ).run();
    const actRace = await SELF.fetch('http://x/activate', {
      method: 'POST',
      body: JSON.stringify({
        key: 'V-MIG-RACE',
        fingerprint: 'race-old-fp',
        os: 'windows',
        hostname: 'race-pc',
      }),
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '10.88.2.1' },
    });
    const { lease: raceOldLease } = await actRace.json<{ lease: string }>();

    const [r1, r2] = await Promise.all([
      SELF.fetch('http://x/verify', {
        method: 'POST',
        body: JSON.stringify({
          key: 'V-MIG-RACE',
          fingerprint: 'race-target-1',
          previous_lease: raceOldLease,
        }),
        headers: { 'content-type': 'application/json', 'cf-connecting-ip': '10.88.2.2' },
      }),
      SELF.fetch('http://x/verify', {
        method: 'POST',
        body: JSON.stringify({
          key: 'V-MIG-RACE',
          fingerprint: 'race-target-2',
          previous_lease: raceOldLease,
        }),
        headers: { 'content-type': 'application/json', 'cf-connecting-ip': '10.88.2.3' },
      }),
    ]);
    expect([r1.status, r2.status].sort((a, b) => a - b)).toEqual([200, 403]);

    const raceMachines = await env.DB.prepare(
      'SELECT COUNT(*) AS c FROM machines WHERE license_key = ?',
    )
      .bind('V-MIG-RACE')
      .first<{ c: number }>();
    expect(raceMachines?.c).toBe(1);

    const raceLic = await env.DB.prepare(
      'SELECT fp_migrations_used FROM licenses WHERE key = ?',
    )
      .bind('V-MIG-RACE')
      .first<{ fp_migrations_used: number }>();
    expect(raceLic?.fp_migrations_used).toBe(1);
  });
});
