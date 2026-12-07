/**
 * Smart Mobile Redirect Screen for MiniCAD (/cad) on Mobile (< 768px)
 *
 * Explains that precision 2D CAD drafting (35 AutoCAD commands) works best on PC/Tablet
 * and immediately gives 1-tap access to QuickPartDialog (25 standard templates) and
 * PhotoToCadModal (Camera-first Photo-to-CAD) plus Cloud Sync reminder.
 */

import { useState } from 'react';
import { Box, Button, Paper, Stack, Typography } from '@mui/material';
import ArchitectureIcon from '@mui/icons-material/Architecture';
import WidgetsOutlinedIcon from '@mui/icons-material/WidgetsOutlined';
import PhotoCameraIcon from '@mui/icons-material/PhotoCamera';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import CloudSyncIcon from '@mui/icons-material/CloudSync';
import { useNavigate } from 'react-router-dom';
import { useI18n } from '../../i18n';
import QuickPartDialog from '../QuickPart/QuickPartDialog';
import { PhotoToCadModal } from '../../features/photo-to-cad/components/PhotoToCadModal';

export default function MobileMiniCadRedirect() {
  const { language } = useI18n();
  const isVi = language === 'vi';
  const navigate = useNavigate();
  const [quickPartOpen, setQuickPartOpen] = useState(false);
  const [photoOpen, setPhotoOpen] = useState(false);

  return (
    <Box
      data-testid="minicad-mobile-redirect"
      sx={{
        minHeight: '100dvh',
        bgcolor: '#F5F7FA',
        display: 'flex',
        flexDirection: 'column',
        p: 2,
        pb: 'calc(16px + env(safe-area-inset-bottom, 0px))',
      }}
    >
      <Box sx={{ mb: 1.5 }}>
        <Button
          size="small"
          variant="text"
          startIcon={<ArrowBackIcon />}
          onClick={() => navigate('/')}
          data-testid="minicad-mobile-back-btn"
          sx={{ minHeight: 40, fontWeight: 600 }}
        >
          {isVi ? 'Quay lại Tổng quan' : 'Back to Dashboard'}
        </Button>
      </Box>

      <Paper
        elevation={0}
        variant="outlined"
        sx={{
          p: 2.5,
          borderRadius: 3,
          bgcolor: '#ffffff',
          textAlign: 'center',
          maxWidth: 480,
          width: '100%',
          mx: 'auto',
          my: 'auto',
        }}
      >
        <Stack spacing={2.25} alignItems="center">
          <Box
            sx={{
              width: 58,
              height: 58,
              borderRadius: 3,
              bgcolor: '#EFF6FF',
              border: '1px solid #BFDBFE',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#1976d2',
            }}
          >
            <ArchitectureIcon sx={{ fontSize: 32 }} />
          </Box>

          <Box>
            <Typography variant="h6" sx={{ fontWeight: 800, fontSize: '1.05rem', color: '#0F172A' }}>
              {isVi ? 'MiniCAD 2D tối ưu cho Máy tính' : 'MiniCAD 2D is Optimized for PC & Tablet'}
            </Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mt: 0.75, lineHeight: 1.55 }}>
              {isVi ? (
                <>
                  Vẽ kỹ thuật 35 lệnh AutoCAD (OSNAP, Trim, Offset, Fillet) cần chuột &amp; màn hình lớn.
                  Trên điện thoại, bạn có thể tạo chi tiết nhanh hơn ngay bằng 2 công cụ cảm ứng bên dưới —{' '}
                  <strong>mọi dữ liệu tự đồng bộ lên PC ở xưởng!</strong>
                </>
              ) : (
                <>
                  Precision 2D CAD drafting works best on a larger screen with a mouse. On mobile,
                  create parts in seconds with the 2 touch tools below —{' '}
                  <strong>everything stays synced with your PC via Cloud Sync!</strong>
                </>
              )}
            </Typography>
          </Box>

          <Stack spacing={1.25} sx={{ width: '100%' }}>
            <Button
              variant="contained"
              color="primary"
              fullWidth
              startIcon={<WidgetsOutlinedIcon />}
              onClick={() => setQuickPartOpen(true)}
              data-testid="minicad-mobile-quickpart-btn"
              sx={{ minHeight: 46, borderRadius: 2.5, fontWeight: 700, textTransform: 'none' }}
            >
              {isVi ? 'Chi tiết chuẩn (Quick Part — 25 mẫu)' : 'Standard Parts (Quick Part — 25 Templates)'}
            </Button>

            <Button
              variant="contained"
              color="success"
              fullWidth
              startIcon={<PhotoCameraIcon />}
              onClick={() => setPhotoOpen(true)}
              data-testid="minicad-mobile-photo-btn"
              sx={{ minHeight: 46, borderRadius: 2.5, fontWeight: 700, textTransform: 'none' }}
            >
              {isVi ? 'Chụp ảnh ra CAD (Photo-to-CAD)' : 'Photo to CAD (Camera)'}
            </Button>
          </Stack>

          <Box
            sx={{
              width: '100%',
              p: 1.5,
              borderRadius: 2,
              bgcolor: '#F8FAFC',
              border: '1px solid #E2E8F0',
              display: 'flex',
              alignItems: 'flex-start',
              gap: 1,
              textAlign: 'left',
            }}
          >
            <CloudSyncIcon color="primary" fontSize="small" sx={{ mt: 0.2, flexShrink: 0 }} />
            <Typography variant="caption" color="text.secondary" sx={{ lineHeight: 1.45 }}>
              {isVi
                ? 'Mẹo Cloud Sync: Đăng nhập cùng SĐT Zalo trên máy tính (PC) hoặc Tablet (≥ 768px) để mở lại và chỉnh sửa chi tiết trong MiniCAD 2D bất cứ lúc nào.'
                : 'Cloud Sync tip: Sign in with the same Zalo phone on PC or Tablet (≥ 768px) to continue editing drawings in full MiniCAD 2D.'}
            </Typography>
          </Box>
        </Stack>
      </Paper>

      <QuickPartDialog
        open={quickPartOpen}
        onClose={() => setQuickPartOpen(false)}
        onPartAdded={() => {
          setQuickPartOpen(false);
          navigate('/library');
        }}
      />

      <PhotoToCadModal
        open={photoOpen}
        onClose={() => setPhotoOpen(false)}
        origin="/upload"
        onAddedToQuote={() => {
          setPhotoOpen(false);
          navigate('/library');
        }}
      />
    </Box>
  );
}
