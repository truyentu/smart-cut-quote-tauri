import type { Context } from 'hono';
import { getLicense, getMachine, addMachine, countMachines, audit } from '../lib/db';
import { computeLeaseExpiry } from '../lib/lease';
import { signLease } from '../lib/jwt';

type ActivationEnv = {
  DB: D1Database;
  ED25519_PRIVATE_KEY: string;
  LEASE_SECONDS?: string;
};

export async function activate(c: Context<{ Bindings: ActivationEnv }>) {
  const ip = c.req.header('cf-connecting-ip') ?? null;
  const body = await c.req.json<{ key: string; fingerprint: string; os?: string; hostname?: string }>();

  if (!body?.key || !body?.fingerprint) {
    return c.json({ error: 'missing fields' }, 400);
  }

  const lic = await getLicense(c.env.DB, body.key);
  if (!lic) {
    await audit(c.env.DB, 'activate', false, body.key, body.fingerprint, ip, 'not_found');
    return c.json({ error: 'license not found' }, 404);
  }

  if (lic.revoked) {
    await audit(c.env.DB, 'activate', false, lic.key, body.fingerprint, ip, 'revoked');
    return c.json({ error: 'revoked' }, 403);
  }

  const serverTime = Math.floor(Date.now() / 1000);
  if (lic.expires_at < serverTime) {
    await audit(c.env.DB, 'activate', false, lic.key, body.fingerprint, ip, 'expired');
    return c.json({ error: 'expired' }, 403);
  }

  const existing = await getMachine(c.env.DB, lic.key, body.fingerprint);
  if (!existing) {
    const machineCount = await countMachines(c.env.DB, lic.key);
    if (machineCount >= lic.max_machines) {
      await audit(c.env.DB, 'activate', false, lic.key, body.fingerprint, ip, 'max_machines');
      return c.json({ error: 'max machines reached' }, 409);
    }

    await addMachine(c.env.DB, lic.key, body.fingerprint, body.os ?? '', body.hostname ?? '');
  }

  const exp = computeLeaseExpiry(serverTime, lic.expires_at, c.env);
  const lease = await signLease(
    { sub: lic.key, fp: body.fingerprint, iat: serverTime, exp, plan: lic.plan },
    c.env.ED25519_PRIVATE_KEY,
  );

  await audit(c.env.DB, 'activate', true, lic.key, body.fingerprint, ip, 'ok');
  return c.json({ lease, expires_at: exp, license_expires_at: lic.expires_at, server_time: serverTime });
}
