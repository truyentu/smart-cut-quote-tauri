import {
  Alert,
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  IconButton,
  Stack,
  Typography,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import ShieldOutlinedIcon from '@mui/icons-material/ShieldOutlined';
import { useI18n } from '../../i18n';
import { useResponsiveLayout } from '../../hooks/useResponsiveLayout';
import { CURRENT_PDPL_CONSENT_VERSION } from '../../platform/web/saasApiClient';

export interface PrivacyPolicyDialogProps {
  open: boolean;
  onClose: () => void;
}

export default function PrivacyPolicyDialog({ open, onClose }: PrivacyPolicyDialogProps) {
  const { language } = useI18n();
  const isVi = language === 'vi';
  const { isMobile } = useResponsiveLayout();

  return (
    <Dialog
      open={open}
      onClose={onClose}
      maxWidth="md"
      fullWidth
      fullScreen={isMobile}
      sx={{ zIndex: 1700 }}
      data-testid="privacy-policy-dialog"
    >
      <DialogTitle sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', pb: 1 }}>
        <Stack direction="row" spacing={1} alignItems="center">
          <ShieldOutlinedIcon color="primary" />
          <Box>
            <Typography variant="h6" sx={{ fontWeight: 700, lineHeight: 1.25 }}>
              {isVi
                ? 'Chính sách Bảo vệ Dữ liệu Cá nhân & Điều khoản Cấp phép'
                : 'Personal Data Protection Policy & Software License Terms'}
            </Typography>
            <Stack direction="row" spacing={1} alignItems="center" sx={{ mt: 0.25 }}>
              <Chip
                size="small"
                variant="outlined"
                color="primary"
                label={`Phiên bản: ${CURRENT_PDPL_CONSENT_VERSION}`}
              />
              <Typography variant="caption" color="text.secondary">
                {isVi
                  ? 'Áp dụng cho SmartCut (Web App & Windows Desktop) — KamiraIndustries'
                  : 'Applies to SmartCut (Web App & Windows Desktop) — KamiraIndustries'}
              </Typography>
            </Stack>
          </Box>
        </Stack>
        <IconButton size="small" onClick={onClose} aria-label={isVi ? 'Đóng' : 'Close'}>
          <CloseIcon fontSize="small" />
        </IconButton>
      </DialogTitle>

      <DialogContent dividers>
        <Stack spacing={2}>
          <Alert severity="success" icon={<ShieldOutlinedIcon fontSize="small" />}>
            <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
              {isVi
                ? 'Cam kết Kiến trúc Local-First — SmartCut KHÔNG lưu dữ liệu kinh doanh của xưởng'
                : 'Local-First Guarantee — SmartCut Does NOT Store Your Workshop Business Data'}
            </Typography>
            <Typography variant="body2" sx={{ mt: 0.5 }}>
              {isVi
                ? 'SmartCut là phần mềm công cụ chạy trực tiếp trên thiết bị của người dùng (trình duyệt Web WASM / IndexedDB hoặc máy tính Windows). Toàn bộ báo giá, danh sách khách hàng của xưởng, đơn giá vật tư, tài khoản VietQR, chi phí vận hành và bản vẽ CAD (.DXF/.DWG/.STEP/ảnh) được lưu 100% cục bộ trên thiết bị của bạn. KamiraIndustries không thu thập, không lưu trữ và không xử lý thay dữ liệu khách hàng của xưởng.'
                : 'SmartCut is a client-side software tool running locally on your device (Web WASM/IndexedDB or Windows Desktop). All quotes, workshop clients, material prices, VietQR bank details, shop expenses, and CAD files stay 100% on your device. KamiraIndustries does not collect, store, or process your workshop customers’ data on your behalf.'}
            </Typography>
          </Alert>

          <Box>
            <Typography variant="subtitle2" sx={{ fontWeight: 700, mb: 0.5 }}>
              {isVi
                ? '1. Dữ liệu tối thiểu máy chủ cấp phép SmartCut lưu trữ & mục đích xử lý'
                : '1. Minimal Data Stored on SmartCut License Server & Purposes'}
            </Typography>
            <Typography variant="body2" color="text.secondary" component="div">
              <ul style={{ margin: '4px 0', paddingLeft: 20 }}>
                <li>
                  <strong>{isVi ? 'Tạo tài khoản & cấp phép bản quyền:' : 'Account & License Provisioning:'}</strong>{' '}
                  {isVi
                    ? 'Tên xưởng/đơn vị, Số điện thoại (Zalo), Email (nếu cung cấp), mật khẩu đã băm một chiều (PBKDF2-SHA256 — không lưu mật khẩu gốc), gói bản quyền, thời hạn sử dụng và bằng chứng đồng ý.'
                    : 'Workshop/company name, Zalo phone number, optional email, one-way hashed password (PBKDF2-SHA256), license tier/expiry, and consent proof.'}
                </li>
                <li>
                  <strong>{isVi ? 'Kích hoạt bản Desktop Windows (nếu dùng):' : 'Windows Desktop Activation (optional):'}</strong>{' '}
                  {isVi
                    ? 'Mã định danh phần cứng máy tính (hash) và tên hệ điều hành nhằm kiểm soát giới hạn số máy của gói bản quyền.'
                    : 'Hardware fingerprint hash and OS info strictly to enforce per-license machine seat limits.'}
                </li>
                <li>
                  <strong>{isVi ? 'Hỗ trợ kỹ thuật / Góp ý (chỉ khi bạn chủ động gửi):' : 'Support / Feedback (only when explicitly submitted):'}</strong>{' '}
                  {isVi
                    ? 'Nội dung mô tả, thông tin liên hệ và ảnh màn hình/file DXF chỉ được gửi khi bạn tự chọn đính kèm và tích ô đồng ý. Tính năng gửi báo lỗi tự động (Auto-Crash) luôn TẮT mặc định.'
                    : 'Feedback message, optional contact, and optional screenshot/DXF are sent only when you actively attach them and check consent. Auto-crash reporting is OFF by default.'}
                </li>
              </ul>
            </Typography>
          </Box>

          <Divider />

          <Box>
            <Typography variant="subtitle2" sx={{ fontWeight: 700, mb: 0.5 }}>
              {isVi
                ? '2. Cam kết không theo dõi hành vi & không chia sẻ trái phép'
                : '2. Zero Behavioral Tracking & No Unauthorized Sharing'}
            </Typography>
            <Typography variant="body2" color="text.secondary">
              {isVi
                ? 'SmartCut không chạy công cụ theo dõi hành vi sử dụng trực tuyến, không chấm điểm hành vi người dùng, không bán hoặc chia sẻ dữ liệu cá nhân của bạn cho bên thứ ba, và không gửi thông tin cá nhân (tên, SĐT, email, file đính kèm) sang dịch vụ nhắn tin bên ngoài.'
                : 'SmartCut does not track online behavioral profiles, does not sell or share personal data with third parties, and never relays personal data (name, phone, email, or files) to external messaging bots.'}
            </Typography>
          </Box>

          <Divider />

          <Box>
            <Typography variant="subtitle2" sx={{ fontWeight: 700, mb: 0.5 }}>
              {isVi
                ? '3. Quyền của bạn theo Luật Bảo vệ Dữ liệu Cá nhân (Luật 91/2025/QH15)'
                : '3. Your Data Subject Rights (Vietnam PDPL 91/2025/QH15)'}
            </Typography>
            <Typography variant="body2" color="text.secondary" component="div">
              <ul style={{ margin: '4px 0', paddingLeft: 20 }}>
                <li>
                  <strong>{isVi ? 'Quyền xem, chỉnh sửa & xuất dữ liệu:' : 'Access, Rectification & Portability:'}</strong>{' '}
                  {isVi
                    ? 'Thực hiện ngay lập tức trong mục Tài khoản → Thông tin tài khoản / Tải dữ liệu tài khoản (.json).'
                    : 'Available instantly inside Account → Edit Profile / Export Account Data (.json).'}
                </li>
                <li>
                  <strong>{isVi ? 'Quyền xóa dữ liệu & rút lại đồng ý:' : 'Erasure & Withdrawal of Consent:'}</strong>{' '}
                  {isVi
                    ? 'Bạn có thể tự xóa ngay lập tức bản sao đám mây cũ (nếu có) hoặc xóa vĩnh viễn toàn bộ tài khoản & dữ liệu cá nhân trên máy chủ trong mục Tài khoản.'
                    : 'You can immediately wipe any legacy cloud copy or permanently delete your account and all server-side data inside Account.'}
                </li>
                <li>
                  <strong>{isVi ? 'Thời hạn phản hồi yêu cầu hỗ trợ:' : 'Response SLA:'}</strong>{' '}
                  {isVi
                    ? 'Mọi yêu cầu gửi qua Zalo 0377.472.967 sẽ được phản hồi trong tối đa 02 ngày làm việc, hoàn tất xem/sửa trong tối đa 10 ngày và xóa dữ liệu trong tối đa 20 ngày.'
                    : 'Requests submitted via Zalo 0377.472.967 are answered within 2 business days, fulfilled within 10 days (access/edit) or 20 days (deletion).'}
                </li>
              </ul>
            </Typography>
          </Box>

          <Divider />

          <Box>
            <Typography variant="subtitle2" sx={{ fontWeight: 700, mb: 0.5 }}>
              {isVi
                ? '4. Trách nhiệm sao lưu & bản quyền phần mềm'
                : '4. Backup Responsibility & Software License'}
            </Typography>
            <Typography variant="body2" color="text.secondary">
              {isVi
                ? 'Vì dữ liệu báo giá và bản vẽ CAD nằm hoàn toàn trên thiết bị của bạn, vui lòng sử dụng nút "Tải gói sao lưu xưởng (.smartcut.zip)" định kỳ để lưu dự phòng ra ổ đĩa hoặc Google Drive/OneDrive riêng của xưởng. Đối với tài khoản đã từng đồng bộ đám mây trước đây, bạn có thể tải bản sao cũ về máy và bấm xóa vĩnh viễn bản sao trên máy chủ ngay trong mục Tài khoản.'
                : 'Because workshop quotes and CAD files remain solely on your device, please periodically export a complete `.smartcut.zip` backup to your local drive or your own Google Drive/OneDrive. Accounts with a pre-migration legacy cloud copy can download it once and permanently delete the server copy inside Account.'}
            </Typography>
          </Box>
        </Stack>
      </DialogContent>

      <DialogActions sx={{ px: 3, py: 1.5 }}>
        <Button variant="contained" onClick={onClose} data-testid="privacy-policy-close-btn">
          {isVi ? 'Đã hiểu & Đóng' : 'Understood & Close'}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
