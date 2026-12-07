# Đặc tả Thiết kế: Tinh chỉnh Thủ công Đường viền & Kích thước trên Ảnh gốc (Interactive CAD Overlay Refinement)

- **Ngày tạo:** 2026-11-25
- **Phạm vi dự án:** `smart-cut-quote-tauri/smart-cut-quote/src/features/photo-to-cad/`
- **Trạng thái:** Chờ người dùng duyệt Spec để lập kế hoạch triển khai (`writing-plans`)

---

## 1. Mục tiêu & Bài toán Thực tế

Sau bước dò biên tự động bằng **HALCON v3 + FreeCAD `PlaneGCS`**, ở một số ảnh chụp xưởng có mép vát (chamfer/bevel đáy như `001.jpg`), rỉ sét ăn khuyết hoặc lỗ nhỏ bị mờ bóng tối, người dùng nhìn bằng mắt thường trên ảnh phóng to (`200%–600%`) thấy rõ vị trí mép thép thật nhưng trước đây chưa thể kéo chỉnh đường viền xanh ngay trên nền ảnh gốc (nếu sang MiniCAD `/cad` thì lại không còn lớp ảnh chụp bên dưới để căn theo mép vật lý).

Tính năng này bổ sung lớp **Tinh chỉnh Thủ công Tương tác (Interactive Overlay Refinement)** ngay sau bước Auto với hai kênh song song:
1. **Trực quan trên ảnh (`60 FPS`):** Kéo các điểm neo (`Grips`) của Cạnh thẳng, Cung bo góc `R`, Đỉnh góc, Tâm/Vành Lỗ & Rãnh `Slot` trực tiếp trên ảnh gốc — giữ nguyên góc vuông `90°` và tiếp tuyến mượt `G1`, kèm **Hút mép từ tính (`Magnetic Sub-Pixel Edge Snap`)**, **Thêm lỗ tròn mới / Xóa lỗ nhận nhầm**, và **Hoàn tác `Ctrl+Z` / Khôi phục Auto**.
2. **Tham số chính xác ở cột phải (`Parametric Override`):** Gõ chốt số đo độc lập cho `Rộng (W)`, `Cao (H)`, bán kính góc bo `R`, đường kính lỗ `Ø`, và kích thước rãnh `Dài (L) × Rộng (W)` (hỗ trợ đồng bộ theo nhóm lỗ `G1`/`S1`).

---

## 2. Kiến trúc Module (`src/features/photo-to-cad/interactive/`)

```text
smart-cut-quote/src/features/photo-to-cad/
├── interactive/
│   ├── cadGeometryEdit.ts        # Giải tích tịnh tiến cạnh song song + G1 fillet re-trim + co giãn W/H theo datum + tính lại Area/Perimeter
│   ├── magneticEdgeSnap.ts       # Dò đỉnh tương phản sub-pixel Di Zenzo Lab dọc pháp tuyến (±8 px, < 0.2 ms)
│   └── interactiveGrips.ts       # Sinh danh sách Grip handles, hit-testing và biến đổi chuột -> cập nhật CadPrimitive[]
└── components/
    ├── PhotoOverlayCanvas.tsx    # Thanh công cụ Sửa viền / Hút mép / + Thêm lỗ / Xóa / Undo / Reset + Vẽ & kéo Grips 60 FPS
    └── PhotoToCadModal.tsx       # Quản lý lịch sử Undo/Redo theo từng ảnh + Ô nhập độc lập W, H, Góc bo R, Slot L×W & Đồng bộ nhóm
```

---

## 3. Cơ chế Hình học & Giữ Ràng buộc Cơ khí (`cadGeometryEdit.ts`)

### 3.1. Biểu diễn Đỉnh Ảo & Cắt nối Tiếp tuyến G1 cho Biên ngoài (`POLYLINE` có `bulge`)
Để kéo cạnh thẳng mà không bao giờ làm méo góc vuông hay gãy cung bo góc `R`:
1. Phân tích `PolylinePrimitive` khép kín thành chuỗi **Đường thẳng cơ sở `L_0..L_{m-1}`** giao nhau tại các **Đỉnh góc ảo `C_k`**, kèm bán kính góc bo `R_k >= 0` tại mỗi góc (`R_k = 0` với góc nhọn, `R_k > 0` với đoạn `|bulge| > 1e-4`).
2. **Khi kéo Điểm giữa Cạnh thẳng `L_i` (`Edge Offset Grip`) theo pháp tuyến `(nx, ny)` một đoạn `Δd`:**
   - Tịnh tiến đường thẳng `L_i` song song một đoạn `Δd` (giữ nguyên 100% góc nghiêng của `L_i`, nên góc `90°` với hai cạnh kề `L_{i-1}`, `L_{i+1}` được bảo toàn tuyệt đối kể cả khi phôi nằm nghiêng `-3.2°` trên sàn).
   - Tính lại hai đỉnh góc ảo mới `C_{i-1}' = L_{i-1} ∩ L_i'` và `C_i' = L_i' ∩ L_{i+1}`.
   - Với mọi góc có `R_k > 0`, tự động tính lại khoảng lùi tiếp tuyến `t = R_k * tan(α_k / 2)` (với `α_k` là góc ngoặt giữa hai đường thẳng), đặt lại 2 điểm tiếp xúc `T_in`, `T_out` và hệ số `bulge = ±tan(α_k / 4)` chính xác tuyệt đối. Giới hạn an toàn `Δd` để chiều dài đoạn thẳng còn lại luôn `>= 1.0 mm`.
3. **Khi kéo Điểm giữa Cung bo `R_k` (`Fillet Radius Grip`):**
   - Từ khoảng cách con trỏ tới đỉnh góc ảo `C_k` dọc theo tia phân giác trong, suy ra trực tiếp `R_new = d_cursor / (1 / cos(α_k / 2) - 1)`.
   - Nếu người dùng kéo sát về đỉnh góc (`R_new < 0.5 mm`), tự động thu cung bo về góc nhọn (`R_new = 0`, gộp 2 đỉnh tiếp điểm thành 1 đỉnh `C_k`). Ngược lại, tự động kẹp trần `R_max` để không chồng lấn sang góc kế bên.
4. **Khi kéo Đỉnh góc nhọn (`Corner Vertex Grip`):**
   - Cho phép di chuyển trực tiếp tọa độ `(x, y)` của đỉnh đó để phục vụ các phôi vát cạnh chéo / đa giác bất kỳ, đồng thời tự động cập nhật lại tiếp tuyến nếu đầu kia của cạnh liền kề có cung bo `R`.

### 3.2. Kéo Vòng tròn (`CIRCLE`) & Rãnh dài (`SLOT`)
- **`CIRCLE` (cả biên ngoài tròn như `002.jpg` và các lỗ trong):**
  - **Grip Tâm (`+`):** dời `(cx, cy)` (hút nhẹ vào trục đối xứng `SYM` nếu kéo sát `< 4 px` màn hình).
  - **4 Grip Vành (`0°, 90°, 180°, 270°` theo trục phôi):** cập nhật `r = max(0.5, hypot(cursor - center))`.
- **`SLOT` (như 2 rãnh trên `004.jpg`):**
  - **Grip Tâm (`+`):** dời `center`.
  - **2 Grip Đầu mút bán nguyệt:** cập nhật tổng chiều dài `length = max(width, 2 * proj_along_axis)` (nếu giữ phím `Shift` khi kéo đầu mút thì cho phép xoay luôn `angleDeg` của slot).
  - **2 Grip Hông:** cập nhật `width = clamp(2 * proj_perp_axis, 0.5, length)` và `radius = width * 0.5`.
- **Đồng bộ Nhóm (`syncGroupHoles` — mặc định BẬT):**
  - Khi kéo vành hoặc gõ số sửa kích thước 1 lỗ/rãnh thuộc nhóm (`G1`, `S1`), toàn bộ các lỗ/rãnh cùng nhóm tự cập nhật cùng đường kính / `L × W` (có nút gạt tắt nếu muốn chỉnh riêng 1 lỗ).

### 3.3. Hút mép từ tính `Magnetic Sub-Pixel Edge Snap` (`magneticEdgeSnap.ts`)
- Khi đang kéo `Edge Offset Grip` hoặc `Circle / Slot Rim Grip` (và không giữ phím `Alt`):
  - Chuyển vị trí chuột sang tọa độ pixel ảnh gốc `RgbaImage` (lấy từ `sourceImageMapRef`, đã giải mã sẵn trong RAM).
  - Dò dọc theo véc-tơ pháp tuyến của cạnh/vành trong cửa sổ `[-8 px, +8 px]` (trung bình ngang `3 px` để khử nhiễu hạt bê tông), tính biên độ gradient màu đa kênh CIE Lab (Di Zenzo) nhân trọng số khoảng cách mềm quanh con trỏ và nội suy parabol Devernay sub-pixel.
  - Nếu cường độ mép vượt ngưỡng (`>= 6.0`), dịch con trỏ hút khít vào đỉnh mép sub-pixel và vẽ hiệu ứng **viền vàng sáng (`#fbbf24`) + nhãn kích thước live** ngay sát con trỏ. Giữ phím `Alt` sẽ tắt hút tức thì để đặt tự do.

---

## 4. Thêm / Xóa Lỗ, Gõ Số Đo Bảng Phải & Lịch sử `Undo / Redo`

### 4.1. Thêm lỗ mới (`+ Thêm lỗ`) & Xóa lỗ (`Delete`)
- **Chế độ `+ Thêm lỗ`:** Bấm nút `+ Thêm lỗ` trên thanh công cụ Canvas → nhấp chuột chọn tâm lỗ trên ảnh và kéo ra tới mép lỗ (có hỗ trợ `Magnetic Snap` vào mép lỗ thật trên ảnh; nếu chỉ nhấp đơn không kéo thì tạo lỗ mặc định `Ø10.0 mm` tại điểm nhấp để chỉnh tiếp).
- **Xóa chi tiết trong (`Delete` / `Backspace` hoặc nút `🗑 Xóa`):** Khi đang chọn 1 lỗ `CIRCLE` hoặc rãnh `SLOT` (`role !== 'outer'`), bấm `Delete` hoặc nút `🗑 Xóa` trên thanh công cụ sẽ xóa lỗ đó và tính lại diện tích / chu vi cắt ngay lập tức. (Không cho xóa nhầm biên ngoài `outer`).

### 4.2. Gõ số đo độc lập tại Mục "3. Kết quả đo & Báo giá" (`Parametric Override`)
- **Ô nhập `Rộng (W)` và `Cao (H)` độc lập:**
  - Chuyển 2 ô hiển thị tĩnh `Rộng (W)` và `Cao (H)` ở Mục 3 thành 2 ô nhập số trực tiếp (`Enter` hoặc `Blur` để áp dụng).
  - Khi sửa `W` thành `W_new` (hoặc `H` thành `H_new`): xoay biên ngoài về hệ trục chuẩn `-datumAngleDeg`, co giãn tọa độ đỉnh góc ảo theo trục tương ứng (giữ nguyên bán kính góc bo `R_k` trừ khi `R_k` vượt giới hạn cạnh mới, và **giữ nguyên đường kính các lỗ bên trong**), cắt nối lại tiếp tuyến `G1`, rồi xoay trả về `+datumAngleDeg`.
  - Nếu phôi đang ở trạng thái `estimated-uncalibrated` mà người dùng gõ chốt số đo thực tế `W` hoặc `H` (hoặc bấm nút *"Xác nhận kích thước hiện tại là chuẩn mm"* sau khi tự kéo viền), cập nhật `scaleStatus = 'calibrated-manual'` để mở khóa nút **"Thêm vào Báo giá"**.
- **Bảng thông số Cung bo `R`, Lỗ `Ø` & Rãnh `Slot (L × W)`:**
  - Hiển thị thêm các dòng **`Góc bo R1, R2...`** (nếu biên ngoài có cung bo) để gõ sửa bán kính `R` trực tiếp.
  - Với các dòng **`SLOT`**, hiển thị **2 ô nhập `Dài (L)` × `Rộng (W)`** độc lập cạnh nhau.
  - Có công tắc nhỏ **`Đồng bộ nhóm lỗ`** ngay đầu bảng lỗ.

### 4.3. Lịch sử `Undo / Redo` & Tính toán lại Báo giá / DXF (`recomputeCadMetrics`)
- Lưu lịch sử chỉnh sửa trong `editHistoryMapRef` (`Map<itemId, { autoSnapshot, undoStack, redoStack }>`, tối đa `40` bước/ảnh, không đưa buffer lớn vào React state):
  - Phím tắt `Ctrl+Z` (Hoàn tác), `Ctrl+Y` / `Ctrl+Shift+Z` (Làm lại), và nút **`↺ Khôi phục Auto`** trả về đúng `autoSnapshot` ban đầu.
- Mọi thao tác chỉnh sửa đều gọi `recomputeCadOutput()` để cập nhật đồng bộ:
  1. `widthMm`, `heightMm`, `bboxMm` (theo hệ trục chuẩn `datumAngleDeg`).
  2. `areaMm2` chính xác (diện tích đa giác có cung `bulge` trừ tổng diện tích mọi lỗ/slot) & `cutPerimeterMm` chính xác.
  3. Chuỗi `dxfText` mới nhất — đảm bảo cả **"Thêm vào Báo giá"**, **"Mở trong MiniCAD"** và chế độ xem **"Bản vẽ 2D sạch"** đều phản ánh 100% đường viền vừa tinh chỉnh.

---

## 5. Kế hoạch Kiểm thử & Nghiệm thu

1. **Unit Tests Hình học & Hút mép (`interactiveRefinement.test.ts`):**
   - Kéo tịnh tiến cạnh đáy của tấm chữ nhật nghiêng `-3.2°` có 1 góc bo `R28` (`001.jpg` geometry): kiểm tra góc giữa các cạnh thẳng vẫn chuẩn `90.00° ± 0.01°`, cung bo vẫn tiếp tuyến `G1` (`R = 28.00 mm`), chiều cao tăng đúng `Δd`.
   - Sửa bán kính cung bo `R` (`28 → 35 mm` và `28 → 0 mm` thu về góc nhọn): kiểm tra số đỉnh và `bulge` chính xác.
   - Gõ sửa độc lập `Cao (H)` từ `196.32 → 196.50 mm` trên tấm `146.50 × 196.32 mm`: kiểm tra `W` giữ nguyên `146.50 mm`, lỗ `Ø80.00 mm` giữ nguyên, diện tích tăng đúng `146.50 × 0.18 mm²`.
   - Kiểm tra `+ Thêm lỗ`, `Xóa lỗ`, `Slot L × W`, `Undo / Redo / Khôi phục Auto`, và `Magnetic Sub-Pixel Edge Snap` hút đúng vào biên sáng-tối trong phạm vi `±8 px` (tắt khi `altKey = true`).
2. **Component & Regression Gates:**
   - `npx tsc --noEmit` (`0` lỗi).
   - `npx vitest run`: toàn bộ `86+` bộ test của SmartCut Quote & MiniCAD pass `100%`.
   - `npm run build` (kèm `obfuscate.mjs`): `exit 0`.
   - Hot-reload trực tiếp lên ứng dụng SmartCut Quote đang chạy để người dùng thử kéo viền ngay lập tức!
