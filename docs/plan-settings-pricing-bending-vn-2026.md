# Kế hoạch Nâng cấp Cài đặt Vật liệu, Giá Cắt/Chấn CNC, Tab Công đoạn & Dữ liệu Mẫu VN 2026

- **Trạng thái:** Đã được người dùng chốt duyệt (`2026-12-02`) dựa trên mockup [smartcut_settings_mockup.html](file:///C:/Users/Kamira/.gemini/antigravity/brain/801a7aba-40c2-4215-8ad7-03f1fbd7f30e/smartcut_settings_mockup.html) và bảng khảo sát giá thị trường VN 2025–2026.
- **Nguyên tắc tương thích & an toàn:**
  - Không sửa 7 file SQL migration cũ (`001`–`012`) để bảo toàn `sqlx` checksum trên Desktop đang cài; bổ sung Migration v8 (`013_vn_2026_defaults_and_bending_v2.sql`) chỉ nâng cấp an toàn các dòng seed AUD chưa chỉnh sửa (`price_per_kg <= 10`, `currency_code = 'AUD'`, `minimum_order_amount = '100'`).
  - Bảo toàn 100% tương thích ngược công thức cũ trong `calculatePartBendingCost` khi không truyền `bending_pricing_mode`.
  - Mọi `data-testid` của Milestone 1 đều được giữ nguyên để toàn bộ test cũ đi qua sạch.

## Phạm vi triển khai

1. **Module chuẩn hóa dữ liệu mẫu VN 2026 (`packages/core/src/services/vnWorkshopPresets.ts`) & Migration v8 (`013_vn_2026_defaults_and_bending_v2.sql`):**
   - Bảng giá phôi tấm VNĐ/kg & đơn giá cắt Laser Fiber VNĐ/m theo từng độ dày cho 4 nhóm vật liệu: Thép đen (SS400/A36), Tôn mạ kẽm (SGCC), Inox 304 (SUS304), Nhôm tấm (A5052).
   - Bảng bậc độ dày chấn CNC (`≤2mm`, `2.1–3mm`, `3.1–5mm`, `5.1–8mm`, `>8mm`) cho cả 2 chế độ theo nhát & theo mét, hệ số theo loại vật liệu chấn (`Thép đen 1.0×`, `Inox 1.4×`, `Nhôm 1.15×`, `Đồng 1.2×`), phí gá cữ (`20,000đ/mã`), tiền tệ preset đồng bộ (`VND`, `USD`, `AUD`), làm tròn báo giá (`1,000đ / 5,000đ / 10,000đ`).
   - Công đoạn phụ chuẩn VN (Taro ren, Hàn kín góc TIG/MIG, Mài ba via, Sơn tĩnh điện — bỏ hẳn dòng legacy `$2.50 Bending`).
   - Đăng ký Migration v8 đồng bộ cho cả Rust Desktop (`src-tauri/src/lib.rs`) và Web `sql.js` (`WebSqliteDatabase.ts`).

2. **Nâng cấp lõi tính giá (`packages/core`):**
   - `database/types.ts` & `database/settingsRepository.ts`: thêm đầy đủ field cấu hình mới (`bending_pricing_mode`, `bending_thickness_tiers`, `bending_material_multipliers`, `bending_setup_fee_per_part`, `bending_min_charge_per_stroke`, `hole_fee_combination_mode`, `quote_rounding_step`, `strict_fixed_material_cad_match`).
   - `services/bendingPricingService.ts`: hỗ trợ 3 chế độ (`per_stroke_tier`, `per_meter_tier`, `linear_legacy`), hệ số loại vật liệu (nhận diện cả tên tiếng Việt / alias như `Inox 304`, `SUS304`, `Thép đen`, `Nhôm`), phí gá cữ chia đều cho lô `quantity`, và mức tối thiểu mỗi nhát khi tính theo mét.
   - `services/pricingServiceV2.ts`: thêm `combinePiercingAndSmallHoleFees` (`max_only` không cộng đúp vs `additive`), `filterDuplicateBendingOperations` chống cộng trùng dòng `Bending` cũ khi đã bật tự động tính chấn, truyền `material.name` vào `calculatePartBendingCost`.

3. **Nâng cấp giao diện 3 tab Cài đặt (`smart-cut-quote/src/components/Settings/`):**
   - **`MaterialStockTab.tsx`:** Lưới 4 cột thoáng không cắt chữ `"Mác thép mặc định"`, checkbox lọc CAD nghiêm ngặt theo vật liệu cố định, tự ẩn thanh 4 tab khi bật `Cố định 1 loại vật liệu` (thay bằng dải trạng thái + nút `Hiện tất cả kho (N)` cho cả Desktop & Mobile), tự lọc dropdown `Tự gán khi tải DXF lên`, tự điền sẵn form `+ Thêm vật liệu`, và nút 1-click **`Nạp giá mẫu VN (2026)`** có xác nhận.
   - **`OperationsTab.tsx` + `Settings.tsx`:** Sửa hardcode `$` → `formatCurrency()`, việt hóa loại chi phí, thêm banner dẫn link thẳng sang Tab Giá → Công Chấn CNC.
   - **`PricingTab.tsx` + `BendingConfigSection.tsx`:** Tái cấu trúc layout 2 cột rộng (`maxWidth: 1200px`) với thanh **Sticky Save Bar** báo `Có thay đổi chưa lưu`, 4 cụm logic (`1. Giá cắt & Phí lỗ` có đồng bộ vật liệu cố định + đưa `Giá giờ máy` về đúng chế độ `hourly_rate` + gộp `Phí mồi & Lỗ nhỏ` chống cộng đúp; `2. Công Chấn CNC` có 2 chế độ + bảng bậc độ dày + hệ số vật liệu + phí gá cữ + thu gọn hợp lý phần kỹ thuật 3D STEP; `3. Chiến lược tấm, Biên lợi nhuận & Chiết khấu` có cảnh báo Markup & nút đặt `0%`; `4. Thuế VAT, Tiền tệ Preset, Quy định đơn hàng & Làm tròn`), hộp **Tính thử nhanh Live** ghim bên phải, và nút **`Nạp bộ giá mẫu xưởng VN (2026)`**.

4. **Kết nối luồng báo giá thật (`PartLibrary.tsx`, `Summary.tsx`, `summaryCalculations.ts`, `dxfSmartTriageService.ts`, `FileUpload.tsx`, `DwgDxfInspectorModal.tsx`):**
   - Truyền `materialGroup` vào `calculatePartBendingCost`, áp dụng quy tắc chống cộng đúp phí lỗ & chống cộng trùng công đoạn `Bending` trong `PartLibrary.tsx`.
   - Áp dụng `quote_rounding_step` trong `computeQuoteSummary` (`Summary.tsx`) khi người dùng chưa khóa giá đích thủ công.
   - Áp dụng `strict_fixed_material_cad_match` trong `dxfSmartTriageService.ts` khi xưởng cố định 1 loại vật liệu.

5. **Kiểm thử & Xác minh:**
   - Thêm test đơn vị & UI cho toàn bộ tính năng mới (`vnSettingsAndBendingV2.test.tsx`), cập nhật test migration Rust (`cargo test --lib`), chạy `tsc --noEmit`, Vitest toàn bộ các suite liên quan và `npm run build:web` (`CONSOLE_LOG_COUNT=0`).
