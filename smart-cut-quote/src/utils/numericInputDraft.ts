/**
 * Helpers for controlled numeric TextFields that allow users to clear the input
 * completely while typing (preventing "1" -> Backspace -> "3" turning into "13",
 * and preventing "6000" -> Backspace -> "1220" turning into "01220").
 */

export interface NumericDraftParseResult {
  /** Normalized display draft (leading zeros stripped, empty string preserved while typing) */
  draft: string;
  /** Parsed valid number when non-empty and within bounds; null while field is empty/incomplete */
  parsed: number | null;
}

export function parseNumericDraft(
  raw: string,
  options: { min?: number; max?: number; integer?: boolean } = {}
): NumericDraftParseResult {
  const { min = 1, max = Number.MAX_SAFE_INTEGER, integer = true } = options;
  const trimmed = raw.trim();

  if (trimmed === '') {
    return { draft: '', parsed: null };
  }

  // Keep only digits (and optional decimal point when integer === false)
  const cleaned = integer
    ? trimmed.replace(/[^\d]/g, '')
    : trimmed.replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1');

  if (cleaned === '' || cleaned === '.') {
    return { draft: cleaned, parsed: null };
  }

  // Strip leading zeros like "01220" -> "1220", while preserving "0" or "0.5"
  const normalizedDraft = integer
    ? cleaned.replace(/^0+(?=\d)/, '')
    : cleaned.replace(/^0+(?=\d)/, '');

  const num = integer ? parseInt(normalizedDraft, 10) : parseFloat(normalizedDraft);
  if (Number.isNaN(num)) {
    return { draft: normalizedDraft, parsed: null };
  }

  const clamped = Math.min(max, Math.max(min, num));
  if (num < min) {
    // Allow typing intermediate digits (e.g. "0" or "1" on the way to "1220") without forcing min yet
    return { draft: normalizedDraft, parsed: null };
  }

  return {
    draft: clamped !== num ? String(clamped) : normalizedDraft,
    parsed: clamped,
  };
}

export function finalizeNumericDraft(
  draft: string,
  fallback: number,
  options: { min?: number; max?: number; integer?: boolean } = {}
): { draft: string; value: number } {
  const { min = 1, max = Number.MAX_SAFE_INTEGER, integer = true } = options;
  const trimmed = draft.trim();
  if (trimmed === '' || trimmed === '.') {
    const safe = Math.min(max, Math.max(min, fallback));
    return { draft: String(safe), value: safe };
  }
  const num = integer ? parseInt(trimmed, 10) : parseFloat(trimmed);
  if (Number.isNaN(num)) {
    const safe = Math.min(max, Math.max(min, fallback));
    return { draft: String(safe), value: safe };
  }
  const clamped = Math.min(max, Math.max(min, num));
  return { draft: String(clamped), value: clamped };
}
