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
  return db
    .prepare(
      `SELECT key, customer_email, customer_name, plan, max_machines, issued_at, expires_at, revoked, notes
       FROM licenses WHERE key = ?`,
    )
    .bind(key)
    .first<License>();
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
  return db
    .prepare(
      `SELECT id, license_key, fingerprint, activated_at, last_verified_at, os, hostname
       FROM machines WHERE license_key = ? AND fingerprint = ?`,
    )
    .bind(key, fp)
    .first<Machine>();
}

export async function addMachine(db: D1Database, key: string, fp: string, os: string, hostname: string) {
  const now = Math.floor(Date.now() / 1000);
  await db.prepare(
    `INSERT INTO machines (license_key,fingerprint,activated_at,last_verified_at,os,hostname)
     VALUES (?,?,?,?,?,?)`,
  ).bind(key, fp, now, now, os, hostname).run();
}

/**
 * Atomically bind a new machine only if current bound count < maxMachines.
 * Prevents TOCTOU race conditions under concurrent /activate requests.
 * Returns true if a row was inserted.
 */
export async function addMachineIfUnderLimit(
  db: D1Database,
  key: string,
  fp: string,
  os: string,
  hostname: string,
  maxMachines: number,
): Promise<boolean> {
  const now = Math.floor(Date.now() / 1000);
  const res = await db
    .prepare(
      `INSERT OR IGNORE INTO machines (license_key, fingerprint, activated_at, last_verified_at, os, hostname)
       SELECT ?, ?, ?, ?, ?, ?
       WHERE (SELECT COUNT(*) FROM machines WHERE license_key = ?) < ?`,
    )
    .bind(key, fp, now, now, os, hostname, key, maxMachines)
    .run();
  return (res.meta?.changes ?? 0) > 0;
}

export async function touchMachine(db: D1Database, key: string, fp: string) {
  await db.prepare(
    'UPDATE machines SET last_verified_at = ? WHERE license_key=? AND fingerprint=?',
  ).bind(Math.floor(Date.now() / 1000), key, fp).run();
}

export async function migrateMachineFingerprint(
  db: D1Database,
  key: string,
  oldFp: string,
  newFp: string,
): Promise<boolean> {
  const now = Math.floor(Date.now() / 1000);
  const claim = await db
    .prepare(
      `UPDATE licenses
       SET fp_migrations_used = fp_migrations_used + 1
       WHERE key = ?
         AND fp_migrations_used < max_machines
         AND EXISTS (
           SELECT 1 FROM machines
           WHERE license_key = ? AND fingerprint = ? AND fp_migrated = 0
         )
         AND NOT EXISTS (
           SELECT 1 FROM machines
           WHERE license_key = ? AND fingerprint = ?
         )`,
    )
    .bind(key, key, oldFp, key, newFp)
    .run();

  if ((claim.meta?.changes ?? 0) === 0) {
    return false;
  }

  const res = await db
    .prepare(
      `UPDATE OR IGNORE machines
       SET fingerprint = ?, last_verified_at = ?, fp_migrated = 1
       WHERE license_key = ? AND fingerprint = ? AND fp_migrated = 0`,
    )
    .bind(newFp, now, key, oldFp)
    .run();

  if ((res.meta?.changes ?? 0) === 0) {
    await db
      .prepare('UPDATE licenses SET fp_migrations_used = MAX(0, fp_migrations_used - 1) WHERE key = ?')
      .bind(key)
      .run();
    return false;
  }

  return true;
}

export async function removeMachine(
  db: D1Database,
  key: string,
  fp: string,
): Promise<boolean> {
  const res = await db
    .prepare('DELETE FROM machines WHERE license_key = ? AND fingerprint = ?')
    .bind(key, fp)
    .run();
  return (res.meta?.changes ?? 0) > 0;
}

export async function countRecentDeactivations(
  db: D1Database,
  key: string,
  sinceTs: number,
): Promise<number> {
  const row = await db
    .prepare(
      `SELECT COUNT(*) AS c FROM audit_log
       WHERE license_key = ? AND event = 'deactivate' AND ok = 1 AND ts >= ?`,
    )
    .bind(key, sinceTs)
    .first<{ c: number }>();
  return row?.c ?? 0;
}

export type DeactivateOutcome = 'deactivated' | 'already_unbound' | 'cooldown_exceeded';

export async function deactivateMachineWithCooldown(
  db: D1Database,
  key: string,
  fp: string,
  ip: string | null,
  nowTs: number,
  sinceTs: number,
  maxDeactivations: number,
): Promise<DeactivateOutcome> {
  const existing = await getMachine(db, key, fp);
  if (!existing) {
    return 'already_unbound';
  }

  const claim = await db
    .prepare(
      `INSERT INTO audit_log (ts, event, license_key, fingerprint, ip, ok, detail)
       SELECT ?, 'deactivate', ?, ?, ?, 1, 'ok'
       WHERE EXISTS (
         SELECT 1 FROM machines WHERE license_key = ? AND fingerprint = ?
       )
       AND (
         SELECT COUNT(*) FROM audit_log
         WHERE license_key = ? AND event = 'deactivate' AND ok = 1 AND ts >= ?
       ) < ?`,
    )
    .bind(nowTs, key, fp, ip, key, fp, key, sinceTs, maxDeactivations)
    .run();

  if ((claim.meta?.changes ?? 0) === 0) {
    const stillBound = await getMachine(db, key, fp);
    if (!stillBound) {
      return 'already_unbound';
    }
    await audit(db, 'deactivate', false, key, fp, ip, 'cooldown_exceeded');
    return 'cooldown_exceeded';
  }

  const auditId = claim.meta?.last_row_id;
  const del = await db
    .prepare('DELETE FROM machines WHERE license_key = ? AND fingerprint = ?')
    .bind(key, fp)
    .run();

  if ((del.meta?.changes ?? 0) === 0) {
    if (typeof auditId === 'number' && auditId > 0) {
      await db.prepare('DELETE FROM audit_log WHERE id = ?').bind(auditId).run();
    }
    return 'already_unbound';
  }

  return 'deactivated';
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
