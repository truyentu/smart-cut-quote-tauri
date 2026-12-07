import { isWebPlatform } from '../runtime';

const OFFICIAL_WEB_HOST = 'smartcut-app.pages.dev';

export interface DomainGuardCheckInput {
  isWeb: boolean;
  isProd: boolean;
  allowLocalPreview?: boolean;
  hostname: string;
  protocol: string;
  inIframe: boolean;
}

export interface DomainGuardResult {
  allowed: boolean;
  reason?: 'unauthorized_host' | 'embedded_iframe';
}

export function isOfficialSmartCutWebHost(
  hostname: string,
  allowLocalPreview = false,
): boolean {
  const host = hostname.trim().toLowerCase();
  if (!host) return false;
  if (host === OFFICIAL_WEB_HOST || host.endsWith(`.${OFFICIAL_WEB_HOST}`)) {
    return true;
  }
  if (allowLocalPreview && (host === 'localhost' || host === '127.0.0.1')) {
    return true;
  }
  return false;
}

export function evaluateWebDomainGuard(input: DomainGuardCheckInput): DomainGuardResult {
  // Desktop Windows (.EXE / .MSI) & local dev / Vitest are NEVER restricted.
  if (!input.isWeb || !input.isProd) {
    return { allowed: true };
  }

  if (input.inIframe) {
    return { allowed: false, reason: 'embedded_iframe' };
  }

  const protocol = input.protocol.toLowerCase();
  const allowLocal = Boolean(input.allowLocalPreview);
  if (protocol !== 'https:' && !(allowLocal && protocol === 'http:')) {
    return { allowed: false, reason: 'unauthorized_host' };
  }

  if (!isOfficialSmartCutWebHost(input.hostname, allowLocal)) {
    return { allowed: false, reason: 'unauthorized_host' };
  }

  return { allowed: true };
}

export function enforceOfficialWebRuntime(): boolean {
  if (typeof window === 'undefined') {
    return true;
  }

  const allowLocalPreview = import.meta.env.VITE_ALLOW_LOCALHOST_PREVIEW === '1';
  let inIframe = false;
  try {
    inIframe = window.self !== window.top;
  } catch {
    inIframe = true;
  }

  const result = evaluateWebDomainGuard({
    isWeb: isWebPlatform(),
    isProd: Boolean(import.meta.env.PROD),
    allowLocalPreview,
    hostname: window.location.hostname || '',
    protocol: window.location.protocol || '',
    inIframe,
  });

  if (!result.allowed) {
    const root = document.getElementById('root');
    if (root) {
      root.innerHTML =
        '<div style="min-height:100vh;display:flex;align-items:center;justify-content:center;font-family:system-ui,sans-serif;background:#f8fafc;color:#0f172a;padding:24px;text-align:center">' +
        '<div style="max-width:440px;background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:24px;box-shadow:0 8px 24px rgba(15,23,42,.08)">' +
        '<h2 style="margin:0 0 8px;font-size:18px">SmartCut Web SaaS</h2>' +
        '<p style="margin:0;font-size:14px;color:#475569;line-height:1.5">Phiên bản Web chính thức chỉ hoạt động tại <strong>https://smartcut-app.pages.dev</strong>.</p>' +
        '</div></div>';
    }
    return false;
  }

  return true;
}
