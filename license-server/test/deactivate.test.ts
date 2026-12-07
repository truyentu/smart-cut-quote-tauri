/// <reference types="@cloudflare/vitest-pool-workers/types" />

import { describe, it, expect } from 'vitest';
import { env, SELF } from 'cloudflare:test';
import app from '../src/index';

describe('POST /deactivate (MED-03 + HIGH-06 anti-abuse)', () => {
  it('releases bound machine slot only with valid signed lease for that machine and blocks forged or rapid abuse', async () => {
    await env.DB.prepare(
      `INSERT INTO licenses (key,customer_email,plan,max_machines,issued_at,expires_at)
       VALUES ('D-SLOT-1','user@shop.vn','yearly',1,1,9999999999)`,
    ).run();

    // Activate Machine 1
    const act1 = await SELF.fetch('http://x/activate', {
      method: 'POST',
      body: JSON.stringify({
        key: 'D-SLOT-1',
        fingerprint: 'fp-old-pc',
        os: 'windows',
        hostname: 'old-pc',
      }),
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '10.90.0.1' },
    });
    expect(act1.status).toBe(200);
    const { lease: lease1 } = await act1.json<{ lease: string }>();

    // Forged / missing lease MUST NOT deactivate customer's machine (403)
    const badDeact = await SELF.fetch('http://x/deactivate', {
      method: 'POST',
      body: JSON.stringify({
        key: 'D-SLOT-1',
        fingerprint: 'fp-old-pc',
        lease: `${lease1}forged`,
      }),
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '10.90.0.2' },
    });
    expect(badDeact.status).toBe(403);

    // Legitimate deactivate with genuine signed lease frees the slot
    const okDeact = await SELF.fetch('http://x/deactivate', {
      method: 'POST',
      body: JSON.stringify({
        key: 'D-SLOT-1',
        fingerprint: 'fp-old-pc',
        lease: lease1,
      }),
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '10.90.0.1' },
    });
    expect(okDeact.status).toBe(200);

    // Old PC can no longer verify
    const oldVerify = await SELF.fetch('http://x/verify', {
      method: 'POST',
      body: JSON.stringify({ key: 'D-SLOT-1', fingerprint: 'fp-old-pc' }),
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '10.90.0.1' },
    });
    expect(oldVerify.status).toBe(403);

    // Replacement PC can now activate cleanly on max_machines=1
    const act2 = await SELF.fetch('http://x/activate', {
      method: 'POST',
      body: JSON.stringify({
        key: 'D-SLOT-1',
        fingerprint: 'fp-new-pc',
        os: 'windows',
        hostname: 'new-pc',
      }),
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '10.90.0.3' },
    });
    expect(act2.status).toBe(200);
    const { lease: lease2 } = await act2.json<{ lease: string }>();

    // Deactivate #2 succeeds (within 2/30d allowance for max_machines=1)
    const okDeact2 = await SELF.fetch('http://x/deactivate', {
      method: 'POST',
      body: JSON.stringify({
        key: 'D-SLOT-1',
        fingerprint: 'fp-new-pc',
        lease: lease2,
      }),
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '10.90.0.3' },
    });
    expect(okDeact2.status).toBe(200);

    // Activate #3 -> Deactivate #3 within same 30-day window hits anti-seat-sharing cap (429)
    const act3 = await SELF.fetch('http://x/activate', {
      method: 'POST',
      body: JSON.stringify({
        key: 'D-SLOT-1',
        fingerprint: 'fp-third-pc',
        os: 'windows',
        hostname: 'third-pc',
      }),
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '10.90.0.4' },
    });
    expect(act3.status).toBe(200);
    const { lease: lease3 } = await act3.json<{ lease: string }>();

    const abuseDeact3 = await SELF.fetch('http://x/deactivate', {
      method: 'POST',
      body: JSON.stringify({
        key: 'D-SLOT-1',
        fingerprint: 'fp-third-pc',
        lease: lease3,
      }),
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '10.90.0.4' },
    });
    expect(abuseDeact3.status).toBe(429);
  });

  it('cannot reset licenses.fp_migrations_used via deactivate + re-activate', async () => {
    await env.DB.prepare(
      `INSERT INTO licenses (key,customer_email,plan,max_machines,issued_at,expires_at)
       VALUES ('D-MIG-BUDGET','user@shop.vn','yearly',1,1,9999999999)`,
    ).run();

    const act1 = await SELF.fetch('http://x/activate', {
      method: 'POST',
      body: JSON.stringify({ key: 'D-MIG-BUDGET', fingerprint: 'fp-v1', os: 'windows', hostname: 'pc1' }),
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '10.91.0.1' },
    });
    const { lease: leaseV1 } = await act1.json<{ lease: string }>();

    // Consume the 1-time legacy migration budget
    const mig = await SELF.fetch('http://x/verify', {
      method: 'POST',
      body: JSON.stringify({ key: 'D-MIG-BUDGET', fingerprint: 'fp-v2', previous_lease: leaseV1 }),
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '10.91.0.1' },
    });
    expect(mig.status).toBe(200);
    const { lease: leaseV2 } = await mig.json<{ lease: string }>();

    // Deactivate fp-v2 and activate fp-pc2
    const deact = await SELF.fetch('http://x/deactivate', {
      method: 'POST',
      body: JSON.stringify({ key: 'D-MIG-BUDGET', fingerprint: 'fp-v2', lease: leaseV2 }),
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '10.91.0.1' },
    });
    expect(deact.status).toBe(200);

    const act2 = await SELF.fetch('http://x/activate', {
      method: 'POST',
      body: JSON.stringify({ key: 'D-MIG-BUDGET', fingerprint: 'fp-pc2', os: 'windows', hostname: 'pc2' }),
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '10.91.0.2' },
    });
    expect(act2.status).toBe(200);
    const { lease: leasePc2 } = await act2.json<{ lease: string }>();

    // Attempting previous_lease migration again MUST fail because license migration budget is exhausted!
    const mig2 = await SELF.fetch('http://x/verify', {
      method: 'POST',
      body: JSON.stringify({ key: 'D-MIG-BUDGET', fingerprint: 'fp-pc3', previous_lease: leasePc2 }),
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '10.91.0.3' },
    });
    expect(mig2.status).toBe(403);
  });

  it('prevents duplicate quota burn and TOCTOU cooldown bypass under concurrent /deactivate requests', async () => {
    // 1. Concurrent /deactivate on the SAME bound machine must only consume 1 quota slot (not 2)
    await env.DB.prepare(
      `INSERT INTO licenses (key,customer_email,plan,max_machines,issued_at,expires_at)
       VALUES ('D-RACE-SAME','race@shop.vn','yearly',1,1,9999999999)`,
    ).run();

    const actSame = await SELF.fetch('http://x/activate', {
      method: 'POST',
      body: JSON.stringify({ key: 'D-RACE-SAME', fingerprint: 'fp-same', os: 'windows', hostname: 'pc' }),
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '10.92.0.1' },
    });
    const { lease: leaseSame } = await actSame.json<{ lease: string }>();

    const [d1, d2] = await Promise.all([
      SELF.fetch('http://x/deactivate', {
        method: 'POST',
        body: JSON.stringify({ key: 'D-RACE-SAME', fingerprint: 'fp-same', lease: leaseSame }),
        headers: { 'content-type': 'application/json', 'cf-connecting-ip': '10.92.0.1' },
      }),
      SELF.fetch('http://x/deactivate', {
        method: 'POST',
        body: JSON.stringify({ key: 'D-RACE-SAME', fingerprint: 'fp-same', lease: leaseSame }),
        headers: { 'content-type': 'application/json', 'cf-connecting-ip': '10.92.0.1' },
      }),
    ]);
    expect(d1.status).toBe(200);
    expect(d2.status).toBe(200);

    const quotaRow = await env.DB.prepare(
      `SELECT COUNT(*) AS c FROM audit_log WHERE license_key = 'D-RACE-SAME' AND event = 'deactivate' AND ok = 1`,
    ).first<{ c: number }>();
    expect(quotaRow?.c).toBe(1);

    // 2. Concurrent /deactivate on TWO bound machines when only 1 cooldown slot remains (3 of 4 used on max_machines=2)
    const now = Math.floor(Date.now() / 1000);
    await env.DB.prepare(
      `INSERT INTO licenses (key,customer_email,plan,max_machines,issued_at,expires_at)
       VALUES ('D-RACE-CAP','cap@shop.vn','yearly',2,1,9999999999)`,
    ).run();
    for (let i = 0; i < 3; i++) {
      await env.DB.prepare(
        `INSERT INTO audit_log (ts,event,license_key,fingerprint,ip,ok,detail)
         VALUES (?,'deactivate','D-RACE-CAP',?,'10.92.1.1',1,'ok')`,
      ).bind(now - 60, `old-fp-${i}`).run();
    }

    const actM1 = await SELF.fetch('http://x/activate', {
      method: 'POST',
      body: JSON.stringify({ key: 'D-RACE-CAP', fingerprint: 'fp-m1', os: 'windows', hostname: 'm1' }),
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '10.92.1.2' },
    });
    const { lease: leaseM1 } = await actM1.json<{ lease: string }>();

    const actM2 = await SELF.fetch('http://x/activate', {
      method: 'POST',
      body: JSON.stringify({ key: 'D-RACE-CAP', fingerprint: 'fp-m2', os: 'windows', hostname: 'm2' }),
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '10.92.1.3' },
    });
    const { lease: leaseM2 } = await actM2.json<{ lease: string }>();

    const [capRes1, capRes2] = await Promise.all([
      SELF.fetch('http://x/deactivate', {
        method: 'POST',
        body: JSON.stringify({ key: 'D-RACE-CAP', fingerprint: 'fp-m1', lease: leaseM1 }),
        headers: { 'content-type': 'application/json', 'cf-connecting-ip': '10.92.1.2' },
      }),
      SELF.fetch('http://x/deactivate', {
        method: 'POST',
        body: JSON.stringify({ key: 'D-RACE-CAP', fingerprint: 'fp-m2', lease: leaseM2 }),
        headers: { 'content-type': 'application/json', 'cf-connecting-ip': '10.92.1.3' },
      }),
    ]);
    const statuses = [capRes1.status, capRes2.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 429]);

    const capQuotaRow = await env.DB.prepare(
      `SELECT COUNT(*) AS c FROM audit_log WHERE license_key = 'D-RACE-CAP' AND event = 'deactivate' AND ok = 1`,
    ).first<{ c: number }>();
    expect(capQuotaRow?.c).toBe(4);

    // 3. Deterministic multi-isolate D1 interleaving: force both Worker isolates to pause right after
    //    `getMachine` so any non-atomic check-then-act implementation leaks quota or double-burns audit_log!
    await env.DB.prepare(
      `INSERT INTO licenses (key,customer_email,plan,max_machines,issued_at,expires_at)
       VALUES ('D-ISO-SAME','iso@shop.vn','yearly',1,1,9999999999)`,
    ).run();
    const actIso = await SELF.fetch('http://x/activate', {
      method: 'POST',
      body: JSON.stringify({ key: 'D-ISO-SAME', fingerprint: 'fp-iso', os: 'windows', hostname: 'iso' }),
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '10.93.0.1' },
    });
    const { lease: leaseIso } = await actIso.json<{ lease: string }>();

    let waitingAtGetMachine = 0;
    let releaseBarrier!: () => void;
    const barrier = new Promise<void>((resolve) => {
      releaseBarrier = resolve;
    });

    const interleavedDb = new Proxy(env.DB, {
      get(target, prop, receiver) {
        if (prop !== 'prepare') return Reflect.get(target, prop, receiver);
        return (sql: string) => {
          const stmt = target.prepare(sql);
          if (!sql.includes('FROM machines WHERE license_key = ? AND fingerprint = ?') || !sql.trimStart().startsWith('SELECT id,')) {
            return stmt;
          }
          return new Proxy(stmt, {
            get(sTarget, sProp, sRecv) {
              if (sProp !== 'bind') return Reflect.get(sTarget, sProp, sRecv);
              return (...args: unknown[]) => {
                const bound = sTarget.bind(...args);
                return new Proxy(bound, {
                  get(bTarget, bProp, bRecv) {
                    if (bProp !== 'first') return Reflect.get(bTarget, bProp, bRecv);
                    return async <T>() => {
                      const row = await bTarget.first<T>();
                      waitingAtGetMachine += 1;
                      if (waitingAtGetMachine >= 2) {
                        releaseBarrier();
                      }
                      await Promise.race([barrier, new Promise((r) => setTimeout(r, 150))]);
                      return row;
                    };
                  },
                });
              };
            },
          });
        };
      },
    });

    const makeIsoReq = () =>
      new Request('http://x/deactivate', {
        method: 'POST',
        body: JSON.stringify({ key: 'D-ISO-SAME', fingerprint: 'fp-iso', lease: leaseIso }),
        headers: { 'content-type': 'application/json', 'cf-connecting-ip': '10.93.0.1' },
      });

    const [iso1, iso2] = await Promise.all([
      app.fetch(makeIsoReq(), { ...env, DB: interleavedDb }),
      app.fetch(makeIsoReq(), { ...env, DB: interleavedDb }),
    ]);
    expect(iso1.status).toBe(200);
    expect(iso2.status).toBe(200);

    const isoAuditCount = await env.DB.prepare(
      `SELECT COUNT(*) AS c FROM audit_log WHERE license_key = 'D-ISO-SAME' AND event = 'deactivate' AND ok = 1`,
    ).first<{ c: number }>();
    expect(isoAuditCount?.c).toBe(1);
  });
});
