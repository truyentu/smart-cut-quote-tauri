import { Hono } from 'hono';
import { activate } from './handlers/activate';
import { createLicense, listLicenses, revokeLic } from './handlers/admin';
import { verify } from './handlers/verify';
import { requireAdmin } from './lib/auth';

type Env = {
  DB: D1Database;
  RATELIMIT: KVNamespace;
  ED25519_PRIVATE_KEY: string;
  ED25519_PUBLIC_KEY: string;
  ADMIN_SECRET: string;
  LEASE_SECONDS?: string;
};

const app = new Hono<{ Bindings: Env }>();
app.get('/health', (c) => c.json({ ok: true }));
app.post('/activate', activate);
app.post('/verify', verify);
app.use('/admin/*', requireAdmin);
app.post('/admin/licenses', createLicense);
app.get('/admin/licenses', listLicenses);
app.post('/admin/licenses/:key/revoke', revokeLic);
export default app;
