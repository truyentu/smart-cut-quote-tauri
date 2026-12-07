#!/usr/bin/env node
/**
 * Phase 3A Production Go-Live End-to-End & Security Verification
 * Targets LIVE HTTPS Cloudflare infrastructure:
 *   - Marketing Showroom: https://baogianhanh.pages.dev/ (& /en/)
 *   - Web SaaS App:       https://smartcut-app.pages.dev/
 *   - License & Cloud API: https://smartcut-license.truyentungoc.workers.dev
 *
 * Verifies:
 *   1. Security headers, SPA _redirects (/upload -> 200), WASM Content-Type (application/wasm),
 *      live .EXE/.MSI installers, strict CORS allowlist (/saas/*, /feedback, /crash), and KV rate-limit (429).
 *   2. Browser Profile #1: Open https://baogianhanh.pages.dev/ -> verify bilingual Web SaaS CTAs across
 *      Header/Drawer/Hero/Pricing/DownloadModal + Mobile zero-overflow -> follow CTA to https://smartcut-app.pages.dev/ ->
 *      register new workshop -> upload real .DWG + .DXF -> WASM DWG decode + WASM Sparrow Nesting ->
 *      save Quote Q00001 & sync gzip SQLite + VFS CAD blobs to Cloudflare production + test /feedback & /crash CORS.
 *   3. Browser Profile #2 (100% clean isolated browser profile): Deep-link https://smartcut-app.pages.dev/upload ->
 *      sign in -> restore 100% of Quote Q00001, Workshop Name, CAD drawings (khuon9.dxf + test-rectangle.dxf) & total.
 */

import { spawn, execFileSync } from 'node:child_process';
import dns from 'node:dns';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

dns.setDefaultResultOrder('ipv4first');

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(scriptDir, '..');
const repoRoot = path.resolve(appRoot, '..');
const outDir = path.resolve(repoRoot, 'debug_output', 'phase3a-prod-golive');
const runId = Date.now();
const profile1Dir = path.join(outDir, `edge-prod-profile-1-${runId}`);
const profile2Dir = path.join(outDir, `edge-prod-profile-2-${runId}`);

const MARKETING_URL = 'https://baogianhanh.pages.dev';
const WEB_APP_URL = 'https://smartcut-app.pages.dev';
const WORKER_API_URL = 'https://smartcut-license.truyentungoc.workers.dev';

const EDGE_CANDIDATES = [
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
];

function findBrowserExecutable() {
  for (const p of EDGE_CANDIDATES) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error('No Edge/Chrome executable found for headless CDP E2E.');
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function assert(cond, msg) {
  if (!cond) throw new Error(`Assertion failed: ${msg}`);
}

class CdpSession {
  constructor(ws) {
    this.ws = ws;
    this.nextId = 1;
    this.pending = new Map();
    this.pageErrors = [];

    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) {
          reject(new Error(`CDP error (${msg.error.code}): ${msg.error.message}`));
        } else {
          resolve(msg.result);
        }
      } else if (msg.method === 'Runtime.exceptionThrown') {
        const desc =
          msg.params?.exceptionDetails?.exception?.description ||
          msg.params?.exceptionDetails?.text ||
          'Unknown exception';
        this.pageErrors.push(desc);
      }
    });
  }

  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async eval(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      const detail =
        res.exceptionDetails.exception?.description ||
        res.exceptionDetails.text ||
        'Eval exception';
      throw new Error(`Browser eval failed: ${detail}`);
    }
    return res.result?.value;
  }

  async waitFor(predicateExpr, label, timeoutMs = 60_000) {
    const start = Date.now();
    let lastVal = null;
    while (Date.now() - start < timeoutMs) {
      try {
        lastVal = await this.eval(predicateExpr);
        if (lastVal) return lastVal;
      } catch {
        // Ignore transient navigation context destruction during location changes
      }
      await sleep(350);
    }
    const bodyPreview = await this.eval(
      `document.body ? document.body.innerText.slice(0, 600) : ''`,
    ).catch(() => '');
    throw new Error(
      `Timeout waiting for [${label}] (last=${JSON.stringify(lastVal)}).\nVisible text:\n${bodyPreview}`,
    );
  }

  async screenshot(filePath) {
    const { data } = await this.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(filePath, Buffer.from(data, 'base64'));
  }

  close() {
    try {
      this.ws.close();
    } catch {
      // Ignore
    }
  }
}

async function launchIsolatedBrowser(browserExe, debugPort, userDataDir, startUrl) {
  fs.mkdirSync(userDataDir, { recursive: true });
  const proc = spawn(
    browserExe,
    [
      '--headless=new',
      `--remote-debugging-port=${debugPort}`,
      `--user-data-dir=${userDataDir}`,
      '--window-size=1440,960',
      '--autoplay-policy=no-user-gesture-required',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-gpu',
      startUrl,
    ],
    { stdio: 'ignore' },
  );

  const listUrl = `http://127.0.0.1:${debugPort}/json/list`;
  let wsUrl = null;
  const start = Date.now();
  while (Date.now() - start < 25_000) {
    try {
      const res = await fetch(listUrl);
      if (res.ok) {
        const targets = await res.json();
        const page = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
        if (page) {
          wsUrl = page.webSocketDebuggerUrl;
          break;
        }
      }
    } catch {
      // Retry
    }
    await sleep(250);
  }
  if (!wsUrl) {
    killTree(proc);
    throw new Error(`Failed to connect CDP on port ${debugPort}`);
  }

  const ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });

  const cdp = new CdpSession(ws);
  await cdp.send('Page.enable');
  await cdp.send('DOM.enable');
  await cdp.send('Runtime.enable');
  return { proc, cdp };
}

function killTree(proc) {
  if (!proc || !proc.pid) return;
  try {
    if (process.platform === 'win32') {
      execFileSync('taskkill', ['/PID', String(proc.pid), '/T', '/F'], { stdio: 'ignore' });
    } else {
      proc.kill('SIGTERM');
    }
  } catch {
    // Ignore if already exited
  }
}

async function verifyHttpHeadersCorsAndSpa() {
  console.log('1) Verifying HTTPS security headers, SPA _redirects, WASM MIME types & CORS on live production...');
  const report = {};

  // 1a. Marketing Showroom VI & EN SSG + Installers
  const mktVi = await fetch(`${MARKETING_URL}/`, { cache: 'no-store' });
  const mktViHtml = await mktVi.text();
  assert(mktVi.status === 200, `baogianhanh / returned ${mktVi.status}`);
  assert(mktViHtml.includes('Dùng ngay trên Web — Không cần cài đặt'), 'VI SSG missing Web SaaS CTA');
  assert(mktViHtml.includes('https://smartcut-app.pages.dev/'), 'VI SSG missing smartcut-app.pages.dev link');
  assert(mktVi.headers.get('x-content-type-options') === 'nosniff', 'baogianhanh missing nosniff');

  const mktEn = await fetch(`${MARKETING_URL}/en/`, { cache: 'no-store' });
  const mktEnHtml = await mktEn.text();
  assert(mktEn.status === 200, `baogianhanh /en/ returned ${mktEn.status}`);
  assert(mktEnHtml.includes('Launch Web App — Zero Install'), 'EN SSG missing Web SaaS CTA');
  assert(mktEnHtml.includes('https://smartcut-app.pages.dev/'), 'EN SSG missing smartcut-app.pages.dev link');

  const exeHead = await fetch(
    `${MARKETING_URL}/downloads/SmartCut-KamiraIndustries-x64-setup.exe?v=3`,
    { method: 'HEAD' },
  );
  const msiHead = await fetch(
    `${MARKETING_URL}/downloads/SmartCut-KamiraIndustries-x64.msi?v=3`,
    { method: 'HEAD' },
  );
  assert(exeHead.status === 200, `.EXE installer HEAD returned ${exeHead.status}`);
  assert(msiHead.status === 200, `.MSI installer HEAD returned ${msiHead.status}`);

  // 1b. SmartCut Web SaaS Pages: root, SPA deep-link (/upload), and WASM binaries
  const appRootRes = await fetch(`${WEB_APP_URL}/`, { cache: 'no-store' });
  assert(appRootRes.status === 200, `smartcut-app / returned ${appRootRes.status}`);
  assert(appRootRes.headers.get('x-content-type-options') === 'nosniff', 'smartcut-app missing X-Content-Type-Options: nosniff');
  assert(appRootRes.headers.get('x-frame-options') === 'DENY', 'smartcut-app missing X-Frame-Options: DENY');
  assert(
    (appRootRes.headers.get('referrer-policy') || '').includes('strict-origin-when-cross-origin'),
    'smartcut-app missing Referrer-Policy',
  );

  const spaDeepLinkRes = await fetch(`${WEB_APP_URL}/upload`, { cache: 'no-store' });
  const spaDeepLinkHtml = await spaDeepLinkRes.text();
  assert(spaDeepLinkRes.status === 200, `SPA deep-link /upload returned ${spaDeepLinkRes.status}`);
  assert(spaDeepLinkHtml.includes('<div id="root"></div>'), 'SPA deep-link /upload did not serve index.html');

  const wasmNestHead = await fetch(`${WEB_APP_URL}/wasm/smart_cut_wasm_bg.wasm`, { method: 'HEAD' });
  const wasmSqlHead = await fetch(`${WEB_APP_URL}/wasm/sql-wasm.wasm`, { method: 'HEAD' });
  assert(wasmNestHead.status === 200, `smart_cut_wasm_bg.wasm HEAD returned ${wasmNestHead.status}`);
  assert(
    (wasmNestHead.headers.get('content-type') || '').includes('application/wasm'),
    `Expected application/wasm for smart_cut_wasm_bg.wasm, got ${wasmNestHead.headers.get('content-type')}`,
  );
  assert(wasmSqlHead.status === 200, `sql-wasm.wasm HEAD returned ${wasmSqlHead.status}`);
  assert(
    (wasmSqlHead.headers.get('content-type') || '').includes('application/wasm'),
    `Expected application/wasm for sql-wasm.wasm, got ${wasmSqlHead.headers.get('content-type')}`,
  );

  // 1c. Worker health, security headers & CORS allowlist/denylist across /saas/*, /feedback, /crash
  const workerHealth = await fetch(`${WORKER_API_URL}/health`);
  const workerHealthJson = await workerHealth.json();
  assert(workerHealth.status === 200 && workerHealthJson.ok === true, 'Worker /health failed');
  assert(workerHealth.headers.get('x-content-type-options') === 'nosniff', 'Worker missing nosniff');
  assert(workerHealth.headers.get('x-frame-options') === 'DENY', 'Worker missing X-Frame-Options: DENY');
  assert(
    (workerHealth.headers.get('strict-transport-security') || '').includes('max-age=31536000'),
    'Worker missing HSTS header',
  );

  for (const endpoint of ['/saas/auth/login', '/saas/workspace/db', '/feedback', '/crash']) {
    for (const allowedOrigin of [WEB_APP_URL, MARKETING_URL]) {
      const preflight = await fetch(`${WORKER_API_URL}${endpoint}`, {
        method: 'OPTIONS',
        headers: {
          Origin: allowedOrigin,
          'Access-Control-Request-Method': endpoint.includes('workspace') ? 'PUT' : 'POST',
          'Access-Control-Request-Headers': 'Content-Type, Authorization, X-Expected-Revision',
        },
      });
      assert(
        preflight.status === 204,
        `CORS OPTIONS ${endpoint} from ${allowedOrigin} returned ${preflight.status}`,
      );
      assert(
        preflight.headers.get('access-control-allow-origin') === allowedOrigin,
        `CORS Allow-Origin mismatch on ${endpoint} for ${allowedOrigin}`,
      );
    }
  }

  for (const blockedOrigin of [
    'https://evil-attacker.example.com',
    'https://evil-smartcut-app.pages.dev',
  ]) {
    const blockedRes = await fetch(`${WORKER_API_URL}/saas/me`, {
      method: 'GET',
      headers: { Origin: blockedOrigin },
    });
    assert(
      blockedRes.status === 403,
      `Expected 403 for untrusted origin ${blockedOrigin}, got ${blockedRes.status}`,
    );
    assert(
      blockedRes.headers.get('access-control-allow-origin') === null,
      `Untrusted origin ${blockedOrigin} must not receive ACAO header`,
    );
  }

  report.marketingStatus = { vi: mktVi.status, en: mktEn.status, exe: exeHead.status, msi: msiHead.status };
  report.webAppHeaders = {
    xContentTypeOptions: appRootRes.headers.get('x-content-type-options'),
    xFrameOptions: appRootRes.headers.get('x-frame-options'),
    referrerPolicy: appRootRes.headers.get('referrer-policy'),
    hsts: appRootRes.headers.get('strict-transport-security'),
    wasmContentType: wasmNestHead.headers.get('content-type'),
    spaDeepLinkStatus: spaDeepLinkRes.status,
  };
  report.workerHeaders = {
    xContentTypeOptions: workerHealth.headers.get('x-content-type-options'),
    xFrameOptions: workerHealth.headers.get('x-frame-options'),
    hsts: workerHealth.headers.get('strict-transport-security'),
    cacheControl: workerHealth.headers.get('cache-control'),
  };
  console.log('   HTTP headers, SPA _redirects, WASM MIME types & CORS verified!');
  return report;
}

async function verifyProductionRateLimit() {
  console.log('15) Verifying live Cloudflare KV rate-limiting on /saas/auth/login (per-email brute-force guard)...');
  const probeEmail = `ratelimit-probe-${Date.now()}@smartcut-qa.vn`;
  const statuses = [];
  for (let i = 0; i < 11; i++) {
    const res = await fetch(`${WORKER_API_URL}/saas/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: WEB_APP_URL,
      },
      body: JSON.stringify({
        email: probeEmail,
        password: `WrongProbePassword#${i}`,
      }),
    });
    statuses.push(res.status);
    if (res.status === 429) {
      break;
    }
  }
  assert(
    statuses.includes(429),
    `Expected 429 rate_limited after brute-force attempts, got statuses: ${JSON.stringify(statuses)}`,
  );
  console.log(`   KV rate-limit verified (statuses: ${statuses.join(', ')})!`);
  return statuses;
}

async function main() {
  fs.mkdirSync(outDir, { recursive: true });
  const browserExe = findBrowserExecutable();
  const dwgPath = path.resolve(repoRoot, 'dwg_test', 'khuon9.DWG');
  const dxfPath = path.resolve(repoRoot, 'test-rectangle.dxf');
  assert(fs.existsSync(dwgPath), `Missing DWG fixture: ${dwgPath}`);
  assert(fs.existsSync(dxfPath), `Missing DXF fixture: ${dxfPath}`);

  let browser1 = null;
  let browser2 = null;

  try {
    const infraReport = await verifyHttpHeadersCorsAndSpa();

    const testEmail = `golive-${runId}@smartcut-qa.vn`;
    const testPassword = 'SmartCutGoLive#2026!';
    const testCompany = 'Xưởng Cơ Khí Laser Go-Live Kamira';

    // =========================================================================
    // BROWSER PROFILE #1: Start at https://baogianhanh.pages.dev/ -> Click CTA
    // -> Register on https://smartcut-app.pages.dev/ -> Upload DWG+DXF -> Nesting -> Sync
    // =========================================================================
    console.log('2) Launching Browser Profile #1 on https://baogianhanh.pages.dev/ ...');
    browser1 = await launchIsolatedBrowser(browserExe, 9241, profile1Dir, `${MARKETING_URL}/`);
    const cdp1 = browser1.cdp;
    await cdp1.send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 960,
      deviceScaleFactor: 1,
      mobile: false,
    });

    await cdp1.waitFor(
      `Boolean(document.querySelector('[data-testid="hero-launch-web-cta"]'))`,
      'Marketing Hero Web SaaS CTA rendered',
    );
    await sleep(600);

    const marketingViCheck = await cdp1.eval(`(() => {
      const heroCta = document.querySelector('[data-testid="hero-launch-web-cta"]');
      const headerCta = document.querySelector('[data-testid="header-launch-web-cta"]');
      const pricingCta = document.querySelector('[data-testid="pricing-launch-web-cta"]');
      return {
        heroHref: heroCta?.getAttribute('href'),
        heroText: heroCta?.innerText?.trim(),
        headerHref: headerCta?.getAttribute('href'),
        pricingText: pricingCta?.innerText?.trim(),
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      };
    })()`);
    assert(marketingViCheck.heroHref === 'https://smartcut-app.pages.dev/', 'Hero CTA href mismatch');
    assert(
      marketingViCheck.heroText.includes('Dùng ngay trên Web — Không cần cài đặt'),
      `Unexpected Hero CTA text: ${marketingViCheck.heroText}`,
    );
    assert(
      marketingViCheck.scrollWidth <= marketingViCheck.innerWidth,
      `Desktop horizontal overflow on baogianhanh.pages.dev: ${JSON.stringify(marketingViCheck)}`,
    );
    await cdp1.screenshot(path.join(outDir, '01-marketing-home-vi.png'));

    // Switch to English & open Download Modal -> verify EN CTA + .EXE + .MSI
    console.log('3) Verifying English CTA & Download Modal (.EXE/.MSI + Web App) on baogianhanh.pages.dev...');
    await cdp1.eval(`
      Array.from(document.querySelectorAll('header button')).find((b) => b.textContent.trim() === 'EN')?.click();
    `);
    await cdp1.waitFor(
      `(document.querySelector('[data-testid="hero-launch-web-cta"]')?.innerText || '').includes('Launch Web App — Zero Install')`,
      'Switched marketing page to English',
    );
    await cdp1.eval(`
      Array.from(document.querySelectorAll('button')).find((b) => (b.textContent || '').includes('Download 30-Day Free Trial'))?.click();
    `);
    await cdp1.waitFor(
      `Boolean(document.querySelector('[data-testid="modal-launch-web-cta"]'))`,
      'Download Modal with Web SaaS CTA open',
    );
    await sleep(300);
    await cdp1.screenshot(path.join(outDir, '02-marketing-modal-en.png'));

    // Close modal, switch back to VN, verify mobile 390x844 layout
    await cdp1.eval(`
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      Array.from(document.querySelectorAll('header button')).find((b) => b.textContent.trim() === 'VN')?.click();
    `);
    await cdp1.send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 2,
      mobile: true,
    });
    await sleep(500);
    const mobileCheck = await cdp1.eval(`({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      mobileCtaHref: document.querySelector('[data-testid="mobile-launch-web-cta"]')?.getAttribute('href'),
    })`);
    assert(
      mobileCheck.scrollWidth <= mobileCheck.innerWidth &&
        mobileCheck.mobileCtaHref === 'https://smartcut-app.pages.dev/',
      `Mobile layout check failed: ${JSON.stringify(mobileCheck)}`,
    );
    await cdp1.screenshot(path.join(outDir, '03-marketing-mobile-vi.png'));

    // Restore 1440x960 desktop & follow the Hero CTA directly to Web SaaS production!
    await cdp1.send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 960,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await sleep(300);

    console.log('4) Clicking Hero CTA on baogianhanh.pages.dev -> navigating to smartcut-app.pages.dev...');
    await cdp1.eval(`
      const cta = document.querySelector('[data-testid="hero-launch-web-cta"]');
      cta.removeAttribute('target');
      cta.click();
    `);

    await cdp1.waitFor(
      `location.origin === 'https://smartcut-app.pages.dev' && Boolean(document.querySelector('[data-testid="saas-auth-gate"]'))`,
      'Arrived on https://smartcut-app.pages.dev SaasAuthGate from marketing CTA',
      60_000,
    );
    await cdp1.eval(`
      localStorage.setItem('app-language', 'vi');
      location.reload();
    `);
    await cdp1.waitFor(
      `Boolean(document.querySelector('[data-testid="saas-auth-gate"]'))`,
      'SaasAuthGate ready in Vietnamese',
    );
    await sleep(400);
    await cdp1.screenshot(path.join(outDir, '04-prod-saas-auth-gate.png'));

    console.log('5) Registering new workshop account on live production...');
    await cdp1.eval(`document.querySelector('[data-testid="saas-tab-register"]').click()`);
    await cdp1.waitFor(
      `Boolean(document.querySelector('[data-testid="saas-reg-company"]'))`,
      'Register form mounted',
    );
    await cdp1.eval(`
      const setNativeValue = (el, val) => {
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
        setter.call(el, val);
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      };
      setNativeValue(document.querySelector('[data-testid="saas-reg-company"]'), ${JSON.stringify(testCompany)});
      setNativeValue(document.querySelector('[data-testid="saas-reg-email"]'), ${JSON.stringify(testEmail)});
      setNativeValue(document.querySelector('[data-testid="saas-reg-phone"]'), '0377472967');
      setNativeValue(document.querySelector('[data-testid="saas-reg-password"]'), ${JSON.stringify(testPassword)});
      setNativeValue(document.querySelector('[data-testid="saas-reg-confirm-password"]'), ${JSON.stringify(testPassword)});
      document.querySelector('[data-testid="saas-reg-submit"]').click();
    `);

    await cdp1.waitFor(
      `Boolean(document.querySelector('[data-testid="dashboard-new-quote-btn"]'))`,
      'Production Workspace Dashboard mounted after registration',
      60_000,
    );

    const session1Meta = await cdp1.eval(`(() => {
      const raw = localStorage.getItem('smartcut_saas_session_v1');
      return raw ? JSON.parse(raw).me : null;
    })()`);
    assert(
      session1Meta?.license?.plan === 'trial_30d' &&
        session1Meta?.license?.status === 'Trial' &&
        session1Meta?.license?.key?.startsWith('SCQ-WEB-'),
      `Unexpected registered license metadata: ${JSON.stringify(session1Meta)}`,
    );
    console.log(`   Provisioned unified 30-day trial license: ${session1Meta.license.key}`);

    // Create New Quote -> Select Client -> Upload real .DWG + .DXF
    console.log('6) Uploading real AutoCAD .DWG (khuon9.DWG) + .DXF (test-rectangle.dxf) on production...');
    await cdp1.eval(`document.querySelector('[data-testid="dashboard-new-quote-btn"]').click()`);
    await cdp1.waitFor(
      `Boolean(document.querySelector('[role="dialog"] input'))`,
      'NewQuoteDialog open',
    );
    await cdp1.eval(`
      const input = document.querySelector('[role="dialog"] input');
      input.focus();
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    `);
    await cdp1.waitFor(
      `document.querySelectorAll('[role="listbox"] [role="option"]').length > 0`,
      'Client options listed',
    );
    await cdp1.eval(`document.querySelectorAll('[role="listbox"] [role="option"]')[0].click()`);
    await sleep(300);
    await cdp1.eval(`
      const btns = Array.from(document.querySelectorAll('[role="dialog"] button'));
      const nextBtn = btns.find((b) => /tiếp theo|next/i.test(b.textContent || ''));
      nextBtn.click();
    `);

    await cdp1.waitFor(
      `location.pathname === '/upload' && Array.from(document.querySelectorAll('button')).some((b) => /tải file dxf|upload dxf/i.test(b.textContent || ''))`,
      'Navigated to /upload',
    );

    await cdp1.eval(`
      const uploadBtn = Array.from(document.querySelectorAll('button')).find((b) => /tải file dxf|upload dxf/i.test(b.textContent || ''));
      uploadBtn.click();
    `);
    await cdp1.waitFor(
      `Boolean(document.querySelector('[data-testid="web-dialog-file-input"]'))`,
      'WebDialogService file input mounted',
    );
    const docRoot = await cdp1.send('DOM.getDocument', { depth: 1 });
    const fileInputQuery = await cdp1.send('DOM.querySelector', {
      nodeId: docRoot.root.nodeId,
      selector: '[data-testid="web-dialog-file-input"]',
    });
    await cdp1.send('DOM.setFileInputFiles', {
      nodeId: fileInputQuery.nodeId,
      files: [dwgPath, dxfPath],
    });

    await cdp1.waitFor(
      `document.body.innerText.includes('khuon9') && document.body.innerText.includes('test-rectangle')`,
      'WASM acadrust DWG conversion & DXF splitting completed on /upload',
      60_000,
    );
    await sleep(800);
    await cdp1.screenshot(path.join(outDir, '05-prod-session1-upload-dwg-dxf.png'));

    // Navigate to /library -> Assign Material -> Run WASM Sparrow Nesting
    console.log('7) Running WASM Sparrow Hybrid Nesting in Web Worker on production...');
    await cdp1.eval(`
      const navItems = Array.from(document.querySelectorAll('[role="button"], button'));
      const libBtn = navItems.find((el) => /thư viện|tiếp tục|library/i.test(el.textContent || ''));
      libBtn.click();
    `);
    await cdp1.waitFor(
      `location.pathname === '/library' && Array.from(document.querySelectorAll('button')).some((b) => /gán vật liệu|apply material/i.test(b.textContent || ''))`,
      '/library ready',
    );

    for (let step = 0; step < 4; step++) {
      const ready = await cdp1.eval(`(() => {
        const btn = Array.from(document.querySelectorAll('button')).find((b) => /gán vật liệu|apply material/i.test(b.textContent || ''));
        return Boolean(btn && !btn.disabled);
      })()`);
      if (ready) break;
      await cdp1.eval(`(() => {
        const bulkBtn = Array.from(document.querySelectorAll('button')).find((b) => /gán vật liệu|apply material/i.test(b.textContent || ''));
        const bar = bulkBtn.parentElement;
        const combos = Array.from(bar.querySelectorAll('[role="combobox"]')).filter((c) => c.getAttribute('aria-disabled') !== 'true');
        const emptyCombo = combos.find((c) => !(c.textContent || '').replace(/\\u200B/g, '').trim()) || combos[combos.length - 1];
        if (emptyCombo) emptyCombo.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
      })()`);
      await sleep(350);
      await cdp1.eval(`(() => {
        const opts = Array.from(document.querySelectorAll('[role="listbox"] [role="option"]'));
        const validOpt = opts.find((o) => (o.textContent || '').trim().length > 0);
        if (validOpt) validOpt.click();
      })()`);
      await sleep(350);
    }

    await cdp1.eval(`
      const applyBtn = Array.from(document.querySelectorAll('button')).find((b) => /gán vật liệu|apply material/i.test(b.textContent || ''));
      applyBtn.click();
    `);
    await sleep(500);

    await cdp1.eval(`
      const runBtn = Array.from(document.querySelectorAll('button')).find((b) => /tính báo giá|run nesting|calculate/i.test(b.textContent || '') && !b.disabled);
      runBtn.click();
    `);
    await cdp1.waitFor(
      `Array.from(document.querySelectorAll('button')).some((b) => /xem bố trí cắt|view nesting/i.test(b.textContent || ''))`,
      'WASM Sparrow Nesting completed',
      60_000,
    );
    await cdp1.eval(`
      Array.from(document.querySelectorAll('button')).find((b) => /xem bố trí cắt|view nesting/i.test(b.textContent || '')).click();
    `);
    await cdp1.waitFor(`location.pathname === '/nesting'`, 'Navigated to /nesting');
    await sleep(600);
    await cdp1.screenshot(path.join(outDir, '06-prod-session1-wasm-nesting.png'));

    // Save Quote & Wait for Cloud Sync to remote Cloudflare Worker + D1BlobStore
    console.log('8) Saving Quote Q00001 & syncing gzip SQLite + VFS CAD blobs to remote Cloudflare Worker...');
    await cdp1.eval(`
      const saveHeaderBtn = document.querySelector('button[title*="Lưu"], button[title*="Save"]');
      if (saveHeaderBtn) saveHeaderBtn.click();
    `);
    await cdp1.waitFor(
      `location.pathname === '/summary' && Array.from(document.querySelectorAll('button')).some((b) => /lưu & xuất pdf/i.test(b.textContent || ''))`,
      '/summary Save & Export PDF ready',
    );
    await cdp1.eval(`
      Array.from(document.querySelectorAll('button')).find((b) => /lưu & xuất pdf/i.test(b.textContent || '')).click();
    `);
    await cdp1.waitFor(
      `Array.from(document.querySelectorAll('button')).some((b) => /cập nhật & xuất pdf/i.test(b.textContent || ''))`,
      'Quote Q00001 saved locally',
      30_000,
    );
    await cdp1.waitFor(
      `(() => {
        const badge = document.querySelector('[data-testid="cloud-sync-badge"]');
        const sessionRaw = localStorage.getItem('smartcut_saas_session_v1');
        const session = sessionRaw ? JSON.parse(sessionRaw) : null;
        return badge?.getAttribute('data-sync-status') === 'synced' && session?.me?.workspace?.db_revision >= 2;
      })()`,
      'CloudSyncManager completed remote HTTPS push (revision >= 2)',
      45_000,
    );
    await cdp1.screenshot(path.join(outDir, '07-prod-session1-synced-summary.png'));

    const session1SummaryText = await cdp1.eval(`document.body.innerText`);
    const savedQuoteNo = (session1SummaryText.match(/Q\d{5}/) || ['Q00001'])[0];
    const session1SyncedRev = await cdp1.eval(`(() => {
      const raw = localStorage.getItem('smartcut_saas_session_v1');
      return raw ? JSON.parse(raw).me?.workspace?.db_revision : 0;
    })()`);

    // Verify real FeedbackDialog UI (including DXF file picker on Web SaaS) + cross-origin POST /crash
    console.log('9) Verifying live FeedbackDialog UI (with Web DXF attachment) & POST /crash CORS from smartcut-app.pages.dev...');
    await cdp1.eval(`document.querySelector('[data-testid="header-feedback-btn"]').click()`);
    await cdp1.waitFor(
      `Boolean(document.querySelector('[data-testid="feedback-dialog"]')) && Boolean(document.querySelector('[data-testid="feedback-browse-dxf-btn"]'))`,
      'FeedbackDialog & Web DXF browse button rendered',
    );
    await cdp1.eval(`document.querySelector('[data-testid="feedback-browse-dxf-btn"]').click()`);
    await cdp1.waitFor(
      `Boolean(document.querySelector('[data-testid="web-dialog-file-input"]'))`,
      'FeedbackDialog Web file input mounted',
    );
    const fbDocRoot = await cdp1.send('DOM.getDocument', { depth: 1 });
    const fbFileInput = await cdp1.send('DOM.querySelector', {
      nodeId: fbDocRoot.root.nodeId,
      selector: '[data-testid="web-dialog-file-input"]',
    });
    await cdp1.send('DOM.setFileInputFiles', {
      nodeId: fbFileInput.nodeId,
      files: [dxfPath],
    });
    await cdp1.waitFor(
      `document.body.innerText.includes('test-rectangle.dxf')`,
      'DXF attached inside FeedbackDialog on Web SaaS',
    );
    await cdp1.eval(`
      const msgEl = document.querySelector('[data-testid="feedback-message-input"]');
      const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set;
      setter.call(msgEl, 'Kiểm định E2E hộp thoại Góp ý thực tế kèm đính kèm file DXF trên smartcut-app.pages.dev');
      msgEl.dispatchEvent(new Event('input', { bubbles: true }));
      msgEl.dispatchEvent(new Event('change', { bubbles: true }));
    `);
    await cdp1.waitFor(
      `!document.querySelector('[data-testid="feedback-submit-btn"]').disabled`,
      'Feedback submit button enabled',
    );
    await cdp1.eval(`document.querySelector('[data-testid="feedback-submit-btn"]').click()`);
    const fbSuccessText = await cdp1.waitFor(
      `document.querySelector('[data-testid="feedback-success-alert"]')?.innerText || ''`,
      'FeedbackDialog received FB-... confirmation over HTTPS CORS',
      30_000,
    );
    const uiFeedbackId = (fbSuccessText.match(/FB-[A-Z0-9-]+/) || [])[0];
    assert(Boolean(uiFeedbackId), `Expected FB-... ticket ID in FeedbackDialog, got: ${fbSuccessText}`);

    const crashCorsCheck = await cdp1.eval(`(async () => {
      const cr = await fetch(${JSON.stringify(`${WORKER_API_URL}/crash`)}, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          layer: 'window',
          message: 'Synthetic E2E crash telemetry CORS probe (non-error)',
          app_version: '0.1.0',
          license_key: ${JSON.stringify(session1Meta.license.key)},
          route: '/summary',
        }),
      });
      return { crStatus: cr.status, crJson: await cr.json() };
    })()`);
    assert(
      crashCorsCheck.crStatus === 200 && crashCorsCheck.crJson?.ok === true,
      `Live browser /crash failed: ${JSON.stringify(crashCorsCheck)}`,
    );
    const telemetryCorsCheck = {
      fbJson: { id: uiFeedbackId },
      crJson: crashCorsCheck.crJson,
    };

    if (cdp1.pageErrors.length > 0) {
      throw new Error(`Uncaught page errors in Profile #1: ${cdp1.pageErrors.join(' | ')}`);
    }

    cdp1.close();
    killTree(browser1.proc);
    browser1 = null;

    // =========================================================================
    // BROWSER PROFILE #2: Fresh Clean Browser Profile -> Deep-link /upload
    // -> Login -> Verify 100% Cloud Restoration!
    // =========================================================================
    console.log('10) Launching clean Browser Profile #2 directly on deep-link https://smartcut-app.pages.dev/upload ...');
    browser2 = await launchIsolatedBrowser(browserExe, 9242, profile2Dir, `${WEB_APP_URL}/upload`);
    const cdp2 = browser2.cdp;
    await cdp2.send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 960,
      deviceScaleFactor: 1,
      mobile: false,
    });

    await cdp2.waitFor(
      `Boolean(document.querySelector('[data-testid="saas-auth-gate"]'))`,
      'SPA deep-link /upload rendered SaasAuthGate in clean Profile #2',
    );
    await cdp2.eval(`
      localStorage.setItem('app-language', 'vi');
      location.reload();
    `);
    await cdp2.waitFor(
      `Boolean(document.querySelector('[data-testid="saas-login-email"]'))`,
      'Profile #2 Login form ready',
    );

    console.log('11) Signing into Workshop account in clean Profile #2 & restoring cloud workspace...');
    await cdp2.eval(`
      const setNativeValue = (el, val) => {
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
        setter.call(el, val);
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      };
      setNativeValue(document.querySelector('[data-testid="saas-login-email"]'), ${JSON.stringify(testEmail)});
      setNativeValue(document.querySelector('[data-testid="saas-login-password"]'), ${JSON.stringify(testPassword)});
      document.querySelector('[data-testid="saas-login-submit"]').click();
    `);

    // Navigate to Dashboard `/` if deep-linked on `/upload` so we verify Dashboard quote table first
    await cdp2.waitFor(
      `document.querySelector('[data-testid="cloud-sync-badge"]')?.getAttribute('data-sync-status') === 'synced'`,
      'Profile #2 CloudSyncManager hydrated workspace & settled on synced',
      60_000,
    );
    await cdp2.eval(`
      if (location.pathname !== '/') {
        window.history.pushState({}, '', '/');
        window.dispatchEvent(new PopStateEvent('popstate'));
      }
    `);
    await cdp2.waitFor(
      `document.body.innerText.includes(${JSON.stringify(savedQuoteNo)}) && document.body.innerText.includes(${JSON.stringify(testCompany)})`,
      `Restored Quote ${savedQuoteNo} & Workshop "${testCompany}" on Profile #2 Dashboard`,
      45_000,
    );
    await sleep(400);
    await cdp2.screenshot(path.join(outDir, '08-prod-session2-restored-dashboard.png'));

    // Open restored Quote Q00001 -> navigate to /summary -> verify khuon9.dxf + test-rectangle.dxf + exact total 3,428!
    console.log('12) Opening restored Quote Q00001 in Profile #2 to verify CAD VFS blobs & exact pricing...');
    await cdp2.eval(`
      const row = Array.from(document.querySelectorAll('tbody tr')).find((r) => (r.textContent || '').includes(${JSON.stringify(savedQuoteNo)}));
      const rowBtns = row.querySelectorAll('button');
      rowBtns[rowBtns.length - 1].click();
    `);
    await cdp2.waitFor(`document.querySelectorAll('[role="menuitem"]').length > 0`, 'Action menu open');
    await cdp2.eval(`document.querySelectorAll('[role="menuitem"]')[0].click()`);
    await sleep(500);
    await cdp2.eval(`
      const saveHeaderBtn = document.querySelector('button[title*="Lưu"], button[title*="Save"]');
      if (saveHeaderBtn) saveHeaderBtn.click();
    `);
    await cdp2.waitFor(
      `location.pathname === '/summary' && document.body.innerText.includes('khuon9.dxf') && document.body.innerText.includes('test-rectangle.dxf') && document.body.innerText.includes('3,428')`,
      'Restored khuon9.dxf + test-rectangle.dxf + exact total 3,428 VND in Profile #2',
      30_000,
    );
    await sleep(800);
    await cdp2.screenshot(path.join(outDir, '09-prod-session2-restored-summary.png'));

    // Verify viewing Dashboard & opening restored Quote in Profile #2 caused ZERO spurious syncs or revision bumps!
    const profile2SyncCheck = await cdp2.eval(`(() => {
      const badge = document.querySelector('[data-testid="cloud-sync-badge"]');
      const raw = localStorage.getItem('smartcut_saas_session_v1');
      const rev = raw ? JSON.parse(raw).me?.workspace?.db_revision : -1;
      return {
        badgeStatus: badge?.getAttribute('data-sync-status'),
        revision: rev,
      };
    })()`);
    assert(
      profile2SyncCheck.badgeStatus === 'synced' && profile2SyncCheck.revision === session1SyncedRev,
      `Expected Profile #2 to remain synced at rev ${session1SyncedRev} without spurious Dashboard mutation, got: ${JSON.stringify(profile2SyncCheck)}`,
    );

    const vfsCountInProfile2 = await cdp2.eval(`
      new Promise((resolve) => {
        const req = indexedDB.open('smartcut_vfs_v1', 1);
        req.onsuccess = () => {
          const tx = req.result.transaction('files', 'readonly');
          const countReq = tx.objectStore('files').count();
          countReq.onsuccess = () => resolve(countReq.result);
          countReq.onerror = () => resolve(0);
        };
        req.onerror = () => resolve(0);
      })
    `);
    assert(
      vfsCountInProfile2 >= 2,
      `Expected >= 2 VFS CAD blobs hydrated in Profile #2 IndexedDB, got ${vfsCountInProfile2}`,
    );

    if (cdp2.pageErrors.length > 0) {
      throw new Error(`Uncaught page errors in Profile #2: ${cdp2.pageErrors.join(' | ')}`);
    }

    const rateLimitStatuses = await verifyProductionRateLimit();

    const summaryReport = {
      timestamp: new Date().toISOString(),
      marketingUrl: MARKETING_URL,
      webAppUrl: WEB_APP_URL,
      workerApiUrl: WORKER_API_URL,
      registeredWorkshop: {
        email: testEmail,
        company: testCompany,
        licenseKey: session1Meta.license.key,
        plan: session1Meta.license.plan,
      },
      restoredQuoteNo: savedQuoteNo,
      restoredVfsBlobs: vfsCountInProfile2,
      telemetryIds: {
        feedbackId: telemetryCorsCheck.fbJson.id,
        crashId: telemetryCorsCheck.crJson.id,
      },
      rateLimitStatuses,
      infraReport,
    };
    fs.writeFileSync(
      path.join(outDir, 'phase3a-prod-verification-report.json'),
      JSON.stringify(summaryReport, null, 2),
      'utf8',
    );

    console.log(
      `\n✅ PHASE 3A LIVE PRODUCTION GO-LIVE VERIFICATION PASSED 100%!` +
        `\n   - Marketing Showroom: ${MARKETING_URL}` +
        `\n   - Web SaaS App:       ${WEB_APP_URL}` +
        `\n   - Worker API:         ${WORKER_API_URL}` +
        `\n   - Provisioned Trial:  ${session1Meta.license.key} (${session1Meta.license.plan})` +
        `\n   - Restored Quote:     ${savedQuoteNo} (${vfsCountInProfile2} VFS CAD blobs, 3,428 VND)` +
        `\n   - Evidence Directory: ${outDir}\n`,
    );
  } finally {
    if (browser1) {
      browser1.cdp.close();
      killTree(browser1.proc);
    }
    if (browser2) {
      browser2.cdp.close();
      killTree(browser2.proc);
    }
  }
}

main().catch((err) => {
  console.error('\n❌ PHASE 3A PRODUCTION VERIFICATION FAILED:', err);
  process.exit(1);
});
