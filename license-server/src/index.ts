import { Hono } from 'hono';

type Env = {
  DB: D1Database;
  RATELIMIT: KVNamespace;
  ED25519_PRIVATE_KEY: string;
  ED25519_PUBLIC_KEY: string;
  ADMIN_SECRET: string;
};

const app = new Hono<{ Bindings: Env }>();
app.get('/health', (c) => c.json({ ok: true }));
export default app;
