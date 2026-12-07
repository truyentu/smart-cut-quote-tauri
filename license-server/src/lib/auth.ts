import type { Context, Next } from 'hono';

type AdminEnv = {
  ADMIN_SECRET: string;
  RATELIMIT?: KVNamespace;
};

async function timingSafeStringEqual(a: string, b: string): Promise<boolean> {
  const enc = new TextEncoder();
  const [digestA, digestB] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(a)),
    crypto.subtle.digest('SHA-256', enc.encode(b)),
  ]);
  const bytesA = new Uint8Array(digestA);
  const bytesB = new Uint8Array(digestB);
  let diff = 0;
  for (let i = 0; i < bytesA.length; i++) {
    diff |= bytesA[i] ^ bytesB[i];
  }
  return diff === 0;
}

export async function requireAdmin(c: Context<{ Bindings: AdminEnv }>, next: Next) {
  const expected = c.env.ADMIN_SECRET;
  if (!expected || expected.trim().length === 0) {
    return c.json({ error: 'admin auth not configured' }, 503);
  }

  const ip = c.req.header('cf-connecting-ip') ?? 'local';
  const bucket = Math.floor(Date.now() / 600_000);
  const failKey = `rl:admin_fail:${ip}:${bucket}`;

  let failedCount = 0;
  if (c.env.RATELIMIT) {
    try {
      const parsed = Number.parseInt((await c.env.RATELIMIT.get(failKey)) ?? '0', 10);
      failedCount = Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
      if (failedCount >= 20) {
        return c.json({ error: 'too many failed admin auth attempts' }, 429);
      }
    } catch {
      // Degrade gracefully to constant-time ADMIN_SECRET check if KV fails
    }
  }

  const got = c.req.header('x-admin-secret') ?? '';
  const ok = got.length > 0 && (await timingSafeStringEqual(got, expected));
  if (!ok) {
    if (c.env.RATELIMIT && failedCount < 20) {
      try {
        await c.env.RATELIMIT.put(failKey, String(failedCount + 1), { expirationTtl: 600 });
      } catch {
        // Ignore KV quota error on failed auth logging
      }
    }
    return c.json({ error: 'unauthorized' }, 401);
  }

  await next();
}
