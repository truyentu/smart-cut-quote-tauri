import { useEffect, useRef, useState } from 'react';
import {
  Alert,
  Badge,
  Box,
  Button,
  Chip,
  Divider,
  IconButton,
  Popover,
  Stack,
  Tooltip,
  Typography,
} from '@mui/material';
import NotificationsNoneOutlinedIcon from '@mui/icons-material/NotificationsNoneOutlined';
import CardGiftcardOutlinedIcon from '@mui/icons-material/CardGiftcardOutlined';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import CloseIcon from '@mui/icons-material/Close';
import { useI18n } from '../../i18n';
import {
  loadStoredSaasSession,
  saasAckNotification,
  saveStoredSaasSession,
  type SaasAccountNotification,
  type StoredSaasSession,
} from '../../platform/web/saasApiClient';
import { useCloudSyncState } from './useCloudSyncState';

function applyLocalAckToSession(
  notificationId: string,
  action: 'seen' | 'clicked' | 'dismissed',
): void {
  const current = loadStoredSaasSession();
  if (!current || !Array.isArray(current.me.notifications)) return;
  const nowSec = Math.floor(Date.now() / 1000);
  const updatedList =
    action === 'dismissed'
      ? current.me.notifications.filter((n) => n.id !== notificationId || !n.dismissible)
      : current.me.notifications.map((n) =>
          n.id === notificationId
            ? {
                ...n,
                seen_at: n.seen_at ?? nowSec,
                clicked_at: action === 'clicked' ? (n.clicked_at ?? nowSec) : n.clicked_at,
              }
            : n,
        );

  saveStoredSaasSession({
    ...current,
    me: {
      ...current.me,
      notifications: updatedList,
    },
  });
}

export function ackAccountNotification(
  session: StoredSaasSession | null,
  notificationId: string,
  action: 'seen' | 'clicked' | 'dismissed',
): void {
  applyLocalAckToSession(notificationId, action);
  // PDPL Compliance (NĐ 356/2025): Do NOT transmit behavioral impression ('seen') or click ('clicked') telemetry.
  // Only persist explicit user dismissal so closed notices stay hidden across sessions.
  if (action !== 'dismissed' || !session?.accessToken) return;
  void saasAckNotification(session.accessToken, notificationId, 'dismissed').catch(() => undefined);
}

export function executeNotificationCta(
  notif: SaasAccountNotification,
  session: StoredSaasSession | null,
  onOpenAccount?: () => void,
): void {
  ackAccountNotification(session, notif.id, 'clicked');
  const url = notif.cta_url?.trim();
  if (!url) return;
  if (url === 'action:open_account' || url === 'action:link_license') {
    if (onOpenAccount) {
      onOpenAccount();
    } else if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('smartcut-open-saas-account'));
    }
    return;
  }
  if (url.startsWith('https://') && typeof window !== 'undefined') {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
}

export function AccountNotificationBell({ onOpenAccount }: { onOpenAccount: () => void }) {
  const { language } = useI18n();
  const isVi = language === 'vi';
  const { session } = useCloudSyncState();
  const [anchorEl, setAnchorEl] = useState<HTMLElement | null>(null);

  const notifications = session?.me.notifications ?? [];
  const isVerified =
    Boolean(session) &&
    session?.me.license.status !== 'PendingZalo' &&
    session?.me.verification?.status !== 'pending_zalo';

  if (!isVerified || notifications.length === 0) {
    return null;
  }

  const unreadCount = notifications.filter((n) => !n.seen_at).length;
  const badgeCount = unreadCount > 0 ? unreadCount : notifications.length;

  const handleOpen = (e: React.MouseEvent<HTMLElement>) => {
    setAnchorEl(e.currentTarget);
    for (const n of notifications) {
      if (!n.seen_at) {
        ackAccountNotification(session, n.id, 'seen');
      }
    }
  };

  return (
    <>
      <Tooltip title={isVi ? 'Thông báo & Ưu đãi tài khoản' : 'Account Notifications & Offers'}>
        <IconButton
          color="inherit"
          size="small"
          onClick={handleOpen}
          aria-label={isVi ? 'Thông báo tài khoản' : 'Account notifications'}
          data-testid="account-notifications-bell"
          sx={{ p: 0.75 }}
        >
          <Badge
            badgeContent={badgeCount}
            color={unreadCount > 0 ? 'error' : 'warning'}
            max={9}
          >
            <NotificationsNoneOutlinedIcon fontSize="small" />
          </Badge>
        </IconButton>
      </Tooltip>

      <Popover
        open={Boolean(anchorEl)}
        anchorEl={anchorEl}
        onClose={() => setAnchorEl(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
        slotProps={{
          paper: {
            sx: {
              width: { xs: 'calc(100vw - 24px)', sm: 380 },
              maxWidth: 400,
              borderRadius: 2.5,
              boxShadow: 6,
            },
          },
        }}
      >
        <Box sx={{ p: 2 }}>
          <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ mb: 1.25 }}>
            <Stack direction="row" spacing={1} alignItems="center">
              <CardGiftcardOutlinedIcon fontSize="small" color="primary" />
              <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
                {isVi ? 'Thông báo & Ưu đãi từ SmartCut' : 'SmartCut Offers & Notices'}
              </Typography>
            </Stack>
            <Chip size="small" label={`${notifications.length}`} color="primary" variant="outlined" />
          </Stack>
          <Divider sx={{ mb: 1.5 }} />

          <Stack spacing={1.5} sx={{ maxHeight: 380, overflowY: 'auto' }}>
            {notifications.map((notif) => (
              <Box
                key={notif.id}
                data-testid={`account-notif-item-${notif.id}`}
                sx={{
                  p: 1.5,
                  borderRadius: 2,
                  border: '1px solid',
                  borderColor:
                    notif.severity === 'offer'
                      ? '#FED7AA'
                      : notif.severity === 'warning'
                        ? '#FECACA'
                        : '#CBD5E1',
                  bgcolor:
                    notif.severity === 'offer'
                      ? '#FFFBEB'
                      : notif.severity === 'warning'
                        ? '#FEF2F2'
                        : '#F8FAFC',
                }}
              >
                <Stack direction="row" justifyContent="space-between" alignItems="flex-start" spacing={1}>
                  <Typography variant="subtitle2" sx={{ fontWeight: 700, lineHeight: 1.35 }}>
                    {notif.title}
                  </Typography>
                  {notif.dismissible && (
                    <IconButton
                      size="small"
                      aria-label={isVi ? 'Đóng thông báo' : 'Dismiss'}
                      onClick={() => ackAccountNotification(session, notif.id, 'dismissed')}
                      sx={{ p: 0.25, mt: -0.25 }}
                    >
                      <CloseIcon sx={{ fontSize: 16 }} />
                    </IconButton>
                  )}
                </Stack>
                <Typography
                  variant="body2"
                  color="text.secondary"
                  sx={{ mt: 0.5, fontSize: '0.82rem', whiteSpace: 'pre-line' }}
                >
                  {notif.body}
                </Typography>
                {notif.cta_label && notif.cta_url && (
                  <Box sx={{ mt: 1.25 }}>
                    <Button
                      size="small"
                      variant="contained"
                      color={notif.severity === 'warning' ? 'error' : 'primary'}
                      endIcon={
                        notif.cta_url.startsWith('https://') ? (
                          <OpenInNewIcon sx={{ fontSize: 14 }} />
                        ) : undefined
                      }
                      onClick={() => {
                        setAnchorEl(null);
                        executeNotificationCta(notif, session, onOpenAccount);
                      }}
                      sx={{ textTransform: 'none', fontWeight: 700, borderRadius: 1.5 }}
                    >
                      {notif.cta_label}
                    </Button>
                  </Box>
                )}
              </Box>
            ))}
          </Stack>
        </Box>
      </Popover>
    </>
  );
}

export function AccountOfferBanner() {
  const { session } = useCloudSyncState();
  const seenTrackedRef = useRef<Set<string>>(new Set());

  const isVerified =
    Boolean(session) &&
    session?.me.license.status !== 'PendingZalo' &&
    session?.me.verification?.status !== 'pending_zalo';
  const notifications = isVerified ? (session?.me.notifications ?? []) : [];
  const topNotif = notifications[0] ?? null;

  useEffect(() => {
    if (!topNotif || !session || topNotif.seen_at) return;
    if (seenTrackedRef.current.has(topNotif.id)) return;
    seenTrackedRef.current.add(topNotif.id);
    ackAccountNotification(session, topNotif.id, 'seen');
  }, [topNotif, session]);

  if (!topNotif) {
    return null;
  }

  const alertSeverity =
    topNotif.severity === 'warning'
      ? 'warning'
      : topNotif.severity === 'offer'
        ? 'success'
        : 'info';

  return (
    <Alert
      severity={alertSeverity}
      icon={topNotif.severity === 'offer' ? <CardGiftcardOutlinedIcon fontSize="small" /> : undefined}
      data-testid="account-offer-banner"
      sx={{
        mb: 1.25,
        borderRadius: 2,
        alignItems: 'center',
        '& .MuiAlert-message': { flex: 1 },
      }}
      action={
        <Stack direction="row" spacing={0.75} alignItems="center">
          {topNotif.cta_label && topNotif.cta_url && (
            <Button
              size="small"
              variant="contained"
              color={topNotif.severity === 'warning' ? 'warning' : 'primary'}
              onClick={() => executeNotificationCta(topNotif, session)}
              data-testid="account-offer-banner-cta"
              sx={{ textTransform: 'none', fontWeight: 700, whiteSpace: 'nowrap' }}
            >
              {topNotif.cta_label}
            </Button>
          )}
          {topNotif.dismissible && (
            <IconButton
              size="small"
              color="inherit"
              aria-label="Đóng thông báo"
              data-testid="account-offer-banner-dismiss"
              onClick={() => ackAccountNotification(session, topNotif.id, 'dismissed')}
            >
              <CloseIcon fontSize="small" />
            </IconButton>
          )}
        </Stack>
      }
    >
      <Typography variant="body2" sx={{ fontWeight: 700 }}>
        {topNotif.title}
      </Typography>
      <Typography variant="caption" sx={{ display: 'block', lineHeight: 1.4 }}>
        {topNotif.body}
      </Typography>
    </Alert>
  );
}
