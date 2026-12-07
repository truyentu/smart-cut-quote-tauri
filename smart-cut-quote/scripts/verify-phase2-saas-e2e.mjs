#!/usr/bin/env node
/**
 * Real End-to-End Verification for Phase 2 SmartCut Web SaaS:
 * 1. Local Cloudflare Worker (`wrangler dev` + D1 0001..0004 + KV RATELIMIT + Ed25519 JWT)
 * 2. Production Web SaaS Bundle (`npm run build:web` + `vite preview`)
 * 3. Browser Session #1 (Fresh Edge profile): Register Workshop -> Upload real .DWG + .DXF ->
 *    WASM DWG decode + WASM Sparrow Nesting -> Save Quote & Export PDF -> Wait for Cloud Sync (`synced`)
 * 4. Browser Session #2 (Separate clean Edge profile): Sign In -> Pull gzipped SQLite + VFS CAD blobs ->
 *    Verify Quote Q00001, Workshop Name, Nesting & CAD drawings restored 100% intact.
 */

import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(scriptDir, '..');
const repoRoot = path.resolve(appRoot, '..');
const licenseServerDir = path.resolve(repoRoot, 'license-server');
const outDir = path.resolve(repoRoot, 'debug_output', 'phase2-web-saas-e2e');
const wranglerPersistDir = path.join(outDir, `wrangler-state-${Date.now()}`);
const profile1Dir = path.join(outDir, `edge-profile-1-${Date.now()}`);
const profile2Dir = path.join(outDir, `edge-profile-2-${Date.now()}`);

const WORKER_PORT = 8799;
const WEB_PORT = 4188;
const TEST_PRIV_KEY = 'MC4CAQAwBQYDK2VwBCIEIJ1hsZ3v/VpguoRK9JLsLMREScVpezJpGXA7rAMcrn9g';
const TEST_ADMIN_SECRET = 'e2e-phase2-admin-secret';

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

async function waitForHttpOk(url, timeoutMs = 45_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // Wait and retry
    }
    await sleep(400);
  }
  throw new Error(`Timed out waiting for ${url}`);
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

  async waitFor(predicateExpr, label, timeoutMs = 45_000) {
    const start = Date.now();
    let lastVal = null;
    while (Date.now() - start < timeoutMs) {
      lastVal = await this.eval(predicateExpr);
      if (lastVal) return lastVal;
      await sleep(300);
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
  while (Date.now() - start < 20_000) {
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
    proc.kill();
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

async function main() {
  fs.mkdirSync(outDir, { recursive: true });
  const browserExe = findBrowserExecutable();
  const npxCmd = process.platform === 'win32' ? 'npx.cmd' : 'npx';
  const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';

  let workerProc = null;
  let previewProc = null;
  let browser1 = null;
  let browser2 = null;

  try {
    console.log('1) Applying Cloudflare D1 migrations (0001..0004) to isolated local state...');
    execFileSync(
      npxCmd,
      [
        'wrangler',
        'd1',
        'migrations',
        'apply',
        'DB',
        '--local',
        '--persist-to',
        wranglerPersistDir,
      ],
      { cwd: licenseServerDir, stdio: 'inherit', shell: process.platform === 'win32' },
    );

    console.log(`2) Starting local license-server Worker on http://127.0.0.1:${WORKER_PORT}...`);
    workerProc = spawn(
      npxCmd,
      [
        'wrangler',
        'dev',
        '--local',
        '--ip',
        '127.0.0.1',
        '--port',
        String(WORKER_PORT),
        '--persist-to',
        wranglerPersistDir,
        '--var',
        `ED25519_PRIVATE_KEY:${TEST_PRIV_KEY}`,
        '--var',
        `ADMIN_SECRET:${TEST_ADMIN_SECRET}`,
      ],
      {
        cwd: licenseServerDir,
        stdio: ['ignore', 'pipe', 'pipe'],
        shell: process.platform === 'win32',
      },
    );
    await waitForHttpOk(`http://127.0.0.1:${WORKER_PORT}/health`, 45_000);
    console.log('   Worker /health is UP!');

    if (!process.argv.includes('--skip-build')) {
      console.log('3) Building production SmartCut Web SaaS bundle (`npm run build:web`)...');
      execFileSync(npmCmd, ['run', 'build:web'], {
        cwd: appRoot,
        stdio: 'inherit',
        shell: process.platform === 'win32',
        env: {
          ...process.env,
          VITE_PLATFORM: 'web',
          VITE_SAAS_API_URL: `http://127.0.0.1:${WORKER_PORT}`,
        },
      });
    } else {
      console.log('3) Reusing fresh `dist/` Web SaaS bundle (--skip-build)...');
    }

    console.log(`4) Starting Vite preview server on http://localhost:${WEB_PORT}...`);
    previewProc = spawn(
      npxCmd,
      ['vite', 'preview', '--host', 'localhost', '--port', String(WEB_PORT), '--strictPort'],
      {
        cwd: appRoot,
        stdio: ['ignore', 'pipe', 'pipe'],
        shell: process.platform === 'win32',
      },
    );
    await waitForHttpOk(`http://localhost:${WEB_PORT}/`, 25_000);

    // Load real .DWG and .DXF fixtures into base64 for browser DragEvent drop
    const dwgPath = path.resolve(repoRoot, 'dwg_test', 'khuon9.DWG');
    const dxfPath = path.resolve(repoRoot, 'test-rectangle.dxf');
    const dwgB64 = fs.readFileSync(dwgPath).toString('base64');
    const dxfB64 = fs.readFileSync(dxfPath).toString('base64');

    const testEmail = `e2e-${Date.now()}@smartcut-workshop.vn`;
    const testPassword = 'SmartCutE2E#2026';
    const testCompany = 'Xưởng Cơ Khí Laser E2E Minh Phát';

    // =========================================================================
    // BROWSER SESSION #1: Register -> Upload .DWG + .DXF -> Nesting -> Save Quote
    // =========================================================================
    console.log('5) Launching Browser Session #1 (Fresh Profile #1)...');
    browser1 = await launchIsolatedBrowser(
      browserExe,
      9231,
      profile1Dir,
      `http://localhost:${WEB_PORT}/`,
    );
    const cdp1 = browser1.cdp;

    // Ensure Vietnamese UI for consistent assertions & screenshots
    await cdp1.waitFor(
      `Boolean(document.querySelector('[data-testid="saas-auth-gate"]'))`,
      'SaasAuthGate mounted in Session 1',
    );
    await cdp1.eval(`
      localStorage.setItem('app-language', 'vi');
      location.reload();
    `);
    await cdp1.waitFor(
      `Boolean(document.querySelector('[data-testid="saas-auth-gate"]'))`,
      'SaasAuthGate reloaded in Vietnamese',
    );
    await cdp1.screenshot(path.join(outDir, '01-session1-auth-gate.png'));

    console.log('6) Registering new workshop account & verifying unified trial_30d license...');
    await cdp1.eval(`
      document.querySelector('[data-testid="saas-tab-register"]').click();
    `);
    await cdp1.waitFor(
      `Boolean(document.querySelector('[data-testid="saas-reg-company"]'))`,
      'Register form visible',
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
      setNativeValue(document.querySelector('[data-testid="saas-reg-phone"]'), '0988777666');
      setNativeValue(document.querySelector('[data-testid="saas-reg-password"]'), ${JSON.stringify(testPassword)});
      setNativeValue(document.querySelector('[data-testid="saas-reg-confirm-password"]'), ${JSON.stringify(testPassword)});
      document.querySelector('[data-testid="saas-reg-submit"]').click();
    `);

    await cdp1.waitFor(
      `Boolean(document.querySelector('[data-testid="dashboard-new-quote-btn"]'))`,
      'Workspace Dashboard mounted after registration',
    );

    // Verify unified license row in Worker /admin/licenses
    const adminLicRes = await fetch(`http://127.0.0.1:${WORKER_PORT}/admin/licenses`, {
      headers: { 'x-admin-secret': TEST_ADMIN_SECRET },
    });
    const adminLicJson = await adminLicRes.json();
    const matchedLic = adminLicJson.items.find((i) => i.customer_email === testEmail);
    if (!matchedLic || matchedLic.plan !== 'trial_30d') {
      throw new Error(`Expected trial_30d license in /admin/licenses, got: ${JSON.stringify(matchedLic)}`);
    }
    console.log(`   Verified unified license in /admin/licenses: ${matchedLic.key} (${matchedLic.plan})`);

    // Start New Quote -> Create/Select Client -> Navigate to /upload
    console.log('7) Creating client & dropping real AutoCAD .DWG + .DXF onto /upload...');
    await cdp1.eval(`document.querySelector('[data-testid="dashboard-new-quote-btn"]').click()`);
    await cdp1.waitFor(
      `Boolean(document.querySelector('[role="dialog"] input'))`,
      'NewQuoteDialog open',
    );

    // Open Autocomplete options & select CASH SALES (seeded by migration 001) or create client
    await cdp1.eval(`
      const input = document.querySelector('[role="dialog"] input');
      input.focus();
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    `);
    await cdp1.waitFor(
      `document.querySelectorAll('[role="listbox"] [role="option"]').length > 0`,
      'Client options listed',
    );
    await cdp1.eval(`
      document.querySelectorAll('[role="listbox"] [role="option"]')[0].click();
    `);
    await sleep(300);
    await cdp1.eval(`
      const btns = Array.from(document.querySelectorAll('[role="dialog"] button'));
      const nextBtn = btns.find((b) => /tiếp theo|next/i.test(b.textContent || ''));
      if (!nextBtn) throw new Error('Next button not found in NewQuoteDialog');
      nextBtn.click();
    `);

    await cdp1.waitFor(
      `location.pathname === '/upload' && Array.from(document.querySelectorAll('button')).some((b) => /tải file dxf|upload dxf/i.test(b.textContent || ''))`,
      'Navigated to /upload and Upload DXF button mounted',
    );

    // Click the real "Tải file DXF" button -> attach real khuon9.DWG + test-rectangle.dxf via CDP DOM.setFileInputFiles!
    await cdp1.eval(`
      const uploadBtn = Array.from(document.querySelectorAll('button')).find((b) => /tải file dxf|upload dxf/i.test(b.textContent || ''));
      if (!uploadBtn) throw new Error('Upload DXF button not found on /upload');
      uploadBtn.click();
    `);

    await cdp1.waitFor(
      `Boolean(document.querySelector('[data-testid="web-dialog-file-input"]'))`,
      'Hidden <input type="file"> mounted by WebDialogService',
    );

    const docRoot = await cdp1.send('DOM.getDocument', { depth: 1 });
    const fileInputQuery = await cdp1.send('DOM.querySelector', {
      nodeId: docRoot.root.nodeId,
      selector: '[data-testid="web-dialog-file-input"]',
    });
    if (!fileInputQuery.nodeId) {
      throw new Error('CDP DOM.querySelector could not locate [data-testid="web-dialog-file-input"]');
    }
    await cdp1.send('DOM.setFileInputFiles', {
      nodeId: fileInputQuery.nodeId,
      files: [dwgPath, dxfPath],
    });

    // Wait for WASM .DWG conversion + DXF part splitter to finish adding parts!
    await cdp1.waitFor(
      `document.body.innerText.includes('khuon9') && document.body.innerText.includes('test-rectangle')`,
      'Both khuon9.DWG and test-rectangle.dxf converted & listed on /upload',
      60_000,
    );
    await sleep(800);
    await cdp1.screenshot(path.join(outDir, '02-session1-upload-dwg-dxf.png'));

    // Navigate to /library -> Bulk Apply Material -> Run WASM Sparrow Nesting & Costing!
    console.log('8) Navigating to /library, applying material & running WASM Sparrow Nesting...');
    await cdp1.eval(`
      const navItems = Array.from(document.querySelectorAll('[role="button"], button'));
      const libBtn = navItems.find((el) => /thư viện|tiếp tục|library/i.test(el.textContent || ''));
      libBtn.click();
    `);
    await cdp1.waitFor(`location.pathname === '/library'`, 'Navigated to /library');

    // Wait for materials to finish loading on /library
    await cdp1.waitFor(
      `Array.from(document.querySelectorAll('button')).some((b) => /gán vật liệu|apply material/i.test(b.textContent || ''))`,
      'PartLibrary bulk material bar ready',
    );

    // Pick options in bulk material comboboxes until "Gán vật liệu" becomes enabled
    for (let step = 0; step < 4; step++) {
      const readyToApply = await cdp1.eval(`
        (() => {
          const btn = Array.from(document.querySelectorAll('button')).find((b) => /gán vật liệu|apply material/i.test(b.textContent || ''));
          return Boolean(btn && !btn.disabled);
        })()
      `);
      if (readyToApply) break;

      await cdp1.eval(`
        (() => {
          const bulkBtn = Array.from(document.querySelectorAll('button')).find((b) => /gán vật liệu|apply material/i.test(b.textContent || ''));
          const bar = bulkBtn.parentElement;
          const combos = Array.from(bar.querySelectorAll('[role="combobox"]')).filter((c) => c.getAttribute('aria-disabled') !== 'true');
          const emptyCombo = combos.find((c) => !(c.textContent || '').replace(/\\u200B/g, '').trim()) || combos[combos.length - 1];
          if (emptyCombo) {
            emptyCombo.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
          }
        })()
      `);
      await sleep(350);
      await cdp1.eval(`
        (() => {
          const opts = Array.from(document.querySelectorAll('[role="listbox"] [role="option"]'));
          const validOpt = opts.find((o) => (o.textContent || '').trim().length > 0);
          if (validOpt) validOpt.click();
        })()
      `);
      await sleep(350);
    }

    await cdp1.eval(`
      const applyBtn = Array.from(document.querySelectorAll('button')).find((b) => /gán vật liệu|apply material/i.test(b.textContent || ''));
      if (!applyBtn || applyBtn.disabled) throw new Error('Bulk Apply Material button still disabled');
      applyBtn.click();
    `);
    await sleep(500);

    // Click "Tính báo giá" (Run Nesting & Calculate Cost)
    await cdp1.eval(`
      const runBtn = Array.from(document.querySelectorAll('button')).find((b) => /tính báo giá|run nesting|calculate/i.test(b.textContent || '') && !b.disabled);
      if (!runBtn) throw new Error('Run Nesting button not found on /library');
      runBtn.click();
    `);

    await cdp1.waitFor(
      `Array.from(document.querySelectorAll('button')).some((b) => /xem bố trí cắt|view nesting/i.test(b.textContent || ''))`,
      'WASM Sparrow Nesting completed on /library',
      60_000,
    );

    await cdp1.eval(`
      const viewBtn = Array.from(document.querySelectorAll('button')).find((b) => /xem bố trí cắt|view nesting/i.test(b.textContent || ''));
      viewBtn.click();
    `);
    await cdp1.waitFor(`location.pathname === '/nesting'`, 'Navigated to /nesting');
    await sleep(600);
    await cdp1.screenshot(path.join(outDir, '03-session1-wasm-nesting.png'));

    // Navigate to /summary -> Click "Lưu & Xuất PDF"
    console.log('9) Saving Quote Q00001 on /summary & waiting for CloudSyncManager push...');
    await cdp1.eval(`
      const saveHeaderBtn = document.querySelector('button[title*="Lưu"], button[title*="Save"]');
      if (saveHeaderBtn) saveHeaderBtn.click();
    `);
    await cdp1.waitFor(`location.pathname === '/summary'`, 'Navigated to /summary');
    await cdp1.waitFor(
      `Array.from(document.querySelectorAll('button')).some((b) => /lưu & xuất pdf|save/i.test(b.textContent || ''))`,
      'Summary page Save & Export PDF button ready',
    );

    await cdp1.eval(`
      const savePdfBtn = Array.from(document.querySelectorAll('button')).find((b) => /lưu & xuất pdf/i.test(b.textContent || ''));
      if (!savePdfBtn) throw new Error('Save & Export PDF button not found');
      savePdfBtn.click();
    `);

    await cdp1.waitFor(
      `Array.from(document.querySelectorAll('button')).some((b) => /cập nhật & xuất pdf/i.test(b.textContent || ''))`,
      'Quote Q00001 persisted to SQLite WASM',
      30_000,
    );
    // Wait for CloudSyncManager 2000ms debounce + PUT /saas/workspace/files/:sha256 + PUT /saas/workspace/db!
    await cdp1.waitFor(
      `(() => {
        const badge = document.querySelector('[data-testid="cloud-sync-badge"]');
        const sessionRaw = localStorage.getItem('smartcut_saas_session_v1');
        const session = sessionRaw ? JSON.parse(sessionRaw) : null;
        return badge?.getAttribute('data-sync-status') === 'synced' && session?.me?.workspace?.db_revision >= 2;
      })()`,
      'CloudSyncManager completed gzip DB + CAD VFS upload (revision >= 2)',
      30_000,
    );
    await cdp1.screenshot(path.join(outDir, '04-session1-summary-saved.png'));

    const session1SummaryText = await cdp1.eval(`document.body.innerText`);
    const quoteNoMatch = session1SummaryText.match(/Q\d{5}/);
    const savedQuoteNo = quoteNoMatch ? quoteNoMatch[0] : 'Q00001';
    console.log(`   Session #1 saved & synced quote ${savedQuoteNo} to Cloudflare Worker!`);

    if (cdp1.pageErrors.length > 0) {
      throw new Error(`Uncaught page errors in Session #1: ${cdp1.pageErrors.join(' | ')}`);
    }

    // Close Browser Session #1 completely!
    cdp1.close();
    killTree(browser1.proc);
    browser1 = null;

    // =========================================================================
    // BROWSER SESSION #2: Brand-New Isolated Browser Profile -> Login -> Restore!
    // =========================================================================
    console.log('10) Launching Browser Session #2 (100% clean isolated profile)...');
    browser2 = await launchIsolatedBrowser(
      browserExe,
      9232,
      profile2Dir,
      `http://localhost:${WEB_PORT}/`,
    );
    const cdp2 = browser2.cdp;

    await cdp2.waitFor(
      `Boolean(document.querySelector('[data-testid="saas-auth-gate"]'))`,
      'SaasAuthGate mounted in clean Session #2',
    );
    await cdp2.eval(`
      localStorage.setItem('app-language', 'vi');
      location.reload();
    `);
    await cdp2.waitFor(
      `Boolean(document.querySelector('[data-testid="saas-login-email"]'))`,
      'Session #2 Login form ready',
    );

    console.log('11) Signing into Workshop account on Session #2 & pulling cloud workspace...');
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

    await cdp2.waitFor(
      `document.body.innerText.includes(${JSON.stringify(savedQuoteNo)}) && document.body.innerText.includes(${JSON.stringify(testCompany)})`,
      `Restored Quote ${savedQuoteNo} & Workshop Name "${testCompany}" on Session #2 Dashboard`,
      45_000,
    );
    await cdp2.waitFor(
      `document.querySelector('[data-testid="cloud-sync-badge"]')?.getAttribute('data-sync-status') === 'synced'`,
      'Session #2 CloudSyncBadge settled on synced',
      15_000,
    );
    await sleep(400);
    await cdp2.screenshot(path.join(outDir, '05-session2-restored-dashboard.png'));

    // Open More actions (⋮) menu on Q00001 row -> Click Edit Quote -> Verify CAD files & Summary restored 100%!
    console.log('12) Opening restored Quote Q00001 in Session #2 to verify CAD VFS files...');
    await cdp2.eval(`
      const row = Array.from(document.querySelectorAll('tbody tr')).find((r) => (r.textContent || '').includes(${JSON.stringify(savedQuoteNo)}));
      if (!row) throw new Error('Restored quote row not found in tbody');
      const rowBtns = row.querySelectorAll('button');
      rowBtns[rowBtns.length - 1].click();
    `);
    await cdp2.waitFor(
      `document.querySelectorAll('[role="menuitem"]').length > 0`,
      'Quote row action menu open',
    );
    await cdp2.eval(`document.querySelectorAll('[role="menuitem"]')[0].click()`);

    // Navigate to /summary and /upload to confirm both khuon9 (.DWG-converted) & test-rectangle (.DXF) render with thumbnails!
    await sleep(500);
    await cdp2.eval(`
      const saveHeaderBtn = document.querySelector('button[title*="Lưu"], button[title*="Save"]');
      if (saveHeaderBtn) saveHeaderBtn.click();
    `);
    await cdp2.waitFor(
      `location.pathname === '/summary' && document.body.innerText.includes('khuon9.dxf') && document.body.innerText.includes('test-rectangle.dxf') && document.body.innerText.includes('3,428')`,
      'Restored khuon9.dxf + test-rectangle.dxf + exact total rendered on Session #2 /summary',
      30_000,
    );
    await sleep(800);
    await cdp2.screenshot(path.join(outDir, '06-session2-restored-cad-parts.png'));

    // Verify IndexedDB VFS store in Session #2 actually contains the hydrated CAD files
    const vfsCountInSession2 = await cdp2.eval(`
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
    if (!vfsCountInSession2 || vfsCountInSession2 < 2) {
      throw new Error(`Expected >= 2 VFS CAD blobs hydrated in Session #2 IndexedDB, got ${vfsCountInSession2}`);
    }

    // 13) Verify cross-origin browser fetch to /feedback succeeds with CORS from http://localhost -> Worker
    console.log('13) Verifying real browser cross-origin CORS on POST /feedback...');
    const fbBrowserRes = await cdp2.eval(`
      fetch(${JSON.stringify(`http://127.0.0.1:${WORKER_PORT}/feedback`)}, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind: 'feedback',
          message: 'E2E Web SaaS cross-origin feedback check',
          license_key: ${JSON.stringify(matchedLic.key)},
        }),
      }).then(async (r) => ({ status: r.status, body: await r.json() }))
    `);
    if (!fbBrowserRes || fbBrowserRes.status !== 200 || !fbBrowserRes.body?.ok) {
      throw new Error(`Cross-origin /feedback failed in real browser: ${JSON.stringify(fbBrowserRes)}`);
    }

    // 14) Verify Admin revoke -> Read-only mode locks /library while keeping Dashboard/Summary intact -> Admin upgrade unlocks Active!
    console.log('14) Verifying unified Admin revoke (Read-Only lock on /library) -> PATCH subscription_1y live unlock...');
    const revAdminRes = await fetch(
      `http://127.0.0.1:${WORKER_PORT}/admin/licenses/${encodeURIComponent(matchedLic.key)}/revoke`,
      {
        method: 'POST',
        headers: { 'x-admin-secret': TEST_ADMIN_SECRET },
      },
    );
    if (!revAdminRes.ok) {
      throw new Error(`Admin revoke failed: ${revAdminRes.status}`);
    }

    await cdp2.eval(`document.querySelector('[data-testid="saas-open-account-btn"]').click()`);
    await cdp2.waitFor(
      `Boolean(document.querySelector('[data-testid="saas-recheck-license-btn"]'))`,
      'SaasAccountDialog open in Session #2',
    );
    await cdp2.eval(`document.querySelector('[data-testid="saas-recheck-license-btn"]').click()`);
    await cdp2.waitFor(
      `Boolean(document.querySelector('[data-testid="web-expired-readonly-banner"]'))`,
      'WebExpiredReadOnlyBanner mounted after Admin revoke',
    );
    // Close account dialog & try navigating to /library via Sidebar -> MUST show WebReadOnlyLockedFeature!
    await cdp2.eval(`
      const closeBtns = Array.from(document.querySelectorAll('[data-testid="saas-account-dialog"] button'));
      const closeBtn = closeBtns.find((b) => /đóng|close/i.test(b.textContent || ''));
      if (closeBtn) closeBtn.click();
    `);
    await sleep(300);
    await cdp2.eval(`
      const navItems = Array.from(document.querySelectorAll('[role="button"], button'));
      const libBtn = navItems.find((el) => /thư viện|library/i.test(el.textContent || ''));
      if (libBtn) libBtn.click();
    `);
    await cdp2.waitFor(
      `Boolean(document.querySelector('[data-testid="web-readonly-locked-feature"]'))`,
      '/library WASM Nesting route locked in Revoked read-only mode',
    );

    // Admin upgrades license to subscription_1y & un-revokes -> live Recheck restores Active!
    const upgradeAdminRes = await fetch(
      `http://127.0.0.1:${WORKER_PORT}/admin/licenses/${encodeURIComponent(matchedLic.key)}`,
      {
        method: 'PATCH',
        headers: {
          'content-type': 'application/json',
          'x-admin-secret': TEST_ADMIN_SECRET,
        },
        body: JSON.stringify({ plan: 'subscription_1y', days: 365, revoked: false }),
      },
    );
    if (!upgradeAdminRes.ok) {
      throw new Error(`Admin PATCH upgrade failed: ${upgradeAdminRes.status}`);
    }

    await cdp2.eval(`document.querySelector('[data-testid="expired-open-account-btn"]').click()`);
    await cdp2.waitFor(
      `Boolean(document.querySelector('[data-testid="saas-recheck-license-btn"]'))`,
      'SaasAccountDialog reopened from banner',
    );
    await cdp2.eval(`document.querySelector('[data-testid="saas-recheck-license-btn"]').click()`);
    await cdp2.waitFor(
      `!document.querySelector('[data-testid="web-expired-readonly-banner"]') && document.body.innerText.includes('subscription_1y')`,
      'Workspace instantly unlocked to Active (subscription_1y) without re-entering key',
    );

    // Verify SaasAccountDialog controls render cleanly without horizontal overflow or button clipping
    const dialogLayoutCheck = await cdp2.eval(`
      (() => {
        const dlg = document.querySelector('[data-testid="saas-account-dialog"] .MuiDialog-paper');
        const content = document.querySelector('[data-testid="saas-account-dialog"] .MuiDialogContent-root');
        const input = document.querySelector('[data-testid="saas-link-license-input"]')?.closest('.MuiFormControl-root');
        const linkBtn = document.querySelector('[data-testid="saas-link-license-btn"]');
        const recheckBtn = document.querySelector('[data-testid="saas-recheck-license-btn"]');
        if (!dlg || !content || !input || !linkBtn || !recheckBtn) {
          return { ok: false, reason: 'missing_elements' };
        }
        const cRect = content.getBoundingClientRect();
        const iRect = input.getBoundingClientRect();
        const lRect = linkBtn.getBoundingClientRect();
        const rRect = recheckBtn.getBoundingClientRect();
        const contentHasHorizOverflow = content.scrollWidth > content.clientWidth + 1;
        const linkClipped =
          lRect.left < cRect.left ||
          lRect.right > cRect.right + 0.5 ||
          linkBtn.scrollWidth > linkBtn.clientWidth + 1;
        const recheckClipped =
          rRect.left < cRect.left ||
          rRect.right > cRect.right + 0.5 ||
          recheckBtn.scrollWidth > recheckBtn.clientWidth + 1;
        const inputTooNarrow = iRect.width < 180;
        return {
          ok: !contentHasHorizOverflow && !linkClipped && !recheckClipped && !inputTooNarrow,
          contentHasHorizOverflow,
          linkClipped,
          recheckClipped,
          inputWidth: Math.round(iRect.width),
          linkWidth: Math.round(lRect.width),
          recheckWidth: Math.round(rRect.width),
          contentRight: Math.round(cRect.right),
          recheckRight: Math.round(rRect.right),
        };
      })()
    `);
    if (!dialogLayoutCheck || !dialogLayoutCheck.ok) {
      throw new Error(
        `SaasAccountDialog layout/clipping check failed: ${JSON.stringify(dialogLayoutCheck)}`,
      );
    }

    await cdp2.screenshot(path.join(outDir, '07-session2-admin-upgraded-active.png'));

    if (cdp2.pageErrors.length > 0) {
      throw new Error(`Uncaught page errors in Session #2: ${cdp2.pageErrors.join(' | ')}`);
    }

    console.log(
      `\n✅ PHASE 2 WEB SAAS E2E PASSED 100%!` +
        `\n   - Unified License: ${matchedLic.key} (${matchedLic.plan})` +
        `\n   - Saved & Restored Quote: ${savedQuoteNo}` +
        `\n   - Hydrated VFS CAD Blobs in Fresh Browser Session #2: ${vfsCountInSession2}` +
        `\n   - Visual Evidence Saved To: ${outDir}\n`,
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
    killTree(previewProc);
    killTree(workerProc);
  }
}

main().catch((err) => {
  console.error('\n❌ PHASE 2 E2E FAILED:', err);
  process.exit(1);
});
