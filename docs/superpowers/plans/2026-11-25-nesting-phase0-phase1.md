# Nesting Engine Phase 0 & Phase 1 Upgrade Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use brand-dev-kit:subagent-driven-development (recommended) or brand-dev-kit:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Xây dựng bộ đo lường tự động (`nesting-bench`) sửa triệt để các sai số đo lường hiện tại để ghi nhận `Baseline v0`, sau đó nâng cấp core engine lên `jagua-rs v2.0.0` + `sparrow v0.3.0`, khôi phục pha Compression bị bỏ sót bởi `NativeTerminator`, áp dụng bảng thông số công nghệ Laser theo độ dày tấm và mở khóa chế độ xoay linh hoạt (`Grain Lock`, `Stepped 15°`, `Continuous`) trên cả Tauri Desktop và WebAssembly.

**Architecture:** Tách lớp tương thích & tiền xử lý JSON (`json_compat.rs`) ở biên Rust để tự động bóc tách `holes` của chi tiết (tránh bị `jagua-rs v2.0` từ chối khi `import_item`, đồng thời giữ diện tích lỗ chính xác để tính `True Net Utilization`), ánh xạ `part_spacing` vào `ExtSPInstance.min_item_separation` và thu hẹp chiều cao dải hữu ích theo `2 * sheet_margin`. Xuất phép biến đổi tuyệt đối `int_to_ext_transformation` kèm bounding box thực sau xoay từ `serializer.rs` để sửa lỗi lệch tâm lỗ SVG ở `svgHoleInjector.ts` và sửa lỗi tính mép tấm/`Effective Sheets` ở `multi_bin.rs`.

**Tech Stack:** Rust (`rustc 1.100.0`, `jagua-rs =2.0.0`, `sparrow 0.3.0`, `rand 0.10`), Tauri v2, WebAssembly (`wasm-bindgen`), TypeScript / React / MUI (`@smart-cut/core`, `smart-cut-quote`), Vitest.

---

## Tổng Quan Cấu Trúc File Thay Đổi

| File | Hành động | Trách nhiệm |
| :--- | :--- | :--- |
| `smart-cut-quote/src-tauri/tests/fixtures/nesting/*.json` | Create (4 files) | Bộ dữ liệu Golden Benchmark đại diện 4 nhóm chi tiết cơ khí tấm. |
| `smart-cut-quote/src-tauri/src/bin/nesting_bench.rs` | Create | CLI chạy benchmark 5 seeds cố định `[42..46]`, xuất báo cáo JSON đối chứng `Baseline v0` vs `Phase 1`. |
| `smart-cut-quote/src-tauri/src/nesting_engine/json_compat.rs` | Create | Chuẩn hóa JSON legacy/v2 sang `jagua-rs v2.0.0`, bóc tách `holes`, tính diện tích lỗ Shoelace, áp `min_item_separation` & `sheet_margin`. |
| `smart-cut-quote/src-tauri/src/nesting_engine/terminator.rs` | Modify | Sửa lỗi `new_timeout` bị bỏ qua khiến pha Compression (30% thời lượng) không chạy; vẫn giữ cờ dừng khẩn cấp `AtomicBool`. |
| `smart-cut-quote/src-tauri/src/nesting_engine/nesting.rs` | Modify | Nâng cấp API `sparrow v0.3.0` + `jagua-rs v2.0.0`, nhận `part_spacing`, `sheet_margin`, `rotation_mode`. |
| `smart-cut-quote/src-tauri/src/nesting_engine/serializer.rs` | Modify | Xuất `int_to_ext_transformation`, bounding box thực sau xoay (`bbox_x_min..`), tính `True Net Utilization` (trừ lỗ, chỉ tính item đã đặt) và dịch bù `sheet_margin`. |
| `smart-cut-quote/src-tauri/src/nesting_engine/multi_bin.rs` | Modify | Sửa lỗi tính biên trái/phải tấm bằng bbox thực sau xoay; bổ sung `usable_remnant_width` và `effective_sheets`. |
| `smart-cut-quote/src-tauri/src/nesting_engine/mod.rs` | Modify | Bổ sung trường cấu hình `part_spacing`, `sheet_margin`, `rotation_mode` vào `NestingInput`; bỏ lệnh gọi `new_timeout` sớm gây khóa pha Compression; cập nhật `s_layout_to_svg`. |
| `smart-cut-quote/src-tauri/Cargo.toml` | Modify | Nâng cấp `sparrow` (`0.3.0` / rev `73c02f65...`), `jagua-rs = "=2.0.0"`, `rand = "0.10"`, khai báo `[[bin]] name = "nesting-bench"`. |
| `wasm/Cargo.toml` & `wasm/src/nesting.rs` | Modify | Đồng bộ `jagua-rs = "=2.0.0"`, `sparrow 0.3.0`, `getrandom 0.4`, sửa `WasmTerminator::new_timeout` và công thức `multi_bin` / `serializer` cho Web. |
| `packages/core/src/lib/dxf-converter/laserTechTable.ts` | Create | Bảng tra thông số cắt Laser công nghiệp (`partSpacing`, `sheetMargin`, `leadInLength`, `coEdgeAllowed`, `minHoleSizeMm`) theo độ dày tấm $T$. |
| `packages/core/src/lib/dxf-converter/types.ts` & `jsonFormatter.ts` & `converter.ts` | Modify | Hỗ trợ `RotationMode` (`orthogonal`, `grain_locked`, `fine_15deg`, `continuous`, `none`) và định dạng JSON `jagua-rs v2.0.0` (`orientation.rotation`, `min_item_separation`, tách `holes`). |
| `packages/core/src/types/quote.ts` | Modify | Bổ sung `effectiveSheets` và `usableRemnantWidth` vào `MultiBinResult`; thêm `RotationMode`. |
| `smart-cut-quote/src/lib/svgHoleInjector.ts` | Modify | Dùng trực tiếp phép biến đổi tuyệt đối (`position_x`, `position_y`, `rotation`, `reflected`) từ `int_to_ext_transformation`, triệt tiêu sai số xấp xỉ tâm đa giác. |
| `smart-cut-quote/src/services/nestingService.ts` & `src/pages/Nesting.tsx` & `src/i18n/locales/*.ts` | Modify | Nối tùy chọn Chế độ góc xoay + Tự động tra khoảng cách/biên tấm theo độ dày tôn lên UI Nesting và hiển thị `Effective Sheets` / `Remnant`. |

---

### Task 1: Tạo Bộ Fixtures & Binary Benchmark `nesting-bench` để Đo `Baseline v0` (Phase 0)

**Files:**
- Create: `smart-cut-quote/src-tauri/tests/fixtures/nesting/case1_mixed_angles.json`
- Create: `smart-cut-quote/src-tauri/tests/fixtures/nesting/case2_flanges_with_holes.json`
- Create: `smart-cut-quote/src-tauri/tests/fixtures/nesting/case3_multi_sheet_enclosure.json`
- Create: `smart-cut-quote/src-tauri/tests/fixtures/nesting/case4_thick_plate_gussets.json`
- Create: `smart-cut-quote/src-tauri/src/bin/nesting_bench.rs`
- Modify: `smart-cut-quote/src-tauri/Cargo.toml` (thêm `[[bin]] name = "nesting-bench"`)

- [ ] **Step 1: Khai báo binary `nesting-bench` trong `Cargo.toml` (giữ nguyên dependencies `v0` để lấy Baseline chuẩn)**
  Thêm vào `smart-cut-quote/src-tauri/Cargo.toml`:
  ```toml
  [[bin]]
  name = "nesting-bench"
  path = "src/bin/nesting_bench.rs"
  ```

- [ ] **Step 2: Viết `src/bin/nesting_bench.rs` tính độc lập diện tích thực Shoelace (trừ `holes`) và chạy 5 seeds `[42, 43, 44, 45, 46]`**
  Binary đọc cả 4 file fixture trong `tests/fixtures/nesting/`, chạy `smart_cut_quote_lib::nesting_engine::run_nesting_engine` với `time_limit = 4s` / run trên 5 seeds, tính độc lập:
  - `net_item_area` (tổng diện tích `outer - sum(inner)` bằng công thức Shoelace trên JSON gốc)
  - `true_net_utilization = net_placed_area / (strip_width * strip_height)`
  - `reported_utilization` (để chứng minh độ lệch của `v0` trên `case2_flanges_with_holes`)
  - `effective_sheets` trên khổ `2440 mm`
  Ghi kết quả ra `../../debug_output/nesting-bench/baseline-v0.json`.

- [ ] **Step 3: Chạy `nesting-bench` ở cấu hình `v0` và xác nhận file `baseline-v0.json` được lưu đầy đủ**
  Run: `cargo run --release --bin nesting-bench -- --out ../../debug_output/nesting-bench/baseline-v0.json` (hoặc profile dev/test với opt-level).
  Expected: Exit 0, in bảng thống kê `Median Strip Width`, `Median True Net Util %`, `Effective Sheets` của cả 4 ca test cho `v0`.

---

### Task 2: Nâng cấp Core Rust Engine lên `jagua-rs v2.0.0` + `sparrow v0.3.0` & Sửa `Terminator`, `Serializer`, `MultiBin` (Phase 1A)

**Files:**
- Modify: `smart-cut-quote/src-tauri/Cargo.toml`
- Create: `smart-cut-quote/src-tauri/src/nesting_engine/json_compat.rs`
- Modify: `smart-cut-quote/src-tauri/src/nesting_engine/terminator.rs`
- Modify: `smart-cut-quote/src-tauri/src/nesting_engine/nesting.rs`
- Modify: `smart-cut-quote/src-tauri/src/nesting_engine/serializer.rs`
- Modify: `smart-cut-quote/src-tauri/src/nesting_engine/multi_bin.rs`
- Modify: `smart-cut-quote/src-tauri/src/nesting_engine/mod.rs`

- [ ] **Step 1: Cập nhật dependencies trong `smart-cut-quote/src-tauri/Cargo.toml`**
  ```toml
  sparrow = { git = "https://github.com/JeroenGar/sparrow.git", rev = "73c02f651c60c624d934478b5cb5ced20e8f2ade", features = ["only_final_svg"] }
  jagua-rs = { version = "=2.0.0", features = ["spp"] }
  rand = "0.10"
  ```

- [ ] **Step 2: Tạo `json_compat.rs` kèm unit tests đầy đủ**
  - Chuyển đổi cả JSON cũ (`allowed_orientations`, `shape.type = "polygon"`) và JSON v2 sang định dạng chuẩn của `jagua-rs v2.0.0` (`ExtSPInstance`).
  - Cho phép ghi đè `rotation_mode` (`orthogonal`, `grain_locked`, `fine_15deg`, `continuous`, `none`), `min_item_separation` (`part_spacing`), và trừ `2.0 * sheet_margin` khỏi `strip_height` (đảm bảo `usable_height > 0`).
  - Trả về `NormalizedInstance { json_v2: String, hole_areas_by_id: HashMap<u64, f64>, original_strip_height: f64, sheet_margin: f64 }`.

- [ ] **Step 3: Sửa `NativeTerminator::new_timeout` trong `terminator.rs` kèm unit test chứng minh pha Compression nhận đủ thời gian**
  - Khi `sparrow::optimizer::optimize` gọi `terminator.new_timeout(duration)`, cập nhật `*deadline = Some(Instant::now() + duration)` (trừ khi `self.stop` đã bật).
  - Bỏ lệnh gọi `terminator.new_timeout` thừa ở `mod.rs` trước khi vào `run_nesting`.

- [ ] **Step 4: Cập nhật `nesting.rs`, `serializer.rs`, `multi_bin.rs`, `mod.rs` theo API `jagua-rs 2.0.0` + sửa toàn bộ công thức hình học**
  - `nesting.rs`: Dùng `Importer::new(cde_config, poly_simpl_tolerance, narrow_concavity_cutoff_ratio)` và `jagua_rs::probs::spp::io::import_instance`, gọi `optimize(..., None)?`.
  - `serializer.rs`: Dùng `int_to_ext_transformation(&pi.d_transf(), &item.shape_orig().pre_transform)` xuất tọa độ gốc chính xác (`position_x`, `position_y + sheet_margin`, `rotation_degrees`, `reflected`), tính `bbox_x_min`, `bbox_y_min`, `bbox_width`, `bbox_height` từ đa giác thực sau xoay (`pi.shape().bbox()`), và tính `utilization` bằng diện tích thực đã trừ `hole_areas_by_id` trên đúng các bản sao đã đặt.
  - `multi_bin.rs`: Dùng `bbox_x_min` và `bbox_x_min + bbox_width` (cộng `sheet_margin` ở hai đầu tấm khổ cố định), tính đúng `width_used`, `usable_remnant_width` (ngưỡng `300 mm`), và `effective_sheets`.

- [ ] **Step 5: Chạy `cargo test --lib nesting_engine` xác nhận mọi unit test mới và cũ đều PASS**

---

### Task 3: Đồng bộ WASM Crate (`wasm/`) lên `jagua-rs v2.0.0` + `sparrow v0.3.0` (Phase 1B)

**Files:**
- Modify: `wasm/Cargo.toml`
- Modify: `wasm/src/nesting.rs`

- [ ] **Step 1: Cập nhật `wasm/Cargo.toml` (`jagua-rs = "=2.0.0"`, `sparrow` rev `73c02f65...`, `rand = "0.10"`, `getrandom = { version = "0.4", features = ["wasm_js"] }`)**
- [ ] **Step 2: Cập nhật `wasm/src/nesting.rs` (sửa `WasmTerminator::new_timeout`, chuẩn hóa JSON v2, dùng `int_to_ext_transformation`, sửa `split_strip_into_bins`)**
- [ ] **Step 3: Kiểm tra biên dịch `cargo check` trong `wasm/`**

---

### Task 4: Bảng Công Nghệ Cắt Laser, Chế Độ Xoay & Sửa Căn Chỉnh Lỗ SVG trên `@smart-cut/core` & Frontend (Phase 1C)

**Files:**
- Create: `packages/core/src/lib/dxf-converter/laserTechTable.ts`
- Modify: `packages/core/src/lib/dxf-converter/types.ts`
- Modify: `packages/core/src/lib/dxf-converter/converter.ts`
- Modify: `packages/core/src/lib/dxf-converter/jsonFormatter.ts`
- Modify: `packages/core/src/lib/dxf-converter/index.ts`
- Modify: `packages/core/src/types/quote.ts`
- Modify: `smart-cut-quote/src/lib/svgHoleInjector.ts`
- Modify: `smart-cut-quote/src/services/nestingService.ts`
- Modify: `smart-cut-quote/src/pages/Nesting.tsx`
- Modify: `smart-cut-quote/src/i18n/locales/en.ts` & `vi.ts`
- Create: `smart-cut-quote/src/services/__tests__/laserTechAndHoleInjector.test.ts`

- [ ] **Step 1: Viết `laserTechTable.ts` và cập nhật `jsonFormatter.ts` xuất chuẩn `jagua-rs v2.0.0` (`orientation.rotation`, `min_item_separation`, luôn gửi `simple_polygon` cho `outer` và giữ `holesMap` riêng)**
- [ ] **Step 2: Cập nhật `svgHoleInjector.ts` dùng trực tiếp phép biến đổi tuyệt đối `(reflected, rotation, x, y)` thay vì đoán centroid trung bình cộng đỉnh**
- [ ] **Step 3: Cập nhật `nestingService.ts` (tự động tra `partSpacing` & `sheetMargin` theo `materialThickness` khi dùng chế độ auto/batching, mặc định góc xoay `fine_15deg` cho chi tiết thường) và bổ sung bộ chọn `Rotation Mode` + hiển thị `Effective Sheets / Remnant` trên `Nesting.tsx`**
- [ ] **Step 4: Viết và chạy Vitest kiểm chứng `laserTechTable`, `jsonFormatter` v2, `svgHoleInjector` không lệch tâm trên đa giác bất đối xứng, và các test nesting hiện có (`nestingCadPart.test.ts`, `nestingReadErrors.test.ts`)**

---

### Task 5: Chạy Benchmark Đối Chứng `After Phase 1` vs `Baseline v0` & Kiểm Tra Toàn Bộ Build

**Files:**
- Create: `debug_output/nesting-bench/after-phase1.json`
- Modify: `docs/research-nesting-upgrade.md` (đính kèm bảng kết quả đo thực nghiệm `Baseline v0` vs `Phase 1`)

- [ ] **Step 1: Chạy `nesting-bench` sau khi nâng cấp Phase 1 trên cùng 4 fixtures, cùng 5 seeds `[42..46]` và cùng `time_limit`**
- [ ] **Step 2: So sánh định lượng `Baseline v0` vs `Phase 1` (`Median Strip Width`, `True Net Utilization %`, `Effective Sheets`, `0 Collisions / 100% Placed`)**
- [ ] **Step 3: Chạy toàn bộ kiểm tra biên dịch TypeScript (`tsc --noEmit`), Vitest, và `cargo test` để xác nhận không có bất kỳ lỗi hồi quy nào**
