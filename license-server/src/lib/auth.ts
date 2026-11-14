import type { Context, Next } from 'hono';

type AdminEnv = {
  ADMIN_SECRET: string;
};

export async function requireAdmin(c: Context<{ Bindings: AdminEnv }>, next: Next) {
  const got = c.req.header('x-admin-secret');
  if (!got || got !== c.env.ADMIN_SECRET) {
    return c.json({ error: 'unauthorized' }, 401);
  }

  await next();
}
