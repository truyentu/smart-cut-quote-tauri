const WINDOWS_RESERVED_RE = /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(_|$)/i;

/**
 * Strip path segments, normalize unsafe characters/double extensions, block Windows
 * device names, and strictly enforce a `.dxf` suffix.
 */
export function sanitizeDxfFilename(raw: unknown, fallback = 'attached.dxf'): string {
  const safeFallback = fallback.toLowerCase().endsWith('.dxf') ? fallback : `${fallback}.dxf`;
  if (typeof raw !== 'string') return safeFallback;

  const basename = raw.trim().split(/[/\\]/).pop() ?? '';
  if (!basename) return safeFallback;

  const ascii = basename
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, (m) => (m === 'Đ' ? 'D' : 'd'));

  const withoutDxf = ascii.replace(/\.dxf$/i, '');
  let stem = withoutDxf
    .replace(/[^A-Za-z0-9_-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^[._-]+|[._-]+$/g, '');

  if (!stem) return safeFallback;
  if (WINDOWS_RESERVED_RE.test(stem)) {
    stem = `part_${stem}`;
  }
  return `${stem.slice(0, 76)}.dxf`;
}

/**
 * Validate screenshot data URL with start AND end anchors so trailing HTML/script
 * payloads after the base64 prefix are rejected.
 */
export function sanitizeScreenshotDataUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const compact = raw.trim().replace(/\s+/g, '');
  if (!compact) return null;
  if (!/^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/i.test(compact)) {
    return null;
  }
  const commaIdx = compact.indexOf(',');
  const b64 = compact.slice(commaIdx + 1);
  if (b64.length === 0 || b64.length % 4 !== 0) {
    return null;
  }
  return compact;
}
