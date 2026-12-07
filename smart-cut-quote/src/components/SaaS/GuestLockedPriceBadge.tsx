import { Box, Chip, Tooltip } from '@mui/material';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import { useI18n } from '../../i18n';
import {
  openWebAuthModal,
  useWebGuestMode,
  type WebGuestPromptReason,
} from '../../services/webGuestMode';

interface GuestLockedPriceBadgeProps {
  compact?: boolean;
  reason?: WebGuestPromptReason;
  testId?: string;
}

/**
 * Anti-DOM-leak price placeholder for SmartCut Web SaaS Guest / PendingZalo mode.
 * Intentionally does NOT accept any numeric price prop so real numbers can never
 * appear in DOM text, attributes, tooltips, or DevTools (F12).
 */
export default function GuestLockedPriceBadge({
  compact = false,
  reason = 'view_price',
  testId = 'guest-masked-price',
}: GuestLockedPriceBadgeProps) {
  const { language } = useI18n();
  const isVi = language === 'vi';
  const guestMode = useWebGuestMode();

  const label =
    guestMode === 'pending_zalo'
      ? compact
        ? isVi
          ? '••• (Chờ duyệt)'
          : '••• (Pending)'
        : isVi
          ? '••• (Chờ duyệt Zalo để xem)'
          : '••• (Awaiting Zalo approval)'
      : compact
        ? isVi
          ? '••• (Đăng ký để xem)'
          : '••• (Sign up)'
        : isVi
          ? '••• (Đăng ký Zalo miễn phí để xem)'
          : '••• (Sign up free via Zalo to view)';

  const tooltipText =
    guestMode === 'pending_zalo'
      ? isVi
        ? 'Tài khoản đang chờ Admin duyệt Zalo 0377.472.967. Bấm để xem mã & QR kích hoạt.'
        : 'Account is awaiting Zalo 0377.472.967 approval. Click to view code & QR.'
      : isVi
        ? 'Bấm để đăng ký Miễn phí trải nghiệm sớm qua SĐT Zalo và mở khóa toàn bộ báo giá.'
        : 'Click to sign up for Free Early Access via Zalo phone and unlock pricing.';

  return (
    <Tooltip title={tooltipText}>
      <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center' }}>
        <Chip
          size="small"
          color="warning"
          variant="outlined"
          icon={<LockOutlinedIcon sx={{ fontSize: 13 }} />}
          label={label}
          data-testid={testId}
          onClick={(e) => {
            e.stopPropagation();
            openWebAuthModal({ initialTab: 'register', reason });
          }}
          sx={{
            height: compact ? 22 : 26,
            fontSize: compact ? '0.7rem' : '0.78rem',
            fontWeight: 600,
            cursor: 'pointer',
            bgcolor: '#FFF8EB',
            borderColor: '#E87527',
            color: '#9A3412',
            '& .MuiChip-icon': { color: '#C2410C', ml: 0.5 },
            '& .MuiChip-label': { px: compact ? 0.75 : 1 },
          }}
        />
      </Box>
    </Tooltip>
  );
}
