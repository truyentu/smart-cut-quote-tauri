#!/usr/bin/env node
/**
 * 5-Viewport Real-Browser Headless Edge E2E Verification for SmartCut Mobile Companion
 *
 * Runs against local preview of the REAL obfuscated Web build (`VITE_ALLOW_LOCALHOST_PREVIEW=1 npm run build:web`)
 * with ZERO Cloudflare Turnstile bypasses and ZERO Cloudflare D1 production writes!
 *
 * Viewports verified:
 *   - 360x740  (Narrow Android mobile)
 *   - 390x844  (iPhone 14/15 mobile)
 *   - 430x932  (Large iPhone/Android mobile)
 *   - 768x900  (Tablet portrait)
 *   - 1440x900 (Desktop PC regression check)
 */

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(scriptDir, '..');
const repoRoot = path.resolve(appRoot, '..');
const outDir = path.resolve(repoRoot, 'debug_output', 'mobile-responsive-e2e');
fs.mkdirSync(outDir, { recursive: true });

const BASE_URL = (process.env.SMARTCUT_PREVIEW_URL || 'http://127.0.0.1:4173').replace(/\/$/, '');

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

  async waitFor(predicateExpr, label, timeoutMs = 45_000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      try {
        const val = await this.eval(predicateExpr);
        if (val) return val;
      } catch {
        // Ignore transient navigation reset
      }
      await sleep(250);
    }
    throw new Error(`Timed out waiting for: ${label}`);
  }

  async setViewport(width, height, mobile) {
    await this.send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: mobile ? 2 : 1,
      mobile,
    });
    await this.eval(`window.dispatchEvent(new Event('resize')); true`);
    await sleep(350);
  }

  async navigateRoute(route) {
    const url = `${BASE_URL}${route}`;
    await this.send('Page.navigate', { url });
    await this.waitFor(
      `document.readyState === 'complete' && Boolean(document.querySelector('[data-testid="mobile-header-toolbar"], [data-testid="desktop-sidebar"], [data-testid="tablet-sidebar-rail"], [data-testid="minicad-mobile-redirect"], canvas'))`,
      `app shell ready on ${route}`,
    );
    await sleep(450);
  }

  async checkOverflow(label) {
    const metrics = await this.eval(`(() => {
      const docEl = document.documentElement;
      const body = document.body;
      const vw = window.innerWidth;
      const sw = Math.max(docEl.scrollWidth, body ? body.scrollWidth : 0);
      return { vw, sw, overflowPx: Math.max(0, sw - vw) };
    })()`);
    assert(
      metrics.overflowPx <= 1,
      `Horizontal overflow on ${label}: scrollWidth=${metrics.sw} > innerWidth=${metrics.vw} (+${metrics.overflowPx}px)`,
    );
    return metrics;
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

  async screenshot(filename) {
    const { data } = await this.send('Page.captureScreenshot', { format: 'png' });
    const target = path.join(outDir, filename);
    fs.writeFileSync(target, Buffer.from(data, 'base64'));
    return target;
  }

  async dropBinaryFile(selector, fileName, base64Data, mimeType = 'application/step') {
    const ok = await this.eval(`(() => {
      const target = document.querySelector(${JSON.stringify(selector)});
      if (!target) return false;
      const bin = atob(${JSON.stringify(base64Data)});
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const file = new File([bytes], ${JSON.stringify(fileName)}, { type: ${JSON.stringify(mimeType)} });
      const dt = new DataTransfer();
      dt.items.add(file);
      target.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt }));
      target.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
      return true;
    })()`);
    assert(ok, `Could not drop ${fileName} onto ${selector}`);
  }
}

async function main() {
  const browserPath = findBrowserExecutable();
  const port = await getFreePort();
  const userDataDir = path.join(
    process.env.TEMP || 'C:\\Temp',
    `sc-mobile-e2e-${Date.now()}`,
  );

  const browserProc = spawn(
    browserPath,
    [
      '--headless=new',
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--no-sandbox',
      '--window-size=1440,900',
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${userDataDir}`,
      'about:blank',
    ],
    { stdio: 'ignore' },
  );

  const report = {
    baseUrl: BASE_URL,
    startedAt: new Date().toISOString(),
    viewports: {},
    mobileGuestFlow: {},
    pageErrors: [],
    passed: false,
  };

  try {
    let wsUrl = null;
    for (let i = 0; i < 50; i++) {
      await sleep(200);
      try {
        const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
        const page = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
        if (page) {
          wsUrl = page.webSocketDebuggerUrl;
          break;
        }
      } catch {}
    }
    assert(wsUrl, 'Failed to connect to Headless Edge CDP');

    const ws = new WebSocket(wsUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve);
      ws.addEventListener('error', reject);
    });

    const cdp = new CdpSession(ws);
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Fetch.enable', {
      patterns: [{ urlPattern: '*smartcut-license*saas*', requestStage: 'Request' }],
    });

    // Intercept ALL SaaS network calls locally -> ZERO production D1/R2 writes!
    let mockAccountStatus = 'pending_zalo';
    let mockQuotesUsed = 0;

    cdp.on('Fetch.requestPaused', async (params) => {
      const url = params.request.url;
      const respondJson = async (status, obj) => {
        const body = Buffer.from(JSON.stringify(obj), 'utf8').toString('base64');
        await cdp.send('Fetch.fulfillRequest', {
          requestId: params.requestId,
          responseCode: status,
          responseHeaders: [
            { name: 'Content-Type', value: 'application/json' },
            { name: 'Access-Control-Allow-Origin', value: '*' },
            { name: 'Access-Control-Allow-Headers', value: 'Authorization, Content-Type' },
            { name: 'Access-Control-Allow-Methods', value: 'GET, POST, PUT, OPTIONS' },
          ],
          body,
        });
      };

      if (params.request.method === 'OPTIONS') {
        await cdp.send('Fetch.fulfillRequest', {
          requestId: params.requestId,
          responseCode: 204,
          responseHeaders: [
            { name: 'Access-Control-Allow-Origin', value: '*' },
            { name: 'Access-Control-Allow-Headers', value: 'Authorization, Content-Type' },
            { name: 'Access-Control-Allow-Methods', value: 'GET, POST, PUT, OPTIONS' },
          ],
          body: '',
        });
        return;
      }

      const nowSec = Math.floor(Date.now() / 1000);
      const isActive = mockAccountStatus === 'active';
      const mockMe = {
        user: {
          id: 'usr-mobile-e2e',
          email: null,
          company_name: 'Xưởng Mobile Test',
          phone: '0912345678',
          phone_e164: '+84912345678',
          phone_display: '0912345678',
          lead_status: isActive ? 'trial_active' : 'pending_zalo',
        },
        license: {
          key: 'SCQ-MOB-MOCK',
          plan: isActive ? 'trial_30d' : 'trial_pending',
          status: isActive ? 'Active' : 'PendingZalo',
          issued_at: nowSec,
          expires_at: isActive ? nowSec + 30 * 86400 : nowSec,
          days_left: isActive ? 30 : 0,
          revoked: false,
        },
        verification: {
          status: isActive ? 'verified' : 'pending_zalo',
          zalo_verify_code: 'SC-MOB1',
          zalo_contact_phone: '0377472967',
          verified_at: isActive ? nowSec : null,
        },
        daily_usage: {
          date_vn: new Date().toISOString().slice(0, 10),
          quotes_used: mockQuotesUsed,
          quotes_limit: 5,
          minicad_used: 0,
          minicad_limit: 5,
        },
        workspace: {
          id: 'ws-mobile-e2e',
          db_revision: 0,
          db_sha256: null,
          db_size_bytes: 0,
          storage_used_bytes: 0,
          storage_quota_bytes: 524_288_000,
          updated_at: nowSec,
        },
        server_time: nowSec,
      };

      if (url.includes('/saas/auth/register')) {
        await respondJson(201, {
          access_token: 'mock-mobile-e2e-token',
          ...mockMe,
        });
        return;
      }

      if (url.includes('/saas/me')) {
        await respondJson(200, mockMe);
        return;
      }

      if (url.includes('/saas/usage/consume')) {
        mockQuotesUsed += 1;
        await respondJson(200, {
          allowed: true,
          daily_usage: {
            date_vn: new Date().toISOString().slice(0, 10),
            quotes_used: mockQuotesUsed,
            quotes_limit: 5,
            minicad_used: 0,
            minicad_limit: 5,
          },
        });
        return;
      }

      if (url.includes('/saas/workspace')) {
        await respondJson(200, {
          ok: true,
          db_revision: 1,
          files: [],
          workspace: mockMe.workspace,
        });
        return;
      }

      await cdp.send('Fetch.continueRequest', { requestId: params.requestId });
    });

    // =========================================================================
    // PHASE 1: 5-Viewport Zero-Overflow & Shell Matrix
    // =========================================================================
    const VIEWPORTS = [
      { name: '360x740', width: 360, height: 740, mobile: true, kind: 'mobile' },
      { name: '390x844', width: 390, height: 844, mobile: true, kind: 'mobile' },
      { name: '430x932', width: 430, height: 932, mobile: true, kind: 'mobile' },
      { name: '768x900', width: 768, height: 900, mobile: false, kind: 'tablet' },
      { name: '1440x900', width: 1440, height: 900, mobile: false, kind: 'desktop' },
    ];

    const ROUTES = ['/', '/upload', '/reports', '/settings', '/cad'];

    for (const vp of VIEWPORTS) {
      console.log(`\n=== Viewport ${vp.name} (${vp.kind}) ===`);
      await cdp.setViewport(vp.width, vp.height, vp.mobile);
      report.viewports[vp.name] = {};

      for (const route of ROUTES) {
        await cdp.navigateRoute(route);
        if (route === '/settings') {
          await cdp.waitFor(`Boolean(document.querySelector('[data-testid="settings-tabs"]'))`, 'settings tabs');
          await sleep(300);
        }
        const ov = await cdp.checkOverflow(`${vp.name} ${route}`);

        // Verify shell markers per breakpoint
        const markers = await cdp.eval(`({
          mobileHeader: Boolean(document.querySelector('[data-testid="mobile-header-toolbar"]')),
          bottomNav: Boolean(document.querySelector('[data-testid="mobile-bottom-nav"]')),
          mobileStepper: Boolean(document.querySelector('[data-testid="mobile-stepper"]')),
          tabletRail: Boolean(document.querySelector('[data-testid="tablet-sidebar-rail"]')),
          desktopRail: Boolean(document.querySelector('[data-testid="desktop-sidebar"]')),
          miniCadRedirect: Boolean(document.querySelector('[data-testid="minicad-mobile-redirect"]')),
          stepUploadBtn: Boolean(document.querySelector('[data-testid="upload-step-3d-btn"]')),
        })`);

        if (vp.kind === 'mobile') {
          if (route !== '/cad') {
            assert(markers.mobileHeader, `${vp.name} ${route} missing mobile-header-toolbar`);
          }
          assert(!markers.desktopRail, `${vp.name} ${route} must hide desktop sidebar`);
          if (route === '/upload') {
            assert(markers.mobileStepper, `${vp.name} /upload missing mobile-stepper`);
            assert(!markers.bottomNav, `${vp.name} /upload must hide bottom-nav`);
            assert(!markers.stepUploadBtn, `${vp.name} /upload must hide 3D .STEP button on <768px mobile`);
          } else if (route !== '/cad') {
            assert(markers.bottomNav, `${vp.name} ${route} missing mobile-bottom-nav`);
          }
          if (route === '/cad') {
            assert(markers.miniCadRedirect, `${vp.name} /cad must show minicad-mobile-redirect`);
          }
        } else if (vp.kind === 'tablet') {
          if (route !== '/cad') {
            assert(markers.tabletRail, `${vp.name} ${route} missing tablet-sidebar-rail`);
            assert(!markers.bottomNav, `${vp.name} ${route} must not render mobile-bottom-nav`);
          }
          if (route === '/upload') {
            assert(markers.stepUploadBtn, `${vp.name} /upload missing upload-step-3d-btn on >=768px tablet`);
          }
        } else if (vp.kind === 'desktop') {
          if (route !== '/cad') {
            assert(markers.desktopRail, `${vp.name} ${route} missing desktop-sidebar`);
            assert(!markers.mobileHeader, `${vp.name} ${route} must not render mobile-header-toolbar`);
            assert(!markers.bottomNav, `${vp.name} ${route} must not render mobile-bottom-nav`);
          }
          if (route === '/upload') {
            assert(markers.stepUploadBtn, `${vp.name} /upload missing upload-step-3d-btn on >=768px desktop`);
          }
        }

        report.viewports[vp.name][route] = { overflowPx: ov.overflowPx, markers };
        console.log(`  PASS ${vp.name} ${route}: overflow=${ov.overflowPx}px`);
      }

      if (vp.name === '768x900') {
        await cdp.navigateRoute('/');
        await cdp.screenshot('09-tablet-768.png');
      }
      if (vp.name === '1440x900') {
        await cdp.navigateRoute('/');
        await cdp.screenshot('10-desktop-1440.png');
      }
    }

    // =========================================================================
    // PHASE 1B: Milestone 3 Guest 3D .STEP Assembly Inspector (768x900 & 1440x900)
    //   Real Lazy `stepUnfold.worker` WASM + Three.js Split-View + Locked DXF + 0 DOM Leak
    // =========================================================================
    console.log('\n=== Phase 1B: Milestone 3 Guest 3D .STEP Inspector (768x900 & 1440x900) ===');
    const stepFixturePath = path.resolve(
      repoRoot,
      'step-unfold-engine',
      'tests',
      'fixtures',
      'assembly_multilevel_lr.step',
    );
    const stepBase64 = fs.readFileSync(stepFixturePath).toString('base64');

    // 1B-1: Tablet 768x900 Guest STEP Unfold -> Split-View 3D + 2D -> 0px overflow
    await cdp.setViewport(768, 900, false);
    await cdp.navigateRoute('/upload');
    await cdp.waitFor(
      `Boolean(document.querySelector('[data-testid="upload-drop-container"]'))`,
      '768 upload-drop-container',
    );
    await cdp.dropBinaryFile(
      '[data-testid="upload-drop-container"]',
      'assembly_multilevel_lr.step',
      stepBase64,
    );
    await cdp.waitFor(
      `Boolean(document.querySelector('[data-testid="step-assembly-inspector-modal"]')) && Boolean(document.querySelector('[data-testid="step-3d-glb-viewer"]')) && Boolean(document.querySelector('[data-testid="step-2d-flat-viewer"]')) && Boolean(document.querySelector('[data-testid="step-inspector-push-quote-btn"]:not([disabled])'))`,
      '768 Tablet StepAssemblyInspectorModal unfolded via real STEP WASM Worker',
      60_000,
    );
    await sleep(450);
    await cdp.checkOverflow('768 Tablet StepAssemblyInspectorModal');
    const tabletStepGeometry = await cdp.eval(`(() => {
      const bom = document.querySelector('[data-testid="step-bom-tree-panel"]');
      const v3d = document.querySelector('[data-testid="step-3d-glb-viewer"]');
      const v2d = document.querySelector('[data-testid="step-2d-flat-viewer"]');
      const cfg = document.querySelector('[data-testid="step-config-panel"]');
      const bomRect = bom ? bom.getBoundingClientRect() : null;
      const v3dRect = v3d ? v3d.getBoundingClientRect() : null;
      const v2dRect = v2d ? v2d.getBoundingClientRect() : null;
      const cfgRect = cfg ? cfg.getBoundingClientRect() : null;
      return {
        bomHeight: bomRect ? Math.round(bomRect.height) : 0,
        sideBySideViewers: Boolean(v3dRect && v2dRect && Math.abs(v3dRect.top - v2dRect.top) < 10),
        noBomOverlap: Boolean(bomRect && v3dRect && bomRect.bottom <= v3dRect.top),
        noConfigOverlap: Boolean(v2dRect && cfgRect && v2dRect.bottom <= cfgRect.top),
      };
    })()`);
    assert(
      tabletStepGeometry.bomHeight >= 180 &&
        tabletStepGeometry.sideBySideViewers &&
        tabletStepGeometry.noBomOverlap &&
        tabletStepGeometry.noConfigOverlap,
      `768 Tablet StepAssemblyInspectorModal vertical layout overlap/crush: ${JSON.stringify(tabletStepGeometry)}`,
    );
    await cdp.screenshot('13-tablet-step-inspector-768.png');
    await cdp.clickTestId('step-inspector-cancel-btn');
    await cdp.waitFor(
      `!document.querySelector('[data-testid="step-assembly-inspector-modal"]')`,
      '768 StepAssemblyInspectorModal closed cleanly',
    );
    console.log('  PASS Tablet 768x900 Guest 3D .STEP Inspector: real WASM Worker + 3D/2D Split-View, 0px overflow');

    // 1B-2: Desktop 1440x900 Guest STEP Unfold -> BOM L/R badges -> Locked DXF -> Push to Quote -> 0 DOM Price Leak
    await cdp.setViewport(1440, 900, false);
    await cdp.navigateRoute('/upload');
    await cdp.waitFor(
      `Boolean(document.querySelector('[data-testid="upload-drop-container"]'))`,
      '1440 upload-drop-container',
    );
    await cdp.dropBinaryFile(
      '[data-testid="upload-drop-container"]',
      'assembly_multilevel_lr.step',
      stepBase64,
    );
    await cdp.waitFor(
      `Boolean(document.querySelector('[data-testid="step-assembly-inspector-modal"]')) && Boolean(document.querySelector('[data-testid="step-inspector-push-quote-btn"]:not([disabled])'))`,
      '1440 Desktop StepAssemblyInspectorModal unfolded via real STEP WASM Worker',
      60_000,
    );
    await sleep(450);
    await cdp.checkOverflow('1440 Desktop StepAssemblyInspectorModal');
    const stepModalCheck = await cdp.eval(`(() => {
      const modal = document.querySelector('[data-testid="step-assembly-inspector-modal"]');
      const text = modal ? (modal.innerText || '') : '';
      return {
        has3dViewer: Boolean(document.querySelector('[data-testid="step-3d-glb-viewer"]')),
        has2dViewer: Boolean(document.querySelector('[data-testid="step-2d-flat-viewer"]')),
        hasLeftBadge: Boolean(document.querySelector('[data-testid="step-chirality-badge-left"]')),
        hasRightBadge: Boolean(document.querySelector('[data-testid="step-chirality-badge-right"]')),
        hasPriceLeak: /\\d{1,3}(?:,\\d{3})+\\s*(?:VND|₫)/i.test(text),
      };
    })()`);
    assert(
      stepModalCheck.has3dViewer &&
        stepModalCheck.has2dViewer &&
        stepModalCheck.hasLeftBadge &&
        stepModalCheck.hasRightBadge &&
        !stepModalCheck.hasPriceLeak,
      `1440 StepAssemblyInspectorModal check failed: ${JSON.stringify(stepModalCheck)}`,
    );

    // Stress-test Three.js WebGL context reuse across 24 rapid BOM switches + highlight toggles -> 0 WebGL context loss!
    const webglStress = await cdp.eval(`(async () => {
      const rows = Array.from(document.querySelectorAll('[data-testid^="step-bom-item-"]'));
      const hlSwitch = document.querySelector('[data-testid="step-3d-glb-viewer"] input[type="checkbox"]');
      for (let i = 0; i < 24; i++) {
        rows[i % rows.length]?.click();
        if (i % 4 === 0 && hlSwitch) hlSwitch.click();
        await new Promise((r) => setTimeout(r, 15));
      }
      rows[0]?.click();
      await new Promise((r) => setTimeout(r, 120));
      const canvases = document.querySelectorAll('[data-testid="step-3d-glb-viewer"] canvas');
      return {
        bomRowCount: rows.length,
        activeCanvasCount: canvases.length,
        fallbackShown: Boolean(document.querySelector('[data-testid="step-3d-svg-fallback"]')),
      };
    })()`);
    assert(
      webglStress.activeCanvasCount === 1 && !webglStress.fallbackShown,
      `WebGL context stress check failed after 24 switches: ${JSON.stringify(webglStress)}`,
    );

    await cdp.screenshot('14-desktop-step-inspector-1440.png');

    // Click locked .DXF download button AND locked .ZIP export button in Guest mode -> both open SaasAuthGate instead of downloading!
    await cdp.clickTestId('step-inspector-export-dxf-btn');
    await cdp.waitFor(
      `Boolean(document.querySelector('[data-testid="saas-reg-phone"]'))`,
      'Guest locked STEP DXF export opened SaasAuthGate',
    );
    await cdp.eval(`(() => {
      const dialogs = Array.from(document.querySelectorAll('[role="dialog"]'));
      const topDialog = dialogs[dialogs.length - 1];
      const closeBtn = Array.from(topDialog?.querySelectorAll('button') || []).find((b) =>
        /đóng|close|hủy|cancel|để sau/i.test((b.textContent || '') + ' ' + (b.getAttribute('aria-label') || '')),
      );
      if (closeBtn) closeBtn.click();
      else {
        const backdrop = document.querySelectorAll('.MuiBackdrop-root');
        backdrop[backdrop.length - 1]?.click();
      }
      return true;
    })()`);
    await cdp.waitFor(
      `!document.querySelector('[data-testid="saas-reg-phone"]')`,
      'SaasAuthGate closed back to StepAssemblyInspectorModal',
    );

    await cdp.clickTestId('step-inspector-export-zip-btn');
    await cdp.waitFor(
      `Boolean(document.querySelector('[data-testid="saas-reg-phone"]'))`,
      'Guest locked STEP ZIP export opened SaasAuthGate',
    );
    await cdp.eval(`(() => {
      const dialogs = Array.from(document.querySelectorAll('[role="dialog"]'));
      const topDialog = dialogs[dialogs.length - 1];
      const closeBtn = Array.from(topDialog?.querySelectorAll('button') || []).find((b) =>
        /đóng|close|hủy|cancel|để sau/i.test((b.textContent || '') + ' ' + (b.getAttribute('aria-label') || '')),
      );
      if (closeBtn) closeBtn.click();
      else {
        const backdrop = document.querySelectorAll('.MuiBackdrop-root');
        backdrop[backdrop.length - 1]?.click();
      }
      return true;
    })()`);
    await cdp.waitFor(
      `!document.querySelector('[data-testid="saas-reg-phone"]')`,
      'SaasAuthGate closed after STEP ZIP lock check',
    );

    // Push unfolded 3D sheet-metal parts into Quote -> navigates to /library with 0px overflow & 0 DOM price leaks!
    await cdp.clickTestId('step-inspector-push-quote-btn');
    await cdp.waitFor(
      `window.location.pathname === '/library'`,
      'Navigated to /library after pushing STEP parts to quote',
    );
    await sleep(450);
    await cdp.checkOverflow('1440 Desktop PartLibrary with STEP 3D parts');
    const stepLibraryLeak = await cdp.eval(`(() => {
      const text = document.body.innerText || '';
      return /\\d{1,3}(?:,\\d{3})+\\s*(?:VND|₫)/i.test(text);
    })()`);
    assert(!stepLibraryLeak, '1440 Guest PartLibrary with STEP parts leaked VND price in DOM');

    // Verify Guest lock on PartLibrary "Xuất ZIP các file DXF" AND per-part single ".DXF" buttons (1440x900 PC + 768x900 Tablet)!
    await cdp.clickTestId('partlibrary-export-zip-btn');
    await cdp.waitFor(
      `Boolean(document.querySelector('[data-testid="saas-reg-phone"]'))`,
      'Guest locked PartLibrary DXF ZIP export opened SaasAuthGate',
    );
    await cdp.eval(`(() => {
      const dialogs = Array.from(document.querySelectorAll('[role="dialog"]'));
      const topDialog = dialogs[dialogs.length - 1];
      const closeBtn = Array.from(topDialog?.querySelectorAll('button') || []).find((b) =>
        /đóng|close|hủy|cancel|để sau/i.test((b.textContent || '') + ' ' + (b.getAttribute('aria-label') || '')),
      );
      if (closeBtn) closeBtn.click();
      return true;
    })()`);
    await cdp.waitFor(
      `!document.querySelector('[data-testid="saas-reg-phone"]')`,
      'SaasAuthGate closed on PartLibrary after ZIP check',
    );

    const clickedSinglePcDxf = await cdp.eval(`(() => {
      const btn = document.querySelector('[data-part-export-dxf="true"]');
      if (!btn) return false;
      btn.scrollIntoView({ block: 'center', inline: 'center' });
      btn.click();
      return true;
    })()`);
    assert(clickedSinglePcDxf, 'Missing per-part single DXF export button on 1440x900 PartLibrary');
    await cdp.waitFor(
      `Boolean(document.querySelector('[data-testid="saas-reg-phone"]'))`,
      'Guest locked PartLibrary single DXF export opened SaasAuthGate',
    );
    await cdp.eval(`(() => {
      const dialogs = Array.from(document.querySelectorAll('[role="dialog"]'));
      const topDialog = dialogs[dialogs.length - 1];
      const closeBtn = Array.from(topDialog?.querySelectorAll('button') || []).find((b) =>
        /đóng|close|hủy|cancel|để sau/i.test((b.textContent || '') + ' ' + (b.getAttribute('aria-label') || '')),
      );
      if (closeBtn) closeBtn.click();
      return true;
    })()`);
    await cdp.waitFor(
      `!document.querySelector('[data-testid="saas-reg-phone"]')`,
      'SaasAuthGate closed on PartLibrary after single DXF check',
    );

    // Also verify 768x900 Tablet PartLibrary with STEP parts + ZIP & single DXF controls has 0px overflow & Guest lock
    await cdp.setViewport(768, 900, false);
    await cdp.waitFor(
      `Boolean(document.querySelector('[data-testid="partlibrary-tablet-view"]')) && Boolean(document.querySelector('[data-testid="partlibrary-tablet-export-dxf-btn-0"]'))`,
      '768 Tablet PartLibrary with STEP parts & single DXF button',
    );
    await cdp.checkOverflow('768 Tablet PartLibrary with STEP 3D parts');
    await cdp.clickTestId('partlibrary-tablet-export-dxf-btn-0');
    await cdp.waitFor(
      `Boolean(document.querySelector('[data-testid="saas-reg-phone"]'))`,
      '768 Tablet Guest locked single DXF export opened SaasAuthGate',
    );
    await cdp.eval(`(() => {
      const dialogs = Array.from(document.querySelectorAll('[role="dialog"]'));
      const topDialog = dialogs[dialogs.length - 1];
      const closeBtn = Array.from(topDialog?.querySelectorAll('button') || []).find((b) =>
        /đóng|close|hủy|cancel|để sau/i.test((b.textContent || '') + ' ' + (b.getAttribute('aria-label') || '')),
      );
      if (closeBtn) closeBtn.click();
      return true;
    })()`);
    await cdp.waitFor(
      `!document.querySelector('[data-testid="saas-reg-phone"]')`,
      'SaasAuthGate closed on 768 Tablet PartLibrary',
    );
    report.stepGuestFlow = stepModalCheck;
    console.log('  PASS Desktop 1440x900 & Tablet 768x900 Guest 3D .STEP Flow: L/R badges, locked single DXF & batch ZIP -> AuthGate in both Modal & PartLibrary, 0 price leaks, 0px overflow');

    // =========================================================================
    // PHASE 2: Full Mobile Guest Quote Flow on 390x844 (Real WASM + Anti-DOM-Leak + 1-Col Zalo)
    // =========================================================================
    console.log('\n=== Phase 2: Full Mobile Guest Flow (390x844) ===');
    await cdp.setViewport(390, 844, true);
    await cdp.navigateRoute('/');
    await cdp.waitFor(`Boolean(document.querySelector('[data-testid="dashboard-mobile-view"]'))`, 'dashboard-mobile-view');
    await cdp.checkOverflow('390 Dashboard');
    await cdp.screenshot('01-mobile-dashboard-390.png');

    // Step 1: Load 3 real sample parts from Dashboard
    await cdp.clickTestId('dashboard-load-sample-parts-btn');
    await cdp.waitFor(
      `Boolean(document.querySelector('[data-testid="upload-mobile-file-cards"]'))`,
      'upload-mobile-file-cards after loading 3 samples',
    );
    await cdp.checkOverflow('390 Upload with 3 samples');
    await cdp.screenshot('02-mobile-upload-390.png');

    // Verify Client Quick Picker Bottom Sheet on Upload
    await cdp.clickTestId('client-quick-picker-trigger');
    await cdp.waitFor(`Boolean(document.querySelector('[data-testid="client-quick-picker-sheet"]'))`, 'client-quick-picker-sheet');
    await cdp.checkOverflow('390 Client Quick Picker');
    await cdp.eval(`document.querySelector('[data-testid="client-quick-picker-sheet"] button[aria-label="Close"]')?.click(); true`);
    await sleep(300);

    // Step 2: Go to PartLibrary Mobile Cards -> Material Bottom Sheet -> Calculate & Real WASM Nesting
    await cdp.clickTestId('upload-mobile-next-btn');
    await cdp.waitFor(`Boolean(document.querySelector('[data-testid="partlibrary-mobile-cards"]'))`, 'partlibrary-mobile-cards');
    await cdp.checkOverflow('390 PartLibrary');

    // Open & close Material Bottom Sheet
    await cdp.clickTestId('partlibrary-mobile-mat-btn-0');
    await cdp.waitFor(`Boolean(document.querySelector('[data-testid="partlibrary-material-sheet"]'))`, 'partlibrary-material-sheet');
    await cdp.clickTestId('partlibrary-material-sheet-apply-btn');
    await sleep(300);

    // Run real WASM Nesting & Pricing!
    await cdp.clickTestId('partlibrary-mobile-calc-btn');
    await cdp.waitFor(
      `Boolean(document.querySelector('[data-testid="partlibrary-mobile-next-nesting-btn"]'))`,
      'partlibrary real WASM calculation finished',
      60_000,
    );
    await cdp.checkOverflow('390 PartLibrary post-calc');

    // Anti-DOM-Leak check on PartLibrary
    const libLeakCheck = await cdp.eval(`(() => {
      const text = document.body.innerText || '';
      const hasPriceLeak = /\\d{1,3}(?:,\\d{3})+\\s*(?:VND|₫)/i.test(text);
      const maskedCards = document.querySelectorAll('[data-testid="partlibrary-masked-total-cost"]').length;
      const maskedGrand = Boolean(document.querySelector('[data-testid="partlibrary-masked-grand-fab"]'));
      return { hasPriceLeak, maskedCards, maskedGrand };
    })()`);
    assert(!libLeakCheck.hasPriceLeak, `PartLibrary leaked real price in DOM: ${JSON.stringify(libLeakCheck)}`);
    assert(libLeakCheck.maskedCards >= 3, `Expected >=3 masked part cards, got ${libLeakCheck.maskedCards}`);
    assert(libLeakCheck.maskedGrand, 'Missing partlibrary-masked-grand-fab');
    await cdp.screenshot('03-mobile-partlibrary-390.png');
    console.log('  PASS PartLibrary Mobile Cards: real WASM calculated, 0 price leaks, 0px overflow');

    // Step 3: Nesting Mobile View + Preset Switch & Re-nest check
    await cdp.clickTestId('partlibrary-mobile-next-nesting-btn');
    await cdp.waitFor(`Boolean(document.querySelector('[data-testid="nesting-mobile-view"]'))`, 'nesting-mobile-view');
    await cdp.waitFor(`Boolean(document.querySelector('[data-testid="nesting-mobile-view"] svg'))`, 'nesting SVG rendered');
    await cdp.checkOverflow('390 Nesting');
    const nestCheck = await cdp.eval(`({
      hasPresets: Boolean(document.querySelector('[data-testid="nesting-mobile-sheet-presets"]')),
      hasKpi: Boolean(document.querySelector('[data-testid="nesting-mobile-kpi-strip"]')),
      hasMaskedMat: Boolean(document.querySelector('[data-testid="nesting-masked-material-cost"]')),
      hasRunBtn: Boolean(document.querySelector('[data-testid="nesting-mobile-run-btn"]')),
      hasPriceLeak: /\\d{1,3}(?:,\\d{3})+\\s*(?:VND|₫)/i.test(document.body.innerText || ''),
    })`);
    assert(nestCheck.hasPresets && nestCheck.hasKpi && nestCheck.hasMaskedMat && nestCheck.hasRunBtn, `Nesting check failed: ${JSON.stringify(nestCheck)}`);
    assert(!nestCheck.hasPriceLeak, 'Nesting leaked real VND price in DOM');

    // Switch sheet preset to 1500x3000 and re-nest -> confirm Re-nest button stays visible & 0px overflow
    await cdp.eval(`(() => {
      const btns = Array.from(document.querySelectorAll('[data-testid="nesting-mobile-sheet-presets"] button'));
      const b = btns.find((el) => (el.textContent || '').includes('1500×3000'));
      if (b) b.click();
      return Boolean(b);
    })()`);
    await sleep(200);
    await cdp.clickTestId('nesting-mobile-run-btn');
    await cdp.waitFor(
      `Boolean(document.querySelector('[data-testid="nesting-mobile-view"] svg')) && Boolean(document.querySelector('[data-testid="nesting-mobile-next-btn"]')) && !document.querySelector('[data-testid="nesting-mobile-run-btn"]')?.disabled`,
      'nesting re-nest completed with Re-nest button still accessible',
      60_000,
    );
    await cdp.checkOverflow('390 Nesting post re-nest');
    await sleep(350);
    await cdp.screenshot('04-mobile-nesting-390.png');
    console.log('  PASS Nesting Mobile: SVG + 3-KPI + 1500x3000 re-nest + Re-nest preserved + masked material cost, 0px overflow');

    // Step 4: Summary Mobile View -> Anti-DOM-Leak -> Zero "::" -> Open Auth Modal -> Mock Register -> 1-Col Mobile Pending Zalo!
    await cdp.clickTestId('nesting-mobile-next-btn');
    await cdp.waitFor(`Boolean(document.querySelector('[data-testid="summary-mobile-view"]'))`, 'summary-mobile-view');
    await sleep(350);
    await cdp.checkOverflow('390 Summary');
    const sumCheck = await cdp.eval(`({
      hasUnlockCard: Boolean(document.querySelector('[data-testid="summary-guest-unlock-card"]')),
      hasEditCostBtn: Boolean(document.querySelector('[data-testid="summary-edit-cost-btn"]')),
      hasVietQrImg: Boolean(document.querySelector('img[alt*="VietQR"]')),
      hasDoubleColon: (document.body.innerText || '').includes('::'),
      hasPriceLeak: /\\d{1,3}(?:,\\d{3})+\\s*(?:VND|₫)/i.test(document.body.innerText || ''),
    })`);
    assert(sumCheck.hasUnlockCard, 'Missing summary-guest-unlock-card');
    assert(!sumCheck.hasEditCostBtn, 'summary-edit-cost-btn should be hidden on <768px mobile');
    assert(!sumCheck.hasVietQrImg, 'VietQR must be hidden in Guest mode');
    assert(!sumCheck.hasDoubleColon, 'Summary contains "::" double-colon typo');
    assert(!sumCheck.hasPriceLeak, 'Summary leaked real VND price in DOM');
    await cdp.screenshot('05-mobile-summary-390.png');
    console.log('  PASS Summary Mobile: 0 price leaks, 0 VietQR, 0 double-colons, sticky Copy Zalo & Share PDF locked');

    // Click locked Share PDF button -> opens fullScreen Auth Modal
    await cdp.clickTestId('summary-save-pdf-btn');
    await cdp.waitFor(`Boolean(document.querySelector('[data-testid="saas-reg-phone"]'))`, 'fullScreen SaasAuthGate register tab');
    await sleep(400);
    await cdp.checkOverflow('390 SaasAuthGate');
    await cdp.screenshot('06-mobile-auth-390.png');

    // Register via mocked CDP -> verify 1-column Mobile Pending Zalo modal (NO QR!)
    await cdp.setInputValue('saas-reg-company', 'Xưởng Mobile Test');
    await cdp.setInputValue('saas-reg-phone', '0912345678');
    await cdp.setInputValue('saas-reg-password', 'TestPass123!');
    await cdp.setInputValue('saas-reg-confirm-password', 'TestPass123!');
    await cdp.clickTestId('saas-reg-submit');
    await cdp.waitFor(
      `Boolean(document.querySelector('[data-testid="pending-zalo-mobile-single-col"]'))`,
      '1-column mobile pending Zalo screen',
    );
    await sleep(400);
    await cdp.checkOverflow('390 Pending Zalo 1-col');
    const zaloCheck = await cdp.eval(`({
      singleCol: Boolean(document.querySelector('[data-testid="pending-zalo-mobile-single-col"]')),
      twoCol: Boolean(document.querySelector('[data-testid="pending-zalo-two-col"]')),
      codeText: document.querySelector('[data-testid="pending-zalo-code"]')?.textContent || '',
    })`);
    assert(zaloCheck.singleCol && !zaloCheck.twoCol, `Expected 1-col Pending Zalo without QR, got ${JSON.stringify(zaloCheck)}`);
    assert(zaloCheck.codeText.includes('SC-MOB1'), `Expected SC-MOB1, got ${zaloCheck.codeText}`);
    await cdp.screenshot('07-mobile-pending-zalo-390.png');
    console.log('  PASS Mobile Pending Zalo: 1-column (no QR), SC-MOB1 visible, 0px overflow');

    // Step 5: Simulate Zalo approval via mocked CDP -> verify IN-PLACE Unlocked Mobile Summary (prices, Deposit/VietQR, 0 double colons)!
    mockAccountStatus = 'active';
    await cdp.clickTestId('pending-zalo-check-btn');
    await cdp.waitFor(
      `!document.querySelector('[data-testid="pending-zalo-mobile-single-col"]') && Boolean(document.querySelector('[data-testid="summary-mobile-deposit-vietqr"]'))`,
      'in-place unlocked mobile Summary after Zalo verification',
      20_000,
    );
    await sleep(400);
    await cdp.checkOverflow('390 Unlocked Summary');
    const unlockedSumCheck = await cdp.eval(`(() => {
      const toast = document.querySelector('[data-testid="web-guest-unlocked-toast"]');
      const snackbar = document.querySelector('[data-testid="web-guest-unlocked-snackbar"]');
      const pdfBtn = document.querySelector('[data-testid="summary-save-pdf-btn"]');
      const zaloBtn = document.querySelector('[data-testid="summary-copy-zalo-btn"]');
      const header = document.querySelector('[data-testid="mobile-header-toolbar"]');
      const toastRect = toast ? toast.getBoundingClientRect() : null;
      const pdfRect = pdfBtn ? pdfBtn.getBoundingClientRect() : null;
      const zaloRect = zaloBtn ? zaloBtn.getBoundingClientRect() : null;
      const headerRect = header ? header.getBoundingClientRect() : null;
      const hitPdf = pdfRect ? document.elementFromPoint(pdfRect.left + pdfRect.width / 2, pdfRect.top + pdfRect.height / 2) : null;
      const hitZalo = zaloRect ? document.elementFromPoint(zaloRect.left + zaloRect.width / 2, zaloRect.top + zaloRect.height / 2) : null;
      return {
        hasDepositVietQr: Boolean(document.querySelector('[data-testid="summary-mobile-deposit-vietqr"]')),
        hasGuestCard: Boolean(document.querySelector('[data-testid="summary-guest-unlock-card"]')),
        hasDoubleColon: (document.body.innerText || '').includes('::'),
        hasRealPrice: /\\d{1,3}(?:,\\d{3})+\\s*(?:VND|₫)/i.test(document.body.innerText || ''),
        hasToast: Boolean(toast),
        toastAtTop: Boolean(snackbar && snackbar.className.includes('MuiSnackbar-anchorOriginTopCenter')),
        toastClearsHeader: Boolean(!toastRect || !headerRect || toastRect.top >= headerRect.bottom - 1),
        toastClearsBottomBar: Boolean(!toastRect || !pdfRect || toastRect.bottom < pdfRect.top - 8),
        pdfBtnClickable: Boolean(pdfBtn && hitPdf && (pdfBtn === hitPdf || pdfBtn.contains(hitPdf))),
        zaloBtnClickable: Boolean(zaloBtn && hitZalo && (zaloBtn === hitZalo || zaloBtn.contains(hitZalo))),
      };
    })()`);
    assert(unlockedSumCheck.hasDepositVietQr && !unlockedSumCheck.hasGuestCard, `Unlocked Summary check failed: ${JSON.stringify(unlockedSumCheck)}`);
    assert(!unlockedSumCheck.hasDoubleColon, 'Unlocked Summary contains "::" double-colon typo');
    assert(unlockedSumCheck.hasRealPrice, 'Unlocked Summary should display real VND pricing');
    assert(unlockedSumCheck.toastAtTop && unlockedSumCheck.toastClearsHeader && unlockedSumCheck.toastClearsBottomBar, `Unlock toast positioning check failed: ${JSON.stringify(unlockedSumCheck)}`);
    assert(unlockedSumCheck.pdfBtnClickable && unlockedSumCheck.zaloBtnClickable, `Sticky Bottom Action Bar obstructed by toast: ${JSON.stringify(unlockedSumCheck)}`);
    await cdp.screenshot('11-mobile-summary-unlocked-390.png');
    console.log('  PASS Unlocked Mobile Summary: real prices visible in-place, top toast clears header & sticky bottom bar unobstructed, 0px overflow');

    // Step 5b: Tablet 768x900 PartLibrary -> verify BOTH EditCostPanel and DxfRepairDialog (including sidebar toggle, rotation 900x768 & real Save!)
    await cdp.setViewport(768, 900, false);
    await cdp.eval(`(() => {
      window.history.pushState({}, '', '/library');
      window.dispatchEvent(new PopStateEvent('popstate'));
      return true;
    })()`);
    await cdp.waitFor(
      `Boolean(document.querySelector('[data-testid="partlibrary-tablet-view"]')) && Boolean(document.querySelector('[data-testid="partlibrary-tablet-dxf-repair-btn-0"]'))`,
      'tablet PartLibrary view with DxfRepair button',
    );
    await cdp.checkOverflow('768 Tablet PartLibrary');

    // Open EditCostPanel on Tablet 768x900 -> verify 0px overflow & close cleanly
    await cdp.clickTestId('partlibrary-edit-cost-btn');
    await cdp.waitFor(`Boolean(document.querySelector('[data-testid="edit-cost-dialog"]'))`, 'Tablet EditCostPanel opened');
    await sleep(300);
    await cdp.checkOverflow('768 Tablet EditCostPanel');
    await cdp.eval(`(() => {
      const dialog = document.querySelector('[data-testid="edit-cost-dialog"]');
      const buttons = Array.from(dialog?.querySelectorAll('button') || []);
      const closeBtn = buttons.find((b) => /hủy|cancel|close|đóng/i.test(b.textContent || ''));
      if (closeBtn) closeBtn.click();
      return Boolean(closeBtn);
    })()`);
    await cdp.waitFor(`!document.querySelector('[data-testid="edit-cost-dialog"]')`, 'Tablet EditCostPanel closed cleanly');

    // Open DxfRepairDialog on Tablet 768x900 -> toggle sidebar -> rotate to 900x768 & back -> real Save!
    await cdp.clickTestId('partlibrary-tablet-dxf-repair-btn-0');
    await cdp.waitFor(`Boolean(document.querySelector('[data-testid="dxf-repair-save-btn"]'))`, 'Tablet DxfRepairDialog opened');
    await sleep(350);
    await cdp.checkOverflow('768 Tablet DxfRepairDialog');
    await cdp.clickTestId('dxf-repair-sidebar-toggle');
    await sleep(250);
    await cdp.checkOverflow('768 Tablet DxfRepairDialog sidebar open');
    await cdp.setViewport(900, 768, false);
    await cdp.checkOverflow('900x768 Landscape Tablet DxfRepairDialog');
    await cdp.setViewport(768, 900, false);
    await cdp.checkOverflow('768x900 Rotated-back Tablet DxfRepairDialog');
    await cdp.clickTestId('dxf-repair-save-btn');
    await cdp.waitFor(`!document.querySelector('[data-testid="dxf-repair-dialog"]')`, 'Tablet DxfRepairDialog saved & closed cleanly');
    console.log('  PASS Tablet 768x900 PartLibrary: EditCostPanel + DxfRepairDialog (sidebar toggle, 900x768 rotation & real Save) all 0px overflow');

    // Step 6: Check QuickPart 2-Step Wizard UNOBSTRUCTED on narrow 360x740 Android!
    await cdp.setViewport(360, 740, true);
    await cdp.navigateRoute('/upload');
    await cdp.clickTestId('upload-mobile-quickpart-btn');
    await cdp.waitFor(`Boolean(document.querySelector('[data-testid="quickpart-mobile-step1"]'))`, 'QuickPart Step 1');
    await sleep(350);
    await cdp.checkOverflow('360 QuickPart Step 1');
    await cdp.clickTestId('quickpart-template-card-flange');
    await cdp.waitFor(`Boolean(document.querySelector('[data-testid="quickpart-mobile-step2"]'))`, 'QuickPart Step 2');
    await sleep(350);
    await cdp.checkOverflow('360 QuickPart Step 2');
    const qpVisible = await cdp.eval(`!document.querySelector('[data-testid="pending-zalo-mobile-single-col"]') && Boolean(document.querySelector('[data-testid="quickpart-mobile-pinned-preview"]'))`);
    assert(qpVisible, 'QuickPart Step 2 must be completely unobstructed on 360x740');
    await cdp.screenshot('08-mobile-quickpart-360.png');
    console.log('  PASS QuickPart 2-Step Wizard on 360x740: unobstructed Step 1 -> Step 2 pinned SVG, 0px overflow');

    // Step 7: Settings Mobile on 360x740 -> Material Quick Price Sheet + PricingTab Volume Discount Tier (0px overflow!)
    await cdp.navigateRoute('/settings');
    await cdp.waitFor(`Boolean(document.querySelector('[data-testid="settings-materials-mobile-cards"]'))`, 'settings-materials-mobile-cards');
    await cdp.eval(`document.querySelector('[data-testid^="settings-material-quick-edit-"]')?.click(); true`);
    await cdp.waitFor(`Boolean(document.querySelector('[data-testid="settings-material-quick-sheet"]'))`, 'settings-material-quick-sheet');
    await sleep(350);
    await cdp.checkOverflow('360 Settings Material Quick Price Sheet');
    await cdp.screenshot('12-mobile-settings-360.png');
    await cdp.clickTestId('settings-material-quick-save-btn');
    await cdp.waitFor(`!document.querySelector('[data-testid="settings-material-quick-sheet"]')`, 'settings quick sheet closed after save');
    await cdp.waitFor(`Boolean(document.querySelector('[data-testid="settings-material-success-snackbar"]'))`, 'settings success snackbar visible');
    const settingsToastCheck = await cdp.eval(`(() => {
      const snack = document.querySelector('[data-testid="settings-material-success-snackbar"]');
      const header = document.querySelector('[data-testid="mobile-header-toolbar"]');
      const nav = document.querySelector('[data-testid="mobile-bottom-nav"]');
      const navTab = document.querySelector('[data-testid="mobile-nav-dashboard"]');
      const sRect = snack ? snack.getBoundingClientRect() : null;
      const hRect = header ? header.getBoundingClientRect() : null;
      const nRect = nav ? nav.getBoundingClientRect() : null;
      const tabRect = navTab ? navTab.getBoundingClientRect() : null;
      const hitTab = tabRect ? document.elementFromPoint(tabRect.left + tabRect.width / 2, tabRect.top + tabRect.height / 2) : null;
      return {
        isTopCenter: Boolean(snack && snack.className.includes('MuiSnackbar-anchorOriginTopCenter')),
        clearsHeader: Boolean(sRect && hRect && sRect.top >= hRect.bottom - 1),
        clearsBottomNav: Boolean(sRect && nRect && sRect.bottom < nRect.top - 8),
        bottomNavClickable: Boolean(navTab && hitTab && (navTab === hitTab || navTab.contains(hitTab))),
      };
    })()`);
    assert(
      settingsToastCheck.isTopCenter &&
        settingsToastCheck.clearsHeader &&
        settingsToastCheck.clearsBottomNav &&
        settingsToastCheck.bottomNavClickable,
      `Settings mobile toast obstructed Header or Bottom Nav: ${JSON.stringify(settingsToastCheck)}`,
    );

    // Switch to PricingTab (index 3) and add a Volume Discount Tier -> verify 0px overflow on 360px
    await cdp.eval(`(() => {
      const tabs = document.querySelectorAll('[data-testid="settings-tabs"] [role="tab"]');
      if (tabs[3]) tabs[3].click();
      return Boolean(tabs[3]);
    })()`);
    await cdp.waitFor(`Boolean(document.querySelector('[data-testid="pricing-add-discount-tier-btn"]'))`, 'pricing-add-discount-tier-btn');
    await cdp.clickTestId('pricing-add-discount-tier-btn');
    await cdp.waitFor(`Boolean(document.querySelector('[data-testid="pricing-discount-tiers-mobile"]'))`, 'pricing-discount-tiers-mobile');
    await cdp.checkOverflow('360 PricingTab with discount tier');

    // Expand BendingConfigSection 18 shop rules on 360x740, 768x900, and 1440x900 -> verify 0px overflow!
    await cdp.clickTestId('bending-toggle-shop-rules-btn');
    await cdp.waitFor(`Boolean(document.querySelector('[data-testid="bending-shop-rules-mobile"]'))`, 'bending-shop-rules-mobile');
    await sleep(250);
    await cdp.checkOverflow('360 PricingTab with BendingConfigSection 18 shop rules');
    await cdp.setViewport(768, 900, false);
    await cdp.waitFor(`Boolean(document.querySelector('[data-testid="bending-shop-rules-table"]'))`, '768 bending-shop-rules-table');
    await cdp.checkOverflow('768 PricingTab with BendingConfigSection table');
    await cdp.setViewport(1440, 900, false);
    await cdp.checkOverflow('1440 PricingTab with BendingConfigSection table');
    await cdp.navigateRoute('/library');
    await sleep(300);
    await cdp.checkOverflow('1440 PC PartLibrary with Chấn column');
    console.log('  PASS Settings & BendingConfigSection (360/768/1440) + PC PartLibrary Chấn column: all 0px overflow');

    // Verify 0 JS runtime exceptions across the ENTIRE 5-viewport session!
    report.mobileGuestFlow = { libLeakCheck, nestCheck, sumCheck, zaloCheck, unlockedSumCheck };
    report.pageErrors = cdp.pageErrors;
    assert(cdp.pageErrors.length === 0, `Page runtime errors detected: ${cdp.pageErrors.join(' | ')}`);

    report.passed = true;
    report.finishedAt = new Date().toISOString();
    fs.writeFileSync(path.join(outDir, 'report.json'), JSON.stringify(report, null, 2));
    console.log('\nALL 5-VIEWPORT REAL-BROWSER MOBILE RESPONSIVE E2E CHECKS PASSED 100%!');
  } finally {
    try {
      browserProc.kill();
    } catch {}
  }
}

main().catch((err) => {
  console.error('\nMOBILE E2E FAILED:', err);
  process.exit(1);
});
