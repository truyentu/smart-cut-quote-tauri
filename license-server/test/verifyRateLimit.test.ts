import { afterEach, expect, it, vi } from 'vitest';
import { Hono } from 'hono';
import { verify } from '../src/handlers/verify';
import { activate } from '../src/handlers/activate';
import { submitFeedback, submitCrash } from '../src/handlers/feedback';

vi.mock('../src/lib/db', () => ({ getLicense: vi.fn(async () => null), audit: vi.fn(), getMachine: vi.fn(), touchMachine: vi.fn() }));

afterEach(() => vi.restoreAllMocks());

function harness() {
  let now = 1_800_000_100_000;
  let putCalls = 0;
  vi.spyOn(Date, 'now').mockImplementation(() => now);
  const values = new Map<string, { value: string; expires: number }>();
  const kv = {
    get: async (key: string) => {
      const entry = values.get(key);
      return entry && entry.expires > now ? entry.value : null;
    },
    put: async (key: string, value: string, options: { expirationTtl: number }) => {
      putCalls += 1;
      values.set(key, { value, expires: now + options.expirationTtl * 1000 });
    },
  };
  const app = new Hono<any>();
  app.post('/verify', verify);
  return {
    getPutCalls: () => putCalls,
    advance: (seconds: number) => { now += seconds * 1000; },
    request: () => app.request('/verify', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key: 'RATE-TEST', fingerprint: 'fp' }) }, { RATELIMIT: kv, DB: { prepare: () => ({ bind: () => ({ first: async () => null, run: async () => ({ success: true }) }) }) } }),
  };
}

it('allows periodic checks across windows without accumulating a permanent rate block', async () => {
  const test = harness();
  for (let i = 0; i < 25; i++) {
    // Invalid licenses still reach authentication and must remain refused.
    expect((await test.request()).status).toBe(403);
    test.advance(300);
  }
});

it('refuses request 21 in a window and recovers in the next window despite blocked retries', async () => {
  const test = harness();
  for (let i = 0; i < 20; i++) expect((await test.request()).status).toBe(403);
  expect((await test.request()).status).toBe(429);
  test.advance(300);
  expect((await test.request()).status).toBe(429);
  test.advance(300);
  expect((await test.request()).status).toBe(403);
});

it('stops calling KV.put once threshold is reached so blocked floods cannot exhaust daily KV writes (HIGH-03)', async () => {
  const test = harness();
  for (let i = 0; i < 20; i++) {
    expect((await test.request()).status).toBe(403);
  }
  const putsAtThreshold = test.getPutCalls();
  // Send 45 additional blocked requests from same IP (total 65 > 60 IP limit as well)
  for (let i = 0; i < 45; i++) {
    expect((await test.request()).status).toBe(429);
  }
  // Once IP limit (60) and key limit (20) are both reached, subsequent requests MUST do 0 KV writes!
  const putsAfterIpExhausted = test.getPutCalls();
  for (let i = 0; i < 20; i++) {
    expect((await test.request()).status).toBe(429);
  }
  expect(test.getPutCalls()).toBe(putsAfterIpExhausted);
  // And key limit never wrote past 20
  expect(putsAtThreshold).toBe(40); // 20 IP puts + 20 key puts
});

it('degrades gracefully without HTTP 500 when Cloudflare KV daily write quota is exhausted (HIGH-03)', async () => {
  const brokenKv = {
    get: async () => '0',
    put: async () => {
      throw new Error('KV put() limit exceeded for the day.');
    },
  };
  const mockDb = {
    prepare: () => ({
      bind: () => ({
        first: async () => null,
        run: async () => ({ success: true, meta: { changes: 0 } }),
      }),
    }),
  };

  const app = new Hono<any>();
  app.post('/verify', verify);
  app.post('/activate', activate);
  app.post('/feedback', submitFeedback);
  app.post('/crash', submitCrash);

  // /verify and /activate must NOT return HTTP 500; they proceed to DB check (403/404)
  const vRes = await app.request(
    '/verify',
    { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key: 'K', fingerprint: 'fp' }) },
    { RATELIMIT: brokenKv, DB: mockDb },
  );
  expect(vRes.status).toBe(403);

  const aRes = await app.request(
    '/activate',
    { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key: 'K', fingerprint: 'fp' }) },
    { RATELIMIT: brokenKv, DB: mockDb },
  );
  expect(aRes.status).toBe(404);

  // /feedback and /crash fail closed with 503/429 (never 500) to protect D1 & Telegram
  const fbRes = await app.request(
    '/feedback',
    { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ message: 'hello' }) },
    { RATELIMIT: brokenKv, DB: mockDb },
  );
  expect([429, 503]).toContain(fbRes.status);

  const crRes = await app.request(
    '/crash',
    { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ message: 'boom' }) },
    { RATELIMIT: brokenKv, DB: mockDb },
  );
  expect([429, 503]).toContain(crRes.status);
});
