import { describe, expect, it, vi } from 'vitest';
import {
  GATE_COOKIE_HTTPS,
  TURNSTILE_EXPECTED_ACTION,
  TURNSTILE_VERIFY_PATH,
  handleEdgeShieldRequest,
  isAllowedAssetFetch,
  isBlockedBotUserAgent,
  signGateCookieValue,
  verifyGateCookieValue,
  type EdgeShieldEnv,
} from '../../../functions/edgeShield';
import {
  evaluateWebDomainGuard,
  isOfficialSmartCutWebHost,
} from '../web/domainGuard';

const REAL_CHROME_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const REAL_EDGE_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0';
const REAL_ZALO_MOBILE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 ZaloTheme/light Zalo';

const TURNSTILE_ENV: EdgeShieldEnv = {
  TURNSTILE_SITE_KEY: '0x4AAAAAA_TEST_SITEKEY',
  TURNSTILE_SECRET_KEY: '0x4AAAAAA_TEST_SECRET_DO_NOT_USE',
  TURNSTILE_HOSTNAMES: 'smartcut-app.pages.dev',
};

describe('SmartCut Web SaaS Anti-Bot / Anti-Clone Edge Shield (smartcut-app.pages.dev)', () => {
  it('always serves /robots.txt to bots and humans with noai/noindex headers', async () => {
    const next = vi.fn(async () => new Response('User-agent: *\nDisallow: /\n', { status: 200 }));
    const req = new Request('https://smartcut-app.pages.dev/robots.txt', {
      headers: { 'User-Agent': 'GPTBot/1.0' },
    });

    const res = await handleEdgeShieldRequest(req, TURNSTILE_ENV, next);
    expect(res.status).toBe(200);
    expect(next).toHaveBeenCalledTimes(1);
    expect(res.headers.get('X-Robots-Tag')).toContain('noai');
    expect(await res.text()).toContain('Disallow: /');
  });

  it('blocks AI scrapers, headless browsers, CLI tools, and empty User-Agents with 403', async () => {
    const blockedUAs = [
      '',
      'short',
      'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; GPTBot/1.2',
      'Mozilla/5.0 (compatible; ClaudeBot/1.0; +claudebot@anthropic.com)',
      'Mozilla/5.0 (compatible; PerplexityBot/1.0)',
      'FirecrawlAgent/1.0',
      'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 HeadlessChrome/130.0.0.0 Safari/537.36',
      'Playwright/1.48',
      'curl/8.7.1',
      'python-requests/2.32.3',
      'Go-http-client/2.0',
      'HTTrack 3.0x',
      'Mozilla/5.0 (compatible; Googlebot/2.1)',
    ];

    for (const ua of blockedUAs) {
      expect(isBlockedBotUserAgent(ua), `expected blocked UA: ${ua}`).toBe(true);
      const next = vi.fn(async () => new Response('<html>app</html>', { status: 200 }));
      const req = new Request('https://smartcut-app.pages.dev/', {
        headers: ua ? { 'User-Agent': ua } : {},
      });
      const res = await handleEdgeShieldRequest(req, {}, next);
      expect(res.status).toBe(403);
      expect(next).not.toHaveBeenCalled();
    }
  });

  it('allows legitimate real browsers (Chrome, Edge, Safari, Firefox, Zalo WebView)', () => {
    const allowedUAs = [
      REAL_CHROME_UA,
      REAL_EDGE_UA,
      REAL_ZALO_MOBILE_UA,
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15',
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:131.0) Gecko/20100101 Firefox/131.0',
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36 coc_coc_browser/126.0',
    ];
    for (const ua of allowedUAs) {
      expect(isBlockedBotUserAgent(ua), `expected allowed UA: ${ua}`).toBe(false);
    }
  });

  it('blocks direct downloads and cross-site hotlinking of /assets/* and /wasm/*', async () => {
    const next = vi.fn(async () => new Response('wasm-bytes', { status: 200 }));
    const wasmUrl = 'https://smartcut-app.pages.dev/wasm/smart_cut_wasm_bg.wasm';

    // Direct URL bar navigation (Sec-Fetch-Site: none, Sec-Fetch-Mode: navigate)
    const directNav = new Request(wasmUrl, {
      headers: {
        'User-Agent': REAL_CHROME_UA,
        'Sec-Fetch-Site': 'none',
        'Sec-Fetch-Mode': 'navigate',
      },
    });
    expect(isAllowedAssetFetch(directNav, new URL(wasmUrl))).toBe(false);
    expect((await handleEdgeShieldRequest(directNav, {}, next)).status).toBe(403);

    // Cross-site hotlink
    const crossSite = new Request(wasmUrl, {
      headers: {
        'User-Agent': REAL_CHROME_UA,
        'Sec-Fetch-Site': 'cross-site',
        'Sec-Fetch-Mode': 'cors',
      },
    });
    expect((await handleEdgeShieldRequest(crossSite, {}, next)).status).toBe(403);

    // Missing Sec-Fetch-Site and missing Referer
    const noReferer = new Request('https://smartcut-app.pages.dev/assets/index-abc.js', {
      headers: { 'User-Agent': REAL_CHROME_UA },
    });
    expect((await handleEdgeShieldRequest(noReferer, {}, next)).status).toBe(403);
    expect(next).not.toHaveBeenCalled();

    // Legitimate same-origin subresource fetch from app page
    const sameOrigin = new Request(wasmUrl, {
      headers: {
        'User-Agent': REAL_CHROME_UA,
        'Sec-Fetch-Site': 'same-origin',
        'Sec-Fetch-Mode': 'cors',
      },
    });
    const okRes = await handleEdgeShieldRequest(sameOrigin, {}, next);
    expect(okRes.status).toBe(200);
    expect(next).toHaveBeenCalledTimes(1);
    expect(okRes.headers.get('X-Robots-Tag')).toContain('noai');
    expect(okRes.headers.get('Content-Security-Policy')).toContain("frame-ancestors 'none'");
  });

  it('serves clean Turnstile Gate HTML (ZERO /assets/ or /wasm/ leakage) and blocks assets until verified', async () => {
    const next = vi.fn(async () => new Response('<script src="/assets/index-secret.js"></script>', { status: 200 }));

    // Unverified navigation gets Turnstile challenge page with NO app asset paths
    const pageReq = new Request('https://smartcut-app.pages.dev/summary', {
      headers: { 'User-Agent': REAL_CHROME_UA },
    });
    const gateRes = await handleEdgeShieldRequest(pageReq, TURNSTILE_ENV, next);
    expect(gateRes.status).toBe(200);
    expect(next).not.toHaveBeenCalled();
    const html = await gateRes.text();
    expect(html).toContain('https://challenges.cloudflare.com/turnstile/v0/api.js');
    expect(html).toContain(TURNSTILE_ENV.TURNSTILE_SITE_KEY!);
    expect(html).toContain(TURNSTILE_EXPECTED_ACTION);
    expect(html).toContain('size: "flexible"');
    expect(html).toContain('max-width: 400px');
    expect(html).toContain('viewport-fit=cover');
    expect(html).not.toContain('/assets/');
    expect(html).not.toContain('/wasm/');
    expect(gateRes.headers.get('Cache-Control')).toContain('no-store');
    expect(gateRes.headers.get('Content-Security-Policy')).toContain("frame-ancestors 'none'");

    // PWA manifest & icons remain accessible before Turnstile cookie is set (zero /assets/ or /wasm/ exposure)
    const manifestNext = vi.fn(async () => new Response('{"name":"SmartCut"}', { status: 200 }));
    const manifestReq = new Request('https://smartcut-app.pages.dev/manifest.webmanifest', {
      headers: { 'User-Agent': REAL_ZALO_MOBILE_UA },
    });
    const manifestRes = await handleEdgeShieldRequest(manifestReq, TURNSTILE_ENV, manifestNext);
    expect(manifestRes.status).toBe(200);
    expect(manifestNext).toHaveBeenCalledTimes(1);

    // Unverified asset fetch even with Sec-Fetch-Site: same-origin is rejected with 403
    const assetReq = new Request('https://smartcut-app.pages.dev/assets/index-secret.js', {
      headers: {
        'User-Agent': REAL_CHROME_UA,
        'Sec-Fetch-Site': 'same-origin',
        'Sec-Fetch-Mode': 'cors',
      },
    });
    const assetRes = await handleEdgeShieldRequest(assetReq, TURNSTILE_ENV, next);
    expect(assetRes.status).toBe(403);
    expect(next).not.toHaveBeenCalled();
  });

  it('verifies Turnstile token via canonical siteverify, rejects bad action/hostname/network error, and unlocks with HMAC cookie', async () => {
    const fixedNow = () => 1_800_000_000_000;

    // 1. Wrong action rejected (403)
    const badActionFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({ success: true, action: 'wrong_action', hostname: 'smartcut-app.pages.dev' }),
        { status: 200 },
      ),
    );
    const verifyReq = () =>
      new Request(`https://smartcut-app.pages.dev${TURNSTILE_VERIFY_PATH}`, {
        method: 'POST',
        headers: {
          'User-Agent': REAL_CHROME_UA,
          'Content-Type': 'application/json',
          Origin: 'https://smartcut-app.pages.dev',
          'CF-Connecting-IP': '1.2.3.4',
        },
        body: JSON.stringify({ token: 'valid-turnstile-token-abc' }),
      });

    const rBadAction = await handleEdgeShieldRequest(verifyReq(), TURNSTILE_ENV, async () => new Response('nope'), {
      fetchImpl: badActionFetch as unknown as typeof fetch,
      nowMs: fixedNow,
    });
    expect(rBadAction.status).toBe(403);
    expect(rBadAction.headers.get('Set-Cookie')).toBeNull();

    // 2. Wrong hostname rejected (403 — localhost never allowed in production allowlist)
    const badHostFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({ success: true, action: TURNSTILE_EXPECTED_ACTION, hostname: 'localhost' }),
        { status: 200 },
      ),
    );
    const rBadHost = await handleEdgeShieldRequest(verifyReq(), TURNSTILE_ENV, async () => new Response('nope'), {
      fetchImpl: badHostFetch as unknown as typeof fetch,
      nowMs: fixedNow,
    });
    expect(rBadHost.status).toBe(403);

    // 3. Siteverify network failure fails CLOSED (403)
    const failFetch = vi.fn(async () => {
      throw new Error('network down');
    });
    const rFailClosed = await handleEdgeShieldRequest(verifyReq(), TURNSTILE_ENV, async () => new Response('nope'), {
      fetchImpl: failFetch as unknown as typeof fetch,
      nowMs: fixedNow,
    });
    expect(rFailClosed.status).toBe(403);

    // 4. Valid siteverify response issues __Host-sc_gate HttpOnly Secure SameSite=Lax cookie
    const okFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          success: true,
          action: TURNSTILE_EXPECTED_ACTION,
          hostname: 'smartcut-app.pages.dev',
        }),
        { status: 200 },
      ),
    );
    const rOk = await handleEdgeShieldRequest(verifyReq(), TURNSTILE_ENV, async () => new Response('nope'), {
      fetchImpl: okFetch as unknown as typeof fetch,
      nowMs: fixedNow,
    });
    expect(rOk.status).toBe(200);
    const setCookie = rOk.headers.get('Set-Cookie') ?? '';
    expect(setCookie).toContain(`${GATE_COOKIE_HTTPS}=`);
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('Secure');
    expect(setCookie).toContain('SameSite=Lax');

    const cookiePair = setCookie.split(';')[0];

    // 5. Verified cookie unlocks app HTML AND /wasm/* for the same browser UA
    const nextApp = vi.fn(async () => new Response('<html><div id="root"></div></html>', { status: 200 }));
    const unlockedPage = await handleEdgeShieldRequest(
      new Request('https://smartcut-app.pages.dev/', {
        headers: { 'User-Agent': REAL_CHROME_UA, Cookie: cookiePair },
      }),
      TURNSTILE_ENV,
      nextApp,
      { nowMs: fixedNow },
    );
    expect(unlockedPage.status).toBe(200);
    expect(nextApp).toHaveBeenCalledTimes(1);
    expect(unlockedPage.headers.get('Cache-Control')).toContain('private');

    const unlockedWasm = await handleEdgeShieldRequest(
      new Request('https://smartcut-app.pages.dev/wasm/smart_cut_wasm_bg.wasm', {
        headers: {
          'User-Agent': REAL_CHROME_UA,
          'Sec-Fetch-Site': 'same-origin',
          Cookie: cookiePair,
        },
      }),
      TURNSTILE_ENV,
      nextApp,
      { nowMs: fixedNow },
    );
    expect(unlockedWasm.status).toBe(200);
    expect(nextApp).toHaveBeenCalledTimes(2);

    // 6. Cookie stolen & replayed from a different User-Agent or tampered fails verification!
    const stolenUaRes = await handleEdgeShieldRequest(
      new Request('https://smartcut-app.pages.dev/wasm/smart_cut_wasm_bg.wasm', {
        headers: {
          'User-Agent': REAL_EDGE_UA,
          'Sec-Fetch-Site': 'same-origin',
          Cookie: cookiePair,
        },
      }),
      TURNSTILE_ENV,
      nextApp,
      { nowMs: fixedNow },
    );
    expect(stolenUaRes.status).toBe(403);
    expect(nextApp).toHaveBeenCalledTimes(2);

    // 7. Expired cookie (> 12h) is rejected
    const expiredCookieValid = await verifyGateCookieValue(
      cookiePair.split('=').slice(1).join('='),
      TURNSTILE_ENV,
      'smartcut-app.pages.dev',
      REAL_CHROME_UA,
      Math.floor(fixedNow() / 1000) + 12 * 3600 + 5,
    );
    expect(expiredCookieValid).toBe(false);

    // 8. Tampered signature is rejected
    const freshVal = await signGateCookieValue(
      TURNSTILE_ENV,
      'smartcut-app.pages.dev',
      REAL_CHROME_UA,
      Math.floor(fixedNow() / 1000),
    );
    const tampered = `${freshVal.slice(0, -2)}AA`;
    expect(
      await verifyGateCookieValue(
        tampered,
        TURNSTILE_ENV,
        'smartcut-app.pages.dev',
        REAL_CHROME_UA,
        Math.floor(fixedNow() / 1000),
      ),
    ).toBe(false);
  });

  it('enforces Web production Domain Lock strictly while keeping Desktop Tauri & dev unrestricted', () => {
    // Desktop Windows (.EXE / .MSI) is NEVER blocked regardless of host/protocol
    expect(
      evaluateWebDomainGuard({
        isWeb: false,
        isProd: true,
        hostname: 'tauri.localhost',
        protocol: 'http:',
        inIframe: false,
      }),
    ).toEqual({ allowed: true });

    // Local dev server is NEVER blocked
    expect(
      evaluateWebDomainGuard({
        isWeb: true,
        isProd: false,
        hostname: 'localhost',
        protocol: 'http:',
        inIframe: false,
      }),
    ).toEqual({ allowed: true });

    // Official production host & Cloudflare Pages preview subdomains are allowed
    expect(isOfficialSmartCutWebHost('smartcut-app.pages.dev')).toBe(true);
    expect(isOfficialSmartCutWebHost('854d883f.smartcut-app.pages.dev')).toBe(true);
    expect(
      evaluateWebDomainGuard({
        isWeb: true,
        isProd: true,
        hostname: 'smartcut-app.pages.dev',
        protocol: 'https:',
        inIframe: false,
      }),
    ).toEqual({ allowed: true });

    // Cloned domains, suffix-spoofing domains, localhost without preview flag, file://, and iframes are BLOCKED
    expect(isOfficialSmartCutWebHost('evil-smartcut-app.pages.dev')).toBe(false);
    expect(isOfficialSmartCutWebHost('smartcut-app.pages.dev.evil.com')).toBe(false);
    expect(
      evaluateWebDomainGuard({
        isWeb: true,
        isProd: true,
        hostname: 'clone-smartcut.com',
        protocol: 'https:',
        inIframe: false,
      }),
    ).toEqual({ allowed: false, reason: 'unauthorized_host' });
    expect(
      evaluateWebDomainGuard({
        isWeb: true,
        isProd: true,
        hostname: 'localhost',
        protocol: 'http:',
        inIframe: false,
      }),
    ).toEqual({ allowed: false, reason: 'unauthorized_host' });
    expect(
      evaluateWebDomainGuard({
        isWeb: true,
        isProd: true,
        hostname: 'smartcut-app.pages.dev',
        protocol: 'https:',
        inIframe: true,
      }),
    ).toEqual({ allowed: false, reason: 'embedded_iframe' });
  });

  it('protects /wasm/smart_cut_step_wasm.wasm and /wasm/smart_cut_step_wasm.js behind __Host-sc_gate', async () => {
    const fixedNow = () => 1_800_000_000_000;
    const stepWasmUrl = 'https://smartcut-app.pages.dev/wasm/smart_cut_step_wasm.wasm';
    const stepGlueUrl = 'https://smartcut-app.pages.dev/wasm/smart_cut_step_wasm.js';
    const nextAsset = vi.fn(async () => new Response(new Uint8Array([0x00, 0x61, 0x73, 0x6d]), { status: 200 }));

    // 1. Blocked without __Host-sc_gate cookie even when Sec-Fetch-Site is same-origin
    const unauthWasm = await handleEdgeShieldRequest(
      new Request(stepWasmUrl, {
        headers: {
          'User-Agent': REAL_CHROME_UA,
          'Sec-Fetch-Site': 'same-origin',
          'Sec-Fetch-Mode': 'cors',
        },
      }),
      TURNSTILE_ENV,
      nextAsset,
      { nowMs: fixedNow },
    );
    expect(unauthWasm.status).toBe(403);
    expect(nextAsset).not.toHaveBeenCalled();

    // 2. Issue valid __Host-sc_gate cookie
    const cookieVal = await signGateCookieValue(
      TURNSTILE_ENV,
      'smartcut-app.pages.dev',
      REAL_CHROME_UA,
      Math.floor(fixedNow() / 1000),
    );
    const cookieHeader = `${GATE_COOKIE_HTTPS}=${cookieVal}`;

    // 3. Direct URL navigation to /wasm/smart_cut_step_wasm.wasm is STILL blocked (anti-scraping)
    const directNavWasm = await handleEdgeShieldRequest(
      new Request(stepWasmUrl, {
        headers: {
          'User-Agent': REAL_CHROME_UA,
          'Sec-Fetch-Site': 'none',
          'Sec-Fetch-Mode': 'navigate',
          Cookie: cookieHeader,
        },
      }),
      TURNSTILE_ENV,
      nextAsset,
      { nowMs: fixedNow },
    );
    expect(directNavWasm.status).toBe(403);

    // 4. Same-origin Web Worker fetch with valid __Host-sc_gate succeeds with private caching & application/wasm
    const workerWasmRes = await handleEdgeShieldRequest(
      new Request(stepWasmUrl, {
        headers: {
          'User-Agent': REAL_CHROME_UA,
          'Sec-Fetch-Site': 'same-origin',
          'Sec-Fetch-Mode': 'cors',
          Cookie: cookieHeader,
        },
      }),
      TURNSTILE_ENV,
      nextAsset,
      { nowMs: fixedNow },
    );
    expect(workerWasmRes.status).toBe(200);
    expect(workerWasmRes.headers.get('Content-Type')).toBe('application/wasm');
    expect(workerWasmRes.headers.get('Cache-Control')).toContain('private');

    const workerGlueRes = await handleEdgeShieldRequest(
      new Request(stepGlueUrl, {
        headers: {
          'User-Agent': REAL_CHROME_UA,
          'Sec-Fetch-Site': 'same-origin',
          'Sec-Fetch-Mode': 'cors',
          Cookie: cookieHeader,
        },
      }),
      TURNSTILE_ENV,
      async () => new Response('export default function init(){}', { status: 200 }),
      { nowMs: fixedNow },
    );
    expect(workerGlueRes.status).toBe(200);
    expect(workerGlueRes.headers.get('Cache-Control')).toContain('private');
  });
});
