# Nesting Engine Phase 2 (True Multi-Sheet) & Phase 3 (Part-in-Hole) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use brand-dev-kit:subagent-driven-development (recommended) or brand-dev-kit:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Triệt tiêu hoàn toàn hiện tượng chi tiết bị cắt ngang ranh giới tấm (`0 unplaced` trên `Multi-Bin`) bằng vòng lặp đóng gói từng tấm hữu hạn kèm xuất SVG riêng cho từng tấm, đồng thời triển khai thuật toán **Two-Stage Part-in-Hole** tận dụng `jagua-rs` `Container` deflation (`geo::Buffer` / `i_overlay`) để lồng tự động chi tiết nhỏ vào bên trong lỗ khoét lớn của chi tiết mẹ và tự nhận diện góc xoay tối ưu (`auto` 90° cho chi tiết vuông góc vs 15° cho chi tiết nghiêng).

**Architecture:**
1. **Stage 1 — Part-in-Hole Pre-Nester (`hole_nester.rs`):** Với mỗi chi tiết mẹ có lỗ trong đủ lớn, khởi tạo `jagua_rs::entities::Container` trực tiếp từ biên dạng lỗ với `ShapeModifyMode::Deflate` (co vào `0.5 * part_spacing + lead_in_allowance`), dùng `CDEngine` quét đa góc + tinh chỉnh tọa độ cục bộ để đặt các chi tiết nhỏ khả thi vào lỗ và trừ số lượng `demand` tương ứng khỏi bài toán tấm chính.
2. **Stage 2 — Iterative Multi-Sheet Packer (`multi_bin.rs` + `mod.rs`):** Khi bật `multi_bin`, thay vì cắt hậu kỳ làm rơi các chi tiết vắt ngang vạch `max_sheet_width`, thuật toán khóa các chi tiết nằm trọn trong tấm hiện tại (`bbox_x_max <= usable_sheet_width`) và gom toàn bộ chi tiết vắt biên + phần tràn sang lượt chạy `sparrow` kế tiếp từ gốc `x = 0` của tấm mới cho tới khi đặt hết `100%` số lượng.
3. **Stage 3 — World Transform Composition & Layered SVG (`serializer.rs`, `svgHoleInjector.ts`, `Nesting.tsx`):** Hợp thành phép biến đổi cứng $T_{\text{world}} = T_{\text{host}} \circ T_{\text{local}}$ cho mọi chi tiết con nằm trong lỗ; xuất SVG phân lớp (`Host Outer -> White Hole Cutout -> Hole Children -> Child Holes`) và kích hoạt hiển thị SVG riêng cho từng tab `Tấm 1 / Tấm 2` trên giao diện.

**Tech Stack:** Rust (`jagua-rs =2.0.0`, `sparrow 0.3.0`, `i_overlay` via `jagua-rs` `ShapeModifyMode::Deflate`), WebAssembly, TypeScript / React / MUI, Vitest.

---

### Task 1: Mở rộng `json_compat.rs` Hỗ trợ Trích xuất Đa giác Lỗ, Chế độ Xoay Thông minh (`auto`) & Tái tạo JSON theo Demand

**Files:**
- Modify: `smart-cut-quote/src-tauri/src/nesting_engine/json_compat.rs`

- [ ] **Step 1: Lưu trữ `holes_by_id` và `outer_by_id` dưới dạng vòng đỉnh ngược chiều kim đồng hồ (CCW) khi chuẩn hóa JSON**
- [ ] **Step 2: Bổ sung chế độ `rotation_mode = "auto"` (phân tích tỷ lệ chu vi cạnh thẳng đứng/nằm ngang $\ge 96\%$ để cấp `stepped: 90°` cho tấm vuông góc và `stepped: 15°` cho bản mã chéo/cong)**
- [ ] **Step 3: Thêm hàm `rebuild_json_v2_with_demands` phục vụ lượt chạy tấm chính sau Part-in-Hole và vòng lặp Multi-Sheet**

---

### Task 2: Xây dựng Engine `hole_nester.rs` (Phase 3 — Two-Stage Part-in-Hole)

**Files:**
- Create: `smart-cut-quote/src-tauri/src/nesting_engine/hole_nester.rs`

- [ ] **Step 1: Tạo `Container` từ lỗ đa giác của chi tiết mẹ với `ShapeModifyMode::Deflate` (`offset = 0.5 * sep + lead_in_clearance`)**
- [ ] **Step 2: Quét lưới đa góc xoay hợp lệ kết hợp trượt tinh chỉnh tọa độ trái-dưới (`[4.0, 1.0, 0.25] mm`) trên `Layout::cde()`, xác nhận `hole_layout.is_collision_free()`**
- [ ] **Step 3: Xuất danh sách `HoleChildPlacement` (gồm `host_item_id`, `host_copy_idx`, `child_item_id`, `local_ext_dtransf`, `child_net_area`) và bảng `remaining_demands` đã khấu trừ; viết unit test kiểm chứng đặt bản mã vào trong lỗ mặt bích không va chạm**

---

### Task 3: Nâng cấp `multi_bin.rs`, `serializer.rs` & `mod.rs` cho Iterative Multi-Sheet & World Composition (Phase 2 + 3)

**Files:**
- Modify: `smart-cut-quote/src-tauri/src/nesting_engine/serializer.rs`
- Modify: `smart-cut-quote/src-tauri/src/nesting_engine/multi_bin.rs`
- Modify: `smart-cut-quote/src-tauri/src/nesting_engine/mod.rs`
- Modify: `smart-cut-quote/src-tauri/src/bin/nesting_bench.rs`

- [ ] **Step 1: Bổ sung `nested_in_hole_of: Option<usize>` vào `PlacedItem` và hàm hợp thành tọa độ thế giới $T_{\text{world}} = T_{\text{host}} \circ T_{\text{local}}$**
- [ ] **Step 2: Triển khai vòng lặp đóng gói từng tấm `run_iterative_multi_sheet` đảm bảo `0` chi tiết bị rớt qua ranh giới tấm (trừ chi tiết quá khổ vật lý `> max_sheet_width`), sinh SVG riêng cho từng `BinResult` và SVG tổng hợp có khung ranh giới từng tấm**
- [ ] **Step 3: Vẽ lớp `<g id="hole_children">` trong SVG để hiển thị rõ các chi tiết con lồng bên trong lỗ**

---

### Task 4: Đồng bộ WASM (`wasm/`), Sửa Thứ tự Lớp SVG ở `svgHoleInjector.ts` & Hiển thị Tab Từng Tấm trên `Nesting.tsx`

**Files:**
- Modify: `wasm/src/nesting.rs`
- Modify: `packages/core/src/types/quote.ts`
- Modify: `packages/core/src/lib/dxf-converter/laserTechTable.ts`
- Modify: `smart-cut-quote/src/lib/svgHoleInjector.ts`
- Modify: `smart-cut-quote/src/services/nestingService.ts`
- Modify: `smart-cut-quote/src/pages/Nesting.tsx`
- Modify: `smart-cut-quote/src/i18n/locales/en.ts` & `vi.ts`
- Modify: `smart-cut-quote/src/services/__tests__/laserTechAndHoleInjector.test.ts`

- [ ] **Step 1: Cập nhật `svgHoleInjector.ts` chèn lỗ của chi tiết mẹ TRƯỚC `<g id="hole_children">` để lỗ màu trắng không đè khuất chi tiết con nằm bên trong lỗ**
- [ ] **Step 2: Nối `bin.svgString` và chuyển đổi hiển thị trực tiếp khi bấm các tab `Toàn bộ dải` / `Tấm 1` / `Tấm 2` trên `Nesting.tsx`; thêm chế độ xoay `Tự động theo hình học (Auto)` làm mặc định thông minh**
- [ ] **Step 3: Đồng bộ logic Part-in-Hole & Iterative Multi-Sheet sang `wasm/src/nesting.rs`**

---

### Task 5: Kiểm Chứng Unit Tests, Build & Chạy Benchmark Đối Chứng `After Phase 2+3`

**Files:**
- Create: `debug_output/nesting-bench/after-phase2-3.json`
- Modify: `docs/research-nesting-upgrade.md`

- [ ] **Step 1: Chạy `cargo test --release --lib nesting_engine` xác nhận toàn bộ unit tests của `hole_nester`, `multi_bin`, `json_compat`, `terminator` đều PASS**
- [ ] **Step 2: Chạy `nesting-bench --label phase2-3-auto --rotation-mode auto` và đối chiếu trực tiếp với `Baseline v0` & `Phase 1` (kỳ vọng `case2` giảm mạnh chiều dài dải nhờ Part-in-Hole, `case3` đạt `0` `multi_bin_unplaced` và giữ hiệu suất đỉnh `~87%`)**
- [ ] **Step 3: Chạy `cargo check` trên `wasm`, `npx tsc --noEmit` và `npx vitest run`**
