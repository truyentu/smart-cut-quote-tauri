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

export async function insertLicense(
  db: D1Database,
  l: {
    key: string;
    email: string;
    name?: string;
    plan: string;
    maxMachines: number;
    issuedAt: number;
    expiresAt: number;
    notes?: string;
  },
) {
  await db.prepare(
    `INSERT INTO licenses (key,customer_email,customer_name,plan,max_machines,issued_at,expires_at,notes)
     VALUES (?,?,?,?,?,?,?,?)`,
  ).bind(l.key, l.email, l.name ?? null, l.plan, l.maxMachines, l.issuedAt, l.expiresAt, l.notes ?? null).run();
}

export type Machine = {
  id: number;
  license_key: string;
  fingerprint: string;
  activated_at: number;
  last_verified_at: number | null;
  os: string | null;
  hostname: string | null;
};

export async function getMachine(db: D1Database, key: string, fp: string): Promise<Machine | null> {
  return db.prepare('SELECT * FROM machines WHERE license_key = ? AND fingerprint = ?').bind(key, fp).first<Machine>();
}

export async function addMachine(db: D1Database, key: string, fp: string, os: string, hostname: string) {
  const now = Math.floor(Date.now() / 1000);
  await db.prepare(
    `INSERT INTO machines (license_key,fingerprint,activated_at,last_verified_at,os,hostname)
     VALUES (?,?,?,?,?,?)`,
  ).bind(key, fp, now, now, os, hostname).run();
}

export async function touchMachine(db: D1Database, key: string, fp: string) {
  await db.prepare(
    'UPDATE machines SET last_verified_at = ? WHERE license_key=? AND fingerprint=?',
  ).bind(Math.floor(Date.now() / 1000), key, fp).run();
}

export async function countMachines(db: D1Database, key: string): Promise<number> {
  const r = await db.prepare('SELECT COUNT(*) AS c FROM machines WHERE license_key=?')
    .bind(key).first<{ c: number }>();
  return r?.c ?? 0;
}

export async function revokeLicense(db: D1Database, key: string) {
  await db.prepare('UPDATE licenses SET revoked=1 WHERE key=?').bind(key).run();
}

export async function audit(
  db: D1Database,
  event: string,
  ok: boolean,
  key: string | null,
  fp: string | null,
  ip: string | null,
  detail: string,
) {
  await db.prepare(
    `INSERT INTO audit_log (ts,event,license_key,fingerprint,ip,ok,detail)
     VALUES (?,?,?,?,?,?,?)`,
  ).bind(Math.floor(Date.now() / 1000), event, key, fp, ip, ok ? 1 : 0, detail).run();
}
