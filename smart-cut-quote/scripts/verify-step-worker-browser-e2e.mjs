#!/usr/bin/env node
/**
 * Real-Browser Headless Chromium/Edge E2E Verification for Milestone 2 `stepUnfold.worker.ts`
 *
 * Verifies against the compiled `dist/` bundle:
 *  1. Cold start inside a real Chromium Module Web Worker (`fetch` + `WebAssembly.instantiate` + SHA-256 IndexedDB write)
 *  2. Warm start in a 2nd fresh Web Worker (`0` `.wasm` HTTP re-fetches, direct IndexedDB `ArrayBuffer` hit)
 *  3. Self-healing recovery when cached IndexedDB WASM bytes are corrupted (`WebAssembly.instantiate` fallback -> `cache: 'reload'`)
 */

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(scriptDir, '..');
const repoRoot = path.resolve(appRoot, '..');
const distDir = path.join(appRoot, 'dist');
const fixturesDir = path.join(repoRoot, 'step-unfold-engine', 'tests', 'fixtures');
const outDir = path.join(repoRoot, 'debug_output', 'step-worker-browser-e2e');
fs.mkdirSync(outDir, { recursive: true });

const BROWSER_CANDIDATES = [
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
];

function findBrowserExecutable() {
  for (const p of BROWSER_CANDIDATES) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error('No Edge/Chrome executable found for browser E2E.');
}

function assert(cond, msg) {
  if (!cond) throw new Error(`Assertion failed: ${msg}`);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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

const MIME_BY_EXT = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.wasm': 'application/wasm',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

function startDistServer(port, counters) {
  const server = http.createServer((req, res) => {
    const reqUrl = new URL(req.url || '/', `http://127.0.0.1:${port}`);
    let pathname = decodeURIComponent(reqUrl.pathname);
    if (pathname === '/wasm/smart_cut_step_wasm.wasm') {
      counters.wasmFetches += 1;
    } else if (pathname === '/wasm/smart_cut_step_wasm.js') {
      counters.glueFetches += 1;
    }

    if (pathname === '/') pathname = '/index.html';
    const safeRel = pathname.replace(/^\/+/, '');
    let filePath = path.resolve(distDir, safeRel);
    if (!filePath.startsWith(distDir)) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }
    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      filePath = path.join(distDir, 'index.html');
    }

    const ext = path.extname(filePath).toLowerCase();
    const mime = MIME_BY_EXT[ext] || 'application/octet-stream';
    res.writeHead(200, {
      'Content-Type': mime,
      'Cache-Control': 'no-store',
    });
    fs.createReadStream(filePath).pipe(res);
  });

  return new Promise((resolve, reject) => {
    server.listen(port, '127.0.0.1', () => resolve(server));
    server.on('error', reject);
  });
}

async function connectCdp(cdpPort) {
  const deadline = Date.now() + 15_000;
  let wsUrl = null;
  while (Date.now() < deadline) {
    try {
      const listResp = await fetch(`http://127.0.0.1:${cdpPort}/json/list`);
      if (listResp.ok) {
        const targets = await listResp.json();
        const page = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
        if (page) {
          wsUrl = page.webSocketDebuggerUrl;
          break;
        }
      }
    } catch {
      // Wait for browser CDP port
    }
    await sleep(150);
  }
  assert(wsUrl, 'Failed to connect to headless Edge CDP target');

  const ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });

  let nextId = 1;
  const pending = new Map();
  const pageErrors = [];

  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(String(ev.data));
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message));
      else resolve(msg.result);
    } else if (msg.method === 'Runtime.exceptionThrown') {
      pageErrors.push(
        msg.params?.exceptionDetails?.exception?.description ||
          msg.params?.exceptionDetails?.text ||
          'Unknown runtime exception',
      );
    }
  });

  const send = (method, params = {}) => {
    const id = nextId++;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
  };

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
          'Eval failed',
      );
    }
    return res.result?.value;
  };

  await send('Page.enable');
  await send('Runtime.enable');
  return { ws, send, evaluate, pageErrors };
}

async function main() {
  const assetsDir = path.join(distDir, 'assets');
  assert(fs.existsSync(assetsDir), `Missing built dist/assets directory at ${assetsDir}`);
  const workerAsset = fs
    .readdirSync(assetsDir)
    .find((f) => f.startsWith('stepUnfold.worker') && f.endsWith('.js'));
  assert(workerAsset, 'Could not find built stepUnfold.worker-*.js in dist/assets');

  const counters = { wasmFetches: 0, glueFetches: 0 };
  const httpPort = await getFreePort();
  const cdpPort = await getFreePort();
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scq-step-worker-edge-'));

  const server = await startDistServer(httpPort, counters);
  const browserExe = findBrowserExecutable();
  const browserProc = spawn(
    browserExe,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-first-run',
      '--no-default-browser-check',
      `--remote-debugging-port=${cdpPort}`,
      `--user-data-dir=${userDataDir}`,
      `http://127.0.0.1:${httpPort}/`,
    ],
    { stdio: 'ignore' },
  );

  try {
    const cdp = await connectCdp(cdpPort);
    await sleep(400);

    const runWorkerUnfoldInBrowser = async (callId, fixtureName) => {
      const b64Step = fs.readFileSync(path.join(fixturesDir, fixtureName)).toString('base64');
      const reqJson = JSON.stringify({
        requestId: callId,
        stepFilePath: `vfs://e2e/${fixtureName}`,
        displayFileName: fixtureName,
        materialGroup: 'Mild Steel',
        densityKgPerDm3: 7.85,
        utsMpa: 420,
        hasDirectionalSurface: true,
        compensationMode: 'shop_bend_deduction',
        defaultKFactor: 0.38,
        shopRules: [],
        dxfExportVariant: 'cypcut_annotated',
      });

      return await cdp.evaluate(`(async () => {
        const bin = atob(${JSON.stringify(b64Step)});
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        const worker = new Worker('/assets/${workerAsset}', { type: 'module', credentials: 'same-origin' });
        try {
          const resp = await new Promise((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error('Worker timeout after 45s')), 45000);
            worker.onmessage = (e) => { clearTimeout(timer); resolve(e.data); };
            worker.onerror = (err) => { clearTimeout(timer); reject(new Error(err.message || 'Worker error')); };
            worker.postMessage({
              id: ${JSON.stringify(callId)},
              kind: 'unfold_step',
              stepBytes: bytes,
              requestJson: ${JSON.stringify(reqJson)}
            }, [bytes.buffer]);
          });
          if (!resp.ok) throw new Error(resp.error || 'Worker returned ok=false');
          const parsed = JSON.parse(resp.bundleJson);
          if (!parsed.ok) throw new Error(parsed.error || 'WASM bundle returned ok=false');
          return {
            uniqueParts: parsed.manifest.uniqueParts.map((p) => ({
              unfoldSuccess: p.unfoldSuccess,
              flatWidthMm: p.flatWidthMm,
              flatHeightMm: p.flatHeightMm,
              autoRippedSeamCount: p.meta.autoRippedSeamCount,
              effectiveBendStrokes: p.meta.effectiveBendStrokes
            })),
            fileCount: parsed.files.length
          };
        } finally {
          worker.terminate();
        }
      })()`);
    };

    // 1. Cold start: Worker #1 fetches /wasm/smart_cut_step_wasm.wasm & populates SHA-256 IndexedDB cache
    const coldRes = await runWorkerUnfoldInBrowser('cold-1', 'l_bracket_90deg.step');
    assert(coldRes.uniqueParts[0].unfoldSuccess === true, 'Cold worker unfold must succeed');
    assert(Math.abs(coldRes.uniqueParts[0].flatWidthMm - 140.0) <= 0.1, 'Cold worker width mismatch');
    assert(Math.abs(coldRes.uniqueParts[0].flatHeightMm - 106.6) <= 0.1, 'Cold worker height mismatch');
    assert(counters.wasmFetches === 1, `Expected 1 cold WASM fetch, got ${counters.wasmFetches}`);

    const idbSnap = await cdp.evaluate(`(async () => {
      const db = await new Promise((resolve, reject) => {
        const r = indexedDB.open('smartcut_step_wasm_cache_v1', 1);
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
      });
      try {
        const keys = await new Promise((resolve, reject) => {
          const tx = db.transaction('wasm_modules', 'readonly');
          const req = tx.objectStore('wasm_modules').getAllKeys();
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error);
        });
        const byteLen = await new Promise((resolve, reject) => {
          const tx = db.transaction('wasm_modules', 'readonly');
          const req = tx.objectStore('wasm_modules').get(keys[0]);
          req.onsuccess = () => resolve(req.result ? req.result.byteLength : 0);
          req.onerror = () => reject(req.error);
        });
        return { keys: keys.map(String), byteLen };
      } finally {
        db.close();
      }
    })()`);
    assert(
      idbSnap.keys.length === 1 && /^smart_cut_step_wasm_[0-9a-f]{16}$/.test(idbSnap.keys[0]),
      `Expected single SHA-256 versioned IndexedDB key, got ${JSON.stringify(idbSnap.keys)}`,
    );
    assert(idbSnap.byteLen > 10_000_000, `Expected >10MB cached WASM in IDB, got ${idbSnap.byteLen}`);
    console.log(`  PASS Cold Worker #1: unfolded 90° L-bracket & cached ${(idbSnap.byteLen / 1048576).toFixed(2)} MiB under ${idbSnap.keys[0]}`);

    // 2. Warm start: Worker #2 loads 12.82 MB WASM directly from IndexedDB with ZERO network re-fetch!
    const warmRes = await runWorkerUnfoldInBrowser('warm-2', 'closed_box_autorip.step');
    assert(warmRes.uniqueParts[0].unfoldSuccess === true, 'Warm worker unfold must succeed');
    assert(warmRes.uniqueParts[0].autoRippedSeamCount === 4, 'Warm worker auto-rip seam count must be 4');
    assert(Math.abs(warmRes.uniqueParts[0].flatWidthMm - 243.2) <= 0.15, 'Warm worker box width mismatch');
    assert(Math.abs(warmRes.uniqueParts[0].flatHeightMm - 203.2) <= 0.15, 'Warm worker box height mismatch');
    assert(
      counters.wasmFetches === 1,
      `Expected ZERO extra .wasm network fetches on warm Worker #2 (still 1), got ${counters.wasmFetches}`,
    );
    console.log('  PASS Warm Worker #2: unfolded 5-sided closed box with 0 .wasm HTTP fetches (100% IndexedDB hit)');

    // 3. Corrupted IndexedDB cache self-healing: poison cached entry with valid \0asm magic + truncated garbage
    await cdp.evaluate(`(async () => {
      const db = await new Promise((resolve, reject) => {
        const r = indexedDB.open('smartcut_step_wasm_cache_v1', 1);
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
      });
      try {
        const poisoned = new Uint8Array(70000);
        poisoned[0] = 0x00; poisoned[1] = 0x61; poisoned[2] = 0x73; poisoned[3] = 0x6d;
        poisoned[4] = 0x01; poisoned[8] = 0xff;
        await new Promise((resolve, reject) => {
          const tx = db.transaction('wasm_modules', 'readwrite');
          tx.objectStore('wasm_modules').put(poisoned.buffer, ${JSON.stringify(idbSnap.keys[0])});
          tx.oncomplete = () => resolve(true);
          tx.onerror = () => reject(tx.error);
        });
      } finally {
        db.close();
      }
    })()`);

    const healedRes = await runWorkerUnfoldInBrowser('heal-3', 'rotated_plate_35deg.step');
    assert(healedRes.uniqueParts[0].unfoldSuccess === true, 'Self-healed worker unfold must succeed');
    assert(Math.abs(healedRes.uniqueParts[0].flatWidthMm - 100.0) <= 0.05, 'Rotated plate OBB width mismatch');
    assert(Math.abs(healedRes.uniqueParts[0].flatHeightMm - 50.0) <= 0.05, 'Rotated plate OBB height mismatch');
    assert(
      counters.wasmFetches === 2,
      `Expected corrupted IDB entry to trigger exactly 1 reload fetch (total 2), got ${counters.wasmFetches}`,
    );
    assert(cdp.pageErrors.length === 0, `Unexpected browser runtime errors: ${cdp.pageErrors.join(' | ')}`);
    console.log('  PASS Self-Healing Worker #3: evicted corrupted IndexedDB WASM, reloaded cleanly, and computed 100x50 Minimum OBB');

    const report = {
      passed: true,
      workerAsset,
      cacheKey: idbSnap.keys[0],
      cachedWasmBytes: idbSnap.byteLen,
      wasmHttpFetchesAfterColdWarmHeal: counters.wasmFetches,
      coldResult: coldRes,
      warmResult: warmRes,
      healedResult: healedRes,
      timestamp: new Date().toISOString(),
    };
    fs.writeFileSync(path.join(outDir, 'report.json'), JSON.stringify(report, null, 2));
    console.log('\nALL REAL-BROWSER CHROMIUM WEB WORKER + INDEXEDDB STEP WASM E2E CHECKS PASSED 100%!');
    cdp.ws.close();
  } finally {
    try {
      browserProc.kill();
    } catch {}
    server.close();
  }
}

main().catch((err) => {
  console.error('\nSTEP WORKER BROWSER E2E FAILED:', err);
  process.exit(1);
});
