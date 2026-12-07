import type { Context } from 'hono';
import { audit } from '../lib/db';
import type { SaasEnv, SaasVariables } from './saas';

type SaasHonoEnv = {
  Bindings: SaasEnv;
  Variables: SaasVariables;
};

type AdminNotifEnv = {
  DB: D1Database;
};

const VALID_SEVERITIES = new Set(['offer', 'info', 'warning']);
const VALID_ACK_ACTIONS = new Set(['seen', 'clicked', 'dismissed']);

export interface SaasAccountNotification {
  id: string;
  target_user_id: string | null;
  title: string;
  body: string;
  severity: 'offer' | 'info' | 'warning';
  cta_label: string | null;
  cta_url: string | null;
  dismissible: boolean;
  starts_at: number;
  expires_at: number | null;
  created_at: number;
  seen_at: number | null;
  clicked_at: number | null;
}

interface RawUserNotifRow {
  id: string;
  target_user_id: string | null;
  title: string;
  body: string;
  severity: string;
  cta_label: string | null;
  cta_url: string | null;
  dismissible: number;
  starts_at: number;
  expires_at: number | null;
  created_at: number;
  seen_at: number | null;
  clicked_at: number | null;
}

interface RawAdminNotifRow {
  id: string;
  target_user_id: string | null;
  target_company_name: string | null;
  target_phone_display: string | null;
  title: string;
  body: string;
  severity: string;
  cta_label: string | null;
  cta_url: string | null;
  dismissible: number;
  starts_at: number;
  expires_at: number | null;
  active: number;
  created_at: number;
  seen_count: number;
  clicked_count: number;
  dismissed_count: number;
}

function sanitizeCtaUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.length > 512) return null;
  // Allow only safe https:// links (e.g. https://zalo.me/0377472967) or internal action tokens (`action:open_account`)
  if (
    trimmed.startsWith('https://') ||
    trimmed === 'action:open_account' ||
    trimmed === 'action:link_license'
  ) {
    return trimmed;
  }
  return null;
}

function normalizeSeverity(raw: unknown): 'offer' | 'info' | 'warning' {
  const s = typeof raw === 'string' ? raw.trim().toLowerCase() : 'offer';
  if (VALID_SEVERITIES.has(s)) {
    return s as 'offer' | 'info' | 'warning';
  }
  return 'offer';
}

/**
 * Fetches active, non-dismissed notifications & offers for a verified SaaS user.
 * Gracefully returns `[]` if migration 0007 has not been applied yet on a test DB.
 */
export async function fetchActiveUserNotifications(
  db: D1Database,
  userId: string,
  nowSec: number,
  verified: boolean,
): Promise<SaasAccountNotification[]> {
  if (!verified) {
    return [];
  }
  try {
    const res = await db
      .prepare(
        `SELECT
           n.id,
           n.target_user_id,
           n.title,
           n.body,
           n.severity,
           n.cta_label,
           n.cta_url,
           n.dismissible,
           n.starts_at,
           n.expires_at,
           n.created_at,
           r.seen_at,
           r.clicked_at
         FROM saas_notifications n
         LEFT JOIN saas_notification_reads r
           ON r.notification_id = n.id AND r.user_id = ?
         WHERE n.active = 1
           AND n.starts_at <= ?
           AND (n.expires_at IS NULL OR n.expires_at > ?)
           AND (n.target_user_id IS NULL OR n.target_user_id = ?)
           AND (r.dismissed_at IS NULL OR n.dismissible = 0)
         ORDER BY
           CASE WHEN n.target_user_id IS NOT NULL THEN 0 ELSE 1 END,
           n.created_at DESC
         LIMIT 20`,
      )
      .bind(userId, nowSec, nowSec, userId)
      .all<RawUserNotifRow>();

    return (res.results ?? []).map((row) => ({
      id: row.id,
      target_user_id: row.target_user_id,
      title: row.title,
      body: row.body,
      severity: normalizeSeverity(row.severity),
      cta_label: row.cta_label,
      cta_url: row.cta_url,
      dismissible: row.dismissible !== 0,
      starts_at: Number(row.starts_at),
      expires_at: row.expires_at !== null && row.expires_at !== undefined ? Number(row.expires_at) : null,
      created_at: Number(row.created_at),
      seen_at: row.seen_at !== null && row.seen_at !== undefined ? Number(row.seen_at) : null,
      clicked_at: row.clicked_at !== null && row.clicked_at !== undefined ? Number(row.clicked_at) : null,
    }));
  } catch {
    return [];
  }
}

/**
 * POST /saas/notifications/:id/ack
 * Records seen / clicked / dismissed engagement for a notification/offer.
 */
export async function ackNotificationSaas(c: Context<SaasHonoEnv>) {
  const auth = c.get('saas');
  const notifId = (c.req.param('id') ?? '').trim();
  if (!notifId || notifId.length > 80) {
    return c.json({ error: 'invalid_notification_id' }, 400);
  }

  let body: { action?: unknown };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'invalid_json' }, 400);
  }

  const action = typeof body.action === 'string' ? body.action.trim().toLowerCase() : '';
  if (!VALID_ACK_ACTIONS.has(action)) {
    return c.json({ error: 'invalid_ack_action' }, 400);
  }

  const notif = await c.env.DB.prepare(
    `SELECT id, target_user_id, dismissible, active
     FROM saas_notifications
     WHERE id = ?`,
  )
    .bind(notifId)
    .first<{
      id: string;
      target_user_id: string | null;
      dismissible: number;
      active: number;
    }>();

  if (!notif || (notif.target_user_id !== null && notif.target_user_id !== auth.user_id)) {
    return c.json({ error: 'notification_not_found' }, 404);
  }

  const nowSec = Math.floor(Date.now() / 1000);
  // PDPL Compliance (NĐ 356/2025): Do NOT record behavioral impression (`seen_at`) or click (`clicked_at`) tracking.
  // Only persist explicit user UI dismissal (`dismissed_at`) so closed notices stay hidden.
  if (action !== 'dismissed') {
    return c.json({
      ok: true,
      id: notifId,
      action,
      recorded_at: nowSec,
      tracking_disabled: true,
    });
  }

  const dismissedVal = notif.dismissible !== 0 ? nowSec : null;
  if (dismissedVal !== null) {
    await c.env.DB.prepare(
      `INSERT INTO saas_notification_reads (notification_id, user_id, seen_at, clicked_at, dismissed_at)
       VALUES (?, ?, NULL, NULL, ?)
       ON CONFLICT(notification_id, user_id) DO UPDATE SET
         dismissed_at = COALESCE(excluded.dismissed_at, saas_notification_reads.dismissed_at)`,
    )
      .bind(notifId, auth.user_id, dismissedVal)
      .run();
  }

  return c.json({
    ok: true,
    id: notifId,
    action,
    recorded_at: nowSec,
  });
}

/**
 * GET /admin/notifications
 * Lists all Admin-created notifications & offers with real engagement stats.
 */
export async function listNotificationsAdmin(c: Context<{ Bindings: AdminNotifEnv }>) {
  const res = await c.env.DB.prepare(
    `SELECT
       n.id,
       n.target_user_id,
       u.company_name AS target_company_name,
       COALESCE(u.phone_display, u.phone, u.email) AS target_phone_display,
       n.title,
       n.body,
       n.severity,
       n.cta_label,
       n.cta_url,
       n.dismissible,
       n.starts_at,
       n.expires_at,
       n.active,
       n.created_at,
       (SELECT COUNT(*) FROM saas_notification_reads r WHERE r.notification_id = n.id AND r.seen_at IS NOT NULL) AS seen_count,
       (SELECT COUNT(*) FROM saas_notification_reads r WHERE r.notification_id = n.id AND r.clicked_at IS NOT NULL) AS clicked_count,
       (SELECT COUNT(*) FROM saas_notification_reads r WHERE r.notification_id = n.id AND r.dismissed_at IS NOT NULL) AS dismissed_count
     FROM saas_notifications n
     LEFT JOIN saas_users u ON u.id = n.target_user_id
     ORDER BY n.created_at DESC
     LIMIT 200`,
  ).all<RawAdminNotifRow>();

  const items = (res.results ?? []).map((row) => ({
    id: row.id,
    target_user_id: row.target_user_id,
    target_company_name: row.target_company_name,
    target_phone_display: row.target_phone_display,
    title: row.title,
    body: row.body,
    severity: normalizeSeverity(row.severity),
    cta_label: row.cta_label,
    cta_url: row.cta_url,
    dismissible: row.dismissible !== 0,
    starts_at: Number(row.starts_at),
    expires_at: row.expires_at !== null && row.expires_at !== undefined ? Number(row.expires_at) : null,
    active: row.active !== 0,
    created_at: Number(row.created_at),
    seen_count: Number(row.seen_count ?? 0),
    clicked_count: Number(row.clicked_count ?? 0),
    dismissed_count: Number(row.dismissed_count ?? 0),
  }));

  return c.json({ items });
}

/**
 * POST /admin/notifications
 * Creates either a broadcast notification (`target_user_id: null`) or a targeted offer for one workshop.
 */
export async function createNotificationAdmin(c: Context<{ Bindings: AdminNotifEnv }>) {
  let body: {
    target_user_id?: unknown;
    title?: unknown;
    body?: unknown;
    severity?: unknown;
    cta_label?: unknown;
    cta_url?: unknown;
    dismissible?: unknown;
    expires_in_days?: unknown;
  };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'invalid_json' }, 400);
  }

  const title = typeof body.title === 'string' ? body.title.trim() : '';
  const message = typeof body.body === 'string' ? body.body.trim() : '';
  if (!title || title.length > 160) {
    return c.json({ error: 'invalid_title' }, 400);
  }
  if (!message || message.length > 2000) {
    return c.json({ error: 'invalid_body' }, 400);
  }

  const rawTarget = typeof body.target_user_id === 'string' ? body.target_user_id.trim() : '';
  const targetUserId = rawTarget.length > 0 ? rawTarget : null;
  if (targetUserId) {
    const exists = await c.env.DB.prepare('SELECT id FROM saas_users WHERE id = ?')
      .bind(targetUserId)
      .first<{ id: string }>();
    if (!exists) {
      return c.json({ error: 'target_user_not_found' }, 404);
    }
  }

  const severity = normalizeSeverity(body.severity);
  const ctaLabel =
    typeof body.cta_label === 'string' && body.cta_label.trim().length > 0
      ? body.cta_label.trim().slice(0, 80)
      : null;
  const rawUrl = typeof body.cta_url === 'string' ? body.cta_url.trim() : '';
  const ctaUrl = rawUrl ? sanitizeCtaUrl(rawUrl) : null;
  if (rawUrl && !ctaUrl) {
    return c.json({ error: 'invalid_cta_url' }, 400);
  }

  const dismissible = body.dismissible === false ? 0 : 1;
  const nowSec = Math.floor(Date.now() / 1000);
  let expiresAt: number | null = null;
  if (body.expires_in_days !== undefined && body.expires_in_days !== null && body.expires_in_days !== '') {
    const days = Number(body.expires_in_days);
    if (!Number.isFinite(days) || days < 1 || days > 3650) {
      return c.json({ error: 'invalid_expires_in_days' }, 400);
    }
    expiresAt = nowSec + Math.round(days) * 86400;
  }

  const id = `ntf_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  await c.env.DB.prepare(
    `INSERT INTO saas_notifications (
       id, target_user_id, title, body, severity, cta_label, cta_url,
       dismissible, starts_at, expires_at, active, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
  )
    .bind(
      id,
      targetUserId,
      title,
      message,
      severity,
      ctaLabel,
      ctaUrl,
      dismissible,
      nowSec,
      expiresAt,
      nowSec,
    )
    .run();

  await audit(
    c.env.DB,
    'admin_create_notification',
    true,
    null,
    targetUserId ? `user:${targetUserId}` : 'broadcast',
    c.req.header('cf-connecting-ip') ?? null,
    `${id}:${severity}`,
  );

  return c.json(
    {
      ok: true,
      item: {
        id,
        target_user_id: targetUserId,
        title,
        body: message,
        severity,
        cta_label: ctaLabel,
        cta_url: ctaUrl,
        dismissible: dismissible !== 0,
        starts_at: nowSec,
        expires_at: expiresAt,
        active: true,
        created_at: nowSec,
        seen_count: 0,
        clicked_count: 0,
        dismissed_count: 0,
      },
    },
    201,
  );
}

/**
 * PATCH /admin/notifications/:id
 * Toggles active state (pause/resume) or edits expiry of an existing notification/offer.
 */
export async function updateNotificationAdmin(c: Context<{ Bindings: AdminNotifEnv }>) {
  const notifId = (c.req.param('id') ?? '').trim();
  if (!notifId) {
    return c.json({ error: 'missing_notification_id' }, 400);
  }

  let body: { active?: unknown; title?: unknown; body?: unknown };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'invalid_json' }, 400);
  }

  const updates: string[] = [];
  const binds: Array<string | number> = [];

  if (typeof body.active === 'boolean') {
    updates.push('active = ?');
    binds.push(body.active ? 1 : 0);
  }
  if (typeof body.title === 'string' && body.title.trim()) {
    updates.push('title = ?');
    binds.push(body.title.trim().slice(0, 160));
  }
  if (typeof body.body === 'string' && body.body.trim()) {
    updates.push('body = ?');
    binds.push(body.body.trim().slice(0, 2000));
  }

  if (updates.length === 0) {
    return c.json({ error: 'no_fields_to_update' }, 400);
  }

  binds.push(notifId);
  const res = await c.env.DB.prepare(
    `UPDATE saas_notifications SET ${updates.join(', ')} WHERE id = ?`,
  )
    .bind(...binds)
    .run();

  if ((res.meta?.changes ?? 0) === 0) {
    return c.json({ error: 'notification_not_found' }, 404);
  }

  await audit(
    c.env.DB,
    'admin_update_notification',
    true,
    null,
    notifId,
    c.req.header('cf-connecting-ip') ?? null,
    typeof body.active === 'boolean' ? `active:${body.active}` : 'edit',
  );

  return c.json({ ok: true, id: notifId });
}
