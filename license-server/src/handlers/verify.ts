import type { Context } from 'hono';
import { getLicense, getMachine, touchMachine, audit } from '../lib/db';
import { computeLeaseExpiry } from '../lib/lease';
import { signLease } from '../lib/jwt';

type VerifyEnv = {
  DB: D1Database;
  RATELIMIT: KVNamespace;
  ED25519_PRIVATE_KEY: string;
  LEASE_SECONDS?: string;
};

export async function verify(c: Context<{ Bindings: VerifyEnv }>) {
  const ip = c.req.header('cf-connecting-ip') ?? null;
  const body = await c.req.json<{ key: string; fingerprint: string }>();

  if (!body?.key || !body?.fingerprint) {
    return c.json({ error: 'missing' }, 400);
  }

  const rateLimitKey = `rl:${body.key}`;
  const count = parseInt((await c.env.RATELIMIT.get(rateLimitKey)) ?? '0', 10) + 1;
  await c.env.RATELIMIT.put(rateLimitKey, String(count), { expirationTtl: 600 });
  if (count > 20) {
    return c.json({ error: 'rate limited' }, 429);
  }

  const lic = await getLicense(c.env.DB, body.key);
  if (!lic || lic.revoked) {
    await audit(c.env.DB, 'verify', false, body.key, body.fingerprint, ip, 'bad_license');
    return c.json({ error: 'invalid' }, 403);
  }

  const serverTime = Math.floor(Date.now() / 1000);
  if (lic.expires_at < serverTime) {
    await audit(c.env.DB, 'verify', false, lic.key, body.fingerprint, ip, 'expired');
    return c.json({ error: 'expired' }, 403);
  }

  const machine = await getMachine(c.env.DB, lic.key, body.fingerprint);
  if (!machine) {
    await audit(c.env.DB, 'verify', false, lic.key, body.fingerprint, ip, 'unbound');
    return c.json({ error: 'unbound' }, 403);
  }

  await touchMachine(c.env.DB, lic.key, body.fingerprint);
  const exp = computeLeaseExpiry(serverTime, lic.expires_at, c.env);
  const lease = await signLease(
    { sub: lic.key, fp: body.fingerprint, iat: serverTime, exp, plan: lic.plan },
    c.env.ED25519_PRIVATE_KEY,
  );
  await audit(c.env.DB, 'verify', true, lic.key, body.fingerprint, ip, 'ok');

  return c.json({ lease, expires_at: exp, license_expires_at: lic.expires_at, server_time: serverTime });
}
