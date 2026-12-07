import type { LicenseConfig, LicenseState } from '../../services/licenseService';
import type { ILicenseAdapter } from '../types';
import type { CloudSyncManager } from './CloudSyncManager';
import {
  SaasApiError,
  loadStoredSaasSession,
  resolveSaasApiBaseUrl,
  saasGetMe,
  saasLinkLicense,
  saveStoredSaasSession,
  type SaasMeResponse,
} from './saasApiClient';

const FRESH_CACHE_TTL_MS = 30_000;

export function mapSaasMeToLicenseState(me: SaasMeResponse): LicenseState {
  const nowSec = Math.floor(Date.now() / 1000);
  const lic = me.license;

  if (lic.revoked || lic.status === 'Revoked') {
    return {
      state: 'Blocked',
      reason:
        'Gói bản quyền của xưởng đã bị thu hồi. Bạn vẫn xem được báo giá cũ và tải bản sao lưu .db về máy.',
    };
  }

  if (lic.status === 'PendingZalo' || me.verification?.status === 'pending_zalo') {
    return {
      state: 'PendingZalo',
      zalo_verify_code: me.verification?.zalo_verify_code || '',
      zalo_contact_phone: me.verification?.zalo_contact_phone || '0377472967',
      phone_display: me.user.phone_display || me.user.phone || '',
      company_name: me.user.company_name || '',
    };
  }

  if (lic.expires_at <= nowSec || lic.status === 'Expired') {
    return {
      state: 'Expired',
      reason:
        'Thời hạn sử dụng gói trải nghiệm sớm / bản quyền đã hết. Bạn vẫn xem lại được báo giá cũ và tải bản sao lưu .db, vui lòng nhắn Zalo 0377.472.967 để gia hạn.',
    };
  }

  if (lic.status === 'Trial' || lic.plan.toLowerCase().startsWith('trial')) {
    const daysLeft = Math.max(1, Math.ceil((lic.expires_at - nowSec) / 86400));
    return {
      state: 'Trial',
      started_at: lic.issued_at,
      trial_end: lic.expires_at,
      days_left: daysLeft,
    };
  }

  return {
    state: 'Active',
    license_key: lic.key,
    plan: lic.plan,
    lease_exp: lic.expires_at,
    license_exp: lic.expires_at,
    next_verify_due_at: nowSec + 300,
  };
}

export class WebLicenseService implements ILicenseAdapter {
  constructor(private readonly syncManager: CloudSyncManager) {}

  async getState(): Promise<LicenseState> {
    const session = loadStoredSaasSession();
    if (!session) {
      return { state: 'NotActivated' };
    }

    if (Date.now() - session.fetchedAtMs < FRESH_CACHE_TTL_MS) {
      return mapSaasMeToLicenseState(session.me);
    }

    try {
      const freshMe = await saasGetMe(session.accessToken);
      const latestSession = loadStoredSaasSession();
      const activeToken =
        latestSession && latestSession.me.workspace.id === freshMe.workspace.id
          ? latestSession.accessToken
          : session.accessToken;
      saveStoredSaasSession({
        accessToken: activeToken,
        me: freshMe,
        fetchedAtMs: Date.now(),
      });
      try {
        await this.syncManager.reconcileWithMe(activeToken, freshMe);
      } catch {
        // Non-fatal: fresh license state is already stored; sync manager retries automatically
      }
      return mapSaasMeToLicenseState(freshMe);
    } catch (err) {
      if (err instanceof SaasApiError && err.status === 401) {
        await this.syncManager.handleUnauthorizedSession();
        return { state: 'NotActivated' };
      }
      // Offline graceful fallback to last verified /saas/me state
      return mapSaasMeToLicenseState(session.me);
    }
  }

  async getConfig(): Promise<LicenseConfig> {
    return {
      check_interval_seconds: 300,
      fail_closed_on_verify_error: false,
      server_url: resolveSaasApiBaseUrl(),
      release_channel: 'web-saas',
    };
  }

  async activate(key: string): Promise<LicenseState> {
    const session = loadStoredSaasSession();
    if (!session) {
      throw new Error('Vui lòng đăng nhập tài khoản xưởng trước khi liên kết mã bản quyền.');
    }

    const updatedMe = await saasLinkLicense(session.accessToken, key.trim());
    saveStoredSaasSession({
      accessToken: session.accessToken,
      me: updatedMe,
      fetchedAtMs: Date.now(),
    });
    await this.syncManager.reconcileWithMe(session.accessToken, updatedMe);
    return mapSaasMeToLicenseState(updatedMe);
  }

  async recheck(): Promise<LicenseState> {
    const session = loadStoredSaasSession();
    if (!session) {
      return { state: 'NotActivated' };
    }

    try {
      const freshMe = await saasGetMe(session.accessToken);
      const latestSession = loadStoredSaasSession();
      const activeToken =
        latestSession && latestSession.me.workspace.id === freshMe.workspace.id
          ? latestSession.accessToken
          : session.accessToken;
      saveStoredSaasSession({
        accessToken: activeToken,
        me: freshMe,
        fetchedAtMs: Date.now(),
      });
      await this.syncManager.reconcileWithMe(activeToken, freshMe);
      return mapSaasMeToLicenseState(freshMe);
    } catch (err) {
      if (err instanceof SaasApiError && err.status === 401) {
        await this.syncManager.handleUnauthorizedSession();
        return { state: 'NotActivated' };
      }
      return mapSaasMeToLicenseState(session.me);
    }
  }

  async deactivate(): Promise<LicenseState> {
    await this.syncManager.logoutAndClearLocal();
    return { state: 'NotActivated' };
  }
}
