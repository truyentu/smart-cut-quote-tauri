import { isWebPlatform } from '../platform';
import {
  SaasApiError,
  loadStoredSaasSession,
  saasConsumeUsage,
  saveStoredSaasSession,
  type SaasDailyUsageSummary,
  type SaasUsageAction,
  type StoredSaasSession,
} from '../platform/web/saasApiClient';

export interface DisplayDailyUsage {
  dateVn: string;
  quotesUsed: number;
  quotesLimit: number;
  minicadUsed: number;
  minicadLimit: number;
  unlimited: boolean;
}

const VN_UTC_OFFSET_SECONDS = 7 * 3600;
const SECONDS_PER_DAY = 86_400;
const MIDNIGHT_ROLLOVER_BUFFER_MS = 1_000;
const DEFAULT_DAILY_TRIAL_LIMIT = 5;
const DEFAULT_DAILY_STEP_TRIAL_LIMIT = 3;

export interface DisplayStepDailyUsage {
  dateVn: string;
  stepImportsUsed: number;
  stepImportsLimit: number;
  unlimited: boolean;
}

export function getVietnamDateKeyFromSec(unixSec: number): string {
  const shifted = new Date((unixSec + VN_UTC_OFFSET_SECONDS) * 1000);
  const yyyy = shifted.getUTCFullYear();
  const mm = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(shifted.getUTCDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

/**
 * Returns milliseconds until the next Vietnam midnight (`00:00:01 UTC+7`) anchored
 * to the server clock (`server_time` + elapsed ms since `fetchedAtMs`), or `null`
 * if no server clock anchor is present.
 */
export function getMsUntilNextVietnamMidnight(
  session: StoredSaasSession | null | undefined,
  nowMs: number = Date.now(),
): number | null {
  const serverTime = session?.me.server_time ?? 0;
  const fetchedAtMs = session?.fetchedAtMs ?? 0;
  if (serverTime <= 0 || fetchedAtMs <= 0) {
    return null;
  }
  const elapsedSec = Math.max(0, Math.floor((nowMs - fetchedAtMs) / 1000));
  const estimatedServerSec = serverTime + elapsedSec;
  const vnSecOfDay =
    (((estimatedServerSec + VN_UTC_OFFSET_SECONDS) % SECONDS_PER_DAY) + SECONDS_PER_DAY) %
    SECONDS_PER_DAY;
  const secondsRemaining = SECONDS_PER_DAY - vnSecOfDay;
  return secondsRemaining * 1000 + MIDNIGHT_ROLLOVER_BUFFER_MS;
}

/**
 * Resolves the daily trial usage counters for display across Vietnam midnight (`00:00 UTC+7`).
 * Compares the estimated current VN day against `daily_usage.date_vn` (falling back to the
 * `server_time` day), so:
 * - Crossing `00:00` VN before any new consume resets display cleanly to `0/5` on the new day.
 * - Consuming a turn right after `00:00` VN (which updates `daily_usage.date_vn` to today while
 *   `server_time` / `fetchedAtMs` are still from yesterday) immediately displays `1/5..5/5`.
 */
export function resolveDisplayDailyUsage(
  session: StoredSaasSession | null | undefined,
  nowMs: number = Date.now(),
): DisplayDailyUsage {
  const usage = session?.me.daily_usage;
  const serverTime = session?.me.server_time ?? 0;
  const fetchedAtMs = session?.fetchedAtMs ?? 0;
  const hasServerClockAnchor = serverTime > 0 && fetchedAtMs > 0;

  let fetchedDayVn = '';
  let currentDayVn = '';
  if (hasServerClockAnchor) {
    const elapsedSec = Math.max(0, Math.floor((nowMs - fetchedAtMs) / 1000));
    fetchedDayVn = getVietnamDateKeyFromSec(serverTime);
    currentDayVn = getVietnamDateKeyFromSec(serverTime + elapsedSec);
  }

  const fallbackDayVn = currentDayVn || getVietnamDateKeyFromSec(Math.floor(nowMs / 1000));
  const unlimited = Boolean(usage?.unlimited ?? session?.me.license.status === 'Active');

  if (!usage) {
    return {
      dateVn: fallbackDayVn,
      quotesUsed: 0,
      quotesLimit: DEFAULT_DAILY_TRIAL_LIMIT,
      minicadUsed: 0,
      minicadLimit: DEFAULT_DAILY_TRIAL_LIMIT,
      unlimited,
    };
  }

  const usageDayVn = usage.date_vn?.trim() || fetchedDayVn || fallbackDayVn;
  if (hasServerClockAnchor && currentDayVn > usageDayVn) {
    return {
      dateVn: currentDayVn,
      quotesUsed: 0,
      quotesLimit: usage.quotes_limit ?? DEFAULT_DAILY_TRIAL_LIMIT,
      minicadUsed: 0,
      minicadLimit: usage.minicad_limit ?? DEFAULT_DAILY_TRIAL_LIMIT,
      unlimited,
    };
  }

  return {
    dateVn: usageDayVn,
    quotesUsed: usage.quotes_used ?? 0,
    quotesLimit: usage.quotes_limit ?? DEFAULT_DAILY_TRIAL_LIMIT,
    minicadUsed: usage.minicad_used ?? 0,
    minicadLimit: usage.minicad_limit ?? DEFAULT_DAILY_TRIAL_LIMIT,
    unlimited,
  };
}

export function resolveDisplayStepDailyUsage(
  session: StoredSaasSession | null | undefined,
  nowMs: number = Date.now(),
): DisplayStepDailyUsage {
  const base = resolveDisplayDailyUsage(session, nowMs);
  const usage = session?.me.daily_usage;
  const serverTime = session?.me.server_time ?? 0;
  const fetchedAtMs = session?.fetchedAtMs ?? 0;
  const hasServerClockAnchor = serverTime > 0 && fetchedAtMs > 0;
  const currentDayVn = hasServerClockAnchor
    ? getVietnamDateKeyFromSec(serverTime + Math.max(0, Math.floor((nowMs - fetchedAtMs) / 1000)))
    : '';
  const usageDayVn = usage?.date_vn?.trim() || base.dateVn;
  const rolledOver = hasServerClockAnchor && currentDayVn > usageDayVn;

  return {
    dateVn: base.dateVn,
    stepImportsUsed: rolledOver ? 0 : Number(usage?.step_imports_used ?? 0),
    stepImportsLimit: Number(usage?.step_imports_limit ?? DEFAULT_DAILY_STEP_TRIAL_LIMIT),
    unlimited: base.unlimited,
  };
}

export interface TrialLimitReachedInfo {
  action: SaasUsageAction;
  used: number;
  limit: number;
  resetAtVn: string;
  zaloContactPhone: string;
}

export class TrialDailyLimitError extends Error {
  constructor(public readonly info: TrialLimitReachedInfo) {
    super(
      info.action === 'minicad_open'
        ? `Bạn đã dùng hết ${info.used}/${info.limit} lượt mở MiniCAD hôm nay (tự động làm mới lúc 00:00 giờ VN).`
        : info.action === 'step_import'
          ? `Bạn đã dùng hết ${info.used}/${info.limit} lượt nạp bản vẽ 3D STEP hôm nay (tự động làm mới lúc 00:00 giờ VN).`
          : `Bạn đã dùng hết ${info.used}/${info.limit} lượt tạo báo giá mới hôm nay (tự động làm mới lúc 00:00 giờ VN).`,
    );
    this.name = 'TrialDailyLimitError';
  }
}

export const TRIAL_LIMIT_EVENT_NAME = 'smartcut-trial-limit-reached';

export function dispatchTrialLimitReached(info: TrialLimitReachedInfo): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent<TrialLimitReachedInfo>(TRIAL_LIMIT_EVENT_NAME, { detail: info }));
  }
}

export function subscribeTrialLimitReached(
  listener: (info: TrialLimitReachedInfo) => void,
): () => void {
  if (typeof window === 'undefined') {
    return () => {};
  }
  const handler = (event: Event) => {
    const custom = event as CustomEvent<TrialLimitReachedInfo>;
    if (custom.detail) {
      listener(custom.detail);
    }
  };
  window.addEventListener(TRIAL_LIMIT_EVENT_NAME, handler);
  return () => {
    window.removeEventListener(TRIAL_LIMIT_EVENT_NAME, handler);
  };
}

function updateStoredDailyUsage(dailyUsage?: SaasDailyUsageSummary | null): void {
  if (!dailyUsage) return;
  const current = loadStoredSaasSession();
  if (!current) return;
  saveStoredSaasSession({
    ...current,
    me: {
      ...current.me,
      daily_usage: dailyUsage,
    },
  });
}

function extractDailyUsageFromPayload(
  payload?: Record<string, unknown>,
): SaasDailyUsageSummary | null {
  const raw = payload?.daily_usage;
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.date_vn !== 'string') return null;
  return {
    date_vn: obj.date_vn,
    quotes_used: Number(obj.quotes_used ?? 0),
    quotes_limit: Number(obj.quotes_limit ?? 5),
    minicad_used: Number(obj.minicad_used ?? 0),
    minicad_limit: Number(obj.minicad_limit ?? 5),
    ...(obj.step_imports_used !== undefined || obj.step_imports_limit !== undefined
      ? {
          step_imports_used: Number(obj.step_imports_used ?? 0),
          step_imports_limit: Number(obj.step_imports_limit ?? DEFAULT_DAILY_STEP_TRIAL_LIMIT),
        }
      : {}),
    unlimited: Boolean(obj.unlimited),
    reset_at_vn: typeof obj.reset_at_vn === 'string' ? obj.reset_at_vn : '',
  };
}

/**
 * Enforces the Web SaaS Trial daily quota (`5` new quotes & `5` MiniCAD sessions / day UTC+7).
 * - Desktop Windows (`.EXE` / `.MSI`): always bypasses immediately (`{ allowed: true }`), ZERO network calls.
 * - Web Paid (`Active`): never blocks offline; records usage telemetry asynchronously.
 * - Web Trial (`Trial`): atomically consumes 1 turn via `POST /saas/usage/consume` with `idempotency_key`.
 */
export async function consumeWebTrialAction(
  action: SaasUsageAction,
  idempotencyKey: string,
  options?: { emitLimitDialog?: boolean },
): Promise<
  | { allowed: true; dailyUsage?: SaasDailyUsageSummary }
  | { allowed: false; limitInfo: TrialLimitReachedInfo }
> {
  if (!isWebPlatform()) {
    return { allowed: true };
  }

  const session = loadStoredSaasSession();
  if (!session) {
    return { allowed: true };
  }

  // PendingZalo preview mode: MiniCAD & <=15MB STEP preview open without quota deduction (prices hidden & exports locked)
  if (
    (action === 'minicad_open' || action === 'step_import') &&
    (session.me.license.status === 'PendingZalo' ||
      session.me.verification?.status === 'pending_zalo')
  ) {
    return { allowed: true, dailyUsage: session.me.daily_usage };
  }

  // Paid / Early Access unlimited plan: zero behavioral usage telemetry sent to server (PDPL NĐ 356/2025)
  if (session.me.license.status === 'Active' || session.me.daily_usage?.unlimited) {
    return { allowed: true, dailyUsage: session.me.daily_usage };
  }

  try {
    const res = await saasConsumeUsage(session.accessToken, {
      action,
      idempotency_key: idempotencyKey,
    });
    updateStoredDailyUsage(res.daily_usage);
    return { allowed: true, dailyUsage: res.daily_usage };
  } catch (err) {
    if (err instanceof SaasApiError && err.status === 429 && err.code === 'daily_trial_limit_reached') {
      const dailyFromPayload = extractDailyUsageFromPayload(err.payload);
      updateStoredDailyUsage(dailyFromPayload);
      const fallbackLimit =
        action === 'step_import' ? DEFAULT_DAILY_STEP_TRIAL_LIMIT : DEFAULT_DAILY_TRIAL_LIMIT;
      const limitInfo: TrialLimitReachedInfo = {
        action,
        used: Number(err.payload?.used ?? fallbackLimit),
        limit: Number(err.payload?.limit ?? fallbackLimit),
        resetAtVn:
          typeof err.payload?.reset_at_vn === 'string' ? err.payload.reset_at_vn : '',
        zaloContactPhone:
          typeof err.payload?.zalo_contact_phone === 'string'
            ? err.payload.zalo_contact_phone
            : '0377472967',
      };
      if (options?.emitLimitDialog !== false) {
        dispatchTrialLimitReached(limitInfo);
      }
      return { allowed: false, limitInfo };
    }

    if (err instanceof SaasApiError && err.status === 401) {
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('smartcut-saas-auth-invalidated'));
      }
      throw err;
    }

    if (err instanceof SaasApiError) {
      throw err;
    }

    throw new Error(
      'Cần kết nối mạng để xác nhận lượt dùng thử hôm nay. Vui lòng kiểm tra Internet rồi thử lại.',
    );
  }
}
