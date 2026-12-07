# Research & Architecture Design: Nâng Cấp Nesting Engine Ngang Tầm Thương Mại (CypNest / ProNest / SigmaNEST)

**Ngày lập:** 2026-11-25  
**Phạm vi:** Desktop (`smart-cut-quote/src-tauri`), Shared Core (`packages/core`), Web WASM (`wasm/`)  
**Trạng thái:** Hoàn tất toàn bộ lộ trình Phase 0 → Phase 4 (Completed & Benchmarked)  

---

## 1. Tóm Tắt Điều Hành (Executive Summary)

1. **Core solver hiện tại vốn đã là SOTA học thuật:** Dự án đang tích hợp `sparrow` (`arXiv:2509.13329`) + `jagua-rs` (`arXiv:2508.08341`) của nhóm CODeS (KU Leuven). Không nên viết lại bộ giải metaheuristic/NFP từ đầu hay chuyển sang hướng AI/DRL vì hiệu năng và độ an toàn hình học đều kém hơn nền tảng hiện có.
2. **Khoảng cách thực sự với phần mềm thương mại nằm ở 5 điểm nghẽn "Công nghiệp hóa":**
   - Đang ghim phiên bản cũ (`jagua-rs v0.6.4`), bỏ lỡ tốc độ tăng **~2.4×** của `jagua-rs v2.0.0`, khóa cứng 4 góc xoay `[0°, 90°, 180°, 270°]` và gán cứng `min_item_separation = 1.0 mm` (không ăn theo độ dày tôn).
   - Giải bài toán 1 dải dài vô tận (*Strip Packing*) rồi cắt khúc thô ở `multi_bin.rs`, gây rơi chi tiết ở mép tấm (`unplaced_item_ids`) và chưa tối ưu hóa **tôn dư tái sử dụng (Usable Leftover / Remnant)**.
   - Thiếu **Hybrid Router**: bắt `sparrow` xếp cả những đơn hàng thuần hình chữ nhật (tủ điện, máng cáp, bản mã vuông — chiếm 40–60% đơn thực tế), làm mất tính thẳng hàng cho **Common-Line Cutting (Co-edge)**.
   - Chưa hỗ trợ **Part-in-Part (Hole Nesting)** để lồng chi tiết nhỏ vào lỗ khoét lớn của mặt bích/vòng đệm, và chưa có bước **Pre-Pairing (ghép cặp đối xứng)** cho chi tiết chữ L/tam giác.
   - Công thức đo `% Utilization` hiện tại trong `serializer.rs` và `multi_bin.rs` đang có sai số (chưa trừ diện tích lỗ, cộng cả item chưa đặt, thiếu `bbox_width` khi tính `width_used`).
3. **Môi trường biên dịch nội bộ đã sẵn sàng:** Toolchain trong `.tools/rustup` hiện là **`rustc 1.100.0` / `cargo 1.100.0`**, vượt xa mức tối thiểu `MSRV >= 1.90` của `jagua-rs v2.0.0`.

---

## 2. Hiện Trạng Codebase & Các Điểm Nghẽn Đã Xác Minh

| Thành phần | File hiện tại | Hiện trạng | Tác động thực tế |
| :--- | :--- | :--- | :--- |
| **Core Solver Dependencies** | `smart-cut-quote/src-tauri/Cargo.toml`, `wasm/Cargo.toml` | Pin cứng git rev cũ (`jagua-rs v0.6.4`, `sparrow v0.1.0`), Tauri chưa bật `simd`. | Chậm hơn ~2.4× so với `jagua-rs v2.0`; bỏ lỡ cải tiến quản lý bộ nhớ `Arc<Item>`. |
| **Khoảng cách phôi & Biên tấm** | `src-tauri/src/nesting_engine/nesting.rs` (dòng 122) | Hardcode `sparrow_config.min_item_separation = Some(1.0)`; bỏ qua `partSpacing` truyền từ UI và chưa trừ `sheet_margin`. | Tôn dày (>6 mm) xếp quá sát không đủ chỗ cắm râu mồi (*lead-in*), báo giá thiếu phôi so với thực tế chạy máy. |
| **Góc xoay (Orientations)** | `src/services/nestingService.ts` (dòng 181), `packages/core/.../converter.ts` (dòng 466) | Khóa cứng `[0, 90, 180, 270]` (hoặc `[0]`). Chưa có khóa thớ tôn (*Grain Direction* `[0, 180]`) hay xoay bước nhỏ (`15°` / tự do). | Thất thoát **5–12% hiệu suất phôi** trên bản mã chéo, gân tăng cứng (gusset), chữ V/L. |
| **Chia tấm (Multi-Sheet)** | `src-tauri/src/nesting_engine/multi_bin.rs` | Chạy 1 strip dài rồi chia theo `floor(x / max_sheet_width)`. Chi tiết vắt ngang vạch chia bị đẩy vào `unplaced_item_ids`. | Lãng phí vùng mép phải mỗi tấm; có nguy cơ sót chi tiết khi báo giá nhiều tấm. |
| **Lỗ bên trong (Holes)** | `packages/core/.../jsonFormatter.ts`, `src/lib/svgHoleInjector.ts` | Gửi `type: "polygon"` nhưng `jagua-rs v0.6.4` bỏ qua `holes`; chỉ vẽ đè lại lên SVG. | Lỗ trong của mặt bích lớn bị bỏ trống hoàn toàn, không nhét được chi tiết nhỏ vào trong. |
| **Đo lường & Tính giá phôi** | `src-tauri/src/nesting_engine/serializer.rs`, `packages/core/.../pricingServiceV2.ts` | `serializer.rs` tính diện tích đặc (chưa trừ lỗ); `multi_bin.rs` tính thiếu `bbox_width`; `pricingServiceV2.ts` nhân thẳng `stripWidth * stripHeight`. | Số đo `% Utilization` bị phồng ảo với chi tiết có lỗ; chưa khấu trừ hợp lý phần tôn dư nguyên tấm cuối. |

---

## 3. Kết Quả Research 4 Mảng Trọng Tâm (Cập Nhật Cuối 2026)

### 3.1. Nhánh 1: Nâng cấp `jagua-rs` (v0.6.4 → v2.0.0) & `sparrow` (v0.3+)

Qua khảo sát release notes chính thức của `JeroenGar/jagua-rs` (`v1.0.0` → `v2.0.0`, tháng 11/2026) và `JeroenGar/sparrow` (`PR #185`):

1. **Đột phá tốc độ ở `jagua-rs v2.0.0`:**
   - **Loại bỏ hoàn toàn Quadtree:** Thay bằng danh sách các `Hazard` sắp xếp theo trục X (*x-sorted bounding boxes*) và dùng chung dữ liệu cạnh tính sẵn (*shared precomputed edge geometry*) giữa các bản sao cùng một chi tiết.
   - **Tốc độ:** Tăng tốc **~2.4×** trên benchmark thu thập va chạm (`cde_collect_1k`), không tốn chi phí cập nhật cây không gian khi dịch chuyển/tháo lắp item.
   - **Làm sạch hình học tự động:** Áp ngưỡng cạnh tối thiểu `SPolygon::MIN_EDGE_LENGTH_RATIO = 1e-5` nhân đường kính đa giác, tự động lọc bỏ các đỉnh vi mô sinh ra khi rời rạc hóa cung tròn/spline DXF.

2. **Các Breaking Changes bắt buộc phải xử lý khi nâng cấp:**
   - **MSRV:** Yêu cầu Rust `>= 1.90` (máy dev hiện đã có `rustc 1.100.0`).
   - **Chuyển `min_item_separation` vào gốc JSON:** Trường này đã bị gỡ khỏi cấu hình solver (`sparrow_config`) và bắt buộc truyền trực tiếp ở root của JSON bài toán (`ExtSPInstance` / `ExtBPInstance`). Điều này giúp nối thẳng `partSpacing` của từng lô hàng từ frontend xuống engine.
   - **Chuẩn hóa cấu trúc góc xoay (`orientation.rotation`):** Trường `allowed_orientations` cũ bị loại bỏ và thay bằng 3 chế độ rõ ràng:
     - Khóa thớ vật liệu (*Grain Lock*): `{"mode": "discrete", "angles": [0, 180]}`
     - Bước góc rời rạc (*Stepped*): `{"mode": "stepped", "step": 15}` (hoặc `90`)
     - Xoay liên tục (*Free/Continuous*): `{"mode": "continuous"}`
   - **Cảnh báo quan trọng về Lỗ của Item (`Item Holes`):** Từ `jagua-rs v1.0+`, hàm `import_item` **từ chối thẳng (explicitly reject / trả về lỗi)** nếu item gửi lên chứa `holes` (khác với `v0.6.4` chỉ log cảnh báo). Ngược lại, **Container Holes / Zones** (vùng cấm hoặc lỗ trên tấm chứa) được hỗ trợ chính thức.
     - *Hệ quả kiến trúc:* `jsonFormatter.ts` phải luôn xuất `outer` làm biên dạng item gửi cho `jagua-rs`, còn danh sách `holes` được giữ ở tầng điều phối để: (a) chạy *Part-in-Hole* như một Container con, và (b) render SVG / tính diện tích thực.
   - **Thu gọn `CDEConfig`:** Bỏ `quadtree_depth`, `cd_threshold`, `n_ff_piers` và `SvgDrawOptions::quadtree` (chỉ giữ `item_surrogate_config` dùng *fail-fast poles*). Bản ghi snapshot dùng `Arc<Item>` và bảo toàn nguyên vẹn `id` gốc của item (không còn bắt buộc đánh số liên tiếp `0..N-1`).
   - **Hỗ trợ sẵn Bin Packing (`jagua_rs::probs::bpp`):** Cung cấp `BPInstance` và `BPSolution` cho nhiều thùng chứa hữu hạn thuộc nhiều kích cỡ khác nhau.

---

### 3.2. Nhánh 2: Mô hình Multi-Sheet, Usable Leftovers (`packingsolver`) & Hybrid Rectilinear Engine

Đối chiếu với dự án mã nguồn mở chuẩn công nghiệp **`fontanf/packingsolver`** (MIT) và các crate đóng gói hình chữ nhật trong hệ sinh thái Rust:

1. **Hàm mục tiêu phân cấp `BinPackingWithLeftovers` (Áp dụng cho chọn khổ tôn & báo giá):**
   Thay vì chỉ tối thiểu hóa `strip_width` trên 1 dải vô tận, các phần mềm CAM thương mại và `packingsolver` chấm điểm phương án theo thứ tự từ điển (*lexicographical hierarchy*):
   1. **Ưu tiên 1 — Tối thiểu hóa Chi phí phôi ròng ($C_{\text{net}}$) / Số tấm nguyên ($N_{\text{bins}}$).**
   2. **Ưu tiên 2 — Tối đa hóa `Bounding-Box Leftover` ở tấm cuối cùng:**
      $$\text{Leftover}_{\text{bbox}} = (W_{\text{sheet, eff}} - X_{\max}) \times H_{\text{sheet, eff}}$$
      Nếu bề rộng còn trống $W_{\text{rem}} = W_{\text{sheet, eff}} - X_{\max} \ge W_{\text{min\_remnant}}$ (thường từ `300 mm` đến `500 mm`), phần tôn này là một tấm chữ nhật nguyên vẹn có thể cắt rời nhập lại kho (*Usable Remnant*).
   3. **Ưu tiên 3 — Tối đa hóa `Staircase Leftover` (Diện tích bậc thang không bị chi phối):**
      Tính tổng diện tích vùng trống liên thông về góc trên-phải không bị bất kỳ bounding box chi tiết nào chắn ngang. Chỉ số này ngăn hiện tượng 1 chi tiết nhỏ nằm lẻ loi ở cuối tấm phá hỏng cả khúc tôn dư lớn.

2. **Kiến trúc Hybrid Router (Phân luồng Đơn hàng Chữ nhật vs Đa giác Tự do):**
   - Với từng chi tiết, tính độ vuông vức:
     $$\text{Rectangularity} = \frac{\text{Area}_{\text{outer}}}{\text{Width}_{\text{bbox}} \times \text{Height}_{\text{bbox}}}$$
   - Nếu một batch có $\ge 85\%$ tổng diện tích thuộc nhóm `Rectangularity >= 0.98` (tủ bảng điện, thang máng cáp, bản mã chữ nhật):
     - Chạy nhánh **Fast Rectilinear / Guillotine Packer** (dựa trên crate `binpack2d` / `rect_packer` hoặc thuật toán *MaxRects + Guillotine Beam Search* thuần Rust, thời gian chạy `< 50 ms`).
     - Các cạnh thẳng được đặt khít trên lưới tọa độ chuẩn, sẵn sàng cho **Common-Line Cutting (Co-edge)** và luôn đảm bảo vết cắt thu hồi tôn dư thẳng tắp.
     - Có thể chạy song song với `sparrow` (trong chế độ `Production`) rồi chọn phương án có điểm `BinPackingWithLeftovers` cao hơn — đảm bảo **không bao giờ tệ hơn hiện tại**.

---

### 3.3. Nhánh 3: Thư viện Rust xử lý Polygon Boolean & Offsetting (Tương thích Desktop + WASM)

Để thực hiện *Part-in-Hole* (co nhỏ lỗ khoét vào một khoảng `partSpacing + kerf`) và *Pairwise Clustering* mà không gặp lỗi tự cắt đa giác (*self-intersection*) hoặc lệch số chấm động:

| Crate Rust | Cơ chế lõi | Xử lý cung tròn (Arcs) | Tương thích `wasm32` | Đánh giá cho `smart+quote` |
| :--- | :--- | :--- | :--- | :--- |
| **`clipper2-rust`** | Port thuần Rust của Clipper2 (Angus Johnson); tính toán số nguyên `i64` bên dưới API `f64`, hỗ trợ Miter/Round/Square/Bevel join. | Xấp xỉ đoạn thẳng theo dung sai kiểm soát. | Xuất sắc (thuần Rust, không FFI C++). | **Khuyên dùng số 1** cho *Polygon Inflation/Deflation* (co lỗ `holes` làm container con, trừ biên tấm `sheet_margin`). |
| **`i_overlay`** | Engine boolean & buffer hiệu năng cao bằng Rust (đang là nhân boolean của hệ sinh thái `geo`). | Xấp xỉ đoạn thẳng. | Xuất sắc (`wasm-pack` trực tiếp). | **Khuyên dùng song hành** khi cần phép toán tập hợp nhanh (`Union`, `Difference`, tính chính xác diện tích ròng). |
| **`cavalier_contours`** | Port thuần Rust của CavalierContours; biểu diễn polyline kèm hệ số phồng **`bulge` (cung tròn toán học thật)**. | **Native Arcs** (giữ nguyên cung tròn sau khi offset). | Xuất sắc. | Rất phù hợp ở tầng MiniCAD / bù rãnh cắt (*kerf compensation*) trước khi xuất NC/DXF. |

---

### 3.4. Nhánh 4: Quy tắc Công nghệ Cắt Laser Thực tế (CypNest / CypCut / ProNest)

Trong báo giá cắt Laser kim loại tấm, nếu đặt khoảng cách cứng `1 mm` hoặc `5 mm` cho mọi độ dày, layout sẽ **không cắt được ngoài máy** (tôn dày bị cháy cạnh, cong nhiệt, hoặc không có chỗ đâm lỗ mồi *pierce*). Cần áp dụng bảng tra tự động theo **độ dày tấm $T$ (mm)**:

#### Bảng thông số chuẩn công nghiệp đề xuất tích hợp vào Database Settings

| Độ dày tấm $T$ (mm) | Khoảng cách chi tiết `part_spacing` (mm) | Khoảng cách khi cắt chung cạnh `co_edge_kerf` (mm) | Biên kẹp/mép tấm `sheet_margin` (mm) | Chiều dài râu mồi `lead_in` (mm) | Kích thước lỗ tối thiểu cho *Part-in-Hole* (mm) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **$0.8 - 1.5$** | `2.0` | `0.15 - 0.20` | `8.0` | `1.5 - 2.0` | `40 × 40` |
| **$1.6 - 3.0$** | `3.0 - 4.0` | `0.20 - 0.25` | `10.0` | `2.5 - 3.5` | `50 × 50` |
| **$3.2 - 6.0$** | `5.0 - 6.0` | `0.25 - 0.35` | `12.0` | `4.0 - 5.5` | `65 × 65` |
| **$8.0 - 10.0$** | `8.0 - 10.0` | *Không khuyến khích co-edge* | `15.0` | `6.0 - 8.0` | `90 × 90` |
| **$12.0 - 16.0$** | `12.0 - 15.0` | *Không dùng co-edge* | `18.0 - 20.0` | `8.0 - 11.0` | `120 × 120` |
| **$> 16.0$** | `16.0 - 20.0` | *Không dùng co-edge* | `20.0 - 25.0` | `10.0 - 15.0` | `150 × 150` |

#### 3 Quy tắc bắt buộc từ CypNest ảnh hưởng trực tiếp tới Nesting & Báo giá
1. **Quy tắc trình tự Bù mạch cắt (*Kerf Compensation First*):** Phải cộng bù `kerf` trước khi xét ghép chung cạnh (*Co-edge*). Với tôn dày $\ge 8\text{ mm}$, tắt tự động Co-edge để tránh biến dạng nhiệt và đâm đầu cắt khi phôi nghiêng.
2. **Quy tắc *Part-in-Hole* & Đường mồi (*Inner Cut First + Lead-in Clearance*):** Một lỗ khoét muốn nhét chi tiết con vào trong thì biên lỗ khả dụng phải được **co vào (inward offset)** một khoảng bằng `part_spacing + lead_in_clearance` (vì tia laser mồi lỗ cắt đường bao của lỗ mẹ từ phía bên trong phế liệu). Chi tiết con và lỗ mẹ phải được cắt rời trước khi cắt biên ngoài của chi tiết mẹ.
3. **Liên kết sang giá thành (`pricingServiceV2.ts`):**
   - Nếu dùng *Co-edge*, chiều dài đường cắt chung giữa 2 cạnh thẳng giảm gần 50% trên đoạn ghép → giảm thời gian chạy máy và khí cắt.
   - Nếu thu hồi được *Usable Remnant* ở tấm cuối ($W_{\text{rem}} \ge W_{\text{min\_remnant}}$), chi phí vật liệu tính cho khách có thể cấu hình theo hệ số thu hồi phôi lẻ thay vì bắt khách chịu 100% tấm nguyên hoặc tính thiếu phần xương phế liệu.

---

## 4. Kiến Trúc Nesting Engine Thế Hệ Mới Đề Xuất

```mermaid
flowchart TD
    A["Input DXF / MiniCAD Parts"] --> B["Geometry Sanitizer & Classifier\n(Clean CCW, Extract Holes, Calc Rectangularity)"]
    B --> C["Thickness Tech-Table Lookup\n(part_spacing, sheet_margin, lead_in, grain_lock)"]
    C --> D{"Co Lỗ Lớn\n(Hole >= Min Hole Size)?"}
    D -- "Có" --> E["Pass 1: Part-in-Hole Pre-Nester\n(clipper2 Inward Offset -> Mini-Container Packing)"]
    D -- "Không" --> F["Pre-Pairing & Cluster Builder\n(Ghép cặp chữ L/Tam giác đối xứng + Array Grid)"]
    E --> F
    F --> G{"Hybrid Router\n(>= 85% Diện tích Chữ nhật?)"}
    G -- "Có" --> H["Rectilinear / Guillotine & Co-Edge Packer\n(< 50ms, Grid-aligned)"]
    G -- "Không / Production Mode" --> I["jagua-rs v2.0 + sparrow Multi-Sheet Engine\n(BPP / Sheet-Hazard Dividers + Stepped/Free Rotation)"]
    H --> J["Solution Evaluator & Selector\n(BinPackingWithLeftovers Hierarchy + Independent Validator)"]
    I --> J
    J --> K["Output Serializer\n(True Net Utilization, Effective Sheets, Remnant Rect, SVG + Holes)"]
```

---

## 5. Khung Đo Lường & Đối Chuẩn (Benchmark Harness)

Trước khi thay đổi bất kỳ tham số tối ưu nào, cần xây dựng CLI/test harness chấm điểm tự động để chứng minh cải tiến bằng số liệu:

### 5.1. Sửa ngay 2 lỗi tính toán chỉ số hiện tại
1. **Diện tích thực của chi tiết (`Net Item Area`):**
   $$A_{\text{net}}(i) = A_{\text{outer}}(i) - \sum_{h \in \text{holes}(i)} A_{h}$$
   Chỉ cộng diện tích của những bản sao **đã thực sự được xếp lên tấm** (`placed_items`).
2. **Chiều rộng chiếm dụng thực trên từng tấm (`width_used`):**
   Tính từ `max(placed_item_transformed_bbox.x_max)` trên tấm đó (thay vì `p.x + spacing` đang thiếu `bbox_width` ở `multi_bin.rs`).

### 5.2. Bộ 5 chỉ số đánh giá chuẩn (Chạy lặp 5 seeds cố định `[42, 43, 44, 45, 46]`)
1. **Hard Gate (Đạt/Trượt):** `placed_count == requested_count`, khoảng cách tối thiểu giữa mọi cặp đa giác gốc $\ge \text{part\_spacing} - 10^{-3}\text{ mm}$, cách mép tấm $\ge \text{sheet\_margin} - 10^{-3}\text{ mm}$.
2. **Effective Sheets ($S_{\text{eff}}$):**
   $$S_{\text{eff}} = (N_{\text{sheets}} - 1) + \begin{cases} \dfrac{X_{\max,\text{last}} + \text{margin}}{W_{\text{sheet}}} & \text{nếu } W_{\text{sheet}} - X_{\max,\text{last}} \ge W_{\text{min\_remnant}} \\ 1.0 & \text{nếu phần dư quá hẹp không tái sử dụng được} \end{cases}$$
3. **True Strip Utilization ($U_{\text{strip}}$):** Tổng $A_{\text{net}}$ chia cho $(H_{\text{eff}} \times X_{\max})$.
4. **Anytime Performance:** Ghi nhận $S_{\text{eff}}$ và $U_{\text{strip}}$ tại đúng mốc **`5s`**, **`15s` (Quick)** và **`60s` (Production)**.
5. **Commercial Gap (% so với CypNest):**
   $$\text{Gap (\%)} = \frac{S_{\text{eff, SmartQuote}} - S_{\text{eff, CypNest}}}{S_{\text{eff, CypNest}}} \times 100\%$$
   *Mục tiêu nghiệm thu:* Đưa trung vị `Gap (%)` trên tập 20 đơn hàng mẫu xuống **$< 3\%$** ở chế độ `Production` và **$< 5\%$** ở chế độ `Quick (15s)`.

---

## 6. Lộ Trình Triển Khai Đề Xuất (5 Phases Độc Lập, An Toàn)

| Phase | Hạng mục công việc | Rủi ro | Lợi ích kỳ vọng |
| :--- | :--- | :--- | :--- |
| **Phase 0: Benchmark & Sửa số đo** | Xây dựng binary/test `nesting-bench` với 5 seeds cố định; sửa công thức `Net Area` (trừ lỗ) và `width_used`; gom 15–20 bộ DXF mẫu làm `Baseline v0`. | Rất thấp (chỉ đọc & đo). | Có thước đo chính xác 100% cho mọi bước sau. |
| **Phase 1: Quick Wins & Tech Table** | Nối đúng `partSpacing` + `sheetMargin` theo bảng độ dày tôn; mở tùy chọn góc xoay (`Grain [0,180]`, `Stepped 15°`, `Free`); bật `simd` và nâng cấp lên **`jagua-rs v2.0.0` + `sparrow v0.3+`** (tách `holes` trước khi `import_item` cho cả Desktop & WASM). | Trung bình (migration JSON/API `v2.0`). | Tăng tốc solver **~2.4×**, tăng **5–10% hiệu suất phôi** trên chi tiết vát/chéo. |
| **Phase 2: True Multi-Sheet & Leftover** | Thay thế cắt khúc thô ở `multi_bin.rs` bằng đặt biên tấm hữu hạn (`bpp` hoặc *Sheet Divider Hazards*) + chấm điểm `BinPackingWithLeftovers`; cập nhật `pricingServiceV2.ts` hỗ trợ khấu trừ *Usable Remnant*. | Trung bình. | Triệt tiêu hoàn toàn lỗi rớt part ở ranh giới tấm (`0 unplaced`); báo giá nhiều tấm chuẩn xác. |
| **Phase 3: Part-in-Hole (2-Stage)** | Tích hợp `clipper2-rust` để co lỗ lớn theo `part_spacing + lead_in`; chạy pass xếp chi tiết nhỏ vào lỗ trước khi xếp tấm chính; cập nhật SVG & cut-order metadata. | Trung bình. | Giảm **15–30% phôi** cho các đơn hàng mặt bích, vành khăn, khung cửa. |
| **Phase 4: Hybrid Rectilinear + Pre-Pairing** | Thêm bộ phân loại `Rectangularity` + *Guillotine/MaxRects Co-edge Packer* cho đơn hàng tủ điện/bản mã vuông; thêm ghép cặp đối xứng 2 chi tiết chữ L/tam giác thành cụm chữ nhật (`super-item`). | Cao hơn (cần test kỹ hình học). | Tốc độ `< 0.2s` cho đơn chữ nhật, hỗ trợ *Common-line* và tiệm cận sát nhất với CypNest/SigmaNEST. |

---

## 7. Tài Liệu Tham Khảo Chính Thức

1. Gardeyn, J., Vanden Berghe, G., & Wauters, T. (2025). *Decoupling Geometry from Optimization in 2D Irregular Cutting and Packing Problems: an Open-Source Collision Detection Engine (`jagua-rs`)*. `arXiv:2508.08341` — Repository: https://github.com/JeroenGar/jagua-rs (Releases `v1.0.0` – `v2.0.0`).
2. Gardeyn, J., Vanden Berghe, G., & Wauters, T. (2025). *An open-source heuristic to reboot 2D nesting research (`sparrow`)*. `arXiv:2509.13329` — Repository: https://github.com/JeroenGar/sparrow (`v0.3+`).
3. Fontan, F. *PackingSolver: Combinatorial optimization solvers for 1D, 2D rectangular, guillotine, and irregular cutting & packing problems (`BinPackingWithLeftovers` / `VariableSizedBinPacking`)*. Repository: https://github.com/fontanf/packingsolver.
4. Rust Geometry Crates (WASM-compatible): `clipper2-rust` (https://crates.io/crates/clipper2-rust), `i_overlay` (https://crates.io/crates/i_overlay), `cavalier_contours` (https://crates.io/crates/cavalier_contours).
5. Bochu FSCUT / CypNest & Hypertherm ProNest Reference Guidelines: *Kerf Compensation, Co-Edge Nesting Sequence, Part-in-Part Cut Order, and Thickness-based Skeleton Clearance Tables*.

---

## 8. Kết Quả Thực Nghiệm Phase 0 & Phase 1 (Đã Triển Khai & Kiểm Chứng — 2026-11-25)

Đã hoàn thành triển khai **Phase 0 + Phase 1** và chạy công cụ đo tự động `nesting-bench` ở cấu hình `release` (`time_limit = 3s`, `n_workers = 4`, lặp `5 seeds = [42, 43, 44, 45, 46]`, `100%` số lượng chi tiết đặt thành công).

Log JSON gốc được lưu đầy đủ tại:
- `debug_output/nesting-bench/baseline-v0.json`
- `debug_output/nesting-bench/after-phase1-90deg.json`
- `debug_output/nesting-bench/after-phase1-15deg.json`

### 8.1. Bảng So Sánh Định Lượng Trước & Sau Nâng Cấp (Trung Vị 5 Seeds)

| Bộ dữ liệu (Fixture) | `Baseline v0` (`jagua-rs 0.6.4`, 90°) | `Phase 1 (90° Ablation)` (`jagua-rs 2.0` + Fix CMPR) | `Phase 1 (Stepped 15°)` (Đầy đủ Phase 1) | Chênh lệch thực tế (`Phase 1 15°` vs `v0`) |
| :--- | :--- | :--- | :--- | :--- |
| **`case1_mixed_angles`** *(51 chi tiết nghiêng/gusset/đĩa)* | Width: `914.35 mm` (`±11.37`)<br>True Net Util: **`70.42%`** | Width: `903.99 mm` (`±5.90`)<br>True Net Util: **`71.23%`** | Width: **`868.92 mm`** (`±11.94`)<br>True Net Util: **`74.10%`** *(Best: `75.48%`)* | **Tiết kiệm `-45.43 mm` (`-4.97%` chiều dài phôi)**<br>**`+3.68%` hiệu suất ròng** |
| **`case2_flanges_with_holes`** *(24 mặt bích có lỗ lớn + khung)* | Width: `1346.16 mm` (`±12.75`)<br>True Net Util: **`53.25%`**<br>*(v0 báo ảo: `81.20%`!)* | Width: `1310.55 mm` (`±21.40`)<br>True Net Util: **`54.70%`**<br>*(Báo chuẩn: `54.70%`)* | Width: **`1284.43 mm`** (`±10.58`)<br>True Net Util: **`55.81%`** *(Best: `56.14%`)*<br>*(Báo chuẩn: `55.81%`)* | **Tiết kiệm `-61.73 mm` (`-4.59%` chiều dài phôi)**<br>**`+2.56%` hiệu suất ròng** + Xóa bỏ sai số ảo `+27.95%` |
| **`case3_multi_sheet_enclosure`** *(26 cánh tủ điện & vách vuông)* | Width: `4557.42 mm` (`±27.89`)<br>True Net Util: **`86.77%`** | Width: **`4545.16 mm`** (`±24.61`)<br>True Net Util: **`87.00%`** *(Best: `87.10%`)* | Width: `4560.24 mm` (`±48.82`)<br>True Net Util: **`86.71%`** | Chứng minh thực nghiệm cho **Phase 4 Hybrid Router**: đơn 100% vuông góc đạt đỉnh ở `90°` (`87.00%`), còn `multi_bin` cắt hậu kỳ vẫn vướng 2 part qua vạch `2440 mm` (cần **Phase 2**). |
| **`case4_thick_plate_gussets`** *(30 bản mã dày & thanh giằng chéo)* | Width: `1762.95 mm` (`±15.03`)<br>True Net Util: **`79.82%`**<br>Eff Sheets: `0.723` | Width: `1757.41 mm` (`±14.26`)<br>True Net Util: **`80.08%`**<br>Eff Sheets: `0.720` | Width: **`1642.45 mm`** (`±10.58`)<br>True Net Util: **`85.68%`** *(Best: `86.40%`)*<br>Eff Sheets: **`0.673`** | **Tiết kiệm `-120.50 mm` (`-6.84%` phôi thép tấm dày)**<br>**`+5.86%` hiệu suất ròng** |

### 8.2. Các Phát Hiện Kỹ Thuật Đã Xác Nhận Qua Log Thực Thi
1. **Tốc độ xử lý va chạm (`evals/s`):** Tăng từ `433K – 618K evals/s` (`jagua-rs v0.6.4`) lên tới **`750K – 963K evals/s`** (`jagua-rs v2.0.0`).
2. **Khôi phục pha Compression:** Ở `v0`, log ghi nhận `new_timeout() IGNORED -> [CMPR] compressed +0.000%`. Sau khi sửa `NativeTerminator`, pha Compression chạy đủ ngân sách thời gian (VD: `[CMPR] finished, compressed from 85.451% to 85.721% (+0.270%)`).
3. **Thư viện hình học cho Phase 3 có sẵn:** Cây phụ thuộc của `jagua-rs v2.0.0` đã tích hợp sẵn **`i_overlay v4.5.2`** và **`geo v0.33.1`**, cho phép triển khai *Phase 3 (Part-in-Hole inward offsetting)* mà không cần cài thêm crate bên ngoài.

---

## 9. Kết Quả Thực Nghiệm Phase 2 & Phase 3 (Đã Triển Khai & Kiểm Chứng — 2026-11-25)

Đã hoàn thành triển khai đồng bộ trên cả **Tauri Rust (`src-tauri`)**, **Web WASM (`wasm/`)**, **`@smart-cut/core`** và **React UI (`smart-cut-quote/src`)**:
- **Phase 2 — True Iterative Multi-Sheet Packing & Usable Remnant (`multi_bin.rs`, `mod.rs`, `Nesting.tsx`):**
  - Thay thế thuật toán cắt khúc hậu kỳ bằng vòng lặp `run_iterative_multi_sheet`: khóa các chi tiết nằm trọn trong khổ tấm `[0, max_sheet_width]`, gom toàn bộ chi tiết vắt ngang ranh giới hoặc tràn khổ để giải lại từ `x = 0` trên tấm kế tiếp → **triệt tiêu hoàn toàn lỗi rớt chi tiết ở vạch chia tấm (`0` boundary drops)**.
  - Xuất SVG độc lập cho từng tấm (`bin.svg_string`) kèm chuyển tab trực tiếp trên giao diện `Nesting.tsx`, tính chính xác `effective_sheets` và tô vùng xanh lá cho phôi dư tái sử dụng (`Usable Remnant >= 300 mm`).
- **Phase 3 — Two-Stage Recursive Part-in-Hole & Smart `"auto"` Rotation (`hole_nester.rs`, `json_compat.rs`, `svgHoleInjector.ts`):**
  - Tự động phân tích từng biên dạng ở chế độ `"auto"`: giữ góc xoay `[0°, 90°, 180°, 270°]` nếu $\ge 96\%$ chu vi là cạnh vuông góc (tối ưu cho tủ điện/bản mã chữ nhật), và tự động mở góc bước mịn `15°` cho chi tiết có cạnh vát/cung tròn.
  - Dùng `jagua_rs::entities::Container` với `ShapeModifyMode::Deflate` (`offset = 0.5 * part_spacing + lead_in_margin`, nhân `geo::Buffer` / `i_overlay`) để biến các lỗ khoét lớn của mặt bích/khung thành các mini-container an toàn va chạm, chạy lưới đa góc (24 góc × coordinate descent trên `CDEngine`) để lồng chi tiết con vào lỗ trước khi giải tấm chính, sau đó hợp thành phép biến đổi cứng $T_{\text{world}} = T_{\text{parent}} \circ T_{\text{local}}$ và vẽ phân lớp SVG (`parent -> hole -> child -> child-hole`).

Log đối chuẩn gốc được lưu tại: `debug_output/nesting-bench/after-phase2-3.json` (`time_limit = 3s`, `rotation_mode = auto`, `5 seeds = [42..46]`).

### 9.1. Bảng Đối Chiếu Toàn Diện: `Baseline v0` → `Phase 1` → `Phase 2 + 3` (Trung Vị 5 Seeds)

| Bộ dữ liệu (Fixture) | `Baseline v0` (`jagua-rs 0.6.4`, 90°) | `Phase 1 (Stepped 15°)` (`jagua-rs 2.0`) | `Phase 2 + 3 (Auto + Part-in-Hole + Multi-Sheet)` | Tổng Cải Thiện (`Phase 2+3` so với `Baseline v0`) |
| :--- | :--- | :--- | :--- | :--- |
| **`case1_mixed_angles`** *(51 chi tiết nghiêng/gusset/đĩa)* | Width: `914.35 mm`<br>True Net Util: **`70.42%`** | Width: `868.92 mm`<br>True Net Util: **`74.10%`** | Width: **`869.69 mm`** *(Best: `853.65 mm`)*<br>True Net Util: **`74.04%`** *(Best: `75.43%`)* | **Tiết kiệm `-44.67 mm` (`-4.88%` phôi)**, **`+3.62%` hiệu suất** hoàn toàn tự động (`auto` không cần chỉnh tay) |
| **`case2_flanges_with_holes`** *(24 mặt bích có lỗ lớn + gân nhỏ)* | Width: `1346.16 mm`<br>True Net Util: **`53.25%`**<br>Eff Sheets: `0.552` | Width: `1284.43 mm`<br>True Net Util: **`55.81%`**<br>Eff Sheets: `0.526` | Width: **`1185.86 mm`** *(Best: `1181.40 mm`)*<br>True Net Util: **`60.45%`** *(Best: `60.68%`)*<br>Eff Sheets: **`0.486`** | **Đột phá `-160.31 mm` (`-11.91%` chiều dài phôi)**<br>**`+7.20%` hiệu suất ròng** *(riêng Part-in-Hole tiết kiệm thêm `-98.57 mm` / `-7.67%` so với Phase 1)* |
| **`case3_multi_sheet_enclosure`** *(26 cánh tủ điện trên khổ `2440×1220`)* | `2` tấm + **Rớt `2` part/lần** (`10` part lỗi / 5 seeds do vắt qua mép `2440 mm`!) | `2` tấm + **Rớt `2` part/lần** (`10` part lỗi / 5 seeds ở mép tấm!) | **`2` tấm vật lý (`26/26` đặt trọn vẹn)**<br>**Unplaced: `0` / 5 seeds**<br>Median Time: **`2.29s`** | **Xóa sổ 100% lỗi rớt chi tiết ở biên tấm (`10 -> 0`)**; xếp gọn toàn bộ 26 cánh tủ vào đúng **2 tấm `2440×1220 mm`** mà không tràn sang tấm thứ 3 |
| **`case4_thick_plate_gussets`** *(30 bản mã dày & thanh giằng chéo)* | Width: `1762.95 mm`<br>True Net Util: **`79.82%`**<br>Eff Sheets: `0.723` | Width: `1642.45 mm`<br>True Net Util: **`85.68%`** *(Best: `86.40%`)*<br>Eff Sheets: `0.673` | Width: **`1645.28 mm`** *(Best: **`1619.78 mm`**)*<br>True Net Util: **`85.53%`** *(Best: **`86.88%`**)*<br>Eff Sheets: **`0.674`** | **Tiết kiệm `-117.68 mm` (`-6.68%` phôi thép dày)**, đạt đỉnh đơn lẻ **`86.88%` (`-143.18 mm` / `-8.12%`)** nhờ `auto` khóa `90°` cho bản mã vuông và mở `15°` cho thanh chéo |

### 9.2. Trạng Thái Kiểm Thử Tự Động (Verification Gate)
- **Rust Core (`cargo test --release --lib nesting_engine`):** `8/8 passed` (bao gồm kiểm chứng không va chạm của `hole_nester` và `0` boundary drops của `iterative_multi_sheet`).
- **WebAssembly (`wasm` crate `cargo check`):** `0 errors` (`jagua-rs = 2.0.0`, `sparrow v0.3.0`, đồng bộ `auto` rotation + Part-in-Hole).
- **TypeScript & Frontend Tests (`npx tsc --noEmit` + `npx vitest run`):** `0 TS errors`, `3/3 test suites (6/6 tests) passed`.

---

## 10. Kết Quả Thực Nghiệm Phase 4 & Tổng Kết Toàn Lộ Trình (Phase 0 → Phase 4 — 2026-11-25)

Đã hoàn thành triển khai mảnh ghép cuối cùng **Phase 4 — Hybrid Multi-Heuristic Rectilinear / Co-Edge Packer & Collision-Free Pairwise Polygon Clustering**:
- **Ghép cặp đối xứng & lồng hốc lõm (`pair_cluster.rs`):**
  - Tự động phân tích `rectangularity`, tỷ lệ chu vi trực giao (`ortho_area_ratio`) và độ đặc bao lồi (`hull_fill`).
  - Sử dụng `jagua-rs v2.0` `CDEngine` kết hợp tìm kiếm nhị phân theo tia (36 hướng) và tinh chỉnh tọa độ (*coordinate descent* tối ưu diện tích hộp bao cho chi tiết trực giao như chữ L, và tối ưu diện tích bao lồi 2D *Monotone-Chain Convex Hull* cho chi tiết vát/tam giác, tuyệt đối không lật gương `reflected = false`).
  - Kết quả thực tế: 2 ke chữ L `320×240 mm` (`49.5%` mật độ hộp bao) tự động khóa vào nhau tạo thành cụm chữ nhật `406×240 mm` (**`78.0%` mật độ hộp bao**); 2 bản mã tam giác khóa cạnh huyền đạt **`>= 96%` độ đặc bao lồi**.
- **Bộ xếp lưới chữ nhật đa chiến lược & Cạnh chung Co-Edge (`rect_packer.rs`):**
  - Chạy 5 luật MaxRects (`BestShortSideFit`, `BestAreaFit`, `BestLongSideFit`, `BottomLeft`, và `ContactPoint` tối đa hóa chu vi tiếp xúc cạnh chung *Common-Line*) × 17 chiến lược thứ tự (bao gồm *Round-Robin Interleaved* đan xen nhóm lớn–nhỏ để tránh hiện tượng tấm đầu bị nghẽn bởi các vách lớn đồng kích thước).
  - Nén nhị phân chiều rộng từng tấm + sắp xếp tấm có `width_used` nhỏ nhất về cuối để **tối đa hóa Tôn dư tái sử dụng (`Usable Remnant >= 300 mm`)** theo chuẩn phân cấp `BinPackingWithLeftovers`.
  - Đo chính xác tổng chiều dài đường cắt thẳng song song kế cận (`shared_cut_length_mm`) để báo cáo mét cắt chung *Co-Edge* trên giao diện `Nesting.tsx`.
- **Cơ chế định tuyến danh mục không thoái lui (*No-Regression Portfolio Router* — `mod.rs` & `wasm/src/nesting.rs`):**
  - Tự động chuyển các lô trực giao / đã ghép cặp (`ortho_area_ratio >= 0.85`, `effective_bbox_fill >= 0.85`) sang `rect_packer` (giải xong trong `~0.09s`), đồng thời có đối chiếu cạnh tranh với `sparrow` cho các lô lai để đảm bảo chất lượng không bao giờ thấp hơn `sparrow`.

Log đối chuẩn gốc được lưu tại: `debug_output/nesting-bench/after-phase4.json` (`time_limit = 3s`, `rotation_mode = auto`, `5 seeds = [42..46]`).

### 10.1. Bảng Tổng Kết Tiến Hóa Hiệu Năng Từ `Baseline v0` → `Phase 4` (Trung Vị 5 Seeds)

| Bộ dữ liệu (Fixture) | `Baseline v0` (`jagua-rs 0.6.4`) | `Phase 1` (`jagua-rs 2.0` + `15°`) | `Phase 2 + 3` (`Part-in-Hole` + `Multi-Sheet`) | `Phase 4 (Full Commercial Engine)` (`Hybrid Rect` + `Pre-Pairing` + `Co-Edge`) | Tổng Đột Phá (`Phase 4` so với `Baseline v0`) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`case1_mixed_angles`** *(51 part nghiêng/gusset/đĩa)* | Width: `914.35 mm`<br>Net Util: **`70.42%`**<br>Time: `3.27s` | Width: `868.92 mm`<br>Net Util: **`74.10%`** | Width: `869.69 mm`<br>Net Util: **`74.04%`** | Width: **`859.26 mm`** *(Best: `854.02 mm`)*<br>Net Util: **`74.94%`** *(Best: `75.40%`)*<br>Solver: `sparrow` (`auto`) | **Tiết kiệm `-55.10 mm` (`-6.03%` phôi)**<br>**`+4.52%` hiệu suất ròng** |
| **`case2_flanges_with_holes`** *(24 mặt bích lỗ lớn + gân)* | Width: `1346.16 mm`<br>Net Util: **`53.25%`**<br>Eff Sheets: `0.552` | Width: `1284.43 mm`<br>Net Util: **`55.81%`**<br>Eff Sheets: `0.526` | Width: `1185.86 mm`<br>Net Util: **`60.45%`**<br>Eff Sheets: `0.486` | Width: **`1188.14 mm`** *(Best: **`1180.89 mm`**)*<br>Net Util: **`60.34%`** *(Best: **`60.71%`**)*<br>Co-Edge: **`0.94 m`** | **Tiết kiệm `-158.03 mm` (`-11.74%` phôi)**<br>**`+7.09%` hiệu suất ròng** nhờ *Part-in-Hole* |
| **`case3_multi_sheet_enclosure`** *(26 cánh tủ + ke chữ L trên khổ `2440×1220`)* | `2` tấm + **Rớt `2` part/lần** (`10` lỗi/5 seeds)<br>Time: `3.06s` | `2` tấm + **Rớt `2` part/lần** (`10` lỗi/5 seeds)<br>Time: `3.07s` | `2` tấm (`0` rớt)<br>Width: `4779.82 mm`<br>Net Util: `82.73%`<br>Eff Sheets: `2.000`<br>Time: `2.29s` | **`2` tấm (`0` rớt, `±0.00 mm`)**<br>Width: **`4564.00 mm`** *(Remnant: **`316 mm`**)*<br>Net Util: **`86.64%`**<br>Eff Sheets: **`1.870`**<br>Paired: **`12` ke chữ L** · Co-Edge: **`13.64 m`**<br>Time: **`0.090s` (`25.5×` nhanh hơn!)** | **Xóa 100% lỗi rớt biên (`10 -> 0`)**, giảm thêm **`-215.82 mm`** so với Phase 2+3, mở khóa **tôn dư `316×1220 mm` (`EffSheets: 1.870`)**, **`13.64 m` đường cắt chung** trong **`90 ms`**! |
| **`case4_thick_plate_gussets`** *(30 bản mã dày & thanh chéo)* | Width: `1762.95 mm`<br>Net Util: **`79.82%`**<br>Eff Sheets: `0.723` | Width: `1642.45 mm`<br>Net Util: **`85.68%`**<br>Eff Sheets: `0.673` | Width: `1645.28 mm`<br>Net Util: **`85.53%`**<br>Eff Sheets: `0.674` | Width: **`1645.28 mm`** *(Best: **`1619.82 mm`**)*<br>Net Util: **`85.53%`** *(Best: **`86.88%`**)*<br>Co-Edge: **`1.21 m`** | **Tiết kiệm `-117.68 mm` (`-6.68%` phôi tấm dày)**, đạt đỉnh **`86.88%`**, phát hiện `1.21 m` cạnh thẳng song song |

### 10.2. Trạng Thái Cổng Kiểm Chứng Toàn Hệ Thống (Final Verification Gate)
- **Rust Engine Unit Tests (`cargo test --release --lib nesting_engine`):** **`12/12 passed`** (`pair_cluster` L-bracket & triangle interlocking, `rect_packer` multi-sheet remnant & co-edge, `hole_nester` collision-free, `iterative_multi_sheet` 0 boundary drops, `terminator` phase renewal).
- **WebAssembly (`wasm` crate `cargo check`):** **`0 errors`** (đồng bộ `jagua-rs = 2.0.0`, `Part-in-Hole`, và `try_wasm_pure_rect_fast_path`).
- **TypeScript & Vitest (`npx tsc --noEmit` + `npx vitest run`):** **`0 TS errors`**, **`3/3 test files (7/7 tests) passed`**.

---

## 11. Phase 5: Sắp Xếp Trên Khổ Tôn Lộn Xộn & Ưu Tiên Vét Đề-Xê (`Assorted Multi-Size Sheets & 1-Click Remnant Loop`)

### 11.1. Kiến Trúc Engine (Phase 5A — `src-tauri` & `wasm`)
- **`multi_bin.rs`:** Bổ sung `SheetSpec { id, label, width, height, quantity: Option<usize>, is_remnant }`, mở rộng `MultiBinConfig` (`sheets`, `allow_standard_fallback`), `BinResult` (`sheet_id`, `sheet_label`, `is_remnant`, `usable_remnant_width`) và `MultiBinResult` (`usable_remnant_height`, `remnant_sheets_used`, `remnant_area_mm2`, `standard_area_mm2`). `finalize_multi_bin_metrics` tính tổng hiệu suất theo trọng số diện tích thực cho các khổ tôn khác nhau.
- **`json_compat.rs`:** Bổ sung `rebuild_json_v2_with_demands_and_height` cho phép `sparrow` giải các tấm có chiều cao khác nhau (`920 mm`, `1220 mm`, `1500 mm`, ...) kèm lọc tiền khả thi theo kích thước biên dạng từng chi tiết.
- **`assorted_sheets.rs`:** Bộ điều phối 2 tầng chọn phôi:
  - Tự chuẩn hóa `width >= height` (nhập chiều nào trước cũng hợp lệ).
  - **Tầng 1 (Remnant-First):** Ưu tiên vét tấm đề-xê (`is_remnant = true`) khi hiệu suất `>= 40%` hoặc khi tấm đề-xê xếp gọn hết phần còn lại.
  - **Tầng 2 (Best-Fit Mixed Stock):** So sánh mọi kích thước phôi lẻ hiện có + khổ chuẩn tự bù (`allow_standard_fallback`), ưu tiên phương án ít hao phôi nhất (ví dụ tự chọn `1500×3000` thay vì `1220×2440` cho chi tiết rộng `730 mm` giúp tăng hiệu suất từ ~54% lên >90%).
  - Hỗ trợ kiểm tra sức chứa thực (`allow_standard_fallback = false`): dừng sạch khi hết phôi và trả danh sách `unplaced_item_ids` + `status = "partial"`.
  - Hỗ trợ song song cả nhánh siêu nhanh `MaxRects` (`< 5 ms`/tấm) lẫn nhánh `sparrow` tự do có gắn `Part-in-Hole`, xuất SVG từng tấm có viền cam `[Remnant]` và vùng xanh tôn dư tái sử dụng `>= 300 mm`.

### 11.2. Vòng Khép Kín Đề-Xê & UI 3 Tầng Progressive Disclosure (Phase 5B)
- **SQLite `material_remnants` (`packages/core/src/database/remnantRepository.ts`):** Tự khởi tạo bảng an toàn trên DB sẵn có, chuẩn hóa `width >= height`, gộp số lượng tự động nếu trùng vật liệu & kích thước, lọc theo `(material_group, material_grade, material_thickness)`.
- **UI 3 Tầng (`AssortedSheetsPanel.tsx` + `Nesting.tsx`):**
  - *Tầng 1 (Mặc định gọn):* Giữ nguyên preset khổ chuẩn + nút gạt `Dùng phôi lẻ / Đề-xê` + dải nhắc nhẹ `Kho có N tấm đề-xê cùng loại` kèm nút `Nạp nhanh`.
  - *Tầng 2 (Mở rộng tại chỗ):* Bảng mini nhập `Dài × Rộng`, `SL`, chip bấm đổi `Đề-xê (ưu tiên)` / `Tồn lẻ`, nút `Thêm tấm lẻ`, `Nạp đề-xê đã lưu (N)` và nút gạt `Tự bù khổ chuẩn (∞) nếu thiếu phôi`.
  - *Tầng 3 (Kết quả + Báo giá):* Tab chi tiết từng tấm (`Tấm 1 · Đề-xê 1220×920 (84%)`), nút 1-click `+ Lưu làm đề-xê` ngay cạnh chip `Tôn dư tái sử dụng`, cảnh báo thiếu phôi, và tách giá minh bạch trong mục `Ảnh hưởng giá` (`assortedSheetPricing.ts` — mặc định xưởng giữ biên lợi nhuận từ đề-xê, tùy chọn tích `Giảm giá phần đề-xê cho khách`).

### 11.3. Kết Quả Kiểm Chứng Phase 5
- **Rust (`cargo test --release --lib nesting_engine`):** **`16/16 passed`**, **`0 warnings`** (gồm 4 test mới: `remnant_first_burns_leftover_before_standard_sheet`, `best_fit_selects_1500mm_sheet_over_1220mm_for_730mm_panels`, `finite_stock_without_fallback_reports_partial_unplaced_items`, `irregular_polygon_assorted_sheets_with_part_in_hole`).
- **WASM (`cargo check`):** **`0 errors`**.
- **TypeScript (`npx tsc --noEmit`):** **`0 errors`**.
- **Vitest:** **`4/4` test suites mới (`13/13` tests) passed** (`AssortedSheetsPanel.test.tsx`, `remnantRepository.test.ts`, `assortedSheetPricing.test.ts`, `numericInputDraft.test.ts`).
- **Production Frontend Build (`npm run build:no-obfuscate`):** **`exit 0`**.
