import type { Context } from 'hono';
import {
  audit,
  deactivateMachineWithCooldown,
  getLicense,
} from '../lib/db';
import { derivePublicKeyB64FromPriv, verifyLease } from '../lib/jwt';
import { consumeRateLimit } from '../lib/ratelimit';

type DeactivateEnv = {
  DB: D1Database;
  RATELIMIT?: KVNamespace;
  ED25519_PRIVATE_KEY: string;
  ED25519_PUBLIC_KEY?: string;
};

const DEACTIVATION_WINDOW_SECONDS = 30 * 86_400;

export async function deactivate(c: Context<{ Bindings: DeactivateEnv }>) {
  const ip = c.req.header('cf-connecting-ip') ?? null;

  const bucket = Math.floor(Date.now() / 600_000);
  const ipLimit = await consumeRateLimit(
    c.env.RATELIMIT,
    `rl:deact:ip:${ip ?? 'local'}:${bucket}`,
    20,
    600,
    'allow',
  );
  if (!ipLimit.allowed) {
    return c.json({ error: 'rate limited' }, 429);
  }

  let body: { key?: string; fingerprint?: string; lease?: string };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'invalid json' }, 400);
  }

  const key = typeof body?.key === 'string' ? body.key.trim() : '';
  const fingerprint = typeof body?.fingerprint === 'string' ? body.fingerprint.trim() : '';
  const lease = typeof body?.lease === 'string' ? body.lease.trim() : '';
  if (!key || !fingerprint || !lease || key.length > 128 || fingerprint.length > 256 || lease.length > 2048) {
    return c.json({ error: 'missing fields' }, 400);
  }

  const lic = await getLicense(c.env.DB, key);
  if (!lic || lic.revoked) {
    await audit(c.env.DB, 'deactivate', false, key, fingerprint, ip, 'bad_license');
    return c.json({ error: 'invalid' }, 403);
  }

  // Cryptographically verify caller actually holds the server-signed lease for (key, fingerprint)
  try {
    const pubB64 =
      c.env.ED25519_PUBLIC_KEY && c.env.ED25519_PUBLIC_KEY.trim().length > 0
        ? c.env.ED25519_PUBLIC_KEY
        : await derivePublicKeyB64FromPriv(c.env.ED25519_PRIVATE_KEY);
    const claims = await verifyLease(lease, pubB64);
    if (
      claims.sub !== lic.key ||
      claims.fp !== fingerprint ||
      typeof claims.iat !== 'number' ||
      typeof claims.exp !== 'number' ||
      claims.exp <= claims.iat
    ) {
      await audit(c.env.DB, 'deactivate', false, lic.key, fingerprint, ip, 'lease_mismatch');
      return c.json({ error: 'forbidden' }, 403);
    }
  } catch {
    await audit(c.env.DB, 'deactivate', false, lic.key, fingerprint, ip, 'bad_lease');
    return c.json({ error: 'forbidden' }, 403);
  }

  const now = Math.floor(Date.now() / 1000);
  const maxDeactivationsPerWindow = Math.max(2, lic.max_machines * 2);
  const outcome = await deactivateMachineWithCooldown(
    c.env.DB,
    lic.key,
    fingerprint,
    ip,
    now,
    now - DEACTIVATION_WINDOW_SECONDS,
    maxDeactivationsPerWindow,
  );

  if (outcome === 'already_unbound') {
    return c.json({ ok: true, already_unbound: true });
  }
  if (outcome === 'cooldown_exceeded') {
    return c.json({ error: 'deactivation limit reached for 30-day window' }, 429);
  }
  return c.json({ ok: true });
}
