import type { Context } from 'hono';
import { audit } from '../lib/db';
import { hashPassword } from '../lib/password';
import {
  DAILY_TRIAL_MINICAD_LIMIT,
  DAILY_TRIAL_QUOTES_LIMIT,
  DAILY_TRIAL_STEP_IMPORT_LIMIT,
  buildZaloMeUrl,
  getVietnamDateKey,
  resolvePhoneDisplay,
} from '../lib/phone';
import {
  computeUnifiedLicenseStatus,
  isEarlyAccessPlan,
  isPaidCommercialPlan,
  isSaasUserVerified,
  isTrialPlan,
} from './saas';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const EARLY_ACCESS_DAYS = 365;
const RESET_CODE_TTL_SECONDS = 15 * 60; // 15 minutes
const EXPIRING_SOON_DAYS = 5;

const VALID_LEAD_STATUSES = new Set([
  'pending_zalo',
  'trial_active',
  'hot_lead',
  'contacted',
  'paid',
  'expired',
]);

type CrmAdminEnv = {
  DB: D1Database;
};

interface RawLeadRow {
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
  sales_notes: string | null;
  total_quotes_created: number;
  total_minicad_opens: number;
  total_step_imports: number;
  last_active_at: number | null;
  created_at: number;
  last_login_at: number | null;
  workspace_id: string;
  license_key: string;
  db_revision: number;
  storage_used_bytes: number;
  license_plan: string;
  license_issued_at: number;
  license_expires_at: number;
  license_revoked: number;
  license_max_machines: number;
  today_quotes_used: number | null;
  today_minicad_used: number | null;
  today_step_imports_used: number | null;
}

export interface FormattedLeadItem {
  user_id: string;
  workspace_id: string;
  company_name: string;
  email: string | null;
  phone_e164: string | null;
  phone_display: string | null;
  zalo_url: string | null;
  zalo_verify_code: string | null;
  verify_method: string | null;
  phone_verified_at: number | null;
  is_verified: boolean;
  lead_status: string;
  effective_status: string;
  sales_notes: string;
  license_key: string;
  license_plan: string;
  license_status: string;
  license_issued_at: number;
  license_expires_at: number;
  license_revoked: boolean;
  license_max_machines: number;
  days_left: number;
  is_expiring_soon: boolean;
  today_date_vn: string;
  today_quotes_used: number;
  today_quotes_limit: number;
  today_minicad_used: number;
  today_minicad_limit: number;
  today_step_imports_used: number;
  today_step_imports_limit: number;
  unlimited: boolean;
  total_quotes_created: number;
  total_minicad_opens: number;
  total_step_imports: number;
  db_revision: number;
  storage_used_bytes: number;
  created_at: number;
  last_login_at: number | null;
  last_active_at: number | null;
}

function generateResetCode(): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  const chars = Array.from(bytes, (b) => ALPHABET[b & 31]).join('');
  return `RS-${chars}`;
}

function formatLeadRow(row: RawLeadRow, todayVn: string, nowSec: number): FormattedLeadItem {
  const { status: licStatus, daysLeft } = computeUnifiedLicenseStatus(
    row.license_plan,
    row.license_expires_at,
    row.license_revoked,
    nowSec,
    row.phone_verified_at,
  );
  const isVerified = isSaasUserVerified(row, nowSec);
  const isPaid = isPaidCommercialPlan(row.license_plan);
  const unlimited = licStatus === 'Active' || (licStatus === 'Trial' && isVerified);

  let effectiveStatus = row.lead_status || (isVerified ? 'trial_active' : 'pending_zalo');
  if (licStatus === 'Active' && isPaid) {
    effectiveStatus = 'paid';
  } else if (licStatus === 'PendingZalo') {
    effectiveStatus = 'pending_zalo';
  } else if (licStatus === 'Expired' || licStatus === 'Revoked') {
    // Expired/Revoked licenses MUST never keep displaying as active 'paid' or 'hot_lead'
    // (preserve 'contacted' only when sales is actively following up on renewal)
    effectiveStatus = row.lead_status === 'contacted' ? 'contacted' : 'expired';
  }

  const isExpiringSoon =
    (licStatus === 'Trial' || isEarlyAccessPlan(row.license_plan)) &&
    daysLeft > 0 &&
    daysLeft <= EXPIRING_SOON_DAYS;
  const phoneDisplay = resolvePhoneDisplay(row.phone_display, row.phone, row.phone_e164);

  return {
    user_id: row.user_id,
    workspace_id: row.workspace_id,
    company_name: row.company_name,
    email: row.email,
    phone_e164: row.phone_e164,
    phone_display: phoneDisplay,
    zalo_url: buildZaloMeUrl(phoneDisplay || row.phone_e164),
    zalo_verify_code: row.zalo_verify_code,
    verify_method: row.verify_method,
    phone_verified_at: row.phone_verified_at,
    is_verified: isVerified,
    lead_status: row.lead_status,
    effective_status: effectiveStatus,
    sales_notes: row.sales_notes ?? '',
    license_key: row.license_key,
    license_plan: row.license_plan,
    license_status: licStatus,
    license_issued_at: row.license_issued_at,
    license_expires_at: row.license_expires_at,
    license_revoked: row.license_revoked === 1,
    license_max_machines: row.license_max_machines,
    days_left: daysLeft,
    is_expiring_soon: isExpiringSoon,
    today_date_vn: todayVn,
    today_quotes_used: Number(row.today_quotes_used ?? 0),
    today_quotes_limit: DAILY_TRIAL_QUOTES_LIMIT,
    today_minicad_used: Number(row.today_minicad_used ?? 0),
    today_minicad_limit: DAILY_TRIAL_MINICAD_LIMIT,
    today_step_imports_used: Number(row.today_step_imports_used ?? 0),
    today_step_imports_limit: DAILY_TRIAL_STEP_IMPORT_LIMIT,
    unlimited,
    total_quotes_created: Number(row.total_quotes_created ?? 0),
    total_minicad_opens: Number(row.total_minicad_opens ?? 0),
    total_step_imports: Number(row.total_step_imports ?? 0),
    db_revision: Number(row.db_revision ?? 0),
    storage_used_bytes: Number(row.storage_used_bytes ?? 0),
    created_at: row.created_at,
    last_login_at: row.last_login_at,
    last_active_at: row.last_active_at,
  };
}

async function queryAllLeads(
  db: D1Database,
  todayVn: string,
  nowSec: number,
  userId?: string,
): Promise<FormattedLeadItem[]> {
  const sql = `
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
      u.sales_notes AS sales_notes,
      u.total_quotes_created AS total_quotes_created,
      u.total_minicad_opens AS total_minicad_opens,
      (SELECT COUNT(*) FROM saas_usage_events e WHERE e.user_id = u.id AND e.action = 'step_import') AS total_step_imports,
      u.last_active_at AS last_active_at,
      u.created_at AS created_at,
      u.last_login_at AS last_login_at,
      w.id AS workspace_id,
      w.license_key AS license_key,
      w.db_revision AS db_revision,
      w.storage_used_bytes AS storage_used_bytes,
      l.plan AS license_plan,
      l.issued_at AS license_issued_at,
      l.expires_at AS license_expires_at,
      l.revoked AS license_revoked,
      l.max_machines AS license_max_machines,
      d.quotes_used AS today_quotes_used,
      d.minicad_used AS today_minicad_used,
      (SELECT COUNT(*) FROM saas_usage_events e2 WHERE e2.user_id = u.id AND e2.usage_date_vn = ? AND e2.action = 'step_import') AS today_step_imports_used
    FROM saas_users u
    JOIN saas_workspaces w ON w.owner_user_id = u.id
    JOIN licenses l ON l.key = w.license_key
    LEFT JOIN saas_daily_usage d
      ON d.user_id = u.id AND d.usage_date_vn = ?
    ${userId ? 'WHERE u.id = ?' : ''}
    ORDER BY u.created_at DESC
    LIMIT 500
  `;

  const stmt = userId
    ? db.prepare(sql).bind(todayVn, todayVn, userId)
    : db.prepare(sql).bind(todayVn, todayVn);
  const res = await stmt.all<RawLeadRow>();
  return (res.results ?? []).map((row) => formatLeadRow(row, todayVn, nowSec));
}

function leadPriorityScore(item: FormattedLeadItem): number {
  if (item.effective_status === 'pending_zalo') return 0;
  if (item.effective_status === 'hot_lead') return 1;
  if (item.is_expiring_soon) return 2;
  if (item.effective_status === 'trial_active') return 3;
  if (item.effective_status === 'contacted') return 4;
  if (item.effective_status === 'paid') return 5;
  return 6;
}

function filterLeads(
  allItems: FormattedLeadItem[],
  filter: string,
  qRaw: string,
): FormattedLeadItem[] {
  const q = qRaw.trim().toLowerCase();
  const qDigits = q.replace(/\D+/g, '');

  const filtered = allItems.filter((item) => {
    if (filter && filter !== 'all') {
      if (filter === 'expiring_soon') {
        if (!item.is_expiring_soon) return false;
      } else if (item.effective_status !== filter) {
        return false;
      }
    }

    if (!q) return true;
    const hay = [
      item.company_name,
      item.phone_display,
      item.phone_e164,
      item.email,
      item.zalo_verify_code,
      item.license_key,
      item.sales_notes,
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();

    if (hay.includes(q)) return true;
    if (qDigits.length >= 3) {
      const phoneDigits = `${item.phone_display ?? ''} ${item.phone_e164 ?? ''}`.replace(/\D+/g, '');
      if (phoneDigits.includes(qDigits)) return true;
    }
    return false;
  });

  return filtered.sort((a, b) => {
    const pDiff = leadPriorityScore(a) - leadPriorityScore(b);
    if (pDiff !== 0) return pDiff;
    return (b.last_active_at ?? b.created_at) - (a.last_active_at ?? a.created_at);
  });
}

function summarizeLeads(items: FormattedLeadItem[]) {
  const summary = {
    total: items.length,
    pending_zalo: 0,
    hot_lead: 0,
    expiring_soon: 0,
    trial_active: 0,
    contacted: 0,
    paid: 0,
    expired: 0,
  };
  for (const item of items) {
    if (item.effective_status === 'pending_zalo') summary.pending_zalo += 1;
    else if (item.effective_status === 'hot_lead') summary.hot_lead += 1;
    else if (item.effective_status === 'trial_active') summary.trial_active += 1;
    else if (item.effective_status === 'contacted') summary.contacted += 1;
    else if (item.effective_status === 'paid') summary.paid += 1;
    else if (item.effective_status === 'expired') summary.expired += 1;

    if (item.is_expiring_soon) summary.expiring_soon += 1;
  }
  return summary;
}

/**
 * GET /admin/saas-leads?filter=...&q=...
 */
export async function listSaasLeadsAdmin(c: Context<{ Bindings: CrmAdminEnv }>) {
  const nowSec = Math.floor(Date.now() / 1000);
  const todayVn = getVietnamDateKey(nowSec);
  const filter = (c.req.query('filter') ?? c.req.query('status') ?? 'all').trim().toLowerCase();
  const q = c.req.query('q') ?? '';

  const allItems = await queryAllLeads(c.env.DB, todayVn, nowSec);
  const summary = summarizeLeads(allItems);
  const items = filterLeads(allItems, filter, q);

  return c.json({
    items,
    summary,
    today_date_vn: todayVn,
    server_time: nowSec,
  });
}

/**
 * POST /admin/saas-leads/:userId/approve-trial
 * Confirms Zalo verification -> marks verified & starts exactly 30 days Full Trial from approval time.
 * Idempotent: never grants a second 30-day period if already verified!
 */
export async function approveSaasTrialAdmin(c: Context<{ Bindings: CrmAdminEnv }>) {
  const userId = (c.req.param('userId') ?? '').trim();
  if (!userId) {
    return c.json({ error: 'missing_user_id' }, 400);
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const todayVn = getVietnamDateKey(nowSec);
  const existingList = await queryAllLeads(c.env.DB, todayVn, nowSec, userId);
  const existing = existingList[0];
  if (!existing) {
    return c.json({ error: 'user_not_found' }, 404);
  }

  if (existing.license_revoked) {
    return c.json({ error: 'license_revoked' }, 403);
  }

  // Strict single-activation-per-phone guard: if already verified, NEVER reset/extend automatically
  if (existing.phone_verified_at !== null || (existing.license_status === 'Active' && isPaidCommercialPlan(existing.license_plan))) {
    return c.json({
      ok: true,
      already_verified: true,
      item: existing,
    });
  }

  const expiresAt = nowSec + EARLY_ACCESS_DAYS * 86400;
  const ip = c.req.header('cf-connecting-ip') ?? null;

  const batchRes = await c.env.DB.batch([
    c.env.DB.prepare(
      `UPDATE saas_users
       SET phone_verified_at = ?,
           verify_method = COALESCE(verify_method, 'zalo_manual'),
           lead_status = 'trial_active',
           last_active_at = COALESCE(last_active_at, ?)
       WHERE id = ? AND phone_verified_at IS NULL`,
    ).bind(nowSec, nowSec, userId),
    c.env.DB.prepare(
      `UPDATE licenses
       SET plan = 'early_access',
           max_machines = 1,
           issued_at = ?,
           expires_at = ?,
           revoked = 0,
           notes = ?
       WHERE key = ? AND LOWER(plan) = 'trial_pending' AND revoked = 0`,
    ).bind(
      nowSec,
      expiresAt,
      `Miễn phí trải nghiệm sớm - Đầy đủ tính năng (Đã duyệt Zalo, tối đa 1 máy) | SĐT: ${existing.phone_display ?? existing.email ?? ''}`,
      existing.license_key,
    ),
    c.env.DB.prepare(
      `INSERT INTO audit_log (ts, event, license_key, fingerprint, ip, ok, detail)
       VALUES (?, 'admin_approve_trial', ?, ?, ?, 1, 'early_access')`,
    ).bind(nowSec, existing.license_key, `user:${userId}`, ip),
  ]);

  const approvedNow = (batchRes[0]?.meta?.changes ?? 0) > 0;
  const refreshedList = await queryAllLeads(c.env.DB, todayVn, nowSec, userId);
  return c.json({
    ok: true,
    already_verified: !approvedNow,
    item: refreshedList[0] ?? existing,
  });
}

/**
 * PATCH /admin/saas-leads/:userId
 * Updates lead_status and/or sales_notes (and optionally upgrades license in one call).
 */
export async function updateSaasLeadAdmin(c: Context<{ Bindings: CrmAdminEnv }>) {
  const userId = (c.req.param('userId') ?? '').trim();
  if (!userId) {
    return c.json({ error: 'missing_user_id' }, 400);
  }

  let body: {
    lead_status?: unknown;
    sales_notes?: unknown;
  };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'invalid_json' }, 400);
  }

  const updates: string[] = [];
  const binds: Array<string | number | null> = [];

  if (body.lead_status !== undefined) {
    const status = typeof body.lead_status === 'string' ? body.lead_status.trim() : '';
    if (!VALID_LEAD_STATUSES.has(status)) {
      return c.json({ error: 'invalid_lead_status' }, 400);
    }
    updates.push('lead_status = ?');
    binds.push(status);
  }

  if (body.sales_notes !== undefined) {
    const notes =
      body.sales_notes === null
        ? null
        : typeof body.sales_notes === 'string'
          ? body.sales_notes.trim().slice(0, 2000)
          : null;
    updates.push('sales_notes = ?');
    binds.push(notes);
  }

  if (updates.length === 0) {
    return c.json({ error: 'no_fields_to_update' }, 400);
  }

  binds.push(userId);
  const res = await c.env.DB.prepare(
    `UPDATE saas_users SET ${updates.join(', ')} WHERE id = ?`,
  )
    .bind(...binds)
    .run();

  if ((res.meta?.changes ?? 0) === 0) {
    return c.json({ error: 'user_not_found' }, 404);
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const todayVn = getVietnamDateKey(nowSec);
  await audit(
    c.env.DB,
    'admin_update_lead',
    true,
    null,
    `user:${userId}`,
    c.req.header('cf-connecting-ip') ?? null,
    body.lead_status ? `status:${String(body.lead_status)}` : 'notes',
  );

  const refreshed = await queryAllLeads(c.env.DB, todayVn, nowSec, userId);
  return c.json({ ok: true, item: refreshed[0] ?? null });
}

/**
 * POST /admin/saas-leads/:userId/reset-password-code
 * Generates a one-time 15-minute password reset code for Admin to send over Zalo.
 */
export async function resetSaasPasswordCodeAdmin(c: Context<{ Bindings: CrmAdminEnv }>) {
  const userId = (c.req.param('userId') ?? '').trim();
  if (!userId) {
    return c.json({ error: 'missing_user_id' }, 400);
  }

  const user = await c.env.DB.prepare(
    'SELECT id, company_name, phone_display, phone, phone_e164, email FROM saas_users WHERE id = ?',
  )
    .bind(userId)
    .first<{
      id: string;
      company_name: string;
      phone_display: string | null;
      phone: string | null;
      phone_e164: string | null;
      email: string | null;
    }>();

  if (!user) {
    return c.json({ error: 'user_not_found' }, 404);
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const expiresAt = nowSec + RESET_CODE_TTL_SECONDS;
  const resetCode = generateResetCode();
  const codeHash = await hashPassword(resetCode);

  await c.env.DB.prepare(
    `UPDATE saas_users
     SET password_reset_code_hash = ?,
         password_reset_expires_at = ?
     WHERE id = ?`,
  )
    .bind(codeHash, expiresAt, userId)
    .run();

  await audit(
    c.env.DB,
    'admin_reset_password_code',
    true,
    null,
    `user:${userId}`,
    c.req.header('cf-connecting-ip') ?? null,
    'issued_15m',
  );

  const phoneDisplay = resolvePhoneDisplay(user.phone_display, user.phone, user.phone_e164);
  const zaloUrl = buildZaloMeUrl(phoneDisplay || user.phone_e164);
  const zaloTemplate = `SmartCut gửi anh/chị mã đặt lại mật khẩu 1 lần (hiệu lực 15 phút): ${resetCode} — Vào https://smartcut-app.pages.dev chọn "Quên mật khẩu?" để đổi mật khẩu mới.`;

  return c.json({
    ok: true,
    user_id: user.id,
    company_name: user.company_name,
    phone_display: phoneDisplay,
    zalo_url: zaloUrl,
    email: user.email,
    reset_code: resetCode,
    expires_at: expiresAt,
    expires_in_seconds: RESET_CODE_TTL_SECONDS,
    zalo_template: zaloTemplate,
  });
}

function escapeCsvCell(value: unknown, guardFormula = true): string {
  let text = String(value ?? '');
  if (guardFormula && /^[=+\-@\t\r]/.test(text)) {
    text = `'${text}`;
  }
  const escaped = text.replace(/"/g, '""');
  return `"${escaped}"`;
}

function formatVnTimestamp(sec: number | null): string {
  if (!sec) return '';
  const shifted = new Date((sec + 7 * 3600) * 1000);
  const yyyy = shifted.getUTCFullYear();
  const mm = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(shifted.getUTCDate()).padStart(2, '0');
  const hh = String(shifted.getUTCHours()).padStart(2, '0');
  const mi = String(shifted.getUTCMinutes()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd} ${hh}:${mi}`;
}

function leadStatusLabelVi(status: string): string {
  switch (status) {
    case 'pending_zalo':
      return 'Chờ duyệt Zalo';
    case 'trial_active':
      return 'Trải nghiệm sớm';
    case 'hot_lead':
      return 'HOT LEAD';
    case 'contacted':
      return 'Đã liên hệ';
    case 'paid':
      return 'Đã trả phí';
    case 'expired':
      return 'Hết hạn';
    default:
      return status;
  }
}

/**
 * GET /admin/saas-leads/export.csv?filter=...&q=...
 * UTF-8 BOM CSV ready to open directly in Microsoft Excel with Vietnamese diacritics intact.
 */
export async function exportSaasLeadsCsvAdmin(c: Context<{ Bindings: CrmAdminEnv }>) {
  const nowSec = Math.floor(Date.now() / 1000);
  const todayVn = getVietnamDateKey(nowSec);
  const filter = (c.req.query('filter') ?? c.req.query('status') ?? 'all').trim().toLowerCase();
  const q = c.req.query('q') ?? '';

  const allItems = await queryAllLeads(c.env.DB, todayVn, nowSec);
  const items = filterLeads(allItems, filter, q);

  const header = [
    'Tên xưởng',
    'SĐT',
    'Email',
    'Mã Zalo',
    'Trạng thái CRM',
    'Gói bản quyền',
    'Ngày còn lại',
    'Báo giá hôm nay',
    'MiniCAD hôm nay',
    'STEP 3D hôm nay',
    'Tổng báo giá',
    'Tổng MiniCAD',
    'Tổng STEP 3D',
    'Mã License',
    'Ngày đăng ký (VN)',
    'Hoạt động cuối (VN)',
    'Ghi chú sale',
  ];

  const lines: string[] = [header.map((h) => escapeCsvCell(h, false)).join(',')];
  for (const item of items) {
    const todayQuotesStr = item.unlimited
      ? `${item.today_quotes_used} (Không giới hạn)`
      : `${item.today_quotes_used}/${item.today_quotes_limit}`;
    const todayMinicadStr = item.unlimited
      ? `${item.today_minicad_used} (Không giới hạn)`
      : `${item.today_minicad_used}/${item.today_minicad_limit}`;
    const todayStepStr = item.unlimited
      ? `${item.today_step_imports_used} (Không giới hạn)`
      : `${item.today_step_imports_used}/${item.today_step_imports_limit}`;
    const daysRemainingStr =
      item.license_status === 'PendingZalo'
        ? 'Chờ kích hoạt'
        : isTrialPlan(item.license_plan) || item.days_left > 0
          ? String(item.days_left)
          : '0';

    lines.push(
      [
        escapeCsvCell(item.company_name),
        escapeCsvCell(item.phone_display ?? ''),
        escapeCsvCell(item.email ?? ''),
        escapeCsvCell(item.zalo_verify_code ?? ''),
        escapeCsvCell(leadStatusLabelVi(item.effective_status)),
        escapeCsvCell(item.license_plan),
        escapeCsvCell(daysRemainingStr, false),
        escapeCsvCell(todayQuotesStr, false),
        escapeCsvCell(todayMinicadStr, false),
        escapeCsvCell(todayStepStr, false),
        escapeCsvCell(item.total_quotes_created, false),
        escapeCsvCell(item.total_minicad_opens, false),
        escapeCsvCell(item.total_step_imports, false),
        escapeCsvCell(item.license_key),
        escapeCsvCell(formatVnTimestamp(item.created_at), false),
        escapeCsvCell(formatVnTimestamp(item.last_active_at), false),
        escapeCsvCell(item.sales_notes),
      ].join(','),
    );
  }

  const csvBody = `\uFEFF${lines.join('\r\n')}\r\n`;
  return new Response(csvBody, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="smartcut-crm-leads-${todayVn}.csv"`,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store',
      'X-Frame-Options': 'DENY',
    },
  });
}
