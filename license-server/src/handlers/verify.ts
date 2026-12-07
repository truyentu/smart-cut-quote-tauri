import type { Context } from 'hono';
import { getLicense, getMachine, migrateMachineFingerprint, touchMachine, audit } from '../lib/db';
import { computeLeaseExpiry } from '../lib/lease';
import { signLease, verifyLease, derivePublicKeyB64FromPriv } from '../lib/jwt';
import { consumeRateLimit } from '../lib/ratelimit';

type VerifyEnv = {
  DB: D1Database;
  RATELIMIT?: KVNamespace;
  ED25519_PRIVATE_KEY: string;
  ED25519_PUBLIC_KEY?: string;
  LEASE_SECONDS?: string;
};

export async function verify(c: Context<{ Bindings: VerifyEnv }>) {
  const ip = c.req.header('cf-connecting-ip') ?? null;

  // Enforce per-IP bucket BEFORE parsing body or writing further KV keys.
  const bucket = Math.floor(Date.now() / 600_000);
  const ipLimitKey = `rl:verify:ip:${ip ?? 'local'}:${bucket}`;
  const ipLimit = await consumeRateLimit(c.env.RATELIMIT, ipLimitKey, 60, 600, 'allow');
  if (!ipLimit.allowed) {
    return c.json({ error: 'rate limited' }, 429);
  }

  let body: { key?: string; fingerprint?: string; previous_lease?: string };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'invalid json' }, 400);
  }

  const key = typeof body?.key === 'string' ? body.key.trim() : '';
  const fingerprint = typeof body?.fingerprint === 'string' ? body.fingerprint.trim() : '';
  if (!key || !fingerprint || key.length > 128 || fingerprint.length > 256) {
    return c.json({ error: 'missing' }, 400);
  }

  const rateLimitKey = `rl:${key}:${bucket}`;
  const keyLimit = await consumeRateLimit(c.env.RATELIMIT, rateLimitKey, 20, 600, 'allow');
  if (!keyLimit.allowed) {
    return c.json({ error: 'rate limited' }, 429);
  }

  const lic = await getLicense(c.env.DB, key);
  if (!lic || lic.revoked) {
    await audit(c.env.DB, 'verify', false, key, fingerprint, ip, 'bad_license');
    return c.json({ error: 'invalid' }, 403);
  }

  const serverTime = Math.floor(Date.now() / 1000);
  if (lic.expires_at < serverTime) {
    await audit(c.env.DB, 'verify', false, lic.key, fingerprint, ip, 'expired');
    return c.json({ error: 'expired' }, 403);
  }

  const lowerPlan = (lic.plan || '').toLowerCase();
  if (
    lic.key.toUpperCase().startsWith('SCQ-WEB-') &&
    lowerPlan.startsWith('trial')
  ) {
    await audit(c.env.DB, 'verify', false, lic.key, fingerprint, ip, 'web_trial_only');
    return c.json({ error: 'web_trial_not_activatable_on_desktop' }, 403);
  }

  let machine = await getMachine(c.env.DB, lic.key, fingerprint);
  if (
    !machine &&
    typeof body.previous_lease === 'string' &&
    body.previous_lease.length > 0 &&
    body.previous_lease.length <= 2048 &&
    (c.env.ED25519_PUBLIC_KEY || c.env.ED25519_PRIVATE_KEY)
  ) {
    try {
      const pubB64 =
        c.env.ED25519_PUBLIC_KEY && c.env.ED25519_PUBLIC_KEY.trim().length > 0
          ? c.env.ED25519_PUBLIC_KEY
          : await derivePublicKeyB64FromPriv(c.env.ED25519_PRIVATE_KEY);
      const prevClaims = await verifyLease(body.previous_lease, pubB64);
      if (
        prevClaims.sub === lic.key &&
        prevClaims.fp &&
        prevClaims.fp !== fingerprint &&
        typeof prevClaims.iat === 'number' &&
        typeof prevClaims.exp === 'number' &&
        prevClaims.exp > prevClaims.iat
      ) {
        const migrated = await migrateMachineFingerprint(
          c.env.DB,
          lic.key,
          prevClaims.fp,
          fingerprint,
        );
        if (migrated) {
          machine = await getMachine(c.env.DB, lic.key, fingerprint);
          await audit(
            c.env.DB,
            'verify_migrate_fp',
            true,
            lic.key,
            fingerprint,
            ip,
            `migrated_from:${prevClaims.fp}`,
          );
        }
      }
    } catch {
      // Invalid or expired previous_lease falls through to standard unbound rejection
    }
  }

  if (!machine) {
    await audit(c.env.DB, 'verify', false, lic.key, fingerprint, ip, 'unbound');
    return c.json({ error: 'unbound' }, 403);
  }

  await touchMachine(c.env.DB, lic.key, fingerprint);
  const exp = computeLeaseExpiry(serverTime, lic.expires_at, c.env, lic.plan);
  const lease = await signLease(
    { sub: lic.key, fp: fingerprint, iat: serverTime, exp, plan: lic.plan, lic_exp: lic.expires_at },
    c.env.ED25519_PRIVATE_KEY,
  );
  await audit(c.env.DB, 'verify', true, lic.key, fingerprint, ip, 'ok');

  return c.json({ lease, expires_at: exp, license_expires_at: lic.expires_at, server_time: serverTime });
}
