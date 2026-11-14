# Online License System Implementation Plan

> **For agentic workers:** Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Build an online-verified subscription license system for Smart Cut Quote, using Cloudflare Workers + D1 as the license server and Rust-side verification in the Tauri app with 14-day offline grace, 7-day trial, machine binding, and anti-crack hardening.

**Architecture:**
- **Server:** Cloudflare Worker (TypeScript) + D1 (SQLite) + KV (rate limit). Signs Ed25519 JWT "lease tokens" valid for 14 days on each successful `/verify`.
- **Client:** Rust module (`src-tauri/src/license/`) checks lease at startup + weekly, calls `/verify` over HTTPS, caches encrypted lease via DPAPI (Windows) / Keychain (macOS). UI shows activation screen on first run and a status badge.
- **Admin:** CLI tool (`tools/license-admin/`, Rust) that calls Worker admin endpoint with shared secret to create/list/revoke license keys.
- **Anti-crack:** Public key embedded in Rust binary (signature verify client-side), fingerprint binding, JS bundle obfuscation (javascript-obfuscator), random jitter on verify interval, integrity check on cache file.

**Tech Stack:**
- Worker: TypeScript, Wrangler, Hono (router), `@tsndr/cloudflare-worker-jwt` or `jose` for Ed25519
- D1: SQLite via Wrangler migrations
- Client Rust: `reqwest`, `ed25519-dalek`, `machine-uid`, `keyring` (or `windows-dpapi`), `serde_json`, `chrono`
- Client UI: React + MUI activation dialog
- Admin CLI: Rust, `clap`, `reqwest`

---

## File Structure

### Server (new repo `license-server/` or subfolder)
```
license-server/
├── wrangler.toml              # Worker config, D1 binding, secrets
├── package.json
├── tsconfig.json
├── src/
│   ├── index.ts               # Hono app, routes
│   ├── handlers/
│   │   ├── activate.ts        # POST /activate
│   │   ├── verify.ts          # POST /verify
│   │   └── admin.ts           # POST /admin/* (create/list/revoke)
│   ├── lib/
│   │   ├── jwt.ts             # Ed25519 sign/verify
│   │   ├── db.ts              # D1 queries
│   │   ├── auth.ts            # Admin secret check
│   │   └── fingerprint.ts     # fingerprint normalize
│   └── types.ts
├── migrations/
│   └── 0001_init.sql
└── test/
    ├── activate.test.ts
    ├── verify.test.ts
    └── admin.test.ts
```

### Client (Tauri app)
```
smart-cut-quote/src-tauri/src/license/
├── mod.rs                     # public API, state
├── hardware.rs                # machine fingerprint
├── api.rs                     # HTTP calls to Worker
├── verify.rs                  # JWT lease verification
├── storage.rs                 # encrypted cache read/write
├── scheduler.rs               # weekly check + jitter
└── error.rs

smart-cut-quote/src-tauri/src/commands/license.rs   # Tauri commands for UI
smart-cut-quote/src/components/License/
├── ActivationDialog.tsx
├── LicenseStatusBadge.tsx
└── TrialBanner.tsx
smart-cut-quote/src/services/licenseService.ts
```

### Admin CLI
```
tools/license-admin/
├── Cargo.toml
└── src/
    └── main.rs                # clap subcommands
```

---

## Task 1: Bootstrap Cloudflare Worker project

**Files:**
- Create: `license-server/package.json`
- Create: `license-server/wrangler.toml`
- Create: `license-server/tsconfig.json`
- Create: `license-server/src/index.ts`

- [ ] **Step 1: Init project**

```bash
mkdir -p license-server && cd license-server
npm init -y
npm install hono @tsndr/cloudflare-worker-jwt
npm install -D wrangler typescript @cloudflare/workers-types vitest @cloudflare/vitest-pool-workers
```

- [ ] **Step 2: Write `wrangler.toml`**

```toml
name = "smartcut-license"
main = "src/index.ts"
compatibility_date = "2025-01-01"

[[d1_databases]]
binding = "DB"
database_name = "smartcut_license"
database_id = "REPLACE_AFTER_CREATE"

[[kv_namespaces]]
binding = "RATELIMIT"
id = "REPLACE_AFTER_CREATE"

# Secrets set via `wrangler secret put`:
#   ED25519_PRIVATE_KEY  (base64)
#   ED25519_PUBLIC_KEY   (base64)
#   ADMIN_SECRET         (long random)
```

- [ ] **Step 3: Write minimal `src/index.ts`**

```ts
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
```

- [ ] **Step 4: Create D1 + KV**

```bash
npx wrangler d1 create smartcut_license
npx wrangler kv:namespace create RATELIMIT
# copy IDs into wrangler.toml
```

- [ ] **Step 5: Dev run & verify health**

```bash
npx wrangler dev
curl http://localhost:8787/health
```

Expected: `{"ok":true}`

- [ ] **Step 6: Commit**

```bash
git add license-server/
git commit -m "feat(license-server): bootstrap Cloudflare Worker project"
```

---

## Task 2: D1 schema

**Files:**
- Create: `license-server/migrations/0001_init.sql`

- [ ] **Step 1: Write migration SQL**

```sql
CREATE TABLE licenses (
  key TEXT PRIMARY KEY,              -- e.g. SCQ-XXXX-XXXX-XXXX-XXXX
  customer_email TEXT NOT NULL,
  customer_name TEXT,
  plan TEXT NOT NULL,                -- 'subscription_1y'
  max_machines INTEGER NOT NULL DEFAULT 1,
  issued_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  revoked INTEGER NOT NULL DEFAULT 0,
  notes TEXT
);

CREATE TABLE machines (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  license_key TEXT NOT NULL REFERENCES licenses(key) ON DELETE CASCADE,
  fingerprint TEXT NOT NULL,
  activated_at INTEGER NOT NULL,
  last_verified_at INTEGER,
  os TEXT,
  hostname TEXT,
  UNIQUE(license_key, fingerprint)
);
CREATE INDEX idx_machines_fp ON machines(fingerprint);

CREATE TABLE audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts INTEGER NOT NULL,
  event TEXT NOT NULL,               -- 'activate','verify','revoke','admin'
  license_key TEXT,
  fingerprint TEXT,
  ip TEXT,
  ok INTEGER NOT NULL,
  detail TEXT
);
CREATE INDEX idx_audit_key ON audit_log(license_key);
```

- [ ] **Step 2: Apply migration locally**

```bash
cd license-server
npx wrangler d1 migrations apply smartcut_license --local
```

- [ ] **Step 3: Verify tables**

```bash
npx wrangler d1 execute smartcut_license --local --command "SELECT name FROM sqlite_master WHERE type='table';"
```

Expected: `licenses`, `machines`, `audit_log` listed.

- [ ] **Step 4: Commit**

```bash
git add license-server/migrations/0001_init.sql
git commit -m "feat(license-server): add D1 schema"
```

---

## Task 3: Ed25519 key generation & JWT helpers

**Files:**
- Create: `license-server/scripts/gen-keys.ts`
- Create: `license-server/src/lib/jwt.ts`
- Create: `license-server/test/jwt.test.ts`

- [ ] **Step 1: Write `scripts/gen-keys.ts`**

```ts
import { webcrypto } from 'node:crypto';
const { subtle } = webcrypto;

const kp = await subtle.generateKey({ name: 'Ed25519' }, true, ['sign','verify']);
const pub = await subtle.exportKey('raw', kp.publicKey);
const pk  = await subtle.exportKey('pkcs8', kp.privateKey);
console.log('PUBLIC (base64) :', Buffer.from(pub).toString('base64'));
console.log('PRIVATE(base64) :', Buffer.from(pk).toString('base64'));
```

Run:

```bash
npx tsx scripts/gen-keys.ts
# save both outputs to password manager, then:
npx wrangler secret put ED25519_PRIVATE_KEY
npx wrangler secret put ED25519_PUBLIC_KEY
```

- [ ] **Step 2: Write failing test `test/jwt.test.ts`**

```ts
import { describe, it, expect } from 'vitest';
import { signLease, verifyLease } from '../src/lib/jwt';

describe('jwt', () => {
  it('signs and verifies a lease payload round-trip', async () => {
    const payload = { sub: 'KEY-1', fp: 'abc', iat: 100, exp: 200 };
    const token = await signLease(payload, PRIV_B64);
    const decoded = await verifyLease(token, PUB_B64);
    expect(decoded.sub).toBe('KEY-1');
    expect(decoded.fp).toBe('abc');
  });
});
```

(Provide `PRIV_B64` / `PUB_B64` test constants from the generator.)

- [ ] **Step 3: Run test to confirm failure**

```bash
cd license-server && npx vitest run test/jwt.test.ts
```

Expected: FAIL with "Cannot find module".

- [ ] **Step 4: Implement `src/lib/jwt.ts`**

```ts
export type LeasePayload = {
  sub: string;      // license key
  fp: string;       // machine fingerprint
  iat: number;      // issued unix sec
  exp: number;      // expires unix sec
  plan: string;
};

const b64urlEnc = (buf: ArrayBuffer) =>
  Buffer.from(buf).toString('base64').replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_');
const b64urlDec = (s: string) =>
  new Uint8Array(Buffer.from(s.replace(/-/g,'+').replace(/_/g,'/'), 'base64'));

async function importPriv(b64: string): Promise<CryptoKey> {
  const raw = Buffer.from(b64, 'base64');
  return crypto.subtle.importKey('pkcs8', raw, { name: 'Ed25519' }, false, ['sign']);
}
async function importPub(b64: string): Promise<CryptoKey> {
  const raw = Buffer.from(b64, 'base64');
  return crypto.subtle.importKey('raw', raw, { name: 'Ed25519' }, false, ['verify']);
}

export async function signLease(p: LeasePayload, privB64: string): Promise<string> {
  const header = { alg: 'EdDSA', typ: 'JWT' };
  const h = b64urlEnc(new TextEncoder().encode(JSON.stringify(header)).buffer);
  const b = b64urlEnc(new TextEncoder().encode(JSON.stringify(p)).buffer);
  const msg = new TextEncoder().encode(`${h}.${b}`);
  const key = await importPriv(privB64);
  const sig = await crypto.subtle.sign({ name: 'Ed25519' }, key, msg);
  return `${h}.${b}.${b64urlEnc(sig)}`;
}

export async function verifyLease(token: string, pubB64: string): Promise<LeasePayload> {
  const [h, b, s] = token.split('.');
  const key = await importPub(pubB64);
  const ok = await crypto.subtle.verify(
    { name: 'Ed25519' },
    key,
    b64urlDec(s),
    new TextEncoder().encode(`${h}.${b}`)
  );
  if (!ok) throw new Error('bad signature');
  return JSON.parse(new TextDecoder().decode(b64urlDec(b)));
}
```

- [ ] **Step 5: Run test to confirm pass**

```bash
npx vitest run test/jwt.test.ts
```

Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add license-server/
git commit -m "feat(license-server): add Ed25519 JWT sign/verify"
```

---

## Task 4: DB helpers

**Files:**
- Create: `license-server/src/lib/db.ts`
- Create: `license-server/test/db.test.ts`

- [ ] **Step 1: Write failing test**

```ts
import { describe, it, expect } from 'vitest';
import { env } from 'cloudflare:test';
import { getLicense, insertLicense, addMachine, countMachines } from '../src/lib/db';

describe('db', () => {
  it('inserts & reads license', async () => {
    await insertLicense(env.DB, {
      key: 'K1', email: 'a@b', plan: 'subscription_1y',
      maxMachines: 1, issuedAt: 1, expiresAt: 9999999999
    });
    const lic = await getLicense(env.DB, 'K1');
    expect(lic?.customer_email).toBe('a@b');
  });

  it('binds a machine to a license', async () => {
    await addMachine(env.DB, 'K1', 'fp-xyz', 'windows', 'pc1');
    expect(await countMachines(env.DB, 'K1')).toBe(1);
  });
});
```

- [ ] **Step 2: Run test, expect FAIL**

```bash
npx vitest run test/db.test.ts
```

- [ ] **Step 3: Implement `src/lib/db.ts`**

```ts
export type License = {
  key: string;
  customer_email: string;
  customer_name: string | null;
  plan: string;
  max_machines: number;
  issued_at: number;
  expires_at: number;
  revoked: number;
  notes: string | null;
};

export async function getLicense(db: D1Database, key: string): Promise<License | null> {
  return db.prepare('SELECT * FROM licenses WHERE key = ?').bind(key).first<License>();
}

export async function insertLicense(db: D1Database, l: {
  key: string; email: string; name?: string; plan: string;
  maxMachines: number; issuedAt: number; expiresAt: number; notes?: string;
}) {
  await db.prepare(
    `INSERT INTO licenses (key,customer_email,customer_name,plan,max_machines,issued_at,expires_at,notes)
     VALUES (?,?,?,?,?,?,?,?)`
  ).bind(l.key, l.email, l.name ?? null, l.plan, l.maxMachines, l.issuedAt, l.expiresAt, l.notes ?? null).run();
}

export async function getMachine(db: D1Database, key: string, fp: string) {
  return db.prepare('SELECT * FROM machines WHERE license_key = ? AND fingerprint = ?')
    .bind(key, fp).first();
}

export async function addMachine(db: D1Database, key: string, fp: string, os: string, hostname: string) {
  const now = Math.floor(Date.now()/1000);
  await db.prepare(
    `INSERT INTO machines (license_key,fingerprint,activated_at,last_verified_at,os,hostname)
     VALUES (?,?,?,?,?,?)`
  ).bind(key, fp, now, now, os, hostname).run();
}

export async function touchMachine(db: D1Database, key: string, fp: string) {
  await db.prepare(
    'UPDATE machines SET last_verified_at = ? WHERE license_key=? AND fingerprint=?'
  ).bind(Math.floor(Date.now()/1000), key, fp).run();
}

export async function countMachines(db: D1Database, key: string): Promise<number> {
  const r = await db.prepare('SELECT COUNT(*) AS c FROM machines WHERE license_key=?')
    .bind(key).first<{ c: number }>();
  return r?.c ?? 0;
}

export async function revokeLicense(db: D1Database, key: string) {
  await db.prepare('UPDATE licenses SET revoked=1 WHERE key=?').bind(key).run();
}

export async function audit(db: D1Database, event: string, ok: boolean,
  key: string|null, fp: string|null, ip: string|null, detail: string) {
  await db.prepare(
    `INSERT INTO audit_log (ts,event,license_key,fingerprint,ip,ok,detail)
     VALUES (?,?,?,?,?,?,?)`
  ).bind(Math.floor(Date.now()/1000), event, key, fp, ip, ok ? 1 : 0, detail).run();
}
```

- [ ] **Step 4: Test passes**

```bash
npx vitest run test/db.test.ts
```

- [ ] **Step 5: Commit**

```bash
git commit -am "feat(license-server): add D1 helpers"
```

---

## Task 5: `/activate` endpoint

**Files:**
- Create: `license-server/src/handlers/activate.ts`
- Modify: `license-server/src/index.ts`
- Create: `license-server/test/activate.test.ts`

- [ ] **Step 1: Write failing test**

```ts
import { describe, it, expect } from 'vitest';
import { env, SELF } from 'cloudflare:test';

describe('POST /activate', () => {
  it('activates fresh license + binds machine + returns lease', async () => {
    // seed a license
    await env.DB.prepare(
      `INSERT INTO licenses (key,customer_email,plan,max_machines,issued_at,expires_at)
       VALUES ('K-OK','x@y','subscription_1y',1,1,9999999999)`
    ).run();

    const res = await SELF.fetch('http://x/activate', {
      method: 'POST',
      body: JSON.stringify({ key: 'K-OK', fingerprint: 'fp1', os: 'windows', hostname: 'pc' }),
      headers: { 'content-type': 'application/json' }
    });
    expect(res.status).toBe(200);
    const j = await res.json<any>();
    expect(j.lease).toMatch(/\./);
  });

  it('rejects unknown key', async () => {
    const res = await SELF.fetch('http://x/activate', {
      method: 'POST',
      body: JSON.stringify({ key: 'NOPE', fingerprint: 'fp' }),
      headers: { 'content-type': 'application/json' }
    });
    expect(res.status).toBe(404);
  });

  it('rejects when max_machines exceeded', async () => {
    await env.DB.prepare(
      `INSERT INTO licenses (key,customer_email,plan,max_machines,issued_at,expires_at)
       VALUES ('K-1','x@y','subscription_1y',1,1,9999999999)`
    ).run();
    await env.DB.prepare(
      `INSERT INTO machines (license_key,fingerprint,activated_at) VALUES ('K-1','fpA',1)`
    ).run();
    const res = await SELF.fetch('http://x/activate', {
      method: 'POST',
      body: JSON.stringify({ key: 'K-1', fingerprint: 'fpB' }),
      headers: { 'content-type': 'application/json' }
    });
    expect(res.status).toBe(409);
  });
});
```

- [ ] **Step 2: Run to confirm FAIL.**

- [ ] **Step 3: Implement `src/handlers/activate.ts`**

```ts
import { Context } from 'hono';
import { getLicense, getMachine, addMachine, countMachines, audit } from '../lib/db';
import { signLease } from '../lib/jwt';

const LEASE_DAYS = 14;

export async function activate(c: Context) {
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
  const now = Math.floor(Date.now() / 1000);
  if (lic.expires_at < now) {
    await audit(c.env.DB, 'activate', false, lic.key, body.fingerprint, ip, 'expired');
    return c.json({ error: 'expired' }, 403);
  }

  const existing = await getMachine(c.env.DB, lic.key, body.fingerprint);
  if (!existing) {
    const n = await countMachines(c.env.DB, lic.key);
    if (n >= lic.max_machines) {
      await audit(c.env.DB, 'activate', false, lic.key, body.fingerprint, ip, 'max_machines');
      return c.json({ error: 'max machines reached' }, 409);
    }
    await addMachine(c.env.DB, lic.key, body.fingerprint, body.os ?? '', body.hostname ?? '');
  }

  const exp = Math.min(now + LEASE_DAYS * 86400, lic.expires_at);
  const lease = await signLease(
    { sub: lic.key, fp: body.fingerprint, iat: now, exp, plan: lic.plan },
    c.env.ED25519_PRIVATE_KEY
  );
  await audit(c.env.DB, 'activate', true, lic.key, body.fingerprint, ip, 'ok');
  return c.json({ lease, expires_at: exp, license_expires_at: lic.expires_at });
}
```

- [ ] **Step 4: Wire route in `src/index.ts`**

```ts
import { activate } from './handlers/activate';
app.post('/activate', activate);
```

- [ ] **Step 5: Test passes**

```bash
npx vitest run test/activate.test.ts
```

- [ ] **Step 6: Commit**

```bash
git commit -am "feat(license-server): /activate endpoint"
```

---

## Task 6: `/verify` endpoint

**Files:**
- Create: `license-server/src/handlers/verify.ts`
- Modify: `license-server/src/index.ts`
- Create: `license-server/test/verify.test.ts`

- [ ] **Step 1: Write failing test**

```ts
import { describe, it, expect } from 'vitest';
import { env, SELF } from 'cloudflare:test';

describe('POST /verify', () => {
  it('reissues lease for bound machine', async () => {
    await env.DB.prepare(
      `INSERT INTO licenses (key,customer_email,plan,max_machines,issued_at,expires_at)
       VALUES ('V-1','x@y','subscription_1y',1,1,9999999999)`
    ).run();
    await env.DB.prepare(
      `INSERT INTO machines (license_key,fingerprint,activated_at) VALUES ('V-1','fp',1)`
    ).run();
    const res = await SELF.fetch('http://x/verify', {
      method: 'POST',
      body: JSON.stringify({ key: 'V-1', fingerprint: 'fp' }),
      headers: { 'content-type': 'application/json' }
    });
    expect(res.status).toBe(200);
    expect((await res.json<any>()).lease).toBeTruthy();
  });

  it('rejects unbound fingerprint', async () => {
    const res = await SELF.fetch('http://x/verify', {
      method: 'POST',
      body: JSON.stringify({ key: 'V-1', fingerprint: 'other' }),
      headers: { 'content-type': 'application/json' }
    });
    expect(res.status).toBe(403);
  });
});
```

- [ ] **Step 2: Implement `src/handlers/verify.ts`**

```ts
import { Context } from 'hono';
import { getLicense, getMachine, touchMachine, audit } from '../lib/db';
import { signLease } from '../lib/jwt';

const LEASE_DAYS = 14;

export async function verify(c: Context) {
  const ip = c.req.header('cf-connecting-ip') ?? null;
  const body = await c.req.json<{ key: string; fingerprint: string }>();
  if (!body?.key || !body?.fingerprint) return c.json({ error: 'missing' }, 400);

  // basic rate-limit: 20 verifies / 10min per key
  const rlKey = `rl:${body.key}`;
  const cnt = parseInt((await c.env.RATELIMIT.get(rlKey)) ?? '0', 10) + 1;
  await c.env.RATELIMIT.put(rlKey, String(cnt), { expirationTtl: 600 });
  if (cnt > 20) return c.json({ error: 'rate limited' }, 429);

  const lic = await getLicense(c.env.DB, body.key);
  if (!lic || lic.revoked) {
    await audit(c.env.DB, 'verify', false, body.key, body.fingerprint, ip, 'bad_license');
    return c.json({ error: 'invalid' }, 403);
  }
  const now = Math.floor(Date.now() / 1000);
  if (lic.expires_at < now) {
    await audit(c.env.DB, 'verify', false, lic.key, body.fingerprint, ip, 'expired');
    return c.json({ error: 'expired' }, 403);
  }
  const m = await getMachine(c.env.DB, lic.key, body.fingerprint);
  if (!m) {
    await audit(c.env.DB, 'verify', false, lic.key, body.fingerprint, ip, 'unbound');
    return c.json({ error: 'unbound' }, 403);
  }
  await touchMachine(c.env.DB, lic.key, body.fingerprint);
  const exp = Math.min(now + LEASE_DAYS * 86400, lic.expires_at);
  const lease = await signLease(
    { sub: lic.key, fp: body.fingerprint, iat: now, exp, plan: lic.plan },
    c.env.ED25519_PRIVATE_KEY
  );
  await audit(c.env.DB, 'verify', true, lic.key, body.fingerprint, ip, 'ok');
  return c.json({ lease, expires_at: exp, license_expires_at: lic.expires_at });
}
```

- [ ] **Step 3: Wire route & test pass**

```ts
import { verify } from './handlers/verify';
app.post('/verify', verify);
```

```bash
npx vitest run test/verify.test.ts
```

- [ ] **Step 4: Commit**

```bash
git commit -am "feat(license-server): /verify endpoint with rate limit"
```

---

## Task 7: Admin endpoints

**Files:**
- Create: `license-server/src/handlers/admin.ts`
- Create: `license-server/src/lib/auth.ts`
- Create: `license-server/test/admin.test.ts`

- [ ] **Step 1: Write failing test**

```ts
import { describe, it, expect } from 'vitest';
import { env, SELF } from 'cloudflare:test';

const H = { 'content-type':'application/json', 'x-admin-secret': env.ADMIN_SECRET };

describe('admin', () => {
  it('creates a license', async () => {
    const res = await SELF.fetch('http://x/admin/licenses', {
      method: 'POST', headers: H,
      body: JSON.stringify({ email: 'c@d', plan: 'subscription_1y', days: 365, max_machines: 1 }),
    });
    expect(res.status).toBe(200);
    const j = await res.json<any>();
    expect(j.key).toMatch(/^SCQ-/);
  });
  it('rejects missing secret', async () => {
    const res = await SELF.fetch('http://x/admin/licenses', { method: 'POST' });
    expect(res.status).toBe(401);
  });
  it('revokes a license', async () => {
    await env.DB.prepare(`INSERT INTO licenses (key,customer_email,plan,max_machines,issued_at,expires_at) VALUES ('R-1','e','p',1,1,9999999999)`).run();
    const res = await SELF.fetch('http://x/admin/licenses/R-1/revoke', { method: 'POST', headers: H });
    expect(res.status).toBe(200);
  });
});
```

- [ ] **Step 2: Implement `src/lib/auth.ts`**

```ts
import { Context, Next } from 'hono';
export async function requireAdmin(c: Context, next: Next) {
  const got = c.req.header('x-admin-secret');
  if (!got || got !== c.env.ADMIN_SECRET) return c.json({ error: 'unauthorized' }, 401);
  await next();
}
```

- [ ] **Step 3: Implement `src/handlers/admin.ts`**

```ts
import { Context } from 'hono';
import { insertLicense, revokeLicense, audit } from '../lib/db';

function newKey(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const grp = () => Array.from({ length: 4 }, () =>
    alphabet[Math.floor(Math.random()*alphabet.length)]).join('');
  return `SCQ-${grp()}-${grp()}-${grp()}-${grp()}`;
}

export async function createLicense(c: Context) {
  const b = await c.req.json<{ email: string; name?: string; plan: string; days: number; max_machines: number; notes?: string }>();
  const now = Math.floor(Date.now()/1000);
  const key = newKey();
  await insertLicense(c.env.DB, {
    key, email: b.email, name: b.name, plan: b.plan,
    maxMachines: b.max_machines, issuedAt: now,
    expiresAt: now + b.days * 86400, notes: b.notes,
  });
  await audit(c.env.DB, 'admin', true, key, null, c.req.header('cf-connecting-ip') ?? null, 'create');
  return c.json({ key });
}

export async function listLicenses(c: Context) {
  const r = await c.env.DB.prepare('SELECT * FROM licenses ORDER BY issued_at DESC LIMIT 200').all();
  return c.json({ items: r.results });
}

export async function revokeLic(c: Context) {
  const key = c.req.param('key');
  await revokeLicense(c.env.DB, key);
  await audit(c.env.DB, 'admin', true, key, null, c.req.header('cf-connecting-ip') ?? null, 'revoke');
  return c.json({ ok: true });
}
```

- [ ] **Step 4: Wire routes**

```ts
import { requireAdmin } from './lib/auth';
import { createLicense, listLicenses, revokeLic } from './handlers/admin';
app.use('/admin/*', requireAdmin);
app.post('/admin/licenses', createLicense);
app.get('/admin/licenses', listLicenses);
app.post('/admin/licenses/:key/revoke', revokeLic);
```

- [ ] **Step 5: Test + commit**

```bash
npx vitest run
git commit -am "feat(license-server): admin create/list/revoke"
```

---

## Task 8: Deploy Worker

- [ ] **Step 1: Set secrets**

```bash
cd license-server
npx wrangler secret put ED25519_PRIVATE_KEY
npx wrangler secret put ED25519_PUBLIC_KEY
npx wrangler secret put ADMIN_SECRET
```

- [ ] **Step 2: Apply migration remote**

```bash
npx wrangler d1 migrations apply smartcut_license --remote
```

- [ ] **Step 3: Deploy**

```bash
npx wrangler deploy
# note the production URL, e.g. https://smartcut-license.<acct>.workers.dev
```

- [ ] **Step 4: Smoke test**

```bash
curl https://smartcut-license.<acct>.workers.dev/health
```

Expected: `{"ok":true}`.

- [ ] **Step 5: Commit deploy notes**

Add prod URL to `license-server/README.md`, commit.

---

## Task 9: Rust client — hardware fingerprint

**Files:**
- Modify: `smart-cut-quote/src-tauri/Cargo.toml`
- Create: `smart-cut-quote/src-tauri/src/license/mod.rs`
- Create: `smart-cut-quote/src-tauri/src/license/hardware.rs`

- [ ] **Step 1: Add dependencies to `Cargo.toml`**

```toml
[dependencies]
# ...existing...
machine-uid = "0.5"
sha2 = "0.10"
ed25519-dalek = { version = "2", features = ["pkcs8"] }
base64 = "0.22"
reqwest = { version = "0.12", default-features = false, features = ["json","rustls-tls"] }
tokio = { version = "1", features = ["rt-multi-thread","macros","time"] }
hostname = "0.4"
keyring = "3"
hex = "0.4"
```

- [ ] **Step 2: Write `src/license/hardware.rs`**

```rust
use sha2::{Sha256, Digest};

/// Stable machine fingerprint. Combines machine-uid + OS + hostname then sha256.
pub fn fingerprint() -> anyhow::Result<String> {
    let uid = machine_uid::get().map_err(|e| anyhow::anyhow!("machine uid: {e}"))?;
    let host = hostname::get()?.to_string_lossy().to_string();
    let os = std::env::consts::OS.to_string();
    let mut h = Sha256::new();
    h.update(uid.as_bytes());
    h.update(b"|");
    h.update(host.as_bytes());
    h.update(b"|");
    h.update(os.as_bytes());
    Ok(hex::encode(h.finalize()))
}

pub fn os_name() -> &'static str { std::env::consts::OS }
pub fn host_name() -> String { hostname::get().map(|s| s.to_string_lossy().into()).unwrap_or_default() }
```

- [ ] **Step 3: Write `src/license/mod.rs` (skeleton)**

```rust
pub mod hardware;
pub mod storage;
pub mod verify;
pub mod api;
pub mod scheduler;
pub mod error;

pub use error::LicenseError;
```

- [ ] **Step 4: Unit test**

Create `src/license/hardware_test.rs` (or inline `#[cfg(test)]`):

```rust
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn fingerprint_is_64_hex() {
        let fp = fingerprint().unwrap();
        assert_eq!(fp.len(), 64);
        assert!(fp.chars().all(|c| c.is_ascii_hexdigit()));
    }
}
```

- [ ] **Step 5: Run**

```bash
cd smart-cut-quote/src-tauri
cargo test -p smart-cut-quote license::hardware
```

Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git commit -am "feat(license): hardware fingerprint module"
```

---

## Task 10: Rust client — JWT lease verification

**Files:**
- Create: `smart-cut-quote/src-tauri/src/license/verify.rs`
- Create: `smart-cut-quote/src-tauri/src/license/error.rs`
- Create: `smart-cut-quote/src-tauri/public_key.bin` (embedded)

- [ ] **Step 1: Convert server pub key to raw bytes**

Run once (Node or tsx):

```ts
import fs from 'node:fs';
const b64 = 'PASTE_PUBLIC_B64';
fs.writeFileSync('public_key.bin', Buffer.from(b64, 'base64'));
```

Place `public_key.bin` at `smart-cut-quote/src-tauri/public_key.bin`.

- [ ] **Step 2: Write `error.rs`**

```rust
use thiserror::Error;

#[derive(Debug, Error)]
pub enum LicenseError {
    #[error("invalid lease")]
    BadLease,
    #[error("expired")]
    Expired,
    #[error("fingerprint mismatch")]
    FpMismatch,
    #[error("offline grace exceeded")]
    OfflineExceeded,
    #[error("network: {0}")]
    Network(String),
    #[error("io: {0}")]
    Io(#[from] std::io::Error),
    #[error("other: {0}")]
    Other(String),
}
```

Add `thiserror = "1"` to `Cargo.toml`.

- [ ] **Step 3: Write failing test `verify.rs`**

```rust
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rejects_malformed_token() {
        let e = verify_lease("not.a.jwt", "fp-x").unwrap_err();
        assert!(matches!(e, LicenseError::BadLease));
    }
}
```

- [ ] **Step 4: Implement `verify.rs`**

```rust
use crate::license::LicenseError;
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use ed25519_dalek::{Signature, VerifyingKey, Verifier};
use serde::Deserialize;

const PUBLIC_KEY_BYTES: &[u8] = include_bytes!("../../public_key.bin");

#[derive(Debug, Deserialize, Clone)]
pub struct LeaseClaims {
    pub sub: String,
    pub fp: String,
    pub iat: i64,
    pub exp: i64,
    pub plan: String,
}

pub fn verify_lease(token: &str, expected_fp: &str) -> Result<LeaseClaims, LicenseError> {
    let parts: Vec<&str> = token.split('.').collect();
    if parts.len() != 3 { return Err(LicenseError::BadLease); }
    let signed = format!("{}.{}", parts[0], parts[1]);
    let sig_b = URL_SAFE_NO_PAD.decode(parts[2]).map_err(|_| LicenseError::BadLease)?;
    let sig = Signature::from_slice(&sig_b).map_err(|_| LicenseError::BadLease)?;

    let pk_arr: [u8; 32] = PUBLIC_KEY_BYTES.try_into().map_err(|_| LicenseError::BadLease)?;
    let vk = VerifyingKey::from_bytes(&pk_arr).map_err(|_| LicenseError::BadLease)?;
    vk.verify(signed.as_bytes(), &sig).map_err(|_| LicenseError::BadLease)?;

    let payload_b = URL_SAFE_NO_PAD.decode(parts[1]).map_err(|_| LicenseError::BadLease)?;
    let claims: LeaseClaims = serde_json::from_slice(&payload_b).map_err(|_| LicenseError::BadLease)?;

    let now = chrono::Utc::now().timestamp();
    if claims.exp < now { return Err(LicenseError::Expired); }
    if claims.fp != expected_fp { return Err(LicenseError::FpMismatch); }
    Ok(claims)
}
```

- [ ] **Step 5: Test**

```bash
cargo test -p smart-cut-quote license::verify
```

Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git commit -am "feat(license): client-side Ed25519 lease verification"
```

---

## Task 11: Rust client — encrypted storage

**Files:**
- Create: `smart-cut-quote/src-tauri/src/license/storage.rs`

- [ ] **Step 1: Write `storage.rs`**

```rust
use crate::license::LicenseError;
use keyring::Entry;
use serde::{Serialize, Deserialize};

const SERVICE: &str = "smartcut-quote";
const ACCOUNT: &str = "license-cache";

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct LicenseCache {
    pub key: String,
    pub lease: String,          // JWT
    pub fingerprint: String,
    pub last_verified_ts: i64,  // unix sec
    pub lease_exp_ts: i64,
    pub license_exp_ts: i64,
}

fn entry() -> Result<Entry, LicenseError> {
    Entry::new(SERVICE, ACCOUNT).map_err(|e| LicenseError::Other(format!("keyring: {e}")))
}

pub fn save(cache: &LicenseCache) -> Result<(), LicenseError> {
    let json = serde_json::to_string(cache).map_err(|e| LicenseError::Other(e.to_string()))?;
    entry()?.set_password(&json).map_err(|e| LicenseError::Other(format!("keyring set: {e}")))?;
    Ok(())
}

pub fn load() -> Result<Option<LicenseCache>, LicenseError> {
    match entry()?.get_password() {
        Ok(s) => Ok(serde_json::from_str(&s).ok()),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(LicenseError::Other(format!("keyring get: {e}"))),
    }
}

pub fn clear() -> Result<(), LicenseError> {
    let _ = entry()?.delete_credential();
    Ok(())
}
```

- [ ] **Step 2: Smoke test (gated behind feature to avoid polluting keyring in CI)**

```rust
#[cfg(test)]
#[cfg(feature = "keyring-smoke")]
mod tests {
    use super::*;
    #[test]
    fn roundtrip() {
        let c = LicenseCache {
            key: "K".into(), lease: "L".into(), fingerprint: "F".into(),
            last_verified_ts: 1, lease_exp_ts: 2, license_exp_ts: 3,
        };
        save(&c).unwrap();
        let got = load().unwrap().unwrap();
        assert_eq!(got.key, "K");
        clear().unwrap();
    }
}
```

- [ ] **Step 3: Commit**

```bash
git commit -am "feat(license): encrypted cache via OS keyring/DPAPI"
```

---

## Task 12: Rust client — HTTP API

**Files:**
- Create: `smart-cut-quote/src-tauri/src/license/api.rs`

- [ ] **Step 1: Write `api.rs`**

```rust
use crate::license::LicenseError;
use serde::{Deserialize, Serialize};

const BASE: &str = env!("LICENSE_SERVER_URL", "set LICENSE_SERVER_URL at build time");

#[derive(Serialize)]
struct ActivateReq<'a> { key: &'a str, fingerprint: &'a str, os: &'a str, hostname: &'a str }
#[derive(Serialize)]
struct VerifyReq<'a> { key: &'a str, fingerprint: &'a str }

#[derive(Deserialize, Debug, Clone)]
pub struct LeaseResp {
    pub lease: String,
    pub expires_at: i64,
    pub license_expires_at: i64,
}

fn client() -> Result<reqwest::Client, LicenseError> {
    reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(15))
        .user_agent(concat!("smartcut/", env!("CARGO_PKG_VERSION")))
        .build()
        .map_err(|e| LicenseError::Network(e.to_string()))
}

pub async fn activate(key: &str, fp: &str, os: &str, host: &str) -> Result<LeaseResp, LicenseError> {
    let r = client()?.post(format!("{BASE}/activate"))
        .json(&ActivateReq { key, fingerprint: fp, os, hostname: host })
        .send().await.map_err(|e| LicenseError::Network(e.to_string()))?;
    if !r.status().is_success() {
        return Err(LicenseError::Network(format!("activate status {}", r.status())));
    }
    r.json::<LeaseResp>().await.map_err(|e| LicenseError::Network(e.to_string()))
}

pub async fn verify(key: &str, fp: &str) -> Result<LeaseResp, LicenseError> {
    let r = client()?.post(format!("{BASE}/verify"))
        .json(&VerifyReq { key, fingerprint: fp })
        .send().await.map_err(|e| LicenseError::Network(e.to_string()))?;
    if !r.status().is_success() {
        return Err(LicenseError::Network(format!("verify status {}", r.status())));
    }
    r.json::<LeaseResp>().await.map_err(|e| LicenseError::Network(e.to_string()))
}
```

- [ ] **Step 2: Set build env**

In `smart-cut-quote/src-tauri/build.rs`:

```rust
fn main() {
    if std::env::var("LICENSE_SERVER_URL").is_err() {
        println!("cargo:rustc-env=LICENSE_SERVER_URL=https://smartcut-license.<acct>.workers.dev");
    }
    tauri_build::build();
}
```

- [ ] **Step 3: Commit**

```bash
git commit -am "feat(license): HTTP client for activate/verify"
```

---

## Task 13: Rust client — scheduler & state

**Files:**
- Create: `smart-cut-quote/src-tauri/src/license/scheduler.rs`
- Modify: `smart-cut-quote/src-tauri/src/license/mod.rs`

- [ ] **Step 1: Add state & policy in `mod.rs`**

```rust
use std::sync::Mutex;
use once_cell::sync::Lazy;
use serde::Serialize;

pub const OFFLINE_GRACE_SECS: i64 = 14 * 86400; // 14 days
pub const TRIAL_SECS: i64 = 7 * 86400;          // 7 days

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "state")]
pub enum LicenseState {
    Trial { ends_at: i64 },
    Active { license_key: String, lease_exp: i64, license_exp: i64 },
    Grace  { license_key: String, last_verified: i64, deadline: i64 },
    Expired,
    NotActivated,
    Blocked { reason: String },
}

pub static STATE: Lazy<Mutex<LicenseState>> = Lazy::new(|| Mutex::new(LicenseState::NotActivated));

pub fn set_state(s: LicenseState) {
    *STATE.lock().unwrap() = s;
}
pub fn get_state() -> LicenseState {
    STATE.lock().unwrap().clone()
}
```

Add `once_cell = "1"` dependency.

- [ ] **Step 2: Write `scheduler.rs`**

```rust
use crate::license::{api, hardware, storage, verify, set_state, LicenseState};
use chrono::Utc;
use rand::Rng;
use std::time::Duration;

const CHECK_INTERVAL_SECS: u64 = 7 * 86400;  // ~7 days
const JITTER_SECS: u64 = 3600;               // +/- 1h

pub async fn startup_check() {
    let fp = match hardware::fingerprint() { Ok(s) => s, Err(_) => { set_state(LicenseState::NotActivated); return; } };
    let cache = match storage::load() { Ok(Some(c)) => c, _ => { set_state(LicenseState::NotActivated); return; } };

    let now = Utc::now().timestamp();

    // 1. try online verify
    if let Ok(resp) = api::verify(&cache.key, &fp).await {
        if let Ok(_claims) = verify::verify_lease(&resp.lease, &fp) {
            let new_cache = storage::LicenseCache {
                key: cache.key.clone(),
                lease: resp.lease,
                fingerprint: fp.clone(),
                last_verified_ts: now,
                lease_exp_ts: resp.expires_at,
                license_exp_ts: resp.license_expires_at,
            };
            let _ = storage::save(&new_cache);
            set_state(LicenseState::Active {
                license_key: cache.key, lease_exp: resp.expires_at, license_exp: resp.license_expires_at
            });
            return;
        }
    }

    // 2. offline: trust cached lease if signature & fp OK & not expired
    if let Ok(claims) = verify::verify_lease(&cache.lease, &fp) {
        let deadline = cache.last_verified_ts + super::OFFLINE_GRACE_SECS;
        if now <= deadline && now <= claims.exp {
            set_state(LicenseState::Grace {
                license_key: cache.key, last_verified: cache.last_verified_ts, deadline,
            });
            return;
        }
    }

    set_state(LicenseState::Blocked { reason: "offline grace exceeded".into() });
}

pub fn spawn_weekly_checker() {
    tokio::spawn(async {
        loop {
            let jitter = rand::thread_rng().gen_range(0..JITTER_SECS);
            tokio::time::sleep(Duration::from_secs(CHECK_INTERVAL_SECS + jitter)).await;
            startup_check().await;
        }
    });
}
```

- [ ] **Step 3: Commit**

```bash
git commit -am "feat(license): startup + weekly scheduler with 14d offline grace"
```

---

## Task 14: Trial logic

**Files:**
- Modify: `smart-cut-quote/src-tauri/src/license/mod.rs`
- Modify: `smart-cut-quote/src-tauri/src/license/scheduler.rs`

- [ ] **Step 1: Add trial bookkeeping**

Store `trial_started_ts` in keyring entry `trial-info` (same storage pattern). Add:

```rust
// storage.rs additions
const TRIAL_ACCOUNT: &str = "trial-info";
pub fn save_trial_start(ts: i64) -> Result<(), LicenseError> {
    Entry::new(SERVICE, TRIAL_ACCOUNT)?.set_password(&ts.to_string())
        .map_err(|e| LicenseError::Other(e.to_string()))?;
    Ok(())
}
pub fn load_trial_start() -> Result<Option<i64>, LicenseError> {
    match Entry::new(SERVICE, TRIAL_ACCOUNT)?.get_password() {
        Ok(s) => Ok(s.parse().ok()),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(LicenseError::Other(e.to_string())),
    }
}
```

- [ ] **Step 2: Update `startup_check` path when no license cache**

In `scheduler.rs`, replace the `NotActivated` return with:

```rust
// no license cache → trial flow
let started = storage::load_trial_start().ok().flatten().unwrap_or_else(|| {
    let ts = Utc::now().timestamp();
    let _ = storage::save_trial_start(ts);
    ts
});
let ends_at = started + super::TRIAL_SECS;
if Utc::now().timestamp() <= ends_at {
    set_state(LicenseState::Trial { ends_at });
} else {
    set_state(LicenseState::NotActivated);
}
```

Apply in both "no cache" and the top-level `cache=None` branch.

- [ ] **Step 3: Commit**

```bash
git commit -am "feat(license): 7-day trial before activation required"
```

---

## Task 15: Tauri commands + app integration

**Files:**
- Create: `smart-cut-quote/src-tauri/src/commands/license.rs`
- Modify: `smart-cut-quote/src-tauri/src/commands/mod.rs`
- Modify: `smart-cut-quote/src-tauri/src/lib.rs`

- [ ] **Step 1: Write `commands/license.rs`**

```rust
use crate::license::{self, api, hardware, storage, verify, LicenseState};
use chrono::Utc;

#[tauri::command]
pub fn license_state() -> LicenseState {
    license::get_state()
}

#[tauri::command]
pub async fn license_activate(key: String) -> Result<LicenseState, String> {
    let key = key.trim().to_string();
    let fp = hardware::fingerprint().map_err(|e| e.to_string())?;
    let os = hardware::os_name();
    let host = hardware::host_name();
    let resp = api::activate(&key, &fp, os, &host).await.map_err(|e| e.to_string())?;
    verify::verify_lease(&resp.lease, &fp).map_err(|e| e.to_string())?;
    let now = Utc::now().timestamp();
    storage::save(&storage::LicenseCache {
        key: key.clone(),
        lease: resp.lease,
        fingerprint: fp,
        last_verified_ts: now,
        lease_exp_ts: resp.expires_at,
        license_exp_ts: resp.license_expires_at,
    }).map_err(|e| e.to_string())?;
    license::set_state(LicenseState::Active {
        license_key: key,
        lease_exp: resp.expires_at,
        license_exp: resp.license_expires_at,
    });
    Ok(license::get_state())
}

#[tauri::command]
pub async fn license_recheck() -> Result<LicenseState, String> {
    license::scheduler::startup_check().await;
    Ok(license::get_state())
}

#[tauri::command]
pub fn license_deactivate() -> Result<(), String> {
    storage::clear().map_err(|e| e.to_string())?;
    license::set_state(LicenseState::NotActivated);
    Ok(())
}
```

- [ ] **Step 2: Register in `commands/mod.rs`**

```rust
pub mod license;
```

- [ ] **Step 3: Register in `lib.rs`**

```rust
mod license as license_mod; // if needed; otherwise `mod license;`
```

Add `mod license;` at top, then in the Tauri builder:

```rust
.invoke_handler(tauri::generate_handler![
    /* existing */
    commands::license::license_state,
    commands::license::license_activate,
    commands::license::license_recheck,
    commands::license::license_deactivate,
])
.setup(|app| {
    tauri::async_runtime::spawn(async move {
        license::scheduler::startup_check().await;
        license::scheduler::spawn_weekly_checker();
    });
    Ok(())
})
```

- [ ] **Step 4: Build**

```bash
cd smart-cut-quote
export PATH="/c/Users/brand/.cargo/bin:$PATH"
npm run tauri build --  --debug
```

Expected: compiles clean.

- [ ] **Step 5: Commit**

```bash
git commit -am "feat(license): Tauri commands and startup wiring"
```

---

## Task 16: UI — activation dialog & gating

**Files:**
- Create: `smart-cut-quote/src/services/licenseService.ts`
- Create: `smart-cut-quote/src/components/License/ActivationDialog.tsx`
- Create: `smart-cut-quote/src/components/License/LicenseStatusBadge.tsx`
- Create: `smart-cut-quote/src/components/License/TrialBanner.tsx`
- Modify: `smart-cut-quote/src/App.tsx`
- Modify: `smart-cut-quote/src/i18n/locales/vi.ts` + `en.ts`

- [ ] **Step 1: Add i18n keys**

In `vi.ts` and `en.ts` under a new `license` namespace:

```ts
license: {
  activationTitle: 'Kích hoạt bản quyền',
  activationDesc: 'Nhập key bản quyền để sử dụng phần mềm',
  enterKey: 'Key bản quyền',
  activate: 'Kích hoạt',
  trialBanner: 'Bản dùng thử còn {days} ngày',
  trialExpired: 'Hết bản dùng thử — vui lòng kích hoạt',
  statusActive: 'Đã kích hoạt',
  statusGrace: 'Offline — còn {days} ngày',
  statusExpired: 'Hết hạn',
  statusBlocked: 'Bị khóa: {reason}',
  invalidKey: 'Key không hợp lệ hoặc đã hết hạn',
  recheck: 'Kiểm tra lại',
  deactivate: 'Hủy kích hoạt',
}
```

(Tương ứng tiếng Anh trong `en.ts`.)

- [ ] **Step 2: Write `licenseService.ts`**

```ts
import { invoke } from '@tauri-apps/api/core';

export type LicenseState =
  | { state: 'Trial'; ends_at: number }
  | { state: 'Active'; license_key: string; lease_exp: number; license_exp: number }
  | { state: 'Grace'; license_key: string; last_verified: number; deadline: number }
  | { state: 'Expired' }
  | { state: 'NotActivated' }
  | { state: 'Blocked'; reason: string };

export const getLicenseState = () => invoke<LicenseState>('license_state');
export const activateLicense = (key: string) => invoke<LicenseState>('license_activate', { key });
export const recheckLicense  = () => invoke<LicenseState>('license_recheck');
export const deactivateLicense = () => invoke<void>('license_deactivate');
```

- [ ] **Step 3: Write `ActivationDialog.tsx`**

```tsx
import { useState } from 'react';
import { Dialog, DialogTitle, DialogContent, DialogActions, TextField, Button, Alert } from '@mui/material';
import { activateLicense, LicenseState } from '../../services/licenseService';
import { useI18n } from '../../i18n';

export default function ActivationDialog({ open, onActivated }: {
  open: boolean; onActivated: (s: LicenseState) => void;
}) {
  const { t } = useI18n();
  const [key, setKey] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const submit = async () => {
    setLoading(true); setErr(null);
    try {
      const s = await activateLicense(key.trim());
      onActivated(s);
    } catch (e: any) {
      setErr(t.license.invalidKey);
    } finally { setLoading(false); }
  };

  return (
    <Dialog open={open} maxWidth="sm" fullWidth>
      <DialogTitle>{t.license.activationTitle}</DialogTitle>
      <DialogContent>
        <p>{t.license.activationDesc}</p>
        <TextField fullWidth autoFocus
          label={t.license.enterKey}
          value={key}
          onChange={(e) => setKey(e.target.value)}
          placeholder="SCQ-XXXX-XXXX-XXXX-XXXX"
          sx={{ mt: 1 }}/>
        {err && <Alert severity="error" sx={{ mt: 2 }}>{err}</Alert>}
      </DialogContent>
      <DialogActions>
        <Button disabled={loading || !key} variant="contained" onClick={submit}>
          {t.license.activate}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
```

- [ ] **Step 4: Write `LicenseStatusBadge.tsx` + `TrialBanner.tsx`**

```tsx
// LicenseStatusBadge.tsx
import { Chip } from '@mui/material';
import { LicenseState } from '../../services/licenseService';
import { useI18n } from '../../i18n';

export default function LicenseStatusBadge({ s }: { s: LicenseState }) {
  const { t } = useI18n();
  const now = Math.floor(Date.now()/1000);
  if (s.state === 'Active') return <Chip color="success" size="small" label={t.license.statusActive}/>;
  if (s.state === 'Grace') {
    const days = Math.max(0, Math.floor((s.deadline - now)/86400));
    return <Chip color="warning" size="small" label={t.license.statusGrace.replace('{days}', String(days))}/>;
  }
  if (s.state === 'Expired') return <Chip color="error" size="small" label={t.license.statusExpired}/>;
  if (s.state === 'Blocked') return <Chip color="error" size="small" label={t.license.statusBlocked.replace('{reason}', s.reason)}/>;
  return null;
}
```

```tsx
// TrialBanner.tsx
import { Alert } from '@mui/material';
import { LicenseState } from '../../services/licenseService';
import { useI18n } from '../../i18n';

export default function TrialBanner({ s }: { s: LicenseState }) {
  const { t } = useI18n();
  if (s.state !== 'Trial') return null;
  const days = Math.max(0, Math.floor((s.ends_at - Date.now()/1000)/86400));
  return <Alert severity="info">{t.license.trialBanner.replace('{days}', String(days))}</Alert>;
}
```

- [ ] **Step 5: Wire into `App.tsx`**

```tsx
import { useEffect, useState } from 'react';
import { getLicenseState, LicenseState } from './services/licenseService';
import ActivationDialog from './components/License/ActivationDialog';
import TrialBanner from './components/License/TrialBanner';
import LicenseStatusBadge from './components/License/LicenseStatusBadge';

// inside App component:
const [lic, setLic] = useState<LicenseState>({ state: 'NotActivated' });
useEffect(() => { getLicenseState().then(setLic); }, []);

const blocked = lic.state === 'NotActivated' || lic.state === 'Expired' || lic.state === 'Blocked';

return (
  <>
    <ActivationDialog open={blocked} onActivated={setLic} />
    <TrialBanner s={lic} />
    {/* existing header: add <LicenseStatusBadge s={lic}/> */}
    {!blocked && <ExistingAppRoutes/>}
  </>
);
```

- [ ] **Step 6: Run dev**

```bash
export PATH="/c/Users/brand/.cargo/bin:$PATH"
cd smart-cut-quote && npm run tauri dev
```

Visual-verify:
- Fresh install → Trial banner with 7 days.
- After trial → ActivationDialog forced open.
- Enter valid key → app unlocks, badge "Đã kích hoạt".
- Turn off Wi-Fi, restart → Grace "Offline — X ngày".

- [ ] **Step 7: Commit**

```bash
git commit -am "feat(ui): activation dialog, trial banner, status badge"
```

---

## Task 17: Admin CLI

**Files:**
- Create: `tools/license-admin/Cargo.toml`
- Create: `tools/license-admin/src/main.rs`

- [ ] **Step 1: `Cargo.toml`**

```toml
[package]
name = "license-admin"
version = "0.1.0"
edition = "2021"

[dependencies]
clap = { version = "4", features = ["derive"] }
reqwest = { version = "0.12", features = ["json","rustls-tls"], default-features = false }
tokio = { version = "1", features = ["rt-multi-thread","macros"] }
serde = { version = "1", features = ["derive"] }
serde_json = "1"
anyhow = "1"
```

- [ ] **Step 2: `src/main.rs`**

```rust
use clap::{Parser, Subcommand};
use serde::{Deserialize, Serialize};

#[derive(Parser)]
struct Cli {
    #[arg(long, env = "LICENSE_SERVER_URL")]
    server: String,
    #[arg(long, env = "ADMIN_SECRET")]
    secret: String,
    #[command(subcommand)]
    cmd: Cmd,
}

#[derive(Subcommand)]
enum Cmd {
    Create {
        #[arg(long)] email: String,
        #[arg(long, default_value = "subscription_1y")] plan: String,
        #[arg(long, default_value_t = 365)] days: i64,
        #[arg(long, default_value_t = 1)] machines: i64,
        #[arg(long)] name: Option<String>,
        #[arg(long)] notes: Option<String>,
    },
    List,
    Revoke { key: String },
}

#[derive(Serialize)]
struct CreateReq<'a> {
    email: &'a str, name: Option<&'a str>, plan: &'a str,
    days: i64, max_machines: i64, notes: Option<&'a str>,
}
#[derive(Deserialize, Debug)]
struct CreateResp { key: String }

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    let c = Cli::parse();
    let http = reqwest::Client::new();

    match c.cmd {
        Cmd::Create { email, plan, days, machines, name, notes } => {
            let r: CreateResp = http.post(format!("{}/admin/licenses", c.server))
                .header("x-admin-secret", &c.secret)
                .json(&CreateReq {
                    email: &email, name: name.as_deref(), plan: &plan,
                    days, max_machines: machines, notes: notes.as_deref()
                })
                .send().await?.error_for_status()?.json().await?;
            println!("{}", r.key);
        }
        Cmd::List => {
            let v: serde_json::Value = http.get(format!("{}/admin/licenses", c.server))
                .header("x-admin-secret", &c.secret)
                .send().await?.error_for_status()?.json().await?;
            println!("{}", serde_json::to_string_pretty(&v)?);
        }
        Cmd::Revoke { key } => {
            http.post(format!("{}/admin/licenses/{}/revoke", c.server, key))
                .header("x-admin-secret", &c.secret)
                .send().await?.error_for_status()?;
            println!("revoked {key}");
        }
    }
    Ok(())
}
```

- [ ] **Step 3: Build & smoke test**

```bash
cd tools/license-admin
cargo run -- --server https://smartcut-license.<acct>.workers.dev --secret $ADMIN_SECRET \
    create --email test@me --days 30
```

Expected: prints `SCQ-XXXX-...`.

- [ ] **Step 4: Commit**

```bash
git add tools/license-admin
git commit -m "feat(tools): license-admin CLI (create/list/revoke)"
```

---

## Task 18: JS obfuscation

**Files:**
- Modify: `smart-cut-quote/package.json`
- Modify: `smart-cut-quote/vite.config.ts` (or add `scripts/obfuscate.mjs`)

- [ ] **Step 1: Add dependency**

```bash
cd smart-cut-quote
npm i -D javascript-obfuscator
```

- [ ] **Step 2: Create `scripts/obfuscate.mjs`**

```js
import fs from 'node:fs';
import path from 'node:path';
import JavaScriptObfuscator from 'javascript-obfuscator';

const dist = 'dist/assets';
for (const f of fs.readdirSync(dist)) {
  if (!f.endsWith('.js')) continue;
  const p = path.join(dist, f);
  const src = fs.readFileSync(p, 'utf8');
  const out = JavaScriptObfuscator.obfuscate(src, {
    compact: true,
    controlFlowFlattening: true,
    controlFlowFlatteningThreshold: 0.7,
    deadCodeInjection: true,
    deadCodeInjectionThreshold: 0.3,
    stringArray: true,
    stringArrayEncoding: ['base64'],
    stringArrayThreshold: 0.75,
    identifierNamesGenerator: 'mangled-shuffled',
    transformObjectKeys: false,
    target: 'browser',
  }).getObfuscatedCode();
  fs.writeFileSync(p, out);
}
```

- [ ] **Step 3: Wire into build**

In `package.json`:

```json
"scripts": {
  "build": "tsc && vite build && node scripts/obfuscate.mjs",
  ...
}
```

- [ ] **Step 4: Test**

```bash
npm run build
```

Inspect `dist/assets/*.js` — should be unreadable.

- [ ] **Step 5: Commit**

```bash
git commit -am "chore(build): obfuscate production JS bundle"
```

---

## Task 19: E2E smoke test

- [ ] **Step 1: Activate flow**
  - Create key: `license-admin create --email me@x --days 365`
  - Build `npm run tauri build`
  - Install on a clean VM; open app → Trial banner 7d.
  - Enter key → Activated, badge green.

- [ ] **Step 2: Offline flow**
  - Disconnect network → restart → Grace N days.
  - Re-connect → within 1 week, weekly checker re-verifies → Active again.

- [ ] **Step 3: Revoke flow**
  - `license-admin revoke <key>`
  - Force `license_recheck` from UI → Blocked.

- [ ] **Step 4: Machine-limit flow**
  - Install on second machine with same key → 409 max_machines.

- [ ] **Step 5: Document results in `docs/PROJECT_STATUS.md`**

---

## Task 20: Final hardening review

- [ ] Verify `public_key.bin` is embedded (not fetched at runtime).
- [ ] Verify `LICENSE_SERVER_URL` is baked at build (not user-editable).
- [ ] Verify cache file cannot be copied to another PC and work (fingerprint mismatch must fail).
- [ ] Verify clock rollback doesn't extend grace (compare `cache.last_verified_ts` to a server-issued timestamp on next verify — optionally store `server_time` in cache).
- [ ] Verify admin secret not committed to git (`wrangler secret` only).
- [ ] Run `npm audit` / `cargo audit`.
- [ ] Commit final hardening notes.

---

## Self-Review Checklist

- [ ] **Coverage:** All spec items covered — Cloudflare Worker, D1 schema, Ed25519 JWT, /activate, /verify, admin endpoints, deploy, Rust hardware fp, Rust JWT verify, encrypted cache, HTTP client, state machine + scheduler, 14d offline grace, 7d trial, Tauri commands, UI activation + badge + banner, admin CLI, JS obfuscation, E2E.
- [ ] **No placeholders:** every step includes concrete code.
- [ ] **Type consistency:** `LeaseClaims` (Rust) mirrors `LeasePayload` (TS) fields `{sub, fp, iat, exp, plan}`. `LicenseCache` fields match between storage.rs and usage in scheduler.rs.
- [ ] **Paths:** All exact (Windows-style not used; POSIX paths throughout).

---

## Execution Handoff

Plan saved to `docs/plan-license-system.md`. Two execution options:

1. **Subagent-Driven (recommended)** — I dispatch a fresh subagent per task, review between tasks, fast iteration.
2. **Inline Execution** — Execute tasks in this session using executing-plans, batch execution with checkpoints.

Which approach bạn muốn dùng?
