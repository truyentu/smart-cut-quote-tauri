import { useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Stack,
  Typography,
} from '@mui/material';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import VpnKeyIcon from '@mui/icons-material/VpnKey';
import { useI18n } from '../../i18n';
import {
  subscribeTrialLimitReached,
  type TrialLimitReachedInfo,
} from '../../services/webTrialUsageService';
import { ZaloQrSvg } from './ZaloQrSvg';

interface TrialLimitReachedContentProps {
  info: TrialLimitReachedInfo;
  onOpenAccountDialog?: () => void;
}

export function TrialLimitReachedContent({
  info,
  onOpenAccountDialog,
}: TrialLimitReachedContentProps) {
  const { language } = useI18n();
  const isVi = language === 'vi';
  const contactDigits = (info.zaloContactPhone || '0377472967').replace(/\D+/g, '') || '0377472967';
  const contactFormatted =
    contactDigits.length === 10
      ? `${contactDigits.slice(0, 4)}.${contactDigits.slice(4, 7)}.${contactDigits.slice(7)}`
      : contactDigits;
  const zaloUrl = `https://zalo.me/${contactDigits}`;

  const actionLabelVi =
    info.action === 'minicad_open'
      ? 'mở phiên MiniCAD 2D'
      : info.action === 'step_import'
        ? 'nạp bản vẽ 3D STEP'
        : 'tạo báo giá mới';
  const actionLabelEn =
    info.action === 'minicad_open'
      ? 'MiniCAD 2D sessions'
      : info.action === 'step_import'
        ? '3D STEP assembly imports'
        : 'new quotes';

  return (
    <Stack spacing={2}>
      <Alert severity="warning" sx={{ fontWeight: 500 }}>
        {isVi ? (
          <>
            Bạn đã sử dụng hết{' '}
            <strong>
              {info.used}/{info.limit} lượt {actionLabelVi} hôm nay
            </strong>
            . Hạn mức sẽ tự động làm mới vào{' '}
            <strong>00:00 giờ Việt Nam (UTC+7)</strong>.
          </>
        ) : (
          <>
            You have used all{' '}
            <strong>
              {info.used}/{info.limit} {actionLabelEn} today
            </strong>
            . Daily quota resets automatically at{' '}
            <strong>00:00 Vietnam Time (UTC+7)</strong>.
          </>
        )}
      </Alert>

      <Typography variant="body2" color="text.secondary">
        {isVi
          ? 'Mọi báo giá đã lưu trước đó vẫn xem lại, chỉnh sửa và xuất PDF / Excel / DXF CAM hoàn toàn bình thường.'
          : 'All previously saved quotes remain fully accessible to view, edit, and export PDF / Excel / DXF CAM.'}
      </Typography>

      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        spacing={2}
        alignItems="center"
        sx={{
          p: 2,
          borderRadius: 2,
          bgcolor: '#F8FAFC',
          border: '1px solid #E2E8F0',
        }}
      >
        <Box
          sx={{
            p: 1,
            bgcolor: '#FFFFFF',
            borderRadius: 2,
            border: '1px solid #E2E8F0',
            flexShrink: 0,
          }}
        >
          <ZaloQrSvg size={132} />
        </Box>
        <Stack spacing={1} sx={{ flex: 1 }}>
          <Chip
            size="small"
            color="success"
            label={
              isVi
                ? 'Hỗ trợ mở rộng hạn mức qua Zalo'
                : 'Unlock full capacity via Zalo'
            }
            sx={{ alignSelf: 'flex-start', fontWeight: 700 }}
          />
          <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
            {isVi
              ? 'Mở khóa không giới hạn báo giá, MiniCAD & 3D STEP!'
              : 'Unlock Unlimited Quotes, MiniCAD & 3D STEP!'}
          </Typography>
          <Typography variant="caption" color="text.secondary">
            {isVi
              ? `Quét mã QR hoặc nhắn Zalo ${contactFormatted} để được kỹ sư KamiraIndustries hỗ trợ mở khóa không giới hạn ngay trong 2 phút (dùng đồng bộ cả Web App & bản Windows).`
              : `Scan QR or message Zalo ${contactFormatted} for instant unlimited activation across Web App & Windows Desktop.`}
          </Typography>
          <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap sx={{ pt: 0.5 }}>
            <Button
              variant="contained"
              size="small"
              startIcon={<OpenInNewIcon />}
              href={zaloUrl}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="trial-limit-zalo-btn"
              sx={{ bgcolor: '#0068FF', '&:hover': { bgcolor: '#0052CC' }, fontWeight: 700 }}
            >
              {isVi ? `Liên hệ Zalo ${contactFormatted}` : `Contact Zalo ${contactFormatted}`}
            </Button>
            {onOpenAccountDialog && (
              <Button
                variant="outlined"
                size="small"
                startIcon={<VpnKeyIcon />}
                onClick={onOpenAccountDialog}
                data-testid="trial-limit-link-key-btn"
              >
                {isVi ? 'Nhập mã bản quyền' : 'Link License Key'}
              </Button>
            )}
          </Stack>
        </Stack>
      </Stack>
    </Stack>
  );
}

interface TrialLimitReachedDialogProps {
  onOpenAccountDialog?: () => void;
}

export default function TrialLimitReachedDialog({
  onOpenAccountDialog,
}: TrialLimitReachedDialogProps) {
  const { language } = useI18n();
  const isVi = language === 'vi';
  const [info, setInfo] = useState<TrialLimitReachedInfo | null>(null);

  useEffect(() => {
    return subscribeTrialLimitReached((nextInfo) => {
      setInfo(nextInfo);
    });
  }, []);

  if (!info) return null;

  return (
    <Dialog
      open={Boolean(info)}
      onClose={() => setInfo(null)}
      maxWidth="sm"
      fullWidth
      sx={{ zIndex: 1650 }}
      data-testid="trial-limit-reached-dialog"
    >
      <DialogTitle sx={{ fontWeight: 700 }}>
        {isVi
          ? `Đã chạm giới hạn ${info.used}/${info.limit} lượt Dùng thử hôm nay`
          : `Daily Trial Limit Reached (${info.used}/${info.limit})`}
      </DialogTitle>
      <DialogContent dividers>
        <TrialLimitReachedContent
          info={info}
          onOpenAccountDialog={
            onOpenAccountDialog
              ? () => {
                  setInfo(null);
                  onOpenAccountDialog();
                }
              : undefined
          }
        />
      </DialogContent>
      <DialogActions sx={{ px: 3, py: 1.5 }}>
        <Button onClick={() => setInfo(null)} variant="outlined">
          {isVi ? 'Đóng' : 'Close'}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
