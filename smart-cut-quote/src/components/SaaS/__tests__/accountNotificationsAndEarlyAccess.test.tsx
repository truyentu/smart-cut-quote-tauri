import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useI18n } from '../../../i18n';
import {
  saveStoredSaasSession,
  setSaasJsonTransport,
  type SaasAccountNotification,
  type StoredSaasSession,
} from '../../../platform/web/saasApiClient';
import { AccountNotificationBell, AccountOfferBanner } from '../AccountNotifications';
import SaasAuthGate from '../SaasAuthGate';
import SaasPendingZaloScreen from '../SaasPendingZaloScreen';
import { TrialLimitReachedContent } from '../TrialLimitReachedDialog';
import ActivationDialog from '../../License/ActivationDialog';

function makeSession(
  overrides?: Partial<{
    status: 'Active' | 'PendingZalo';
    plan: string;
    notifications: SaasAccountNotification[];
  }>,
): StoredSaasSession {
  const nowSec = Math.floor(Date.now() / 1000);
  const status = overrides?.status ?? 'Active';
  const plan = overrides?.plan ?? 'early_access';
  return {
    accessToken: 'test-jwt-token',
    fetchedAtMs: Date.now(),
    me: {
      user: {
        id: 'usr-1',
        email: null,
        company_name: 'Xưởng Laser Tiên Phong',
        phone: '0912345678',
        phone_display: '0912345678',
      },
      license: {
        key: 'SCQ-WEB-TEST-1111-2222',
        plan,
        status,
        issued_at: nowSec - 86400,
        expires_at: nowSec + 365 * 86400,
        days_left: 365,
        revoked: false,
      },
      verification: {
        status: status === 'PendingZalo' ? 'pending_zalo' : 'verified',
        zalo_verify_code: 'SC-AB12',
        zalo_contact_phone: '0377472967',
        verified_at: status === 'PendingZalo' ? null : nowSec - 3600,
      },
      daily_usage: {
        date_vn: '2026-12-03',
        quotes_used: 7,
        quotes_limit: 5,
        minicad_used: 3,
        minicad_limit: 5,
        unlimited: status === 'Active',
        reset_at_vn: '2026-12-04T00:00:00+07:00',
      },
      notifications: overrides?.notifications ?? [],
      workspace: {
        id: 'ws-1',
        db_revision: 1,
        db_sha256: null,
        db_size_bytes: 0,
        storage_used_bytes: 0,
        storage_quota_bytes: 524_288_000,
        updated_at: nowSec,
      },
      server_time: nowSec,
    },
  };
}

describe('Early Access UI Copy (Zero Pricing) & In-Account Offer Notifications', () => {
  const ackCalls: Array<{ endpoint: string; body?: string }> = [];

  beforeEach(() => {
    ackCalls.length = 0;
    useI18n.getState().setLanguage('vi');
    saveStoredSaasSession(null);
    setSaasJsonTransport(async (endpoint, _method, _token, bodyJson) => {
      ackCalls.push({ endpoint, body: bodyJson });
      return { status: 200, body: JSON.stringify({ ok: true }) };
    });
  });

  afterEach(() => {
    cleanup();
    saveStoredSaasSession(null);
    setSaasJsonTransport(null);
  });

  it('renders AccountOfferBanner & AccountNotificationBell for verified accounts, tracks seen/clicked/dismissed, and hides for PendingZalo', async () => {
    const offer: SaasAccountNotification = {
      id: 'ntf_offer_1',
      target_user_id: 'usr-1',
      title: 'Ưu đãi Xưởng Tiên Phong SmartCut',
      body: 'Nhắn Zalo 0377.472.967 để nhận ưu đãi riêng cho xưởng.',
      severity: 'offer',
      cta_label: 'Mở tài khoản',
      cta_url: 'action:open_account',
      dismissible: true,
      starts_at: 1,
      expires_at: null,
      created_at: 100,
      seen_at: null,
      clicked_at: null,
    };

    // PendingZalo MUST NOT display offers
    saveStoredSaasSession(makeSession({ status: 'PendingZalo', notifications: [offer] }));
    const { rerender } = render(
      <>
        <AccountNotificationBell onOpenAccount={vi.fn()} />
        <AccountOfferBanner />
      </>,
    );
    expect(screen.queryByTestId('account-offer-banner')).not.toBeInTheDocument();
    expect(screen.queryByTestId('account-notifications-bell')).not.toBeInTheDocument();

    // Verified Early Access user sees both bell & banner and auto-sends seen ack
    saveStoredSaasSession(makeSession({ status: 'Active', notifications: [offer] }));
    rerender(
      <>
        <AccountNotificationBell onOpenAccount={vi.fn()} />
        <AccountOfferBanner />
      </>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('account-offer-banner')).toBeInTheDocument();
      expect(screen.getByTestId('account-notifications-bell')).toBeInTheDocument();
    });
    expect(ackCalls.some((c) => c.endpoint.includes('/saas/notifications/ntf_offer_1/ack') && c.body?.includes('"seen"'))).toBe(true);

    // Dismissing hides banner immediately and sends dismissed ack
    fireEvent.click(screen.getByTestId('account-offer-banner-dismiss'));
    await waitFor(() => {
      expect(screen.queryByTestId('account-offer-banner')).not.toBeInTheDocument();
    });
    expect(ackCalls.some((c) => c.endpoint.includes('/saas/notifications/ntf_offer_1/ack') && c.body?.includes('"dismissed"'))).toBe(true);
  });

  it('never leaks pricing strings (99.000 / 199.000 / 30 ngày) across Auth Gate, Pending Zalo, Trial Limit & Desktop Activation dialogs', () => {
    const { container } = render(
      <>
        <SaasAuthGate onAuthenticated={vi.fn()} initialTab="register" promptReason="view_price" />
        <SaasPendingZaloScreen
          zaloVerifyCode="SC-TEST"
          zaloContactPhone="0377472967"
          phoneDisplay="0912345678"
          companyName="Xưởng Test"
          onVerified={vi.fn()}
          onLoggedOut={vi.fn()}
          disableInternalPoll
        />
        <TrialLimitReachedContent
          info={{
            action: 'quote_create',
            used: 5,
            limit: 5,
            resetAtVn: '2026-12-04T00:00:00+07:00',
            zaloContactPhone: '0377472967',
          }}
        />
        <ActivationDialog open={true} onActivated={vi.fn()} blocking={false} onClose={vi.fn()} />
      </>,
    );

    const text = container.textContent ?? '';
    expect(text).toContain('Miễn phí trải nghiệm sớm - Đầy đủ tính năng');
    for (const forbidden of ['99.000', '99,000', '129.000', '199.000', '249.000', '499.000']) {
      expect(text).not.toContain(forbidden);
    }
    expect(screen.getByTestId('desktop-activate-tab-zalo')).toBeInTheDocument();
    expect(screen.getByTestId('desktop-activate-tab-key')).toBeInTheDocument();
  });
});
