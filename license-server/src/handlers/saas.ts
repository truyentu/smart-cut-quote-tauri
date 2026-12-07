import type { Context, Next } from 'hono';
import { createBlobStore } from '../lib/blobStore';
import { audit } from '../lib/db';
import { derivePublicKeyB64FromPriv, signSaasToken, verifySaasToken } from '../lib/jwt';
import { hashPassword, verifyPassword, verifyPasswordConstantTime } from '../lib/password';
import {
  DAILY_TRIAL_MINICAD_LIMIT,
  DAILY_TRIAL_QUOTES_LIMIT,
  DAILY_TRIAL_STEP_IMPORT_LIMIT,
  ZALO_CONTACT_PHONE,
  getNextVietnamMidnightIso,
  getVietnamDateKey,
  normalizeVietnamPhone,
  resolvePhoneDisplay,
} from '../lib/phone';
import { consumeRateLimit } from '../lib/ratelimit';
import {
  fetchActiveUserNotifications,
  type SaasAccountNotification,
} from './notifications';
import {
  notifyTelegramNewLead,
  type TelegramEnv,
} from '../lib/telegram';

export const DEFAULT_PDPL_CONSENT_VERSION = '2026-08-pdpl-v1';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const SHA256_HEX_RE = /^[0-9a-f]{64}$/;
const IDEMPOTENCY_KEY_RE = /^[A-Za-z0-9:_\-.]{8,128}$/;

const SAAS_TOKEN_TTL_SECONDS = 7 * 86400;
const DEFAULT_QUOTA_BYTES = 524_288_000; // 500 MB (legacy metadata only — local-first mode disables server uploads)

export type SaasEnv = TelegramEnv & {
  DB: D1Database;
  RATELIMIT?: KVNamespace;
  WORKSPACE_BUCKET?: R2Bucket;
  ED25519_PRIVATE_KEY: string;
  ED25519_PUBLIC_KEY?: string;
  SAAS_ALLOWED_ORIGINS?: string;
};

export type UnifiedLicenseStatus = 'Active' | 'Trial' | 'PendingZalo' | 'Expired' | 'Revoked';

export interface SaasJoinedRow {
  user_id: string;
  email: string | null;
  company_name: string;
  phone: string | null;
  phone_e164: string | null;
  phone_display: string | null;
  phone_verified_at: number | null;
  zalo_verify_code: string | null;
  verify_method: string | null;
  lead_status: string;
  total_quotes_created: number;
  total_minicad_opens: number;
  total_step_imports: number;
  last_active_at: number | null;
  token_version: number;
  created_at: number;
  workspace_id: string;
  license_key: string;
  db_revision: number;
  db_sha256: string | null;
  db_size_bytes: number;
  storage_used_bytes: number;
  storage_quota_bytes: number;
  workspace_updated_at: number;
  license_plan: string;
  license_issued_at: number;
  license_expires_at: number;
  license_revoked: number;
  license_max_machines: number;
}

export interface SaasDailyUsagePayload {
  date_vn: string;
  quotes_used: number;
  quotes_limit: number;
  minicad_used: number;
  minicad_limit: number;
  step_imports_used: number;
  step_imports_limit: number;
  unlimited: boolean;
  reset_at_vn: string;
}

export type SaasVariables = {
  saas: SaasJoinedRow;
};

type SaasHonoEnv = {
  Bindings: SaasEnv;
  Variables: SaasVariables;
};

function generateWebTrialKey(): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  const chars = Array.from(bytes, (b) => ALPHABET[b & 31]).join('');
  return `SCQ-WEB-${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8, 12)}`;
}

export function generateZaloVerifyCode(): string {
  const bytes = new Uint8Array(4);
  crypto.getRandomValues(bytes);
  const chars = Array.from(bytes, (b) => ALPHABET[b & 31]).join('');
  return `SC-${chars}`;
}

async function getPublicKeyB64(env: SaasEnv): Promise<string> {
  if (env.ED25519_PUBLIC_KEY && env.ED25519_PUBLIC_KEY.trim().length > 0) {
    return env.ED25519_PUBLIC_KEY.trim();
  }
  return derivePublicKeyB64FromPriv(env.ED25519_PRIVATE_KEY);
}

export function isTrialPlan(plan: string | null | undefined): boolean {
  return (plan || '').toLowerCase().startsWith('trial');
}

export function isEarlyAccessPlan(plan: string | null | undefined): boolean {
  return (plan || '').toLowerCase() === 'early_access';
}

export function isPaidCommercialPlan(plan: string | null | undefined): boolean {
  const lower = (plan || '').toLowerCase().trim();
  return lower.length > 0 && !lower.startsWith('trial') && lower !== 'early_access';
}

export function isSaasUserVerified(row: Pick<SaasJoinedRow, 'phone_verified_at' | 'license_plan' | 'license_revoked' | 'license_expires_at'>, nowSec: number): boolean {
  if (row.phone_verified_at !== null && row.phone_verified_at !== undefined) {
    return true;
  }
  // Paid non-trial commercial active plans are always treated as verified
  if (isPaidCommercialPlan(row.license_plan) && row.license_revoked === 0 && row.license_expires_at > nowSec) {
    return true;
  }
  return false;
}

export function computeUnifiedLicenseStatus(
  plan: string,
  expiresAt: number,
  revoked: number,
  nowSec: number,
  phoneVerifiedAt: number | null = 1,
): { status: UnifiedLicenseStatus; daysLeft: number } {
  if (revoked === 1) {
    return { status: 'Revoked', daysLeft: 0 };
  }
  const lowerPlan = (plan || '').toLowerCase();
  const remaining = expiresAt - nowSec;
  if (isPaidCommercialPlan(lowerPlan)) {
    if (remaining <= 0) {
      return { status: 'Expired', daysLeft: 0 };
    }
    return { status: 'Active', daysLeft: Math.ceil(remaining / 86400) };
  }

  if (phoneVerifiedAt === null || phoneVerifiedAt === undefined || lowerPlan === 'trial_pending') {
    return { status: 'PendingZalo', daysLeft: 0 };
  }
  if (remaining <= 0) {
    return { status: 'Expired', daysLeft: 0 };
  }
  if (lowerPlan === 'early_access') {
    return { status: 'Active', daysLeft: Math.ceil(remaining / 86400) };
  }
  return { status: 'Trial', daysLeft: Math.ceil(remaining / 86400) };
}

async function fetchDailyUsagePayload(
  db: D1Database,
  row: SaasJoinedRow,
  nowSec: number,
): Promise<SaasDailyUsagePayload> {
  const dateVn = getVietnamDateKey(nowSec);
  const resetAtVn = getNextVietnamMidnightIso(nowSec);
  const { status } = computeUnifiedLicenseStatus(
    row.license_plan,
    row.license_expires_at,
    row.license_revoked,
    nowSec,
    row.phone_verified_at,
  );
  // Early Access & verified accounts enjoy full unlimited feature access (telemetry still recorded)
  const unlimited =
    status === 'Active' ||
    (status === 'Trial' && isSaasUserVerified(row, nowSec));

  const [usage, stepEventRow] = await Promise.all([
    db
      .prepare(
        `SELECT quotes_used, minicad_used
         FROM saas_daily_usage
         WHERE user_id = ? AND usage_date_vn = ?`,
      )
      .bind(row.user_id, dateVn)
      .first<{ quotes_used: number; minicad_used: number }>(),
    db
      .prepare(
        `SELECT COUNT(*) AS cnt
         FROM saas_usage_events
         WHERE user_id = ? AND usage_date_vn = ? AND action = 'step_import'`,
      )
      .bind(row.user_id, dateVn)
      .first<{ cnt: number }>(),
  ]);

  return {
    date_vn: dateVn,
    quotes_used: Number(usage?.quotes_used ?? 0),
    quotes_limit: DAILY_TRIAL_QUOTES_LIMIT,
    minicad_used: Number(usage?.minicad_used ?? 0),
    minicad_limit: DAILY_TRIAL_MINICAD_LIMIT,
    step_imports_used: Number(stepEventRow?.cnt ?? 0),
    step_imports_limit: DAILY_TRIAL_STEP_IMPORT_LIMIT,
    unlimited,
    reset_at_vn: resetAtVn,
  };
}

function formatMePayload(
  row: SaasJoinedRow,
  dailyUsage: SaasDailyUsagePayload,
  nowSec: number,
  notifications: SaasAccountNotification[] = [],
) {
  const { status, daysLeft } = computeUnifiedLicenseStatus(
    row.license_plan,
    row.license_expires_at,
    row.license_revoked,
    nowSec,
    row.phone_verified_at,
  );
  const verified = isSaasUserVerified(row, nowSec);
  const phoneDisplay = resolvePhoneDisplay(row.phone_display, row.phone, row.phone_e164);

  return {
    user: {
      id: row.user_id,
      email: row.email,
      company_name: row.company_name,
      phone: phoneDisplay,
      phone_e164: row.phone_e164,
      phone_display: phoneDisplay,
      lead_status: row.lead_status,
    },
    license: {
      key: row.license_key,
      plan: row.license_plan,
      status,
      issued_at: row.license_issued_at,
      expires_at: row.license_expires_at,
      days_left: daysLeft,
      revoked: row.license_revoked === 1,
    },
    verification: {
      status: verified ? ('verified' as const) : ('pending_zalo' as const),
      zalo_verify_code: row.zalo_verify_code,
      zalo_contact_phone: ZALO_CONTACT_PHONE,
      verified_at: row.phone_verified_at,
    },
    daily_usage: dailyUsage,
    notifications,
    workspace: {
      id: row.workspace_id,
      storage_mode: 'local_first' as const,
      has_legacy_cloud_copy: row.db_revision > 0 || row.storage_used_bytes > 0,
      db_revision: row.db_revision,
      db_sha256: row.db_sha256,
      db_size_bytes: row.db_size_bytes,
      storage_used_bytes: row.storage_used_bytes,
      storage_quota_bytes: row.storage_quota_bytes,
      updated_at: row.workspace_updated_at,
    },
    server_time: nowSec,
  };
}

async function buildMePayload(db: D1Database, row: SaasJoinedRow, nowSec: number) {
  const verified = isSaasUserVerified(row, nowSec);
  const [dailyUsage, notifications] = await Promise.all([
    fetchDailyUsagePayload(db, row, nowSec),
    fetchActiveUserNotifications(db, row.user_id, nowSec, verified),
  ]);
  return formatMePayload(row, dailyUsage, nowSec, notifications);
}

async function fetchSaasRow(
  db: D1Database,
  userId: string,
  workspaceId?: string,
): Promise<SaasJoinedRow | null> {
  const baseSql = `
    SELECT
      u.id AS user_id,
      u.email AS email,
      u.company_name AS company_name,
      u.phone AS phone,
      u.phone_e164 AS phone_e164,
      u.phone_display AS phone_display,
      u.phone_verified_at AS phone_verified_at,
      u.zalo_verify_code AS zalo_verify_code,
      u.verify_method AS verify_method,
      u.lead_status AS lead_status,
      u.total_quotes_created AS total_quotes_created,
      u.total_minicad_opens AS total_minicad_opens,
      (SELECT COUNT(*) FROM saas_usage_events e WHERE e.user_id = u.id AND e.action = 'step_import') AS total_step_imports,
      u.last_active_at AS last_active_at,
      u.token_version AS token_version,
      u.created_at AS created_at,
      w.id AS workspace_id,
      w.license_key AS license_key,
      w.db_revision AS db_revision,
      w.db_sha256 AS db_sha256,
      w.db_size_bytes AS db_size_bytes,
      w.storage_used_bytes AS storage_used_bytes,
      w.storage_quota_bytes AS storage_quota_bytes,
      w.updated_at AS workspace_updated_at,
      l.plan AS license_plan,
      l.issued_at AS license_issued_at,
      l.expires_at AS license_expires_at,
      l.revoked AS license_revoked,
      l.max_machines AS license_max_machines
    FROM saas_users u
    JOIN saas_workspaces w ON w.owner_user_id = u.id
    JOIN licenses l ON l.key = w.license_key
  `;
  if (workspaceId) {
    return db
      .prepare(`${baseSql} WHERE u.id = ? AND w.id = ?`)
      .bind(userId, workspaceId)
      .first<SaasJoinedRow>();
  }
  return db.prepare(`${baseSql} WHERE u.id = ?`).bind(userId).first<SaasJoinedRow>();
}

export async function requireSaasAuth(c: Context<SaasHonoEnv>, next: Next) {
  const authHeader = c.req.header('authorization') ?? '';
  if (!authHeader.toLowerCase().startsWith('bearer ')) {
    return c.json({ error: 'missing_token' }, 401);
  }
  const token = authHeader.slice(7).trim();
  if (!token || token.length > 2048) {
    return c.json({ error: 'invalid_token' }, 401);
  }

  const nowSec = Math.floor(Date.now() / 1000);
  let claims;
  try {
    const pubB64 = await getPublicKeyB64(c.env);
    claims = await verifySaasToken(token, pubB64, nowSec);
  } catch {
    return c.json({ error: 'invalid_token' }, 401);
  }

  const row = await fetchSaasRow(c.env.DB, claims.sub, claims.wid);
  if (!row || row.token_version !== claims.ver) {
    return c.json({ error: 'token_revoked' }, 401);
  }

  c.set('saas', row);
  await next();
}

export async function registerSaas(c: Context<{ Bindings: SaasEnv }>) {
  const ip = c.req.header('cf-connecting-ip') ?? 'local';
  const hourBucket = Math.floor(Date.now() / 3_600_000);
  const rl = await consumeRateLimit(
    c.env.RATELIMIT,
    `rl:saas_reg:${ip}:${hourBucket}`,
    5,
    3600,
    'allow',
  );
  if (!rl.allowed) {
    return c.json({ error: 'rate_limited' }, 429);
  }

  let body: {
    email?: unknown;
    password?: unknown;
    company_name?: unknown;
    phone?: unknown;
    consent?: {
      version?: unknown;
      license_account?: unknown;
    };
  };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'invalid_json' }, 400);
  }

  // PDPL Compliance (Luật 91/2025/QH15): explicit per-purpose consent MUST be actively accepted (never pre-checked)
  const consentObj =
    body.consent && typeof body.consent === 'object' ? body.consent : null;
  if (!consentObj || consentObj.license_account !== true) {
    return c.json({ error: 'consent_required' }, 400);
  }
  const consentVersionRaw =
    typeof consentObj.version === 'string' && consentObj.version.trim().length > 0
      ? consentObj.version.trim().slice(0, 64)
      : DEFAULT_PDPL_CONSENT_VERSION;
  const consentPurposesJson = JSON.stringify({
    license_account: true,
    local_first_storage_ack: true,
  });

  const normalizedPhone = normalizeVietnamPhone(body.phone);
  if (!normalizedPhone) {
    return c.json({ error: 'invalid_phone' }, 400);
  }

  const emailRaw = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  let email: string | null = null;
  if (emailRaw.length > 0) {
    if (emailRaw.length > 200 || !EMAIL_RE.test(emailRaw)) {
      return c.json({ error: 'invalid_email' }, 400);
    }
    email = emailRaw;
  }

  const password = typeof body.password === 'string' ? body.password : '';
  const companyName = typeof body.company_name === 'string' ? body.company_name.trim() : '';

  if (password.length < 8 || password.length > 128) {
    return c.json({ error: 'invalid_password_length' }, 400);
  }
  if (!companyName || companyName.length > 200) {
    return c.json({ error: 'missing_company_name' }, 400);
  }

  const existingPhone = await c.env.DB.prepare('SELECT id FROM saas_users WHERE phone_e164 = ?')
    .bind(normalizedPhone.e164)
    .first<{ id: string }>();
  if (existingPhone) {
    return c.json({ error: 'phone_already_registered' }, 409);
  }

  if (email) {
    const existingEmail = await c.env.DB.prepare('SELECT id FROM saas_users WHERE email = ?')
      .bind(email)
      .first<{ id: string }>();
    if (existingEmail) {
      return c.json({ error: 'email_already_registered' }, 409);
    }
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const userId = crypto.randomUUID();
  const workspaceId = crypto.randomUUID();
  const consentLogId = crypto.randomUUID();
  const licenseKey = generateWebTrialKey();
  const zaloVerifyCode = generateZaloVerifyCode();
  const passwordHash = await hashPassword(password);
  const licenseEmailFallback = email ?? normalizedPhone.display;
  const notes = `Web Local-First Early Access (Chờ Zalo ${zaloVerifyCode}) | SĐT: ${normalizedPhone.display}`;

  try {
    await c.env.DB.batch([
      c.env.DB.prepare(
        `INSERT INTO licenses (
           key, customer_email, customer_name, plan, max_machines, issued_at, expires_at, revoked, notes
         ) VALUES (?, ?, ?, 'trial_pending', 1, ?, ?, 0, ?)`,
      ).bind(licenseKey, licenseEmailFallback, companyName, nowSec, nowSec, notes),
      c.env.DB.prepare(
        `INSERT INTO saas_users (
           id, email, password_hash, company_name, phone,
           phone_e164, phone_display, phone_verified_at, zalo_verify_code, verify_method,
           lead_status, sales_notes, total_quotes_created, total_minicad_opens, last_active_at,
           password_reset_code_hash, password_reset_expires_at,
           token_version, created_at, last_login_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, 'zalo_manual', 'pending_zalo', NULL, 0, 0, ?, NULL, NULL, 1, ?, ?)`,
      ).bind(
        userId,
        email,
        passwordHash,
        companyName,
        normalizedPhone.display,
        normalizedPhone.e164,
        normalizedPhone.display,
        zaloVerifyCode,
        nowSec,
        nowSec,
        nowSec,
      ),
      c.env.DB.prepare(
        `INSERT INTO saas_workspaces (
           id, owner_user_id, license_key, db_revision, db_sha256, db_size_bytes,
           storage_used_bytes, storage_quota_bytes, updated_at
         ) VALUES (?, ?, ?, 0, NULL, 0, 0, ?, ?)`,
      ).bind(workspaceId, userId, licenseKey, DEFAULT_QUOTA_BYTES, nowSec),
      c.env.DB.prepare(
        `INSERT INTO saas_consent_logs (
           id, user_id, consent_version, purposes_json, consented_at
         ) VALUES (?, ?, ?, ?, ?)`,
      ).bind(consentLogId, userId, consentVersionRaw, consentPurposesJson, nowSec),
      c.env.DB.prepare(
        `INSERT INTO audit_log (ts, event, license_key, fingerprint, ip, ok, detail)
         VALUES (?, 'saas_register', ?, ?, ?, 1, ?)`,
      ).bind(nowSec, licenseKey, `saas:${workspaceId}`, ip, `pending_zalo:${zaloVerifyCode}`),
    ]);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const lower = msg.toLowerCase();
    if (lower.includes('unique')) {
      if (lower.includes('phone_e164')) {
        return c.json({ error: 'phone_already_registered' }, 409);
      }
      if (lower.includes('email')) {
        return c.json({ error: 'email_already_registered' }, 409);
      }
      return c.json({ error: 'phone_already_registered' }, 409);
    }
    throw err;
  }

  const row = await fetchSaasRow(c.env.DB, userId, workspaceId);
  if (!row) {
    return c.json({ error: 'registration_state_error' }, 500);
  }

  // Privacy-safe opaque Telegram ping (zero PII: no company name, phone, email, or Zalo code)
  await notifyTelegramNewLead(c.env, {
    userId,
  }).catch(() => undefined);

  const accessToken = await signSaasToken(
    {
      kind: 'saas_access',
      sub: userId,
      wid: workspaceId,
      ver: 1,
      iat: nowSec,
      exp: nowSec + SAAS_TOKEN_TTL_SECONDS,
    },
    c.env.ED25519_PRIVATE_KEY,
  );

  const mePayload = await buildMePayload(c.env.DB, row, nowSec);

  return c.json(
    {
      access_token: accessToken,
      ...mePayload,
    },
    201,
  );
}

export async function loginSaas(c: Context<{ Bindings: SaasEnv }>) {
  const ip = c.req.header('cf-connecting-ip') ?? 'local';
  const bucket10m = Math.floor(Date.now() / 600_000);

  const ipLimit = await consumeRateLimit(
    c.env.RATELIMIT,
    `rl:saas_login_ip:${ip}:${bucket10m}`,
    20,
    600,
    'allow',
  );
  if (!ipLimit.allowed) {
    return c.json({ error: 'rate_limited' }, 429);
  }

  let body: { identifier?: unknown; email?: unknown; phone?: unknown; password?: unknown };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'invalid_json' }, 400);
  }

  const rawIdentifier =
    typeof body.identifier === 'string' && body.identifier.trim().length > 0
      ? body.identifier.trim()
      : typeof body.email === 'string' && body.email.trim().length > 0
        ? body.email.trim()
        : typeof body.phone === 'string' && body.phone.trim().length > 0
          ? body.phone.trim()
          : '';
  const password = typeof body.password === 'string' ? body.password : '';
  if (!rawIdentifier || rawIdentifier.length > 200 || !password || password.length > 256) {
    return c.json({ error: 'invalid_credentials' }, 401);
  }

  const normalizedPhone = normalizeVietnamPhone(rawIdentifier);
  const lookupMode: 'phone' | 'email' = normalizedPhone ? 'phone' : 'email';
  const lookupKey = normalizedPhone ? normalizedPhone.e164 : rawIdentifier.toLowerCase();

  const failKey = `rl:saas_login_fail:${lookupKey}:${bucket10m}`;
  let currentFailures = 0;
  if (c.env.RATELIMIT) {
    try {
      const parsed = Number.parseInt((await c.env.RATELIMIT.get(failKey)) ?? '0', 10);
      currentFailures = Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
      if (currentFailures >= 10) {
        return c.json({ error: 'rate_limited' }, 429);
      }
    } catch {
      // Degrade gracefully if KV read fails
    }
  }

  const user =
    lookupMode === 'phone'
      ? await c.env.DB.prepare(
          'SELECT id, password_hash, token_version FROM saas_users WHERE phone_e164 = ?',
        )
          .bind(lookupKey)
          .first<{ id: string; password_hash: string; token_version: number }>()
      : await c.env.DB.prepare(
          'SELECT id, password_hash, token_version FROM saas_users WHERE email = ?',
        )
          .bind(lookupKey)
          .first<{ id: string; password_hash: string; token_version: number }>();

  const valid = await verifyPasswordConstantTime(password, user?.password_hash);
  if (!user || !valid) {
    if (c.env.RATELIMIT && currentFailures < 10) {
      try {
        await c.env.RATELIMIT.put(failKey, String(currentFailures + 1), {
          expirationTtl: 600,
        });
      } catch {
        // Ignore KV write failure
      }
    }
    await audit(c.env.DB, 'saas_login', false, null, lookupKey, ip, 'invalid_credentials');
    return c.json({ error: 'invalid_credentials' }, 401);
  }

  const nowSec = Math.floor(Date.now() / 1000);
  await c.env.DB.prepare('UPDATE saas_users SET last_login_at = ?, last_active_at = ? WHERE id = ?')
    .bind(nowSec, nowSec, user.id)
    .run();

  const row = await fetchSaasRow(c.env.DB, user.id);
  if (!row) {
    return c.json({ error: 'workspace_not_found' }, 500);
  }

  const accessToken = await signSaasToken(
    {
      kind: 'saas_access',
      sub: row.user_id,
      wid: row.workspace_id,
      ver: row.token_version,
      iat: nowSec,
      exp: nowSec + SAAS_TOKEN_TTL_SECONDS,
    },
    c.env.ED25519_PRIVATE_KEY,
  );

  await audit(
    c.env.DB,
    'saas_login',
    true,
    row.license_key,
    `saas:${row.workspace_id}`,
    ip,
    lookupMode,
  );

  const mePayload = await buildMePayload(c.env.DB, row, nowSec);

  return c.json({
    access_token: accessToken,
    ...mePayload,
  });
}

export async function resetPasswordSaas(c: Context<{ Bindings: SaasEnv }>) {
  const ip = c.req.header('cf-connecting-ip') ?? 'local';
  const bucket15m = Math.floor(Date.now() / 900_000);

  const ipRl = await consumeRateLimit(
    c.env.RATELIMIT,
    `rl:saas_reset_ip:${ip}:${bucket15m}`,
    10,
    900,
    'allow',
  );
  if (!ipRl.allowed) {
    return c.json({ error: 'rate_limited' }, 429);
  }

  let body: {
    phone?: unknown;
    identifier?: unknown;
    reset_code?: unknown;
    new_password?: unknown;
  };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'invalid_json' }, 400);
  }

  const rawPhoneOrId =
    typeof body.phone === 'string' && body.phone.trim().length > 0
      ? body.phone.trim()
      : typeof body.identifier === 'string' && body.identifier.trim().length > 0
        ? body.identifier.trim()
        : '';
  const resetCode =
    typeof body.reset_code === 'string' ? body.reset_code.trim().toUpperCase() : '';
  const newPassword = typeof body.new_password === 'string' ? body.new_password : '';

  if (!rawPhoneOrId || rawPhoneOrId.length > 200) {
    return c.json({ error: 'invalid_phone' }, 400);
  }
  if (!resetCode || resetCode.length < 4 || resetCode.length > 32) {
    return c.json({ error: 'invalid_or_expired_reset_code' }, 400);
  }
  if (newPassword.length < 8 || newPassword.length > 128) {
    return c.json({ error: 'invalid_password_length' }, 400);
  }

  const normalizedPhone = normalizeVietnamPhone(rawPhoneOrId);
  const isEmailLookup = !normalizedPhone && EMAIL_RE.test(rawPhoneOrId.toLowerCase());
  if (!normalizedPhone && !isEmailLookup) {
    return c.json({ error: 'invalid_phone' }, 400);
  }

  const lookupKey = normalizedPhone ? normalizedPhone.e164 : rawPhoneOrId.toLowerCase();
  const subjRl = await consumeRateLimit(
    c.env.RATELIMIT,
    `rl:saas_reset_subj:${lookupKey}:${bucket15m}`,
    5,
    900,
    'allow',
  );
  if (!subjRl.allowed) {
    return c.json({ error: 'rate_limited' }, 429);
  }

  const user = normalizedPhone
    ? await c.env.DB.prepare(
        `SELECT id, password_reset_code_hash, password_reset_expires_at
         FROM saas_users WHERE phone_e164 = ?`,
      )
        .bind(lookupKey)
        .first<{
          id: string;
          password_reset_code_hash: string | null;
          password_reset_expires_at: number | null;
        }>()
    : await c.env.DB.prepare(
        `SELECT id, password_reset_code_hash, password_reset_expires_at
         FROM saas_users WHERE email = ?`,
      )
        .bind(lookupKey)
        .first<{
          id: string;
          password_reset_code_hash: string | null;
          password_reset_expires_at: number | null;
        }>();

  const nowSec = Math.floor(Date.now() / 1000);
  const notExpired =
    Boolean(user?.password_reset_expires_at) &&
    Number(user?.password_reset_expires_at ?? 0) >= nowSec;
  const codeValid = await verifyPasswordConstantTime(
    resetCode,
    notExpired ? user?.password_reset_code_hash : null,
  );

  if (!user || !user.password_reset_code_hash || !notExpired || !codeValid) {
    await audit(c.env.DB, 'saas_reset_password', false, null, lookupKey, ip, 'invalid_or_expired');
    return c.json({ error: 'invalid_or_expired_reset_code' }, 400);
  }

  const newHash = await hashPassword(newPassword);
  const updateRes = await c.env.DB.prepare(
    `UPDATE saas_users
     SET password_hash = ?,
         password_reset_code_hash = NULL,
         password_reset_expires_at = NULL,
         token_version = token_version + 1,
         last_active_at = ?
     WHERE id = ?
       AND password_reset_code_hash = ?
       AND password_reset_expires_at >= ?`,
  )
    .bind(newHash, nowSec, user.id, user.password_reset_code_hash, nowSec)
    .run();

  if ((updateRes.meta?.changes ?? 0) === 0) {
    await audit(c.env.DB, 'saas_reset_password', false, null, lookupKey, ip, 'race_or_expired');
    return c.json({ error: 'invalid_or_expired_reset_code' }, 400);
  }

  await audit(c.env.DB, 'saas_reset_password', true, null, lookupKey, ip, 'ok');
  return c.json({ ok: true });
}

export async function changePasswordSaas(c: Context<SaasHonoEnv>) {
  const auth = c.get('saas');
  const ip = c.req.header('cf-connecting-ip') ?? 'local';
  const bucket10m = Math.floor(Date.now() / 600_000);

  const rl = await consumeRateLimit(
    c.env.RATELIMIT,
    `rl:saas_pw:${auth.user_id}:${bucket10m}`,
    10,
    600,
    'allow',
  );
  if (!rl.allowed) {
    return c.json({ error: 'rate_limited' }, 429);
  }

  let body: { current_password?: unknown; new_password?: unknown };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'invalid_json' }, 400);
  }

  const currentPassword = typeof body.current_password === 'string' ? body.current_password : '';
  const newPassword = typeof body.new_password === 'string' ? body.new_password : '';

  if (!currentPassword || currentPassword.length > 256) {
    return c.json({ error: 'invalid_current_password' }, 401);
  }
  if (newPassword.length < 8 || newPassword.length > 128) {
    return c.json({ error: 'invalid_password_length' }, 400);
  }
  if (currentPassword === newPassword) {
    return c.json({ error: 'password_unchanged' }, 400);
  }

  const user = await c.env.DB.prepare(
    'SELECT password_hash, token_version FROM saas_users WHERE id = ?',
  )
    .bind(auth.user_id)
    .first<{ password_hash: string; token_version: number }>();

  if (!user || !(await verifyPassword(currentPassword, user.password_hash))) {
    await audit(
      c.env.DB,
      'saas_change_password',
      false,
      auth.license_key,
      `saas:${auth.workspace_id}`,
      ip,
      'bad_current_password',
    );
    return c.json({ error: 'invalid_current_password' }, 401);
  }

  const newHash = await hashPassword(newPassword);
  await c.env.DB.prepare(
    'UPDATE saas_users SET password_hash = ?, token_version = token_version + 1 WHERE id = ?',
  )
    .bind(newHash, auth.user_id)
    .run();

  const updated = await c.env.DB.prepare('SELECT token_version FROM saas_users WHERE id = ?')
    .bind(auth.user_id)
    .first<{ token_version: number }>();

  const nowSec = Math.floor(Date.now() / 1000);
  const newVer = updated?.token_version ?? user.token_version + 1;
  const accessToken = await signSaasToken(
    {
      kind: 'saas_access',
      sub: auth.user_id,
      wid: auth.workspace_id,
      ver: newVer,
      iat: nowSec,
      exp: nowSec + SAAS_TOKEN_TTL_SECONDS,
    },
    c.env.ED25519_PRIVATE_KEY,
  );

  await audit(
    c.env.DB,
    'saas_change_password',
    true,
    auth.license_key,
    `saas:${auth.workspace_id}`,
    ip,
    `ver:${newVer}`,
  );

  return c.json({
    ok: true,
    access_token: accessToken,
    token_version: newVer,
  });
}

export async function getSaasMe(c: Context<SaasHonoEnv>) {
  const auth = c.get('saas');
  const nowSec = Math.floor(Date.now() / 1000);
  return c.json(await buildMePayload(c.env.DB, auth, nowSec));
}

export async function consumeUsageSaas(c: Context<SaasHonoEnv>) {
  const auth = c.get('saas');
  const nowSec = Math.floor(Date.now() / 1000);

  let body: { action?: unknown; idempotency_key?: unknown };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'invalid_json' }, 400);
  }

  const action =
    body.action === 'quote_create' ||
    body.action === 'minicad_open' ||
    body.action === 'step_import'
      ? body.action
      : null;
  if (!action) {
    return c.json({ error: 'invalid_usage_action' }, 400);
  }

  const rawKey = typeof body.idempotency_key === 'string' ? body.idempotency_key.trim() : '';
  if (!IDEMPOTENCY_KEY_RE.test(rawKey)) {
    return c.json({ error: 'invalid_idempotency_key' }, 400);
  }

  const { status } = computeUnifiedLicenseStatus(
    auth.license_plan,
    auth.license_expires_at,
    auth.license_revoked,
    nowSec,
    auth.phone_verified_at,
  );

  if (status === 'Revoked') {
    return c.json({ error: 'license_revoked' }, 403);
  }
  if (status === 'PendingZalo') {
    return c.json({ error: 'pending_zalo_verification' }, 403);
  }
  if (status === 'Expired') {
    return c.json({ error: 'license_expired' }, 403);
  }

  // PDPL Compliance (NĐ 356/2025): Do NOT log online usage behavior telemetry for verified/unlimited accounts!
  const isUnlimited =
    status === 'Active' ||
    (status === 'Trial' && isSaasUserVerified(auth, nowSec));
  const usageDateVn = getVietnamDateKey(nowSec);
  const resetAtVn = getNextVietnamMidnightIso(nowSec);
  const limit =
    action === 'quote_create'
      ? DAILY_TRIAL_QUOTES_LIMIT
      : action === 'minicad_open'
        ? DAILY_TRIAL_MINICAD_LIMIT
        : DAILY_TRIAL_STEP_IMPORT_LIMIT;

  if (isUnlimited) {
    const dailyUsage: SaasDailyUsagePayload = {
      date_vn: usageDateVn,
      quotes_used: 0,
      quotes_limit: DAILY_TRIAL_QUOTES_LIMIT,
      minicad_used: 0,
      minicad_limit: DAILY_TRIAL_MINICAD_LIMIT,
      step_imports_used: 0,
      step_imports_limit: DAILY_TRIAL_STEP_IMPORT_LIMIT,
      unlimited: true,
      reset_at_vn: resetAtVn,
    };
    return c.json({
      ok: true,
      deduplicated: false,
      action,
      used: 0,
      limit,
      unlimited: true,
      reset_at_vn: resetAtVn,
      daily_usage: dailyUsage,
    });
  }

  // Include action in scopedKey so a key used for one action can NEVER deduplicate/bypass another action.
  const scopedKey =
    action === 'step_import'
      ? `${auth.user_id}:${action}:${usageDateVn}:${rawKey}`
      : `${auth.user_id}:${action}:${rawKey}`;

  const insertEventStmt = c.env.DB.prepare(
    `INSERT OR IGNORE INTO saas_usage_events (
       idempotency_key, user_id, action, usage_date_vn, created_at
     )
     SELECT ?, ?, ?, ?, ?
     WHERE (
       SELECT COUNT(*)
       FROM saas_usage_events
       WHERE user_id = ? AND usage_date_vn = ? AND action = ?
     ) < ?`,
  ).bind(
    scopedKey,
    auth.user_id,
    action,
    usageDateVn,
    nowSec,
    auth.user_id,
    usageDateVn,
    action,
    limit,
  );

  const batchResults = await c.env.DB.batch([
    c.env.DB.prepare(
      `INSERT OR IGNORE INTO saas_daily_usage (
         user_id, usage_date_vn, quotes_used, minicad_used, updated_at
       ) VALUES (?, ?, 0, 0, ?)`,
    ).bind(auth.user_id, usageDateVn, nowSec),
    c.env.DB.prepare(
      'SELECT idempotency_key FROM saas_usage_events WHERE idempotency_key = ? AND user_id = ? AND action = ?',
    ).bind(scopedKey, auth.user_id, action),
    insertEventStmt,
    c.env.DB.prepare(
      `UPDATE saas_daily_usage
       SET quotes_used = (
             SELECT COUNT(*) FROM saas_usage_events
             WHERE user_id = ? AND usage_date_vn = ? AND action = 'quote_create'
           ),
           minicad_used = (
             SELECT COUNT(*) FROM saas_usage_events
             WHERE user_id = ? AND usage_date_vn = ? AND action = 'minicad_open'
           ),
           updated_at = ?
       WHERE user_id = ? AND usage_date_vn = ?`,
    ).bind(
      auth.user_id,
      usageDateVn,
      auth.user_id,
      usageDateVn,
      nowSec,
      auth.user_id,
      usageDateVn,
    ),
    c.env.DB.prepare(
      `SELECT
         d.quotes_used AS quotes_used,
         d.minicad_used AS minicad_used,
         (
           SELECT COUNT(*) FROM saas_usage_events e
           WHERE e.user_id = d.user_id AND e.usage_date_vn = d.usage_date_vn AND e.action = 'step_import'
         ) AS step_imports_used
       FROM saas_daily_usage d
       WHERE d.user_id = ? AND d.usage_date_vn = ?`,
    ).bind(auth.user_id, usageDateVn),
  ]);

  const existedBefore = Array.isArray(batchResults[1]?.results) && batchResults[1].results.length > 0;
  const insertedNow = (batchResults[2]?.meta?.changes ?? 0) > 0;
  const usageRow = (
    batchResults[4]?.results as
      | Array<{ quotes_used: number; minicad_used: number; step_imports_used: number }>
      | undefined
  )?.[0];

  const quotesUsed = Number(usageRow?.quotes_used ?? 0);
  const minicadUsed = Number(usageRow?.minicad_used ?? 0);
  const stepImportsUsed = Number(usageRow?.step_imports_used ?? 0);
  const currentActionUsed =
    action === 'quote_create'
      ? quotesUsed
      : action === 'minicad_open'
        ? minicadUsed
        : stepImportsUsed;

  const dailyUsage: SaasDailyUsagePayload = {
    date_vn: usageDateVn,
    quotes_used: quotesUsed,
    quotes_limit: DAILY_TRIAL_QUOTES_LIMIT,
    minicad_used: minicadUsed,
    minicad_limit: DAILY_TRIAL_MINICAD_LIMIT,
    step_imports_used: stepImportsUsed,
    step_imports_limit: DAILY_TRIAL_STEP_IMPORT_LIMIT,
    unlimited: isUnlimited,
    reset_at_vn: resetAtVn,
  };

  // Duplicate retry of a previously accepted (user, action, idempotency_key) -> idempotent 200 without charging again
  if (existedBefore) {
    return c.json({
      ok: true,
      deduplicated: true,
      action,
      used: currentActionUsed,
      limit,
      unlimited: isUnlimited,
      reset_at_vn: resetAtVn,
      daily_usage: dailyUsage,
    });
  }

  // Not previously seen AND not inserted -> daily trial cap reached!
  if (!insertedNow) {
    return c.json(
      {
        error: 'daily_trial_limit_reached',
        action,
        used: currentActionUsed,
        limit,
        reset_at_vn: resetAtVn,
        zalo_contact_phone: ZALO_CONTACT_PHONE,
        daily_usage: dailyUsage,
      },
      429,
    );
  }

  // Fresh capped-trial consumption succeeded (no behavioral hot_lead profiling or Telegram pings)
  return c.json({
    ok: true,
    deduplicated: false,
    action,
    used: currentActionUsed,
    limit,
    unlimited: false,
    reset_at_vn: resetAtVn,
    daily_usage: dailyUsage,
  });
}

export async function linkSaasLicense(c: Context<SaasHonoEnv>) {
  const auth = c.get('saas');
  const ip = c.req.header('cf-connecting-ip') ?? 'local';
  const bucket10m = Math.floor(Date.now() / 600_000);

  const rl = await consumeRateLimit(
    c.env.RATELIMIT,
    `rl:saas_link:${auth.user_id}:${bucket10m}`,
    10,
    600,
    'allow',
  );
  if (!rl.allowed) {
    return c.json({ error: 'rate_limited' }, 429);
  }

  let body: { license_key?: unknown };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'invalid_json' }, 400);
  }

  const rawKey = typeof body.license_key === 'string' ? body.license_key.trim() : '';
  if (!rawKey || rawKey.length > 128) {
    return c.json({ error: 'missing_license_key' }, 400);
  }

  const lic = await c.env.DB.prepare(
    `SELECT key, plan, max_machines, issued_at, expires_at, revoked
     FROM licenses
     WHERE UPPER(key) = UPPER(?)`,
  )
    .bind(rawKey)
    .first<{
      key: string;
      plan: string;
      max_machines: number;
      issued_at: number;
      expires_at: number;
      revoked: number;
    }>();

  if (!lic) {
    await audit(
      c.env.DB,
      'saas_link_license',
      false,
      rawKey,
      `saas:${auth.workspace_id}`,
      ip,
      'not_found',
    );
    return c.json({ error: 'license_not_found' }, 404);
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (lic.revoked === 1) {
    return c.json({ error: 'license_revoked' }, 403);
  }
  if (lic.expires_at <= nowSec) {
    return c.json({ error: 'license_expired' }, 403);
  }
  if (lic.key !== auth.license_key && !isPaidCommercialPlan(lic.plan)) {
    await audit(
      c.env.DB,
      'saas_link_license',
      false,
      lic.key,
      `saas:${auth.workspace_id}`,
      ip,
      'trial_not_linkable',
    );
    return c.json({ error: 'trial_license_not_linkable' }, 403);
  }

  const maxSeats = Math.max(1, lic.max_machines);
  const linkRes = await c.env.DB.prepare(
    `UPDATE saas_workspaces
     SET license_key = ?, updated_at = ?
     WHERE id = ?
       AND (
         SELECT COUNT(*) FROM saas_workspaces WHERE license_key = ? AND id != ?
       ) < ?`,
  )
    .bind(lic.key, nowSec, auth.workspace_id, lic.key, auth.workspace_id, maxSeats)
    .run();

  if ((linkRes.meta?.changes ?? 0) === 0) {
    await audit(
      c.env.DB,
      'saas_link_license',
      false,
      lic.key,
      `saas:${auth.workspace_id}`,
      ip,
      'already_linked',
    );
    return c.json({ error: 'license_already_linked' }, 409);
  }

  // Linking a valid paid commercial license automatically verifies the account and marks lead as paid
  if (isPaidCommercialPlan(lic.plan)) {
    await c.env.DB.prepare(
      `UPDATE saas_users
       SET phone_verified_at = COALESCE(phone_verified_at, ?),
           lead_status = 'paid',
           last_active_at = ?
       WHERE id = ?`,
    )
      .bind(nowSec, nowSec, auth.user_id)
      .run();
  }

  await audit(
    c.env.DB,
    'saas_link_license',
    true,
    lic.key,
    `saas:${auth.workspace_id}`,
    ip,
    'linked',
  );

  const refreshed = await fetchSaasRow(c.env.DB, auth.user_id, auth.workspace_id);
  if (!refreshed) {
    return c.json({ error: 'workspace_not_found' }, 500);
  }
  return c.json(await buildMePayload(c.env.DB, refreshed, nowSec));
}

const LOCAL_FIRST_MIGRATED_RESPONSE = {
  error: 'cloud_sync_local_first_migrated',
  storage_mode: 'local_first',
  message:
    'SmartCut đã chuyển sang chế độ lưu dữ liệu 100% cục bộ trên thiết bị xưởng (Local-First) để tuân thủ Luật Bảo vệ Dữ liệu Cá nhân 91/2025/QH15. Vui lòng sử dụng tính năng Sao lưu / Khôi phục (.smartcut.zip) trên thiết bị của bạn.',
};

async function purgeWorkspaceCloudBlobs(
  env: SaasEnv,
  workspaceId: string,
): Promise<{ deletedFiles: number }> {
  const blobStore = createBlobStore(env);
  const fileRows = await env.DB.prepare(
    'SELECT sha256 FROM saas_workspace_files WHERE workspace_id = ?',
  )
    .bind(workspaceId)
    .all<{ sha256: string }>();

  const files = fileRows.results ?? [];
  await blobStore.delete(`workspaces/${workspaceId}/smart_cut_quote.db.gz`).catch(() => {});
  for (const row of files) {
    if (row.sha256) {
      await blobStore.delete(`workspaces/${workspaceId}/files/${row.sha256}`).catch(() => {});
    }
  }

  // Sweep any orphaned D1 blob chunks under this workspace prefix
  await env.DB.prepare('DELETE FROM saas_blob_chunks WHERE blob_key LIKE ?')
    .bind(`workspaces/${workspaceId}/%`)
    .run();

  return { deletedFiles: files.length };
}

export async function getWorkspaceDb(c: Context<SaasHonoEnv>) {
  const auth = c.get('saas');
  if (auth.db_revision <= 0 || !auth.db_sha256) {
    c.header('X-DB-Revision', '0');
    return c.json({ error: 'workspace_db_empty', db_revision: 0 }, 404);
  }

  const blobStore = createBlobStore(c.env);
  const blobKey = `workspaces/${auth.workspace_id}/smart_cut_quote.db.gz`;

  let currentRev = auth.db_revision;
  let currentSha = auth.db_sha256;
  let obj = await blobStore.get(blobKey);

  for (let attempt = 0; attempt < 3; attempt++) {
    if (obj && (!obj.etag || obj.etag === currentSha)) {
      break;
    }
    if (obj) {
      await obj.body.cancel().catch(() => {});
    }
    await new Promise((r) => setTimeout(r, 40 * (attempt + 1)));
    const fresh = await fetchSaasRow(c.env.DB, auth.user_id, auth.workspace_id);
    if (fresh && fresh.db_revision > 0 && fresh.db_sha256) {
      currentRev = fresh.db_revision;
      currentSha = fresh.db_sha256;
    }
    obj = await blobStore.get(blobKey);
  }

  if (!obj) {
    return c.json({ error: 'workspace_db_not_found' }, 404);
  }
  if (obj.etag && currentSha && obj.etag !== currentSha) {
    await obj.body.cancel().catch(() => {});
    return c.json({ error: 'workspace_sync_in_progress' }, 503);
  }

  const headers = new Headers();
  headers.set('Content-Type', 'application/gzip');
  headers.set('Content-Length', String(obj.size));
  headers.set('X-DB-Revision', String(currentRev));
  headers.set('X-DB-Sha256', currentSha);
  headers.set('ETag', `"${currentSha}"`);

  // Preserve CORS + security headers applied by outer middleware
  for (const [k, v] of c.res.headers.entries()) {
    if (!headers.has(k)) {
      headers.set(k, v);
    }
  }

  return new Response(obj.body, { status: 200, headers });
}

/**
 * PUT /saas/workspace/db
 * Disabled under Local-First PDPL architecture (Luật 91/2025 & NĐ 356/2025 Điều 21):
 * Server no longer accepts or stores customer workshop databases.
 * Existing users with legacy snapshots can still GET (one-time migration pull) or DELETE.
 */
export async function putWorkspaceDb(c: Context<SaasHonoEnv>) {
  return c.json(LOCAL_FIRST_MIGRATED_RESPONSE, 410);
}

/**
 * PUT /saas/workspace/files/:sha256
 * Disabled under Local-First PDPL architecture: server no longer stores customer CAD/image files.
 */
export async function putWorkspaceFile(c: Context<SaasHonoEnv>) {
  return c.json(LOCAL_FIRST_MIGRATED_RESPONSE, 410);
}

/**
 * DELETE /saas/workspace/cloud-copy
 * Self-service deletion of any legacy cloud DB snapshot & CAD files stored prior to Local-First migration.
 */
export async function deleteWorkspaceCloudCopy(c: Context<SaasHonoEnv>) {
  const auth = c.get('saas');
  const nowSec = Math.floor(Date.now() / 1000);
  const { deletedFiles } = await purgeWorkspaceCloudBlobs(c.env, auth.workspace_id);

  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM saas_workspace_files WHERE workspace_id = ?').bind(
      auth.workspace_id,
    ),
    c.env.DB.prepare(
      `UPDATE saas_workspaces
       SET db_revision = 0,
           db_sha256 = NULL,
           db_size_bytes = 0,
           storage_used_bytes = 0,
           updated_at = ?
       WHERE id = ?`,
    ).bind(nowSec, auth.workspace_id),
  ]);

  return c.json({
    ok: true,
    deleted_files: deletedFiles,
    db_revision: 0,
    storage_used_bytes: 0,
    has_legacy_cloud_copy: false,
  });
}

/**
 * GET /saas/account/export
 * PDPL Right of Access & Data Portability (Luật 91/2025): exports all server-held account data as JSON.
 */
export async function exportAccountDataSaas(c: Context<SaasHonoEnv>) {
  const auth = c.get('saas');
  const nowSec = Math.floor(Date.now() / 1000);
  const { status, daysLeft } = computeUnifiedLicenseStatus(
    auth.license_plan,
    auth.license_expires_at,
    auth.license_revoked,
    nowSec,
    auth.phone_verified_at,
  );

  const [machinesRes, consentsRes, fileCountRow, feedbackRes] = await Promise.all([
    c.env.DB.prepare(
      `SELECT os, hostname, activated_at, last_verified_at
       FROM machines
       WHERE license_key = ?
       ORDER BY activated_at DESC`,
    )
      .bind(auth.license_key)
      .all<{ os: string | null; hostname: string | null; activated_at: number; last_verified_at: number | null }>(),
    c.env.DB.prepare(
      `SELECT id, consent_version, purposes_json, consented_at
       FROM saas_consent_logs
       WHERE user_id = ?
       ORDER BY consented_at DESC`,
    )
      .bind(auth.user_id)
      .all<{ id: string; consent_version: string; purposes_json: string; consented_at: number }>()
      .catch(() => ({ results: [] as Array<{ id: string; consent_version: string; purposes_json: string; consented_at: number }> })),
    c.env.DB.prepare(
      'SELECT COUNT(*) AS cnt FROM saas_workspace_files WHERE workspace_id = ?',
    )
      .bind(auth.workspace_id)
      .first<{ cnt: number }>(),
    c.env.DB.prepare(
      `SELECT id, kind, source, title, contact, status, created_at
       FROM feedback_reports
       WHERE license_key = ?
       ORDER BY created_at DESC
       LIMIT 100`,
    )
      .bind(auth.license_key)
      .all<{
        id: string;
        kind: string;
        source: string;
        title: string;
        contact: string | null;
        status: string;
        created_at: number;
      }>(),
  ]);

  const phoneDisplay = resolvePhoneDisplay(auth.phone_display, auth.phone, auth.phone_e164);

  return c.json({
    exported_at: new Date(nowSec * 1000).toISOString(),
    policy_version: DEFAULT_PDPL_CONSENT_VERSION,
    storage_mode: 'local_first',
    note: 'Dữ liệu báo giá, danh sách khách hàng của xưởng và bản vẽ CAD được lưu cục bộ 100% trên thiết bị của bạn (không lưu trên máy chủ cấp phép SmartCut).',
    account: {
      id: auth.user_id,
      company_name: auth.company_name,
      phone_display: phoneDisplay,
      phone_e164: auth.phone_e164,
      email: auth.email,
      created_at: auth.created_at,
      phone_verified_at: auth.phone_verified_at,
    },
    license: {
      key: auth.license_key,
      plan: auth.license_plan,
      status,
      days_left: daysLeft,
      issued_at: auth.license_issued_at,
      expires_at: auth.license_expires_at,
      revoked: auth.license_revoked === 1,
    },
    bound_machines: machinesRes.results ?? [],
    consent_logs: (consentsRes.results ?? []).map((row) => {
      let purposes: Record<string, unknown> = {};
      try {
        purposes = JSON.parse(row.purposes_json) as Record<string, unknown>;
      } catch {
        purposes = {};
      }
      return {
        id: row.id,
        consent_version: row.consent_version,
        purposes,
        consented_at: row.consented_at,
      };
    }),
    legacy_cloud_copy: {
      has_copy: auth.db_revision > 0 || auth.storage_used_bytes > 0,
      db_revision: auth.db_revision,
      db_size_bytes: auth.db_size_bytes,
      storage_used_bytes: auth.storage_used_bytes,
      file_count: Number(fileCountRow?.cnt ?? 0),
    },
    feedback_reports: feedbackRes.results ?? [],
  });
}

/**
 * PATCH /saas/account
 * PDPL Right to Rectification (Luật 91/2025): allows user to edit workshop name, phone, or email.
 */
export async function updateAccountProfileSaas(c: Context<SaasHonoEnv>) {
  const auth = c.get('saas');
  const nowSec = Math.floor(Date.now() / 1000);

  let body: {
    company_name?: unknown;
    phone?: unknown;
    email?: unknown;
  };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'invalid_json' }, 400);
  }

  let nextCompanyName = auth.company_name;
  let nextEmail = auth.email;
  let nextPhone = auth.phone;
  let nextPhoneE164 = auth.phone_e164;
  let nextPhoneDisplay = auth.phone_display;
  let changed = false;

  if (body.company_name !== undefined) {
    const trimmed = typeof body.company_name === 'string' ? body.company_name.trim() : '';
    if (!trimmed || trimmed.length > 200) {
      return c.json({ error: 'missing_company_name' }, 400);
    }
    nextCompanyName = trimmed;
    changed = true;
  }

  if (body.email !== undefined) {
    if (body.email === null || (typeof body.email === 'string' && body.email.trim() === '')) {
      nextEmail = null;
      changed = true;
    } else if (typeof body.email === 'string') {
      const normalized = body.email.trim().toLowerCase();
      if (normalized.length > 200 || !EMAIL_RE.test(normalized)) {
        return c.json({ error: 'invalid_email' }, 400);
      }
      if (normalized !== (auth.email ?? '').toLowerCase()) {
        const dup = await c.env.DB.prepare('SELECT id FROM saas_users WHERE email = ? AND id != ?')
          .bind(normalized, auth.user_id)
          .first<{ id: string }>();
        if (dup) {
          return c.json({ error: 'email_already_registered' }, 409);
        }
      }
      nextEmail = normalized;
      changed = true;
    } else {
      return c.json({ error: 'invalid_email' }, 400);
    }
  }

  if (body.phone !== undefined) {
    const normalizedPhone = normalizeVietnamPhone(body.phone);
    if (!normalizedPhone) {
      return c.json({ error: 'invalid_phone' }, 400);
    }
    if (normalizedPhone.e164 !== auth.phone_e164) {
      const dup = await c.env.DB.prepare(
        'SELECT id FROM saas_users WHERE phone_e164 = ? AND id != ?',
      )
        .bind(normalizedPhone.e164, auth.user_id)
        .first<{ id: string }>();
      if (dup) {
        return c.json({ error: 'phone_already_registered' }, 409);
      }
    }
    nextPhone = normalizedPhone.display;
    nextPhoneE164 = normalizedPhone.e164;
    nextPhoneDisplay = normalizedPhone.display;
    changed = true;
  }

  if (!changed) {
    return c.json({ error: 'no_fields_to_update' }, 400);
  }

  const nextLicenseEmail = nextEmail ?? nextPhoneDisplay ?? nextPhone ?? auth.license_key;

  try {
    await c.env.DB.batch([
      c.env.DB.prepare(
        `UPDATE saas_users
         SET company_name = ?,
             email = ?,
             phone = ?,
             phone_e164 = ?,
             phone_display = ?
         WHERE id = ?`,
      ).bind(
        nextCompanyName,
        nextEmail,
        nextPhone,
        nextPhoneE164,
        nextPhoneDisplay,
        auth.user_id,
      ),
      c.env.DB.prepare(
        `UPDATE licenses
         SET customer_name = ?,
             customer_email = ?
         WHERE key = ?`,
      ).bind(nextCompanyName, nextLicenseEmail, auth.license_key),
    ]);
  } catch (err) {
    const lower = (err instanceof Error ? err.message : String(err)).toLowerCase();
    if (lower.includes('unique')) {
      if (lower.includes('phone')) return c.json({ error: 'phone_already_registered' }, 409);
      if (lower.includes('email')) return c.json({ error: 'email_already_registered' }, 409);
    }
    throw err;
  }

  const refreshed = await fetchSaasRow(c.env.DB, auth.user_id, auth.workspace_id);
  if (!refreshed) {
    return c.json({ error: 'workspace_not_found' }, 500);
  }
  return c.json(await buildMePayload(c.env.DB, refreshed, nowSec));
}

/**
 * DELETE /saas/account
 * PDPL Right to Erasure (Luật 91/2025): verifies password & permanently erases all user PII,
 * consent logs, legacy cloud blobs, feedback reports, audit entries, and account rows on server.
 */
export async function deleteAccountSaas(c: Context<SaasHonoEnv>) {
  const auth = c.get('saas');
  const nowSec = Math.floor(Date.now() / 1000);

  let body: { password?: unknown; confirm_delete?: unknown };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'invalid_json' }, 400);
  }

  if (body.confirm_delete !== true) {
    return c.json({ error: 'confirm_delete_required' }, 400);
  }
  const password = typeof body.password === 'string' ? body.password : '';
  if (!password || password.length > 256) {
    return c.json({ error: 'invalid_current_password' }, 401);
  }

  const user = await c.env.DB.prepare('SELECT password_hash FROM saas_users WHERE id = ?')
    .bind(auth.user_id)
    .first<{ password_hash: string }>();

  const valid = await verifyPasswordConstantTime(password, user?.password_hash);
  if (!user || !valid) {
    return c.json({ error: 'invalid_current_password' }, 401);
  }

  // 1. Wipe all legacy cloud blobs (DB snapshot + CAD files) first
  await purgeWorkspaceCloudBlobs(c.env, auth.workspace_id);

  const isWebProvisionedKey = auth.license_key.toUpperCase().startsWith('SCQ-WEB-');
  const statements: D1PreparedStatement[] = [
    c.env.DB.prepare('DELETE FROM saas_workspace_files WHERE workspace_id = ?').bind(
      auth.workspace_id,
    ),
    c.env.DB.prepare('DELETE FROM saas_workspaces WHERE id = ?').bind(auth.workspace_id),
    c.env.DB.prepare('DELETE FROM saas_consent_logs WHERE user_id = ?').bind(auth.user_id),
    c.env.DB.prepare('DELETE FROM saas_daily_usage WHERE user_id = ?').bind(auth.user_id),
    c.env.DB.prepare('DELETE FROM saas_usage_events WHERE user_id = ?').bind(auth.user_id),
    c.env.DB.prepare('DELETE FROM saas_notification_reads WHERE user_id = ?').bind(auth.user_id),
    c.env.DB.prepare('DELETE FROM saas_notifications WHERE target_user_id = ?').bind(auth.user_id),
    c.env.DB.prepare('DELETE FROM feedback_reports WHERE license_key = ?').bind(auth.license_key),
    c.env.DB.prepare(
      'DELETE FROM audit_log WHERE license_key = ? OR fingerprint = ? OR fingerprint = ?',
    ).bind(auth.license_key, `saas:${auth.workspace_id}`, `user:${auth.user_id}`),
    c.env.DB.prepare('DELETE FROM saas_users WHERE id = ?').bind(auth.user_id),
  ];

  if (isWebProvisionedKey) {
    statements.push(
      c.env.DB.prepare('DELETE FROM machines WHERE license_key = ?').bind(auth.license_key),
      c.env.DB.prepare(
        `UPDATE licenses
         SET customer_email = 'deleted',
             customer_name = NULL,
             notes = 'deleted_by_user',
             revoked = 1
         WHERE key = ?`,
      ).bind(auth.license_key),
    );
  }

  await c.env.DB.batch(statements);

  return c.json({
    ok: true,
    deleted_at: nowSec,
  });
}

export async function getWorkspaceFile(c: Context<SaasHonoEnv>) {
  const auth = c.get('saas');
  const shaParam = (c.req.param('sha256') ?? '').trim().toLowerCase();
  if (!SHA256_HEX_RE.test(shaParam)) {
    return c.json({ error: 'invalid_sha256' }, 400);
  }

  const meta = await c.env.DB.prepare(
    'SELECT size_bytes, content_type FROM saas_workspace_files WHERE workspace_id = ? AND sha256 = ?',
  )
    .bind(auth.workspace_id, shaParam)
    .first<{ size_bytes: number; content_type: string }>();
  if (!meta) {
    return c.json({ error: 'file_not_found' }, 404);
  }

  const blobStore = createBlobStore(c.env);
  const blobKey = `workspaces/${auth.workspace_id}/files/${shaParam}`;
  const obj = await blobStore.get(blobKey);
  if (!obj) {
    return c.json({ error: 'file_not_found' }, 404);
  }

  const headers = new Headers();
  headers.set('Content-Type', meta.content_type || obj.contentType || 'application/octet-stream');
  headers.set('Content-Length', String(obj.size));
  headers.set('X-File-Sha256', shaParam);
  headers.set('ETag', `"${shaParam}"`);

  for (const [k, v] of c.res.headers.entries()) {
    if (!headers.has(k)) {
      headers.set(k, v);
    }
  }

  return new Response(obj.body, { status: 200, headers });
}
