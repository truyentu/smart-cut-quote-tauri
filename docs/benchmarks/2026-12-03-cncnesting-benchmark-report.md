# Báo cáo Đối sánh Kỹ thuật: SmartCut Nesting Engine vs. CNC-NESTING (`app.cncnesting.org`)

**Ngày thực hiện:** 2026-12-03  
**Môi trường kiểm thử:** Trực tiếp trên Web App Production (`https://smartcut-app.pages.dev`, WASM `sparrow` + `jagua-rs` + `part-in-hole`) điều khiển bằng Computer Use (`brand-agent-desktop` + `brand-windows-desktop`).  
**Thư mục dữ liệu & ảnh bằng chứng:** `debug_output/nesting-benchmark-cncnesting/`

---

## 1. Quy chuẩn hóa Công thức Đo lường (Apples-to-Apples Normalization)

Qua đối chiếu diện tích thực của chi tiết với con số hiển thị trên `app.cncnesting.org`, cần lưu ý **cách tính % Hiệu suất** của hai phần mềm:
- **CNC-NESTING (`Hiệu suất`):** Tính trên **khung bao vùng đã xếp (`Kích thước đã xếp W × H`)**, **không** chia cho toàn bộ khổ tôn `1510 × 3000 mm`.
- **SmartCut (`Hiệu suất sử dụng`):** Tính trên **chiều dài dải × toàn bộ chiều rộng khổ tôn (`StripLength × 1510 mm`)**, đồng thời báo cáo rõ **Hiệu suất tổng cả tấm (`53.0%`)** và **Tôn dư tái sử dụng (`1147 × 1510 mm`)**.

Bảng dưới đây quy đổi cả hai phần mềm về cùng hệ quy chiếu toán học (Khổ tôn `1510 × 3000 mm`, khoảng cách chi tiết `2 mm`).

---

## 2. Kết quả Đối sánh Trực tiếp (Head-to-Head Results)

### Benchmark 1 — Đơn hàng hỗn hợp 13 mã chi tiết, 310 pcs (`abc-001` → `abc-013`)
- **Đặc trưng hình học:** Kết hợp tấm vuông/chữ nhật đột lỗ, vành khuyên lớn `abc-006` (`150×150`, lỗ giữa `Ø96mm`, SL `24`), tai chữ D `abc-010` (`60×60`, SL `16`), bản mã `abc-012` (`50×50`, SL `8`), thanh dài `35×400` (SL `12`), tam giác vuông `100×60` (SL `18`), ke ngàm chữ U `35×30` (SL `100`).

| Chỉ số kỹ thuật | CNC-NESTING (`Chung đường`) | SmartCut (`Nhanh 15s` · `Tự động`) | SmartCut (`Tối ưu kỹ 60s` · `Vuông 90°`) | Đánh giá |
| :--- | :---: | :---: | :---: | :--- |
| **Số tấm `1510×3000` tiêu thụ** | **1 tấm** (310/310) | **1 tấm** (310/310) | **1 tấm** (310/310) | **Ngang ngửa (Hòa 1 tấm)** |
| **Chiều dài phôi tiêu thụ** | `1782.0 mm` (× `1498.9`) | `1938.0 mm` (× `1510`) | **`1854.0 mm`** (× `1510`) | Chênh lệch chỉ **`72 mm`** (`~2.4%` chiều dài tấm 3m) |
| **Phôi dư nguyên tấm tái sử dụng** | `1218 × 1510 mm` | `1063 × 1510 mm` | **`1147 × 1510 mm`** | SmartCut tự bóc tách đề-xê lưu kho |
| **Lồng chi tiết trong lỗ (`Part-in-Hole`)** | **24 / 24 lỗ** | **24 / 24 lỗ** | **24 / 24 lỗ** | **Ngang ngửa 100%** |
| **Hiệu suất dải (`Strip Utilization`)** | **89.96%** *(có cắt chung đường `0mm`)* | 82.1% | **85.8%** *(giữ khe cầu `2mm` thật)* | Kém `~4.1%` chủ yếu do CNC-NESTING bật `Chung đường` (`0mm` kerf giữa các hình chữ nhật) |
| **Hiệu suất trên toàn khổ tấm `1510×3000`** | **53.0%** | **53.0%** | **53.0%** | **Bằng nhau tuyệt đối** (đều ăn 1 tấm) |

### Benchmark 2 — Đơn hàng 250 chi tiết chữ V lõm sâu (`ruot_ga_coi_141`, `357.19 × 229.98 mm`)
- **Đặc trưng hình học:** Bài toán "sát thủ" (Stress-test) cho mọi bộ xếp phôi — 250 chi tiết giống hệt nhau có biên dạng chữ V lõm sâu (tỷ lệ diện tích thực / khung bao chỉ `~16.1%`), đòi hỏi xếp lồng xương cá / tịnh tiến đồng bộ hàng loạt.

| Chỉ số kỹ thuật | CNC-NESTING | SmartCut (`Tự động 15°` · `60s`) | SmartCut (`Theo thớ 0°/180°` · `25s`) | SmartCut (`Cố định 0°` · `60s`) | Đánh giá |
| :--- | :---: | :---: | :---: | :---: | :--- |
| **Số tấm `1510×3000` tiêu thụ** | **1 tấm** (250/250) | 2 tấm (1.90 tấm) | 2 tấm (**1.16 tấm** · tràn 28 CT) | 2 tấm (**1.18 tấm** · tràn 27 CT) | **CNC-NESTING thắng rõ rệt** (1 tấm vs 1.16 tấm) |
| **Kích thước dải tiêu thụ** | **`2926.9 × 1497.6 mm`** | `5690 × 1510 mm` | **`3480 × 1510 mm`** | `3532 × 1510 mm` | Ở `0°/180°`, SmartCut tràn `480 mm` sang tấm 2 |
| **Hiệu suất vùng xếp** | **75.51%** | 38.5% | **63.0%** | 62.1% | Kém **`12.5%`** ở chế độ tốt nhất (`63.0%` vs `75.51%`) |

---

## 3. Giải phẫu Nguyên nhân Cốt lõi (Root-Cause Engineering Analysis)

### Điểm mạnh hiện tại của SmartCut (`sparrow` + `jagua-rs`)
1. **Đa giác thực (True-Shape NFP) & Part-in-Hole rất mạnh cho đơn hàng hỗn hợp (Job-Shop Mix):** Trên Benchmark 1 (13 loại chi tiết thực tế của xưởng gia công), SmartCut lồng đủ **24/24 lỗ tròn**, ghép cặp khít tam giác `abc-011` và ke chữ U `abc-013`, đạt `85.8%` mà vẫn giữ khoảng cách an toàn `2 mm` chống lật phôi / biến dạng nhiệt.
2. **Chạy 100% Client-Side WASM miễn phí tài nguyên Server:** Không tốn chi phí máy chủ tính toán đám mây, tích hợp liền mạch với Quản lý Đề-xê (`Lưu làm đề-xê`) và Báo giá / Mini-ERP.

### 3 Khoảng cách Kỹ thuật khiến SmartCut thua điểm ở Benchmark chuyên sâu (và cách bắt kịp 100%)
1. **Thiếu `Array / Translational Lattice Strip-Stacking` cho chi tiết lõm số lượng lớn (Nguyên nhân chính ở Benchmark 2):**
   - **Phân tích toán học:** Với chi tiết chữ V `357.19 × 229.98 mm` (nửa góc mở `α ≈ 17.32°`), nếu để góc `0°` thì bề rộng chiếm `230 mm` → khổ `1510 mm` chỉ xếp được **6 dãy** (`6 × 232 = 1392 mm`, dư dải hẹp `118 mm` không nhét vừa dãy thứ 7, như thấy rõ ở ảnh `12_bench2_fixed0_result.png`).
   - Khi xoay nghiêng chi tiết một góc đúng bằng **`θ* = α ≈ 17.3°`** sao cho **1 nhánh chữ V nằm song song tuyệt đối với mép tôn**, chiều cao chiếu đứng của chữ V giảm từ `230.0 mm` xuống còn **`211.0 mm`**! Nhờ giảm `19 mm` mỗi dãy, **7 dãy đầy đủ (`7 × 214 ≈ 1497.6 mm`)** nằm gọn khít trong khổ `1510 mm`, mỗi dãy chỉ cần lồng tịnh tiến `36` chi tiết (`~2927 mm < 3000 mm`) → nhét trọn **250 chi tiết vào đúng 1 tấm (`75.51%`)**!
   - Tại sao `sparrow` ở chế độ `Tự động 15°` (`09_bench2_production_auto_result.png`) lại tụt xuống `38.5%`? Vì `sparrow` cho từng chi tiết trong 250 chi tiết tự chọn độc lập 1 trong 24 góc xoay (`24^250` trạng thái) → các chữ V xoay chéo ngáng đường nhau ("hiệu ứng đống que diêm"), không thể tự hội tụ thành 7 cột tịnh tiến đồng hướng.
2. **Heuristic phân loại góc xoay `auto` (`is_orthogonal` trong `wasm/src/nesting.rs` dòng 408) quá nhạy với vát mép / bo góc nhỏ:**
   - Ở Benchmark 1, `abc-006` (`150×150` vát góc `20mm`), `abc-008` (`70×132` bo `R14`), `abc-009` (`34×132` vát `8mm`) bản chất là **chi tiết thân chữ nhật (`quasi-rectilinear`, >80% chu vi song song trục X/Y)**, nhưng `is_orthogonal` trả về `false` nên gán bước xoay `15°`, làm `Quick Mode` xoay nghiêng `15°/75°` gây hở khe (`82.1%`). Khi chuyển sang `Vuông 90°`, hiệu suất lập tức vọt lên **`85.8%`**.
3. **Chưa có chế độ `True Common-Line Cutting (0mm Kerf Co-Edge)` trên lưới chữ nhật:**
   - Trong Benchmark 1, `CNC-NESTING` bật `Chung đường` (`part_spacing = 0 mm` cho các cạnh thẳng trùng nhau + xuất đường cắt chung), tiết kiệm được `~70 mm` chiều dài tấm so với việc giữ khoảng cách cầu `2 mm` giữa 60 hàng/cột chữ nhật.

---

## 4. Lộ trình Nâng cấp Đề xuất để Vượt / Ngang ngửa Tuyệt đối

1. **Quick Win (~0.5 ngày — Tăng ngay 3.5–4% cho đơn hàng thực tế):**
   - Nâng cấp `is_orthogonal()` trong `wasm/src/nesting.rs` & Desktop Rust thành **`is_quasi_orthogonal()`**: nếu `>= 75%` tổng chiều dài cạnh của bao ngoài nằm trên trục `0°/90°` (các bản mã vát góc / bo góc R), chế độ `Tự động` sẽ ưu tiên `stepped 90°` thay vì `15°`.
2. **Medium Upgrade (~2–3 ngày — Giải bài toán Benchmark 2 từ `63%` lên `~75.5%`, 1 tấm):**
   - Bổ sung module **`High-Multiplicity Lattice / Strip Pre-Stacker`** chạy trước `sparrow` khi một mã chi tiết lõm (`concavity > 25%`, `demand >= 12`):
     1. Quét góc `θ ∈ [0°, 180°)` bước `1°` (ưu tiên các góc cạnh thẳng của chính đa giác — nơi 1 nhánh chữ V song song mép tôn!).
     2. Với mỗi góc `θ`, tính vector tịnh tiến khít nhất `v* = argmin ||v||` từ NFP của `P(θ) ⊕ -P(θ)` có khe hở `part_spacing`, rồi dựng các dải cột chuẩn (macro-strips) vừa chiều cao khổ tôn `H` và chiều dài tấm `W`.
     3. So sánh nghiệm Lattice trực tiếp với nghiệm `sparrow` và lấy nghiệm tốt hơn.
3. **Advanced CAM Feature (~3–5 ngày — `Common-Line Array / Co-Edge`):**
   - Cho phép tùy chọn **"Gộp cạnh chung (`0mm` cho cạnh thẳng chữ nhật)"** khi khách dùng Laser có chức năng cắt chung đường trên CypCut, đẩy Benchmark 1 từ `85.8%` lên chạm mốc `~89.5–90.0%`.

---

## 5. Kết quả Nghiệm thu Sau Nâng cấp Cả 3 Giai đoạn (Cập nhật 2026-12-03)

Toàn bộ lộ trình 3 giai đoạn trong `docs/research-lattice-clc-nesting.md` đã được triển khai đồng bộ trên **Desktop Rust (`src-tauri`)** và **WebAssembly (`wasm` → `public/wasm/smart_cut_wasm_bg.wasm`, `4.26 MB`)**, với `0` va chạm diện tích, `0` vi phạm biên tấm, `0` lật gương (`reflected == false`), và `0` đoạn trùng đường cắt trên DXF CAM.

### 5.1 Bảng tiến hóa Benchmark 1 (13 file DXF, 310 pcs, `1510 × 3000 mm`, `part_spacing = 2 mm`, `auto`)

| Phiên bản | Số tấm | Đặt đủ | Lồng lỗ | Chiều dài dải | Tôn dư tái sử dụng | Hiệu suất dải | Đường cắt chung | Thời gian WASM |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **CNC-NESTING (đối chiếu)** | 1 | 310/310 | 24/24 | `1782.0 mm` | `1218 × 1510 mm` | **89.96%** | Có (0 mm) | — |
| **Baseline SmartCut (trước nâng cấp)** | 1 | 310/310 | 24/24 | `1938.0 mm` | `1063 × 1510 mm` | 82.10% | — (`gap = 2 mm`) | `15s` |
| **Sau GĐ1** (`is_quasi_orthogonal` + `pair_cluster` + `rect_packer` WASM) | 1 | 310/310 | 24/24 | `1818.35 mm` | `1182 × 1510 mm` | **87.46%** *(+5.36%)* | — (`gap = 2 mm`) | `16.07s` |
| **Sau GĐ3 — Co-Edge ON (`kerf = 0.2 mm`)** | **1** | **310/310** | **24/24** | **`1759.40 mm`** | **`1241 × 1510 mm`** | **90.40%** *(+0.44% vs CNC-NESTING)* | **`36.36 m`** | **`1.69s`** |
| **Sau GĐ3 — Co-Edge ON (`kerf = 0.0 mm`)** | **1** | **310/310** | **24/24** | **`1747.00 mm`** | **`1253 × 1510 mm`** | **91.04%** *(+1.08% vs CNC-NESTING)* | **`36.11 m`** | **`1.59s`** |

- **Khử trùng đường cắt CAM DXF (`CUT_COMMON`):** Xuất chuẩn 5 lớp (`SHEET_BORDER`, `REMNANT_CUT`, `CUT_OUTER`, `CUT_INNER`, `CUT_COMMON` màu đỏ ACI 1) hoặc chế độ `CypCut nguyên bản`; kiểm toán hình học độc lập xác nhận **`0` cặp đoạn thẳng chồng lấn** trên toàn bộ `CUT_OUTER ∪ CUT_COMMON` của cả 310 chi tiết (`removedDuplicateLengthMm > 15 m`).
- **Ảnh bằng chứng trực quan GĐ3:** `debug_output/nesting-benchmark-cncnesting/bench1_phase3_coedge_result.png`

### 5.2 Bảng tiến hóa Benchmark 2 (`ruot_ga_coi_141.dxf`, 250 chi tiết chữ V lõm, `1510 × 3000 mm`, `2 mm`, `auto`)

| Phiên bản | Số tấm | Đặt đủ | Kích thước dải | Hiệu suất dải | Min Clearance | Thời gian WASM |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **CNC-NESTING (đối chiếu)** | **1** | 250/250 | `2926.9 × 1497.6 mm` | **75.51%** *(box util)* | `2.0 mm` | — |
| **Baseline SmartCut (`Tự động 15°`)** | 2 *(1.90 tấm)* | 250/250 | `5690 × 1510 mm` | 38.50% | `2.0 mm` | `60s` |
| **Baseline SmartCut (`Theo thớ 0°/180°`)** | 2 *(1.16 tấm)* | 250/250 | `3480 × 1510 mm` | 63.00% | `2.0 mm` | `25s` |
| **Sau GĐ2 (`lattice_packer.rs` · `Tự động`)** | **1** | **250/250** | **`2945.96 × 1499.4 mm`** | **74.41%** *(74.96% box util)* | **`2.035 mm`** | **`0.903s`** |

- Ngoài chữ V lõm, `lattice_packer.rs` được kiểm chứng tổng quát trên 4 nhóm hình học độc lập: chữ L bất đối xứng (`71.73%`), móc chữ C (`71.79%`), tam giác thường (`90.35%`), và không chiếm quyền hình chữ nhật thuần.
- **Ảnh bằng chứng trực quan GĐ2:** `debug_output/nesting-benchmark-cncnesting/bench2_phase2_lattice_result.png`

### 5.3 Kết luận Tổng kết
- **Benchmark 1:** SmartCut đạt **`91.04%`** khi bật `Cắt chung đường` (vượt CNC-NESTING `89.96%` thêm **`+1.08%`**, ngắn hơn `35 mm` phôi và chỉ tốn `1.59s` chạy hoàn toàn trên trình duyệt WASM), đồng thời vẫn giữ mặc định an toàn `gap = 2 mm` (`87.46%`) khi tắt cắt chung.
- **Benchmark 2:** SmartCut rút gọn từ **2 tấm (`38.5%` / `60s`)** xuống còn **1 tấm duy nhất (`74.41%` strip / `74.96%` box util / `0.903s`)**, ngang ngửa sát sao CNC-NESTING (`75.51%`, cùng 1 tấm) mà chạy hoàn toàn miễn phí phía Client WASM.
