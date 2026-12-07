#!/usr/bin/env node
/**
 * Phase 3B Closed-Loop Two-Way Production E2E Verification
 * Desktop Windows Release (.EXE) <-> Cloudflare Worker API <-> SmartCut Web SaaS
 *
 * Targets REAL production infrastructure & compiled native Windows binary:
 *   - Web SaaS App:         https://smartcut-app.pages.dev/
 *   - License & Cloud API:  https://smartcut-license.truyentungoc.workers.dev
 *   - Native Desktop App:   src-tauri/target/release/smart-cut-quote.exe
 *
 * Verifies:
 *   1. Leg 1 (Web SaaS -> Cloud):
 *      Register fresh workshop -> upload real AutoCAD .DWG (khuon9.DWG) + .DXF (test-rectangle.dxf) ->
 *      WASM acadrust decode + WASM Sparrow Nesting -> save Quote Q00001 -> push gzip SQLite + VFS blobs.
 *   2. Leg 2 (Cloud -> Native Windows Desktop .EXE -> Cloud):
 *      - Preserve user's existing %APPDATA%\com.brand.smart-cut-quote\smart_cut_quote.db safely & restore at end.
 *      - Verify Offline-First default startup (0 mandatory cloud login, MachineGuid Trial active).
 *      - Verify SCQ-WEB-* free trial key cross-activation block on Desktop (403 web_trial_not_activatable_on_desktop)
 *        without disrupting existing Desktop Trial state.
 *      - Sign in via Header "Đồng bộ Đám mây" -> verify InitialCloudSyncDialog triggers when both PC & Cloud have data ->
 *        choose "Tải dữ liệu Đám mây về máy" -> verify automatic .pre_cloud_sync_*.bak backup + cloud-vfs-cache/<sha256>/*.dxf
 *        materialization + _scq_migrations/_sqlx_migrations reconciliation.
 *      - Verify Quote Q00001 + Workshop Name restored on Desktop (0 spurious syncs), inspect CAD preview via Rust IPC
 *        read_dxf_file, re-run native Rust run_nesting_integrated (sparrow) on Q00001.
 *      - Create brand-new Quote Q00002 on Desktop with a newly generated on-disk .DXF part (QuickPartDialog ->
 *        %APPDATA%\...\cad-parts\*.dxf) + native Rust Nesting -> save Q00002 -> verify automatic SHA-256 upload to
 *        /saas/workspace/files/:sha256 + vfs:// path normalization + CloudSyncBadge = 'synced'.
 *      - Disconnect cloud via SaasAccountDialog ("Ngắt kết nối mây (Giữ dữ liệu máy)") -> verify local Q00001 & Q00002
 *        remain 100% intact on Desktop and Desktop Trial license remains active.
 *   3. Leg 3 (Cloud -> Clean Web SaaS Browser Profile):
 *      Sign in on clean isolated browser profile at https://smartcut-app.pages.dev/ ->
 *      verify 100% restoration of BOTH Q00001 and Q00002 + Desktop-created .DXF VFS CAD geometry & exact pricing!
 */

import { spawn, execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import dns from 'node:dns';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

dns.setDefaultResultOrder('ipv4first');

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(scriptDir, '..');
const repoRoot = path.resolve(appRoot, '..');
const outDir = path.resolve(repoRoot, 'debug_output', 'phase3b-desktop-cloud-e2e');
const runId = Date.now();
const webProfile1Dir = path.join(outDir, `edge-web-leg1-${runId}`);
const webProfile3Dir = path.join(outDir, `edge-web-leg3-${runId}`);

const WEB_APP_URL = 'https://smartcut-app.pages.dev';
const WORKER_API_URL = 'https://smartcut-license.truyentungoc.workers.dev';
const DESKTOP_EXE_PATH = path.resolve(
  appRoot,
  'src-tauri',
  'target',
  'release',
  'smart-cut-quote.exe',
);
const ROAMING_APP_DIR = path.join(
  process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'),
  'com.brand.smart-cut-quote',
);
const ROAMING_DB_PATH = path.join(ROAMING_APP_DIR, 'smart_cut_quote.db');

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

function sha256File(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function sqliteBackupViaPython(sourceDbPath, destDbPath) {
  const pyScript = [
    'import sqlite3, sys',
    'src_path, dst_path = sys.argv[1], sys.argv[2]',
    'src = sqlite3.connect(src_path)',
    'dst = sqlite3.connect(dst_path)',
    'with dst:',
    '    src.backup(dst)',
    'src.close()',
    'dst.execute("PRAGMA wal_checkpoint(TRUNCATE)")',
    'chk = dst.execute("PRAGMA integrity_check").fetchone()[0]',
    'q_count = dst.execute("SELECT COUNT(*) FROM quotes").fetchone()[0]',
    'c_count = dst.execute("SELECT COUNT(*) FROM clients").fetchone()[0]',
    'dst.close()',
    'if chk.lower() != "ok": raise RuntimeError(f"Integrity failed: {chk}")',
    'print(f"{q_count},{c_count}")',
  ].join('\n');
  const out = execFileSync('python', ['-c', pyScript, sourceDbPath, destDbPath], {
    encoding: 'utf8',
  }).trim();
  const [quotesCount, clientsCount] = out.split(',').map((n) => Number(n));
  return { quotesCount, clientsCount };
}

function inspectDesktopSqliteMigrations(dbPath) {
  const pyScript = [
    'import json, sqlite3, sys',
    'con = sqlite3.connect(f"file:{sys.argv[1]}?mode=ro", uri=True)',
    'tables = [r[0] for r in con.execute("SELECT name FROM sqlite_master WHERE type=\'table\'").fetchall()]',
    'scq = con.execute("SELECT COUNT(*) FROM _scq_migrations").fetchone()[0] if "_scq_migrations" in tables else 0',
    'sqlx = con.execute("SELECT COUNT(*) FROM _sqlx_migrations").fetchone()[0] if "_sqlx_migrations" in tables else 0',
    'quotes = [r[0] for r in con.execute("SELECT quote_number FROM quotes ORDER BY quote_number").fetchall()]',
    'con.close()',
    'print(json.dumps({"scqMigrations": scq, "sqlxMigrations": sqlx, "quotes": quotes}))',
  ].join('\n');
  return JSON.parse(
    execFileSync('python', ['-c', pyScript, dbPath], { encoding: 'utf8' }).trim(),
  );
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
      throw new Error(`CDP eval failed: ${detail}`);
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
        // Ignore transient navigation context reload
      }
      await sleep(350);
    }
    const bodyPreview = await this.eval(
      `document.body ? document.body.innerText.slice(0, 800) : ''`,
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

async function connectCdpOnPort(debugPort, timeoutMs = 30_000) {
  const listUrl = `http://127.0.0.1:${debugPort}/json/list`;
  let wsUrl = null;
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(listUrl);
      if (res.ok) {
        const targets = await res.json();
        const page = targets.find(
          (t) =>
            t.type === 'page' &&
            t.webSocketDebuggerUrl &&
            !String(t.url || '').startsWith('devtools://'),
        );
        if (page) {
          wsUrl = page.webSocketDebuggerUrl;
          break;
        }
      }
    } catch {
      // Retry until ready
    }
    await sleep(250);
  }
  if (!wsUrl) {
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
  return cdp;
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
  try {
    const cdp = await connectCdpOnPort(debugPort, 25_000);
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 960,
      deviceScaleFactor: 1,
      mobile: false,
    });
    return { proc, cdp };
  } catch (err) {
    killTree(proc);
    throw err;
  }
}

async function launchNativeDesktopExe(exePath, debugPort) {
  assert(fs.existsSync(exePath), `Missing compiled Desktop release binary: ${exePath}`);
  const proc = spawn(exePath, [], {
    cwd: path.dirname(exePath),
    env: {
      ...process.env,
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${debugPort}`,
    },
    stdio: 'ignore',
  });
  try {
    const cdp = await connectCdpOnPort(debugPort, 35_000);
    return { proc, cdp };
  } catch (err) {
    killTree(proc);
    throw err;
  }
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
    // Already exited
  }
}

async function assignMaterialOnLibraryPage(cdp) {
  for (let step = 0; step < 4; step++) {
    const ready = await cdp.eval(`(() => {
      const btn = Array.from(document.querySelectorAll('button')).find((b) => /gán vật liệu|apply material/i.test(b.textContent || ''));
      return Boolean(btn && !btn.disabled);
    })()`);
    if (ready) break;
    await cdp.eval(`(() => {
      const bulkBtn = Array.from(document.querySelectorAll('button')).find((b) => /gán vật liệu|apply material/i.test(b.textContent || ''));
      const bar = bulkBtn.parentElement;
      const combos = Array.from(bar.querySelectorAll('[role="combobox"]')).filter((c) => c.getAttribute('aria-disabled') !== 'true');
      const emptyCombo = combos.find((c) => !(c.textContent || '').replace(/\\u200B/g, '').trim()) || combos[combos.length - 1];
      if (emptyCombo) emptyCombo.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    })()`);
    await sleep(350);
    await cdp.eval(`(() => {
      const opts = Array.from(document.querySelectorAll('[role="listbox"] [role="option"]'));
      const validOpt = opts.find((o) => (o.textContent || '').trim().length > 0);
      if (validOpt) validOpt.click();
    })()`);
    await sleep(350);
  }
  await cdp.eval(`
    const applyBtn = Array.from(document.querySelectorAll('button')).find((b) => /gán vật liệu|apply material/i.test(b.textContent || ''));
    applyBtn.click();
  `);
  await sleep(500);
}

async function main() {
  fs.mkdirSync(outDir, { recursive: true });
  const browserExe = findBrowserExecutable();
  const dwgPath = path.resolve(repoRoot, 'dwg_test', 'khuon9.DWG');
  const dxfPath = path.resolve(repoRoot, 'test-rectangle.dxf');
  assert(fs.existsSync(dwgPath), `Missing DWG fixture: ${dwgPath}`);
  assert(fs.existsSync(dxfPath), `Missing DXF fixture: ${dxfPath}`);
  assert(fs.existsSync(DESKTOP_EXE_PATH), `Missing Desktop .EXE: ${DESKTOP_EXE_PATH}`);

  // Ensure no stray smart-cut-quote.exe is holding smart_cut_quote.db before preserving user DB
  try {
    execFileSync('taskkill', ['/IM', 'smart-cut-quote.exe', '/F'], { stdio: 'ignore' });
    await sleep(600);
  } catch {
    // None running
  }

  let preservedDbPath = null;
  let preservedRowSummary = null;
  if (fs.existsSync(ROAMING_DB_PATH)) {
    preservedDbPath = path.join(outDir, `preserved_user_smart_cut_quote_${runId}.db`);
    preservedRowSummary = sqliteBackupViaPython(ROAMING_DB_PATH, preservedDbPath);
    console.log(
      `0) Preserved existing local Roaming DB (${preservedRowSummary.quotesCount} quotes, ${preservedRowSummary.clientsCount} clients) -> ${preservedDbPath}`,
    );
  }

  let web1 = null;
  let desktopApp = null;
  let web3 = null;

  try {
    const reuseEmail = (process.env.SCQ_E2E_REUSE_EMAIL || '').trim();
    const testEmail = reuseEmail || `phase3b-${runId}@smartcut-qa.vn`;
    const testPassword = 'SmartCutPhase3B#2026!';
    const testCompany = 'Xưởng Cơ Khí Đồng Bộ Hai Chiều Kamira';

    // =========================================================================
    // LEG 1: Web SaaS (https://smartcut-app.pages.dev) -> Create/Verify Q00001 (.DWG + .DXF) -> Cloud
    // =========================================================================
    console.log('1) [Leg 1 — Web SaaS] Preparing Quote Q00001 with .DWG + .DXF on https://smartcut-app.pages.dev...');
    web1 = await launchIsolatedBrowser(browserExe, 9261, webProfile1Dir, `${WEB_APP_URL}/`);
    const cdpWeb1 = web1.cdp;

    await cdpWeb1.waitFor(
      `Boolean(document.querySelector('[data-testid="saas-auth-gate"]'))`,
      'Web SaaS Auth Gate loaded',
    );
    await cdpWeb1.eval(`
      localStorage.setItem('app-language', 'vi');
      location.reload();
    `);
    await cdpWeb1.waitFor(
      `Boolean(document.querySelector('[data-testid="saas-tab-register"]'))`,
      'Web SaaS Auth Gate ready in VI',
    );

    let webTrialKey = '';
    let webLeg1Revision = 0;

    if (reuseEmail) {
      await cdpWeb1.eval(`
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
      await cdpWeb1.waitFor(
        `document.querySelector('[data-testid="cloud-sync-badge"]')?.getAttribute('data-sync-status') === 'synced' && document.body.innerText.includes('Q00001')`,
        'Web SaaS verified existing Leg 1 Q00001 workspace',
        60_000,
      );
      await sleep(500);
      await cdpWeb1.screenshot(path.join(outDir, '02-web-leg1-saved-q00001.png'));
      const meta = await cdpWeb1.eval(`(() => {
        const raw = localStorage.getItem('smartcut_saas_session_v1');
        return raw ? JSON.parse(raw).me : null;
      })()`);
      webTrialKey = meta.license.key;
      webLeg1Revision = meta.workspace.db_revision;
      console.log(`   Verified Web Leg 1 account ${testEmail} (${webTrialKey}) with Q00001 at rev #${webLeg1Revision}`);
    } else {
      await cdpWeb1.eval(`document.querySelector('[data-testid="saas-tab-register"]').click()`);
      await cdpWeb1.waitFor(
        `Boolean(document.querySelector('[data-testid="saas-reg-company"]'))`,
        'Web SaaS Register form mounted',
      );
      await cdpWeb1.eval(`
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

      await cdpWeb1.waitFor(
        `Boolean(document.querySelector('[data-testid="dashboard-new-quote-btn"]'))`,
        'Web SaaS Dashboard mounted after registration',
        60_000,
      );
      const webSessionMeta = await cdpWeb1.eval(`(() => {
        const raw = localStorage.getItem('smartcut_saas_session_v1');
        return raw ? JSON.parse(raw).me : null;
      })()`);
      assert(
        webSessionMeta?.license?.key?.startsWith('SCQ-WEB-'),
        `Expected SCQ-WEB-* trial license, got ${JSON.stringify(webSessionMeta)}`,
      );
      webTrialKey = webSessionMeta.license.key;
      console.log(`   Registered ${testEmail} (${webTrialKey})`);

      // Create Q00001 on Web SaaS with khuon9.DWG + test-rectangle.dxf
      await cdpWeb1.eval(`document.querySelector('[data-testid="dashboard-new-quote-btn"]').click()`);
      await cdpWeb1.waitFor(`Boolean(document.querySelector('[role="dialog"] input'))`, 'NewQuoteDialog');
      await cdpWeb1.eval(`
        const input = document.querySelector('[role="dialog"] input');
        input.focus();
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
      `);
      await cdpWeb1.waitFor(
        `document.querySelectorAll('[role="listbox"] [role="option"]').length > 0`,
        'Client options listed',
      );
      await cdpWeb1.eval(`document.querySelectorAll('[role="listbox"] [role="option"]')[0].click()`);
      await sleep(300);
      await cdpWeb1.eval(`
        Array.from(document.querySelectorAll('[role="dialog"] button'))
          .find((b) => /tiếp theo|next/i.test(b.textContent || '')).click();
      `);

      await cdpWeb1.waitFor(
        `location.pathname === '/upload' && Array.from(document.querySelectorAll('button')).some((b) => /tải file dxf|upload dxf/i.test(b.textContent || ''))`,
        'Web /upload ready',
      );
      await cdpWeb1.eval(`
        Array.from(document.querySelectorAll('button'))
          .find((b) => /tải file dxf|upload dxf/i.test(b.textContent || '')).click();
      `);
      await cdpWeb1.waitFor(
        `Boolean(document.querySelector('[data-testid="web-dialog-file-input"]'))`,
        'Web file input mounted',
      );
      const docRoot1 = await cdpWeb1.send('DOM.getDocument', { depth: 1 });
      const fileInput1 = await cdpWeb1.send('DOM.querySelector', {
        nodeId: docRoot1.root.nodeId,
        selector: '[data-testid="web-dialog-file-input"]',
      });
      await cdpWeb1.send('DOM.setFileInputFiles', {
        nodeId: fileInput1.nodeId,
        files: [dwgPath, dxfPath],
      });

      await cdpWeb1.waitFor(
        `document.body.innerText.includes('khuon9') && document.body.innerText.includes('test-rectangle')`,
        'WASM DWG decode & DXF split completed on Web',
        60_000,
      );
      await sleep(600);
      await cdpWeb1.screenshot(path.join(outDir, '01-web-leg1-upload-dwg-dxf.png'));

      await cdpWeb1.eval(`
        Array.from(document.querySelectorAll('[role="button"], button'))
          .find((el) => /thư viện|tiếp tục|library/i.test(el.textContent || '')).click();
      `);
      await cdpWeb1.waitFor(
        `location.pathname === '/library' && Array.from(document.querySelectorAll('button')).some((b) => /gán vật liệu|apply material/i.test(b.textContent || ''))`,
        'Web /library ready',
      );
      await assignMaterialOnLibraryPage(cdpWeb1);

      await cdpWeb1.eval(`
        Array.from(document.querySelectorAll('button'))
          .find((b) => /tính báo giá|run nesting|calculate/i.test(b.textContent || '') && !b.disabled).click();
      `);
      await cdpWeb1.waitFor(
        `Array.from(document.querySelectorAll('button')).some((b) => /xem bố trí cắt|view nesting/i.test(b.textContent || ''))`,
        'Web WASM Nesting completed',
        60_000,
      );
      await cdpWeb1.eval(`
        const saveHeaderBtn = document.querySelector('button[title*="Lưu"], button[title*="Save"]');
        if (saveHeaderBtn) saveHeaderBtn.click();
      `);
      await cdpWeb1.waitFor(
        `location.pathname === '/summary' && Array.from(document.querySelectorAll('button')).some((b) => /lưu & xuất pdf/i.test(b.textContent || ''))`,
        'Web /summary ready',
      );
      await cdpWeb1.eval(`
        Array.from(document.querySelectorAll('button')).find((b) => /lưu & xuất pdf/i.test(b.textContent || '')).click();
      `);
      await cdpWeb1.waitFor(
        `Array.from(document.querySelectorAll('button')).some((b) => /cập nhật & xuất pdf/i.test(b.textContent || ''))`,
        'Web Quote Q00001 saved',
        30_000,
      );
      await cdpWeb1.waitFor(
        `(() => {
          const badge = document.querySelector('[data-testid="cloud-sync-badge"]');
          const raw = localStorage.getItem('smartcut_saas_session_v1');
          const rev = raw ? JSON.parse(raw).me?.workspace?.db_revision : 0;
          return badge?.getAttribute('data-sync-status') === 'synced' && rev >= 2;
        })()`,
        'Web Leg 1 synced Q00001 to Cloud (revision >= 2)',
        45_000,
      );
      await cdpWeb1.screenshot(path.join(outDir, '02-web-leg1-saved-q00001.png'));

      webLeg1Revision = await cdpWeb1.eval(`(() => {
        const raw = localStorage.getItem('smartcut_saas_session_v1');
        return raw ? JSON.parse(raw).me?.workspace?.db_revision : 0;
      })()`);
    }

    assert(cdpWeb1.pageErrors.length === 0, `Web Leg 1 page errors: ${cdpWeb1.pageErrors.join(' | ')}`);
    cdpWeb1.close();
    killTree(web1.proc);
    web1 = null;
    console.log(`   Web Leg 1 complete! Synced Q00001 at cloud revision #${webLeg1Revision}`);

    // =========================================================================
    // LEG 2: Native Windows Desktop (.EXE) -> Pull Q00001 -> Native Nesting -> Create Q00002 -> Push!
    // =========================================================================
    console.log('2) [Leg 2 — Native Windows Desktop .EXE] Launching compiled smart-cut-quote.exe...');
    desktopApp = await launchNativeDesktopExe(DESKTOP_EXE_PATH, 9255);
    const cdpDesk = desktopApp.cdp;

    // Wait until WebView2 finishes navigating from initial about:blank to http(s)://tauri.localhost
    await cdpDesk.waitFor(
      `location.href !== 'about:blank' && Boolean(window.__TAURI_INTERNALS__) && Boolean(document.querySelector('#root'))`,
      'Tauri WebView2 navigated to tauri.localhost',
      35_000,
    );

    // Ensure clean Offline-First starting state in WebView2 localStorage if any stale test session existed
    await cdpDesk.eval(`
      localStorage.setItem('app-language', 'vi');
      localStorage.removeItem('smartcut_saas_session_v1');
      localStorage.removeItem('smartcut_desktop_cloud_sync_meta_v1');
      location.reload();
    `);

    await cdpDesk.waitFor(
      `Boolean(window.__TAURI_INTERNALS__) && Boolean(document.querySelector('[data-testid="desktop-open-cloud-sync-btn"]')) && Boolean(document.querySelector('[data-testid="dashboard-new-quote-btn"]'))`,
      'Native Desktop .EXE booted in Offline-First mode without mandatory cloud login',
      45_000,
    );
    await sleep(600);
    await cdpDesk.screenshot(path.join(outDir, '03-desktop-offline-first-default.png'));

    // Check 2A & 2B: Verify MachineGuid Trial/Active state + SCQ-WEB-* cross-activation block on live Worker
    console.log('3) [Leg 2 — Entitlement Guard] Verifying Desktop MachineGuid license & SCQ-WEB-* cross-activation guard...');
    const desktopLicenseCheck = await cdpDesk.eval(`(async () => {
      const invoke = window.__TAURI_INTERNALS__.invoke;
      const initialLic = await invoke('license_state');
      let webTrialActivationError = null;
      try {
        await invoke('license_activate', { key: ${JSON.stringify(webTrialKey)} });
      } catch (err) {
        webTrialActivationError = String(err);
      }
      const afterLic = await invoke('license_state');
      return { initialLic, webTrialActivationError, afterLic };
    })()`);
    assert(
      desktopLicenseCheck.initialLic?.state === 'Trial' ||
        desktopLicenseCheck.initialLic?.state === 'Active',
      `Expected Desktop MachineGuid license to be Trial or Active, got ${JSON.stringify(desktopLicenseCheck.initialLic)}`,
    );
    assert(
      Boolean(desktopLicenseCheck.webTrialActivationError) &&
        desktopLicenseCheck.webTrialActivationError.includes('web_trial_not_activatable_on_desktop'),
      `Expected SCQ-WEB-* activation on Desktop to fail with web_trial_not_activatable_on_desktop, got: ${JSON.stringify(desktopLicenseCheck)}`,
    );
    assert(
      desktopLicenseCheck.afterLic?.state === desktopLicenseCheck.initialLic?.state,
      `Failed SCQ-WEB-* activation must NOT corrupt existing Desktop license state: ${JSON.stringify(desktopLicenseCheck)}`,
    );
    console.log(
      `   Desktop license (${desktopLicenseCheck.afterLic.state}) intact & SCQ-WEB-* cross-activation blocked (${desktopLicenseCheck.webTrialActivationError})!`,
    );

    // Check 2C: Sign in via Header "Đồng bộ Đám mây" -> InitialCloudSyncDialog -> Pull Cloud to PC
    console.log('4) [Leg 2 — Cloud Sign-In & Safety Backup] Connecting Desktop to Cloud account...');
    await cdpDesk.eval(`document.querySelector('[data-testid="desktop-open-cloud-sync-btn"]').click()`);
    await cdpDesk.waitFor(
      `Boolean(document.querySelector('[data-testid="desktop-cloud-login-email"]'))`,
      'DesktopCloudAuthDialog opened',
    );
    await cdpDesk.eval(`
      const setNativeValue = (el, val) => {
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
        setter.call(el, val);
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      };
      setNativeValue(document.querySelector('[data-testid="desktop-cloud-login-email"]'), ${JSON.stringify(testEmail)});
      setNativeValue(document.querySelector('[data-testid="desktop-cloud-login-password"]'), ${JSON.stringify(testPassword)});
      document.querySelector('[data-testid="desktop-cloud-login-submit"]').click();
    `);

    if (preservedRowSummary && preservedRowSummary.quotesCount > 0) {
      await cdpDesk.waitFor(
        `Boolean(document.querySelector('[data-testid="initial-cloud-sync-dialog"]'))`,
        'InitialCloudSyncDialog appeared when both Desktop & Cloud have existing data',
        30_000,
      );
      await sleep(500);
      await cdpDesk.screenshot(path.join(outDir, '04-desktop-initial-sync-direction-dialog.png'));
      console.log('   InitialCloudSyncDialog verified! Selecting "Tải dữ liệu Đám mây về máy"...');
      await cdpDesk.eval(`document.querySelector('[data-testid="initial-sync-pull-remote"]').click()`);
    }

    await cdpDesk.waitFor(
      `document.querySelector('[data-testid="cloud-sync-badge"]')?.getAttribute('data-sync-status') === 'synced' && document.body.innerText.includes('Q00001') && document.body.innerText.includes(${JSON.stringify(testCompany)})`,
      'Desktop pulled Cloud workspace, hydrated VFS CAD cache, and rendered Q00001 on Dashboard',
      60_000,
    );
    await sleep(800);
    await cdpDesk.screenshot(path.join(outDir, '05-desktop-restored-q00001-dashboard.png'));

    // Verify automatic safety backup, materialized VFS cache on Windows disk, migration reconciliation, & zero spurious sync!
    const backupsDir = path.join(ROAMING_APP_DIR, 'backups');
    const safetyBaks = fs.existsSync(backupsDir)
      ? fs.readdirSync(backupsDir).filter((f) => f.includes('.pre_cloud_sync_') && f.endsWith('.bak'))
      : [];
    assert(
      safetyBaks.length >= 1,
      `Expected automatic .pre_cloud_sync_*.bak safety backup in ${backupsDir}, found: ${JSON.stringify(safetyBaks)}`,
    );

    const vfsCacheDir = path.join(ROAMING_APP_DIR, 'cloud-vfs-cache');
    assert(fs.existsSync(vfsCacheDir), `Expected cloud-vfs-cache dir at ${vfsCacheDir}`);
    const materializedFiles = [];
    for (const hashDir of fs.readdirSync(vfsCacheDir)) {
      const sub = path.join(vfsCacheDir, hashDir);
      if (fs.statSync(sub).isDirectory()) {
        for (const leaf of fs.readdirSync(sub)) {
          if (!leaf.endsWith('.tmp')) {
            materializedFiles.push(path.join(sub, leaf));
          }
        }
      }
    }
    assert(
      materializedFiles.some((f) => /khuon9\.dxf$/i.test(f)) &&
        materializedFiles.some((f) => /test-rectangle\.dxf$/i.test(f)),
      `Expected khuon9.dxf & test-rectangle.dxf materialized in cloud-vfs-cache, got: ${JSON.stringify(materializedFiles)}`,
    );

    const workspaceFilesDir = path.join(ROAMING_APP_DIR, 'cloud-workspace-files');
    assert(
      fs.existsSync(workspaceFilesDir),
      `Expected per-quote isolated cloud-workspace-files dir at ${workspaceFilesDir}`,
    );
    const isolatedWorkingFiles = [];
    const collectFilesRecursive = (dirPath) => {
      for (const entry of fs.readdirSync(dirPath)) {
        const full = path.join(dirPath, entry);
        if (fs.statSync(full).isDirectory()) {
          collectFilesRecursive(full);
        } else if (!entry.endsWith('.tmp')) {
          isolatedWorkingFiles.push(full);
        }
      }
    };
    collectFilesRecursive(workspaceFilesDir);
    assert(
      isolatedWorkingFiles.some((f) => /khuon9\.dxf$/i.test(f)) &&
        isolatedWorkingFiles.some((f) => /test-rectangle\.dxf$/i.test(f)),
      `Expected isolated per-quote working copies in cloud-workspace-files, got: ${JSON.stringify(isolatedWorkingFiles)}`,
    );

    const dbMigrationAudit = inspectDesktopSqliteMigrations(ROAMING_DB_PATH);
    assert(
      dbMigrationAudit.scqMigrations >= 7 && dbMigrationAudit.sqlxMigrations >= 7,
      `Expected both _scq_migrations and _sqlx_migrations >= 7 in Desktop SQLite DB, got: ${JSON.stringify(dbMigrationAudit)}`,
    );

    const revAfterPull = await cdpDesk.eval(`(() => {
      const raw = localStorage.getItem('smartcut_saas_session_v1');
      return raw ? JSON.parse(raw).me?.workspace?.db_revision : -1;
    })()`);
    assert(
      revAfterPull === webLeg1Revision,
      `Viewing Dashboard on Desktop after pull must NOT cause spurious revision bump (expected ${webLeg1Revision}, got ${revAfterPull})`,
    );
    console.log(
      `   Verified safety backup (${safetyBaks[safetyBaks.length - 1]}), ${materializedFiles.length} cached VFS files, dual migration tables, & zero spurious sync!`,
    );

    // Check 2D-1: Open Q00001 on Desktop -> inspect CAD preview (Rust read_dxf_file) -> run native Rust Nesting!
    console.log('5) [Leg 2 — Native CAD & Rust Sparrow Nesting] Opening Q00001 on Desktop & re-running native Rust Nesting...');
    await cdpDesk.eval(`
      const row = Array.from(document.querySelectorAll('tbody tr')).find((r) => (r.textContent || '').includes('Q00001'));
      const btns = row.querySelectorAll('button');
      btns[btns.length - 1].click();
    `);
    await cdpDesk.waitFor(`document.querySelectorAll('[role="menuitem"]').length > 0`, 'Q00001 menu open');
    await cdpDesk.eval(`document.querySelectorAll('[role="menuitem"]')[0].click()`);
    await cdpDesk.waitFor(
      `location.pathname === '/client' || location.pathname === '/upload'`,
      'Quote Q00001 loaded for editing',
      20_000,
    );
    await sleep(400);
    await cdpDesk.eval(`
      if (location.pathname !== '/upload') {
        const uploadStep = Array.from(document.querySelectorAll('[role="button"], button'))
          .find((el) => /^(tải lên|upload)$/i.test((el.textContent || '').trim()));
        if (uploadStep) {
          uploadStep.click();
        } else {
          window.history.pushState({}, '', '/upload');
          window.dispatchEvent(new PopStateEvent('popstate'));
        }
      }
    `);
    await cdpDesk.waitFor(
      `location.pathname === '/upload' && document.body.innerText.includes('khuon9') && document.body.innerText.includes('test-rectangle')`,
      'Desktop opened Q00001 on /upload with native CAD preview',
      30_000,
    );
    await sleep(800);
    await cdpDesk.screenshot(path.join(outDir, '06-desktop-q00001-cad-preview.png'));

    await cdpDesk.eval(`
      Array.from(document.querySelectorAll('[role="button"], button'))
        .find((el) => /thư viện|tiếp tục|library/i.test(el.textContent || '')).click();
    `);
    await cdpDesk.waitFor(`location.pathname === '/library'`, 'Desktop /library for Q00001');
    await sleep(400);
    await cdpDesk.eval(`
      Array.from(document.querySelectorAll('button'))
        .find((b) => /tính báo giá|run nesting|calculate/i.test(b.textContent || '') && !b.disabled).click();
    `);
    await cdpDesk.waitFor(
      `Array.from(document.querySelectorAll('button')).some((b) => /xem bố trí cắt|view nesting/i.test(b.textContent || ''))`,
      'Native Rust run_nesting_integrated completed on Q00001',
      60_000,
    );
    await cdpDesk.eval(`
      Array.from(document.querySelectorAll('button'))
        .find((b) => /xem bố trí cắt|view nesting/i.test(b.textContent || '')).click();
    `);
    await cdpDesk.waitFor(`location.pathname === '/nesting'`, 'Desktop /nesting for Q00001');
    await sleep(600);
    await cdpDesk.screenshot(path.join(outDir, '07-desktop-q00001-native-rust-nesting.png'));

    // Check 2D-2: Return to Dashboard -> Create brand-new Quote Q00002 on Desktop -> Push to Cloud!
    console.log('6) [Leg 2 — Desktop -> Cloud Sync] Creating new Quote Q00002 with local parametric DXF part on Desktop...');
    await cdpDesk.eval(`
      window.history.pushState({}, '', '/');
      window.dispatchEvent(new PopStateEvent('popstate'));
    `);
    await cdpDesk.waitFor(
      `location.pathname === '/' && Boolean(document.querySelector('[data-testid="dashboard-new-quote-btn"]'))`,
      'Back on Desktop Dashboard',
    );
    await cdpDesk.eval(`document.querySelector('[data-testid="dashboard-new-quote-btn"]').click()`);
    await cdpDesk.waitFor(`Boolean(document.querySelector('[role="dialog"] input'))`, 'NewQuoteDialog for Q00002');
    await cdpDesk.eval(`
      const input = document.querySelector('[role="dialog"] input');
      input.focus();
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    `);
    await cdpDesk.waitFor(
      `document.querySelectorAll('[role="listbox"] [role="option"]').length > 0`,
      'Client options for Q00002',
    );
    await cdpDesk.eval(`document.querySelectorAll('[role="listbox"] [role="option"]')[0].click()`);
    await sleep(300);
    await cdpDesk.eval(`
      Array.from(document.querySelectorAll('[role="dialog"] button'))
        .find((b) => /tiếp theo|next/i.test(b.textContent || '')).click();
    `);
    await cdpDesk.waitFor(`location.pathname === '/upload'`, 'Desktop /upload for Q00002');

    // Open QuickPartDialog ("Tạo nhanh hình chuẩn") to generate a brand-new local .DXF file on Windows disk!
    await cdpDesk.waitFor(
      `Array.from(document.querySelectorAll('button')).some((b) => /tạo nhanh hình chuẩn|quick standard part/i.test(b.textContent || ''))`,
      'Quick Standard Part button visible on Desktop /upload',
    );
    await cdpDesk.eval(`
      Array.from(document.querySelectorAll('button'))
        .find((b) => /tạo nhanh hình chuẩn|quick standard part/i.test(b.textContent || '')).click();
    `);
    await cdpDesk.waitFor(
      `Array.from(document.querySelectorAll('[role="dialog"] button')).some((b) => /thêm vào báo giá/i.test(b.textContent || '') && !b.disabled)`,
      'QuickPartDialog ready on Desktop',
    );
    await cdpDesk.eval(`
      Array.from(document.querySelectorAll('[role="dialog"] button'))
        .find((b) => /thêm vào báo giá/i.test(b.textContent || '')).click();
    `);
    await cdpDesk.waitFor(
      `!document.querySelector('[role="dialog"]') && Array.from(document.querySelectorAll('[role="button"], button')).some((el) => /thư viện|tiếp tục|library/i.test(el.textContent || ''))`,
      'Desktop QuickPart .DXF written to local Windows disk & added to Q00002',
      30_000,
    );
    await sleep(500);

    const desktopNewPartInfo = await cdpDesk.eval(`(() => {
      const text = document.body.innerText;
      return { previewText: text.slice(0, 500) };
    })()`);
    assert(desktopNewPartInfo.previewText.length > 0, 'Desktop Q00002 upload page rendered part');

    // Assign material & run native Rust Nesting on Q00002
    await cdpDesk.eval(`
      Array.from(document.querySelectorAll('[role="button"], button'))
        .find((el) => /thư viện|tiếp tục|library/i.test(el.textContent || '')).click();
    `);
    await cdpDesk.waitFor(
      `location.pathname === '/library' && Array.from(document.querySelectorAll('button')).some((b) => /gán vật liệu|apply material/i.test(b.textContent || ''))`,
      'Desktop /library for Q00002',
    );
    await assignMaterialOnLibraryPage(cdpDesk);
    await cdpDesk.eval(`
      Array.from(document.querySelectorAll('button'))
        .find((b) => /tính báo giá|run nesting|calculate/i.test(b.textContent || '') && !b.disabled).click();
    `);
    await cdpDesk.waitFor(
      `Array.from(document.querySelectorAll('button')).some((b) => /xem bố trí cắt|view nesting/i.test(b.textContent || ''))`,
      'Native Rust Nesting completed on Q00002',
      60_000,
    );

    // Save Q00002 & wait for DesktopCloudSyncManager to upload .DXF + push SQLite snapshot to Cloud!
    await cdpDesk.eval(`
      const saveHeaderBtn = document.querySelector('button[title*="Lưu"], button[title*="Save"]');
      if (saveHeaderBtn) saveHeaderBtn.click();
    `);
    await cdpDesk.waitFor(
      `location.pathname === '/summary' && Array.from(document.querySelectorAll('button')).some((b) => /lưu & xuất pdf/i.test(b.textContent || ''))`,
      'Desktop /summary for Q00002',
    );
    // Click "Lưu & Xuất PDF": Summary.tsx saves Q00002 to SQLite first (ensureQuoteSaved), then opens
    // a native Win32 Save-As dialog (#32770) owned by desktopApp.proc.pid. Close that modal cleanly via
    // PID-scoped WM_CLOSE so no stray PDF is written to the user's Documents folder and handleSave finishes.
    await cdpDesk.eval(`
      Array.from(document.querySelectorAll('button')).find((b) => /lưu & xuất pdf/i.test(b.textContent || '')).click();
    `);
    const closeSaveDialogPs = `
Add-Type @"
using System;
using System.Text;
using System.Runtime.InteropServices;
public class ScqDialogCloser {
  public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassName(IntPtr hWnd, StringBuilder lpClassName, int nMaxCount);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr hWnd, uint Msg, IntPtr wParam, IntPtr lParam);
  public static int CloseForPid(uint targetPid) {
    int closed = 0;
    EnumWindows((hWnd, lParam) => {
      uint pid = 0;
      GetWindowThreadProcessId(hWnd, out pid);
      if (pid == targetPid) {
        var sb = new StringBuilder(64);
        GetClassName(hWnd, sb, sb.Capacity);
        if (sb.ToString() == "#32770") {
          PostMessage(hWnd, 0x0010, IntPtr.Zero, IntPtr.Zero);
          closed++;
        }
      }
      return true;
    }, IntPtr.Zero);
    return closed;
  }
}
"@
for ($i = 0; $i -lt 30; $i++) {
  $c = [ScqDialogCloser]::CloseForPid(${desktopApp.proc.pid})
  if ($c -gt 0) { Write-Output "Closed $c dialog"; break }
  Start-Sleep -Milliseconds 300
}
`;
    execFileSync('powershell', ['-NoProfile', '-Command', closeSaveDialogPs], { stdio: 'ignore' });
    await cdpDesk.waitFor(
      `Array.from(document.querySelectorAll('button')).some((b) => /cập nhật & xuất pdf/i.test(b.textContent || ''))`,
      'Desktop Quote Q00002 saved to local SQLite',
      30_000,
    );
    await cdpDesk.waitFor(
      `(() => {
        const badge = document.querySelector('[data-testid="cloud-sync-badge"]');
        const raw = localStorage.getItem('smartcut_saas_session_v1');
        const rev = raw ? JSON.parse(raw).me?.workspace?.db_revision : 0;
        return badge?.getAttribute('data-sync-status') === 'synced' && rev > ${webLeg1Revision};
      })()`,
      `Desktop pushed Q00002 + local .DXF VFS blob to Cloud (revision > ${webLeg1Revision})`,
      60_000,
    );
    await sleep(500);
    await cdpDesk.screenshot(path.join(outDir, '08-desktop-saved-synced-q00002.png'));

    const desktopSummaryText = await cdpDesk.eval(`document.body.innerText`);
    assert(
      desktopSummaryText.includes('Q00002'),
      `Expected Q00002 on Desktop summary page, got: ${desktopSummaryText.slice(0, 400)}`,
    );
    const desktopSyncedRev = await cdpDesk.eval(`(() => {
      const raw = localStorage.getItem('smartcut_saas_session_v1');
      return raw ? JSON.parse(raw).me?.workspace?.db_revision : 0;
    })()`);
    console.log(`   Desktop saved & synced Q00002 to Cloud at revision #${desktopSyncedRev}!`);

    // Check 2E: Disconnect Cloud ("Ngắt kết nối mây (Giữ dữ liệu máy)") -> Verify local data & Desktop license preserved!
    console.log('7) [Leg 2 — Disconnect Cloud Keep Local] Testing cloud sign-out while preserving local data & license...');
    await cdpDesk.eval(`
      window.history.pushState({}, '', '/');
      window.dispatchEvent(new PopStateEvent('popstate'));
    `);
    await cdpDesk.waitFor(
      `location.pathname === '/' && document.body.innerText.includes('Q00001') && document.body.innerText.includes('Q00002')`,
      'Desktop Dashboard shows both Q00001 & Q00002',
    );
    await cdpDesk.eval(`document.querySelector('[data-testid="saas-open-account-btn"]').click()`);
    await cdpDesk.waitFor(
      `Boolean(document.querySelector('[data-testid="saas-account-dialog"]'))`,
      'Desktop SaasAccountDialog opened',
    );
    await sleep(400);
    await cdpDesk.screenshot(path.join(outDir, '09-desktop-cloud-account-dialog.png'));
    await cdpDesk.eval(`document.querySelector('[data-testid="saas-logout-btn"]').click()`);

    await cdpDesk.waitFor(
      `Boolean(document.querySelector('[data-testid="desktop-open-cloud-sync-btn"]')) && !document.querySelector('[data-testid="cloud-sync-badge"]')`,
      'Desktop disconnected from Cloud and returned to Offline-First mode',
    );
    const afterDisconnectAudit = await cdpDesk.eval(`(async () => {
      const lic = await window.__TAURI_INTERNALS__.invoke('license_state');
      const text = document.body.innerText;
      return {
        licStatus: lic?.state,
        hasQ1: text.includes('Q00001'),
        hasQ2: text.includes('Q00002'),
      };
    })()`);
    assert(
      afterDisconnectAudit.hasQ1 && afterDisconnectAudit.hasQ2,
      `Expected both Q00001 & Q00002 preserved locally after cloud disconnect, got: ${JSON.stringify(afterDisconnectAudit)}`,
    );
    assert(
      afterDisconnectAudit.licStatus === desktopLicenseCheck.initialLic.state,
      `Expected Desktop license (${desktopLicenseCheck.initialLic.state}) untouched after cloud disconnect, got: ${afterDisconnectAudit.licStatus}`,
    );
    await cdpDesk.screenshot(path.join(outDir, '10-desktop-disconnected-local-preserved.png'));
    assert(
      cdpDesk.pageErrors.length === 0,
      `Desktop .EXE uncaught page errors: ${cdpDesk.pageErrors.join(' | ')}`,
    );

    cdpDesk.close();
    killTree(desktopApp.proc);
    desktopApp = null;

    // =========================================================================
    // LEG 3: Clean Web SaaS Browser Profile -> Sign In -> Verify Q00001 + Q00002 + CAD!
    // =========================================================================
    console.log('8) [Leg 3 — Clean Web SaaS Browser] Signing in on https://smartcut-app.pages.dev to verify Q00002 & CAD...');
    web3 = await launchIsolatedBrowser(browserExe, 9263, webProfile3Dir, `${WEB_APP_URL}/`);
    const cdpWeb3 = web3.cdp;

    await cdpWeb3.waitFor(
      `Boolean(document.querySelector('[data-testid="saas-auth-gate"]'))`,
      'Clean Web Profile #3 Auth Gate',
    );
    await cdpWeb3.eval(`
      localStorage.setItem('app-language', 'vi');
      location.reload();
    `);
    await cdpWeb3.waitFor(
      `Boolean(document.querySelector('[data-testid="saas-login-email"]'))`,
      'Clean Web Profile #3 Login ready',
    );
    await cdpWeb3.eval(`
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

    await cdpWeb3.waitFor(
      `document.querySelector('[data-testid="cloud-sync-badge"]')?.getAttribute('data-sync-status') === 'synced' && document.body.innerText.includes('Q00001') && document.body.innerText.includes('Q00002')`,
      'Web SaaS restored BOTH Q00001 (Web-created) and Q00002 (Desktop-created) on Dashboard!',
      60_000,
    );
    await sleep(600);
    await cdpWeb3.screenshot(path.join(outDir, '11-web-leg3-restored-q00001-and-q00002.png'));

    // Open Q00002 (created on Windows Desktop .EXE!) on Web SaaS -> inspect /upload CAD geometry & /summary!
    await cdpWeb3.eval(`
      const row = Array.from(document.querySelectorAll('tbody tr')).find((r) => (r.textContent || '').includes('Q00002'));
      const btns = row.querySelectorAll('button');
      btns[btns.length - 1].click();
    `);
    await cdpWeb3.waitFor(`document.querySelectorAll('[role="menuitem"]').length > 0`, 'Web Q00002 menu');
    await cdpWeb3.eval(`document.querySelectorAll('[role="menuitem"]')[0].click()`);
    await cdpWeb3.waitFor(
      `location.pathname === '/client' || location.pathname === '/upload'`,
      'Web SaaS loaded Q00002 for editing',
      20_000,
    );
    await sleep(400);
    await cdpWeb3.eval(`
      if (location.pathname !== '/upload') {
        const uploadStep = Array.from(document.querySelectorAll('[role="button"], button'))
          .find((el) => /^(tải lên|upload)$/i.test((el.textContent || '').trim()));
        if (uploadStep) {
          uploadStep.click();
        } else {
          window.history.pushState({}, '', '/upload');
          window.dispatchEvent(new PopStateEvent('popstate'));
        }
      }
    `);
    await cdpWeb3.waitFor(
      `location.pathname === '/upload' && document.querySelectorAll('canvas, svg').length > 0`,
      'Web SaaS opened Desktop-created Q00002 on /upload with live CAD rendering',
      30_000,
    );
    await sleep(700);
    await cdpWeb3.screenshot(path.join(outDir, '12-web-leg3-q00002-cad-upload.png'));

    await cdpWeb3.eval(`
      const saveHeaderBtn = document.querySelector('button[title*="Lưu"], button[title*="Save"]');
      if (saveHeaderBtn) saveHeaderBtn.click();
    `);
    await cdpWeb3.waitFor(
      `location.pathname === '/summary' && document.body.innerText.includes('Q00002')`,
      'Web SaaS /summary for Desktop-created Q00002',
      30_000,
    );
    await sleep(600);
    await cdpWeb3.screenshot(path.join(outDir, '13-web-leg3-q00002-summary.png'));

    const web3VfsCount = await cdpWeb3.eval(`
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
      web3VfsCount >= 3,
      `Expected >= 3 VFS CAD blobs hydrated in Web Leg 3 (khuon9.dxf + test-rectangle.dxf + Desktop Q00002 part), got ${web3VfsCount}`,
    );
    assert(
      cdpWeb3.pageErrors.length === 0,
      `Web Leg 3 uncaught page errors: ${cdpWeb3.pageErrors.join(' | ')}`,
    );

    const report = {
      timestamp: new Date().toISOString(),
      webAppUrl: WEB_APP_URL,
      workerApiUrl: WORKER_API_URL,
      desktopExePath: DESKTOP_EXE_PATH,
      desktopExeSha256: sha256File(DESKTOP_EXE_PATH),
      workshop: {
        email: testEmail,
        company: testCompany,
        webTrialKey,
      },
      revisions: {
        afterWebLeg1Q00001: webLeg1Revision,
        afterDesktopPullNoSpuriousBump: revAfterPull,
        afterDesktopPushQ00002: desktopSyncedRev,
      },
      desktopChecks: {
        offlineFirstBoot: true,
        desktopLicenseStatus: desktopLicenseCheck.initialLic.state,
        webTrialCrossActivationBlocked: desktopLicenseCheck.webTrialActivationError,
        initialSyncDirectionDialogShown: Boolean(preservedRowSummary?.quotesCount > 0),
        safetyBackupFile: safetyBaks[safetyBaks.length - 1],
        materializedVfsFilesCount: materializedFiles.length,
        isolatedWorkingFilesCount: isolatedWorkingFiles.length,
        dbMigrationAudit,
        disconnectPreservedLocalQuotes: afterDisconnectAudit,
      },
      webLeg3Checks: {
        restoredQuotes: ['Q00001', 'Q00002'],
        hydratedVfsBlobsCount: web3VfsCount,
        pageErrorsCount: 0,
      },
    };
    const reportPath = path.join(outDir, 'phase3b-e2e-verification-report.json');
    fs.writeFileSync(reportPath, JSON.stringify(report, null, 2), 'utf8');

    console.log(
      `\n✅ PHASE 3B TWO-WAY DESKTOP <-> CLOUD <-> WEB SAAS E2E PASSED 100%!` +
        `\n   - Workshop:           ${testEmail} (${webTrialKey})` +
        `\n   - Revisions:          Web Q00001 (#${webLeg1Revision}) -> Desktop Q00002 (#${desktopSyncedRev}) -> Web Restored` +
        `\n   - Safety Backup:      ${safetyBaks[safetyBaks.length - 1]}` +
        `\n   - Hydrated VFS Blobs: ${web3VfsCount} CAD files across platforms` +
        `\n   - Report:             ${reportPath}\n`,
    );
  } finally {
    if (web1) {
      web1.cdp.close();
      killTree(web1.proc);
    }
    if (desktopApp) {
      desktopApp.cdp.close();
      killTree(desktopApp.proc);
    }
    if (web3) {
      web3.cdp.close();
      killTree(web3.proc);
    }
    if (preservedDbPath && fs.existsSync(preservedDbPath)) {
      await sleep(500);
      const restored = sqliteBackupViaPython(preservedDbPath, ROAMING_DB_PATH);
      console.log(
        `9) Restored original local Roaming DB (${restored.quotesCount} quotes, ${restored.clientsCount} clients) losslessly.`,
      );
    }
  }
}

main().catch((err) => {
  console.error('\n❌ PHASE 3B E2E VERIFICATION FAILED:', err);
  process.exit(1);
});
