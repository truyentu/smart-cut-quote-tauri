import type { Context } from 'hono';
import { getLicense, getMachine, addMachineIfUnderLimit, audit } from '../lib/db';
import { computeLeaseExpiry } from '../lib/lease';
import { signLease } from '../lib/jwt';
import { consumeRateLimit } from '../lib/ratelimit';

type ActivationEnv = {
  DB: D1Database;
  RATELIMIT?: KVNamespace;
  ED25519_PRIVATE_KEY: string;
  LEASE_SECONDS?: string;
};

export async function activate(c: Context<{ Bindings: ActivationEnv }>) {
  const ip = c.req.header('cf-connecting-ip') ?? null;

  const ipBucket = `rl:act:${ip ?? 'local'}:${Math.floor(Date.now() / 600_000)}`;
  const ipLimit = await consumeRateLimit(c.env.RATELIMIT, ipBucket, 30, 600, 'allow');
  if (!ipLimit.allowed) {
    return c.json({ error: 'rate limited' }, 429);
  }

  let body: { key?: string; fingerprint?: string; os?: string; hostname?: string };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'invalid json' }, 400);
  }

  const key = typeof body?.key === 'string' ? body.key.trim() : '';
  const fingerprint = typeof body?.fingerprint === 'string' ? body.fingerprint.trim() : '';
  if (!key || !fingerprint || key.length > 128 || fingerprint.length > 256) {
    return c.json({ error: 'missing fields' }, 400);
  }

  const lic = await getLicense(c.env.DB, key);
  if (!lic) {
    await audit(c.env.DB, 'activate', false, key, fingerprint, ip, 'not_found');
    return c.json({ error: 'license not found' }, 404);
  }

  if (lic.revoked) {
    await audit(c.env.DB, 'activate', false, lic.key, fingerprint, ip, 'revoked');
    return c.json({ error: 'revoked' }, 403);
  }

  const serverTime = Math.floor(Date.now() / 1000);
  if (lic.expires_at < serverTime) {
    await audit(c.env.DB, 'activate', false, lic.key, fingerprint, ip, 'expired');
    return c.json({ error: 'expired' }, 403);
  }

  const lowerPlan = (lic.plan || '').toLowerCase();
  if (
    lic.key.toUpperCase().startsWith('SCQ-WEB-') &&
    lowerPlan.startsWith('trial')
  ) {
    await audit(c.env.DB, 'activate', false, lic.key, fingerprint, ip, 'web_trial_only');
    return c.json({ error: 'web_trial_not_activatable_on_desktop' }, 403);
  }

  const existing = await getMachine(c.env.DB, lic.key, fingerprint);
  if (!existing) {
    const os = typeof body.os === 'string' ? body.os.slice(0, 64) : '';
    const hostname = typeof body.hostname === 'string' ? body.hostname.slice(0, 128) : '';
    const inserted = await addMachineIfUnderLimit(
      c.env.DB,
      lic.key,
      fingerprint,
      os,
      hostname,
      lic.max_machines,
    );
    if (!inserted) {
      const raced = await getMachine(c.env.DB, lic.key, fingerprint);
      if (!raced) {
        await audit(c.env.DB, 'activate', false, lic.key, fingerprint, ip, 'max_machines');
        return c.json({ error: 'max machines reached' }, 409);
      }
    }
  }

  const exp = computeLeaseExpiry(serverTime, lic.expires_at, c.env, lic.plan);
  const lease = await signLease(
    { sub: lic.key, fp: fingerprint, iat: serverTime, exp, plan: lic.plan, lic_exp: lic.expires_at },
    c.env.ED25519_PRIVATE_KEY,
  );

  await audit(c.env.DB, 'activate', true, lic.key, fingerprint, ip, 'ok');
  return c.json({ lease, expires_at: exp, license_expires_at: lic.expires_at, server_time: serverTime });
}
