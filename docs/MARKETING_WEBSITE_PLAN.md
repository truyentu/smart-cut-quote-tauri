# Kế Hoạch Thiết Kế & Kiến Trúc Website Thương Mại SmartCut — KamiraIndustries

> **Tài liệu:** `docs/MARKETING_WEBSITE_PLAN.md`  
> **Thương hiệu sở hữu:** **KamiraIndustries** (thay thế hoàn toàn `T2N Group`)  
> **Sản phẩm:** **SmartCut** (`SmartCut — KamiraIndustries`) — Phần mềm Báo giá Tự động, Photo-to-2D-CAD, MiniCAD & Hybrid Nesting cho xưởng cắt Laser / Plasma / Oxy-Gas / Tia nước kim loại tấm  
> **Chính sách thương mại:** Dùng thử miễn phí **30 ngày** đầy đủ tính năng (`.exe` NSIS & `.msi` WiX cho Windows 10/11 x64) · Giá chỉ từ **99.000đ/tháng** · Hotline/Zalo tư vấn kỹ thuật: **`0377472967`** (`https://zalo.me/0377472967`)

---

## 1. Tổng hợp USP cốt lõi từ Mã nguồn thực tế (`smart-cut-quote` & `packages/core`)

Qua khảo sát trực tiếp mã nguồn TypeScript & Rust trong monorepo, SmartCut sở hữu **6 trụ cột kỹ thuật thực chiến** giải quyết trực diện bài toán lợi nhuận và tốc độ của xưởng cơ khí tấm:

| # | Trụ cột USP | Module mã nguồn đối chiếu | Giá trị thực tế cho Chủ xưởng Laser/Plasma/CNC |
|---|---|---|---|
| **1** | **Bóc tách DXF/DWG đa chi tiết & Tính giá hình học tự động** | `dxfPartSplitterService.ts`, `dwg_converter.rs` (ODA), `pricingServiceV2.ts`, `duplicateDetectionService.ts` | Nhận trực tiếp file `.DXF` / `.DWG` tổng hợp nhiều chi tiết từ khách, tự tách rời từng part có giữ nguyên lỗ trong, phát hiện chi tiết trùng lặp, đo chính xác chiều dài đường cắt (mm), số lỗ mồi (`pierce` có ngưỡng miễn phí), phụ phí lỗ nhỏ (`d < t` hại bép), nguyên công chấn/taro/vát mép, khối lượng tinh (`kg`) và thời gian cắt (`phút`). |
| **2** | **Photo-to-2D-CAD (Ảnh chụp phôi/bản vẽ tay → CAD chuẩn mm)** | `src/features/photo-to-cad/*` (`arucoDetector.ts`, `homography.ts`, `subpixelEdges.ts`, `fitPrimitives.ts`, `planeGcsSolver.ts`) | Biến ảnh chụp điện thoại của phôi thép cũ đặt dưới nền xưởng hoặc bản vẽ phác tay thành biên dạng vector sạch (`LINE`, `ARC`, `CIRCLE`, `SLOT`), khử méo phối cảnh Homography/ArUco, giải ràng buộc hình học bằng `PlaneGCS`, tinh chỉnh kích thước chuẩn `mm` và đẩy thẳng sang Báo giá hoặc MiniCAD 2D. |
| **3** | **Hybrid Nesting Thế hệ mới bằng Rust (Part-in-Hole + Remnant-First)** | `src-tauri/src/nesting_engine/*` (`sparrow`, `jagua-rs`, `hole_nester.rs`, `pair_cluster.rs`, `rect_packer.rs`, `assorted_sheets.rs`) | Kết hợp đa thuật toán: lồng đệ quy chi tiết nhỏ vào bên trong lỗ khoét của chi tiết lớn (`Part-in-Hole`), ghép cặp biên dạng lõm/đối xứng (`Pairwise Clustering`), xếp chung đường cắt (`Co-Edge Rectilinear`) và **ưu tiên lấy kho tôn lẻ (`Remnant-First`)** trước khi xé tấm nguyên (`1220×2440`, `1500×3000`, `1500×6000`). Tự tính phần phôi dư thu hồi `>= 300mm` nhập ngược lại kho. |
| **4** | **MiniCAD 2D Chuẩn Công nghiệp & Tự động Hàn kín DXF (`DXF Repair`)** | `MiniCad.tsx`, `src/components/mini-cad/*`, `DxfRepairDialog.tsx`, `dxfValidationService.ts` | Không gian vẽ 2D nền tối quen thuộc kiểu AutoCAD ngay trong phần mềm báo giá: Ribbon `Home | Annotate | Blocks & Output`, thanh lệnh Command + phím tắt, 8 chế độ `OSNAP`, `FILLET`, `CHAMFER`, `TRIM/EXTEND`, `ARRAYRECT/POLAR`, dọn nét trùng `OVERKILL`, phân tách lớp `[NON-CUT]` / `[ETCH-MARK]`, và công cụ tự động hàn kín biên dạng hở để máy CNC không dừng giữa chừng. |
| **5** | **Bộ 3 Xuất bản Thương mại & Sản xuất: Báo giá PDF VietQR + Job Sheet + DXF CAM 4 Lớp** | `pdfService.ts`, `vietQrService.ts`, `jobSheetPdfService.ts`, `nestingDxfExportService.ts`, `excelExportService.ts` | (1) **Báo giá PDF chuyên nghiệp** có công tắc ẩn/hiện chi phí gia công, tuỳ chọn VAT `0% / 8% / 10%`, chế độ *Vật tư khách cấp*, gắn sẵn mã **VietQR NAPAS 247** tạo offline 100% theo đúng số tiền đặt cọc (30%/50%) + copy nhanh nội dung gửi Zalo. (2) **Phiếu lệnh cắt xưởng (`Job Sheet` A4 Ngang)** ẩn hoàn toàn giá tiền, có khối lượng nâng cẩu (`kg`), hình sơ đồ đánh mã `P1, P2...` và ô tích `☐ Cắt / ☐ Chấn / ☐ Giao`. (3) **Xuất DXF tấm cắt 4 lớp CAM** (`CUT_INNER`, `CUT_OUTER`, `REMNANT_CUT`, `SHEET_BORDER`) giữ nguyên `ARC`/`CIRCLE` thật cho CypCut/HypCut/SheetCAM. |
| **6** | **100% Offline-First Bảo mật Bản vẽ & Sao lưu SQLite 1 Chạm (SHA-256)** | `commands/backup.rs`, `databaseBackupService.ts`, `src-tauri/src/license/*` | Toàn bộ cơ sở dữ liệu khách hàng, đơn giá bí mật của xưởng và bản vẽ CAD nằm trên máy tính nội bộ (SQLite), hoạt động mượt ngay cả khi xưởng mất mạng. Sao lưu/khôi phục 1 chạm có kiểm định chữ ký `SQLite format 3`, mã băm `SHA-256` và tự tạo bản chụp an toàn `.pre_restore_*.bak`. |

---

## 2. Nghiên cứu Chuẩn Landing Page CAD/CAM & B2B SaaS Chuyển đổi cao

Từ nghiên cứu thực tiễn các trang sản phẩm CAD/CAM, Sheet Metal Quoting & B2B Industrial SaaS hiện đại (2025–2026), website được thiết kế xoay quanh **6 nguyên tắc chuyển đổi dành riêng cho Chủ xưởng & Kỹ sư báo giá**:

1. **Thông điệp định lượng ngay màn hình đầu (Above-the-Fold):** Không dùng khẩu hiệu chung chung; đi thẳng vào kết quả đo lường được (*Báo giá cắt Laser chuẩn xác trong 30 giây · Tiết kiệm 12–18% phôi tôn nhờ Hybrid Nesting · Chỉ từ 99.000đ/tháng · Dùng thử miễn phí 30 ngày*).
2. **Thẩm mỹ "Industrial Precision" (Công nghiệp Chính xác Cao cấp):** Nền Carbon/Obsidian sâu (`#070B12` – `#0F172A`) kết hợp đường lưới tọa độ kỹ thuật mảnh, viền kim loại phay xước (`1px rgba(148,163,184,0.16)`), điểm nhấn tia cắt **Laser Cyan (`#06B6D4`)** và tia lửa **Plasma Amber (`#F97316`)**, phông chữ kỹ thuật sắc nét hỗ trợ đầy đủ tiếng Việt (`Be Vietnam Pro` + `Space Grotesk` + `JetBrains Mono` cho số liệu/tọa độ).
3. **Bento Grid Bằng chứng Sản phẩm Thực:** Thay vì icon minh họa trừu tượng, sử dụng ảnh chụp giao diện thực tế độ phân giải cao của `SmartCut — KamiraIndustries` chạy dữ liệu xưởng cơ khí Việt Nam (Inox 304, Thép SS400, VietQR, sơ đồ Nesting).
4. **Thanh kéo So sánh Trực quan Trước / Sau (Interactive Before/After Slider):** Cho phép chủ xưởng tự tay kéo thanh trượt so sánh *Ảnh chụp phôi thép gỉ sét dưới nền xưởng (`pic/004.jpg`)* ↔ *Bản vẽ 2D CAD chuẩn kích thước & thông số cắt tự động trong SmartCut*.
5. **Khu vực Video Hướng dẫn Thực tế & Interactive Walkthrough (Sẵn sàng mở rộng Giai đoạn tiếp theo):** Kiến trúc dữ liệu module hóa (`WalkthroughStep` hỗ trợ `videoUrl`, `subtitlesVtt`, `voiceoverLang`, `chapters`, và `hotspots` tọa độ phần trăm) vừa cho phép người xem bấm trải nghiệm tương tác từng bước ngay hôm nay, vừa sẵn sàng nhúng video hướng dẫn có phụ đề/lồng tiếng ở giai đoạn kế tiếp mà không phải sửa giao diện.
6. **Tối ưu đặc thù Zalo & Mobile tại Việt Nam:** Chủ xưởng thường mở link giới thiệu trực tiếp trong trình duyệt nhúng của **Zalo trên điện thoại**. Do đó trang phải tải siêu nhẹ, chữ rõ nét không tràn khung ở `360px–430px`, có thanh CTA cố định thông minh, nút mở chat **Zalo `0377472967`** 1 chạm và mã QR Zalo lớn trên PC.

---

## 3. Kiến trúc Kỹ thuật Độc lập, Siêu tốc & Chuẩn SEO

- **Vị trí dự án độc lập:** `c:\Users\Kamira\Documents\Coding_project\smart+quote\smart-cut-quote-tauri\marketing-web` (tách biệt hoàn toàn với `web/` O2O SaaS để không xung đột middleware xác thực Supabase, dễ dàng triển khai lên bất kỳ CDN tĩnh nào như Cloudflare Pages, Vercel, Nginx).
- **Công nghệ:** **Vite 7 + React 18 + TypeScript + Tailwind CSS 3 + Pre-rendered Static HTML (SSG)**:
  - Build ra gói tĩnh thuần túy cực nhẹ, kèm script tiền kết xuất (`scripts/prerender.mjs`) xuất sẵn HTML đầy đủ nội dung cho cả bản Tiếng Việt (`dist/index.html`) và bản Tiếng Anh (`dist/en/index.html`), kèm `sitemap.xml` và `robots.txt`.
  - Hỗ trợ chuyển đổi tức thì **VN ↔ EN** trên client (lưu lựa chọn & đồng bộ `<html lang>`, `<title>`, `<meta description>`) không cần tải lại trang.
  - Đầy đủ thẻ **OpenGraph (Zalo / Facebook Preview)**, **Twitter Card**, `hreflang="vi"` / `hreflang="en"`, và dữ liệu có cấu trúc **JSON-LD (`SoftwareApplication`, `Organization`, `FAQPage`)** khai báo rõ thương hiệu `KamiraIndustries`, chính sách dùng thử `30 ngày`, mức giá từ `99000 VND`.

---

## 4. Cấu trúc Nội dung Chi tiết các Phân khu (Information Architecture)

1. **Top Commercial Ribbon:** Thông báo ưu đãi dùng thử miễn phí **30 ngày** đầy đủ tính năng · Giá chỉ từ **99.000đ/tháng** · Hotline/Zalo `0377472967`.
2. **Sticky Precision Header:** Logo **SmartCut** × **KamiraIndustries**, điều hướng mượt (`Tính năng`, `Trước/Sau`, `Hướng dẫn & Demo`, `Tính ROI`, `Bảng giá`, `FAQ`), nút chuyển ngôn ngữ **VN / EN**, nút **Chat Zalo**, nút **Tải Dùng Thử 30 Ngày**.
3. **Hero Section (Above the Fold):**
   - Headline giải quyết trực diện nỗi đau báo giá chậm & hao phôi của chủ xưởng cắt Laser/Plasma/CNC.
   - Cụm CTA kép: **Tải Miễn Phí 30 Ngày (`.exe` / `.msi`)** + **Tư Vấn Qua Zalo `0377472967`** (kèm nút xem nhanh Video/Walkthrough).
   - Khung trình diễn giao diện thật `SmartCut — KamiraIndustries` với bộ chọn nhanh 5 màn hình thực tế.
4. **Compatibility & Trust Strip:** Tương thích `AutoCAD (.DXF / .DWG R12–2018+)`, `SolidWorks`, `Inventor`, `CypCut`, `HypCut`, `SheetCAM`, `Pronest`, `20+ Ngân hàng VietQR NAPAS 247`, `Windows 10/11 Offline SQLite`.
5. **Pain Points → Precision Solution Matrix:** Đối chiếu cách làm thủ công (tính nhẩm Excel, vẽ lại phôi mẫu mất hàng giờ, quên tính lỗ mồi/tôn lẻ) với quy trình tự động 4 bước của SmartCut.
6. **Asymmetric Bento Grid — 6 Tính năng Đắt giá Nhất:** Trình bày trực quan 6 USP cốt lõi kèm ảnh chụp màn hình thật từ ứng dụng và thông số kỹ thuật chi tiết.
7. **Interactive Before / After Comparison Slider:** Thanh kéo tương tác trực tiếp giữa ảnh chụp phôi thép thực tế dưới nền xưởng và kết quả bóc tách Photo-to-2D-CAD chuẩn kích thước trong SmartCut (kèm chế độ xem thứ 2: kiểm tra & hàn kín DXF / kết quả Nesting).
8. **Video Hướng Dẫn Thực Tế & Interactive Walkthrough Hub (Phase-2/3 Ready):**
   - Bộ chọn 5 kịch bản thao tác thực tế tại xưởng (1. Upload & Tách đa chi tiết DXF → 2. Photo-to-2D-CAD từ ảnh chụp → 3. MiniCAD 2D & Hàn kín DXF → 4. Hybrid Nesting Part-in-Hole & Tôn lẻ → 5. Xuất Báo giá VietQR & Phiếu lệnh xưởng).
   - Khung trình chiếu hỗ trợ cả **Interactive Hotspot Mode** (điểm nhấn thao tác nhấp nháy có chú thích từng bước) lẫn **Embedded Video Player Slot** (sẵn sàng nhận file video `.mp4`/`.webm`, phụ đề `.vtt` VN/EN và lồng tiếng).
9. **Interactive Workshop ROI Calculator:** Công cụ tính nhẩm lợi ích hoàn vốn ngay trên web: nhập số báo giá/ngày và số tấm tôn cắt/tháng → tính số giờ kỹ sư tiết kiệm và số tiền phôi tiết kiệm mỗi tháng so với chi phí phần mềm chỉ từ **99.000đ/tháng**.
10. **Transparent Pricing & 30-Day Free Trial Download Hub:**
    - Hiển thị nổi bật mức giá truyền thông **Chỉ từ 99.000đ/tháng** (cả bản VN & EN), công tắc Thanh toán Linh hoạt / Theo năm, bảng so sánh gói rõ ràng, cam kết **30 ngày dùng thử miễn phí đầy đủ 100% tính năng** không giới hạn, cùng hộp tải bộ cài chuẩn Windows **`.exe` (NSIS Setup)** và **`.msi` (WiX Enterprise Installer)**.
11. **Offline Security & Backup Guarantee + FAQ Accordion:** Giải đáp mọi thắc mắc của chủ xưởng về bảo mật bản vẽ khách hàng, chạy không cần mạng, VietQR đặt cọc, máy cắt tương thích và chính sách hỗ trợ kỹ thuật 1-1 qua Zalo.
12. **High-Conversion Zalo & Download Footer + Floating Action Dock:** Hộp liên hệ trực tiếp **KamiraIndustries**, mã **QR Zalo `0377472967`** quét ngay trên màn hình PC, và nút nổi Zalo + Tải dùng thử tiện lợi trên di động.
