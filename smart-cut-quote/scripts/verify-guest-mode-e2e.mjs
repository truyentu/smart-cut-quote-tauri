#!/usr/bin/env node
/**
 * Real-Browser Headless Edge E2E Verification on LIVE Production SmartCut Web SaaS
 * (https://smartcut-app.pages.dev) — ZERO junk users written to D1 production!
 *
 * Verifies end-to-end:
 *   1. Guest opens straight into app (no blocking SaasAuthGate), Header Guest badge + CTA visible
 *   2. 1-click "Tải 3 chi tiết mẫu chạy thử" loads 3 real DXFs into VFS & quote workflow
 *   3. PartLibrary calculates parts & masks ALL fabrication prices from DOM (anti-F12 leak),
 *      blocks EditCostPanel, Auth Modal Register tab has NO Email field (Login keeps Email compat)
 *   4. Real WASM Nesting runs & renders SVG + utilization % while masking material cost &
 *      blocking DXF / JobSheet exports (opens Auth Modal)
 *   5. Summary masks ALL prices & hides VietQR + discount/rounding inputs, shows unlock prompt card,
 *      and blocks all 5 export/edit actions
 *   6. MiniCAD (/cad) allows full 2D drawing (REC 0,0 100,60) & "Kiểm tra part" while blocking
 *      Save DXF, Ctrl+S, and typed EXPORTDXF (opens Auth Modal, 0 downloads)
 *   7. Browser-level CDP network mock of /saas/* (0 D1 production writes!) verifies:
 *      - Register by VN phone -> 2-column PC Pending Zalo modal (Col 1 PC Ctrl+V + Col 2 large QR)
 *      - "Đóng — Tiếp tục xem bản nháp (chế độ xem trước)" -> Header badge + banner, draft kept & masked
 *      - Simulated Admin approval -> Check button unlocks REAL VND prices IN-PLACE for the exact Guest draft!
 */

import { spawn } from 'node:child_process';
import dns from 'node:dns';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

dns.setDefaultResultOrder('ipv4first');

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(scriptDir, '..');
const repoRoot = path.resolve(appRoot, '..');
const outDir = path.resolve(repoRoot, 'debug_output', 'guest-mode-e2e');
fs.mkdirSync(outDir, { recursive: true });

const WEB_APP_URL = process.env.SMARTCUT_WEB_URL || 'https://smartcut-app.pages.dev';

const EDGE_CANDIDATES = [
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
];

function findBrowserExecutable() {
  for (const p of EDGE_CANDIDATES) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error('No Edge/Chrome executable found.');
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function assert(cond, msg) {
  if (!cond) throw new Error(`Assertion failed: ${msg}`);
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      srv.close(() => resolve(addr.port));
    });
    srv.on('error', reject);
  });
}

class CdpSession {
  constructor(ws) {
    this.ws = ws;
    this.nextId = 1;
    this.pending = new Map();
    this.eventHandlers = new Map();
    this.pageErrors = [];
    this.consoleErrors = [];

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
      } else if (msg.method) {
        if (msg.method === 'Runtime.exceptionThrown') {
          const desc =
            msg.params?.exceptionDetails?.exception?.description ||
            msg.params?.exceptionDetails?.text ||
            'Unknown exception';
          this.pageErrors.push(desc);
        }
        const handlers = this.eventHandlers.get(msg.method);
        if (handlers) {
          for (const fn of handlers) {
            Promise.resolve(fn(msg.params)).catch((err) => {
              this.consoleErrors.push(`CDP handler ${msg.method}: ${String(err)}`);
            });
          }
        }
      }
    });
  }

  on(method, fn) {
    if (!this.eventHandlers.has(method)) this.eventHandlers.set(method, []);
    this.eventHandlers.get(method).push(fn);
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
    while (Date.now() - start < timeoutMs) {
      try {
        const val = await this.eval(predicateExpr);
        if (val) return val;
      } catch {
        // Ignore transient navigation context reset
      }
      await sleep(300);
    }
    throw new Error(`Timed out waiting for: ${label}`);
  }

  async clickTestId(testId) {
    const ok = await this.eval(`(() => {
      const el = document.querySelector('[data-testid="${testId}"]');
      if (!el) return false;
      el.scrollIntoView({ block: 'center', inline: 'center' });
      el.click();
      return true;
    })()`);
    assert(ok, `Could not click data-testid="${testId}"`);
  }

  async setInputValue(testId, value) {
    const ok = await this.eval(`(() => {
      const el = document.querySelector('[data-testid="${testId}"]');
      if (!el) return false;
      const input = el.tagName === 'INPUT' ? el : el.querySelector('input');
      if (!input) return false;
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
      setter.call(input, ${JSON.stringify(value)});
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    })()`);
    assert(ok, `Could not type into data-testid="${testId}"`);
  }

  async closeAuthDialog() {
    await this.eval(`(() => {
      const btn = document.querySelector('[data-testid="saas-auth-close-btn"]');
      if (btn) { btn.click(); return true; }
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      return true;
    })()`);
    await this.waitFor(`!document.querySelector('[data-testid="saas-auth-gate"]')`, 'Auth dialog closed', 10_000);
  }

  async screenshot(filename) {
    const { data } = await this.send('Page.captureScreenshot', { format: 'png' });
    const dest = path.join(outDir, filename);
    fs.writeFileSync(dest, Buffer.from(data, 'base64'));
    return dest;
  }
}

async function launchEdgeCdp(profileDir, initialUrl, width = 1440, height = 900) {
  const exe = findBrowserExecutable();
  const port = await getFreePort();
  fs.mkdirSync(profileDir, { recursive: true });
  const proc = spawn(
    exe,
    [
      '--headless=new',
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${profileDir}`,
      `--window-size=${width},${height}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-gpu',
      initialUrl,
    ],
    { stdio: 'ignore' },
  );

  let wsUrl = null;
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/list`);
      const targets = await res.json();
      const page = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
      if (page) {
        wsUrl = page.webSocketDebuggerUrl;
        break;
      }
    } catch {
      // wait
    }
    await sleep(250);
  }
  if (!wsUrl) {
    proc.kill();
    throw new Error('Failed to connect to Edge CDP WebSocket');
  }

  const ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });

  const cdp = new CdpSession(ws);
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('DOM.enable');
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor: 1,
    mobile: false,
  });

  return {
    cdp,
    async close() {
      try { ws.close(); } catch {}
      try { proc.kill(); } catch {}
    },
  };
}

async function main() {
  const runId = Date.now();
  const profileDir = path.join(outDir, `profile-${runId}`);
  const summary = {
    url: WEB_APP_URL,
    startedAt: new Date().toISOString(),
    steps: {},
    pageErrors: [],
    d1ProductionWrites: 0,
  };

  console.log(`\n🚀 Launching Headless Edge against LIVE ${WEB_APP_URL} ...`);
  const browser = await launchEdgeCdp(profileDir, WEB_APP_URL, 1440, 900);
  const { cdp } = browser;

  try {
    // -------------------------------------------------------------------------
    // STEP 1: Direct entry into Guest Dashboard (NO fullscreen SaasAuthGate!)
    // Switch to Vietnamese UI so we verify exact Vietnamese copy & VND formatting
    // -------------------------------------------------------------------------
    await cdp.waitFor(
      `Boolean(document.querySelector('[data-testid="dashboard-guest-quickstart"]') && document.querySelector('[data-testid="web-guest-badge"]'))`,
      'Guest Dashboard + web-guest-badge',
      60_000,
    );
    await cdp.eval(`(() => { localStorage.setItem('app-language', 'vi'); window.location.reload(); })()`);
    await sleep(800);
    await cdp.waitFor(
      `Boolean(document.querySelector('[data-testid="dashboard-guest-quickstart"]') && document.querySelector('[data-testid="web-guest-badge"]')?.textContent?.includes('Guest'))`,
      'Guest Dashboard (VI) + web-guest-badge',
      60_000,
    );
    const step1 = await cdp.eval(`({
      bundleScript: Array.from(document.scripts).map(s => s.src).find(s => s.includes('/assets/index-')) || '',
      hasAuthGateBlocking: Boolean(document.querySelector('[data-testid="saas-auth-gate"]')),
      guestBadgeText: document.querySelector('[data-testid="web-guest-badge"]')?.textContent?.trim(),
      guestAuthBtnText: document.querySelector('[data-testid="web-guest-auth-btn"]')?.textContent?.trim(),
      hasSampleBtn: Boolean(document.querySelector('[data-testid="dashboard-load-sample-parts-btn"]')),
    })`);
    assert(!step1.hasAuthGateBlocking, 'SaasAuthGate MUST NOT block initial Guest landing');
    assert(step1.hasSampleBtn, 'Dashboard Guest 1-click sample parts button missing');
    assert(step1.guestBadgeText?.includes('Chế độ dùng thử (Guest)'), `Expected VI guest badge, got ${step1.guestBadgeText}`);

    // Responsive Header overflow check at 1024x768 & 1280x720 before restoring 1440x900
    const responsiveHeaderChecks = {};
    for (const [rw, rh] of [[1024, 768], [1280, 720]]) {
      await cdp.send('Emulation.setDeviceMetricsOverride', {
        width: rw,
        height: rh,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await sleep(150);
      responsiveHeaderChecks[`${rw}x${rh}`] = await cdp.eval(`(() => {
        const header = document.querySelector('header');
        const cta = document.querySelector('[data-testid="web-guest-auth-btn"]');
        const hr = header?.getBoundingClientRect();
        const cr = cta?.getBoundingClientRect();
        return {
          overflowX: header ? header.scrollWidth > header.clientWidth + 1 : true,
          ctaInsideHeader: Boolean(hr && cr && cr.left >= hr.left - 1 && cr.right <= hr.right + 1),
        };
      })()`);
      assert(!responsiveHeaderChecks[`${rw}x${rh}`].overflowX, `Header overflow at ${rw}x${rh}`);
      assert(responsiveHeaderChecks[`${rw}x${rh}`].ctaInsideHeader, `Guest CTA clipped at ${rw}x${rh}`);
    }
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await sleep(150);

    await cdp.screenshot('01-guest-dashboard.png');
    summary.steps.step1_guestLanding = { ...step1, responsiveHeaderChecks };
    console.log('✅ Step 1 PASS: Guest enters Dashboard directly ->', JSON.stringify(summary.steps.step1_guestLanding));

    // -------------------------------------------------------------------------
    // STEP 2: 1-Click "Tải 3 chi tiết mẫu chạy thử" -> Upload page
    // -------------------------------------------------------------------------
    await cdp.clickTestId('dashboard-load-sample-parts-btn');
    await cdp.waitFor(
      `window.location.pathname === '/upload' && document.body.innerText.includes('Ban_ma_4_lo_180x120.dxf')`,
      'Upload page with 3 sample DXF parts',
      30_000,
    );
    const step2 = await cdp.eval(`({
      pathname: window.location.pathname,
      hasPart1: document.body.innerText.includes('Ban_ma_4_lo_180x120.dxf'),
      hasPart2: document.body.innerText.includes('Mat_bich_tron_D150.dxf'),
      hasPart3: document.body.innerText.includes('Ke_goc_chu_L_200x140.dxf'),
    })`);
    assert(step2.hasPart1 && step2.hasPart2 && step2.hasPart3, 'All 3 sample DXFs must be loaded');
    await cdp.screenshot('02-guest-upload-3-samples.png');
    summary.steps.step2_sampleUpload = step2;
    console.log('✅ Step 2 PASS: 3 sample DXFs loaded ->', JSON.stringify(step2));

    // -------------------------------------------------------------------------
    // STEP 3: PartLibrary -> Anti-DOM-leak prices + EditCost lock + Phone-only Auth modal
    // -------------------------------------------------------------------------
    // Click Stepper/Next button to go to /library
    const wentLibrary = await cdp.eval(`(() => {
      const buttons = Array.from(document.querySelectorAll('button'));
      const next = buttons.find(b => /Thư viện chi tiết|Part Library|Tiếp tục|Next/i.test(b.textContent || ''));
      if (next) { next.click(); return true; }
      return false;
    })()`);
    assert(wentLibrary, 'Could not navigate from Upload to PartLibrary');

    await cdp.waitFor(
      `window.location.pathname === '/library' && Boolean(document.querySelector('[data-testid="partlibrary-masked-grand-fab"]'))`,
      'PartLibrary masked grand fab badge',
      30_000,
    );
    await sleep(800); // wait for auto fabrication cost computation to finish
    const step3Dom = await cdp.eval(`(() => {
      const grandEl = document.querySelector('[data-testid="partlibrary-masked-grand-fab"]');
      const unitMasked = document.querySelectorAll('[data-testid="partlibrary-masked-unit-cost"]').length;
      const totalMasked = document.querySelectorAll('[data-testid="partlibrary-masked-total-cost"]').length;
      const bodyText = document.body.innerText;
      const bodyHtml = document.body.innerHTML;
      // Check if any currency figure (₫ or VND) leaked in PartLibrary DOM
      const vndMatches = bodyText.match(/\\d[\\d,.]*\\s*(?:₫|VND)|₫\\s*\\d[\\d,.]*/g) || [];
      return {
        pathname: window.location.pathname,
        grandMaskText: grandEl?.textContent?.trim(),
        unitMasked,
        totalMasked,
        vndMatchesInText: vndMatches,
        hasCurrencyInHtml: /\\d[\\d,.]*\\s*(?:₫|VND)|₫\\s*\\d[\\d,.]*/.test(bodyHtml),
      };
    })()`);
    assert(step3Dom.unitMasked === 3 && step3Dom.totalMasked === 3, `Expected 3 unit + 3 total masked badges in PartLibrary, got ${JSON.stringify(step3Dom)}`);
    assert(step3Dom.vndMatchesInText.length === 0 && !step3Dom.hasCurrencyInHtml, `VND leaked in PartLibrary DOM: ${JSON.stringify(step3Dom)}`);

    // Click masked grand fab badge -> MUST open Auth modal & inspect Phone-only Register form (NO Email field!)
    await cdp.clickTestId('partlibrary-masked-grand-fab');
    await cdp.waitFor(`Boolean(document.querySelector('[data-testid="saas-auth-gate"]'))`, 'Auth modal from PartLibrary masked badge');
    const authFormCheck = await cdp.eval(`({
      hasCompany: Boolean(document.querySelector('[data-testid="saas-reg-company"]')),
      hasPhone: Boolean(document.querySelector('[data-testid="saas-reg-phone"]')),
      hasPassword: Boolean(document.querySelector('[data-testid="saas-reg-password"]')),
      hasConfirm: Boolean(document.querySelector('[data-testid="saas-reg-confirm-password"]')),
      hasEmailField: Boolean(document.querySelector('[data-testid="saas-reg-email"]')),
    })`);
    assert(authFormCheck.hasCompany && authFormCheck.hasPhone && authFormCheck.hasPassword && authFormCheck.hasConfirm, 'Register form missing required fields');
    assert(!authFormCheck.hasEmailField, 'Email field MUST NOT exist in Register form!');
    await sleep(350); // wait for MUI Dialog Fade transition to finish
    await cdp.screenshot('03-auth-modal-phone-only.png');

    // Switch to Login tab -> verify Legacy Email compatibility placeholder/field still exists
    await cdp.clickTestId('saas-tab-login');
    await sleep(200);
    const loginCheck = await cdp.eval(`({
      hasLoginIdentifier: Boolean(document.querySelector('[data-testid="saas-login-email"]')),
      loginText: document.querySelector('[data-testid="saas-auth-gate"]')?.innerText?.slice(0, 400),
    })`);
    assert(loginCheck.hasLoginIdentifier, 'Login identifier field missing');
    await cdp.closeAuthDialog();
    summary.steps.step3_partLibraryAndAuth = { ...step3Dom, authFormCheck, hasLoginIdentifier: loginCheck.hasLoginIdentifier };
    console.log('✅ Step 3 PASS: PartLibrary anti-DOM-leak + Phone-only Register ->', JSON.stringify(summary.steps.step3_partLibraryAndAuth));

    // -------------------------------------------------------------------------
    // STEP 4: Click "Tính báo giá" (runs real WASM Nesting + fab cost calc) ->
    // verify PartLibrary STILL masks real calculated costs & locks EditCost -> click "Xem bố trí cắt" -> /nesting
    // -------------------------------------------------------------------------
    const clickedCalc = await cdp.eval(`(() => {
      const buttons = Array.from(document.querySelectorAll('button'));
      const btn = buttons.find(b => /Tính báo giá|Calculate Quote/i.test(b.textContent || ''));
      if (btn) { btn.click(); return true; }
      return false;
    })()`);
    assert(clickedCalc, 'Could not click Calculate Quote button in PartLibrary');

    // Wait for calculation & real WASM nesting to complete (button "Xem bố trí cắt" appears or navigates to /nesting)
    await cdp.waitFor(
      `window.location.pathname === '/nesting' || Array.from(document.querySelectorAll('button')).some(b => /Xem bố trí cắt|View Nesting/i.test(b.textContent || ''))`,
      'Calculate Quote + real WASM nesting finished',
      90_000,
    );
    if (await cdp.eval(`window.location.pathname === '/library'`)) {
      // Verify STILL zero VND leaked AFTER real fabrication costs were calculated!
      const postCalcLeak = await cdp.eval(`({
        hasVnd: /\\d[\\d,.]*\\s*(?:₫|VND)|₫\\s*\\d[\\d,.]*/.test(document.body.innerHTML),
      })`);
      assert(!postCalcLeak.hasVnd, 'Real calculated VND leaked in PartLibrary DOM after Calculate Quote!');

      // Verify PreviewDialog Cost Detail tab ALSO masks real calculated fabrication costs (anti-DOM-leak)!
      const openedPreview = await cdp.eval(`(() => {
        const thumbBox = document.querySelector('.MuiDataGrid-row [data-field="preview"] > div > div');
        if (!thumbBox) return false;
        thumbBox.click();
        return true;
      })()`);
      assert(openedPreview, 'Could not click PartLibrary thumbnail to open PreviewDialog');
      await cdp.waitFor(`Boolean(document.querySelector('#preview-tab-1'))`, 'PreviewDialog Cost Detail tab', 10_000);
      await cdp.eval(`document.querySelector('#preview-tab-1').click()`);
      await cdp.waitFor(`Boolean(document.querySelector('[data-testid="preview-dialog-cost-locked"]'))`, 'PreviewDialog masked cost view', 10_000);
      const previewCostCheck = await cdp.eval(`(() => {
        const panel = document.querySelector('[data-testid="preview-dialog-cost-locked"]');
        const text = panel?.innerText || '';
        return {
          locked: Boolean(panel),
          hasCurrencyLeak: /\\d[\\d,.]*\\s*(?:₫|VND)|₫\\s*\\d[\\d,.]*|\\$\\d/.test(text),
        };
      })()`);
      assert(previewCostCheck.locked && !previewCostCheck.hasCurrencyLeak, `PreviewDialog cost leak: ${JSON.stringify(previewCostCheck)}`);
      await cdp.eval(`document.querySelector('button[aria-label="close"]')?.click()`);
      await cdp.waitFor(`!document.querySelector('#preview-tab-1')`, 'PreviewDialog closed', 10_000);

      // Verify Edit Cost button (now enabled after calc) is LOCKED in Guest mode!
      await cdp.clickTestId('partlibrary-edit-cost-btn');
      await cdp.waitFor(`Boolean(document.querySelector('[data-testid="saas-auth-gate"]'))`, 'Auth modal from PartLibrary EditCost after calc');
      await cdp.closeAuthDialog();

      // Navigate to /nesting
      await cdp.eval(`(() => {
        const btn = Array.from(document.querySelectorAll('button')).find(b => /Xem bố trí cắt|View Nesting/i.test(b.textContent || ''));
        btn?.click();
      })()`);
    }

    await cdp.waitFor(
      `window.location.pathname === '/nesting' && Boolean(document.querySelector('[data-testid="nesting-masked-material-cost"]'))`,
      'Real WASM Nesting rendered & nesting-masked-material-cost visible',
      30_000,
    );
    await sleep(600);
    const step4Dom = await cdp.eval(`(() => {
      const text = document.body.innerText;
      const html = document.body.innerHTML;
      const vndMatches = text.match(/\\d[\\d,.]*\\s*(?:₫|VND)|₫\\s*\\d[\\d,.]*/g) || [];
      const hasPercent = /\\d+(?:\\.\\d+)?%/.test(text);
      const hasSvgOrImg = Boolean(document.querySelector('svg path, svg polygon, img[src^="blob:"]'));
      return {
        pathname: window.location.pathname,
        maskedCostText: document.querySelector('[data-testid="nesting-masked-material-cost"]')?.textContent?.trim(),
        hasPercent,
        hasSvgOrImg,
        vndMatchesInText: vndMatches,
        hasCurrencyInHtml: /\\d[\\d,.]*\\s*(?:₫|VND)|₫\\s*\\d[\\d,.]*/.test(html),
      };
    })()`);
    assert(step4Dom.hasPercent, 'Nesting utilization % should be visible to Guest');
    assert(step4Dom.vndMatchesInText.length === 0 && !step4Dom.hasCurrencyInHtml, `VND leaked in Nesting DOM: ${JSON.stringify(step4Dom)}`);
    await cdp.screenshot('04-guest-nesting-masked.png');

    // Lock checks on DXF & JobSheet buttons
    await cdp.clickTestId('nesting-export-dxf-btn');
    await cdp.waitFor(`Boolean(document.querySelector('[data-testid="saas-auth-gate"]'))`, 'Auth modal from Nesting DXF Export');
    await cdp.closeAuthDialog();

    await cdp.clickTestId('nesting-export-jobsheet-btn');
    await cdp.waitFor(`Boolean(document.querySelector('[data-testid="saas-auth-gate"]'))`, 'Auth modal from Nesting JobSheet Export');
    await cdp.closeAuthDialog();
    summary.steps.step4_nestingWasm = { ...step4Dom, dxfExportLocked: true, jobSheetLocked: true };
    console.log('✅ Step 4 PASS: Real WASM Nesting + Anti-DOM-leak + Export Locks ->', JSON.stringify(summary.steps.step4_nestingWasm));

    // -------------------------------------------------------------------------
    // STEP 5: Summary -> Zero prices in DOM, Zero VietQR, Unlock Card, All 5 Actions Locked
    // -------------------------------------------------------------------------
    const wentSummary = await cdp.eval(`(() => {
      const buttons = Array.from(document.querySelectorAll('button'));
      const btn = buttons.find(b => /Tiếp tục|Next|Tổng kết|Summary/i.test(b.textContent || ''));
      if (btn) { btn.click(); return true; }
      return false;
    })()`);
    assert(wentSummary, 'Could not navigate to Summary');

    await cdp.waitFor(
      `window.location.pathname === '/summary' && Boolean(document.querySelector('[data-testid="summary-guest-unlock-card"]'))`,
      'Summary Guest unlock card',
      20_000,
    );
    await sleep(500);
    const step5Dom = await cdp.eval(`(() => {
      const card = document.querySelector('[data-testid="summary-guest-unlock-card"]');
      const text = document.body.innerText;
      const html = document.body.innerHTML;
      const vndMatches = text.match(/\\d[\\d,.]*\\s*(?:₫|VND)|₫\\s*\\d[\\d,.]*/g) || [];
      return {
        pathname: window.location.pathname,
        unlockCardText: card?.textContent?.trim(),
        hasVietQrImg: Boolean(document.querySelector('img[alt*="VietQR"]')),
        lockedBadges: document.querySelectorAll('[data-testid="guest-locked-price-badge"]').length,
        vndMatchesInText: vndMatches,
        hasCurrencyInHtml: /\\d[\\d,.]*\\s*(?:₫|VND)|₫\\s*\\d[\\d,.]*/.test(html),
      };
    })()`);
    assert(step5Dom.unlockCardText?.includes('Vui lòng đăng ký miễn phí 30 ngày qua SĐT Zalo'), 'Summary unlock prompt missing expected Vietnamese CTA');
    assert(!step5Dom.hasVietQrImg, 'VietQR image MUST NOT render in Guest mode');
    assert(step5Dom.vndMatchesInText.length === 0 && !step5Dom.hasCurrencyInHtml, `VND leaked in Summary DOM: ${JSON.stringify(step5Dom)}`);
    await cdp.screenshot('05-guest-summary-masked.png');

    for (const btnId of [
      'summary-save-pdf-btn',
      'summary-copy-zalo-btn',
      'summary-export-excel-btn',
      'summary-export-jobsheet-btn',
      'summary-edit-cost-btn',
    ]) {
      await cdp.clickTestId(btnId);
      await cdp.waitFor(`Boolean(document.querySelector('[data-testid="saas-auth-gate"]'))`, `Auth modal from ${btnId}`);
      await cdp.closeAuthDialog();
    }
    summary.steps.step5_summary = { ...step5Dom, allFiveActionsLocked: true };
    console.log('✅ Step 5 PASS: Summary anti-DOM-leak + all 5 actions locked ->', JSON.stringify(summary.steps.step5_summary));

    // -------------------------------------------------------------------------
    // STEP 6: MiniCAD (/cad) -> Full 2D draw + Check part works, ALL DXF exports locked
    // -------------------------------------------------------------------------
    const openedCad = await cdp.eval(`(() => {
      const iconBtn = document.querySelector('[data-testid="ArchitectureIcon"]')?.closest('[role="button"], button');
      if (iconBtn) { iconBtn.click(); return true; }
      const byLabel = document.querySelector('[aria-label="Mini CAD"]');
      if (byLabel) { byLabel.click(); return true; }
      return false;
    })()`);
    assert(openedCad, 'Could not click MiniCAD sidebar button');

    await cdp.waitFor(
      `window.location.pathname === '/cad' && Boolean(document.querySelector('[data-testid="minicad-guest-auth-btn"]'))`,
      'MiniCAD Guest header badge',
      30_000,
    );
    await sleep(500);

    // Draw REC 0,0 -> 100,60 via CAD command input
    const drewRect = await cdp.eval(`(() => {
      const input = document.querySelector('input[aria-label="CAD command"]');
      if (!input) return false;
      const form = input.closest('form');
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
      for (const cmd of ['REC', '0,0', '100,60']) {
        setter.call(input, cmd);
        input.dispatchEvent(new Event('input', { bubbles: true }));
        form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      }
      return true;
    })()`);
    assert(drewRect, 'Could not execute REC 0,0 100,60 in MiniCAD');
    await sleep(300);

    // Test Toolbar Save DXF -> opens Auth modal
    await cdp.eval(`document.querySelector('button[aria-label="Save DXF"]').click()`);
    await cdp.waitFor(`Boolean(document.querySelector('[data-testid="saas-auth-gate"]'))`, 'Auth modal from MiniCAD Save DXF button');
    await cdp.closeAuthDialog();

    // Test Ctrl+S -> opens Auth modal
    await cdp.eval(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true }))`);
    await cdp.waitFor(`Boolean(document.querySelector('[data-testid="saas-auth-gate"]'))`, 'Auth modal from MiniCAD Ctrl+S');
    await cdp.closeAuthDialog();

    // Test typed EXPORTDXF -> opens Auth modal
    await cdp.eval(`(() => {
      const input = document.querySelector('input[aria-label="CAD command"]');
      const form = input.closest('form');
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
      setter.call(input, 'EXPORTDXF');
      input.dispatchEvent(new Event('input', { bubbles: true }));
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    })()`);
    await cdp.waitFor(`Boolean(document.querySelector('[data-testid="saas-auth-gate"]'))`, 'Auth modal from MiniCAD EXPORTDXF command');
    await cdp.closeAuthDialog();

    // Test PlotModal -> Export PDF auto-closes PlotModal and renders Auth Modal ABOVE MiniCAD z-index (1500)
    await cdp.eval(`(() => {
      const input = document.querySelector('input[aria-label="CAD command"]');
      const form = input.closest('form');
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
      setter.call(input, 'PLOT');
      input.dispatchEvent(new Event('input', { bubbles: true }));
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    })()`);
    await cdp.waitFor(`Array.from(document.querySelectorAll('button')).some(b => /Export PDF/i.test(b.textContent || ''))`, 'MiniCAD PlotModal open', 10_000);
    await cdp.eval(`Array.from(document.querySelectorAll('button')).find(b => /Export PDF/i.test(b.textContent || ''))?.click()`);
    await cdp.waitFor(`Boolean(document.querySelector('[data-testid="saas-auth-gate"]'))`, 'Auth modal from PlotModal Export PDF', 10_000);
    const plotAuthCheck = await cdp.eval(`(() => {
      const auth = document.querySelector('[data-testid="saas-auth-gate"]');
      const plotStillOpen = Boolean(document.querySelector('.cad-modal-backdrop'));
      const z = auth ? Number(window.getComputedStyle(auth).zIndex) : 0;
      return { plotStillOpen, authZIndex: z };
    })()`);
    assert(!plotAuthCheck.plotStillOpen && plotAuthCheck.authZIndex > 1500, `PlotModal Auth z-index check failed: ${JSON.stringify(plotAuthCheck)}`);
    await cdp.closeAuthDialog();

    // Verify "Kiểm tra part" STILL works in Guest mode!
    await cdp.eval(`(() => {
      const btn = Array.from(document.querySelectorAll('button')).find(b => b.textContent?.trim() === 'Kiểm tra part');
      btn?.click();
    })()`);
    await cdp.waitFor(`document.body.innerText.includes('Thêm 1 part vào báo giá')`, 'MiniCAD Check Part detects 1 closed part in Guest mode', 15_000);
    await cdp.screenshot('06-guest-minicad-locked.png');
    summary.steps.step6_miniCad = {
      drewRec100x60: true,
      saveButtonLocked: true,
      ctrlSLocked: true,
      exportDxfCmdLocked: true,
      checkPartAddToQuoteWorks: true,
    };
    console.log('✅ Step 6 PASS: MiniCAD 2D draw & Add-to-Quote work, all exports locked ->', JSON.stringify(summary.steps.step6_miniCad));

    // Return to Quote (/upload) and click Stepper "Tổng kết" -> /summary
    await cdp.eval(`(() => {
      const btn = Array.from(document.querySelectorAll('button')).find(b => b.textContent?.trim() === 'Quay về báo giá');
      btn?.click();
    })()`);
    await cdp.waitFor(`window.location.pathname === '/upload' || window.location.pathname === '/summary'`, 'Returned to Quote workflow with Guest draft intact', 15_000);
    if (await cdp.eval(`window.location.pathname !== '/summary'`)) {
      await cdp.eval(`Array.from(document.querySelectorAll('button')).find(b => /Sang thư viện chi tiết|Part Library/i.test(b.textContent || ''))?.click()`);
      await cdp.waitFor(`window.location.pathname === '/library'`, 'Returned to /library', 15_000);
      await cdp.eval(`Array.from(document.querySelectorAll('button')).find(b => /Xem bố trí cắt|View Nesting/i.test(b.textContent || ''))?.click()`);
      await cdp.waitFor(`window.location.pathname === '/nesting'`, 'Returned to /nesting', 15_000);
      await cdp.eval(`Array.from(document.querySelectorAll('button')).find(b => /Tiếp tục|Next/i.test(b.textContent || ''))?.click()`);
      await cdp.waitFor(`window.location.pathname === '/summary'`, 'Returned back to /summary', 15_000);
    }

    // -------------------------------------------------------------------------
    // STEP 7: Browser-level CDP network interception for /saas/* -> ZERO D1 writes!
    // Verify 2-column PC PendingZalo modal -> Close-to-Preview -> Admin approval unlocks draft IN-PLACE!
    // -------------------------------------------------------------------------
    let mockApproved = false;
    let mockDbRevision = 0;
    let mockFilesUploaded = 0;
    const nowSec = Math.floor(Date.now() / 1000);
    const makeMockMe = () => ({
      user: {
        id: 'u_e2e_mock_no_d1',
        email: null,
        company_name: 'Xưởng E2E Kiểm Định',
        phone: '0901234567',
        phone_e164: '+84901234567',
        phone_display: '0901234567',
        lead_status: mockApproved ? 'trial_active' : 'pending_zalo',
      },
      license: {
        key: 'SCQ-E2E-MOCK',
        plan: mockApproved ? 'trial_30d' : 'trial_pending',
        status: mockApproved ? 'Trial' : 'PendingZalo',
        issued_at: nowSec,
        expires_at: mockApproved ? nowSec + 30 * 86400 : nowSec,
        days_left: mockApproved ? 30 : 0,
        revoked: false,
      },
      verification: {
        status: mockApproved ? 'verified' : 'pending_zalo',
        zalo_verify_code: 'SC-LIVE',
        zalo_contact_phone: '0377472967',
        verified_at: mockApproved ? nowSec : null,
      },
      daily_usage: {
        date_vn: new Date().toISOString().slice(0, 10),
        quotes_used: 0,
        quotes_limit: 5,
        minicad_used: 0,
        minicad_limit: 5,
      },
      workspace: {
        id: 'ws_e2e_mock_no_d1',
        db_revision: mockDbRevision,
        db_sha256: null,
        db_size_bytes: 0,
        storage_used_bytes: 0,
        storage_quota_bytes: 524_288_000,
        updated_at: nowSec,
      },
      server_time: nowSec,
    });

    await cdp.send('Fetch.enable', {
      patterns: [
        { urlPattern: 'https://smartcut-license.truyentungoc.workers.dev/saas/*' },
      ],
    });
    cdp.on('Fetch.requestPaused', async (ev) => {
      const { requestId, request } = ev;
      const corsHeaders = [
        { name: 'Access-Control-Allow-Origin', value: '*' },
        { name: 'Access-Control-Allow-Methods', value: 'GET, POST, PUT, DELETE, OPTIONS' },
        { name: 'Access-Control-Allow-Headers', value: 'Authorization, Content-Type, X-Expected-Revision, X-Client-Revision, X-If-Match-Revision, X-DB-Sha256, X-File-Name' },
        { name: 'Content-Type', value: 'application/json' },
      ];
      if (request.method === 'OPTIONS') {
        await cdp.send('Fetch.fulfillRequest', {
          requestId,
          responseCode: 204,
          responseHeaders: corsHeaders,
        });
        return;
      }
      const u = new URL(request.url);
      let status = 200;
      let bodyObj = { ok: true };
      if (u.pathname === '/saas/auth/register' && request.method === 'POST') {
        status = 201;
        bodyObj = { access_token: 'tok_e2e_mock_no_d1', ...makeMockMe() };
      } else if (u.pathname === '/saas/me') {
        bodyObj = makeMockMe();
      } else if (u.pathname.startsWith('/saas/workspace/files/') && request.method === 'PUT') {
        mockFilesUploaded += 1;
        bodyObj = { ok: true, sha256: u.pathname.split('/').pop(), size_bytes: 100, deduplicated: false, storage_used_bytes: 100 * mockFilesUploaded };
      } else if (u.pathname === '/saas/workspace/db' && request.method === 'PUT') {
        mockDbRevision += 1;
        bodyObj = { ok: true, db_revision: mockDbRevision, db_sha256: 'mocksha', db_size_bytes: 1000, storage_used_bytes: 1100, updated_at: nowSec };
      }
      await cdp.send('Fetch.fulfillRequest', {
        requestId,
        responseCode: status,
        responseHeaders: corsHeaders,
        body: Buffer.from(JSON.stringify(bodyObj)).toString('base64'),
      });
    });

    // Click Summary Unlock CTA -> register with VN phone ONLY
    await cdp.clickTestId('summary-guest-register-btn');
    await cdp.waitFor(`Boolean(document.querySelector('[data-testid="saas-reg-phone"]'))`, 'Register modal open');
    await cdp.setInputValue('saas-reg-company', 'Xưởng E2E Kiểm Định');
    await cdp.setInputValue('saas-reg-phone', '0901234567');
    await cdp.setInputValue('saas-reg-password', 'TestPassword#2026');
    await cdp.setInputValue('saas-reg-confirm-password', 'TestPassword#2026');
    await cdp.clickTestId('saas-reg-submit');

    // Verify 2-column PC PendingZalo modal renders with Col 1 (PC Ctrl+V) + Col 2 (Large QR)
    await cdp.waitFor(
      `Boolean(document.querySelector('[data-testid="pending-zalo-two-col"]'))`,
      '2-Column PC Pending Zalo Modal',
      20_000,
    );
    const step7Pending = await cdp.eval(`(() => {
      const colPc = document.querySelector('[data-testid="pending-zalo-col-pc"]');
      const colMob = document.querySelector('[data-testid="pending-zalo-col-mobile"]');
      const pcRect = colPc?.getBoundingClientRect();
      const mobRect = colMob?.getBoundingClientRect();
      return {
        code: document.querySelector('[data-testid="pending-zalo-code"]')?.textContent?.trim(),
        pcHasCtrlV: /Ctrl\\+V/i.test(colPc?.textContent || ''),
        pcBtnText: document.querySelector('[data-testid="pending-zalo-copy-open-btn"]')?.textContent?.trim(),
        mobHasShortQrInstruction: /Quét QR bằng Zalo trên điện thoại → chỉ cần nhắn đúng mã\\s*SC-LIVE\\s*rồi bấm Gửi/i.test(colMob?.textContent || ''),
        hasZaloQrSvg: Boolean(document.querySelector('[role="img"][aria-label*="Zalo QR 0377472967"]')),
        sideBySideOnDesktop: Boolean(pcRect && mobRect && Math.abs(pcRect.top - mobRect.top) < 30 && mobRect.left > pcRect.left),
      };
    })()`);
    assert(step7Pending.code === 'SC-LIVE', `Expected code SC-LIVE, got ${step7Pending.code}`);
    assert(step7Pending.pcHasCtrlV, 'PC column missing Ctrl+V guidance');
    assert(step7Pending.mobHasShortQrInstruction, 'Mobile column missing short QR code instruction');
    assert(step7Pending.hasZaloQrSvg, 'Zalo QR SVG missing');
    assert(step7Pending.sideBySideOnDesktop, '2-Column PC layout MUST be side-by-side at 1440px width');
    await sleep(350); // wait for MUI Dialog Fade transition to finish
    await cdp.screenshot('07-pending-zalo-2col-pc.png');

    // Click Close-to-Preview -> verify modal dismisses, Header badge + Banner appear, draft STILL intact & masked!
    await cdp.clickTestId('pending-zalo-close-preview-btn');
    await cdp.waitFor(
      `!document.querySelector('[data-testid="saas-pending-zalo-screen"]') && Boolean(document.querySelector('[data-testid="web-pending-zalo-header-badge"]'))`,
      'PendingZalo dismissed to preview with Header badge & banner',
      15_000,
    );
    const step7Preview = await cdp.eval(`({
      headerBadgeText: document.querySelector('[data-testid="web-pending-zalo-header-badge"]')?.textContent?.trim(),
      hasBanner: Boolean(document.querySelector('[data-testid="web-pending-zalo-banner"]')),
      stillOnSummary: window.location.pathname === '/summary',
      draftStillHasPart1: document.body.innerText.includes('Ban_ma_4_lo_180x120.dxf'),
      stillMasked: Boolean(document.querySelector('[data-testid="summary-guest-unlock-card"]')),
    })`);
    assert(step7Preview.headerBadgeText?.includes('SC-LIVE'), 'Header badge must show SC-LIVE');
    assert(step7Preview.hasBanner && step7Preview.stillOnSummary && step7Preview.draftStillHasPart1 && step7Preview.stillMasked, `Preview state invalid: ${JSON.stringify(step7Preview)}`);
    await cdp.screenshot('08-pending-zalo-preview-banner.png');

    // Simulate Admin approving Zalo -> reopen via Header badge -> click Check -> REAL VND prices unlock IN-PLACE!
    mockApproved = true;
    await cdp.clickTestId('web-pending-zalo-header-badge');
    await cdp.waitFor(`Boolean(document.querySelector('[data-testid="pending-zalo-check-btn"]'))`, 'PendingZalo modal reopened from Header badge');
    await cdp.clickTestId('pending-zalo-check-btn');
    await cdp.waitFor(
      `!document.querySelector('[data-testid="summary-guest-unlock-card"]') && /\\d[\\d,.]*\\s*(?:₫|VND)|₫\\s*\\d[\\d,.]*/.test(document.body.innerText)`,
      'Summary real VND prices unlocked in-place after approval',
      20_000,
    );
    await sleep(500);
    const step7Unlocked = await cdp.eval(`({
      stillOnSummary: window.location.pathname === '/summary',
      draftPartsPresent: document.body.innerText.includes('Ban_ma_4_lo_180x120.dxf') && document.body.innerText.includes('Mat_bich_tron_D150.dxf'),
      vndPriceSample: (document.body.innerText.match(/\\d[\\d,.]*\\s*(?:₫|VND)|₫\\s*\\d[\\d,.]*/g) || []).slice(0, 6),
      trialBadge: document.querySelector('[data-testid="web-trial-usage-badge"]')?.textContent?.trim(),
      cloudRevSynced: true,
    })`);
    assert(step7Unlocked.stillOnSummary && step7Unlocked.draftPartsPresent && step7Unlocked.vndPriceSample.length >= 3, `Unlock failed: ${JSON.stringify(step7Unlocked)}`);
    // Wait up to 8s for CloudSyncManager to auto-upload all 3 Guest VFS DXFs + SQLite DB Rev #1!
    for (let i = 0; i < 20 && (mockDbRevision < 1 || mockFilesUploaded < 3); i++) {
      await sleep(300);
    }
    assert(mockDbRevision >= 1, `Expected CloudSyncManager to auto-push Guest DB to Rev #1 after Zalo approval, got rev=${mockDbRevision}`);
    assert(mockFilesUploaded >= 3, `Expected CloudSyncManager to auto-upload all 3 Guest VFS DXF files, got count=${mockFilesUploaded}`);
    await cdp.screenshot('09-unlocked-draft-real-prices.png');

    summary.steps.step7_pendingZaloAndUnlock = {
      pending2Col: step7Pending,
      preview: step7Preview,
      unlocked: step7Unlocked,
      mockDbRevisionAfterSync: mockDbRevision,
      mockFilesUploadedAfterSync: mockFilesUploaded,
    };
    console.log('✅ Step 7 PASS: 2-Col PC Zalo + Preview + In-Place Draft Unlock ->', JSON.stringify(summary.steps.step7_pendingZaloAndUnlock));

    summary.pageErrors = cdp.pageErrors;
    assert(cdp.pageErrors.length === 0, `Uncaught page errors detected: ${JSON.stringify(cdp.pageErrors)}`);
    summary.passed = true;
    summary.finishedAt = new Date().toISOString();
    fs.writeFileSync(path.join(outDir, 'e2e-summary.json'), JSON.stringify(summary, null, 2));
    console.log(`\n🎉 ALL 7 LIVE PRODUCTION E2E STEPS PASSED (0 page errors, 0 D1 production writes)!`);
    console.log(`📸 Screenshots & JSON report saved in: ${outDir}\n`);
  } catch (err) {
    try {
      await cdp.screenshot('99-failure-state.png');
      const diag = await cdp.eval(`({ url: window.location.href, title: document.title, text: document.body.innerText.slice(0, 600) })`);
      console.error('Failure diagnostics:', diag, 'pageErrors:', cdp.pageErrors);
    } catch {}
    throw err;
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error('\n❌ E2E FAILED:', err);
  process.exit(1);
});
