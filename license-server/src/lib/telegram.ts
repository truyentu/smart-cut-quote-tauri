/**
 * Privacy-by-Design Telegram Bot Alert Relay (ZERO PII Cross-Border Transfer).
 *
 * PDPL Compliance (Luật 91/2025/QH15 Điều 20 & NĐ 356/2025):
 * - NEVER sends personal data (workshop name, phone, email, contact, license key,
 *   Zalo verify code, user message, screenshots, or DXF files) to `api.telegram.org`.
 * - Outbound Telegram alerts carry ONLY opaque event kind / report ID so Admin
 *   knows to open `/admin` on the primary server.
 * - Behavioral `hot_lead` profiling alerts are permanently disabled.
 *
 * Credentials live ONLY in Cloudflare Worker secrets (`wrangler secret put`):
 *   - TELEGRAM_BOT_TOKEN
 *   - TELEGRAM_CHAT_ID
 */

export interface TelegramEnv {
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_CHAT_ID?: string;
}

export interface TelegramReportPayload {
  id: string;
  kind: 'crash' | 'bug' | 'feature' | 'feedback';
  source: 'auto_crash' | 'user_feedback';
  title?: string;
  message?: string;
  contact?: string | null;
  licenseKey?: string | null;
  customerName?: string | null;
  customerEmail?: string | null;
  appVersion?: string | null;
  osInfo?: string | null;
  route?: string | null;
  diagnosticsSummary?: string | null;
  screenshotData?: string | null;
  dxfName?: string | null;
  dxfContent?: string | null;
}

export function escapeTelegramHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function truncate(text: string, maxLen: number): string {
  if (text.length <= maxLen) return text;
  return `${text.slice(0, maxLen - 1)}…`;
}

function kindBadge(kind: TelegramReportPayload['kind']): string {
  switch (kind) {
    case 'crash':
      return '🚨 <b>[CRASH]</b>';
    case 'bug':
      return '🐛 <b>[BUG]</b>';
    case 'feature':
      return '💡 <b>[FEATURE]</b>';
    default:
      return '💬 <b>[FEEDBACK]</b>';
  }
}

/**
 * Formats a strictly PII-free opaque alert for Admin triage.
 * Contains ONLY report ID, kind, and app version — zero customer PII, messages, screenshots, or DXF data.
 */
export function formatTelegramReportMessage(p: TelegramReportPayload): string {
  const lines: string[] = [];
  lines.push(`${kindBadge(p.kind)} <code>${escapeTelegramHtml(p.id)}</code>`);
  if (p.appVersion) {
    lines.push(`📦 <b>Phiên bản:</b> v${escapeTelegramHtml(truncate(p.appVersion, 32))}`);
  }
  lines.push('🔒 Có báo cáo mới (ẩn dữ liệu cá nhân theo Luật 91/2025). Mở trang <b>/admin</b> để xem chi tiết.');
  return truncate(lines.join('\n'), 500);
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs = 8000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function sendTelegramHtmlMessage(
  env: TelegramEnv,
  text: string,
): Promise<{ sent: boolean; skipped?: boolean; error?: string }> {
  const token = env.TELEGRAM_BOT_TOKEN?.trim();
  const chatId = env.TELEGRAM_CHAT_ID?.trim();
  if (!token || !chatId) {
    return { sent: false, skipped: true };
  }

  try {
    const res = await fetchWithTimeout(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text: truncate(text, 500),
        parse_mode: 'HTML',
        disable_web_page_preview: true,
      }),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      return {
        sent: false,
        error: `Telegram sendMessage HTTP ${res.status}: ${truncate(detail, 200)}`,
      };
    }
    return { sent: true };
  } catch (err) {
    return {
      sent: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function notifyTelegram(
  env: TelegramEnv,
  payload: TelegramReportPayload,
): Promise<{ sent: boolean; skipped?: boolean; error?: string }> {
  // Strictly opaque text-only ping: NEVER forwards screenshots, DXF files, contact info, or user messages.
  return sendTelegramHtmlMessage(env, formatTelegramReportMessage(payload));
}

export interface TelegramNewLeadPayload {
  userId: string;
  companyName?: string;
  phoneDisplay?: string;
  zaloVerifyCode?: string;
  email?: string | null;
}

export interface TelegramHotLeadPayload {
  userId: string;
  companyName?: string;
  phoneDisplay?: string | null;
  email?: string | null;
  action: 'quote_create' | 'minicad_open' | 'step_import';
  quotesUsed: number;
  quotesLimit: number;
  minicadUsed: number;
  minicadLimit: number;
  stepImportsUsed?: number;
  stepImportsLimit?: number;
  totalQuotes: number;
  totalMinicad: number;
  totalStepImports?: number;
  daysLeft: number;
}

/**
 * Strictly PII-free new registration ping: zero company name, phone, email, or Zalo code sent to Telegram.
 */
export async function notifyTelegramNewLead(
  env: TelegramEnv,
  p: TelegramNewLeadPayload,
): Promise<{ sent: boolean; skipped?: boolean; error?: string }> {
  const shortRef = escapeTelegramHtml((p.userId || '').slice(0, 8) || 'new');
  const lines = [
    `🆕 <b>[ĐĂNG KÝ MỚI CHỜ DUYỆT]</b> <code>#${shortRef}</code>`,
    '🔒 Đã ẩn thông tin cá nhân theo Luật 91/2025. Mở trang <b>/admin</b> để duyệt kích hoạt.',
  ];
  return sendTelegramHtmlMessage(env, lines.join('\n'));
}

/**
 * Behavioral hot-lead alerts are permanently disabled under PDPL (NĐ 356/2025 online behavior telemetry).
 */
export async function notifyTelegramHotLead(
  _env: TelegramEnv,
  _p: TelegramHotLeadPayload,
): Promise<{ sent: boolean; skipped?: boolean; error?: string }> {
  return { sent: false, skipped: true };
}
