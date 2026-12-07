# Kế hoạch Triển khai Trọn gói Mini-ERP Quản Trị Xưởng Laser & Kim Loại Tấm (v1)

- **Ngày lập:** 2026-12-03
- **Trạng thái:** Đã được người dùng duyệt triển khai trọn gói (`3 Tab Báo cáo + Điểm chạm Dashboard + Xuất Excel 3 Sheet`) dựa trên nghiên cứu [research-sheet-metal-workshop-painpoints-erp.md](./research-sheet-metal-workshop-painpoints-erp.md) và Mockup v2 đã kiểm định trên Chrome (`1080px`).
- **Nguyên tắc an toàn & tương thích:**
  - Không sửa 9 file migration SQL cũ (`001`–`014`) để bảo toàn `sqlx` checksum trên Desktop đang cài. Bổ sung **Migration v10** (`015_mini_erp_workshop_v1.sql`) hoàn toàn không phá hủy dữ liệu, đăng ký đồng nhất trong cả `src-tauri/src/lib.rs` và `src/platform/web/WebSqliteDatabase.ts`.
  - Bảo vệ chống lộ giá 100% ở chế độ Web `Guest` / `PendingZalo`: mọi chỉ số tiền tệ/lãi/công nợ hiển thị `<GuestLockedPriceBadge compact reason="view_price" />`, khóa các thao tác ghi thu tiền/định phí/xuất Excel qua `openWebAuthModal`.
  - Responsive 0px tràn ngang trên đủ 5 viewport (`360px`, `390px`, `430px`, `768px`, `1440px`); giữ nguyên các component cũ (`DateRangeFilter`, `MaterialUsageTable`, `TopClientsTable`) để toàn bộ test cũ đi qua sạch.
  - Sửa triệt để 2 lỗi gốc trong `reportingRepository.ts`: lỗi so sánh mốc thời gian SQLite UTC (`'YYYY-MM-DD HH:MM:SS'`) với chuỗi ISO (`'T'`) và lỗi `getMaterialUsage()` đọc `data.parts` cũ thay vì `summary.materialCostsByType` & `files`.

---

## Kiến trúc 5 Tầng Triển khai

### 1. Tầng CSDL — SQLite Migration v10 (`015_mini_erp_workshop_v1.sql`)
- Mở rộng bảng `quotes`:
  - `shop_stage TEXT` (`waiting_cut | laser_cut | bending | outsource | ready_ship | delivered`), backfill tự động từ `production_status` và `status = 'accepted'`.
  - `delivery_due_date TEXT` (`YYYY-MM-DD`).
  - `paid_amount REAL NOT NULL DEFAULT 0`.
  - `payment_method TEXT` (`bank_transfer | cash`).
  - `payment_note TEXT`.
  - `payment_due_date TEXT` (`YYYY-MM-DD`).
  - `extra_cost REAL NOT NULL DEFAULT 0` (chi phí thuê sơn/mạ ngoài hoặc cắt bù làm lại).
  - `extra_cost_note TEXT`.
- Tạo bảng `workshop_monthly_expenses` lưu định phí vận hành xưởng theo tháng `month_key` (`YYYY-MM`):
  - `rent_cost`, `payroll_cost`, `electricity_cost`, `gas_cost`, `consumables_cost`, `machine_loan_cost`, `notes`, `updated_at`.
- Đăng ký Migration `version: 10` ở cả `smart-cut-quote/src-tauri/src/lib.rs` (cập nhật unit test Rust `migrations_register_ordered_versions_without_duplicate_validity_days`) và `smart-cut-quote/src/platform/web/WebSqliteDatabase.ts`.

### 2. Tầng Core Logic (`packages/core/src/`)
- **`types/reporting.ts`:** Bổ sung đầy đủ kiểu dữ liệu cho Mini-ERP (`WorkshopStage`, `PaymentMethod`, `WorkshopMonthlyExpense`, `MiniErpKpis`, `FiveMonthTrendPoint`, `StageRevenueItem`, `JobMarginRow`, `CustomerDebtSummary`, `OrderPaymentRow`, `WorkshopTelemetry`, `SheetConsumptionRow`, `MiniErpReport`).
- **`database/quoteRepository.ts`:**
  - Sửa bỏ `console.log` thừa và thêm 4 hàm cập nhật chuẩn xác: `updateQuoteShopStage` (đồng bộ ngược với `production_status`), `updateQuoteDeliveryDueDate`, `recordQuotePayment`, `updateQuoteExtraCost`.
- **`database/reportingRepository.ts`:**
  - Sửa lỗi biên ngày SQLite UTC (`formatSqlUtcDateTime`) và nâng cấp `getMaterialUsage` hỗ trợ `summary.materialCostsByType` + `files` + fallback `data.parts`.
- **`database/miniErpRepository.ts` & `services/miniErpHelpers.ts`:**
  - CRUD định phí tháng (`getMonthlyExpense`, `upsertMonthlyExpense`, `getPreviousMonthlyExpense`).
  - Bộ tổng hợp `getMiniErpReport(range: DateRange)` tính chuẩn P&L, Đồng hồ Hòa vốn, Biểu đồ 5 tháng chung gốc `0đ`, Rò rỉ lãi Dự toán vs Thực tế, Gom nhóm Công nợ thật theo Khách hàng (`Group-By Client`), Sản lượng cắt Laser / chấn CNC / hiệu suất Nesting / OTD, đối chiếu `material_stock` + `material_remnants` (Kho Đề xê).
  - Bộ sinh tin nhắn đối chiếu công nợ Zalo 1 chạm (`buildZaloDebtMessage`) & tính số ngày quá hạn (`computeOrderOverdueDays`).

### 3. Tầng Điểm chạm Dashboard (`QuoteGrid.tsx` + `Dashboard.tsx` + `quoteService.ts`)
- Mở rộng `SavedQuote` và `DashboardQuote` mang theo `shopStage`, `deliveryDueDate`, `paidAmount`, `paymentMethod`, `paymentNote`, `extraCost`, `extraCostNote`, `clientPhone`.
- Trên `QuoteGrid.tsx` (cả bảng Desktop & thẻ Mobile):
  - Chip **Tiến độ Trạm ▾** mở `StagePickerPopover` cho phép nhảy thẳng bất kỳ trạm nào trong 1 chạm (không xoay vòng mù).
  - Chip **Hẹn giao ✎** mở `DueDatePopover` đổi nhanh ngày hẹn giao.
  - Chip **Thanh toán / Công nợ** mở `QuickPaymentDialog` (`Cọc 30% / 50% / Đủ 100%`, chọn CK/Tiền mặt, xem lịch sử cọc).
  - Hành động **Phát sinh / Làm lại** mở `ExtraCostDialog` (chip gợi ý Sơn tĩnh điện / Mạ kẽm nóng / Cắt bù hỏng).

### 4. Tầng Trang Quản trị & Báo cáo 3 Tab (`pages/Reports.tsx` + `components/MiniErp/`)
- Header tích hợp `DateRangeFilter`, nút **⚙ Định phí tháng** (mở `MonthlyOverheadDialog` có nút Sao chép tháng trước 1 chạm), và nút **⬇ Xuất Excel Quản trị**.
- **Tab 1 (`💰 Tài chính & Hòa vốn`):** 4 thẻ KPI 3 tầng chống đè chữ ở `1080px`, Đồng hồ Điểm Hòa Vốn, Biểu đồ 5 tháng Lãi gộp vs Vạch đứt Hòa vốn (nền trắng nhãn số `z-20`), Cơ cấu nguồn thu công đoạn, Bảng đối chiếu Lãi Dự toán vs Thực tế có nút `+ Phát sinh / ✎ Sửa chi` trực tiếp.
- **Tab 2 (`🧾 Thu tiền & Công nợ`):** Bảng Gom nhóm Công nợ theo Khách hàng có nút `📞 Copy SĐT`, `💬 Copy Zalo` và `📌 Nhắc việc` (đẩy thẳng vào `tasks` v3 với `task_category = 'payment'`); Bảng Chi tiết Thu tiền từng Đơn có bộ lọc nhanh và nút `+ Thu tiền`.
- **Tab 3 (`⚙ Sản lượng Máy, Tôn & Đề xê`):** Thanh Chu kỳ Kính bảo vệ & Bép Laser (`h / 100h` + nút `+ Nhắc kiểm kính` đẩy `task_category = 'machine'`), 4 thẻ sản lượng máy/Nesting/OTD, Bảng Tôn tiêu thụ + cột `🧩 Đề xê tái sử dụng` + nút `+ Nhắc nhập tôn` (đẩy `task_category = 'material'`).

### 5. Tầng Xuất Excel Quản trị 3 Sheet (`services/excelExportService.ts`)
- Bổ sung `buildMiniErpWorkbook(report, companyName)` & `exportMiniErpReportToExcel(report)` xuất 3 sheet chuẩn tiếng Việt (`1_Tai_Chinh_Lai_Lo`, `2_Cong_No_Khach_Hang`, `3_May_Ton_De_Xe`), chống Formula Injection (`sanitizeExcelCell`) trên mọi ô chuỗi.

---

## Kế hoạch Kiểm chứng Bắt buộc
1. `npx tsc --noEmit` ở cả `packages/core` và `smart-cut-quote` (`0` lỗi).
2. Bài test tự động mới `smart-cut-quote/src/__tests__/miniErpWorkshopV1.test.tsx`:
   - Kiểm chứng Migration v10 trên in-memory SQLite (`WebSqliteDatabase`), sửa lỗi `reportingRepository` (`materialCostsByType` + UTC date), P&L + Hòa vốn + Chênh lệch Dự toán/Thực tế, Group-By Công nợ khách + `buildZaloDebtMessage`, Tab 3 Máy + Đề xê + Tạo nhắc việc liên kết `tasks`, Xuất Excel 3 sheet bằng `ExcelJS`, và chống lộ giá Web Guest.
3. Chạy regression các test liên quan (`dashboardTasksV2.test.tsx`, `vnSettingsAndBendingV2.test.tsx`, `webMobileResponsive.test.tsx`).
4. Chạy `cargo test --release --lib migrations_register_ordered_versions_without_duplicate_validity_days` xác nhận 10 migration hợp lệ.
5. Chạy `npm run build:web` xác nhận build sạch, `CONSOLE_LOG_COUNT = 0`.
6. Cập nhật `docs/PROJECT_STATUS.md`.
