import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const scriptsDir = path.resolve(__dirname, '..');
const rootDir = path.resolve(scriptsDir, '..');
const adminUiScript = path.join(scriptsDir, 'admin-ui.mjs');

const BROWSER_CANDIDATES = [
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
];

function findBrowserExecutable() {
  return BROWSER_CANDIDATES.find((p) => fs.existsSync(p)) || null;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getFreePort() {
  const srv = http.createServer();
  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  const { port } = srv.address();
  await new Promise((resolve) => srv.close(resolve));
  return port;
}

async function launchEdgeCdp(initialUrl) {
  const exe = findBrowserExecutable();
  if (!exe) return null;
  const port = await getFreePort();
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'smartcut-admin-dom-e2e-'));
  const proc = spawn(
    exe,
    [
      '--headless=new',
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${profileDir}`,
      '--window-size=1366,860',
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
      // Wait for browser CDP port
    }
    await sleep(200);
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

  let nextId = 1;
  const pending = new Map();
  const pageErrors = [];
  const cspViolations = [];

  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(String(ev.data));
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) {
        reject(new Error(`CDP error (${msg.error.code}): ${msg.error.message}`));
      } else {
        resolve(msg.result);
      }
    } else if (msg.method === 'Runtime.exceptionThrown') {
      pageErrors.push(
        msg.params?.exceptionDetails?.exception?.description ||
          msg.params?.exceptionDetails?.text ||
          'Unknown page error',
      );
    } else if (msg.method === 'Log.entryAdded') {
      const text = String(msg.params?.entry?.text || '');
      if (text.includes('Content Security Policy')) {
        cspViolations.push(text);
      }
    }
  });

  const send = (method, params = {}) => {
    const id = nextId++;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
  };

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Log.enable');

  const evaluate = async (expression) => {
    const res = await send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      throw new Error(
        res.exceptionDetails.exception?.description ||
          res.exceptionDetails.text ||
          'Browser eval exception',
      );
    }
    return res.result?.value;
  };

  const waitFor = async (expr, label, timeoutMs = 15_000) => {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      try {
        const val = await evaluate(expr);
        if (val) return val;
      } catch {
        // Ignore transient reload context
      }
      await sleep(150);
    }
    throw new Error(`Timed out waiting for: ${label}`);
  };

  return {
    send,
    evaluate,
    waitFor,
    pageErrors,
    cspViolations,
    async navigate(url) {
      await send('Page.navigate', { url });
      await sleep(300);
    },
    async close() {
      try { ws.close(); } catch {}
      try { proc.kill(); } catch {}
    },
  };
}

test('HIGH-08 — admin-ui.mjs blocks CSRF on /api/* and blocks sibling-prefix path traversal', async (t) => {
  let upstreamAdminHits = 0;
  const upstream = http.createServer((req, res) => {
    if (req.url === '/health') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
      return;
    }
    upstreamAdminHits += 1;
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ items: [], key: 'SCQ-MOCK-0001' }));
  });

  await new Promise((resolve) => upstream.listen(0, '127.0.0.1', resolve));
  const upstreamPort = upstream.address().port;

  // Create temporary sibling directory `admin-secret-sibling` to verify path.sep boundary
  const siblingDir = path.join(rootDir, 'admin-secret-sibling');
  const siblingFile = path.join(siblingDir, 'leak.txt');
  fs.mkdirSync(siblingDir, { recursive: true });
  fs.writeFileSync(siblingFile, 'TOP_SECRET_SIBLING_DATA', 'utf8');

  const uiPort = upstreamPort + 101;
  const child = spawn(process.execPath, [adminUiScript], {
    env: {
      ...process.env,
      ADMIN_SECRET: 'unit-test-only-placeholder',
      LICENSE_ADMIN_HOST: '127.0.0.1',
      LICENSE_ADMIN_PORT: String(uiPort),
      LICENSE_ADMIN_API_URL: `http://127.0.0.1:${upstreamPort}`,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  t.after(() => {
    child.kill();
    upstream.close();
    fs.rmSync(siblingDir, { recursive: true, force: true });
  });

  // Wait for server startup banner
  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('admin-ui startup timeout')), 5000);
    child.stdout.on('data', (chunk) => {
      if (String(chunk).includes('SmartCut License Admin:')) {
        clearTimeout(timeout);
        resolve();
      }
    });
    child.on('exit', (code) => {
      clearTimeout(timeout);
      reject(new Error(`admin-ui exited early: ${code}`));
    });
  });

  const baseUrl = `http://127.0.0.1:${uiPort}`;

  // 1. Cross-origin CSRF POST without X-Requested-With MUST be rejected (403) and NEVER hit upstream
  const csrfNoHeader = await fetch(`${baseUrl}/api/licenses`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: 'https://evil.example',
    },
    body: JSON.stringify({ email: 'attacker@evil.example', plan: 'yearly', days: 365, max_machines: 10 }),
  });
  assert.equal(csrfNoHeader.status, 403, 'Cross-origin POST must be blocked with 403');
  assert.equal(upstreamAdminHits, 0, 'CSRF request must never forward x-admin-secret upstream');

  // 2. Same-origin POST missing X-Requested-With header MUST also be rejected (403)
  const missingCustomHeader = await fetch(`${baseUrl}/api/licenses`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: baseUrl,
    },
    body: JSON.stringify({ email: 'a@b.c', plan: 'monthly', days: 30, max_machines: 1 }),
  });
  assert.equal(missingCustomHeader.status, 403, 'POST without X-Requested-With must be blocked');

  // 3. Sibling directory prefix traversal `/%2e%2e/admin-secret-sibling/leak.txt` and `/../admin-secret-sibling/leak.txt` MUST be blocked (403)
  for (const traversalPath of ['/%2e%2e/admin-secret-sibling/leak.txt', '/../admin-secret-sibling/leak.txt']) {
    const rawTraversalStatus = await new Promise((resolve, reject) => {
      const req = http.request(
        {
          host: '127.0.0.1',
          port: uiPort,
          method: 'GET',
          path: traversalPath,
        },
        (res) => {
          res.resume();
          resolve(res.statusCode);
        },
      );
      req.on('error', reject);
      req.end();
    });
    assert.equal(rawTraversalStatus, 403, `Sibling prefix traversal ${traversalPath} must return 403`);
  }

  // 4. DNS Rebinding GET with spoofed Host header + X-Requested-With MUST be blocked (403)
  const dnsRebindStatus = await new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port: uiPort,
        method: 'GET',
        path: '/api/licenses',
        headers: {
          host: `evil-rebind.example:${uiPort}`,
          'x-requested-with': 'SmartCutAdmin',
        },
      },
      (res) => {
        res.resume();
        resolve(res.statusCode);
      },
    );
    req.on('error', reject);
    req.end();
  });
  assert.equal(dnsRebindStatus, 403, 'DNS rebinding Host header must be rejected with 403');
  assert.equal(upstreamAdminHits, 0, 'DNS rebinding must never hit upstream Worker');

  // 5. Legitimate same-origin Admin UI request WITH X-Requested-With succeeds (200)
  const legitPost = await fetch(`${baseUrl}/api/licenses`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: baseUrl,
      'x-requested-with': 'SmartCutAdmin',
    },
    body: JSON.stringify({ email: 'customer@xuong.vn', plan: 'yearly', days: 365, max_machines: 1 }),
  });
  assert.equal(legitPost.status, 200);
  assert.equal(upstreamAdminHits, 1);

  // 6. PATCH /api/licenses/:key (Web SaaS trial_30d -> subscription_1y upgrade) enforces CSRF and proxies when valid
  const csrfPatch = await fetch(`${baseUrl}/api/licenses/SCQ-WEB-TEST-0001`, {
    method: 'PATCH',
    headers: {
      'content-type': 'application/json',
      origin: 'https://evil.example',
    },
    body: JSON.stringify({ plan: 'subscription_1y', days: 365 }),
  });
  assert.equal(csrfPatch.status, 403);
  assert.equal(upstreamAdminHits, 1);

  const legitPatch = await fetch(`${baseUrl}/api/licenses/SCQ-WEB-TEST-0001`, {
    method: 'PATCH',
    headers: {
      'content-type': 'application/json',
      origin: baseUrl,
      'x-requested-with': 'SmartCutAdmin',
    },
    body: JSON.stringify({ plan: 'subscription_1y', days: 365, revoked: false }),
  });
  assert.equal(legitPatch.status, 200);
  assert.equal(upstreamAdminHits, 2);
});

test('Real Browser DOM E2E — Local Admin UI, Desktop Admin UI & Hosted /admin preserve licenses.notes and max_machines across alternating upgrade/edit dialogs with 0 CSP errors', async (t) => {
  if (!findBrowserExecutable()) {
    t.skip('No Edge/Chrome executable installed in this environment');
    return;
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const INITIAL_NOTE = 'Web SaaS Trial (Chờ Zalo SC-7788) | SĐT: 0912345678';
  let currentNote = INITIAL_NOTE;
  let currentPlan = 'trial_pending';
  let currentMaxMachines = 3;
  const capturedPatchBodies = [];

  const adminDashboardSrc = fs.readFileSync(
    path.join(rootDir, 'src', 'handlers', 'adminDashboard.ts'),
    'utf8',
  );
  const htmlMatch = adminDashboardSrc.match(/const ADMIN_DASHBOARD_HTML = `([\s\S]*?)`;\s*export function serveAdminDashboard/);
  assert.ok(htmlMatch, 'Must locate ADMIN_DASHBOARD_HTML in adminDashboard.ts');
  const hostedAdminHtml = htmlMatch[1];

  const makeMockLead = (maxMachines = currentMaxMachines) => ({
    user_id: 'u-dom-1',
    workspace_id: 'ws-dom-1',
    company_name: 'Xưởng Cơ Khí DOM E2E',
    email: null,
    phone_e164: '+84912345678',
    phone_display: '0912345678',
    zalo_url: 'https://zalo.me/0912345678',
    zalo_verify_code: 'SC-7788',
    verify_method: 'zalo_manual',
    phone_verified_at: null,
    is_verified: false,
    lead_status: 'pending_zalo',
    effective_status: 'pending_zalo',
    sales_notes: '',
    license_key: 'SCQ-WEB-DOM-0001',
    license_plan: currentPlan,
    license_status: currentPlan === 'trial_pending' ? 'PendingZalo' : 'Active',
    license_issued_at: nowSec - 2 * 86400,
    license_expires_at: currentPlan === 'trial_pending' ? nowSec - 2 * 86400 : nowSec + 365 * 86400,
    license_revoked: false,
    license_max_machines: maxMachines,
    days_left: currentPlan === 'trial_pending' ? 0 : 365,
    is_expiring_soon: false,
    today_date_vn: '2026-11-28',
    today_quotes_used: 0,
    today_quotes_limit: 5,
    today_minicad_used: 0,
    today_minicad_limit: 5,
    unlimited: currentPlan !== 'trial_pending',
    total_quotes_created: 0,
    total_minicad_opens: 0,
    db_revision: 0,
    storage_used_bytes: 0,
    created_at: nowSec - 2 * 86400,
    last_login_at: nowSec - 2 * 86400,
    last_active_at: nowSec - 2 * 86400,
  });

  const makeMockLicense = (maxMachines = currentMaxMachines) => ({
    key: 'SCQ-WEB-DOM-0001',
    customer_email: '0912345678',
    customer_name: 'Xưởng Cơ Khí DOM E2E',
    plan: currentPlan,
    max_machines: maxMachines,
    issued_at: nowSec - 2 * 86400,
    expires_at: currentPlan === 'trial_pending' ? nowSec - 2 * 86400 : nowSec + 365 * 86400,
    revoked: 0,
    notes: currentNote,
  });

  // 1. Mock Upstream Worker (also serves hosted /admin HTML directly)
  const upstream = http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    if (url.pathname === '/admin') {
      res.writeHead(200, {
        'content-type': 'text/html; charset=utf-8',
        'content-security-policy':
          "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
      });
      res.end(hostedAdminHtml);
      return;
    }
    if (url.pathname === '/health') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
      return;
    }
    if (url.pathname === '/admin/saas-leads' && req.method === 'GET') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({
          items: [makeMockLead()],
          summary: { total: 1, pending_zalo: 1, hot_lead: 0, expiring_soon: 0, trial_active: 0, contacted: 0, paid: 0, expired: 0 },
          today_date_vn: '2026-11-28',
          server_time: nowSec,
        }),
      );
      return;
    }
    if (url.pathname === '/admin/licenses' && req.method === 'GET') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ items: [makeMockLicense()] }));
      return;
    }
    if (url.pathname === '/admin/feedback' && req.method === 'GET') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ items: [], summary: { total: 0, new_count: 0, crash_count: 0, feature_count: 0, bug_count: 0 } }));
      return;
    }
    if (url.pathname.startsWith('/admin/licenses/') && req.method === 'PATCH') {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      capturedPatchBodies.push(body);
      if (body.plan) currentPlan = body.plan;
      if (typeof body.max_machines === 'number') currentMaxMachines = body.max_machines;
      if (body.notes !== undefined) currentNote = body.notes;
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true, item: makeMockLicense() }));
      return;
    }
    res.writeHead(404, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: 'not_found' }));
  });
  await new Promise((resolve) => upstream.listen(0, '127.0.0.1', resolve));
  const upstreamPort = upstream.address().port;

  // 2. Start real `scripts/admin-ui.mjs` Local Admin server pointing to mock upstream
  const localUiPort = await getFreePort();
  const localAdminProc = spawn(process.execPath, [adminUiScript], {
    env: {
      ...process.env,
      ADMIN_SECRET: 'dom-e2e-test-secret',
      LICENSE_ADMIN_HOST: '127.0.0.1',
      LICENSE_ADMIN_PORT: String(localUiPort),
      LICENSE_ADMIN_API_URL: `http://127.0.0.1:${upstreamPort}`,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  // 3. Static server for `license-admin-desktop/dist` enforcing exact Tauri strict CSP + same-origin Tauri invoke shim
  const desktopDistDir = path.resolve(rootDir, '..', 'license-admin-desktop', 'dist');
  const tauriConf = JSON.parse(
    fs.readFileSync(
      path.resolve(rootDir, '..', 'license-admin-desktop', 'src-tauri', 'tauri.conf.json'),
      'utf8',
    ),
  );
  const desktopCsp = tauriConf.app.security.csp;
  const desktopShimScript = `
    window.__CAPTURED_TAURI_UPDATES__ = [];
    let __deskNote = ${JSON.stringify(INITIAL_NOTE)};
    let __deskPlan = 'trial_pending';
    let __deskMax = 3;
    window.__TAURI__ = {
      core: {
        async invoke(cmd, args) {
          if (cmd === 'admin_get_config') return { server_url: 'https://smartcut-license.truyentungoc.workers.dev', has_secret: true };
          if (cmd === 'admin_health') return { ok: true };
          if (cmd === 'admin_list_feedback') return { items: [], summary: { total: 0, new_count: 0, crash_count: 0, feature_count: 0, bug_count: 0 } };
          if (cmd === 'admin_list_saas_leads') {
            return {
              items: [{
                user_id: 'u-dom-1',
                company_name: 'Xưởng Desktop DOM E2E',
                phone_display: '0912345678',
                zalo_url: 'https://zalo.me/0912345678',
                zalo_verify_code: 'SC-7788',
                is_verified: false,
                lead_status: 'pending_zalo',
                effective_status: 'pending_zalo',
                sales_notes: '',
                license_key: 'SCQ-WEB-DOM-0001',
                license_plan: __deskPlan,
                license_status: __deskPlan === 'trial_pending' ? 'PendingZalo' : 'Active',
                license_revoked: false,
                license_max_machines: __deskMax,
                days_left: __deskPlan === 'trial_pending' ? 0 : 365,
                is_expiring_soon: false,
                today_quotes_used: 0,
                today_quotes_limit: 5,
                today_minicad_used: 0,
                today_minicad_limit: 5,
                unlimited: __deskPlan !== 'trial_pending',
                total_quotes_created: 0,
                total_minicad_opens: 0,
                created_at: ${nowSec - 2 * 86400},
              }],
              summary: { total: 1, pending_zalo: 1, hot_lead: 0, expiring_soon: 0, paid: 0 },
            };
          }
          if (cmd === 'admin_list_licenses') {
            return {
              items: [{
                key: 'SCQ-WEB-DOM-0001',
                customer_email: '0912345678',
                customer_name: 'Xưởng Desktop DOM E2E',
                plan: __deskPlan,
                max_machines: __deskMax,
                issued_at: ${nowSec - 2 * 86400},
                expires_at: ${nowSec - 2 * 86400},
                revoked: 0,
                notes: __deskNote,
              }],
            };
          }
          if (cmd === 'admin_update_license') {
            window.__CAPTURED_TAURI_UPDATES__.push(structuredClone(args.input));
            if (args.input.plan) __deskPlan = args.input.plan;
            if (typeof args.input.max_machines === 'number') __deskMax = args.input.max_machines;
            if (args.input.notes !== null && args.input.notes !== undefined) {
              __deskNote = args.input.notes;
            }
            return { ok: true };
          }
          return { ok: true };
        },
      },
    };
  `;

  const desktopSrv = http.createServer((req, res) => {
    const reqPath = new URL(req.url || '/', 'http://127.0.0.1').pathname;
    if (reqPath === '/__tauri_mock__.js') {
      res.writeHead(200, {
        'content-type': 'text/javascript; charset=utf-8',
        'content-security-policy': desktopCsp,
      });
      res.end(desktopShimScript);
      return;
    }
    const rel = reqPath === '/' ? 'index.html' : reqPath.replace(/^\/+/, '');
    const target = path.join(desktopDistDir, rel);
    if (!fs.existsSync(target)) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    let body = fs.readFileSync(target);
    let ctype = 'application/octet-stream';
    if (rel.endsWith('.html')) {
      ctype = 'text/html; charset=utf-8';
      body = Buffer.from(
        body
          .toString('utf8')
          .replace(
            '<script src="./app.js" type="module"></script>',
            '<script src="/__tauri_mock__.js"></script><script src="./app.js" type="module"></script>',
          ),
        'utf8',
      );
    } else if (rel.endsWith('.js')) {
      ctype = 'text/javascript; charset=utf-8';
    } else if (rel.endsWith('.css')) {
      ctype = 'text/css; charset=utf-8';
    }
    res.writeHead(200, {
      'content-type': ctype,
      'content-security-policy': desktopCsp,
    });
    res.end(body);
  });
  await new Promise((resolve) => desktopSrv.listen(0, '127.0.0.1', resolve));
  const desktopPort = desktopSrv.address().port;

  let browser = null;
  t.after(async () => {
    await browser?.close();
    localAdminProc.kill();
    upstream.close();
    desktopSrv.close();
  });

  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('local admin-ui startup timeout')), 5000);
    localAdminProc.stdout.on('data', (chunk) => {
      if (String(chunk).includes('SmartCut License Admin:')) {
        clearTimeout(timeout);
        resolve();
      }
    });
    localAdminProc.on('exit', (code) => {
      clearTimeout(timeout);
      reject(new Error(`local admin-ui exited early: ${code}`));
    });
  });

  // === PART A: Real Browser DOM E2E on Local Admin UI (`license-server/admin/app.js`) ===
  browser = await launchEdgeCdp(`http://127.0.0.1:${localUiPort}/`);
  await browser.waitFor(
    `Boolean(document.querySelector('[data-upgrade-lead="u-dom-1"]'))`,
    'Local Admin UI CRM lead row',
  );

  // A1: Click "Nâng cấp Trả phí" -> leave notes EMPTY -> submit -> wire JSON MUST NOT include "notes" & original notes preserved!
  const localUpgradeState = await browser.evaluate(`(() => {
    document.querySelector('[data-upgrade-lead="u-dom-1"]').click();
    const form = document.querySelector('#editLicenseForm');
    return {
      mode: form.dataset.mode,
      notesValue: form.elements.notes.value,
      notesPlaceholder: form.elements.notes.placeholder,
      maxMachines: form.elements.max_machines.value,
    };
  })()`);
  assert.equal(localUpgradeState.mode, 'upgrade');
  assert.equal(localUpgradeState.notesValue, '');
  assert.equal(localUpgradeState.maxMachines, '3');
  assert.match(localUpgradeState.notesPlaceholder, /giữ nguyên ghi chú gốc/i);

  await browser.evaluate(`document.querySelector('#editLicenseForm').requestSubmit()`);
  await browser.waitFor(
    `!document.querySelector('#editLicenseDialog').open`,
    'Local Admin upgrade dialog close',
  );
  assert.equal(capturedPatchBodies.length, 1);
  assert.equal('notes' in capturedPatchBodies[0], false, 'Local Admin upgrade with blank notes MUST omit notes from JSON payload');
  assert.equal(capturedPatchBodies[0].max_machines, 3);
  assert.equal(currentNote, INITIAL_NOTE);

  // A2: Switch to Licenses tab -> check `trial_pending` display & open "Gia hạn / Sửa" -> intentionally clear notes -> wire JSON MUST send `notes: ""`!
  currentPlan = 'trial_pending';
  await browser.evaluate(`document.querySelector('#refreshBtn').click()`);
  await sleep(250);
  await browser.evaluate(`document.querySelector('#tabLicensesBtn').click()`);
  const pendingRowText = await browser.waitFor(
    `document.querySelector('#licenseRows')?.textContent?.includes('SCQ-WEB-DOM-0001') ? document.querySelector('#licenseRows').textContent : ''`,
    'Local Admin license row',
  );
  assert.match(pendingRowText, /Chờ duyệt Zalo/);
  assert.match(pendingRowText, /chờ kích hoạt/);
  assert.doesNotMatch(pendingRowText, /quá hạn/);

  const localEditState = await browser.evaluate(`(() => {
    document.querySelector('[data-edit-key="SCQ-WEB-DOM-0001"]').click();
    const form = document.querySelector('#editLicenseForm');
    const prefilled = form.elements.notes.value;
    const mode = form.dataset.mode;
    form.elements.notes.value = '';
    form.requestSubmit();
    return { mode, prefilled };
  })()`);
  assert.equal(localEditState.mode, 'edit');
  assert.equal(localEditState.prefilled, INITIAL_NOTE);
  await browser.waitFor(
    `!document.querySelector('#editLicenseDialog').open`,
    'Local Admin edit dialog close',
  );
  assert.equal(capturedPatchBodies.length, 2);
  assert.equal(capturedPatchBodies[1].notes, '', 'Intentional blank in edit mode MUST send notes: ""');
  assert.equal(currentNote, '');

  // A3: Switch back to Leads tab -> upgrade with explicit notes -> wire JSON sends exact new note
  await browser.evaluate(`document.querySelector('#tabLeadsBtn').click()`);
  await browser.evaluate(`(() => {
    document.querySelector('[data-upgrade-lead="u-dom-1"]').click();
    const form = document.querySelector('#editLicenseForm');
    form.elements.notes.value = 'Đã CK gói 1 năm VietQR';
    form.requestSubmit();
  })()`);
  await browser.waitFor(
    `!document.querySelector('#editLicenseDialog').open`,
    'Local Admin explicit note upgrade close',
  );
  assert.equal(capturedPatchBodies.length, 3);
  assert.equal(capturedPatchBodies[2].notes, 'Đã CK gói 1 năm VietQR');

  // === PART B: Real Browser DOM E2E on `license-admin-desktop/dist/` under exact Tauri strict CSP ===
  await browser.navigate(`http://127.0.0.1:${desktopPort}/`);
  await browser.waitFor(
    `Boolean(document.querySelector('[data-upgrade-lead="u-dom-1"]'))`,
    'Desktop Admin UI CRM lead row',
  );

  // B1: openUpgradeLead with blank notes -> invokes `admin_update_license` with `notes: null` (omitted by Rust build_update_license_body)
  await browser.evaluate(`(() => {
    document.querySelector('[data-upgrade-lead="u-dom-1"]').click();
    document.querySelector('#editLicenseForm').requestSubmit();
  })()`);
  await browser.waitFor(
    `window.__CAPTURED_TAURI_UPDATES__?.length === 1`,
    'Desktop Admin first update invoke',
  );

  // B2: openEditLicense -> intentionally clear notes -> invokes `admin_update_license` with `notes: ""`
  await browser.evaluate(`document.querySelector('#tabLicensesBtn').click()`);
  await browser.waitFor(
    `Boolean(document.querySelector('[data-edit-key="SCQ-WEB-DOM-0001"]'))`,
    'Desktop Admin edit button',
  );
  await browser.evaluate(`(() => {
    document.querySelector('[data-edit-key="SCQ-WEB-DOM-0001"]').click();
    const form = document.querySelector('#editLicenseForm');
    form.elements.notes.value = '';
    form.requestSubmit();
  })()`);
  await browser.waitFor(
    `window.__CAPTURED_TAURI_UPDATES__?.length === 2`,
    'Desktop Admin second update invoke',
  );

  // B3: openUpgradeLead with explicit note -> invokes `admin_update_license` with `notes: "Đã CK 1 năm"`
  await browser.evaluate(`document.querySelector('#tabLeadsBtn').click()`);
  await browser.evaluate(`(() => {
    document.querySelector('[data-upgrade-lead="u-dom-1"]').click();
    const form = document.querySelector('#editLicenseForm');
    form.elements.notes.value = 'Đã CK 1 năm';
    form.requestSubmit();
  })()`);
  await browser.waitFor(
    `window.__CAPTURED_TAURI_UPDATES__?.length === 3`,
    'Desktop Admin third update invoke',
  );

  const desktopUpdates = await browser.evaluate(`window.__CAPTURED_TAURI_UPDATES__`);
  assert.equal(desktopUpdates[0].notes, null, 'Desktop upgrade with blank notes MUST send notes: null');
  assert.equal(desktopUpdates[0].max_machines, 3);
  assert.equal(desktopUpdates[1].notes, '', 'Desktop edit with intentionally cleared notes MUST send notes: ""');
  assert.equal(desktopUpdates[2].notes, 'Đã CK 1 năm');

  // === PART C: Hosted `/admin` Dashboard preserves `max_machines: 5` and omits `notes` when blank ===
  currentMaxMachines = 5;
  currentNote = INITIAL_NOTE;
  await browser.navigate(`http://127.0.0.1:${upstreamPort}/admin`);
  await browser.waitFor(`Boolean(document.querySelector('#secretInput'))`, 'Hosted /admin gate');
  await browser.evaluate(`(() => {
    document.querySelector('#secretInput').value = 'dom-e2e-test-secret';
    document.querySelector('#authForm').requestSubmit();
  })()`);
  await browser.waitFor(
    `Boolean(document.querySelector('[data-upgrade-key="SCQ-WEB-DOM-0001"]'))`,
    'Hosted /admin CRM upgrade button',
  );
  const hostedMaxVal = await browser.evaluate(`(() => {
    document.querySelector('[data-upgrade-key="SCQ-WEB-DOM-0001"]').click();
    const form = document.querySelector('#upgradeForm');
    const maxVal = form.elements.max_machines.value;
    form.requestSubmit();
    return maxVal;
  })()`);
  assert.equal(hostedMaxVal, '5', 'Hosted /admin openUpgrade MUST preserve max_machines=5 instead of downgrading to 1');
  await browser.waitFor(
    `!document.querySelector('#upgradeDialog').open`,
    'Hosted /admin upgrade dialog close',
  );
  const hostedPatch = capturedPatchBodies[capturedPatchBodies.length - 1];
  assert.equal(hostedPatch.max_machines, 5);
  assert.equal('notes' in hostedPatch, false, 'Hosted /admin upgrade with blank notes MUST omit notes');
  assert.equal(currentNote, INITIAL_NOTE);

  assert.deepEqual(browser.pageErrors, [], `Expected 0 page errors, got: ${browser.pageErrors.join('; ')}`);
  assert.deepEqual(browser.cspViolations, [], `Expected 0 CSP violations, got: ${browser.cspViolations.join('; ')}`);
});
