/**
 * In-App Feedback & Feature Request Dialog
 * Lets users describe new features they need, report non-crash bugs, or share UX feedback
 * right inside SmartCut with optional 1-click screenshot and optional DXF file attachment.
 */

import { useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControl,
  FormControlLabel,
  IconButton,
  InputLabel,
  MenuItem,
  Select,
  TextField,
  Typography,
} from '@mui/material';
import BugReportOutlinedIcon from '@mui/icons-material/BugReportOutlined';
import LightbulbOutlinedIcon from '@mui/icons-material/LightbulbOutlined';
import ChatBubbleOutlineIcon from '@mui/icons-material/ChatBubbleOutline';
import CameraAltOutlinedIcon from '@mui/icons-material/CameraAltOutlined';
import AttachFileIcon from '@mui/icons-material/AttachFile';
import CloseIcon from '@mui/icons-material/Close';
import SendIcon from '@mui/icons-material/Send';
import DownloadIcon from '@mui/icons-material/Download';
import { getAppPlatform } from '../../platform';
import { useResponsiveLayout } from '../../hooks/useResponsiveLayout';
import { useQuoteStore } from '../../stores/quoteStore';
import { getCompanyInfo } from '../../services/database';
import {
  MAX_FEEDBACK_DXF_BYTES,
  buildOfflineFeedbackBundle,
  captureAppScreenshot,
  sendUserFeedback,
  type FeedbackKind,
} from '../../services/feedbackService';
import { isWebGuestRestricted } from '../../services/webGuestMode';
import PrivacyPolicyDialog from '../Legal/PrivacyPolicyDialog';

interface FeedbackDialogProps {
  open: boolean;
  onClose: () => void;
  defaultKind?: FeedbackKind;
  routeOverride?: string;
}

export default function FeedbackDialog({
  open,
  onClose,
  defaultKind = 'feature',
  routeOverride,
}: FeedbackDialogProps) {
  const { isMobile } = useResponsiveLayout();
  const files = useQuoteStore((state) => state.files);

  const [kind, setKind] = useState<FeedbackKind>(defaultKind);
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [contact, setContact] = useState('');
  const [includeDiagnostics, setIncludeDiagnostics] = useState(false);
  const [feedbackConsent, setFeedbackConsent] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [screenshotData, setScreenshotData] = useState<string | null>(null);
  const [capturingShot, setCapturingShot] = useState(false);
  const [attachedDxf, setAttachedDxf] = useState<{ name: string; content: string } | null>(null);
  const [selectedQuoteFileId, setSelectedQuoteFileId] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successId, setSuccessId] = useState<string | null>(null);

  // Prefill contact from company info once on open
  useEffect(() => {
    if (!open) return;
    setError(null);
    setSuccessId(null);
    if (!contact) {
      getCompanyInfo()
        .then((info) => {
          if (info) {
            const suggested = [info.phone, info.email].filter(Boolean).join(' · ');
            if (suggested) setContact(suggested);
          }
        })
        .catch(() => undefined);
    }
  }, [open]);

  const resetAndClose = () => {
    setTitle('');
    setMessage('');
    setScreenshotData(null);
    setAttachedDxf(null);
    setSelectedQuoteFileId('');
    setIncludeDiagnostics(false);
    setFeedbackConsent(false);
    setError(null);
    setSuccessId(null);
    onClose();
  };

  const handleCaptureScreenshot = async () => {
    try {
      setCapturingShot(true);
      setError(null);
      const dataUrl = await captureAppScreenshot();
      setScreenshotData(dataUrl);
    } catch (err) {
      setError(`Không chụp được màn hình: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setCapturingShot(false);
    }
  };

  const attachDxfFromPath = async (filePath: string, displayName?: string) => {
    try {
      setError(null);
      const content = await getAppPlatform().files.readTextFile(filePath);
      if (content.length > MAX_FEEDBACK_DXF_BYTES) {
        setError('File DXF vượt quá giới hạn 500KB. Vui lòng chọn file nhỏ hơn hoặc mô tả thêm.');
        return;
      }
      const name = displayName || filePath.split(/[/\\]/).pop() || 'attached.dxf';
      setAttachedDxf({ name, content });
    } catch (err) {
      setError(`Không đọc được file DXF: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handlePickQuoteFile = async (fileId: string) => {
    setSelectedQuoteFileId(fileId);
    if (!fileId) {
      setAttachedDxf(null);
      return;
    }
    const target = files.find((f) => f.id === fileId);
    if (!target) return;
    const diskPath = target.originalFilePath || target.path;
    await attachDxfFromPath(diskPath, target.name);
  };

  const handleBrowseDxf = async () => {
    try {
      const dialogs = getAppPlatform().dialogs;
      if (dialogs.pickRawFile) {
        const pickedRaw = await dialogs.pickRawFile({
          filters: [{ name: 'DXF Drawing', extensions: ['dxf'] }],
        });
        if (!pickedRaw) return;
        setError(null);
        const content = new TextDecoder('utf-8').decode(pickedRaw.bytes);
        if (content.length > MAX_FEEDBACK_DXF_BYTES) {
          setError('File DXF vượt quá giới hạn 500KB. Vui lòng chọn file nhỏ hơn hoặc mô tả thêm.');
          return;
        }
        setSelectedQuoteFileId('');
        setAttachedDxf({ name: pickedRaw.name || 'attached.dxf', content });
        return;
      }

      const picked = await dialogs.openFiles({
        multiple: false,
        filters: [{ name: 'DXF Drawing', extensions: ['dxf'] }],
      });
      if (picked && picked[0]) {
        setSelectedQuoteFileId('');
        await attachDxfFromPath(picked[0]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleSubmit = async () => {
    if (!message.trim()) {
      setError('Vui lòng mô tả yêu cầu hoặc lỗi bạn gặp phải.');
      return;
    }
    if (!feedbackConsent) {
      setError('Vui lòng tích ô đồng ý gửi nội dung phản hồi để đội kỹ thuật tiếp nhận hỗ trợ.');
      return;
    }
    try {
      setSubmitting(true);
      setError(null);
      const res = await sendUserFeedback({
        kind,
        title,
        message,
        contact,
        screenshotData,
        dxfName: attachedDxf?.name ?? null,
        dxfContent: attachedDxf?.content ?? null,
        includeDiagnostics,
        consentAccepted: feedbackConsent,
        route: routeOverride,
      });
      if (!res.ok) {
        setError(res.error || 'Không gửi được phản hồi. Bạn có thể lưu file .json để gửi qua Zalo.');
        return;
      }
      setSuccessId(res.id || 'OK');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveOfflineFallback = async () => {
    const guestRestricted = isWebGuestRestricted();
    const bundle = buildOfflineFeedbackBundle({
      kind,
      title,
      message,
      contact,
      dxfName: attachedDxf ? (guestRestricted ? `${attachedDxf.name} (DXF omitted in Guest mode)` : attachedDxf.name) : null,
      dxfContent: guestRestricted ? null : (attachedDxf?.content ?? null),
      includeDiagnostics,
      route: routeOverride,
    });

    try {
      const saved = await getAppPlatform().dialogs.saveTextOutput({
        defaultFileName: `smartcut-feedback-${Date.now()}.json`,
        content: bundle,
        mimeType: 'application/json',
        filters: [{ name: 'JSON Report', extensions: ['json'] }],
      });
      if (saved) {
        setSuccessId(`OFFLINE (${saved.split(/[/\\]/).pop()})`);
      }
    } catch (err) {
      setError(`Không lưu được file: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  return (
    <>
    <Dialog
      open={open}
      onClose={submitting ? undefined : resetAndClose}
      maxWidth="sm"
      fullWidth
      fullScreen={isMobile}
      PaperProps={{ 'data-feedback-ignore': 'true' } as any}
    >
      <DialogTitle sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', pb: 1 }}>
        <Box>
          <Typography variant="h6" fontWeight={700}>
            Góp ý &amp; Báo lỗi SmartCut
          </Typography>
          <Typography variant="caption" color="text.secondary">
            Mô tả tính năng xưởng bạn đang cần hoặc lỗi gặp phải — gửi trực tiếp về đội phát triển.
          </Typography>
        </Box>
        <IconButton size="small" onClick={resetAndClose} disabled={submitting}>
          <CloseIcon fontSize="small" />
        </IconButton>
      </DialogTitle>

      <DialogContent dividers sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }} data-testid="feedback-dialog">
        {successId ? (
          <Alert severity="success" data-testid="feedback-success-alert">
            <Typography variant="subtitle2" fontWeight={700}>
              Cảm ơn bạn đã đóng góp cho SmartCut!
            </Typography>
            <Typography variant="body2">
              Phản hồi đã được ghi nhận thành công (Mã: <strong>{successId}</strong>). Đội ngũ kỹ
              thuật sẽ xem và phản hồi sớm nhất.
            </Typography>
          </Alert>
        ) : (
          <>
            {/* Kind selector */}
            <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
              <Chip
                icon={<LightbulbOutlinedIcon />}
                label="Yêu cầu tính năng"
                color={kind === 'feature' ? 'primary' : 'default'}
                variant={kind === 'feature' ? 'filled' : 'outlined'}
                onClick={() => setKind('feature')}
              />
              <Chip
                icon={<BugReportOutlinedIcon />}
                label="Báo lỗi (Bug)"
                color={kind === 'bug' ? 'error' : 'default'}
                variant={kind === 'bug' ? 'filled' : 'outlined'}
                onClick={() => setKind('bug')}
              />
              <Chip
                icon={<ChatBubbleOutlineIcon />}
                label="Góp ý khác"
                color={kind === 'feedback' ? 'success' : 'default'}
                variant={kind === 'feedback' ? 'filled' : 'outlined'}
                onClick={() => setKind('feedback')}
              />
            </Box>

            <TextField
              label="Tiêu đề ngắn (tùy chọn)"
              size="small"
              fullWidth
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={
                kind === 'feature'
                  ? 'VD: Thêm cột tính số đường chấn CNC vào báo giá'
                  : kind === 'bug'
                  ? 'VD: File DXF nhiều chi tiết bị thiếu lỗ khi nest'
                  : 'VD: Góp ý rút gọn bước chọn khách hàng'
              }
            />

            <TextField
              label="Mô tả chi tiết *"
              size="small"
              fullWidth
              required
              multiline
              minRows={4}
              maxRows={8}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              slotProps={{ htmlInput: { 'data-testid': 'feedback-message-input' } }}
              placeholder={
                kind === 'feature'
                  ? 'Xưởng bạn đang làm quy trình nào? Tính năng này sẽ giúp tiết kiệm thời gian ra sao?'
                  : 'Mô tả các bước thao tác dẫn tới lỗi hoặc kết quả bạn mong đợi...'
              }
            />

            <TextField
              label="SĐT / Zalo / Email liên hệ lại (tùy chọn)"
              size="small"
              fullWidth
              value={contact}
              onChange={(e) => setContact(e.target.value)}
              placeholder="VD: 0909 xxx xxx (Zalo)"
            />

            {/* Optional attachments: Screenshot & DXF */}
            <Box
              sx={{
                p: 1.25,
                bgcolor: '#f8fafc',
                border: '1px solid #e2e8f0',
                borderRadius: 1,
                display: 'flex',
                flexDirection: 'column',
                gap: 1,
              }}
            >
              <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'center' }}>
                <Button
                  size="small"
                  variant="outlined"
                  startIcon={
                    capturingShot ? (
                      <CircularProgress size={14} />
                    ) : (
                      <CameraAltOutlinedIcon fontSize="small" />
                    )
                  }
                  disabled={capturingShot || submitting}
                  onClick={handleCaptureScreenshot}
                >
                  {screenshotData ? 'Chụp lại màn hình' : 'Chụp màn hình hiện tại'}
                </Button>

                {files.length > 0 && (
                  <FormControl size="small" sx={{ minWidth: 190 }}>
                    <InputLabel>Đính kèm DXF đang mở</InputLabel>
                    <Select
                      value={selectedQuoteFileId}
                      label="Đính kèm DXF đang mở"
                      onChange={(e) => void handlePickQuoteFile(e.target.value)}
                    >
                      <MenuItem value="">
                        <em>Không đính kèm</em>
                      </MenuItem>
                      {files.map((f) => (
                        <MenuItem key={f.id} value={f.id}>
                          {f.name}
                        </MenuItem>
                      ))}
                    </Select>
                  </FormControl>
                )}

                <Button
                  size="small"
                  variant="text"
                  startIcon={<AttachFileIcon fontSize="small" />}
                  onClick={handleBrowseDxf}
                  data-testid="feedback-browse-dxf-btn"
                >
                  Chọn file DXF khác
                </Button>
              </Box>

              {screenshotData && (
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                  <Box
                    component="img"
                    src={screenshotData}
                    alt="Screenshot preview"
                    sx={{
                      width: 96,
                      height: 60,
                      objectFit: 'cover',
                      borderRadius: 1,
                      border: '1px solid #cbd5e1',
                    }}
                  />
                  <Typography variant="caption" color="text.secondary" sx={{ flex: 1 }}>
                    Đã đính kèm ảnh màn hình (~{Math.round((screenshotData.length * 0.75) / 1024)} KB)
                  </Typography>
                  <Button size="small" color="error" onClick={() => setScreenshotData(null)}>
                    Xóa ảnh
                  </Button>
                </Box>
              )}

              {attachedDxf && (
                <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <Chip
                    size="small"
                    color="info"
                    variant="outlined"
                    label={`📐 ${attachedDxf.name} (${Math.max(1, Math.round(attachedDxf.content.length / 1024))} KB)`}
                    onDelete={() => {
                      setAttachedDxf(null);
                      setSelectedQuoteFileId('');
                    }}
                  />
                </Box>
              )}
            </Box>

            <FormControlLabel
              control={
                <Checkbox
                  size="small"
                  checked={includeDiagnostics}
                  onChange={(e) => setIncludeDiagnostics(e.target.checked)}
                  inputProps={{ 'data-testid': 'feedback-diagnostics-checkbox' } as React.InputHTMLAttributes<HTMLInputElement>}
                />
              }
              label={
                <Typography variant="caption" color="text.secondary">
                  (Tùy chọn) Đính kèm thông tin kỹ thuật (phiên bản app, màn hình hiện tại, log lỗi gần nhất — không gửi bản vẽ khi bạn chưa chọn)
                </Typography>
              }
            />

            <FormControlLabel
              sx={{ alignItems: 'flex-start', m: 0 }}
              control={
                <Checkbox
                  size="small"
                  checked={feedbackConsent}
                  onChange={(e) => setFeedbackConsent(e.target.checked)}
                  sx={{ pt: 0.25 }}
                  inputProps={{ 'data-testid': 'feedback-consent-checkbox' } as React.InputHTMLAttributes<HTMLInputElement>}
                />
              }
              label={
                <Typography variant="caption" color="text.secondary" sx={{ lineHeight: 1.45 }}>
                  Tôi đồng ý gửi nội dung phản hồi (và thông tin liên hệ / ảnh / file DXF nếu tôi đã tự đính kèm ở trên) tới đội kỹ thuật SmartCut để hỗ trợ xử lý theo{' '}
                  <Box
                    component="button"
                    type="button"
                    onClick={() => setPrivacyOpen(true)}
                    sx={{
                      p: 0,
                      border: 0,
                      background: 'none',
                      color: 'primary.main',
                      cursor: 'pointer',
                      textDecoration: 'underline',
                      font: 'inherit',
                      fontWeight: 600,
                    }}
                  >
                    Chính sách bảo vệ dữ liệu cá nhân
                  </Box>
                  .
                </Typography>
              }
            />

            {error && (
              <Alert
                severity="error"
                action={
                  <Button
                    color="inherit"
                    size="small"
                    startIcon={<DownloadIcon fontSize="small" />}
                    onClick={handleSaveOfflineFallback}
                  >
                    Lưu file .json
                  </Button>
                }
              >
                {error}
              </Alert>
            )}
          </>
        )}
      </DialogContent>

      <DialogActions
        sx={{
          px: isMobile ? 2 : 2.5,
          py: 1.5,
          pb: isMobile ? 'calc(12px + env(safe-area-inset-bottom, 0px))' : 1.5,
        }}
      >
        {successId ? (
          <Button variant="contained" onClick={resetAndClose}>
            Đóng
          </Button>
        ) : (
          <>
            <Button onClick={resetAndClose} disabled={submitting}>
              Hủy
            </Button>
            <Button
              variant="contained"
              startIcon={submitting ? <CircularProgress size={16} color="inherit" /> : <SendIcon />}
              disabled={submitting || !message.trim() || !feedbackConsent}
              onClick={handleSubmit}
              data-testid="feedback-submit-btn"
            >
              {submitting ? 'Đang gửi...' : 'Gửi phản hồi'}
            </Button>
          </>
        )}
      </DialogActions>
    </Dialog>
    <PrivacyPolicyDialog open={privacyOpen} onClose={() => setPrivacyOpen(false)} />
    </>
  );
}
