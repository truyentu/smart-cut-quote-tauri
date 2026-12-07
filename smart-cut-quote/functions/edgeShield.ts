/**
 * SmartCut Web SaaS Edge Shield (smartcut-app.pages.dev ONLY)
 *
 * Defense-in-depth Cloudflare Pages middleware core:
 * 1. Always serves `/robots.txt` so compliant crawlers observe `Disallow: /`.
 * 2. Hard-blocks known AI scrapers, search crawlers, headless automation, and CLI fetchers.
 * 3. Blocks direct downloads / cross-site hotlinking of `/assets/*` and `/wasm/*`.
 * 4. Enforces Cloudflare Turnstile (Managed) Gate + HMAC-SHA256 `HttpOnly` cookie
 *    bound to hostname + User-Agent hash (12h TTL) once `TURNSTILE_SITE_KEY` &
 *    `TURNSTILE_SECRET_KEY` are configured in Cloudflare Pages Settings.
 */

export interface EdgeShieldEnv {
  TURNSTILE_SITE_KEY?: string;
  TURNSTILE_SECRET_KEY?: string;
  GATE_SESSION_SECRET?: string;
  TURNSTILE_HOSTNAMES?: string;
  TURNSTILE_ALLOW_PREVIEW?: string;
  TURNSTILE_REQUIRED?: string;
}

export interface EdgeShieldOptions {
  fetchImpl?: typeof fetch;
  nowMs?: () => number;
}

export const TURNSTILE_VERIFY_PATH = '/__gate/verify';
export const TURNSTILE_EXPECTED_ACTION = 'app_access';
export const GATE_COOKIE_HTTPS = '__Host-sc_gate';
export const GATE_COOKIE_LOCAL = 'sc_gate';
export const GATE_TTL_SECONDS = 12 * 60 * 60; // 12 hours
const SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const DEFAULT_PRODUCTION_HOSTNAMES = 'smartcut-app.pages.dev';
const MAX_VERIFY_BODY_BYTES = 8 * 1024;

/**
 * Matches AI scrapers, crawlers, site-mirroring tools, headless browsers, and CLI HTTP libraries.
 * Carefully avoids matching real browsers (Chrome, Edge, Firefox, Safari, CocCoc, Zalo WebView).
 */
const BLOCKED_UA_PATTERN = new RegExp(
  [
    // AI crawlers & scrapers
    'gptbot',
    'oai-searchbot',
    'chatgpt-user',
    'claudebot',
    'claude-web',
    'anthropic-ai',
    'perplexitybot',
    'perplexity-user',
    'google-extended',
    'applebot-extended',
    'meta-externalagent',
    'meta-externalfetcher',
    'bytespider',
    'ccbot',
    'amazonbot',
    'diffbot',
    'firecrawl',
    'cohere-ai',
    'omgilibot',
    'youbot',
    'timpibot',
    'webzio-extended',
    // Headless automation & site cloners
    'headlesschrome',
    'playwright',
    'puppeteer',
    'phantomjs',
    'selenium',
    'webdriver',
    'httrack',
    'webcopier',
    'sitesucker',
    'cyotek',
    'teleport pro',
    'offline explorer',
    'scrapy',
    // CLI / programmatic HTTP clients
    'curl\\/',
    'wget\\/',
    'python-requests',
    'python-urllib',
    'aiohttp',
    'httpx',
    'go-http-client',
    'node-fetch',
    '\\bundici\\b',
    'axios\\/',
    'postmanruntime',
    'insomnia\\/',
    'libwww-perl',
    'okhttp\\/',
    'apache-httpclient',
    '^java\\/',
    // Search / SEO / Archive crawlers (app is noindex; homepage baogianhanh.pages.dev handles SEO)
    'googlebot',
    'bingbot',
    'yandexbot',
    'baiduspider',
    'duckduckbot',
    'sogou',
    '\\bslurp\\b',
    'ahrefsbot',
    'semrushbot',
    'mj12bot',
    'dotbot',
    'petalbot',
    'ia_archiver',
    'archive\\.org_bot',
    'facebookexternalhit',
    'twitterbot',
  ].join('|'),
  'i',
);

const SENSITIVE_ASSET_PREFIXES = ['/assets/', '/wasm/'] as const;
const GATE_EXEMPT_STATIC_PATHS = new Set([
  '/vite.svg',
  '/tauri.svg',
  '/favicon.ico',
  '/manifest.webmanifest',
  '/smartcut-icon.svg',
  '/icon-192.png',
  '/icon-512.png',
  '/apple-touch-icon.png',
]);

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function applyBaselineSecurityHeaders(headers: Headers): void {
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('X-Frame-Options', 'DENY');
  headers.set('X-Robots-Tag', 'noindex, nofollow, noarchive, nosnippet, noai, noimageai');
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  headers.set('Permissions-Policy', 'camera=(self), microphone=(), geolocation=(), payment=()');
  headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  if (!headers.has('Content-Security-Policy')) {
    headers.set('Content-Security-Policy', "frame-ancestors 'none'");
  }
}

export function isBlockedBotUserAgent(userAgent: string | null): boolean {
  const ua = (userAgent ?? '').trim();
  if (ua.length < 8) {
    return true;
  }
  return BLOCKED_UA_PATTERN.test(ua);
}

export function isSensitiveAssetPath(pathname: string): boolean {
  return SENSITIVE_ASSET_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

export function isAllowedAssetFetch(request: Request, url: URL): boolean {
  const secFetchMode = (request.headers.get('Sec-Fetch-Mode') ?? '').toLowerCase();
  if (secFetchMode === 'navigate') {
    return false;
  }

  const secFetchSite = (request.headers.get('Sec-Fetch-Site') ?? '').toLowerCase();
  if (secFetchSite) {
    return secFetchSite === 'same-origin';
  }

  // Fallback for browsers or environments omitting Sec-Fetch-Site: require exact same-origin Referer
  const referer = request.headers.get('Referer') ?? '';
  if (!referer) {
    return false;
  }
  try {
    const refUrl = new URL(referer);
    return refUrl.origin === url.origin;
  } catch {
    return false;
  }
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(input: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]+$/.test(input)) {
    return null;
  }
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (input.length % 4)) % 4);
  try {
    const binary = atob(padded);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      out[i] = binary.charCodeAt(i);
    }
    return out;
  } catch {
    return null;
  }
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

async function sha256Hex16(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', textEncoder.encode(value));
  const bytes = new Uint8Array(digest).subarray(0, 8);
  let hex = '';
  for (let i = 0; i < bytes.length; i += 1) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

async function deriveHmacKey(env: EdgeShieldEnv): Promise<CryptoKey> {
  const rawSecret = (env.GATE_SESSION_SECRET || '').trim()
    ? `explicit:${env.GATE_SESSION_SECRET!.trim()}`
    : `smartcut-pages-gate-session-v1:${(env.TURNSTILE_SECRET_KEY || '').trim()}`;
  const keyMaterial = await crypto.subtle.digest('SHA-256', textEncoder.encode(rawSecret));
  return crypto.subtle.importKey(
    'raw',
    keyMaterial,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  );
}

interface GateCookiePayload {
  v: 1;
  iat: number;
  exp: number;
  h: string;
  ua: string;
}

export async function signGateCookieValue(
  env: EdgeShieldEnv,
  hostname: string,
  userAgent: string,
  nowSec: number,
): Promise<string> {
  const payload: GateCookiePayload = {
    v: 1,
    iat: nowSec,
    exp: nowSec + GATE_TTL_SECONDS,
    h: hostname.toLowerCase(),
    ua: await sha256Hex16(userAgent),
  };
  const encodedPayload = toBase64Url(textEncoder.encode(JSON.stringify(payload)));
  const key = await deriveHmacKey(env);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, textEncoder.encode(encodedPayload)));
  return `${encodedPayload}.${toBase64Url(sig)}`;
}

export async function verifyGateCookieValue(
  cookieValue: string | null,
  env: EdgeShieldEnv,
  expectedHostname: string,
  userAgent: string,
  nowSec: number,
): Promise<boolean> {
  if (!cookieValue) return false;
  const parts = cookieValue.split('.');
  if (parts.length !== 2) return false;
  const [encodedPayload, encodedSig] = parts;
  if (!encodedPayload || !encodedSig) return false;

  const providedSig = fromBase64Url(encodedSig);
  const payloadBytes = fromBase64Url(encodedPayload);
  if (!providedSig || !payloadBytes) return false;

  const key = await deriveHmacKey(env);
  const expectedSig = new Uint8Array(
    await crypto.subtle.sign('HMAC', key, textEncoder.encode(encodedPayload)),
  );
  if (!constantTimeEqual(providedSig, expectedSig)) {
    return false;
  }

  let parsed: Partial<GateCookiePayload>;
  try {
    parsed = JSON.parse(textDecoder.decode(payloadBytes)) as Partial<GateCookiePayload>;
  } catch {
    return false;
  }

  if (
    parsed.v !== 1 ||
    typeof parsed.iat !== 'number' ||
    typeof parsed.exp !== 'number' ||
    typeof parsed.h !== 'string' ||
    typeof parsed.ua !== 'string'
  ) {
    return false;
  }

  if (parsed.exp <= nowSec || parsed.iat > nowSec + 60) {
    return false;
  }
  if (parsed.h !== expectedHostname.toLowerCase()) {
    return false;
  }

  const expectedUaHash = await sha256Hex16(userAgent);
  return parsed.ua === expectedUaHash;
}

function getCookie(request: Request, name: string): string | null {
  const header = request.headers.get('Cookie');
  if (!header) return null;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    const key = part.slice(0, idx).trim();
    if (key === name) {
      return part.slice(idx + 1).trim();
    }
  }
  return null;
}

function isLocalHttpDev(url: URL): boolean {
  return (
    url.protocol === 'http:' &&
    (url.hostname === 'localhost' || url.hostname === '127.0.0.1')
  );
}

function resolveCookieName(url: URL): string {
  return isLocalHttpDev(url) ? GATE_COOKIE_LOCAL : GATE_COOKIE_HTTPS;
}

export function resolveExpectedTurnstileHostnames(env: EdgeShieldEnv): Set<string> {
  const raw = (env.TURNSTILE_HOSTNAMES ?? DEFAULT_PRODUCTION_HOSTNAMES)
    .split(',')
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
  return new Set(raw);
}

export function isTurnstileHostnameAllowed(
  verifiedHostname: string | undefined,
  env: EdgeShieldEnv,
): boolean {
  if (typeof verifiedHostname !== 'string' || !verifiedHostname.trim()) {
    return false;
  }
  const normalized = verifiedHostname.trim().toLowerCase();
  const allowlist = resolveExpectedTurnstileHostnames(env);
  if (allowlist.has(normalized)) {
    return true;
  }
  if (env.TURNSTILE_ALLOW_PREVIEW === '1' && normalized.endsWith('.smartcut-app.pages.dev')) {
    return true;
  }
  return false;
}

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function renderTurnstileGateHtml(siteKey: string): string {
  const safeSiteKey = escapeHtmlAttr(siteKey);
  return `<!doctype html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
  <meta name="robots" content="noindex, nofollow, noarchive, nosnippet, noai, noimageai" />
  <title>SmartCut Web — Xác thực trình duyệt</title>
  <script src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit" async defer></script>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      min-height: 100dvh;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
      background: linear-gradient(160deg, #f1f5f9 0%, #e2e8f0 100%);
      color: #0f172a;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 20px;
      overflow-x: hidden;
    }
    .card {
      width: 100%;
      max-width: 440px;
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 16px;
      padding: 28px 24px;
      box-shadow: 0 12px 32px rgba(15, 23, 42, 0.08);
      text-align: center;
    }
    .badge {
      display: inline-block;
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 1.5px;
      color: #1976d2;
      background: #eff6ff;
      border: 1px solid #bfdbfe;
      border-radius: 999px;
      padding: 4px 12px;
      margin-bottom: 14px;
      max-width: 100%;
    }
    h1 {
      margin: 0 0 8px;
      font-size: 20px;
      font-weight: 700;
    }
    p {
      margin: 0 0 20px;
      font-size: 14px;
      line-height: 1.55;
      color: #475569;
    }
    .widget-wrap {
      width: 100%;
      min-height: 70px;
      display: flex;
      align-items: center;
      justify-content: center;
      margin-bottom: 14px;
      overflow: hidden;
    }
    #sc-turnstile {
      width: 100%;
      max-width: 100%;
    }
    .status {
      font-size: 13px;
      color: #64748b;
      min-height: 20px;
    }
    .status.err { color: #b91c1c; font-weight: 600; }
    .retry-btn {
      margin-top: 12px;
      display: none;
      background: #1976d2;
      color: #fff;
      border: none;
      border-radius: 8px;
      padding: 10px 18px;
      font-size: 14px;
      font-weight: 600;
      cursor: pointer;
    }
    .retry-btn:hover { background: #1565c0; }
    .foot {
      margin-top: 20px;
      padding-top: 14px;
      border-top: 1px solid #f1f5f9;
      font-size: 12px;
      color: #94a3b8;
    }
    @media (max-width: 400px) {
      body { padding: 12px; }
      .card { padding: 20px 14px; border-radius: 14px; }
      .badge { font-size: 10px; letter-spacing: 1px; padding: 4px 10px; }
      h1 { font-size: 18px; }
      p { font-size: 13px; margin-bottom: 16px; }
    }
  </style>
</head>
<body>
  <main class="card">
    <div class="badge">KAMIRAINDUSTRIES • SMARTCUT WEB</div>
    <h1>Đang kiểm tra kết nối an toàn</h1>
    <p>
      Hệ thống đang xác thực trình duyệt tự động để bảo vệ SmartCut Web khỏi bot &amp; truy cập tự động.
      Quá trình này chỉ mất vài giây.
    </p>
    <div class="widget-wrap">
      <div id="sc-turnstile"></div>
    </div>
    <div id="sc-status" class="status">Đang tải kiểm tra Cloudflare Turnstile…</div>
    <button id="sc-retry" class="retry-btn" type="button">Thử xác thực lại</button>
    <div class="foot">Hỗ trợ nhanh qua Zalo 0377.472.967</div>
  </main>
  <script>
    (function () {
      var siteKey = "${safeSiteKey}";
      var statusEl = document.getElementById("sc-status");
      var retryBtn = document.getElementById("sc-retry");
      var widgetId = null;

      function setStatus(msg, isErr) {
        statusEl.textContent = msg;
        statusEl.className = isErr ? "status err" : "status";
      }

      function showRetry() {
        retryBtn.style.display = "inline-block";
      }

      function resetWidget() {
        retryBtn.style.display = "none";
        if (window.turnstile && widgetId !== null) {
          try { window.turnstile.reset(widgetId); } catch (_) {}
        }
      }

      async function verifyToken(token) {
        setStatus("Đang mở khóa SmartCut Web…", false);
        try {
          var res = await fetch("${TURNSTILE_VERIFY_PATH}", {
            method: "POST",
            credentials: "same-origin",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ token: token })
          });
          if (!res.ok) {
            throw new Error("HTTP " + res.status);
          }
          var data = await res.json();
          if (data && data.ok) {
            window.location.reload();
            return;
          }
          throw new Error("Verification failed");
        } catch (err) {
          setStatus("Xác thực chưa thành công. Vui lòng thử lại.", true);
          resetWidget();
          showRetry();
        }
      }

      retryBtn.addEventListener("click", function () {
        setStatus("Đang kiểm tra lại…", false);
        resetWidget();
      });

      function mount() {
        if (!window.turnstile) {
          window.setTimeout(mount, 120);
          return;
        }
        setStatus("Vui lòng chờ hoặc tích chọn xác thực bên trên…", false);
        widgetId = window.turnstile.render("#sc-turnstile", {
          sitekey: siteKey,
          action: "${TURNSTILE_EXPECTED_ACTION}",
          theme: "light",
          size: "flexible",
          callback: function (token) {
            void verifyToken(token);
          },
          "error-callback": function () {
            setStatus("Không thể hoàn tất xác thực Turnstile. Vui lòng thử lại.", true);
            showRetry();
          },
          "expired-callback": function () {
            setStatus("Phiên xác thực đã hết hạn. Đang làm mới…", true);
            resetWidget();
          }
        });
      }

      if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", mount);
      } else {
        mount();
      }
    })();
  </script>
</body>
</html>`;
}

function forbiddenResponse(message = 'Forbidden'): Response {
  const headers = new Headers({
    'Content-Type': 'text/plain; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  applyBaselineSecurityHeaders(headers);
  return new Response(message, { status: 403, headers });
}

function jsonResponse(body: Record<string, unknown>, status: number, extraHeaders?: Record<string, string>): Response {
  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...(extraHeaders ?? {}),
  });
  applyBaselineSecurityHeaders(headers);
  return new Response(JSON.stringify(body), { status, headers });
}

async function handleTurnstileVerify(
  request: Request,
  url: URL,
  env: EdgeShieldEnv,
  options?: EdgeShieldOptions,
): Promise<Response> {
  if (request.method !== 'POST') {
    return jsonResponse({ ok: false, error: 'method_not_allowed' }, 405);
  }

  const origin = request.headers.get('Origin');
  if (origin && origin !== url.origin) {
    return jsonResponse({ ok: false, error: 'invalid_origin' }, 403);
  }

  const secret = (env.TURNSTILE_SECRET_KEY ?? '').trim();
  const siteKey = (env.TURNSTILE_SITE_KEY ?? '').trim();
  if (!secret || !siteKey) {
    return jsonResponse({ ok: false, error: 'gate_not_configured' }, 503);
  }

  let rawBody = '';
  try {
    rawBody = await request.text();
  } catch {
    return jsonResponse({ ok: false, error: 'invalid_body' }, 400);
  }
  if (rawBody.length === 0 || rawBody.length > MAX_VERIFY_BODY_BYTES) {
    return jsonResponse({ ok: false, error: 'invalid_body_size' }, 400);
  }

  let token = '';
  const contentType = (request.headers.get('Content-Type') ?? '').toLowerCase();
  try {
    if (contentType.includes('application/json')) {
      const parsed = JSON.parse(rawBody) as { token?: unknown; 'cf-turnstile-response'?: unknown };
      const candidate = parsed.token ?? parsed['cf-turnstile-response'];
      if (typeof candidate === 'string') {
        token = candidate.trim();
      }
    } else if (contentType.includes('application/x-www-form-urlencoded')) {
      const params = new URLSearchParams(rawBody);
      token = (params.get('cf-turnstile-response') ?? params.get('token') ?? '').trim();
    }
  } catch {
    return jsonResponse({ ok: false, error: 'malformed_body' }, 400);
  }

  if (token.length === 0 || token.length > 2048) {
    return jsonResponse({ ok: false, error: 'missing_token' }, 403);
  }

  const fetchImpl = options?.fetchImpl ?? fetch;
  const clientIp =
    request.headers.get('CF-Connecting-IP') ??
    request.headers.get('X-Forwarded-For')?.split(',')[0]?.trim() ??
    '';

  let verifyResult: {
    success?: boolean;
    action?: string;
    hostname?: string;
  };
  try {
    const form = new URLSearchParams({
      secret,
      response: token,
    });
    if (clientIp) {
      form.set('remoteip', clientIp);
    }
    const resp = await fetchImpl(SITEVERIFY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      signal: typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal ? AbortSignal.timeout(10_000) : undefined,
      body: form,
    });
    if (!resp.ok) {
      throw new Error(`siteverify HTTP ${resp.status}`);
    }
    verifyResult = (await resp.json()) as {
      success?: boolean;
      action?: string;
      hostname?: string;
    };
  } catch {
    // Fail closed on network, timeout, non-2xx, or non-JSON siteverify failure
    return jsonResponse({ ok: false, error: 'verification_unavailable' }, 403);
  }

  if (
    verifyResult.success !== true ||
    verifyResult.action !== TURNSTILE_EXPECTED_ACTION ||
    !isTurnstileHostnameAllowed(verifyResult.hostname, env)
  ) {
    return jsonResponse({ ok: false, error: 'verification_rejected' }, 403);
  }

  const nowSec = Math.floor((options?.nowMs ? options.nowMs() : Date.now()) / 1000);
  const userAgent = request.headers.get('User-Agent') ?? '';
  const cookieVal = await signGateCookieValue(env, url.hostname, userAgent, nowSec);
  const cookieName = resolveCookieName(url);
  const secureFlag = isLocalHttpDev(url) ? '' : '; Secure';
  const setCookie = `${cookieName}=${cookieVal}; Path=/; HttpOnly${secureFlag}; SameSite=Lax; Max-Age=${GATE_TTL_SECONDS}`;

  return jsonResponse({ ok: true }, 200, {
    'Set-Cookie': setCookie,
  });
}

function finalizePassthroughResponse(
  res: Response,
  pathname: string,
  turnstileActive: boolean,
): Response {
  const headers = new Headers(res.headers);
  applyBaselineSecurityHeaders(headers);
  if (pathname.endsWith('.wasm') && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/wasm');
  }

  if (turnstileActive) {
    headers.set('Vary', 'Cookie, User-Agent');
    if (pathname.startsWith('/assets/')) {
      headers.set('Cache-Control', 'private, max-age=31536000, immutable');
    } else if (pathname.startsWith('/wasm/')) {
      headers.set('Cache-Control', 'private, max-age=86400, stale-while-revalidate=604800');
    } else if (!GATE_EXEMPT_STATIC_PATHS.has(pathname)) {
      headers.set('Cache-Control', 'private, no-store, max-age=0, must-revalidate');
    }
  }

  return new Response(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers,
  });
}

export async function handleEdgeShieldRequest(
  request: Request,
  env: EdgeShieldEnv,
  next: () => Promise<Response>,
  options?: EdgeShieldOptions,
): Promise<Response> {
  const url = new URL(request.url);
  const pathname = url.pathname;

  // 1. Always allow `/robots.txt` so compliant bots read `Disallow: /`
  if (pathname === '/robots.txt') {
    const res = await next();
    const headers = new Headers(res.headers);
    headers.set('X-Robots-Tag', 'noindex, nofollow, noai, noimageai');
    headers.set('Cache-Control', 'public, max-age=3600');
    return new Response(res.body, {
      status: res.status,
      statusText: res.statusText,
      headers,
    });
  }

  // 2. Hard-block known AI bots, crawlers, scrapers, headless browsers, and CLI tools
  const userAgent = request.headers.get('User-Agent');
  if (isBlockedBotUserAgent(userAgent)) {
    return forbiddenResponse('Access denied');
  }

  // 3. Handle Turnstile verification callback endpoint
  if (pathname === TURNSTILE_VERIFY_PATH) {
    return handleTurnstileVerify(request, url, env, options);
  }

  // 4. Block direct downloads / cross-site hotlinking of `/assets/*` and `/wasm/*`
  const isSensitiveAsset = isSensitiveAssetPath(pathname);
  if (isSensitiveAsset && !isAllowedAssetFetch(request, url)) {
    return forbiddenResponse('Direct asset access denied');
  }

  const siteKey = (env.TURNSTILE_SITE_KEY ?? '').trim();
  const secretKey = (env.TURNSTILE_SECRET_KEY ?? '').trim();
  const turnstileConfigured = Boolean(siteKey && secretKey);

  // Optional fail-closed lock when operator explicitly requires Turnstile in env
  if (env.TURNSTILE_REQUIRED === '1' && !turnstileConfigured) {
    return new Response('Security gate unavailable', {
      status: 503,
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }

  // 5. Enforce Cloudflare Turnstile Managed Gate when configured in Cloudflare Pages env
  if (turnstileConfigured && !GATE_EXEMPT_STATIC_PATHS.has(pathname)) {
    const cookieName = resolveCookieName(url);
    const cookieVal = getCookie(request, cookieName);
    const nowSec = Math.floor((options?.nowMs ? options.nowMs() : Date.now()) / 1000);
    const verified = await verifyGateCookieValue(
      cookieVal,
      env,
      url.hostname,
      userAgent ?? '',
      nowSec,
    );

    if (!verified) {
      if (isSensitiveAsset || (request.method !== 'GET' && request.method !== 'HEAD')) {
        return forbiddenResponse('Browser verification required');
      }

      const headers = new Headers({
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store, max-age=0',
        'Content-Security-Policy': [
          "default-src 'none'",
          "script-src 'unsafe-inline' https://challenges.cloudflare.com",
          "style-src 'unsafe-inline'",
          "frame-src https://challenges.cloudflare.com",
          "connect-src 'self' https://challenges.cloudflare.com",
          "frame-ancestors 'none'",
          "base-uri 'none'",
          "form-action 'self'",
        ].join('; '),
      });
      applyBaselineSecurityHeaders(headers);
      const html = renderTurnstileGateHtml(siteKey);
      return new Response(request.method === 'HEAD' ? null : html, {
        status: 200,
        headers,
      });
    }
  }

  const res = await next();
  return finalizePassthroughResponse(res, pathname, turnstileConfigured);
}
