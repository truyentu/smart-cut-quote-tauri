# Nghiên cứu Chuyên sâu: Thuật toán Double-Lattice / Periodic Packing & Common-Line Cutting cho SmartCut (`jagua-rs` v2.0 + `sparrow` v0.3)

**Ngày hoàn thành:** 2026-12-03  
**Mục tiêu kỹ thuật:** Nâng cấp lõi Nesting (cả Desktop Tauri và Web WASM) đạt hiệu suất ngang ngửa / vượt trội các phần mềm nesting thương mại (`CNC-NESTING`, `CypNest`) trên cả **đơn hàng hỗn hợp nhiều biên dạng** (Benchmark 1) lẫn **đơn hàng số lượng lớn chi tiết lõm sâu** (Benchmark 2), đồng thời đảm bảo tuyệt đối an toàn gia công cắt Laser CNC.

---

## 1. Hiện trạng Mã nguồn Nội bộ (Codebase Baseline Audit)

| Thành phần | Desktop (`src-tauri/src/nesting_engine/`) | Web WASM (`wasm/src/nesting.rs`) | Chênh lệch quan trọng |
| :--- | :--- | :--- | :--- |
| **Core Engine** | `sparrow` v0.3 + `jagua-rs` v2.0 (`n_workers = 4`) | `sparrow` v0.3 + `jagua-rs` v2.0 (`n_workers = 1`) | WASM chạy đơn luồng |
| **Part-in-Hole** | `hole_nester.rs` (2-stage) | `pre_nest_wasm_holes` (đã đồng bộ) | Đạt 24/24 lỗ ở Benchmark 1 |
| **Pairwise Clustering** | `pair_cluster.rs` (`26 KB`, dùng `jagua-rs` `CDEngine` ray-binary-search) | **Chưa tích hợp** (`paired_items_count: None`) | Frontend đã truyền `enable_pre_pairing: true` nhưng WASM chưa xử lý |
| **Hybrid Rectilinear** | `rect_packer.rs` (`57 KB`, 5 luật MaxRects + ContactPoint + `compute_shared_cut_length_mm`) | Bản rút gọn chỉ cho `>= 96%` hình chữ nhật thuần | WASM chưa tính `shared_cut_length_mm` |
| **Quasi-Orthogonal Check** | `json_compat.rs:92` (`ortho / tot >= 0.96`) | `wasm/src/nesting.rs:310` (`ortho / tot >= 0.96`) | Quá gắt → chi tiết chữ nhật vát/bo góc (`88.8%–93%`) bị đẩy sang xoay `15°` |
| **High-Multiplicity Concave Lattice** | **Chưa có** | **Chưa có** | Điểm mù gây tụt hiệu suất ở Benchmark 2 (`63%` vs `75.5%`) |

---

## 2. Tổng hợp Công trình Nghiên cứu Trọng yếu (Literature Synthesis)

### 2.1. Kiến trúc `jagua-rs` & `sparrow` — Điểm mạnh và Điểm mù cấu trúc
- **Tài liệu gốc:**
  - J. Gardeyn, G. Vanden Berghe, T. Wauters (2024/2025), *"Decoupling Geometry from Optimization in 2D Irregular Cutting and Packing Problems: an Open-Source Collision Detection Engine"* (`jagua-rs`).
  - J. Gardeyn et al. (2025), *"An open-source heuristic to reboot 2D nesting research"* (`sparrow`, `github.com/JeroenGar/sparrow`).
- **Cơ chế hoạt động:** `sparrow` phân rã bài toán 2D Irregular Strip Packing (2DISPP) thành chuỗi bài toán kiểm tra tính khả thi (feasibility subproblems): tạm thời cho phép chồng lấn (overlap), ép co chiều dài dải, rồi dùng Guided Local Search (GLS) + bộ tách va chạm (Separator) dịch chuyển cục bộ từng chi tiết thông qua `jagua-rs` `CDEngine`.
- **Điểm mạnh:** Rất mạnh trên đơn hàng đa dạng biên dạng (Job-Shop Mix) và hỗ trợ xoay liên tục / bước nhỏ không cần tính trước NFP bằng Boolean phức tạp.
- **Điểm mù trên High-Multiplicity Identical Concave Items:** Khi có $N = 250$ bản sao giống hệt nhau của một đa giác lõm sâu (chữ V, móc chữ C, chữ L) với $K = 24$ góc xoay, không gian trạng thái bùng nổ đối xứng ($K^N = 24^{250}$). Các bước di chuyển cục bộ đơn lẻ (single-item moves) không thể đồng thời xoay hàng chục chi tiết về cùng một góc liên tục tối ưu $\theta^*$ và khóa bước tịnh tiến đều $(\mathbf{v}_1, \mathbf{v}_2)$ → dẫn tới hiện tượng "khóa chéo hỗn loạn" (`38.5%` ở chế độ `15°`).

### 2.2. Double-Lattice & Periodic Packing cho Đa giác Lõm trên Khổ Tấm Hữu hạn
- **Tài liệu nền tảng:**
  1. **M. T. Costa, A. M. Gomes, J. F. Oliveira (2009)**, *"Heuristic approaches to large-scale periodic packing of irregular shapes on a rectangular sheet"*, *European Journal of Operational Research (EJOR)*, 192(1), 29–40.
  2. **W. Kuperberg & G. Kuperberg (1990)**, *"Double-lattice packings of convex bodies in the plane"*, *Discrete & Computational Geometry*, 5, 389–397.
  3. **D. M. Mount (1991)**, *"The densest double-lattice packing of a convex polygon"*, *DIMACS Series in Discrete Mathematics and Theoretical Computer Science* (chứng minh giải thuật tuyến tính $\mathcal{O}(n)$ cho đa giác lồi).
  4. **V. J. Milenkovic (2002)**, *"Densest Translational Lattice Packing of Non-Convex Polygons"*, *Computational Geometry* (mở rộng mạng tinh thể tịnh tiến sang đa giác lõm thông qua Self-NFP $P \ominus P$).
  5. **A. Elkeran (2013)**, *"A new approach for sheet nesting problem using guided cuckoo search and pairwise clustering"*, *EJOR*, 231(3), 757–769 & **J. A. Bennell & J. F. Oliveira (2008)**, *"The geometry of nesting problems: A tutorial"*, *EJOR*, 184(2), 397–415.

- **Bài học Toán học & Thuật toán rút ra trực tiếp từ nhóm paper này:**
  1. **Mạng đơn ($p1$) vs Mạng kép ($p2$ — Double-Lattice):**
     - Mạng đơn ($p1$): Mọi bản sao cùng xoay góc $\theta$, đặt tại lưới $\Lambda = \{i\mathbf{v}_1 + j\mathbf{v}_2 \mid i, j \in \mathbb{Z}\}$. Diện tích ô cơ sở là $|\mathbf{v}_1 \times \mathbf{v}_2|$.
     - Mạng kép ($p2$): Tạo cặp khóa ngược tâm (centrosymmetric pair) $Q(\theta) = P(\theta) \cup (P(\theta + 180^\circ) + \mathbf{d}^*)$ (tuyệt đối **không lật gương `reflected = false`** để bảo toàn chiều chấn/mặt xước kim loại tấm!), sau đó trải mạng $Q(\theta)$ theo $(\mathbf{v}_1, \mathbf{v}_2)$ — hoặc **Xếp dãy xương cá đảo chiều (Herringbone Alternating Rows)** nơi dãy chẵn xoay $\theta$, dãy lẻ xoay $\theta + 180^\circ$ và trượt pha $\Delta x$.
  2. **Tối ưu hiệu ứng biên trên khổ tôn hữu hạn $W \times H$ (Costa et al., 2009):**
     - Mạng nghiêng tối ưu trên mặt phẳng vô hạn thường lãng phí lớn ở 4 cạnh tấm tôn hữu hạn.
     - Giải pháp hiệu quả nhất cho tấm $W \times H$ là **Axis-Aligned Strip Lattice**: khóa vector $\mathbf{v}_1 = (p_x, 0)$ song song chiều dài tấm $W$ (hoặc $\mathbf{v}_1 = (0, p_y)$ song song chiều cao $H$), nhưng **thả tự do góc xoay nội tại $\theta \in [0, \pi)$ của chi tiết** và **thả tự do độ lệch pha giữa các dãy $\mathbf{v}_2 = (\Delta x, p_y)$**!
     - **Kiểm chứng ngay trên Benchmark 2 (`ruot_ga_coi_141`, chữ V nửa góc mở $\alpha \approx 17.32^\circ$):**
       - Tại $\theta = 0^\circ$: bề rộng dãy $= 230.0\text{ mm}$ → khổ `1510 mm` chỉ chứa $\lfloor 1510/232 \rfloor = 6$ dãy (`1392 mm`, dư chết `118 mm`).
       - Tại góc căn cạnh thẳng $\theta^* = \alpha \approx 17.32^\circ$: một nhánh chữ V nằm song song mép tôn → bề rộng dãy giảm còn $338.7 \cdot \sin(34.64^\circ) + 18.5 = 211.0\text{ mm}$ → khổ `1510 mm` chứa trọn **7 dãy** ($7 \times 214 \approx 1498\text{ mm}$), mỗi dãy chỉ cần $36$ chi tiết ($\approx 2850\text{–}2927\text{ mm} < 3000\text{ mm}$) → **1 tấm duy nhất (~75.5%)**!
  3. **Ưu thế triển khai trên `jagua-rs` v2.0 (Không cần viết lại NFP Boolean phức tạp):**
     - Trong các paper cổ điển, bước khó và dễ lỗi nhất là xây dựng Self-NFP đa giác lõm bằng phân rã lồi + hợp Boolean.
     - Nhưng SmartCut đã có sẵn **`jagua-rs` `CDEngine`** (đã chứng minh độ ổn định trong `pair_cluster.rs:312-395`) có khả năng trả lời truy vấn `detect_poly_collision` cho đa giác lõm bất kỳ kèm sẵn `effective_separation` trong vài micro-giây! Do đó ta có thể tính chính xác $\mathbf{v}_1$ và $\mathbf{v}_2$ bằng **tìm kiếm nhị phân 12 bước trên `CDEngine`** với độ chính xác $< 0.05\text{ mm}$ và không thêm bất kỳ thư viện phụ thuộc nặng nào vào WASM.

### 2.3. Cắt chung đường (Common-Line Cutting — CLC / Co-Edge) & Chuẩn An toàn Laser CNC / CypCut
- **Tài liệu gốc:**
  - R. Dewil, P. Vansteenwegen, D. Cattrysse (2014, 2015, 2016), *"A Review of Cutting Path Algorithms for Laser Cutters"*, *International Journal of Advanced Manufacturing Technology* (KU Leuven).
  - Tài liệu kỹ thuật chính thức FSCUT / CypCut về *Co-edge Cutting*, *Kerf Compensation*, *Cooling Point*, và *FlyCut Micro-Joint*.
- **Các quy tắc bắt buộc về An toàn Gia công & Xuất DXF chuẩn CypCut:**
  1. **Khe hở danh nghĩa `0.0 mm` và thứ tự Bù mạch cắt (Kerf Compensation) trên CypCut:**
     - Trên CypCut, quy trình chuẩn của thợ vận hành là: **Nạp DXF các chi tiết chạm sát nhau (`gap = 0.0 mm`) → Khai báo Kerf Width theo độ dày tôn → Bật Kerf Compensation trước → Bấm `Co-edge` (Cắt chung đường)** để CypCut tự gộp cặp đường đã bù kerf thành 1 đường cắt duy nhất chạy chính giữa ranh giới.
     - **Cảnh báo quan trọng khi xuất DXF:** Không nên tùy tiện cắt vỡ (explode) biên dạng kín thành các đoạn thẳng hở để khử trùng lặp trừ khi có tùy chọn xuất G-code/toolpath riêng, vì biên dạng hở sẽ làm hỏng tính năng nhận diện biên ngoài/lỗ trong, bù kerf tự động và tạo đường mồi (lead-in/out) của CypCut. Thay vào đó, xuất DXF giữ **biên dạng kín chạm chính xác `0.00 mm`** (kèm layer/nhóm nhận diện Co-Edge) hoặc tùy chọn riêng cho máy cắt hỗ trợ đường đơn.
  2. **Ràng buộc Nhiệt & Va chạm đầu cắt (Industrial Safety Guardrails):**
     - **Biến dạng nhiệt (Thermal Distortion):** Cắt chung đường liên tục qua lưới lớn làm tích nhiệt mạnh → phải cảnh báo giới hạn độ dày khuyến nghị (tốt nhất cho tôn thép/inox `1.0–8.0 mm`; cảnh báo biến dạng trên tôn quá mỏng `< 0.8 mm` hoặc cắt Oxy tôn dày `> 10–12 mm` do độ côn tia và nhiệt tích tụ).
     - **Nguy cơ lật phôi gãy bép cắt (Tip-Up Collision):** Khi cắt chung đường, phôi mất khung xương giữ → **bắt buộc dùng điểm giữ tôn (Micro-Joint / Bridge)** trên máy cắt và **luôn cắt toàn bộ lỗ trong trước khi cắt đường chung ngoài** (precedence constraint, Dewil et al. 2016).
     - **Chỉ bật dạng Opt-In (Mặc định TẮT):** Không bao giờ tự động ép `spacing = 0 mm` ngầm làm mất khoảng cách an toàn khi người dùng chưa chủ động bật chế độ `Cắt chung đường (Co-Edge)`.

---

## 3. Thiết kế Kiến trúc Đề xuất (Unified Core cho Desktop & Web WASM)

### Kiến trúc Tổng thể: Tránh phân mảnh Desktop vs WASM
Hiện nay `src-tauri/src/nesting_engine/` và `wasm/src/nesting.rs` đang viết lặp lại logic. Khuyến nghị tách (hoặc đồng bộ chặt) pipeline 4 tầng theo nguyên tắc **Monotonic Best-of-Solvers** (so sánh bằng `is_better_nesting_output` — đảm bảo không bao giờ làm xấu hơn kết quả cũ):

```
Input DXF Polygons + Material/Spacing/RotationMode + Opt-In CoEdgeFlag
   │
   ▼
[Tầng 1: Smart Geometry Classifier & Quasi-Orthogonal Auto-Rotation]
   • Thay ngưỡng 0.96 cứng bằng:
     is_quasi_orthogonal(pts) = (ortho_perimeter_ratio >= 0.78 && rectangularity >= 0.78)
   • Vẫn giữ strict_rect (>= 0.96) cho fast-path hình chữ nhật thuần.
   │
   ▼
[Tầng 2: Two-Stage Part-in-Hole Pre-Nester]  (Đã có, đạt 24/24 lỗ)
   │
   ▼
[Tầng 3: Specialized Fast Solvers (Chạy trong < 150ms trên WASM đơn luồng)]
   ├── Nhánh 3A: Pairwise Clustering + Hybrid Rectilinear / Co-Edge Packer
   │     • Port `pair_cluster.rs` & `rect_packer.rs` (5 luật MaxRects + ContactPoint) sang WASM.
   │     • Nếu bật Opt-In `Co-Edge`: dùng spacing=0.0mm nội bộ giữa các khối chữ nhật thẳng đồng trục
   │       (giữ nguyên `part_spacing` cho chi tiết cong/lõm & viền ngoài), tính `shared_cut_length_mm`.
   │
   └── Nhánh 3B: Concave Periodic Single/Double-Lattice Strip Packer (`lattice_packer.rs` — MỚI)
         • Kích hoạt khi có mã chi tiết lõm (`rectangularity < 0.75 || hull_fill < 0.85`)
           với `demand >= 10` (đặc biệt tối ưu mạnh khi chiếm >= 50% tổng diện tích lô hoặc 1 mã chi tiết).
         • Sinh tập góc ứng viên Θ_cand:
             1) Góc chuẩn phù hợp `rotation_mode` (0°, 90°, 180°, 270°)
             2) **Dominant Edge-Alignment Angles**: top-6 cạnh dài nhất của đa giác & Convex Hull
                → θ_k = -atan2(dy, dx) và θ_k + 90° (tự động bắt trúng 17.32° của chữ V!)
             3) Quét đều bước 5° trên [0°, 180°) + tinh chỉnh ±2° (bước 0.5°) quanh top-3 góc tốt nhất.
         • Với mỗi θ ∈ Θ_cand (thử cả trục X-strip lẫn Y-strip):
             - Mẫu A (Single-Lattice p1): Tìm bước tịnh tiến trong dãy v1=(px, 0) bằng binary search 12 bước
               trên `jagua-rs` `CDEngine`, sau đó quét 12 pha trượt Δx ∈ [0, px) tìm bước dãy py nhỏ nhất
               tránh va chạm với mẫu 3 bản sao liên tiếp của dãy 0.
             - Mẫu B (Herringbone Alternating-Row p2): Dãy chẵn góc θ, dãy lẻ góc θ+180° (reflected=false),
               tìm (Δx*, py*) nhỏ nhất.
             - Mẫu C (Interlocked Pair Lattice p2): Khóa cặp 2 chi tiết (θ, θ+180°) bằng `find_best_interlocked_pair`
               rồi trải lưới (v1, v2).
         • Chấm điểm trực tiếp trên **khổ tấm hữu hạn thực tế** `(usable_w, usable_h)`:
             - Số tấm tiêu thụ `total_sheets` (ưu tiên số 1)
             - Chiều dài sử dụng `strip_width` / diện tích bao thực (ưu tiên số 2)
         • Kiểm định va chạm toàn cục cuối cùng trên `jagua-rs` `Layout` (zero-overlap guarantee!).
   │
   ▼
[Tầng 4: Sparrow General True-Shape Metaheuristic + Best-of Comparator]
   • Nếu Nhánh 3B xếp gọn toàn bộ đơn hàng vượt ngưỡng hoặc đạt 1 tấm mật độ cao → chọn ngay hoặc
     chạy `sparrow` cho phần còn lại (với đơn hàng hỗn hợp) / so sánh chọn nghiệm tốt nhất bằng
     `is_better_nesting_output`.
```

---

## 4. Phân tích Đánh đổi & Hiệu năng trên WASM Đơn luồng

| Tiêu chí | `lattice_packer.rs` (Đề xuất) | `sparrow` đơn thuần |
| :--- | :--- | :--- |
| **Số phép kiểm tra va chạm (`CDEngine`)** | `~45 góc × (12 + 12×10) ≈ 6,000` truy vấn đa giác đơn | Hàng trăm nghìn truy vấn trên toàn bộ 250 đa giác |
| **Thời gian chạy dự kiến trên WASM (1 thread)** | **`30–120 ms`** (gần như tức thời) | `15,000–60,000 ms` |
| **Benchmark 2 (250 chữ V `357.19×229.98`)** | Dự kiến **1 tấm (`~2850–2930 × 1498 mm`, ~75%–76%)** | 2 tấm (`3480 × 1510 mm`, `63.0%` tốt nhất) |
| **Benchmark 1 (310 CT hỗn hợp, 13 loại)** | `~86%` (Auto, khe `2mm`) / `~89–90%` (nếu bật Co-Edge `0mm`) | `82.1%` (Auto 15s) / `85.8%` (Vuông 90° 60s) |
| **Rủi ro hồi quy (Regression Risk)** | **Bằng 0** (luôn kiểm chứng collision bằng `jagua-rs` & so sánh `is_better_nesting_output`) | — |
| **Kích thước file `.wasm` tăng thêm** | Rất nhỏ (`~15–25 KB` sau `opt-level = "z"`, dùng lại 100% `jagua-rs`) | — |

---

## 5. Lộ trình Triển khai Đề xuất (3 Giai đoạn Độc lập)

1. **Giai đoạn 1 — Quick Win & Đồng bộ Desktop/WASM (Rủi ro thấp, hiệu quả ngay trên Benchmark 1):**
   - Nâng cấp `is_orthogonal` → `is_quasi_orthogonal` ở cả `wasm/src/nesting.rs` và `src-tauri/src/nesting_engine/json_compat.rs`.
   - Đưa `pair_cluster` + `rect_packer` đầy đủ vào WASM (tốt nhất qua shared crate hoặc module dùng chung).
2. **Giai đoạn 2 — Concave Periodic Single/Double-Lattice Packer (Đột phá Benchmark 2 & mọi chi tiết lõm hàng loạt):**
   - Xây dựng `lattice_packer.rs` (Single-Lattice $p1$, Herringbone Alternating Rows $p2$, Pair-Lattice $p2$, hỗ trợ Dominant Edge-Alignment + Continuous Sweep + Finite-Sheet Scoring) chạy trên `jagua-rs` `CDEngine`.
   - Kiểm chứng bằng unit test trên cả **Benchmark 2 (`ruot_ga_coi_141`, 250 pcs)**, chữ L, móc chữ C, tam giác vuông và biên dạng bất đối xứng (đảm bảo `0` overlap và `reflected == false`).
3. **Giai đoạn 3 — Opt-In Common-Line Cutting (`Cắt chung đường`) chuẩn CypCut:**
   - Thêm công tắc tùy chọn `Cắt chung đường (Co-Edge)` (mặc định TẮT, kèm cảnh báo an toàn micro-joint & độ dày tôn).
   - Cho phép `0.0 mm` spacing có chọn lọc trên cạnh thẳng chữ nhật đồng trục, hiển thị số mét đường cắt chung tiết kiệm được (`shared_cut_length_mm`), và đảm bảo file DXF xuất ra tương thích đúng quy trình `Kerf Compensation → Co-Edge` trên CypCut.

---

## 6. Nguồn Tham khảo Chính (Authoritative References)
1. **Gardeyn, J., Vanden Berghe, G., & Wauters, T. (2024/2025).** *Decoupling Geometry from Optimization in 2D Irregular Cutting and Packing Problems: an Open-Source Collision Detection Engine* (`jagua-rs`) & *An open-source heuristic to reboot 2D nesting research* (`sparrow`, KU Leuven / GitHub `JeroenGar/sparrow`).
2. **Costa, M. T., Gomes, A. M., & Oliveira, J. F. (2009).** *Heuristic approaches to large-scale periodic packing of irregular shapes on a rectangular sheet.* European Journal of Operational Research, 192(1), 29–40.
3. **Milenkovic, V. J. (2002).** *Densest Translational Lattice Packing of Non-Convex Polygons.* Computational Geometry.
4. **Mount, D. M. (1991).** *The densest double-lattice packing of a convex polygon.* DIMACS Series in Discrete Mathematics and Theoretical Computer Science (kế thừa Kuperberg & Kuperberg, 1990).
5. **Elkeran, A. (2013).** *A new approach for sheet nesting problem using guided cuckoo search and pairwise clustering.* European Journal of Operational Research, 231(3), 757–769.
6. **Bennell, J. A., & Oliveira, J. F. (2008).** *The geometry of nesting problems: A tutorial.* European Journal of Operational Research, 184(2), 397–415.
7. **Dewil, R., Vansteenwegen, P., & Cattrysse, D. (2014, 2015, 2016).** *A Review of Cutting Path Algorithms for Laser Cutters.* International Journal of Advanced Manufacturing Technology (KU Leuven).
8. **FSCUT / CypCut Official Documentation.** *Co-Edge Cutting, Kerf Compensation Order, Cooling Points & FlyCut Micro-Joint Guidelines.*
