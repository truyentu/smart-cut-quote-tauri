/**
 * Vietnam mobile phone normalization (E.164 `+84xxxxxxxxx` & local display `0xxxxxxxxx`)
 * and authoritative Vietnam time (UTC+7) day-boundary calculations.
 */

export const ZALO_CONTACT_PHONE = '0377472967';
export const ZALO_CONTACT_DISPLAY = '0377.472.967';
export const DAILY_TRIAL_QUOTES_LIMIT = 5;
export const DAILY_TRIAL_MINICAD_LIMIT = 5;
export const DAILY_TRIAL_STEP_IMPORT_LIMIT = 3;

const VN_OFFSET_SECONDS = 7 * 3600;

/**
 * Valid Vietnam 10-digit mobile numbering plan (since 2018):
 * - Viettel: 032–039, 086, 096, 097, 098
 * - Mobifone: 070, 076–079, 089, 090, 093
 * - Vinaphone: 081–085, 088, 091, 094
 * - Vietnamobile: 052, 056, 058, 092
 * - Gmobile / MVNO (Wintel, iTel, Local, VNSKY): 055, 059, 087, 099
 */
const VN_MOBILE_LOCAL_RE = /^0(?:3[2-9]|5[25689]|7[06-9]|8[1-9]|9[0-46-9])\d{7}$/;

export interface NormalizedVietnamPhone {
  e164: string;    // '+84xxxxxxxxx'
  display: string; // '0xxxxxxxxx'
}

export function normalizeVietnamPhone(raw: unknown): NormalizedVietnamPhone | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 32) return null;

  // Strip spaces, dots, hyphens, parentheses
  const cleaned = trimmed.replace(/[\s.\-()]+/g, '');
  let local = '';

  if (cleaned.startsWith('+84')) {
    local = `0${cleaned.slice(3)}`;
  } else if (cleaned.startsWith('0084')) {
    local = `0${cleaned.slice(4)}`;
  } else if (cleaned.startsWith('84') && cleaned.length === 11) {
    local = `0${cleaned.slice(2)}`;
  } else if (cleaned.startsWith('0') && cleaned.length === 10) {
    local = cleaned;
  } else {
    return null;
  }

  if (!VN_MOBILE_LOCAL_RE.test(local)) {
    return null;
  }

  return {
    e164: `+84${local.slice(1)}`,
    display: local,
  };
}

export function buildZaloMeUrl(phoneDisplayOrE164: string | null | undefined): string | null {
  const norm = normalizeVietnamPhone(phoneDisplayOrE164 ?? '');
  if (norm) {
    return `https://zalo.me/${norm.display}`;
  }
  const digits = String(phoneDisplayOrE164 ?? '').replace(/\D+/g, '');
  if (digits.length >= 9 && digits.length <= 15) {
    return `https://zalo.me/${digits}`;
  }
  return null;
}

/**
 * Resolves a human-readable phone display value across `phone_display`, legacy `phone`,
 * and canonical `phone_e164` (formatting `+84xxxxxxxxx` to `0xxxxxxxxx` when valid).
 */
export function resolvePhoneDisplay(
  phoneDisplay: string | null | undefined,
  phone: string | null | undefined,
  phoneE164: string | null | undefined,
): string | null {
  const primary = typeof phoneDisplay === 'string' ? phoneDisplay.trim() : '';
  if (primary) return primary;
  const legacy = typeof phone === 'string' ? phone.trim() : '';
  if (legacy) return legacy;
  const e164 = typeof phoneE164 === 'string' ? phoneE164.trim() : '';
  if (!e164) return null;
  return normalizeVietnamPhone(e164)?.display ?? e164;
}

/**
 * Returns YYYY-MM-DD in Vietnam Time (UTC+7) from a UTC Unix timestamp in seconds.
 */
export function getVietnamDateKey(nowSec: number): string {
  const shifted = new Date((nowSec + VN_OFFSET_SECONDS) * 1000);
  const yyyy = shifted.getUTCFullYear();
  const mm = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(shifted.getUTCDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

/**
 * Returns the ISO-8601 timestamp (`YYYY-MM-DDT00:00:00+07:00`) of the NEXT midnight in Vietnam (UTC+7).
 */
export function getNextVietnamMidnightIso(nowSec: number): string {
  const vnDaysSinceEpoch = Math.floor((nowSec + VN_OFFSET_SECONDS) / 86400);
  const nextMidnightShiftedMs = (vnDaysSinceEpoch + 1) * 86400 * 1000;
  const nextDay = new Date(nextMidnightShiftedMs);
  const yyyy = nextDay.getUTCFullYear();
  const mm = String(nextDay.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(nextDay.getUTCDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}T00:00:00+07:00`;
}
