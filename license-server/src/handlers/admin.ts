import type { Context } from 'hono';
import { insertLicense, revokeLicense, audit } from '../lib/db';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function newKey(): string {
  const group = () => Array.from({ length: 4 }, () => ALPHABET[Math.floor(Math.random() * ALPHABET.length)]).join('');
  return `SCQ-${group()}-${group()}-${group()}-${group()}`;
}

type AdminEnv = {
  DB: D1Database;
};

export async function createLicense(c: Context<{ Bindings: AdminEnv }>) {
  const body = await c.req.json<{
    email: string;
    name?: string;
    plan: string;
    days: number;
    max_machines: number;
    notes?: string;
  }>();
  const now = Math.floor(Date.now() / 1000);
  const key = newKey();

  await insertLicense(c.env.DB, {
    key,
    email: body.email,
    name: body.name,
    plan: body.plan,
    maxMachines: body.max_machines,
    issuedAt: now,
    expiresAt: now + body.days * 86400,
    notes: body.notes,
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
