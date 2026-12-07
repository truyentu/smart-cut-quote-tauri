import type { Context } from 'hono';
import { getLicense } from '../lib/db';
import { consumeRateLimit } from '../lib/ratelimit';
import { sanitizeDxfFilename, sanitizeScreenshotDataUrl } from '../lib/sanitize';
import { notifyTelegram, type TelegramEnv } from '../lib/telegram';

type FeedbackEnv = TelegramEnv & {
  DB: D1Database;
  RATELIMIT: KVNamespace;
};

const MAX_MESSAGE_LEN = 8_000;
const MAX_TITLE_LEN = 240;
const MAX_SCREENSHOT_BYTES = 750_000; // ~550KB binary base64
const MAX_DXF_BYTES = 550_000;        // ~550KB DXF text
const MAX_DIAGNOSTICS_BYTES = 64_000;
const CRASH_DEDUP_WINDOW_SECONDS = 6 * 3600; // 6 hours

function makeReportId(prefix: 'FB' | 'CR'): string {
  const bytes = new Uint8Array(4);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
  const stamp = Math.floor(Date.now() / 1000).toString(36).toUpperCase().slice(-4);
  return `${prefix}-${stamp}-${hex}`;
}

async function computeSha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

async function checkHourlyRateLimit(
  kv: KVNamespace | undefined,
  bucketPrefix: string,
  subject: string,
  limit: number,
): Promise<{ allowed: boolean; kvFailed: boolean }> {
  const hourBucket = Math.floor(Date.now() / 3_600_000);
  const key = `rl:${bucketPrefix}:${subject}:${hourBucket}`;
  return consumeRateLimit(kv, key, limit, 3600, 'deny');
}

function cleanOptionalText(value: unknown, maxLen: number): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, maxLen);
}

async function resolveCustomerMetadata(
  db: D1Database,
  licenseKey: string | null,
): Promise<{ customerName: string | null; customerEmail: string | null }> {
  if (!licenseKey) {
    return { customerName: null, customerEmail: null };
  }
  let customerName: string | null = null;
  let customerEmail: string | null = null;

  const lic = await getLicense(db, licenseKey);
  if (lic) {
    customerName = lic.customer_name;
    customerEmail = lic.customer_email;
  }

  if (!customerName || !customerEmail) {
    const saasOwner = await db
      .prepare(
        `SELECT u.company_name, COALESCE(u.email, u.phone_display, u.phone) AS contact_id
         FROM saas_workspaces w
         JOIN saas_users u ON u.id = w.owner_user_id
         WHERE w.license_key = ?
         LIMIT 1`,
      )
      .bind(licenseKey)
      .first<{ company_name: string; contact_id: string | null }>()
      .catch(() => null);
    if (saasOwner) {
      customerName = customerName || saasOwner.company_name || null;
      customerEmail = customerEmail || saasOwner.contact_id || null;
    }
  }

  return { customerName, customerEmail };
}

/**
 * Public endpoint: POST /feedback
 * User-initiated bug report, feature request, or general feedback from inside SmartCut.
 */
export async function submitFeedback(c: Context<{ Bindings: FeedbackEnv }>) {
  const ip = c.req.header('cf-connecting-ip') ?? 'local';

  // Enforce hourly IP rate limit BEFORE parsing JSON body; fail closed on KV error to protect D1 & Telegram.
  const rl = await checkHourlyRateLimit(c.env.RATELIMIT, 'fb:ip', ip, 10);
  if (!rl.allowed) {
    if (rl.kvFailed) {
      return c.json({ error: 'Hệ thống tiếp nhận phản hồi đang bận, vui lòng thử lại sau.' }, 503);
    }
    return c.json({ error: 'Bạn đã gửi quá nhiều phản hồi trong giờ này, vui lòng thử lại sau.' }, 429);
  }

  let body: Record<string, unknown>;
  try {
    body = await c.req.json<Record<string, unknown>>();
  } catch {
    return c.json({ error: 'Invalid JSON payload' }, 400);
  }

  const rawKind = String(body.kind || 'feedback').toLowerCase();
  const kind: 'bug' | 'feature' | 'feedback' =
    rawKind === 'bug' || rawKind === 'feature' ? rawKind : 'feedback';

  const message = cleanOptionalText(body.message, MAX_MESSAGE_LEN);
  if (!message) {
    return c.json({ error: 'Nội dung phản hồi không được để trống' }, 400);
  }

  const title =
    cleanOptionalText(body.title, MAX_TITLE_LEN) ??
    message.split(/\r?\n/)[0].slice(0, 120);

  const licenseKey = cleanOptionalText(body.license_key, 80);
  const contact = cleanOptionalText(body.contact, 160);
  const appVersion = cleanOptionalText(body.app_version, 40);
  const osInfo = cleanOptionalText(body.os_info, 120);
  const route = cleanOptionalText(body.route, 120);

  let screenshotData: string | null = null;
  if (typeof body.screenshot_data === 'string' && body.screenshot_data.trim()) {
    const raw = body.screenshot_data.trim();
    if (raw.length > MAX_SCREENSHOT_BYTES) {
      return c.json({ error: 'Ảnh chụp màn hình quá lớn (tối đa ~500KB)' }, 413);
    }
    const cleanImg = sanitizeScreenshotDataUrl(raw);
    if (!cleanImg) {
      return c.json({ error: 'Định dạng ảnh không hợp lệ' }, 400);
    }
    screenshotData = cleanImg;
  }

  let dxfName: string | null = null;
  let dxfContent: string | null = null;
  if (typeof body.dxf_content === 'string' && body.dxf_content.trim()) {
    if (body.dxf_content.length > MAX_DXF_BYTES) {
      return c.json({ error: 'File DXF đính kèm vượt quá giới hạn 500KB' }, 413);
    }
    dxfContent = body.dxf_content;
    dxfName = sanitizeDxfFilename(body.dxf_name, 'attached.dxf');
  }

  let diagnosticsJson: string | null = null;
  const consentAccepted = body.consent_accepted === true;
  if (body.diagnostics !== undefined && body.diagnostics !== null) {
    const baseObj =
      typeof body.diagnostics === 'string'
        ? { raw: body.diagnostics }
        : typeof body.diagnostics === 'object'
          ? (body.diagnostics as Record<string, unknown>)
          : { value: body.diagnostics };
    const serialized = JSON.stringify({
      ...baseObj,
      consent_accepted: consentAccepted,
    });
    diagnosticsJson = serialized.slice(0, MAX_DIAGNOSTICS_BYTES);
  } else if (consentAccepted) {
    diagnosticsJson = JSON.stringify({ consent_accepted: true });
  }

  const { customerName, customerEmail } = await resolveCustomerMetadata(c.env.DB, licenseKey);

  const id = makeReportId('FB');
  const now = Math.floor(Date.now() / 1000);

  await c.env.DB.prepare(
    `INSERT INTO feedback_reports (
      id, kind, source, title, message, contact,
      license_key, customer_name, customer_email,
      app_version, os_info, route, error_hash, occurrences,
      diagnostics_json, screenshot_data, dxf_name, dxf_content,
      status, telegram_sent, ip, created_at, updated_at
    ) VALUES (?, ?, 'user_feedback', ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 1, ?, ?, ?, ?, 'new', 0, ?, ?, ?)`,
  )
    .bind(
      id,
      kind,
      title,
      message,
      contact,
      licenseKey,
      customerName,
      customerEmail,
      appVersion,
      osInfo,
      route,
      diagnosticsJson,
      screenshotData,
      dxfName,
      dxfContent,
      ip,
      now,
      now,
    )
    .run();

  // Privacy-safe opaque alert (zero PII, screenshots, or DXFs sent to Telegram)
  const tg = await notifyTelegram(c.env, {
    id,
    kind,
    source: 'user_feedback',
    appVersion,
  });

  if (tg.sent) {
    await c.env.DB.prepare('UPDATE feedback_reports SET telegram_sent = 1 WHERE id = ?')
      .bind(id)
      .run();
  }

  return c.json({
    ok: true,
    id,
    telegram_sent: tg.sent,
  });
}

/**
 * Public endpoint: POST /crash
 * Silent automatic crash reporting (React ErrorBoundary, JS unhandled errors, Rust panic hook).
 * Privacy-by-design: NEVER accepts/persists customer DXF files or screenshots.
 */
export async function submitCrash(c: Context<{ Bindings: FeedbackEnv }>) {
  const ip = c.req.header('cf-connecting-ip') ?? 'local';

  // Enforce hourly IP rate limit BEFORE parsing JSON body; fail closed on KV error to protect D1 & Telegram.
  const rl = await checkHourlyRateLimit(c.env.RATELIMIT, 'cr:ip', ip, 15);
  if (!rl.allowed) {
    if (rl.kvFailed) {
      return c.json({ error: 'Crash telemetry temporarily unavailable' }, 503);
    }
    return c.json({ error: 'Crash rate limit reached' }, 429);
  }

  let body: Record<string, unknown>;
  try {
    body = await c.req.json<Record<string, unknown>>();
  } catch {
    return c.json({ error: 'Invalid JSON payload' }, 400);
  }

  const message = cleanOptionalText(body.message, MAX_MESSAGE_LEN);
  if (!message) {
    return c.json({ error: 'Missing crash message' }, 400);
  }

  const layer = cleanOptionalText(body.layer, 40) ?? 'runtime';
  const title = cleanOptionalText(body.title, MAX_TITLE_LEN) ?? `[${layer}] ${message.slice(0, 120)}`;
  const licenseKey = cleanOptionalText(body.license_key, 80);
  const appVersion = cleanOptionalText(body.app_version, 40) ?? 'unknown';
  const osInfo = cleanOptionalText(body.os_info, 120);
  const route = cleanOptionalText(body.route, 120);
  const stack = cleanOptionalText(body.stack, 16_000);

  // Deterministic crash signature for deduplication (avoid Telegram storms)
  const topFrame = (stack || '').split(/\r?\n/).slice(0, 3).join('|');
  const rawProvidedHash = cleanOptionalText(body.error_hash, 64);
  const providedHash = rawProvidedHash && /^[a-f0-9]{8,64}$/i.test(rawProvidedHash) ? rawProvidedHash.toLowerCase() : null;
  const errorHash =
    providedHash ?? (await computeSha256Hex(`${layer}|${appVersion}|${message.slice(0, 240)}|${topFrame}`)).slice(0, 32);

  const now = Math.floor(Date.now() / 1000);

  // Deduplicate active unresolved crash with same signature within window
  const existing = await c.env.DB.prepare(
    `SELECT id, occurrences FROM feedback_reports
     WHERE kind = 'crash' AND error_hash = ? AND status != 'resolved' AND updated_at >= ?
     ORDER BY updated_at DESC LIMIT 1`,
  )
    .bind(errorHash, now - CRASH_DEDUP_WINDOW_SECONDS)
    .first<{ id: string; occurrences: number }>();

  if (existing) {
    const nextCount = Number(existing.occurrences || 1) + 1;
    await c.env.DB.prepare(
      'UPDATE feedback_reports SET occurrences = ?, updated_at = ? WHERE id = ?',
    )
      .bind(nextCount, now, existing.id)
      .run();

    return c.json({
      ok: true,
      id: existing.id,
      deduplicated: true,
      occurrences: nextCount,
      telegram_sent: false,
    });
  }

  const { customerName, customerEmail } = await resolveCustomerMetadata(c.env.DB, licenseKey);

  const diagnosticsPayload = {
    layer,
    stack,
    recent_errors: Array.isArray(body.recent_errors) ? body.recent_errors.slice(-20) : undefined,
    extra: body.diagnostics && typeof body.diagnostics === 'object' ? body.diagnostics : undefined,
  };
  const diagnosticsJson = JSON.stringify(diagnosticsPayload).slice(0, MAX_DIAGNOSTICS_BYTES);

  const id = makeReportId('CR');

  await c.env.DB.prepare(
    `INSERT INTO feedback_reports (
      id, kind, source, title, message, contact,
      license_key, customer_name, customer_email,
      app_version, os_info, route, error_hash, occurrences,
      diagnostics_json, screenshot_data, dxf_name, dxf_content,
      status, telegram_sent, ip, created_at, updated_at
    ) VALUES (?, 'crash', 'auto_crash', ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, 1, ?, NULL, NULL, NULL, 'new', 0, ?, ?, ?)`,
  )
    .bind(
      id,
      title,
      message,
      licenseKey,
      customerName,
      customerEmail,
      appVersion,
      osInfo,
      route,
      errorHash,
      diagnosticsJson,
      ip,
      now,
      now,
    )
    .run();

  // Privacy-safe opaque alert (zero PII or diagnostics sent to Telegram)
  const tg = await notifyTelegram(c.env, {
    id,
    kind: 'crash',
    source: 'auto_crash',
    appVersion,
  });

  if (tg.sent) {
    await c.env.DB.prepare('UPDATE feedback_reports SET telegram_sent = 1 WHERE id = ?')
      .bind(id)
      .run();
  }

  return c.json({
    ok: true,
    id,
    deduplicated: false,
    occurrences: 1,
    telegram_sent: tg.sent,
  });
}

/**
 * Admin endpoint: GET /admin/feedback
 * Lists feedback & crash reports (lightweight without inline screenshot/DXF blobs).
 */
export async function listFeedbackAdmin(c: Context<{ Bindings: { DB: D1Database } }>) {
  const kind = c.req.query('kind');
  const status = c.req.query('status');

  const clauses: string[] = [];
  const binds: unknown[] = [];
  if (kind && ['crash', 'bug', 'feature', 'feedback'].includes(kind)) {
    clauses.push('kind = ?');
    binds.push(kind);
  }
  if (status && ['new', 'in_progress', 'resolved'].includes(status)) {
    clauses.push('status = ?');
    binds.push(status);
  }

  const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  const listSql = `
    SELECT
      id, kind, source, title, message, contact,
      license_key, customer_name, customer_email,
      app_version, os_info, route, error_hash, occurrences,
      status, admin_note, telegram_sent, created_at, updated_at,
      dxf_name,
      CASE WHEN screenshot_data IS NOT NULL AND length(screenshot_data) > 0 THEN 1 ELSE 0 END AS has_screenshot,
      CASE WHEN dxf_content IS NOT NULL AND length(dxf_content) > 0 THEN 1 ELSE 0 END AS has_dxf
    FROM feedback_reports
    ${where}
    ORDER BY updated_at DESC
    LIMIT 200
  `;

  const result = await c.env.DB.prepare(listSql).bind(...binds).all();
  const counts = await c.env.DB.prepare(
    `SELECT
      COUNT(*) AS total,
      SUM(CASE WHEN status = 'new' THEN 1 ELSE 0 END) AS new_count,
      SUM(CASE WHEN kind = 'crash' THEN 1 ELSE 0 END) AS crash_count,
      SUM(CASE WHEN kind = 'feature' THEN 1 ELSE 0 END) AS feature_count,
      SUM(CASE WHEN kind = 'bug' THEN 1 ELSE 0 END) AS bug_count
    FROM feedback_reports`,
  ).first<{
    total: number;
    new_count: number | null;
    crash_count: number | null;
    feature_count: number | null;
    bug_count: number | null;
  }>();

  return c.json({
    items: result.results,
    summary: {
      total: Number(counts?.total ?? 0),
      new_count: Number(counts?.new_count ?? 0),
      crash_count: Number(counts?.crash_count ?? 0),
      feature_count: Number(counts?.feature_count ?? 0),
      bug_count: Number(counts?.bug_count ?? 0),
    },
  });
}

/**
 * Admin endpoint: GET /admin/feedback/:id
 * Returns full details including diagnostics_json, screenshot_data, and attached DXF content.
 */
export async function getFeedbackDetailAdmin(c: Context<{ Bindings: { DB: D1Database } }>) {
  const id = c.req.param('id');
  if (!id) return c.json({ error: 'missing id' }, 400);

  const row = await c.env.DB.prepare('SELECT * FROM feedback_reports WHERE id = ?')
    .bind(id)
    .first();
  if (!row) return c.json({ error: 'not found' }, 404);
  return c.json({ item: row });
}

/**
 * Admin endpoint: PATCH /admin/feedback/:id
 * Updates status ('new' | 'in_progress' | 'resolved') and/or admin_note.
 */
export async function updateFeedbackAdmin(c: Context<{ Bindings: { DB: D1Database } }>) {
  const id = c.req.param('id');
  if (!id) return c.json({ error: 'missing id' }, 400);

  let body: { status?: string; admin_note?: string | null };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'Invalid JSON' }, 400);
  }

  const updates: string[] = [];
  const binds: unknown[] = [];

  if (body.status !== undefined) {
    if (!['new', 'in_progress', 'resolved'].includes(body.status)) {
      return c.json({ error: 'Invalid status' }, 400);
    }
    updates.push('status = ?');
    binds.push(body.status);
  }

  if (body.admin_note !== undefined) {
    updates.push('admin_note = ?');
    binds.push(body.admin_note === null ? null : String(body.admin_note).slice(0, 2000));
  }

  if (updates.length === 0) {
    return c.json({ error: 'No fields to update' }, 400);
  }

  updates.push('updated_at = ?');
  binds.push(Math.floor(Date.now() / 1000));
  binds.push(id);

  const res = await c.env.DB.prepare(
    `UPDATE feedback_reports SET ${updates.join(', ')} WHERE id = ?`,
  )
    .bind(...binds)
    .run();

  if (!res.meta.changes) {
    return c.json({ error: 'not found' }, 404);
  }

  return c.json({ ok: true });
}
