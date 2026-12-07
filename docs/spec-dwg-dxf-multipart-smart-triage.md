# Đặc Tả Thiết Kế: Nâng Cấp Xử Lý `.DWG` / `.DXF` Đa Chi Tiết, Đọc Ghi Chú Kỹ Thuật Offline & Hộp Thoại Duyệt Nhanh (`2D DWG/DXF Smart Triage`)

**Ngày lập:** 2026-12-02  
**Trạng thái:** Đang chờ duyệt trước khi lập kế hoạch thực thi  
**Phạm vi:** `smart-cut-quote/src-tauri/src/commands/dwg_converter.rs`, `wasm/src/dwg.rs`, `packages/core/src/lib/dxf-converter/*`, `packages/core/src/services/*`, `packages/core/src/types/quote.ts`, `smart-cut-quote/src/components/DxfInspector/*`, `smart-cut-quote/src/components/SplitPreview/*`, `smart-cut-quote/src/pages/FileUpload.tsx`, `smart-cut-quote/src/components/FileList/*`, và bộ sinh 4 file mẫu `.DWG`/`.DXF` kiểm chứng.

---

## 1. Bối Cảnh & Mục Tiêu Nghiệp Vụ

Trong thực tế vận hành xưởng cắt laser/plasma/chấn CNC tại Việt Nam, khách hàng thường gửi 1 file `.DWG` hoặc `.DXF` chứa nhiều chi tiết nằm chung trên một bản vẽ AutoCAD, kèm khung viền khổ giấy A3/A1, khung tên, bảng kê BOM, chữ ghi chú số lượng / độ dày / vật liệu (thậm chí dùng font CAD cũ TCVN3 `.VnArial` / VNI-Times), đường kích thước `DIMENSION`, mũi tên `MLEADER`, khối `BLOCK`/`INSERT`, hoặc copy-paste lặp lại cùng một chi tiết nhiều lần.

### Mục tiêu thiết kế (100% Offline, Thuần Thuật Toán & Bộ Luật — Không Dùng AI/API Ngoài)
1. **Vá triệt để 4 lỗi P0 hiện có:**
   - Sửa lỗi `textEntities` bị lọc mất trước khi tạo `OriginalDxfData` khiến `OriginalDxfViewer` không hiển thị được chữ ghi chú.
   - Sửa lỗi lệch định dạng ID (`handle-XXX` vs `XXX`) khiến highlight chi tiết trên `OriginalDxfViewer` không khớp.
   - Ngăn khung viền khổ giấy / khung tên / bảng BOM nuốt toàn bộ chi tiết bên trong thành 1 hình chữ nhật khổng lồ.
   - Bổ sung nội suy cung `bulge` trên `LWPOLYLINE` và hỗ trợ `ELLIPSE`, đồng thời loại bỏ việc gộp phá hình 2 chi tiết đặt sát cạnh nhau (`< 1 mm`).
2. **Đọc & gắn ghi chú kỹ thuật tự động hoàn toàn offline (`< 20 ms`):**
   - Giải mã mã định dạng AutoCAD + chuyển mã tự động font CAD VN cũ (**TCVN3 / VNI $\to$ Unicode**).
   - Quét đủ `TEXT`, `MTEXT`, `ATTRIB`, `MLEADER`, `LEADER`, và bảng `ACAD_TABLE`.
   - Gắn nhãn không gian 4 tầng (`MLEADER` $\to$ trong lòng part $\to$ cạnh gần nhất $\to$ tiêu đề nhóm / khung tên) và bóc tách `Số lượng`, `Độ dày`, `Vật liệu` với lớp chống nhận nhầm số đo kích thước (`Ø10`, `4xØ8`, `R5`, `M8`, `2x45°`, `200x100`).
   - Khớp thông minh vào bảng `materials` trong DB của xưởng bằng từ điển đồng nghĩa cơ khí VN (tự điền nhãn xanh khi khớp đủ, báo vàng **`Cần chọn tay`** kèm trích dẫn chữ gốc khi chưa có trong DB).
3. **Gộp chi tiết vẽ trùng lặp trong cùng file (Rotation/Translation-Invariant Deduplication):**
   - Tự động gộp N hình vẽ copy-paste giống hệt nhau (xoay bất kỳ góc nào) thành 1 mã chi tiết duy nhất + cộng dồn `SL`, kèm công tắc bật/tắt ngay trên giao diện duyệt.
4. **Phân luồng thông minh (Smart Auto-Routing — 0 click thừa cho file đơn sạch):**
   - File 1 chi tiết sạch (đúng đơn vị `mm`, không có khung tên/rác bị lọc) $\to$ **đi thẳng vào trang `Upload`** và tự điền sẵn `Vật liệu / Độ dày / SL` nếu đọc được từ ghi chú.
   - File có $\ge 2$ chi tiết (thô hoặc sau gộp), hoặc có khung tên/bảng kê bị lọc trừ, hoặc lệch đơn vị (`$INSUNITS` khác `mm`) $\to$ tự động xếp hàng đợi vào hộp thoại **`DwgDxfInspectorModal`** chuẩn **Light Engineering Studio** để duyệt/chỉnh nhanh trước khi đưa vào báo giá.

---

## 2. Kiến Trúc Tổng Thể & Phân Tách Module

```mermaid
flowchart TD
    A["Khách tải .DWG / .DXF"] --> B{"Đuôi .DWG?"}
    B -- Có --> C["Rust acadrust (Desktop) / WASM dwg.rs (Web)\nNổ INSERT + MINSERT + giữ ATTRIB thành TEXT\nGiữ nguyên displayName UTF-8"]
    B -- Không --> D["DXF ASCII trực tiếp"]
    C --> E["dxfPreprocessor.ts + cadAnnotationScanner.ts\n• Lọc *Paper_Space (giữ fallback text nếu ModelSpace trống)\n• Nổ INSERT/MINSERT cho DXF gốc\n• Đọc $INSUNITS (Inch/cm/m -> mm)\n• Quét thêm MLEADER, LEADER, ATTRIB, ACAD_TABLE"]
    D --> E
    E --> F["dxfPartSplitterService.ts + frameAndNoiseFilter.ts\n• Tách layer BEND* / MARK trước khi lọc annotation layers\n• Lọc khung tên, khung giấy A0-A4, bảng BOM (gắn cờ excluded)\n• Nội suy bulge trên LWPOLYLINE + ELLIPSE\n• Không phá hình 2 part đặt sát mép"]
    F --> G["dxfGeometryDeduplicator.ts\nGom các hình giống hệt nhau (bất biến xoay/tịnh tiến)"]
    F --> H["vnCadFontDecoder.ts + cadTextAnnotationParser.ts\n• Giải mã TCVN3/VNI -> Unicode\n• Gắn nhãn 4 tầng + Regex chống bẫy kích thước\n• Khớp từ điển VN vào DB MaterialStock"]
    G --> I["DxfSmartAnalysisResult"]
    H --> I
    I --> J{"Smart Auto-Routing"}
    J -- "1 part sạch & 0 khung rác & mm" --> K["Đẩy thẳng vào Upload list\n(tự điền SL/Vật liệu nếu có)"]
    J -- ">=2 part HOẶC có khung rác HOẶC khác mm" --> L["Mở DwgDxfInspectorModal (Light Studio)\nDuyệt 1 màn hình -> Đưa vào Báo giá"]
```

---

## 3. Đặc Tả Chi Tiết Từng Khối Kỹ Thuật

### 3.1. Chuyển đổi `.DWG` & Tiền xử lý `.DXF` (`dwg_converter.rs`, `wasm/src/dwg.rs`, `dxfPreprocessor.ts`, `cadAnnotationScanner.ts`)

1. **Nâng cấp `explode_model_space_inserts` trong Rust Desktop & Web WASM:**
   - Ngoài `INSERT` đơn lẻ, hỗ trợ phá cả `MINSERT` (mảng lưới `row_count × column_count` có `row_spacing`, `column_spacing`, giới hạn tổng phần tử sau nổ `<= MAX_EXPLODED_ENTITIES = 50_000`).
   - Trước khi xóa `INSERT` đã nổ, trích xuất mọi thuộc tính `ATTRIB` đính kèm thành thực thể `TEXT` độc lập tại tọa độ thực để không mất dữ liệu khung tên/nhãn chi tiết.
   - Giữ nguyên `sanitize_stem` cho tên tệp tạm trên đĩa nhưng truyền `displayName` gốc giữ trọn tiếng Việt UTF-8 lên `FileUpload` / `FileUploadButton` (ví dụ `Tủ_điện_Khách_A.dwg` hiển thị `Tủ_điện_Khách_A.dxf` thay vì `T___i_n_Kh_ch_A.dxf`).

2. **Tiền xử lý DXF chuẩn hóa (`packages/core/src/lib/dxf-converter/dxfPreprocessor.ts`):**
   - **Tách ModelSpace vs PaperSpace:** Chỉ đưa thực thể có `entity.inPaperSpace !== true` vào đường ống tách hình học cắt. Nếu ModelSpace không có bất kỳ ghi chú vật liệu/độ dày chung nào, cho phép đọc ghi chú tiêu đề từ PaperSpace ở mức ưu tiên thấp nhất (Tier 4).
   - **Nổ khối `INSERT` & `MINSERT` cho `.DXF` trực tiếp:** Dùng `dxf.blocks[ins.name]` áp dụng biến đổi affine 2D (`scaleX`, `scaleY`, `rotation`, `position`, lặp lưới `rowCount × columnCount`, tối đa 4 cấp đệ quy, chặn vòng lặp tên block và giới hạn `50_000` thực thể) cho `LINE`, `ARC` (đảo cung khi phản xạ âm `scaleX * scaleY < 0`), `CIRCLE` (biến thành `ELLIPSE` nếu `|scaleX| != |scaleY|`), `LWPOLYLINE`/`POLYLINE` (đảo dấu `bulge` khi phản xạ âm), `SPLINE`, `ELLIPSE`, `TEXT`, `MTEXT`.
   - **Phát hiện đơn vị `$INSUNITS`:**
     - Mapping chuẩn DXF: `1` (Inch $\to$ `25.4`), `2` (Feet $\to$ `304.8`), `4` (mm $\to$ `1`), `5` (cm $\to$ `10`), `6` (m $\to$ `1000`), `0` (Unitless $\to$ `1`).
     - Trả về `unitInfo: { rawCode, unitName, scaleToMm, needsConfirmation: scaleToMm !== 1 }`.
     - Cung cấp hàm `scaleDxfEntities(entities, factor)` và `serializeNormalizedDxf(entities)` để khi người dùng xác nhận quy đổi đơn vị (hoặc khi `.DXF` gốc chứa `INSERT` cần tách), hệ thống ghi ra 1 bản `.dxf` chuẩn `mm` ($INSUNITS = 4$) trong thư mục tạm / VFS giúp **toàn bộ khâu sau (`PartViewer`, `DxfViewer`, `DxfRepairDialog`, `Nesting`, `nestingDxfExportService`) nhận tọa độ `mm` đồng nhất 100%**.

3. **Bộ quét thực thể chú thích mở rộng (`packages/core/src/lib/dxf-converter/cadAnnotationScanner.ts`):**
   - Vì `dxf-parser` chỉ đọc `TEXT`, `MTEXT`, `ATTDEF`, `DIMENSION`, bộ quét ASCII DXF nhẹ đọc riêng section `ENTITIES` để trích xuất thêm:
     - **`MLEADER` / `MULTILEADER`:** Lấy chuỗi chữ (`304`), vị trí chữ (`12`/`22`), và tọa độ đầu mũi tên (`10`/`20` trong `LEADER_LINE`) $\to$ tạo `CadLeaderCallout`.
     - **`LEADER`:** Lấy danh sách đỉnh `10`/`20` (đỉnh đầu = đầu mũi tên, đỉnh cuối = đuôi gắn vào `TEXT`/`MTEXT` gần nhất trong bán kính `3 × textHeight`).
     - **`ATTRIB`:** Lấy mã thẻ (`2` — ví dụ `MATERIAL`, `THICKNESS`, `QTY`, `SL`, `VATLIEU`), nội dung (`1`), vị trí (`10`/`20`).
     - **`ACAD_TABLE`:** Đọc danh sách ô text (`1`/`302`), số hàng (`91`), số cột (`92`) để phát hiện hàng tiêu đề BOM (`Tên/Ký hiệu | Vật liệu | Độ dày | SL`) và trích xuất bảng tra cứu theo mã chi tiết.

---

### 3.2. Vá Lỗi Tách Hình, Lọc Khung Tên & Nội Suy Hình Học (`dxfPartSplitterService.ts`, `frameAndNoiseFilter.ts`, `multiPartDetector.ts`)

1. **Giữ trọn `TEXT`/`MTEXT` + `CadLeaderCallout` trong `OriginalDxfData`:**
   - Truyền `rawModelEntities` (chưa lọc bỏ `TEXT`/`MTEXT`) kèm kết quả từ `cadAnnotationScanner` vào `buildOriginalDxfData()`.
   - Sửa `OriginalDxfViewer.tsx` khớp cả `handle-${entity.handle}`, `${entity.handle}`, và fallback `entityIndex` để highlight chi tiết luôn chính xác 100%.

2. **Nội suy chính xác `bulge` trên `LWPOLYLINE` và hỗ trợ `ELLIPSE`:**
   - Bổ sung `bulgeSegmentToPoints(v0, v1, bulge, segments)` và `ellipseToPoints(ellipse, segments)` vào [geometryUtils.ts](file:///c:/Users/Kamira/Documents/Coding_project/smart+quote/smart-cut-quote-tauri/packages/core/src/lib/dxf-converter/geometryUtils.ts).
   - Cập nhật `entityToPoints()` trong [dxfPartSplitterService.ts](file:///c:/Users/Kamira/Documents/Coding_project/smart+quote/smart-cut-quote-tauri/packages/core/src/services/dxfPartSplitterService.ts) và `getEntityPointsForBounds()` trong [contourBuilder.ts](file:///c:/Users/Kamira/Documents/Coding_project/smart+quote/smart-cut-quote-tauri/packages/core/src/lib/dxf-converter/contourBuilder.ts) để tính đúng hộp bao, diện tích, chu vi cắt và hình xem trước cho lỗ hạt đậu (slot) và bo cung.
   - Thêm `'ELLIPSE'` vào `supportedTypes` của cả `dxfPartSplitterService.ts` lẫn `converter.ts`.

3. **Lọc Layer Ghi Chú & Phát Hiện Khung Tên / Bảng Kê BOM (`packages/core/src/lib/dxf-converter/frameAndNoiseFilter.ts`):**
   - Thứ tự lọc bắt buộc:
     1. Tách riêng layer chấn/dập tường minh (`BEND*`, `IV_BEND*`, `COUNTERSINK_MARK`, `FORMING_MARK`) **trước** (bảo toàn 100% quy tắc Milestone 1).
     2. Gọi `filterOutAnnotationLayers()` (mở rộng thêm từ khóa VN phổ biến: `khung`, `khungten`, `khung_ten`, `banve`, `ghichu`, `kichthuoc`, `bom`, `table`, `frame`, `sheet`, `layout`, `khung_a3`, `khung_a4`) — chuyển các thực thể bị lọc sang nhóm `excludedNoise` (không xóa mù mà giữ tọa độ vẽ mờ nét đứt trên `OriginalDxfViewer`).
     3. Sau khi dựng contour kín (`buildContours`), chạy bộ nhận diện **Khung viền bản vẽ / Bảng kê nằm nhầm trên Layer `0`**:
        - **Luật Khung Bản Vẽ (`drawing_frame`):** Một contour hình chữ nhật trục song song có diện tích lớn hơn ít nhất `2.5×` hình lớn thứ nhì, **chứa bên trong $\ge 2$ contour rời không chồng lấp nhau**, VÀ thỏa ít nhất 1 dấu hiệu: (a) tổng diện tích các hình con $< 60\%$ diện tích khung (tức là khung chứa nhiều chi tiết rời trên trang giấy, không phải 1 tấm mặt nạ đục lỗ kín đặc) kết hợp với sự có mặt của chữ `TEXT`/`MTEXT` nằm bên trong khung nhưng **bên ngoài** các hình con (ghi chú từng part / khung tên); HOẶC (b) có tỷ lệ cạnh khớp khổ giấy ISO A0–A4 (`1.30..1.52`) ở các tỷ lệ chuẩn (`1:1`, `1:2`, `1:5`, `1:10`, `1:20`, `1:50`, `1:100`) kèm ô khung tên ở góc dưới phải.
        - **Luật Bảng Kê BOM (`bom_table`):** Cụm $\ge 6$ hình chữ nhật nhỏ chạm cạnh liên tiếp nhau tạo lưới hàng/cột đều nhau (`>= 2` hàng $\times$ `>= 3` cột) mà phần lớn các ô có chứa `TEXT`/`MTEXT`.
     - Toàn bộ contour bị phân loại là `drawing_frame` hoặc `bom_table` được rút ra khỏi tập ứng viên cắt **trước khi chạy `clusterContours()`**, chuyển vào danh sách `excludedItems` (mặc định bỏ tích trong Inspector Modal, người dùng có thể tích lại bằng 1 click nếu cần).

4. **Sửa lỗi `mergeAdjacentParts` gộp hỏng 2 chi tiết đặt sát mép nhau:**
   - Trong [multiPartDetector.ts](file:///c:/Users/Kamira/Documents/Coding_project/smart+quote/smart-cut-quote-tauri/packages/core/src/lib/dxf-converter/multiPartDetector.ts), bỏ cơ chế tự động nối 2 contour kín riêng biệt chỉ vì bbox cách nhau `< 1.0 mm` (`contoursShareEdge` / `mergeAdjacentParts` chuyển sang chế độ `mergeAdjacentTolerance = 0` mặc định, không biến hình đa giác thành hình chữ nhật bao ngoài!). Nhờ vậy 2 chi tiết đặt cách nhau `0.5 mm` trên file DWG của khách được giữ nguyên vẹn là **2 chi tiết riêng biệt đúng biên dạng**.

---

### 3.3. Giải Mã Font CAD VN & Bộ Đọc Ghi Chú Kỹ Thuật (`vnCadFontDecoder.ts`, `cadTextAnnotationParser.ts`)

1. **Bộ giải mã font tiếng Việt CAD (`packages/core/src/services/vnCadFontDecoder.ts`):**
   - Gỡ mã định dạng MTEXT (`{\f.VnArial|...;...}`, `\P`, `\H...;`, `\C...;`, `\W...;`, `\Q...;`, `\A...;`, `\S...;`, `\\`, `\~`, `%%C`, `%%D`, `%%P`, `\U+XXXX`).
   - Trích tên font từ chỉ thị `\f<FontName>;` trong MTEXT và từ bảng `TABLES -> STYLE` của DXF (nhận diện tự động họ font `.Vn*` / `VN*` = **TCVN3**, họ `VNI-*` = **VNI**).
   - Cung cấp bảng map tĩnh đầy đủ 134 ký tự tiếng Việt cho **TCVN3 $\to$ Unicode NFC** và **VNI $\to$ Unicode NFC**.
   - Quy tắc an toàn: Chỉ chuyển mã khi tên font khớp TCVN3/VNI **HOẶC** chuỗi không chứa ký tự Unicode tiếng Việt (`[\u00C0-\u1EF9]`) nhưng chứa tổ hợp ký tự đặc trưng TCVN3 (như `µ`, `¸`, `¹`, `¨`, `©`, `ª`, `«`, `¬`, `®`, `Ð`, `î`, `­` đi liền chữ cái Latin). Chuỗi đã là UTF-8 chuẩn sẽ **giữ nguyên 100% không bị biến dạng**.

2. **Bộ bóc tách thông số cơ khí VN (`packages/core/src/services/cadTextAnnotationParser.ts`):**
   - **Bước 1 — Mặt nạ chống bẫy kích thước (Anti-False-Positive Masking):**
     Trước khi tìm `Số lượng` và `Độ dày`, che (replace bằng khoảng trắng) các cụm kích thước/gia công chuẩn:
     - Lỗ / cung / vát / ren: `(?:\d+\s*[x×\-]\s*)?[ØΦ∅Rr]\s*\d+(?:[.,]\d+)?`, `\bM\d+(?:\s*[x×]\s*\d+(?:[.,]\d+)?)?\b`, `\b\d+(?:[.,]\d+)?\s*[x×]\s*45\s*°`, `\bC\d+(?:[.,]\d+)?\b`.
     - Kích thước 2 chiều / 3 chiều (`DxR`, `DxRxC`): `\b\d{2,}(?:[.,]\d+)?\s*[x×\*]\s*\d{2,}(?:[.,]\d+)?(?:\s*[x×\*]\s*\d+(?:[.,]\d+)?)?\b` (giữ lại vế cuối nếu có tiền tố `t=` hoặc hậu tố `ly/li`).
     - Cụm số lỗ: `\b\d+\s*(?:lỗ|lo|holes?|hole)\b`.
   - **Bước 2 — Trích xuất 3 trường có kiểm chứng phạm vi:**
     - **Số lượng (`quantity`):** Nguyên dương `1..99999`, ưu tiên khớp theo thứ tự:
       1. Có nhãn rõ: `(?:số\s*lượng|so\s*luong|s\/l|sl|qty|q['’]?ty)\s*[:=\-]?\s*(\d{1,5})\b`
       2. Có đơn vị đếm: `\b(\d{1,5})\s*(?:cái|cai|chiếc|chiec|tấm|tam|bộ|bo|chi\s*tiết|chi\s*tiet|con|thanh|cây|cay|pcs|pc|ea|nos)\b`
       3. Dạng nhân đứng độc lập: `(?:^|[\s,;\(\[])[x×\*]\s*(\d{1,4})(?=$|[\s,;\)\]])` hoặc `(?:^|[\s,;\(\[])(\d{1,4})\s*[x×](?=$|[\s,;\)\]])`
     - **Độ dày (`thicknessMm`):** Số thực `0.3..60.0 mm`, ưu tiên khớp theo thứ tự:
       1. Có nhãn rõ: `(?:độ\s*dày|do\s*day|dày|day|thk|thick(?:ness)?|δ|delta|\bt)\s*[:=\-]?\s*(\d+(?:[.,]\d+)?)\s*(?:mm|ly|li)?\b` (với `t` đứng riêng yêu cầu sát số `t=2`, `t2`, `T 2.0`, tránh khớp chữ tiếng Anh bình thường).
       2. Đơn vị `ly`/`li` đặc trưng VN: `\b(\d+(?:[.,]\d+)?)\s*(?:ly|li)\b`
       3. Ký hiệu `#` cơ khí: `#\s*(\d+(?:[.,]\d+)?)\b`
       4. Số kèm `mm` đứng sát sau từ khóa vật liệu (vd `"Inox 304 2mm"`, `"SS400 5mm"`).
     - **Vật liệu (`materialGroupHint`, `materialGradeHint`):** Bộ từ điển đồng nghĩa không dấu:
       - `Stainless Steel`: `inox`, `sus`, `stainless`, `thep khong gi` + mác `304`, `316`, `201`, `430`, `304l`, `316l`
       - `Galvanized Steel`: `ton kem`, `ton ma kem`, `ma kem`, `ton lanh`, `zam`, `sgcc`, `gi`, `galvanized`, `hoa sen`
       - `Mild Steel`: `thep den`, `ton den`, `sat tam`, `sat den`, `thep tam`, `thep thuong`, `ss400`, `ct3`, `a36`, `sphc`, `q235`, `s235`, `mild steel`, `carbon steel`, `steel`
       - `Aluminum`: `nhom`, `aluminium`, `aluminum`, `al`, `a5052`, `5052`, `6061`, `1050`, `1100`, `3003`
       - `Copper`: `dong do`, `copper`, `c110`
       - `Brass`: `dong thau`, `dong vang`, `brass`, `c260`
     - **Tên/Mã chi tiết (`partCodeHint`):** Nhận diện mã nếu có tiền tố như `P1`, `CT-01`, `MK02`, `Part 1`, `Chi tiết 1`, `Bản mã A` để đặt tên gợi nhớ thay cho `_Part1`.
   - **Bước 3 — Khớp vào danh mục `MaterialStock[]` của xưởng:**
     - So khớp trực tiếp với danh sách `materials` trong SQLite của xưởng (ưu tiên khớp tên tùy biến của xưởng trước, sau đó khớp theo nhóm chuẩn hóa + mác + độ dày sai số `<= 0.05 mm`).
     - Trả về trạng thái minh bạch:
       - `'auto_matched'`: Khớp chính xác 1 dòng `MaterialStock` (nhãn xanh **`Tự đọc từ bản vẽ`**).
       - `'needs_review'`: Đọc được vật liệu hoặc độ dày trong bản vẽ nhưng không có dòng tương ứng trong kho xưởng (hoặc thiếu 1 trong 2) $\to$ giữ nguyên chuỗi trích dẫn gốc và gắn nhãn vàng **`Cần chọn tay`**.
       - `'unannotated'`: Không có ghi chú vật liệu/độ dày cho part này.

3. **Gắn nhãn không gian 4 tầng (`associateAnnotationsToParts`):**
   - **Tầng 1 (`leader`):** `CadLeaderCallout` có điểm đầu mũi tên nằm trong hoặc cách biên part `<= max(8 mm, 0.05 * diag)` $\to$ gán trực tiếp.
   - **Tầng 2 (`inside`):** `TEXT`/`MTEXT`/`ATTRIB` có tâm nằm bên trong polygon ngoài của part (chọn part nhỏ nhất nếu lồng nhau).
   - **Tầng 3 (`nearest`):** Text chưa gán nằm gần 1 part nhất trong bán kính `<= max(45 mm, 0.45 * max(partW, partH), 6 * textHeight)` và đoạn nối tâm text $\to$ biên part không cắt qua part khác.
   - **Tầng 4 (`group_header` / `title_block` / `bom_table`):**
     - **Tiêu đề nhóm:** Text không gắn vào riêng 1 part nào, có chiều cao chữ lớn hơn hoặc nằm phía trên (Y lớn hơn trong hệ CAD) một cụm $\ge 2$ part theo vùng ngang/dọc, có chứa thông tin `Vật liệu` và/hoặc `Độ dày` (nhưng không phải ghi chú `SL` riêng lẻ) $\to$ kế thừa `material` + `thickness` cho tất cả part thuộc vùng dưới tiêu đề đó (những part đã có ghi chú riêng ở Tầng 1–3 sẽ giữ ưu tiên ghi chú riêng).
     - **Bảng BOM (`ACAD_TABLE`):** Nếu trích được bảng có cột mã chi tiết + `SL`/`Vật liệu`/`Độ dày`, đối chiếu với `partCodeHint` của từng part.
     - **Khung tên / Tên file:** Fallback cuối cho vật liệu & độ dày nếu bản vẽ có thông số chung ở khung tên hoặc tên file (vd `Ban_Ma_Inox304_2mm.dwg`).

---

### 3.4. Khử Trùng Lặp Hình Học Trong Cùng File (`packages/core/src/services/dxfGeometryDeduplicator.ts`)

- Tính **chữ ký hình học bất biến xoay & tịnh tiến** cho từng part:
  - Diện tích biên ngoài (`outerArea`), chu vi biên ngoài (`outerPerimeter`), chiều dài/rộng hộp bao xoay tối tiểu **Minimum OBB** (tái sử dụng hoặc cài đặt gọn thuật toán Rotating Calipers 2D), số lỗ (`holeCount`), danh sách diện tích & chu vi lỗ đã sắp xếp, và số đường chấn (`effectiveBendStrokes`).
  - Lượng tử hóa dung sai so khớp: kích thước/chu vi `<= 0.3 mm` (hoặc `0.5%`), diện tích `<= 1.0%`, cùng `holeCount` và từng lỗ khớp diện tích `<= 1.5%`.
- Quy tắc gộp khi `deduplicateIdenticalParts = true` (mặc định BẬT):
  - Nhóm $k$ hình giống hệt nhau có **cùng** cặp `(materialGroupHint, materialGradeHint, thicknessMm)` (hoặc đều không có ghi chú khác nhau) thành **1 mã chi tiết đại diện**.
  - **Cộng dồn số lượng:**
    - Nếu từng hình không có ghi chú `SL` riêng $\to$ `suggestedQuantity = k`.
    - Nếu mỗi hình có ghi chú `SL` riêng (vd hình A ghi `SL: 2`, hình B giống hệt ghi `SL: 3`) $\to$ `suggestedQuantity = 2 + 3 = 5`.
    - Nếu chỉ có 1 ghi chú `SL: 8` chung cho cả cụm 8 hình giống hệt (trường hợp khách vừa copy-paste 8 hình vừa ghi tổng `SL: 8` ở đầu cụm) $\to$ đánh dấu ghi chú cảnh báo nhẹ để sale dễ nhìn trong Modal (không nhân nhầm thành `8 × 8 = 64`!).
  - Lưu danh sách `groupedPartIndices` và `groupedEntityIds` để khi chọn mã đã gộp trong `DwgDxfInspectorModal`, `OriginalDxfViewer` **highlight đồng thời tất cả $k$ hình trên bản vẽ gốc**!

---

### 3.5. Smart Auto-Routing & Giao Diện `DwgDxfInspectorModal` (`smart-cut-quote/src/components/DxfInspector/DwgDxfInspectorModal.tsx`)

1. **Quy tắc Smart Auto-Routing (áp dụng đồng nhất cho cả `FileUploadButton`, kéo-thả Desktop Tauri, kéo-thả Web, và Mobile):**
   - `shouldOpenInspectorModal = (rawPartCount >= 2) || (excludedNoiseItems.length > 0) || (unitInfo.needsConfirmation)`.
   - **Nếu `false` (1 chi tiết sạch, đơn vị `mm`, không có khung tên rác):**
     - Đẩy thẳng vào `quoteStore.files` (không mở modal).
     - Tự điền sẵn `quantity` (nếu đọc được `> 1`) và `material` (nếu `auto_matched`), gắn trường mới tùy chọn `cadAnnotationMeta` lên `DxfFile` để `FileListGrid` hiện chip xanh nhỏ **`Tự đọc từ CAD`** (hover xem nguyên văn ghi chú) và nút mở `DwgDxfInspectorModal` khi người dùng muốn xem lại.
   - **Nếu `true`:**
     - Xếp file vào hàng đợi `dxfInspectorQueue` (hiển thị `Tệp 1/N`, tương tự `stepQueue` của 3D STEP!).
     - Các file đơn sạch trong cùng 1 lần chọn nhiều file vẫn vào thẳng danh sách ngay, chỉ các file cần duyệt mới đi qua hàng đợi Modal.

2. **Thiết kế giao diện `DwgDxfInspectorModal` (Light Engineering Studio, Responsive `>= 768px` & Mobile drawer/tabs):**
   - **Thanh tiêu đề:** Tên file UTF-8 thật, tóm tắt (`12 hình → 5 mã duy nhất • Tự loại 1 khung tên A3`), công tắc **`Gộp hình giống nhau`**, và dải cảnh báo đơn vị (chỉ hiện khi `$INSUNITS != mm`, cho phép chọn `Giữ quy đổi ×25.4 về mm` hoặc `Giữ nguyên số đo gốc`).
   - **Cột trái — Danh sách Chi tiết & Rác đã lọc:**
     - Khu vực **`CHI TIẾT CẮT (TỰ CHỌN)`**: Checkbox + Thumbnail nhỏ (`PartThumbnail`) + Tên gợi ý + Kích thước `W × H mm` + chip `×8 hình` (nếu gộp) + chip `SL` + trạng thái vật liệu (xanh `Inox 304 • 2mm` hoặc vàng `Cần chọn tay`).
     - Khu vực **`KHUNG TÊN / BẢNG KÊ ĐÃ LOẠI (BỎ CHỌN)`**: Mặc định bỏ tích, cho phép tích lại nếu cần.
   - **Khung giữa — Light Engineering Studio Split-View:**
     - **Khung Bản vẽ gốc (`OriginalDxfViewer` nâng cấp):** Nền `#f8fafc` có lưới chấm tinh tế `#cbd5e1`, hiển thị rõ **toàn bộ chữ tiếng Việt đã giải mã**, đường mũi tên `MLEADER`, viền xanh nổi bật trên **toàn bộ các hình thuộc mã đang chọn**, viền đứt xám nhạt cho khung tên đã loại trừ, nút Zoom/Pan/Focus vào part đang chọn.
     - **Khung Chi tiết đã tách (`PartViewer` chuẩn Light Studio):** Tô đặc thân tôn `evenodd` `#e8eef5`, nét cắt `#0f172a`, đường chấn `BEND_UP` (`#d97706`) / `BEND_DOWN` (`#15803d`), kích thước `W × H mm` + số lỗ + chiều dài cắt.
   - **Cột phải — Cấu hình & Ghi chú gốc:**
     - Khung **Trích dẫn ghi chú CAD** (hiển thị nguyên văn text đã giải mã + nguồn gắn: `Mũi tên chỉ thị` / `Trong hình` / `Gần nhất` / `Tiêu đề nhóm`).
     - Ô nhập **Tên chi tiết**, **Số lượng** (draft-safe), bộ chọn **Vật liệu / Mác / Độ dày** (`MaterialSelector` tôn trọng cài đặt thu gọn của xưởng), nút **`Áp dụng vật liệu cho tất cả chi tiết đã chọn`**.
   - **Chân hộp thoại:** Nút `Hủy`, thống kê nhanh (`Đã chọn 5 mã • Tổng 34 cái • 4/5 đủ vật liệu`), nút xanh **`Đưa 5 chi tiết vào Báo giá →`**.

3. **Tối ưu hiệu năng `FileListGrid.tsx`:**
   - Thêm bộ nhớ đệm (in-memory LRU cache theo `${filePath}:${editVersion}`) cho kết quả `parseDxfFile(filePath)` trong vòng lặp kiểm lỗi ở [FileListGrid.tsx](file:///c:/Users/Kamira/Documents/Coding_project/smart+quote/smart-cut-quote-tauri/smart-cut-quote/src/components/FileList/FileListGrid.tsx#L79-L108) để 1 file DWG chứa 50 part chỉ đọc & parse đúng **1 lần** thay vì 50 lần.

---

## 4. Bộ 4 File Mẫu Thực Tế Tự Sinh & Tiêu Chí Nghiệm Thu

Chúng ta sẽ tạo bộ sinh tự động (Rust test/binary dùng `acadrust::DwgWriter` sinh `.DWG` nhị phân chuẩn AutoCAD 2018 + script Node sinh `.DXF`) lưu tại `debug_output/dwg-dxf-multipart-samples/`:

1. **`Don_Hang_Khung_A3_Nhieu_Do_Day.dwg`:**
   - Khung viền A3 + khung tên + bảng kê BOM bao quanh **6 chi tiết** (gồm bản mã có 4 lỗ tròn, chi tiết có lỗ hạt đậu `LWPOLYLINE` dùng `bulge`, chi tiết có `ELLIPSE`, và tấm gấp có đường chấn `BEND_UP`/`BEND_DOWN`).
   - 2 tiêu đề nhóm vùng: `"INOX 304 DÀY 2MM"` (3 chi tiết ghi `SL: 4`, `x10`, `2 cái`) và `"THÉP ĐEN SS400 DÀY 5LY"` (3 chi tiết có `MLEADER` mũi tên chỉ vào hình + `SL: 6`).
   - **Kỳ vọng:** Loại sạch khung A3 + bảng BOM (`excludedItems >= 1`), tách đúng `6` chi tiết (không bị nuốt), tự gán đúng nhóm `Stainless Steel 304 2mm` & `Mild Steel 5mm` và đúng từng `SL` (`4, 10, 2, 6, ...`), lỗ hạt đậu giữ chuẩn biên cung cong.
2. **`Ban_Ve_Font_TCVN3_Lap_Hinh_Block.dwg`:**
   - Chứa **8 bản mã giống hệt nhau** xoay `0° / 90° / 180° / 270°` + 1 chi tiết khác lồng trong `BLOCK`/`INSERT` (và 1 `MINSERT` lưới `2×2`), chữ tiếng Việt mã hóa **TCVN3 (`.VnArial`)** (`"T«n m¹ kÏm dµy 1.5ly - SL: 25 c¸i"`) & **VNI-Times**, kèm 1 khung viền giả ở `*Paper_Space`.
   - **Kỳ vọng:** Lọc bỏ `*Paper_Space`, nổ sạch `INSERT`/`MINSERT`, giải mã chuẩn tiếng Việt `"Tôn mạ kẽm dày 1.5ly - SL: 25 cái"`, tự gộp 8 bản mã giống hệt thành 1 mã `×8` (`SL = 8`, bật/tắt gộp hoạt động tức thì).
3. **`Ban_Ve_Bay_Ghi_Chu_Gia_Cong.dxf`:**
   - Gồm 3 chi tiết nằm cạnh các ghi chú "bẫy" thực tế: `DIMENSION` (`200`, `150`), `"Khoan 4xØ10"`, `"Taro M8 x 6 lỗ"`, `"Vát mép 2x45°"`, `"R5"` đặt cùng ô với ghi chú thật `"Nhôm 5052 - t=3ly - SL 12 tấm"` và 1 chi tiết ghi `"CT3 dày 7.5mm - SL 3"` (cố tình không có trong kho DB chuẩn).
   - **Kỳ vọng:** Không bị nhầm bất kỳ `Ø10`/`M8`/`2x45°`/`6 lỗ` nào thành `SL` hay `thickness`; part Nhôm 5052 `3mm` đạt `auto_matched` (`SL = 12`); part `CT3 7.5mm` báo vàng `needs_review` giữ nguyên trích dẫn gốc (`SL = 3`, `thickness = 7.5`).
4. **`Ban_Ve_Inch_Va_Xep_Sat_Canh.dxf`:**
   - `$INSUNITS = 1` (Inch) chứa 2 chi tiết chữ nhật/L-shape đặt cách mép nhau `0.02 inch` (`~0.5 mm`).
   - **Kỳ vọng:** Bật cảnh báo đơn vị `Inch → ×25.4 mm`, tách đủ **2 chi tiết riêng biệt đúng hình dạng** (không bị `mergeAdjacentParts` gộp thành 1 hình chữ nhật!).

---

## 5. Phạm Vi Không Làm Trong Đợt Này (YAGNI)
- Không gọi LLM / OCR API bên ngoài.
- Không giải mã chữ đã bị nổ hoàn toàn thành nét vẽ (`EXPLODED TEXT / SHX PATHS` không còn là `TEXT`/`MTEXT`).
- Không tự tạo mới vật liệu vào SQLite DB khi độ dày trong CAD chưa có trong kho (chỉ hiển thị cảnh báo vàng để sale chọn hoặc thêm thủ công trong Cài đặt, tránh sai đơn giá báo khách).
