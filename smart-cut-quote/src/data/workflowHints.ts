/**
 * Centralized bilingual (VI/EN) catalog for Smart Hover Tooltips
 * and context-aware Workflow Step Hints.
 */

import type { Language } from '../i18n';
import type { Client, DxfFile, MaterialCostByType, NestingResult } from '../types/quote';
import type { BatchedNestingResult } from '../services/nestingService';

export type WorkflowNavId =
  | 'nav.dashboard'
  | 'nav.cad'
  | 'nav.upload'
  | 'nav.library'
  | 'nav.nesting'
  | 'nav.summary'
  | 'nav.reports'
  | 'nav.settings';

export type ActionHintId =
  // Header
  | 'header.feedback'
  | 'header.account'
  | 'header.desktopAccount'
  // Dashboard
  | 'dashboard.newQuote'
  | 'dashboard.loadSamples'
  | 'dashboard.openMiniCad'
  // FileUpload
  | 'upload.pickFiles'
  | 'upload.fromPhoto'
  | 'upload.quickPart'
  | 'upload.loadSamples'
  | 'upload.nextToLibrary'
  // PartLibrary
  | 'library.back'
  | 'library.drawNewPart'
  | 'library.fromPhoto'
  | 'library.dxfExportMode'
  | 'library.exportDxfZip'
  | 'library.editPrice'
  | 'library.bulkAssignMaterial'
  | 'library.calculateQuote'
  // Nesting
  | 'nesting.sheetPresets'
  | 'nesting.remnantToggle'
  | 'nesting.autoFillStandard'
  | 'nesting.optimizationMode'
  | 'nesting.rotationMode'
  | 'nesting.coEdge'
  | 'nesting.advancedSettings'
  | 'nesting.recalculate'
  | 'nesting.updateQuotePrices'
  | 'nesting.exportDxf'
  | 'nesting.openInMiniCad'
  | 'nesting.exportJobSheet'
  | 'nesting.saveRemnant'
  | 'nesting.back'
  | 'nesting.continueSummary'
  // Summary
  | 'summary.saveAndPdf'
  | 'summary.copyZalo'
  | 'summary.exportExcel'
  | 'summary.exportJobSheet'
  | 'summary.editCost'
  // MiniCAD (quote bridge controls only)
  | 'cad.saveDxf'
  | 'cad.saveDxfAs'
  | 'cad.exportDxfCopy'
  | 'cad.exportForgivingDxf'
  | 'cad.backToQuote'
  | 'cad.reviewParts';

export interface HintContent {
  title: string;
  description: string;
  nextStep?: string;
}

export interface QuoteWorkflowProgress {
  totalFiles: number;
  selectedFiles: number;
  missingMaterialCount: number;
  hasNestingResult: boolean;
  hasClient: boolean;
}

interface BilingualHint {
  vi: { title: string; description: string };
  en: { title: string; description: string };
}

export const ACTION_HINTS: Record<ActionHintId, BilingualHint> = {
  // Header
  'header.feedback': {
    vi: {
      title: 'Gửi góp ý hoặc báo lỗi',
      description: 'Nhắn yêu cầu tính năng mới hoặc báo sự cố trực tiếp cho đội ngũ SmartCut (có thể đính kèm ảnh chụp hoặc file DXF nếu bạn đồng ý).',
    },
    en: {
      title: 'Send Feedback or Bug Report',
      description: 'Share feature requests or report an issue directly to the SmartCut team (optional screenshot or DXF attachment with your consent).',
    },
  },
  'header.account': {
    vi: {
      title: 'Quản lý tài khoản & Sao lưu dữ liệu',
      description: 'Xem thời hạn gói, xuất/khôi phục file sao lưu trọn gói .smartcut.zip, đổi mật khẩu hoặc thực hiện quyền dữ liệu cá nhân.',
    },
    en: {
      title: 'Account & Backup Management',
      description: 'Check license status, export/restore full .smartcut.zip workshop backups, change password, or manage personal data rights.',
    },
  },
  'header.desktopAccount': {
    vi: {
      title: 'Liên kết tài khoản bản quyền (tùy chọn)',
      description: 'Đăng nhập tài khoản SmartCut để kiểm tra gói hoặc tải bản sao Cloud cũ một lần. 100% báo giá & bản vẽ vẫn lưu cục bộ trên máy này.',
    },
    en: {
      title: 'Link License Account (Optional)',
      description: 'Sign in to check your license or pull a legacy cloud copy once. 100% of quotes and CAD files remain local on this PC.',
    },
  },

  // Dashboard
  'dashboard.newQuote': {
    vi: {
      title: 'Bắt đầu báo giá mới',
      description: 'Tạo một đơn báo giá trống và chuyển sang Bước 1 (Tải file lên) để nạp bản vẽ DXF, DWG hoặc 3D STEP.',
    },
    en: {
      title: 'Start New Quote',
      description: 'Create a blank quote and go to Step 1 (File Upload) to load DXF, DWG, or 3D STEP drawings.',
    },
  },
  'dashboard.loadSamples': {
    vi: {
      title: 'Chạy thử với 3 chi tiết mẫu có sẵn',
      description: 'Tự động nạp 3 bản vẽ cắt laser chuẩn để bạn trải nghiệm ngay quy trình Thư viện → Xếp phôi → Báo giá mà chưa cần chuẩn bị file.',
    },
    en: {
      title: 'Try With 3 Built-In Sample Parts',
      description: 'Loads 3 ready-made laser cutting parts so you can test Library → Nesting → Quote immediately without preparing files.',
    },
  },
  'dashboard.openMiniCad': {
    vi: {
      title: 'Mở trình vẽ Mini CAD 2D',
      description: 'Vẽ nhanh bản vẽ chi tiết mới bằng lệnh CAD quen thuộc (LINE, REC, CIRCLE, OFFSET...) hoặc sửa file DXF bị hở nét rồi đưa thẳng vào báo giá.',
    },
    en: {
      title: 'Open Mini CAD 2D Editor',
      description: 'Draw new parts with familiar CAD commands (LINE, REC, CIRCLE, OFFSET...) or repair open DXF contours and send straight to your quote.',
    },
  },

  // FileUpload
  'upload.pickFiles': {
    vi: {
      title: 'Chọn file bản vẽ từ máy tính',
      description: 'Hỗ trợ .DXF, .DWG (tự tách nhiều chi tiết trong 1 file) và file 3D .STEP/.STP (tự trải phẳng tôn chấn & đếm số đường chấn).',
    },
    en: {
      title: 'Select Drawing Files from Device',
      description: 'Supports .DXF, .DWG (auto-splits multi-part sheets) and 3D .STEP/.STP (auto-unfolds sheet metal & counts bends).',
    },
  },
  'upload.fromPhoto': {
    vi: {
      title: 'Chuyển ảnh chụp sang bản vẽ DXF',
      description: 'Chụp ảnh bản vẽ tay hoặc mẫu thực tế rồi hiệu chuẩn kích thước để xuất thành đường cắt DXF đưa thẳng vào báo giá.',
    },
    en: {
      title: 'Photo to CAD DXF',
      description: 'Convert a photo of a sketch or physical sample into a scaled DXF cutting contour for your quote.',
    },
  },
  'upload.quickPart': {
    vi: {
      title: 'Tạo nhanh chi tiết hình học chuẩn',
      description: 'Nhập kích thước trực tiếp cho tấm chữ nhật, mặt bích tròn, thanh dài có lỗ... mà không cần mở phần mềm CAD.',
    },
    en: {
      title: 'Quick Parametric Part',
      description: 'Enter dimensions directly for plates, circular flanges, slotted brackets, etc. without opening a CAD editor.',
    },
  },
  'upload.loadSamples': {
    vi: {
      title: 'Nạp 3 chi tiết DXF mẫu',
      description: 'Thêm sẵn 3 chi tiết mẫu vào danh sách để thử nghiệm ngay quy trình gán vật liệu, xếp phôi và tính giá.',
    },
    en: {
      title: 'Load 3 Sample DXF Parts',
      description: 'Adds 3 sample parts to the queue so you can immediately test material assignment, nesting, and pricing.',
    },
  },
  'upload.nextToLibrary': {
    vi: {
      title: 'Sang Bước 2: Thư viện chi tiết',
      description: 'Chuyển toàn bộ file đã tải sang màn hình Thư viện để gán vật liệu, độ dày, số lượng và công đoạn phụ (chấn, taro, sơn...).',
    },
    en: {
      title: 'Proceed to Step 2: Part Library',
      description: 'Move loaded files to the Part Library to assign materials, thicknesses, quantities, and secondary operations.',
    },
  },

  // PartLibrary
  'library.back': {
    vi: {
      title: 'Quay lại Bước 1 (Tải file lên)',
      description: 'Trở về màn hình tải file để thêm bản vẽ mới hoặc tách lại file nhiều chi tiết (dữ liệu hiện tại vẫn được giữ nguyên).',
    },
    en: {
      title: 'Back to Step 1 (File Upload)',
      description: 'Return to File Upload to add more drawings or re-split multi-part files (current parts are preserved).',
    },
  },
  'library.drawNewPart': {
    vi: {
      title: 'Vẽ thêm chi tiết mới bằng Mini CAD',
      description: 'Mở Mini CAD để vẽ trực tiếp chi tiết 2D mới; khi bấm "Kiểm tra part", chi tiết sẽ tự động thêm vào danh sách báo giá này.',
    },
    en: {
      title: 'Draw New Part in Mini CAD',
      description: 'Opens Mini CAD to sketch a new 2D part; clicking "Review Part" adds it directly back into this quote.',
    },
  },
  'library.fromPhoto': {
    vi: {
      title: 'Thêm chi tiết từ ảnh chụp',
      description: 'Tạo biên dạng cắt DXF từ ảnh chụp mẫu thực tế hoặc bản vẽ phác thảo và thêm ngay vào thư viện đơn này.',
    },
    en: {
      title: 'Add Part From Photo',
      description: 'Generate a DXF cutting profile from a photo of a sample or sketch and append it to this quote.',
    },
  },
  'library.dxfExportMode': {
    vi: {
      title: 'Chọn định dạng xuất file DXF lẻ',
      description: 'Chọn xuất DXF chuẩn CypCut (giữ layer đường chấn nét đứt riêng) hoặc DXF đường cắt thuần để nạp trực tiếp vào máy cắt laser.',
    },
    en: {
      title: 'Individual DXF Export Mode',
      description: 'Choose CypCut-ready DXF (preserves dashed bend line layers) or clean cut-only DXF for laser CNC controllers.',
    },
  },
  'library.exportDxfZip': {
    vi: {
      title: 'Tải trọn bộ file DXF dạng nén .ZIP',
      description: 'Đóng gói tất cả các chi tiết đang được tích chọn trong danh sách thành 1 file .ZIP sạch để chuyển cho bộ phận lập trình cắt.',
    },
    en: {
      title: 'Export Selected DXF Parts (.ZIP)',
      description: 'Bundles all checked parts in the table into a single clean .ZIP archive ready for CAM / laser operators.',
    },
  },
  'library.editPrice': {
    vi: {
      title: 'Điều chỉnh đơn giá nhanh',
      description: 'Mở bảng sửa giá gia công, hệ số lợi nhuận hoặc đơn giá từng chi tiết trước hoặc sau khi chạy xếp phôi.',
    },
    en: {
      title: 'Quick Price Editor',
      description: 'Adjust fabrication rates, profit markup, or individual part prices before or after nesting.',
    },
  },
  'library.bulkAssignMaterial': {
    vi: {
      title: 'Gán vật liệu hàng loạt cho các part đã chọn',
      description: 'Áp dụng cùng một loại vật liệu & độ dày cho toàn bộ các dòng đang tích chọn chỉ với 1 bấm, không phải chọn từng dòng.',
    },
    en: {
      title: 'Bulk Assign Material to Selected Parts',
      description: 'Applies the selected material grade and thickness to every checked row at once.',
    },
  },
  'library.calculateQuote': {
    vi: {
      title: 'Xếp phôi & Tính tiền vật tư thực tế (Bước 3)',
      description: 'Bảng hiện tại mới tính phí gia công (cắt/chấn/công đoạn). Bấm nút này để xếp chung tất cả chi tiết lên tấm tôn, tính đủ cả phần phôi bỏ đi và chuyển sang Bước 3 (Bố trí cắt).',
    },
    en: {
      title: 'Run Nesting & Price Sheet Material (Step 3)',
      description: 'This table shows fabrication cost only. Click to nest all parts onto shared stock sheets (including scrap/skeleton) and open Step 3 (Nesting).',
    },
  },

  // Nesting
  'nesting.sheetPresets': {
    vi: {
      title: 'Chọn nhanh khổ tôn tiêu chuẩn',
      description: 'Chuyển đổi nhanh kích thước tấm tôn nguyên khổ (1220×2440, 1500×3000, 1500×6000...) dùng làm phôi chính khi xếp cắt.',
    },
    en: {
      title: 'Standard Sheet Size Presets',
      description: 'Quickly select the primary stock sheet dimensions (1220×2440, 1500×3000, 1500×6000...) used for nesting.',
    },
  },
  'nesting.remnantToggle': {
    vi: {
      title: 'Ưu tiên dùng phôi lẻ / Tấm đề-xê tồn kho',
      description: 'Bật để ưu tiên xếp chi tiết vào các tấm tôn cắt dư (đề-xê) có kích thước lẻ trước khi phải cắt sang tấm tôn nguyên khổ mới.',
    },
    en: {
      title: 'Prioritize Remnant / Offcut Sheets',
      description: 'Enable to nest parts onto leftover custom-size remnant sheets first before consuming full standard stock sheets.',
    },
  },
  'nesting.autoFillStandard': {
    vi: {
      title: 'Tự bù khổ chuẩn khi phôi lẻ không đủ chỗ',
      description: 'Nếu số tấm phôi lẻ/đề-xê không chứa hết toàn bộ chi tiết, hệ thống sẽ tự động lấy thêm tấm khổ chuẩn để xếp nốt phần còn lại.',
    },
    en: {
      title: 'Auto-Fill With Standard Sheets',
      description: 'If remnant sheets cannot fit all parts, automatically adds standard stock sheets for the remaining parts.',
    },
  },
  'nesting.optimizationMode': {
    vi: {
      title: 'Chế độ tốc độ xếp phôi',
      description: '"Nhanh (~10s)" phù hợp để báo giá gấp cho khách; "Tối ưu kỹ (~60s)" chạy sâu hơn để tiết kiệm tối đa phế liệu tôn.',
    },
    en: {
      title: 'Nesting Optimization Mode',
      description: '"Fast (~10s)" is ideal for instant quoting; "Thorough (~60s)" searches deeper to minimize material scrap.',
    },
  },
  'nesting.rotationMode': {
    vi: {
      title: 'Quy tắc xoay chi tiết trên tấm tôn',
      description: '"Tự động" xoay tự do để lợi tôn nhất; "Theo thớ" khóa 0°/180° cho Inox xước HL/tôn nhám; "Vuông 90°" chỉ xoay bội số 90°.',
    },
    en: {
      title: 'Part Rotation Constraint',
      description: '"Auto" rotates freely for max utilization; "Grain" locks 0°/180° for brushed stainless; "90°" allows orthogonal rotations only.',
    },
  },
  'nesting.coEdge': {
    vi: {
      title: 'Cắt chung đường (Co-Edge)',
      description: 'Ghép sát các cạnh thẳng song song (khe hở = 0) để đầu laser đi 1 đường cắt chung cho 2 chi tiết — giảm chiều dài cắt & tiết kiệm tôn.',
    },
    en: {
      title: 'Common-Line Cutting (Co-Edge)',
      description: 'Merges adjacent straight edges (0 mm gap) so the laser shares one cut path between neighboring parts, saving time and material.',
    },
  },
  'nesting.advancedSettings': {
    vi: {
      title: 'Thông số kỹ thuật xếp phôi nâng cao',
      description: 'Chỉnh khoảng cách giữa các chi tiết (part spacing), chừa mép biên tấm tôn và các tùy chọn cắt nhiều tấm.',
    },
    en: {
      title: 'Advanced Nesting Parameters',
      description: 'Configure part-to-part spacing, sheet border margin, and multi-sheet options.',
    },
  },
  'nesting.recalculate': {
    vi: {
      title: 'Tính lại bố trí cắt với thông số mới',
      description: 'Chạy lại thuật toán xếp phôi sau khi bạn thay đổi khổ tôn, tấm đề-xê, góc xoay hoặc bật/tắt cắt chung đường.',
    },
    en: {
      title: 'Recalculate Nesting Layout',
      description: 'Re-runs the nesting engine after changing sheet sizes, remnants, rotation rules, or Co-Edge settings.',
    },
  },
  'nesting.updateQuotePrices': {
    vi: {
      title: 'Chốt lượng tôn thực tế vào báo giá',
      description: 'Cập nhật ngay chi phí vật liệu & gia công từ kết quả xếp phôi hiện tại vào đơn báo giá (bước cần làm nếu bạn vừa bấm Tính lại).',
    },
    en: {
      title: 'Apply Material Cost to Quote',
      description: 'Commits the actual sheet area and fabrication cost from this nesting layout into your quote summary.',
    },
  },
  'nesting.exportDxf': {
    vi: {
      title: 'Xuất file DXF cả tấm đã xếp phôi',
      description: 'Tải file .DXF hoàn chỉnh của bố trí cắt để nạp thẳng vào phần mềm điều khiển máy laser (CypCut, Bochu, Bystronic...).',
    },
    en: {
      title: 'Export Nested Sheet DXF',
      description: 'Downloads the full nested sheet layout as a .DXF file ready for laser CNC software (CypCut, Bochu, etc.).',
    },
  },
  'nesting.openInMiniCad': {
    vi: {
      title: 'Mở bố trí tấm trong Mini CAD',
      description: 'Chuyển bản vẽ tấm đã xếp sang Mini CAD để chỉnh sửa thủ công, thêm cầu giữ phôi hoặc kiểm tra kích thước chi tiết.',
    },
    en: {
      title: 'Open Layout in Mini CAD',
      description: 'Opens the nested sheet inside Mini CAD for manual tweaks, micro-joints, or dimensional inspection.',
    },
  },
  'nesting.exportJobSheet': {
    vi: {
      title: 'Xuất Lệnh cắt xưởng (PDF)',
      description: 'Tạo phiếu lệnh sản xuất PDF có sơ đồ tấm tôn, danh sách chi tiết và số lượng cần cắt để in giao cho thợ đứng máy.',
    },
    en: {
      title: 'Export Workshop Job Sheet (PDF)',
      description: 'Generates a printable PDF shop-floor job sheet with sheet layout map, part IDs, and cutting quantities.',
    },
  },
  'nesting.saveRemnant': {
    vi: {
      title: 'Lưu phần tôn dư vào kho Đề-xê',
      description: 'Ghi nhận mảnh tôn còn thừa đủ lớn sau khi cắt vào danh sách phôi lẻ tồn kho để tận dụng cho các đơn báo giá sau.',
    },
    en: {
      title: 'Save Leftover Strip as Remnant',
      description: 'Stores the usable leftover sheet rectangle in your remnant inventory for future quotes.',
    },
  },
  'nesting.back': {
    vi: {
      title: 'Quay lại Bước 2 (Thư viện chi tiết)',
      description: 'Trở về Thư viện để đổi vật liệu, số lượng hoặc thêm công đoạn phụ (chấn, taro, sơn...).',
    },
    en: {
      title: 'Back to Step 2 (Part Library)',
      description: 'Return to the Part Library to edit materials, quantities, or secondary operations.',
    },
  },
  'nesting.continueSummary': {
    vi: {
      title: 'Tiếp tục sang Bước 4 (Tổng kết báo giá)',
      description: 'Chốt kết quả xếp phôi và chuyển sang trang Tổng kết để chọn khách hàng, chỉnh chiết khấu/VAT và xuất PDF báo giá.',
    },
    en: {
      title: 'Continue to Step 4 (Quote Summary)',
      description: 'Confirm this nesting result and proceed to Summary to pick a client, set discount/VAT, and export the quote PDF.',
    },
  },

  // Summary
  'summary.saveAndPdf': {
    vi: {
      title: 'Lưu báo giá & Xuất file PDF gửi khách',
      description: 'Lưu đơn báo giá vào lịch sử trên máy này đồng thời tạo ngay file PDF báo giá chuyên nghiệp (có kèm mã VietQR nếu đã cấu hình STK).',
    },
    en: {
      title: 'Save Quote & Export Customer PDF',
      description: 'Saves this quote locally and generates a clean customer-ready PDF (with VietQR payment code if bank info is configured).',
    },
  },
  'summary.copyZalo': {
    vi: {
      title: 'Copy báo giá dạng tin nhắn Zalo',
      description: 'Sao chép nhanh bảng tóm tắt vật tư, số lượng và tổng tiền chuẩn format gọn đẹp để dán thẳng vào khung chat Zalo gửi khách.',
    },
    en: {
      title: 'Copy Zalo Message Summary',
      description: 'Copies a neatly formatted text summary of materials, quantities, and totals ready to paste into Zalo chat.',
    },
  },
  'summary.exportExcel': {
    vi: {
      title: 'Xuất bảng kê báo giá Excel (.xlsx)',
      description: 'Tải file Excel chi tiết từng hạng mục cắt, vật tư và công đoạn phụ để gửi phòng mua hàng hoặc lưu kế toán.',
    },
    en: {
      title: 'Export Excel Breakdown (.xlsx)',
      description: 'Downloads a structured Excel spreadsheet with per-part cutting, material, and operation costs for procurement or accounting.',
    },
  },
  'summary.exportJobSheet': {
    vi: {
      title: 'Xuất Lệnh cắt xưởng (PDF)',
      description: 'Tạo phiếu lệnh sản xuất PDF (ẩn đơn giá tiền) gồm sơ đồ xếp phôi và danh sách chi tiết để giao trực tiếp xuống xưởng cắt.',
    },
    en: {
      title: 'Export Workshop Job Sheet (PDF)',
      description: 'Generates a price-free shop-floor PDF with nesting maps and part lists for laser/bending operators.',
    },
  },
  'summary.editCost': {
    vi: {
      title: 'Mở bảng chi tiết & điều chỉnh giá',
      description: 'Xem cấu thành chi phí vật tư, tiền cắt, tiền đục mồi, lợi nhuận và điều chỉnh trực tiếp nếu cần chốt giá tay với khách.',
    },
    en: {
      title: 'Open Cost Breakdown Editor',
      description: 'Inspect material, cutting, piercing, and markup costs and fine-tune line prices directly.',
    },
  },

  // MiniCAD (Quote-bridge & file-export controls ONLY)
  'cad.saveDxf': {
    vi: {
      title: 'Lưu đè bản vẽ DXF hiện tại (Ctrl+S)',
      description: 'Lưu thay đổi trực tiếp vào tệp DXF đang mở. Nếu muốn đưa chi tiết mới vẽ vào báo giá, bấm nút "Kiểm tra part" ở góc phải.',
    },
    en: {
      title: 'Save Current DXF (Ctrl+S)',
      description: 'Saves changes to the active DXF file. To add a newly drawn part to your quote, click "Review Part" on the top right.',
    },
  },
  'cad.saveDxfAs': {
    vi: {
      title: 'Lưu thành file DXF mới (Ctrl+Shift+S)',
      description: 'Tải hoặc lưu bản vẽ hiện tại ra một tệp .DXF mới trên máy tính của bạn.',
    },
    en: {
      title: 'Save DXF As New File (Ctrl+Shift+S)',
      description: 'Saves or downloads the current drawing to a new .DXF file on your computer.',
    },
  },
  'cad.exportDxfCopy': {
    vi: {
      title: 'Xuất bản sao DXF chuẩn máy cắt',
      description: 'Xuất 1 bản sao .DXF độc lập đã chuẩn hóa đường nét để chuyển sang phần mềm CAM/Laser.',
    },
    en: {
      title: 'Export Clean DXF Copy',
      description: 'Exports an independent laser-ready .DXF copy for external CAM/CNC software.',
    },
  },
  'cad.exportForgivingDxf': {
    vi: {
      title: 'Xuất DXF+ (Giữ nguyên phiên bản CAD gốc)',
      description: 'Xuất bản sao DXF bảo toàn cấu trúc phiên bản R12..2018+ để tương thích tối đa với các đời máy cắt cũ hoặc AutoCAD.',
    },
    en: {
      title: 'Export Forgiving DXF+ (Passthrough)',
      description: 'Exports a copy preserving original R12..2018+ DXF structures for maximum compatibility with legacy CNC controllers.',
    },
  },
  'cad.backToQuote': {
    vi: {
      title: 'Quay về trang báo giá trước đó',
      description: 'Đóng không gian Mini CAD và trở lại bước Tải lên / Thư viện của đơn báo giá hiện tại.',
    },
    en: {
      title: 'Return to Quote Workflow',
      description: 'Leaves Mini CAD and returns to the Upload or Part Library step of your active quote.',
    },
  },
  'cad.reviewParts': {
    vi: {
      title: 'Kiểm tra biên dạng & Đưa thẳng vào báo giá',
      description: 'Tự động kiểm tra đường cắt khép kín, tách part và thêm (hoặc cập nhật) chi tiết vừa vẽ/sửa vào Thư viện báo giá.',
    },
    en: {
      title: 'Validate Contours & Send to Quote',
      description: 'Checks closed cutting contours, extracts parts, and adds or updates them directly in your Part Library.',
    },
  },
};

/**
 * Pure helper to compute workflow progress from quoteStore slices.
 */
export function computeQuoteWorkflowProgress(input: {
  files: DxfFile[];
  nestingResult: NestingResult | null;
  batchedNestingResults: BatchedNestingResult[] | null;
  materialCostsByType: MaterialCostByType[];
  client: Client | null;
}): QuoteWorkflowProgress {
  const selected = input.files.filter((f) => f.selected !== false);
  const missingMaterialCount = selected.filter(
    (f) => !f.materialGroup || !f.materialThickness || f.materialThickness <= 0,
  ).length;
  const hasNestingResult = Boolean(
    input.nestingResult ||
      (input.batchedNestingResults && input.batchedNestingResults.length > 0) ||
      input.materialCostsByType.length > 0,
  );

  return {
    totalFiles: input.files.length,
    selectedFiles: selected.length,
    missingMaterialCount,
    hasNestingResult,
    hasClient: Boolean(input.client?.id),
  };
}

/**
 * Context-aware workflow hints for Sidebar items and the 4-step Stepper.
 */
export function resolveWorkflowNavHint(
  navId: WorkflowNavId,
  progress: QuoteWorkflowProgress,
  lang: Language,
): HintContent {
  const isVi = lang === 'vi';

  switch (navId) {
    case 'nav.upload': {
      const nextStep =
        progress.totalFiles === 0
          ? isVi
            ? 'Kéo thả file DXF/DWG/STEP (hoặc bấm "Tải 3 chi tiết mẫu") → Sau đó bấm Tiếp tục sang Thư viện.'
            : 'Drop DXF/DWG/STEP files (or click "Load 3 Samples") → Then continue to Part Library.'
          : isVi
            ? `Đã có ${progress.totalFiles} chi tiết → Bấm sang Thư viện chi tiết để gán vật liệu & số lượng.`
            : `${progress.totalFiles} part(s) loaded → Go to Part Library to assign materials & quantities.`;
      return {
        title: isVi ? 'Bước 1/4 · Tải file lên' : 'Step 1/4 · File Upload',
        description: isVi
          ? 'Nạp bản vẽ DXF, DWG (tự tách nhiều chi tiết) hoặc file 3D STEP (tự trải phẳng & đếm đường chấn).'
          : 'Import DXF, DWG (auto-splits multi-part drawings), or 3D STEP files (auto-unfold & bend counting).',
        nextStep,
      };
    }

    case 'nav.library': {
      let nextStep: string;
      if (progress.totalFiles === 0) {
        nextStep = isVi
          ? 'Chưa có chi tiết nào → Vào Bước 1 (Tải file lên) hoặc bấm Vẽ Part Mới / Từ ảnh chụp trước.'
          : 'No parts yet → Go to Step 1 (File Upload) or use Draw New Part / From Photo first.';
      } else if (progress.missingMaterialCount > 0) {
        nextStep = isVi
          ? `Còn ${progress.missingMaterialCount} chi tiết chưa gán vật liệu/độ dày → Gán xong rồi bấm nút xanh "Xếp phôi & Tính vật tư" để sang Bố trí chốt giá tôn.`
          : `${progress.missingMaterialCount} part(s) still need material/thickness → Assign them, then click "Nest & Price Material" to run Nesting.`;
      } else if (!progress.hasNestingResult) {
        nextStep = isVi
          ? 'Đã đủ vật liệu & có sẵn phí gia công! Bấm nút xanh "Xếp phôi & Tính vật tư" ở góc phải để sang Bước 3 (Bố trí cắt) tính lượng tôn thực tế.'
          : 'Materials ready & fabrication calculated! Click "Nest & Price Material" to advance to Step 3 (Nesting) and lock actual sheet material cost.';
      } else {
        nextStep = isVi
          ? 'Đã xếp phôi xong — có thể sang Bố trí kiểm tra tấm hoặc vào thẳng Tổng kết để xuất PDF báo giá.'
          : 'Nesting completed — inspect sheets in Nesting or go to Summary to export the PDF quote.';
      }
      return {
        title: isVi ? 'Bước 2/4 · Thư viện chi tiết' : 'Step 2/4 · Part Library',
        description: isVi
          ? 'Cấu hình vật liệu, độ dày, số lượng và công đoạn phụ (chấn, taro, sơn). Giá tôn thực tế được chốt sau khi xếp phôi ở Bước 3.'
          : 'Configure materials, thicknesses, quantities, and operations. Actual sheet material price is finalized after Step 3 Nesting.',
        nextStep,
      };
    }

    case 'nav.nesting': {
      let nextStep: string;
      if (progress.totalFiles === 0) {
        nextStep = isVi
          ? 'Cần nạp file ở Bước 1 (Tải file lên) và gán vật liệu ở Bước 2 (Thư viện) trước khi xếp phôi.'
          : 'Load drawings in Step 1 and assign materials in Step 2 before running Nesting.';
      } else if (!progress.hasNestingResult) {
        nextStep = isVi
          ? 'Chọn khổ tôn chuẩn (hoặc bật "Dùng phôi lẻ / Đề-xê") → Bấm "Tính lại" để xếp phôi tối ưu.'
          : 'Pick standard sheets (or enable Remnants) → Click "Recalculate" to optimize the layout.';
      } else {
        nextStep = isVi
          ? 'Kiểm tra hiệu suất cắt & tôn dư → Bấm "Cập nhật giá vào báo giá" rồi bấm "Tiếp tục" sang Tổng kết để xuất PDF.'
          : 'Review utilization & leftovers → Click "Update Quote Prices", then "Continue" to Summary to export PDF.';
      }
      return {
        title: isVi ? 'Bước 3/4 · Tối ưu bố trí cắt (Nesting)' : 'Step 3/4 · Nesting Optimization',
        description: isVi
          ? 'Xếp các chi tiết lên tấm tôn chuẩn hoặc phôi lẻ/đề-xê để tối ưu hiệu suất vật liệu, chốt diện tích thép và xuất DXF cắt laser.'
          : 'Arrange parts onto standard or remnant sheets to maximize material yield, lock steel cost, and export laser DXF.',
        nextStep,
      };
    }

    case 'nav.summary': {
      let nextStep: string;
      if (progress.totalFiles === 0) {
        nextStep = isVi
          ? 'Chưa có dữ liệu báo giá → Hãy bắt đầu từ Bước 1 (Tải file lên) để tạo đơn mới.'
          : 'No quote data yet → Start from Step 1 (File Upload) to create a new quote.';
      } else if (!progress.hasClient) {
        nextStep = isVi
          ? 'Chọn tên khách hàng, kiểm tra chiết khấu / VAT / QR thanh toán → Xong bấm "Lưu & Xuất PDF" hoặc "Copy Zalo".'
          : 'Select a client and review discount/VAT → Then click "Save & Export PDF" or "Copy Zalo".';
      } else {
        nextStep = isVi
          ? 'Đã sẵn sàng chốt đơn! Bấm "Lưu & Xuất PDF", "Copy Zalo", "Xuất Excel" hoặc "Lệnh cắt xưởng PDF".'
          : 'Ready to finalize! Click "Save & Export PDF", "Copy Zalo", "Export Excel", or "Workshop Job Sheet PDF".';
      }
      return {
        title: isVi ? 'Bước 4/4 · Tổng kết báo giá' : 'Step 4/4 · Quote Summary',
        description: isVi
          ? 'Rà soát đơn giá, chiết khấu, VAT, mã thanh toán VietQR và xuất PDF / Excel / tin nhắn Zalo gửi khách.'
          : 'Review unit prices, discount, VAT, VietQR payment info, and export PDF / Excel / Zalo quotes.',
        nextStep,
      };
    }

    case 'nav.dashboard':
      return {
        title: isVi ? 'Bảng điều khiển xưởng' : 'Workshop Dashboard',
        description: isVi
          ? 'Theo dõi toàn bộ báo giá đã lưu, trạng thái chốt đơn và danh sách việc cần làm của xưởng.'
          : 'Track saved quotes, order statuses, and pending workshop tasks.',
        nextStep: isVi
          ? 'Bấm "Tạo báo giá mới" (hoặc vào Bước 1: Tải file lên) để bắt đầu đơn báo giá tiếp theo.'
          : 'Click "New Quote" (or Step 1: File Upload) to start your next quote.',
      };

    case 'nav.cad':
      return {
        title: isVi ? 'Mini CAD 2D tích hợp' : 'Built-In Mini CAD 2D',
        description: isVi
          ? 'Vẽ chi tiết 2D mới bằng lệnh CAD hoặc sửa nhanh bản vẽ DXF bị hở biên, trùng nét trước khi cắt laser.'
          : 'Sketch new 2D parts with CAD commands or repair open/overlapping DXF contours before laser cutting.',
        nextStep: isVi
          ? 'Vẽ/sửa xong → Bấm nút "Kiểm tra part" ở góc phải trên để đưa thẳng chi tiết sang Thư viện báo giá.'
          : 'When finished → Click "Review Part" on the top right to send the part straight into your Part Library.',
      };

    case 'nav.reports':
      return {
        title: isVi ? 'Báo cáo & Thống kê' : 'Reports & Analytics',
        description: isVi
          ? 'Xem tổng doanh thu báo giá, tỷ lệ chốt đơn và sản lượng vật tư cắt theo từng khoảng thời gian.'
          : 'Inspect quote revenue, conversion rates, and material usage over time.',
        nextStep: isVi
          ? 'Chọn khoảng ngày để lọc báo cáo hoặc xuất dữ liệu đối soát nội bộ.'
          : 'Filter by date range to review workshop performance.',
      };

    case 'nav.settings':
      return {
        title: isVi ? 'Cài đặt xưởng & Đơn giá' : 'Workshop & Pricing Settings',
        description: isVi
          ? 'Thiết lập bảng giá vật liệu (tôn, inox, nhôm), máy cắt/chấn, công đoạn phụ, thông tin công ty/VietQR và bật tắt gợi ý này.'
          : 'Configure material stock prices, cutting/bending machines, operations, company/VietQR info, and toggle these hints.',
        nextStep: isVi
          ? 'Mẹo: Có thể tắt/bật khung gợi ý khi rê chuột này tại tab Cài đặt → Công ty.'
          : 'Tip: You can toggle these hover hints anytime under Settings → Company.',
      };
  }
}

export function getActionHint(hintId: ActionHintId, lang: Language): HintContent {
  const entry = ACTION_HINTS[hintId];
  return lang === 'vi' ? entry.vi : entry.en;
}
