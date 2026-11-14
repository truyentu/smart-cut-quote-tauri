import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const adminDir = path.join(rootDir, 'admin');

const HOST = process.env.LICENSE_ADMIN_HOST || '127.0.0.1';
const PORT = Number.parseInt(process.env.LICENSE_ADMIN_PORT || '8790', 10);
const API_URL = (process.env.LICENSE_ADMIN_API_URL || 'https://smartcut-license.truyentungoc.workers.dev').replace(/\/+$/, '');

function readDevVars() {
  const file = path.join(rootDir, '.dev.vars');
  if (!existsSync(file)) return {};
  const raw = readFileSync(file, 'utf8');
  const vars = {};
  for (const line of raw.split(/\r?\n/)) {
    const match = line.match(/^\s*([^#=\s]+)\s*=\s*(.*)\s*$/);
    if (!match) continue;
    vars[match[1]] = match[2].trim().replace(/^"(.*)"$/, '$1');
  }
  return vars;
}

const devVars = readDevVars();
const ADMIN_SECRET = process.env.ADMIN_SECRET || devVars.ADMIN_SECRET || '';

const contentTypes = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
};

function sendJson(res, status, data) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > 1024 * 1024) {
        reject(new Error('Request body too large'));
        req.destroy();
      }
    });
    req.on('end', () => resolve(body));
    req.on('error', reject);
  });
}

async function proxyWorker(req, res, workerPath) {
  if (!ADMIN_SECRET) {
    sendJson(res, 500, { error: 'ADMIN_SECRET is missing. Set it in environment or license-server/.dev.vars.' });
    return;
  }

  const body = ['POST', 'PUT', 'PATCH'].includes(req.method || '') ? await readBody(req) : undefined;
  const workerRes = await fetch(`${API_URL}${workerPath}`, {
    method: req.method,
    headers: {
      'content-type': 'application/json',
      'x-admin-secret': ADMIN_SECRET,
    },
    body,
  });
  const text = await workerRes.text();
  res.writeHead(workerRes.status, {
    'content-type': workerRes.headers.get('content-type') || 'application/json; charset=utf-8',
  });
  res.end(text);
}

async function serveStatic(req, res, pathname) {
  const cleanPath = pathname === '/' ? '/index.html' : pathname;
  const target = path.resolve(adminDir, `.${decodeURIComponent(cleanPath)}`);
  if (!target.startsWith(adminDir)) {
    sendJson(res, 403, { error: 'Forbidden' });
    return;
  }
  try {
    const data = await readFile(target);
    res.writeHead(200, { 'content-type': contentTypes[path.extname(target)] || 'application/octet-stream' });
    res.end(data);
  } catch {
    sendJson(res, 404, { error: 'Not found' });
  }
}

async function handle(req, res) {
  try {
    const url = new URL(req.url || '/', `http://${HOST}:${PORT}`);
    const { pathname } = url;

    if (pathname === '/api/health' && req.method === 'GET') {
      const workerRes = await fetch(`${API_URL}/health`);
      const text = await workerRes.text();
      res.writeHead(workerRes.status, {
        'content-type': workerRes.headers.get('content-type') || 'application/json; charset=utf-8',
      });
      res.end(text);
      return;
    }

    if (pathname === '/api/licenses' && (req.method === 'GET' || req.method === 'POST')) {
      await proxyWorker(req, res, '/admin/licenses');
      return;
    }

    const revokeMatch = pathname.match(/^\/api\/licenses\/([^/]+)\/revoke$/);
    if (revokeMatch && req.method === 'POST') {
      await proxyWorker(req, res, `/admin/licenses/${encodeURIComponent(decodeURIComponent(revokeMatch[1]))}/revoke`);
      return;
    }

    await serveStatic(req, res, pathname);
  } catch (err) {
    sendJson(res, 500, { error: err instanceof Error ? err.message : String(err) });
  }
}

function checkConfig() {
  const requiredFiles = ['index.html', 'styles.css', 'app.js'].map((file) => path.join(adminDir, file));
  const missing = requiredFiles.filter((file) => !existsSync(file));
  if (missing.length) {
    console.error(`Missing admin UI files:\n${missing.join('\n')}`);
    process.exit(1);
  }
  if (!ADMIN_SECRET) {
    console.error('ADMIN_SECRET missing. Put it in license-server/.dev.vars or set env ADMIN_SECRET.');
    process.exit(1);
  }
  console.log(`Admin UI config OK. API=${API_URL}`);
}

if (process.argv.includes('--check')) {
  checkConfig();
} else {
  checkConfig();
  const server = createServer(handle);
  server.on('error', (err) => {
    if (err && err.code === 'EADDRINUSE') {
      console.error(`Port ${HOST}:${PORT} is already in use. Close the old admin UI or set LICENSE_ADMIN_PORT.`);
      process.exit(1);
    }
    throw err;
  });
  server.listen(PORT, HOST, () => {
    console.log(`SmartCut License Admin: http://${HOST}:${PORT}`);
    console.log(`Proxy target: ${API_URL}`);
  });
}
