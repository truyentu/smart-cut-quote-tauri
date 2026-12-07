import type { Context } from 'hono';
import { insertLicense, revokeLicense, audit } from '../lib/db';

// Length = 32 (power of 2) so masking random bytes with `& 31` has zero modulo bias.
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function newKey(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  const chars = Array.from(bytes, (b) => ALPHABET[b & 31]).join('');
  return `SCQ-${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8, 12)}-${chars.slice(12, 16)}`;
}

type AdminEnv = {
  DB: D1Database;
};

export async function createLicense(c: Context<{ Bindings: AdminEnv }>) {
  let body: {
    email?: string;
    name?: string;
    plan?: string;
    days?: number;
    max_machines?: number;
    notes?: string;
  };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'invalid json' }, 400);
  }

  const email = typeof body.email === 'string' ? body.email.trim().slice(0, 200) : '';
  const plan = typeof body.plan === 'string' ? body.plan.trim().slice(0, 64) : '';
  const days = Number(body.days);
  const maxMachines = Number(body.max_machines);

  if (!email || !plan) {
    return c.json({ error: 'missing email or plan' }, 400);
  }
  if (!Number.isInteger(days) || days < 1 || days > 36500) {
    return c.json({ error: 'invalid days (must be integer 1..36500)' }, 400);
  }
  if (!Number.isInteger(maxMachines) || maxMachines < 1 || maxMachines > 1000) {
    return c.json({ error: 'invalid max_machines (must be integer 1..1000)' }, 400);
  }

  const now = Math.floor(Date.now() / 1000);
  const key = newKey();

  await insertLicense(c.env.DB, {
    key,
    email,
    name: typeof body.name === 'string' ? body.name.trim().slice(0, 200) : undefined,
    plan,
    maxMachines,
    issuedAt: now,
    expiresAt: now + days * 86400,
    notes: typeof body.notes === 'string' ? body.notes.trim().slice(0, 1000) : undefined,
  });
  await audit(c.env.DB, 'admin', true, key, null, c.req.header('cf-connecting-ip') ?? null, 'create');

  return c.json({ key });
}

export async function listLicenses(c: Context<{ Bindings: AdminEnv }>) {
  const result = await c.env.DB.prepare('SELECT * FROM licenses ORDER BY issued_at DESC LIMIT 200').all();
  return c.json({ items: result.results });
}

export async function revokeLic(c: Context<{ Bindings: AdminEnv }>) {
  const key = c.req.param('key');
  if (!key) {
    return c.json({ error: 'missing key' }, 400);
  }

  await revokeLicense(c.env.DB, key);
  await audit(c.env.DB, 'admin', true, key, null, c.req.header('cf-connecting-ip') ?? null, 'revoke');

  return c.json({ ok: true });
}

export async function updateLic(c: Context<{ Bindings: AdminEnv }>) {
  const key = c.req.param('key');
  if (!key) {
    return c.json({ error: 'missing key' }, 400);
  }

  let body: {
    plan?: string;
    days?: number;
    expires_at?: number;
    max_machines?: number;
    revoked?: boolean | number;
    notes?: string;
  };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'invalid json' }, 400);
  }

  const existing = await c.env.DB.prepare('SELECT key, expires_at FROM licenses WHERE key = ?')
    .bind(key)
    .first<{ key: string; expires_at: number }>();
  if (!existing) {
    return c.json({ error: 'license not found' }, 404);
  }

  const sets: string[] = [];
  const params: Array<string | number | null> = [];
  const now = Math.floor(Date.now() / 1000);

  if (typeof body.plan === 'string' && body.plan.trim().length > 0) {
    sets.push('plan = ?');
    params.push(body.plan.trim().slice(0, 64));
  }
  if (body.expires_at !== undefined) {
    const exp = Number(body.expires_at);
    if (!Number.isInteger(exp) || exp <= 0) {
      return c.json({ error: 'invalid expires_at' }, 400);
    }
    sets.push('expires_at = ?');
    params.push(exp);
  } else if (body.days !== undefined) {
    const days = Number(body.days);
    if (!Number.isInteger(days) || days < 1 || days > 36500) {
      return c.json({ error: 'invalid days (must be integer 1..36500)' }, 400);
    }
    const base = Math.max(now, existing.expires_at);
    sets.push('expires_at = ?');
    params.push(base + days * 86400);
  }
  if (body.max_machines !== undefined) {
    const maxMachines = Number(body.max_machines);
    if (!Number.isInteger(maxMachines) || maxMachines < 1 || maxMachines > 1000) {
      return c.json({ error: 'invalid max_machines (must be integer 1..1000)' }, 400);
    }
    sets.push('max_machines = ?');
    params.push(maxMachines);
  }
  if (body.revoked !== undefined) {
    sets.push('revoked = ?');
    params.push(body.revoked === true || body.revoked === 1 ? 1 : 0);
  }
  if (body.notes !== undefined) {
    sets.push('notes = ?');
    params.push(typeof body.notes === 'string' ? body.notes.trim().slice(0, 1000) : null);
  }

  if (sets.length === 0) {
    return c.json({ error: 'no fields to update' }, 400);
  }

  params.push(key);
  await c.env.DB.prepare(`UPDATE licenses SET ${sets.join(', ')} WHERE key = ?`)
    .bind(...params)
    .run();

  const updated = await c.env.DB.prepare('SELECT * FROM licenses WHERE key = ?')
    .bind(key)
    .first<{ plan: string; revoked: number; expires_at: number }>();

  // Keep CRM lead_status in sync when Admin upgrades a SaaS license to a paid commercial plan
  if (updated) {
    const lowerPlan = (updated.plan || '').toLowerCase();
    const isNonPaid = lowerPlan.startsWith('trial') || lowerPlan === 'early_access';
    if (updated.revoked === 0 && !isNonPaid && updated.expires_at > now) {
      await c.env.DB.prepare(
        `UPDATE saas_users
         SET phone_verified_at = COALESCE(phone_verified_at, ?),
             lead_status = 'paid'
         WHERE id IN (SELECT owner_user_id FROM saas_workspaces WHERE license_key = ?)`,
      )
        .bind(now, key)
        .run()
        .catch(() => undefined);
    }
  }

  await audit(
    c.env.DB,
    'admin',
    true,
    key,
    null,
    c.req.header('cf-connecting-ip') ?? null,
    'update',
  );

  return c.json({ ok: true, item: updated });
}
