/**
 * In-App Feedback & Silent Auto Crash Reporter Service
 *
 * - Silent Crash Reporting (3 layers: React ErrorBoundary, JS window error / unhandledrejection,
 *   and Rust panic hook via `take_pending_rust_crash`).
 * - Privacy-by-design: Auto-crash reports ONLY carry technical diagnostics (never DXF files or screenshots).
 * - Storm protection: Client-side 10-minute deduplication by error signature + max 5 reports/session
 *   + offline queue (max 5 items) retried on next launch.
 * - User Feedback Modal: User-initiated bug reports, feature requests, and general feedback with
 *   optional 1-click screenshot (`html2canvas`) and optional DXF attachment (<= 500KB).
 */

import { getAppPlatform } from '../platform';
import { loadStoredSaasSession, resolveSaasApiBaseUrl } from '../platform/web/saasApiClient';
import { getLicenseState } from './licenseService';

export const APP_VERSION = '0.1.0';
export const MAX_FEEDBACK_DXF_BYTES = 500_000;
const AUTO_CRASH_KEY = 'smartcut.autoCrashReport';
const OFFLINE_CRASH_QUEUE_KEY = 'smartcut.pendingCrashQueue';
const DEDUP_WINDOW_MS = 10 * 60 * 1000; // 10 minutes
const MAX_CRASHES_PER_SESSION = 5;
const MAX_OFFLINE_QUEUE = 5;
const MAX_RECENT_ERRORS = 20;

export type FeedbackKind = 'feature' | 'bug' | 'feedback';
export type CrashLayer = 'react' | 'window' | 'unhandledrejection' | 'rust_panic';

export interface RecentErrorEntry {
  ts: string;
  source: string;
  message: string;
}

export interface SilentCrashPayload {
  layer: CrashLayer;
  title?: string;
  message: string;
  stack?: string;
  route?: string;
  error_hash?: string;
  license_key?: string | null;
  app_version?: string;
  os_info?: string;
  recent_errors?: RecentErrorEntry[];
  diagnostics?: Record<string, unknown>;
}

export interface UserFeedbackInput {
  kind: FeedbackKind;
  title?: string;
  message: string;
  contact?: string;
  screenshotData?: string | null;
  dxfName?: string | null;
  dxfContent?: string | null;
  includeDiagnostics?: boolean;
  consentAccepted?: boolean;
  route?: string;
}

export interface FeedbackSubmitResult {
  ok: boolean;
  id?: string;
  telegram_sent?: boolean;
  error?: string;
}

interface PendingRustCrash {
  message: string;
  location?: string | null;
  timestamp: number;
  os_info: string;
  app_version: string;
}

// Module-level session state
const recentErrors: RecentErrorEntry[] = [];
const sentCrashSignatures = new Map<string, number>();
let crashesSentThisSession = 0;
let globalHooksInstalled = false;

function getStorage(): Storage | null {
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

/**
 * PDPL Compliance (Luật 91/2025/QH15 & NĐ 356/2025):
 * Auto crash reporting is OFF by default (`false`) — strictly opt-in by the user.
 */
export function getAutoCrashReportEnabled(): boolean {
  const storage = getStorage();
  if (!storage) return false;
  return storage.getItem(AUTO_CRASH_KEY) === 'true';
}

export function setAutoCrashReportEnabled(enabled: boolean): void {
  const storage = getStorage();
  if (!storage) return;
  storage.setItem(AUTO_CRASH_KEY, enabled ? 'true' : 'false');
}

export function recordRecentError(source: string, message: string): void {
  const clean = String(message || '').trim().slice(0, 400);
  if (!clean) return;
  recentErrors.push({
    ts: new Date().toISOString(),
    source,
    message: clean,
  });
  if (recentErrors.length > MAX_RECENT_ERRORS) {
    recentErrors.splice(0, recentErrors.length - MAX_RECENT_ERRORS);
  }
}

export function getRecentErrors(): RecentErrorEntry[] {
  return [...recentErrors];
}

export function getClientOsInfo(): string {
  if (typeof navigator === 'undefined') return 'unknown';
  const ua = navigator.userAgent || '';
  if (/Windows NT 10/i.test(ua)) return 'Windows 10/11';
  if (/Windows/i.test(ua)) return 'Windows';
  if (/Mac OS X/i.test(ua)) return 'macOS';
  if (/Linux/i.test(ua)) return 'Linux';
  return navigator.platform || 'Desktop';
}

/**
 * Compute lightweight deterministic 64-bit (16-hex-char) FNV-1a signature for crash deduplication.
 * Matches server validation `/^[a-f0-9]{8,64}$/i` (`LOW-03`).
 */
export function computeCrashSignature(layer: string, message: string, stack?: string): string {
  const topFrames = (stack || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 3)
    .join('|');
  const raw = `${layer}|${APP_VERSION}|${message.trim().slice(0, 200)}|${topFrames}`;
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= code ^ (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const hex1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const hex2 = (h2 >>> 0).toString(16).padStart(8, '0');
  return `${hex1}${hex2}`;
}

export function resetCrashSessionStateForTest(): void {
  recentErrors.length = 0;
  sentCrashSignatures.clear();
  crashesSentThisSession = 0;
}

async function resolveCurrentLicenseKey(): Promise<string | null> {
  try {
    if (isTauriRuntime()) {
      const state = await getLicenseState();
      return state?.state === 'Active' ? state.license_key : null;
    }
    const session = loadStoredSaasSession();
    return session?.me?.license?.key ?? null;
  } catch {
    return null;
  }
}

function readOfflineQueue(): SilentCrashPayload[] {
  const storage = getStorage();
  if (!storage) return [];
  try {
    const raw = storage.getItem(OFFLINE_CRASH_QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeOfflineQueue(items: SilentCrashPayload[]): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    if (items.length === 0) {
      storage.removeItem(OFFLINE_CRASH_QUEUE_KEY);
    } else {
      storage.setItem(OFFLINE_CRASH_QUEUE_KEY, JSON.stringify(items.slice(-MAX_OFFLINE_QUEUE)));
    }
  } catch {
    // Ignore quota errors
  }
}

function enqueueOfflineCrash(payload: SilentCrashPayload): void {
  const queue = readOfflineQueue();
  if (payload.error_hash && queue.some((q) => q.error_hash === payload.error_hash)) {
    return;
  }
  queue.push(payload);
  writeOfflineQueue(queue);
}

async function dispatchCrashPayload(
  payload: SilentCrashPayload,
  sender?: (p: SilentCrashPayload) => Promise<unknown>,
): Promise<boolean> {
  try {
    if (sender) {
      await sender(payload);
      return true;
    }
    if (isTauriRuntime()) {
      await getAppPlatform().submitCrashReport(payload);
      return true;
    }
    if (import.meta.env.MODE === 'test') {
      return false;
    }
    const baseUrl = resolveSaasApiBaseUrl();
    const res = await fetch(`${baseUrl}/crash`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * Silently report a technical crash to license-server (which relays to Telegram if configured).
 * Never throws, never blocks UI, never attaches DXF files or screenshots.
 */
export async function reportCrashSilently(
  input: {
    layer: CrashLayer;
    message: string;
    stack?: string;
    route?: string;
    diagnostics?: Record<string, unknown>;
  },
  options?: {
    sender?: (p: SilentCrashPayload) => Promise<unknown>;
    nowMs?: number;
  },
): Promise<{ sent: boolean; queued?: boolean; skippedReason?: string }> {
  const message = String(input.message || '').trim();
  if (!message) return { sent: false, skippedReason: 'empty_message' };

  recordRecentError(input.layer, message);

  if (!getAutoCrashReportEnabled()) {
    return { sent: false, skippedReason: 'disabled_by_user' };
  }

  const nowMs = options?.nowMs ?? Date.now();
  const signature = computeCrashSignature(input.layer, message, input.stack);
  const lastSent = sentCrashSignatures.get(signature);
  if (lastSent !== undefined && nowMs - lastSent < DEDUP_WINDOW_MS) {
    return { sent: false, skippedReason: 'deduplicated' };
  }
  if (crashesSentThisSession >= MAX_CRASHES_PER_SESSION) {
    return { sent: false, skippedReason: 'session_cap' };
  }

  sentCrashSignatures.set(signature, nowMs);
  crashesSentThisSession += 1;

  const licenseKey = await resolveCurrentLicenseKey();
  const route =
    input.route ?? (typeof window !== 'undefined' ? window.location.pathname : '/');

  // Strictly technical payload — NEVER include DXF content or screenshots
  const payload: SilentCrashPayload = {
    layer: input.layer,
    title: `[${input.layer}] ${message.slice(0, 120)}`,
    message: message.slice(0, 4000),
    stack: input.stack?.slice(0, 12_000),
    error_hash: signature,
    license_key: licenseKey,
    app_version: APP_VERSION,
    os_info: getClientOsInfo(),
    route,
    recent_errors: getRecentErrors().slice(-15),
    diagnostics: {
      viewport:
        typeof window !== 'undefined'
          ? `${window.innerWidth}x${window.innerHeight}`
          : undefined,
      ...(input.diagnostics || {}),
    },
  };

  const ok = await dispatchCrashPayload(payload, options?.sender);
  if (!ok) {
    enqueueOfflineCrash(payload);
    return { sent: false, queued: true };
  }
  return { sent: true };
}

/**
 * Flush any previously queued offline crash reports + any pending Rust panic crash from the last run.
 */
export async function flushPendingCrashReports(options?: {
  sender?: (p: SilentCrashPayload) => Promise<unknown>;
  takeRustCrash?: () => Promise<PendingRustCrash | null>;
}): Promise<number> {
  if (!getAutoCrashReportEnabled()) return 0;

  let flushed = 0;

  // 1. Check pending Rust panic written before previous process terminated
  try {
    const rustCrash = options?.takeRustCrash
      ? await options.takeRustCrash()
      : isTauriRuntime()
      ? ((await getAppPlatform().takePendingRustCrash()) as PendingRustCrash | null)
      : null;

    if (rustCrash && rustCrash.message) {
      const stack = rustCrash.location ? `at ${rustCrash.location}` : undefined;
      const res = await reportCrashSilently(
        {
          layer: 'rust_panic',
          message: rustCrash.message,
          stack,
          route: '/rust-backend',
          diagnostics: {
            panic_timestamp: rustCrash.timestamp,
            rust_os: rustCrash.os_info,
          },
        },
        { sender: options?.sender },
      );
      if (res.sent) flushed += 1;
    }
  } catch {
    // Non-fatal
  }

  // 2. Flush queued offline JS crashes
  const queue = readOfflineQueue();
  if (queue.length > 0) {
    const remaining: SilentCrashPayload[] = [];
    for (const item of queue) {
      const ok = await dispatchCrashPayload(item, options?.sender);
      if (ok) {
        flushed += 1;
      } else {
        remaining.push(item);
      }
    }
    writeOfflineQueue(remaining);
  }

  return flushed;
}

/**
 * Install global JS runtime crash listeners once on application boot.
 */
export function installGlobalCrashListeners(): () => void {
  if (typeof window === 'undefined' || globalHooksInstalled) {
    return () => {};
  }
  globalHooksInstalled = true;

  const onError = (event: ErrorEvent) => {
    const msg = event.error?.message || event.message || 'Unhandled window error';
    const stack =
      event.error?.stack ||
      (event.filename ? `${event.filename}:${event.lineno}:${event.colno}` : undefined);
    void reportCrashSilently({ layer: 'window', message: msg, stack });
  };

  const onRejection = (event: PromiseRejectionEvent) => {
    const reason = event.reason;
    const msg =
      reason instanceof Error
        ? reason.message
        : typeof reason === 'string'
        ? reason
        : 'Unhandled Promise rejection';
    const stack = reason instanceof Error ? reason.stack : undefined;
    void reportCrashSilently({ layer: 'unhandledrejection', message: msg, stack });
  };

  window.addEventListener('error', onError);
  window.addEventListener('unhandledrejection', onRejection);

  // Flush any pending crashes shortly after boot (non-blocking)
  const flushTimer = window.setTimeout(() => {
    void flushPendingCrashReports();
  }, 2500);

  return () => {
    window.clearTimeout(flushTimer);
    window.removeEventListener('error', onError);
    window.removeEventListener('unhandledrejection', onRejection);
    globalHooksInstalled = false;
  };
}

/**
 * Capture a compressed JPEG screenshot of the current app window via html2canvas.
 */
export async function captureAppScreenshot(): Promise<string> {
  const { default: html2canvas } = await import('html2canvas');
  const root = document.getElementById('root') || document.body;
  const canvas = await html2canvas(root, {
    useCORS: true,
    logging: false,
    scale: Math.min(1, 1280 / Math.max(root.clientWidth || 1280, 1)),
    ignoreElements: (el) => el.getAttribute?.('data-feedback-ignore') === 'true',
  });
  return canvas.toDataURL('image/jpeg', 0.72);
}

/**
 * Submit user-initiated feedback / feature request / bug report to license-server.
 */
export async function sendUserFeedback(input: UserFeedbackInput): Promise<FeedbackSubmitResult> {
  const message = input.message.trim();
  if (!message) {
    return { ok: false, error: 'Vui lòng nhập nội dung phản hồi.' };
  }

  if (input.dxfContent && input.dxfContent.length > MAX_FEEDBACK_DXF_BYTES) {
    return { ok: false, error: 'File DXF đính kèm vượt quá 500KB.' };
  }

  const licenseKey = await resolveCurrentLicenseKey();
  const route =
    input.route ?? (typeof window !== 'undefined' ? window.location.pathname : '/');

  const payload: Record<string, unknown> = {
    kind: input.kind,
    title: input.title?.trim() || undefined,
    message,
    contact: input.contact?.trim() || undefined,
    license_key: licenseKey,
    app_version: APP_VERSION,
    os_info: getClientOsInfo(),
    route,
    screenshot_data: input.screenshotData || undefined,
    dxf_name: input.dxfContent ? input.dxfName || 'attached.dxf' : undefined,
    dxf_content: input.dxfContent || undefined,
    consent_accepted: Boolean(input.consentAccepted),
    diagnostics:
      input.includeDiagnostics !== false
        ? {
            viewport:
              typeof window !== 'undefined'
                ? `${window.innerWidth}x${window.innerHeight}`
                : undefined,
            recent_errors: getRecentErrors().slice(-15),
          }
        : undefined,
  };

  try {
    if (isTauriRuntime()) {
      const res = (await getAppPlatform().submitFeedbackReport(payload)) as {
        ok?: boolean;
        id?: string;
        telegram_sent?: boolean;
      };
      return {
        ok: Boolean(res?.ok),
        id: res?.id,
        telegram_sent: res?.telegram_sent,
      };
    }

    // Web SaaS & browser runtime -> route via resolveSaasApiBaseUrl() with session enrichment
    const baseUrl = resolveSaasApiBaseUrl();
    const session = loadStoredSaasSession();
    const enrichedPayload = session
      ? {
          ...payload,
          license_key: payload.license_key || session.me.license.key,
          customer_email: session.me.user.email,
          customer_name: session.me.user.company_name,
        }
      : payload;
    const res = await fetch(`${baseUrl}/feedback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(enrichedPayload),
    });
    const json = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      id?: string;
      telegram_sent?: boolean;
      error?: string;
    };
    if (!res.ok) {
      return { ok: false, error: json?.error || `HTTP ${res.status}` };
    }
    return { ok: true, id: json.id, telegram_sent: json.telegram_sent };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

/**
 * Build an offline JSON support bundle string when the workshop PC has no internet.
 */
export function buildOfflineFeedbackBundle(input: UserFeedbackInput): string {
  return JSON.stringify(
    {
      exported_at: new Date().toISOString(),
      app_version: APP_VERSION,
      os_info: getClientOsInfo(),
      route: input.route ?? (typeof window !== 'undefined' ? window.location.pathname : '/'),
      kind: input.kind,
      title: input.title,
      message: input.message,
      contact: input.contact,
      dxf_name: input.dxfName || undefined,
      dxf_content: input.dxfContent || undefined,
      recent_errors: input.includeDiagnostics !== false ? getRecentErrors() : [],
    },
    null,
    2,
  );
}
