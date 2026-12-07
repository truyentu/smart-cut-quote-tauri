export type UnifiedSaasLicenseStatus = 'Active' | 'Trial' | 'PendingZalo' | 'Expired' | 'Revoked';

export interface SaasUserSummary {
  id: string;
  email: string | null;
  company_name: string;
  phone: string | null;
  phone_e164?: string | null;
  phone_display?: string | null;
  lead_status?: string;
}

export interface SaasLicenseSummary {
  key: string;
  plan: string;
  status: UnifiedSaasLicenseStatus;
  issued_at: number;
  expires_at: number;
  days_left: number;
  revoked: boolean;
}

export interface SaasVerificationSummary {
  status: 'pending_zalo' | 'verified';
  zalo_verify_code: string | null;
  zalo_contact_phone: string;
  verified_at?: number | null;
}

export interface SaasDailyUsageSummary {
  date_vn: string;
  quotes_used: number;
  quotes_limit: number;
  minicad_used: number;
  minicad_limit: number;
  step_imports_used?: number;
  step_imports_limit?: number;
  unlimited: boolean;
  reset_at_vn: string;
}

export const CURRENT_PDPL_CONSENT_VERSION = '2026-08-pdpl-v1';

export interface SaasConsentInput {
  version: string;
  license_account: boolean;
}

export interface SaasWorkspaceSummary {
  id: string;
  storage_mode?: 'local_first' | 'cloud_sync';
  has_legacy_cloud_copy?: boolean;
  db_revision: number;
  db_sha256: string | null;
  db_size_bytes: number;
  storage_used_bytes: number;
  storage_quota_bytes: number;
  updated_at: number;
}

export interface SaasAccountExportResponse {
  exported_at: string;
  policy_version: string;
  storage_mode: string;
  note: string;
  account: {
    id: string;
    company_name: string;
    phone_display: string | null;
    phone_e164: string | null;
    email: string | null;
    created_at: number;
    phone_verified_at: number | null;
  };
  license: {
    key: string;
    plan: string;
    status: string;
    days_left: number;
    issued_at: number;
    expires_at: number;
    revoked: boolean;
  };
  bound_machines: Array<{
    os: string | null;
    hostname: string | null;
    activated_at: number;
    last_verified_at: number | null;
  }>;
  consent_logs: Array<{
    id: string;
    consent_version: string;
    purposes: Record<string, unknown>;
    consented_at: number;
  }>;
  legacy_cloud_copy: {
    has_copy: boolean;
    db_revision: number;
    db_size_bytes: number;
    storage_used_bytes: number;
    file_count: number;
  };
  feedback_reports: Array<{
    id: string;
    kind: string;
    source: string;
    title: string;
    contact: string | null;
    status: string;
    created_at: number;
  }>;
}

export interface SaasAccountNotification {
  id: string;
  target_user_id: string | null;
  title: string;
  body: string;
  severity: 'offer' | 'info' | 'warning';
  cta_label: string | null;
  cta_url: string | null;
  dismissible: boolean;
  starts_at: number;
  expires_at: number | null;
  created_at: number;
  seen_at: number | null;
  clicked_at: number | null;
}

export interface SaasMeResponse {
  user: SaasUserSummary;
  license: SaasLicenseSummary;
  verification?: SaasVerificationSummary;
  daily_usage?: SaasDailyUsageSummary;
  notifications?: SaasAccountNotification[];
  workspace: SaasWorkspaceSummary;
  server_time: number;
}

export type SaasUsageAction = 'quote_create' | 'minicad_open' | 'step_import';

export interface SaasConsumeUsageResponse {
  ok: boolean;
  deduplicated: boolean;
  action: SaasUsageAction;
  used: number;
  limit: number;
  unlimited: boolean;
  reset_at_vn: string;
  daily_usage: SaasDailyUsageSummary;
}

export interface SaasAuthResponse extends SaasMeResponse {
  access_token: string;
}

export interface StoredSaasSession {
  accessToken: string;
  me: SaasMeResponse;
  fetchedAtMs: number;
}

export class SaasApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code: string,
    public readonly payload?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'SaasApiError';
  }
}

const SESSION_STORAGE_KEY = 'smartcut_saas_session_v1';
const DEFAULT_SAAS_SERVER_URL = 'https://smartcut-license.truyentungoc.workers.dev';

let testApiBaseOverride: string | null = null;
const sessionListeners = new Set<(session: StoredSaasSession | null) => void>();

export type SaasJsonTransport = (
  endpoint: string,
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  token?: string,
  bodyJson?: string,
) => Promise<{ status: number; body: string }>;

let customJsonTransport: SaasJsonTransport | null = null;

export function setSaasJsonTransport(transport: SaasJsonTransport | null): void {
  customJsonTransport = transport;
}

export function setSaasApiBaseUrlForTests(url: string | null): void {
  testApiBaseOverride = url ? url.replace(/\/+$/, '') : null;
}

export function resolveSaasApiBaseUrl(): string {
  if (testApiBaseOverride) {
    return testApiBaseOverride;
  }
  const winOverride = (globalThis as { __SMARTCUT_SAAS_API_URL__?: string })
    .__SMARTCUT_SAAS_API_URL__;
  if (typeof winOverride === 'string' && winOverride.trim().length > 0) {
    return winOverride.trim().replace(/\/+$/, '');
  }
  const envUrl =
    (import.meta.env.VITE_SAAS_API_URL as string | undefined) ||
    (import.meta.env.VITE_LICENSE_SERVER_URL as string | undefined);
  if (envUrl && envUrl.trim().length > 0) {
    return envUrl.trim().replace(/\/+$/, '');
  }
  return DEFAULT_SAAS_SERVER_URL;
}

export function loadStoredSaasSession(): StoredSaasSession | null {
  try {
    const raw = localStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredSaasSession>;
    if (
      typeof parsed?.accessToken !== 'string' ||
      !parsed.accessToken ||
      !parsed.me?.user?.id ||
      !parsed.me?.workspace?.id ||
      !parsed.me?.license?.key
    ) {
      return null;
    }
    return {
      accessToken: parsed.accessToken,
      me: parsed.me,
      fetchedAtMs: typeof parsed.fetchedAtMs === 'number' ? parsed.fetchedAtMs : 0,
    };
  } catch {
    return null;
  }
}

export function saveStoredSaasSession(session: StoredSaasSession | null): void {
  try {
    if (!session) {
      localStorage.removeItem(SESSION_STORAGE_KEY);
    } else {
      localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
    }
  } catch {
    // Ignore storage quota errors in restricted browsing modes
  }
  for (const listener of sessionListeners) {
    try {
      listener(session);
    } catch {
      // Ignore listener failures
    }
  }
}

export function subscribeSaasSession(
  listener: (session: StoredSaasSession | null) => void,
): () => void {
  sessionListeners.add(listener);
  return () => {
    sessionListeners.delete(listener);
  };
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event: StorageEvent) => {
    if (event.key !== SESSION_STORAGE_KEY && event.key !== null) return;
    const latest = loadStoredSaasSession();
    for (const listener of sessionListeners) {
      try {
        listener(latest);
      } catch {
        // Ignore listener failures
      }
    }
  });
}

export function mapSaasErrorCodeToMessage(code: string, status: number): string {
  switch (code) {
    case 'invalid_phone':
      return 'Số điện thoại di động Việt Nam không hợp lệ (VD: 0912345678).';
    case 'phone_already_registered':
      return 'Số điện thoại này đã được đăng ký trước đó. Vui lòng chuyển sang Đăng nhập hoặc liên hệ Zalo 0377.472.967 để được hỗ trợ.';
    case 'pending_zalo_verification':
      return 'Tài khoản đang chờ xác thực Zalo 0377.472.967 để kích hoạt Miễn phí trải nghiệm sớm - Đầy đủ tính năng.';
    case 'invalid_or_expired_reset_code':
      return 'Mã đặt lại mật khẩu không đúng hoặc đã hết hạn (hiệu lực 15 phút). Vui lòng nhắn Zalo 0377.472.967 để nhận mã mới.';
    case 'daily_trial_limit_reached':
      return 'Tài khoản đang tạm giới hạn lượt trong ngày. Vui lòng liên hệ Zalo 0377.472.967 để được hỗ trợ.';
    case 'email_already_registered':
      return 'Email này đã được đăng ký tài khoản xưởng trước đó.';
    case 'invalid_email':
      return 'Địa chỉ email không hợp lệ.';
    case 'invalid_password_length':
      return 'Mật khẩu phải có độ dài từ 8 đến 128 ký tự.';
    case 'missing_company_name':
      return 'Vui lòng nhập tên xưởng / công ty.';
    case 'invalid_credentials':
      return 'Số điện thoại / Email hoặc mật khẩu không đúng.';
    case 'invalid_current_password':
      return 'Mật khẩu hiện tại không chính xác.';
    case 'password_unchanged':
      return 'Mật khẩu mới phải khác mật khẩu hiện tại.';
    case 'rate_limited':
      return 'Quá số lần cho phép. Vui lòng đợi ít phút rồi thử lại.';
    case 'license_not_found':
      return 'Không tìm thấy mã bản quyền này trên hệ thống.';
    case 'license_revoked':
      return 'Mã bản quyền đã bị thu hồi.';
    case 'license_expired':
      return 'Gói bản quyền đã hết hạn. Vui lòng gia hạn để tiếp tục đồng bộ.';
    case 'license_already_linked':
      return 'Mã bản quyền này đã được liên kết với một xưởng khác.';
    case 'trial_license_not_linkable':
    case 'web_trial_not_activatable_on_desktop':
      return 'Chỉ có thể liên kết mã bản quyền thương mại đã mua (không áp dụng cho mã dùng thử).';
    case 'workspace_sync_in_progress':
      return 'Đám mây đang hoàn tất lưu phiên bản mới, vui lòng thử lại sau giây lát.';
    case 'workspace_db_not_found':
      return 'Không tìm thấy bản chụp dữ liệu đám mây của xưởng. Vui lòng thử lại sau giây lát.';
    case 'storage_quota_exceeded':
      return 'Dung lượng lưu trữ đám mây của xưởng đã đầy (tối đa 500 MB).';
    case 'consent_required':
      return 'Vui lòng đánh dấu xác nhận đồng ý với Chính sách bảo vệ dữ liệu cá nhân trước khi đăng ký.';
    case 'cloud_sync_local_first_migrated':
      return 'SmartCut đã chuyển sang lưu dữ liệu 100% trên thiết bị xưởng (Local-First) để bảo mật dữ liệu theo Luật 91/2025. Vui lòng dùng nút Sao lưu (.smartcut.zip) để lưu dự phòng.';
    case 'confirm_delete_required':
      return 'Vui lòng xác nhận đồng ý xóa vĩnh viễn tài khoản.';
    case 'no_fields_to_update':
      return 'Chưa có thông tin thay đổi để cập nhật.';
    case 'token_revoked':
    case 'invalid_token':
    case 'missing_token':
      return 'Phiên đăng nhập đã hết hiệu lực. Vui lòng đăng nhập lại.';
    default:
      return `Lỗi máy chủ đám mây (${code || `HTTP ${status}`}).`;
  }
}

async function requestJson<T>(
  path: string,
  init: RequestInit & { token?: string } = {},
): Promise<T> {
  const rawMethod = (init.method || 'GET').toUpperCase();
  const method = (
    rawMethod === 'POST' || rawMethod === 'PATCH' || rawMethod === 'DELETE'
      ? rawMethod
      : 'GET'
  ) as 'GET' | 'POST' | 'PATCH' | 'DELETE';

  let status: number;
  let text: string;

  if (customJsonTransport && !testApiBaseOverride) {
    const bodyJson = typeof init.body === 'string' ? init.body : undefined;
    const ipcRes = await customJsonTransport(path, method, init.token, bodyJson);
    status = ipcRes.status;
    text = ipcRes.body;
  } else {
    const baseUrl = resolveSaasApiBaseUrl();
    const headers = new Headers(init.headers);
    if (init.body && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    if (init.token) {
      headers.set('Authorization', `Bearer ${init.token}`);
    }

    const res = await fetch(`${baseUrl}${path}`, {
      ...init,
      headers,
    });
    status = res.status;
    text = await res.text();
  }

  let json: Record<string, unknown> = {};
  if (text) {
    try {
      json = JSON.parse(text) as Record<string, unknown>;
    } catch {
      json = { error: text.slice(0, 200) };
    }
  }

  if (status < 200 || status >= 300) {
    const code = typeof json.error === 'string' ? json.error : `http_${status}`;
    throw new SaasApiError(mapSaasErrorCodeToMessage(code, status), status, code, json);
  }

  return json as unknown as T;
}

export async function saasRegister(input: {
  phone: string;
  password: string;
  company_name: string;
  email?: string;
  consent?: SaasConsentInput;
}): Promise<SaasAuthResponse> {
  return requestJson<SaasAuthResponse>('/saas/auth/register', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function saasLogin(
  input:
    | { identifier: string; password: string }
    | { email: string; password: string },
): Promise<SaasAuthResponse> {
  const identifier =
    'identifier' in input ? input.identifier.trim() : input.email.trim();
  return requestJson<SaasAuthResponse>('/saas/auth/login', {
    method: 'POST',
    body: JSON.stringify({
      identifier,
      email: identifier,
      password: input.password,
    }),
  });
}

export async function saasResetPassword(input: {
  phone: string;
  reset_code: string;
  new_password: string;
}): Promise<{ ok: boolean }> {
  return requestJson<{ ok: boolean }>('/saas/auth/reset-password', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function saasConsumeUsage(
  token: string,
  input: { action: SaasUsageAction; idempotency_key: string },
): Promise<SaasConsumeUsageResponse> {
  return requestJson<SaasConsumeUsageResponse>('/saas/usage/consume', {
    method: 'POST',
    token,
    body: JSON.stringify(input),
  });
}

export async function saasGetMe(token: string): Promise<SaasMeResponse> {
  return requestJson<SaasMeResponse>('/saas/me', {
    method: 'GET',
    token,
  });
}

export async function saasAckNotification(
  token: string,
  notificationId: string,
  action: 'seen' | 'clicked' | 'dismissed',
): Promise<{ ok: boolean; id: string; action: string; recorded_at: number }> {
  return requestJson<{ ok: boolean; id: string; action: string; recorded_at: number }>(
    `/saas/notifications/${encodeURIComponent(notificationId)}/ack`,
    {
      method: 'POST',
      token,
      body: JSON.stringify({ action }),
    },
  );
}

export async function saasChangePassword(
  token: string,
  input: { current_password: string; new_password: string },
): Promise<{ ok: boolean; access_token: string; token_version: number }> {
  return requestJson<{ ok: boolean; access_token: string; token_version: number }>(
    '/saas/auth/change-password',
    {
      method: 'POST',
      token,
      body: JSON.stringify(input),
    },
  );
}

export async function saasLinkLicense(
  token: string,
  licenseKey: string,
): Promise<SaasMeResponse> {
  return requestJson<SaasMeResponse>('/saas/license/link', {
    method: 'POST',
    token,
    body: JSON.stringify({ license_key: licenseKey.trim() }),
  });
}

export async function saasDeleteWorkspaceCloudCopy(token: string): Promise<{
  ok: boolean;
  deleted_files: number;
  db_revision: number;
  storage_used_bytes: number;
  has_legacy_cloud_copy: boolean;
}> {
  return requestJson('/saas/workspace/cloud-copy', {
    method: 'DELETE',
    token,
  });
}

export async function saasExportAccountData(
  token: string,
): Promise<SaasAccountExportResponse> {
  return requestJson<SaasAccountExportResponse>('/saas/account/export', {
    method: 'GET',
    token,
  });
}

export async function saasUpdateAccountProfile(
  token: string,
  patch: {
    company_name?: string;
    phone?: string;
    email?: string | null;
  },
): Promise<SaasMeResponse> {
  return requestJson<SaasMeResponse>('/saas/account', {
    method: 'PATCH',
    token,
    body: JSON.stringify(patch),
  });
}

export async function saasDeleteAccount(
  token: string,
  input: { password: string; confirm_delete: true },
): Promise<{ ok: boolean; deleted_at: number }> {
  return requestJson('/saas/account', {
    method: 'DELETE',
    token,
    body: JSON.stringify(input),
  });
}

export async function saasDownloadWorkspaceDb(
  token: string,
): Promise<{ gzBytes: Uint8Array; revision: number; sha256: string | null } | null> {
  const baseUrl = resolveSaasApiBaseUrl();
  const res = await fetch(`${baseUrl}/saas/workspace/db`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });

  if (res.status === 404) {
    const text = await res.text();
    if (text) {
      try {
        const parsed = JSON.parse(text) as { error?: string };
        if (parsed?.error && parsed.error !== 'workspace_db_empty') {
          throw new SaasApiError(mapSaasErrorCodeToMessage(parsed.error, 404), 404, parsed.error);
        }
      } catch (err) {
        if (err instanceof SaasApiError) {
          throw err;
        }
      }
    }
    return null;
  }

  if (!res.ok) {
    const text = await res.text();
    let code = `http_${res.status}`;
    try {
      const parsed = JSON.parse(text) as { error?: string };
      if (parsed?.error) code = parsed.error;
    } catch {
      // Ignore parse error
    }
    throw new SaasApiError(mapSaasErrorCodeToMessage(code, res.status), res.status, code);
  }

  const revRaw = res.headers.get('X-DB-Revision');
  const revision = revRaw ? Number.parseInt(revRaw, 10) : 0;
  const sha256 = res.headers.get('X-DB-Sha256');
  const gzBytes = new Uint8Array(await res.arrayBuffer());
  return {
    gzBytes,
    revision: Number.isFinite(revision) ? revision : 0,
    sha256,
  };
}

export type PutWorkspaceDbResult =
  | {
      kind: 'ok';
      db_revision: number;
      db_sha256: string;
      db_size_bytes: number;
      storage_used_bytes: number;
      updated_at: number;
    }
  | {
      kind: 'conflict';
      expected_revision: number;
      latest_revision: number;
      latest_sha256: string | null;
      updated_at: number;
    };

export async function saasUploadWorkspaceDb(
  token: string,
  gzBytes: Uint8Array,
  expectedRevision: number,
): Promise<PutWorkspaceDbResult> {
  const baseUrl = resolveSaasApiBaseUrl();
  const res = await fetch(`${baseUrl}/saas/workspace/db`, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/gzip',
      'X-Expected-Revision': String(expectedRevision),
    },
    body: gzBytes.slice().buffer,
  });

  const text = await res.text();
  let json: Record<string, unknown> = {};
  if (text) {
    try {
      json = JSON.parse(text) as Record<string, unknown>;
    } catch {
      json = {};
    }
  }

  if (res.status === 409) {
    return {
      kind: 'conflict',
      expected_revision:
        typeof json.expected_revision === 'number' ? json.expected_revision : expectedRevision,
      latest_revision:
        typeof json.latest_revision === 'number' ? json.latest_revision : expectedRevision + 1,
      latest_sha256: typeof json.latest_sha256 === 'string' ? json.latest_sha256 : null,
      updated_at: typeof json.updated_at === 'number' ? json.updated_at : Math.floor(Date.now() / 1000),
    };
  }

  if (!res.ok) {
    const code = typeof json.error === 'string' ? json.error : `http_${res.status}`;
    throw new SaasApiError(mapSaasErrorCodeToMessage(code, res.status), res.status, code, json);
  }

  return {
    kind: 'ok',
    db_revision: Number(json.db_revision ?? expectedRevision + 1),
    db_sha256: String(json.db_sha256 ?? ''),
    db_size_bytes: Number(json.db_size_bytes ?? gzBytes.byteLength),
    storage_used_bytes: Number(json.storage_used_bytes ?? 0),
    updated_at: Number(json.updated_at ?? Math.floor(Date.now() / 1000)),
  };
}

export async function saasUploadWorkspaceFile(
  token: string,
  sha256: string,
  bytes: Uint8Array,
  contentType: string = 'application/octet-stream',
): Promise<{
  ok: boolean;
  sha256: string;
  size_bytes: number;
  deduplicated: boolean;
  storage_used_bytes: number;
}> {
  const baseUrl = resolveSaasApiBaseUrl();
  const res = await fetch(`${baseUrl}/saas/workspace/files/${encodeURIComponent(sha256)}`, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': contentType,
    },
    body: bytes.slice().buffer,
  });

  const text = await res.text();
  let json: Record<string, unknown> = {};
  if (text) {
    try {
      json = JSON.parse(text) as Record<string, unknown>;
    } catch {
      json = {};
    }
  }

  if (!res.ok) {
    const code = typeof json.error === 'string' ? json.error : `http_${res.status}`;
    throw new SaasApiError(mapSaasErrorCodeToMessage(code, res.status), res.status, code, json);
  }

  return {
    ok: true,
    sha256: String(json.sha256 ?? sha256),
    size_bytes: Number(json.size_bytes ?? bytes.byteLength),
    deduplicated: Boolean(json.deduplicated),
    storage_used_bytes: Number(json.storage_used_bytes ?? 0),
  };
}

export async function saasDownloadWorkspaceFile(
  token: string,
  sha256: string,
): Promise<Uint8Array> {
  const baseUrl = resolveSaasApiBaseUrl();
  const res = await fetch(`${baseUrl}/saas/workspace/files/${encodeURIComponent(sha256)}`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });

  if (!res.ok) {
    const text = await res.text();
    let code = `http_${res.status}`;
    try {
      const parsed = JSON.parse(text) as { error?: string };
      if (parsed?.error) code = parsed.error;
    } catch {
      // Ignore
    }
    throw new SaasApiError(mapSaasErrorCodeToMessage(code, res.status), res.status, code);
  }

  return new Uint8Array(await res.arrayBuffer());
}
