import type { Context, Next } from 'hono';

const DEFAULT_PROD_ORIGINS = new Set([
  'https://baogianhanh.pages.dev',
  'https://smartcut-app.pages.dev',
]);

// Official Cloudflare Pages branch/deployment preview aliases strictly under our owned projects
const OWNED_PAGES_PREVIEW_ORIGIN_RE =
  /^https:\/\/[a-z0-9-]+\.(smartcut-app|baogianhanh)\.pages\.dev$/i;

const LOCAL_DEV_ORIGIN_RE = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i;

export function isAllowedSaasOrigin(origin: string, extraAllowedCsv?: string): boolean {
  const normalized = origin.trim();
  if (!normalized) return false;
  if (DEFAULT_PROD_ORIGINS.has(normalized)) return true;
  if (OWNED_PAGES_PREVIEW_ORIGIN_RE.test(normalized)) return true;
  if (LOCAL_DEV_ORIGIN_RE.test(normalized)) return true;
  if (extraAllowedCsv) {
    for (const item of extraAllowedCsv.split(',')) {
      const candidate = item.trim();
      if (candidate && candidate === normalized) {
        return true;
      }
    }
  }
  return false;
}

export async function saasCorsMiddleware(
  c: Context<{ Bindings: { SAAS_ALLOWED_ORIGINS?: string } }>,
  next: Next,
) {
  const origin = c.req.header('origin');

  if (origin) {
    if (!isAllowedSaasOrigin(origin, c.env.SAAS_ALLOWED_ORIGINS)) {
      return c.json({ error: 'origin_not_allowed' }, 403);
    }

    c.header('Access-Control-Allow-Origin', origin);
    c.header('Vary', 'Origin');
    c.header('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    c.header(
      'Access-Control-Allow-Headers',
      'Content-Type, Authorization, X-Expected-Revision, Content-Encoding',
    );
    c.header(
      'Access-Control-Expose-Headers',
      'X-DB-Revision, X-DB-Sha256, X-File-Sha256, ETag, Content-Length',
    );
    c.header('Access-Control-Max-Age', '86400');
  }

  if (c.req.method === 'OPTIONS') {
    return c.body(null, 204);
  }

  await next();
}
