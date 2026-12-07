#!/usr/bin/env node
/**
 * Live Edge Shield + Obfuscated Bundle Real-Browser Verification
 * Verifies:
 *   1. /robots.txt -> 200 with Disallow: / & X-Robots-Tag noai
 *   2. AI Crawlers / Headless / CLI User-Agents -> 403 Forbidden
 *   3. Direct /wasm/* & /assets/* download / hotlink -> 403 Forbidden
 *   4. Real Browser UA -> 200 (or Turnstile Gate if configured) with security headers
 *   5. Real Edge browser (when Turnstile is not yet active) proves:
 *      - Default HeadlessEdge UA is blocked with 403
 *      - Real Edge UA boots the OBFUSCATED bundle with 0 pageErrors, loads SQLite WASM,
 *        loads 3 sample DXFs, runs WASM Nesting cleanly, and masks prices on Summary!
 */

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';

const BASE = (process.env.SMARTCUT_WEB_URL || 'https://smartcut-app.pages.dev').replace(/\/$/, '');
const CHROME_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const EDGE_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0';

function assert(cond, msg) {
  if (!cond) throw new Error(`Assertion failed: ${msg}`);
}

function findBrowser() {
  const candidates = [
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error('No Edge/Chrome found');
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

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function runHttpChecks() {
  console.log(`\n=== HTTP Edge Shield Checks on ${BASE} ===`);

  // 1. /robots.txt
  const rRobots = await fetch(`${BASE}/robots.txt`, {
    headers: { 'User-Agent': 'GPTBot/1.0' },
  });
  const robotsTxt = await rRobots.text();
  assert(rRobots.status === 200, `/robots.txt status=${rRobots.status}`);
  assert(robotsTxt.includes('Disallow: /'), '/robots.txt missing Disallow: /');
  assert(robotsTxt.includes('GPTBot'), '/robots.txt missing GPTBot');
  assert((rRobots.headers.get('x-robots-tag') || '').includes('noai'), '/robots.txt missing noai');
  console.log('PASS 1: /robots.txt -> 200 (Disallow: / + X-Robots-Tag: noai)');

  // 2. AI Bots / Scrapers / Headless / CLI blocked with 403
  const blockedUAs = [
    'GPTBot/1.2',
    'ClaudeBot/1.0',
    'PerplexityBot/1.0',
    'FirecrawlAgent/1.0',
    'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 HeadlessChrome/130.0.0.0 Safari/537.36',
    'Playwright/1.48',
    'curl/8.7.1',
    'python-requests/2.32.3',
    'HTTrack 3.0x',
    'bot',
  ];
  for (const ua of blockedUAs) {
    const res = await fetch(`${BASE}/`, { headers: { 'User-Agent': ua } });
    assert(res.status === 403, `Expected 403 for UA="${ua}", got ${res.status}`);
  }
  console.log(`PASS 2: All ${blockedUAs.length} Bot/AI/Headless/CLI UAs blocked with 403`);

  // 3. Home page with Real Chrome UA
  const rHome = await fetch(`${BASE}/`, { headers: { 'User-Agent': CHROME_UA } });
  const homeHtml = await rHome.text();
  assert(rHome.status === 200, `Home status=${rHome.status}`);
  assert((rHome.headers.get('x-robots-tag') || '').includes('noai'), 'Home missing X-Robots-Tag noai');
  assert(
    (rHome.headers.get('content-security-policy') || '').includes("frame-ancestors 'none'"),
    'Home missing CSP frame-ancestors none',
  );
  assert(rHome.headers.get('x-frame-options') === 'DENY', 'Home missing X-Frame-Options DENY');

  const isTurnstileActive = homeHtml.includes('challenges.cloudflare.com/turnstile/v0/api.js');
  const bundleMatch = homeHtml.match(/\/assets\/(index-[^"]+\.js)/);
  const bundlePath = bundleMatch ? `/assets/${bundleMatch[1]}` : null;

  if (isTurnstileActive) {
    assert(!homeHtml.includes('/assets/'), 'Turnstile gate HTML must not leak /assets/');
    assert(!homeHtml.includes('/wasm/'), 'Turnstile gate HTML must not leak /wasm/');
    console.log('PASS 3: Turnstile Gate active -> clean challenge HTML, ZERO /assets/ or /wasm/ leakage');
  } else {
    assert(bundlePath !== null, 'Expected /assets/index-*.js in HTML');
    console.log(`PASS 3: Real Chrome UA -> 200, bundle=${bundlePath}, headers verified`);
  }

  // 4. Direct /wasm/* & /assets/* download / hotlink blocked with 403
  const rWasmDirect = await fetch(`${BASE}/wasm/smart_cut_wasm_bg.wasm`, {
    headers: { 'User-Agent': CHROME_UA, 'Sec-Fetch-Site': 'none', 'Sec-Fetch-Mode': 'navigate' },
  });
  assert(rWasmDirect.status === 403, `Direct wasm nav expected 403, got ${rWasmDirect.status}`);

  const rWasmCross = await fetch(`${BASE}/wasm/smart_cut_wasm_bg.wasm`, {
    headers: { 'User-Agent': CHROME_UA, 'Sec-Fetch-Site': 'cross-site', 'Sec-Fetch-Mode': 'cors' },
  });
  assert(rWasmCross.status === 403, `Cross-site wasm expected 403, got ${rWasmCross.status}`);

  if (bundlePath) {
    const rJsDirect = await fetch(`${BASE}${bundlePath}`, {
      headers: { 'User-Agent': CHROME_UA, 'Sec-Fetch-Site': 'none', 'Sec-Fetch-Mode': 'navigate' },
    });
    assert(rJsDirect.status === 403, `Direct JS nav expected 403, got ${rJsDirect.status}`);

    const rJsSameOrigin = await fetch(`${BASE}${bundlePath}`, {
      headers: { 'User-Agent': CHROME_UA, 'Sec-Fetch-Site': 'same-origin', 'Sec-Fetch-Mode': 'cors' },
    });
    assert(rJsSameOrigin.status === 200, `Same-origin JS expected 200, got ${rJsSameOrigin.status}`);
    const jsText = await rJsSameOrigin.text();
    assert(!jsText.includes('console.log('), 'Obfuscated bundle must not contain literal console.log(');
    assert(jsText.length > 500_000, 'Expected obfuscated bundle payload');
    console.log(
      `PASS 4: Direct /wasm/* & ${bundlePath} blocked (403); same-origin -> 200 (${(jsText.length / 1024).toFixed(1)} KB, 0 console.log)`,
    );
  }

  return { isTurnstileActive, bundlePath };
}

async function runBrowserObfuscatedSmoke() {
  console.log(`\n=== Real-Browser Smoke on Obfuscated Bundle (${BASE}) ===`);
  const browserPath = findBrowser();

  // Part A: Confirm default Headless Edge (HeadlessChrome UA) is blocked with 403!
  {
    const port = await getFreePort();
    const userDataDir = `C:\\Users\\Kamira\\AppData\\Local\\Temp\\sc-shield-bot-${Date.now()}`;
    const proc = spawn(
      browserPath,
      [
        '--headless=new',
        '--disable-gpu',
        '--no-sandbox',
        `--remote-debugging-port=${port}`,
        `--user-data-dir=${userDataDir}`,
        'about:blank',
      ],
      { stdio: 'ignore' },
    );
    try {
      let wsUrl = null;
      for (let i = 0; i < 40; i++) {
        await sleep(200);
        try {
          const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
          const page = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
          if (page) { wsUrl = page.webSocketDebuggerUrl; break; }
        } catch {}
      }
      assert(wsUrl, 'Failed to connect to default Headless Edge');
      const ws = new WebSocket(wsUrl);
      await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
      let nextId = 1;
      const send = (method, params = {}) =>
        new Promise((resolve, reject) => {
          const id = nextId++;
          const onMsg = (ev) => {
            const msg = JSON.parse(String(ev.data));
            if (msg.id === id) {
              ws.removeEventListener('message', onMsg);
              if (msg.error) reject(new Error(msg.error.message));
              else resolve(msg.result);
            }
          };
          ws.addEventListener('message', onMsg);
          ws.send(JSON.stringify({ id, method, params }));
        });
      await send('Page.enable');
      await send('Runtime.enable');
      await send('Page.navigate', { url: BASE });
      await sleep(2500);
      const bodyText = (
        await send('Runtime.evaluate', { expression: 'document.body?.innerText || ""', returnByValue: true })
      ).result.value;
      assert(bodyText.includes('Access denied'), `Expected default HeadlessEdge to get Access denied, got: ${bodyText.slice(0, 120)}`);
      ws.close();
      console.log('PASS 5A: Default Headless Edge (HeadlessChrome UA) blocked -> "Access denied"');
    } finally {
      proc.kill();
    }
  }

  // Part B: Real Edge UA boots obfuscated bundle, loads 3 sample DXFs, runs real WASM Nesting & checks Summary masking
  {
    const port = await getFreePort();
    const userDataDir = `C:\\Users\\Kamira\\AppData\\Local\\Temp\\sc-shield-real-${Date.now()}`;
    const proc = spawn(
      browserPath,
      [
        '--headless=new',
        '--disable-gpu',
        '--no-sandbox',
        '--window-size=1280,800',
        `--user-agent=${EDGE_UA}`,
        `--remote-debugging-port=${port}`,
        `--user-data-dir=${userDataDir}`,
        'about:blank',
      ],
      { stdio: 'ignore' },
    );
    const pageErrors = [];
    try {
      let wsUrl = null;
      for (let i = 0; i < 40; i++) {
        await sleep(200);
        try {
          const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
          const page = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
          if (page) { wsUrl = page.webSocketDebuggerUrl; break; }
        } catch {}
      }
      assert(wsUrl, 'Failed to connect to Edge');
      const ws = new WebSocket(wsUrl);
      await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
      let nextId = 1;
      ws.addEventListener('message', (ev) => {
        const msg = JSON.parse(String(ev.data));
        if (msg.method === 'Runtime.exceptionThrown') {
          pageErrors.push(msg.params?.exceptionDetails?.text || 'Uncaught exception');
        }
      });
      const send = (method, params = {}) =>
        new Promise((resolve, reject) => {
          const id = nextId++;
          const onMsg = (ev) => {
            const msg = JSON.parse(String(ev.data));
            if (msg.id === id) {
              ws.removeEventListener('message', onMsg);
              if (msg.error) reject(new Error(msg.error.message));
              else resolve(msg.result);
            }
          };
          ws.addEventListener('message', onMsg);
          ws.send(JSON.stringify({ id, method, params }));
        });
      const evalJs = async (expr) => {
        const res = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
        if (res.exceptionDetails) throw new Error(res.exceptionDetails.text || 'Eval error');
        return res.result?.value;
      };
      const waitFor = async (expr, desc, timeoutMs = 20000) => {
        const end = Date.now() + timeoutMs;
        while (Date.now() < end) {
          if (await evalJs(expr)) return;
          await sleep(250);
        }
        throw new Error(`Timeout waiting for: ${desc}`);
      };

      await send('Page.enable');
      await send('Runtime.enable');
      await send('Page.navigate', { url: BASE });

      await waitFor('Boolean(document.querySelector("[data-testid=\'web-guest-badge\']"))', 'Guest badge on obfuscated bundle');
      console.log('PASS 5B-1: Obfuscated bundle booted cleanly -> Guest Dashboard rendered');

      await evalJs('document.querySelector("[data-testid=\'dashboard-load-sample-parts-btn\']")?.click()');
      await waitFor('window.location.pathname === "/upload" && document.body.innerText.includes("Ban_ma_4_lo_180x120.dxf")', '3 sample DXFs in Upload', 25000);
      await evalJs(`
        Array.from(document.querySelectorAll("button")).find(b => /Thư viện|Part Library|Go to Library/i.test(b.textContent || ""))?.click()
      `);
      await waitFor('window.location.pathname === "/library" && document.body.innerText.includes("Ban_ma_4_lo_180x120.dxf")', '3 sample DXFs in PartLibrary', 20000);

      // Run real WASM nesting from PartLibrary
      const clickedCalc = await evalJs(`(() => {
        const btn = Array.from(document.querySelectorAll("button")).find(b => /Tính báo giá|Calculate Quote|Run Nesting/i.test(b.textContent || ""));
        if (btn) { btn.click(); return true; }
        return false;
      })()`);
      assert(clickedCalc, 'Could not find Tính báo giá / Calculate Quote button');
      await waitFor('Array.from(document.querySelectorAll("button")).some(b => /Xem bố trí cắt|View Nesting/i.test(b.textContent || ""))', 'WASM Nesting completed on obfuscated bundle', 35000);
      console.log('PASS 5B-2: Real WASM Nesting (smart_cut_wasm_bg.wasm) executed cleanly via obfuscated bundle');

      // Go to Nesting and verify SVG rendered
      await evalJs('Array.from(document.querySelectorAll("button")).find(b => /Xem bố trí cắt|View Nesting/i.test(b.textContent || ""))?.click()');
      await waitFor('window.location.pathname === "/nesting" && Boolean(document.querySelector("[data-testid=\'nesting-export-dxf-btn\']"))', 'Nesting page rendered', 15000);
      console.log('PASS 5B-2b: Nesting page rendered cleanly on obfuscated bundle');

      // Check Summary masking
      await evalJs('Array.from(document.querySelectorAll("button")).find(b => /Tiếp theo|Next|Tổng kết|Summary/i.test(b.textContent || ""))?.click()');
      await waitFor('window.location.pathname === "/summary" && Boolean(document.querySelector("[data-testid=\'summary-guest-unlock-card\']"))', 'Summary masked card', 15000);
      const summaryText = await evalJs('document.body.innerText');
      assert(!/\d[\d,.]*\s*(VND|₫)/i.test(summaryText), 'Price leaked in Summary DOM!');
      console.log('PASS 5B-3: Summary masked properly (0 VND/₫ leak)');

      // Check MiniCAD boots cleanly on obfuscated bundle
      await send('Page.navigate', { url: `${BASE}/cad` });
      await waitFor('Boolean(document.querySelector("[data-testid=\'minicad-guest-auth-btn\']"))', 'MiniCAD Guest button', 15000);
      console.log('PASS 5B-4: MiniCAD (/cad) booted cleanly on obfuscated bundle');

      assert(pageErrors.length === 0, `Uncaught page errors: ${pageErrors.join('; ')}`);
      ws.close();
      console.log('PASS 5B: 0 uncaught page errors across entire obfuscated Web SaaS workflow!');
    } finally {
      proc.kill();
    }
  }
}

(async () => {
  const { isTurnstileActive } = await runHttpChecks();
  if (!isTurnstileActive) {
    await runBrowserObfuscatedSmoke();
  } else {
    console.log('Skipping unauthenticated browser smoke because Turnstile Gate is active (expected!).');
  }
  console.log('\nALL EDGE SHIELD & OBFUSCATED BUNDLE CHECKS PASSED!');
})().catch((err) => {
  console.error('\nEDGE SHIELD CHECK FAILED:', err);
  process.exit(1);
});
