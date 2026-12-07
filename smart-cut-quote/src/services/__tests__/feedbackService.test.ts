import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  computeCrashSignature,
  flushPendingCrashReports,
  getAutoCrashReportEnabled,
  reportCrashSilently,
  resetCrashSessionStateForTest,
  sendUserFeedback,
  setAutoCrashReportEnabled,
  type SilentCrashPayload,
} from '../feedbackService';
import {
  saveStoredSaasSession,
  setSaasApiBaseUrlForTests,
} from '../../platform/web/saasApiClient';

describe('feedbackService (Auto Crash Reporter & Privacy)', () => {
  beforeEach(() => {
    window.localStorage.clear();
    resetCrashSessionStateForTest();
    setAutoCrashReportEnabled(true);
  });

  it('sends strictly technical crash payloads without DXF content or screenshots and deduplicates repeated crashes', async () => {
    const sent: SilentCrashPayload[] = [];
    const sender = vi.fn(async (p: SilentCrashPayload) => {
      sent.push(p);
    });

    const first = await reportCrashSilently(
      {
        layer: 'react',
        message: 'Cannot read properties of undefined (reading stripWidth)',
        stack: 'TypeError: fail\n  at Nesting.tsx:100\n  at render',
        route: '/nesting',
      },
      { sender, nowMs: 1_000_000 },
    );

    expect(first.sent).toBe(true);
    expect(sent).toHaveLength(1);
    expect(sent[0].layer).toBe('react');
    expect(sent[0].error_hash).toBe(
      computeCrashSignature(
        'react',
        'Cannot read properties of undefined (reading stripWidth)',
        'TypeError: fail\n  at Nesting.tsx:100\n  at render',
      ),
    );
    // Privacy guarantee: no DXF or screenshot fields on auto crash
    expect((sent[0] as any).dxf_content).toBeUndefined();
    expect((sent[0] as any).screenshot_data).toBeUndefined();

    // Same crash within 10 minutes is deduplicated
    const duplicate = await reportCrashSilently(
      {
        layer: 'react',
        message: 'Cannot read properties of undefined (reading stripWidth)',
        stack: 'TypeError: fail\n  at Nesting.tsx:100\n  at render',
        route: '/nesting',
      },
      { sender, nowMs: 1_000_000 + 60_000 },
    );
    expect(duplicate.sent).toBe(false);
    expect(duplicate.skippedReason).toBe('deduplicated');
    expect(sent).toHaveLength(1);
  });

  it('queues offline crashes and flushes both Rust panics and offline JS crashes on next startup', async () => {
    const failingSender = vi.fn(async () => {
      throw new Error('offline');
    });

    const offlineRes = await reportCrashSilently(
      {
        layer: 'window',
        message: 'Network down during render',
        stack: 'Error: Network down\n  at App.tsx:50',
      },
      { sender: failingSender },
    );
    expect(offlineRes.sent).toBe(false);
    expect(offlineRes.queued).toBe(true);

    // Next app launch: network is back + Rust backend recorded a panic
    resetCrashSessionStateForTest();
    const received: SilentCrashPayload[] = [];
    const flushedCount = await flushPendingCrashReports({
      sender: async (p) => {
        received.push(p);
      },
      takeRustCrash: async () => ({
        message: 'index out of bounds in nesting_engine',
        location: 'src/nesting_engine/multi_bin.rs:212:10',
        timestamp: 1700000000,
        os_info: 'windows-x86_64',
        app_version: '0.1.0',
      }),
    });

    expect(flushedCount).toBe(2);
    expect(received.some((r) => r.layer === 'rust_panic')).toBe(true);
    expect(received.some((r) => r.layer === 'window')).toBe(true);

    // Queue should now be empty
    const secondFlush = await flushPendingCrashReports({
      sender: async (p) => {
        received.push(p);
      },
      takeRustCrash: async () => null,
    });
    expect(secondFlush).toBe(0);
  });

  it('defaults auto-crash reporting to OFF (opt-in) when localStorage has no preference (PDPL)', async () => {
    window.localStorage.clear();
    expect(getAutoCrashReportEnabled()).toBe(false);
    const sender = vi.fn(async () => {});
    const res = await reportCrashSilently(
      { layer: 'window', message: 'Default OFF check' },
      { sender },
    );
    expect(res.sent).toBe(false);
    expect(res.skippedReason).toBe('disabled_by_user');
    expect(sender).not.toHaveBeenCalled();
  });

  it('respects user opt-out toggle in Settings', async () => {
    expect(getAutoCrashReportEnabled()).toBe(true);
    setAutoCrashReportEnabled(false);
    expect(getAutoCrashReportEnabled()).toBe(false);

    const sender = vi.fn(async () => {});
    const res = await reportCrashSilently(
      { layer: 'window', message: 'Should not send' },
      { sender },
    );
    expect(res.sent).toBe(false);
    expect(res.skippedReason).toBe('disabled_by_user');
    expect(sender).not.toHaveBeenCalled();
  });

  it('routes Web SaaS user feedback to resolveSaasApiBaseUrl() with unified session license & workshop metadata', async () => {
    setSaasApiBaseUrlForTests('https://smartcut-license.truyentungoc.workers.dev');
    saveStoredSaasSession({
      accessToken: 'tok-test',
      fetchedAtMs: Date.now(),
      me: {
        user: {
          id: 'u1',
          email: 'workshop@smartcut.vn',
          company_name: 'Xưởng Cơ Khí Minh Tín',
          phone: '0909123456',
        },
        license: {
          key: 'SCQ-WEB-TEST-0001-AAAA',
          plan: 'trial_30d',
          status: 'Trial',
          issued_at: 1700000000,
          expires_at: 1702592000,
          days_left: 30,
          revoked: false,
        },
        workspace: {
          id: 'w1',
          db_revision: 2,
          db_sha256: 'abc',
          db_size_bytes: 1024,
          storage_used_bytes: 2048,
          storage_quota_bytes: 524288000,
          updated_at: 1700000100,
        },
        server_time: 1700000100,
      },
    });

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ ok: true, id: 'FB-TEST-01', telegram_sent: false }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    try {
      const result = await sendUserFeedback({
        kind: 'feedback',
        message: 'Góp ý từ giao diện Web SaaS production',
        route: '/nesting',
      });
      expect(result.ok).toBe(true);
      expect(result.id).toBe('FB-TEST-01');
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      const [calledUrl, calledInit] = fetchSpy.mock.calls[0];
      expect(calledUrl).toBe('https://smartcut-license.truyentungoc.workers.dev/feedback');
      const sentBody = JSON.parse(String(calledInit?.body || '{}'));
      expect(sentBody.license_key).toBe('SCQ-WEB-TEST-0001-AAAA');
      expect(sentBody.customer_email).toBe('workshop@smartcut.vn');
      expect(sentBody.customer_name).toBe('Xưởng Cơ Khí Minh Tín');
    } finally {
      fetchSpy.mockRestore();
      setSaasApiBaseUrlForTests(null);
      saveStoredSaasSession(null);
    }
  });
});
