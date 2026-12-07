# 2D DWG/DXF Multi-Part Smart Triage & Offline Vietnamese Annotation Parser — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `brand-dev-kit:subagent-driven-development` (recommended) or `brand-dev-kit:executing-plans` to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Nâng cấp toàn diện đường ống nhập `.DWG`/`.DXF` đa chi tiết để vá triệt để 4 lỗi P0 (`textEntities` rỗng, lệch ID highlight, khung tên nuốt chi tiết, thiếu `bulge`/`ELLIPSE`/gộp sai chi tiết sát mép), bổ sung bộ giải mã font CAD VN (`TCVN3`/`VNI`) + bộ đọc ghi chú `SL`/`Độ dày`/`Vật liệu` hoàn toàn offline, gộp chi tiết lặp hình bất biến xoay, hộp thoại duyệt nhanh `DwgDxfInspectorModal` theo cơ chế Smart Auto-Routing, và bộ sinh 4 file mẫu `.DWG`/`.DXF` công nghiệp thực tế để kiểm chứng toàn trình.

**Architecture:** Tách rạch ròi 5 tầng module độc lập trong `packages/core` + Rust/WASM DWG converters + `smart-cut-quote` UI: (1) Tiền xử lý chuẩn hóa `.DWG`/`.DXF` (`INSERT`/`MINSERT`, `Paper_Space`, `$INSUNITS`, `MLEADER`/`LEADER`/`ATTRIB`/`ACAD_TABLE`), (2) Lọc khung tên/bảng BOM & tách contour có `bulge`/`ELLIPSE`, (3) Giải mã font TCVN3/VNI & gắn nhãn không gian 4 tầng + khớp vật liệu DB xưởng, (4) Khử trùng lặp hình học bất biến xoay, (5) Smart Auto-Routing + `DwgDxfInspectorModal` chuẩn Light Engineering Studio. Giữ tương thích ngược 100% với các API cũ (`analyzeDxfForParts`, `analyzeDxfContentForParts`, `createDxfFilesFromParts`, `processAndSplitDxfFiles`).

**Tech Stack:** TypeScript (`packages/core`, `smart-cut-quote`), React + MUI v5, `dxf-parser`, Rust `acadrust` (`src-tauri` Desktop + `wasm` WebAssembly), Vitest, Cargo Test, Playwright/Edge E2E.

**Design Spec Reference:** [spec-dwg-dxf-multipart-smart-triage.md](./spec-dwg-dxf-multipart-smart-triage.md)

---

## Bản Đồ Cấu Trúc File (File Structure Map)

### File Tạo Mới
- `packages/core/src/lib/dxf-converter/cadAnnotationScanner.ts` — Quét thực thể ASCII DXF mà `dxf-parser` bỏ qua (`MLEADER`, `LEADER`, `ATTRIB`, `ACAD_TABLE`, bảng `STYLE` font).
- `packages/core/src/lib/dxf-converter/dxfPreprocessor.ts` — Lọc `*Paper_Space`, nổ `INSERT`/`MINSERT` cho DXF trực tiếp, đọc `$INSUNITS`, quy đổi tỷ lệ sang `mm`, và xuất DXF chuẩn hóa (`$INSUNITS = 4`).
- `packages/core/src/lib/dxf-converter/frameAndNoiseFilter.ts` — Nhận diện khung viền khổ giấy A0–A4, khung tên, bảng kê BOM trên mọi layer và tách sang danh sách `excludedItems` có thể khôi phục.
- `packages/core/src/services/vnCadFontDecoder.ts` — Gỡ mã định dạng AutoCAD + chuyển mã bảng tĩnh TCVN3 (`.Vn*`) & VNI (`VNI-*`) $\to$ Unicode NFC.
- `packages/core/src/services/cadTextAnnotationParser.ts` — Gắn nhãn không gian 4 tầng (`leader` $\to$ `inside` $\to$ `nearest` $\to$ `group_header`/`bom_table`/`title_block`), chống bẫy kích thước, trích `quantity`/`thicknessMm`/`materialHint`/`partCodeHint` & khớp `MaterialStock[]`.
- `packages/core/src/services/dxfGeometryDeduplicator.ts` — Tính chữ ký hình học 2D bất biến xoay/tịnh tiến (Minimum OBB + diện tích + chu vi + lỗ + đường chấn) và gom các hình copy-paste giống hệt nhau.
- `smart-cut-quote/src/components/DxfInspector/DwgDxfInspectorModal.tsx` — Hộp thoại duyệt đa chi tiết 3 cột chuẩn Light Engineering Studio + công tắc gộp trùng + chọn đơn vị + trích dẫn chữ gốc + áp dụng hàng loạt.
- `smart-cut-quote/src/services/dxfSmartTriageService.ts` — Bộ điều phối Smart Auto-Routing (phân luồng file đơn sạch vs file cần mở Inspector Modal, áp dụng vật liệu/SL tự đọc, ghi file DXF chuẩn hóa khi cần quy đổi đơn vị hoặc nổ block).
- `smart-cut-quote/scripts/generate-dwg-dxf-test-samples.mjs` — Script sinh 4 bộ file mẫu `.DXF` + gọi Rust binary/test sinh `.DWG` nhị phân chuẩn AutoCAD 2018 vào `debug_output/dwg-dxf-multipart-samples/`.
- `smart-cut-quote/src/__tests__/dwgDxfMultipartSmartTriage.test.tsx` — Bộ test tích hợp TDD kiểm chứng toàn bộ 6 module + 4 file mẫu thực tế + Smart Auto-Routing + `DwgDxfInspectorModal`.

### File Chỉnh Sửa
- `smart-cut-quote/src-tauri/src/commands/dwg_converter.rs` — Nổ cả `MINSERT`, giữ `ATTRIB` thành `TEXT` trước khi xóa `INSERT`, bổ sung test sinh 2 file mẫu `.DWG` thực tế.
- `wasm/src/dwg.rs` — Đồng bộ logic nổ `MINSERT` + giữ `ATTRIB` thành `TEXT` cho Web WASM.
- `packages/core/src/types/quote.ts` — Thêm trường tùy chọn `cadAnnotationMeta?: DxfCadAnnotationMeta` và `sourceDisplayName?: string` lên `DxfFile`.
- `packages/core/src/lib/dxf-converter/types.ts` — Bổ sung kiểu `CadLeaderCallout`, `CadBomTableRow`, `DxfUnitInfo`, `ExcludedNoiseContour`, `PartAnnotationMatch`, `DeduplicatedPartGroup`, `DxfSmartTriageSummary`.
- `packages/core/src/lib/dxf-converter/geometryUtils.ts` — Bổ sung `bulgeSegmentToPoints()` và `ellipseToPoints()`.
- `packages/core/src/lib/dxf-converter/contourBuilder.ts` — Dùng `bulgeSegmentToPoints` & `ellipseToPoints` trong `getEntityPointsForBounds()` và đóng vòng `ELLIPSE`.
- `packages/core/src/lib/dxf-converter/dxfParser.ts` — Mở rộng `ANNOTATION_LAYER_KEYWORDS` với từ khóa khung tên/bản vẽ VN (`khung`, `khungten`, `banve`, `ghichu`, `kichthuoc`, `bom`, `table`, `frame`).
- `packages/core/src/lib/dxf-converter/multiPartDetector.ts` — Nhận `rawEntitiesForPreview` (chứa đủ `TEXT`/`MTEXT`) tách khỏi `cuttingEntities`, gắn `mergeAdjacentParts: false` mặc định (không gộp hỏng 2 chi tiết sát mép).
- `packages/core/src/services/dxfPartSplitterService.ts` — Tích hợp `dxfPreprocessor`, `cadAnnotationScanner`, `frameAndNoiseFilter`, `bulge`/`ELLIPSE`, truyền `rawEntities` đầy đủ cho `OriginalDxfData`.
- `smart-cut-quote/src/components/SplitPreview/OriginalDxfViewer.tsx` — Sửa khớp `handle-` highlight + hỗ trợ highlight đa hình (cho part đã gộp), hiển thị mũi tên `MLEADER`, vẽ nét đứt mờ khung tên bị loại, nền Light Studio lưới chấm `#f8fafc`.
- `smart-cut-quote/src/components/Viewer/PartViewer.tsx` — Hỗ trợ tô đặc thân tôn `evenodd` `#e8eef5` chuẩn Light Studio đồng bộ với 2D Flat Pattern.
- `smart-cut-quote/src/components/FileList/FileUploadButton.tsx` & `smart-cut-quote/src/pages/FileUpload.tsx` — Giữ `displayName` UTF-8 từ `.DWG`, tích hợp `dxfInspectorQueue` + Smart Auto-Routing.
- `smart-cut-quote/src/components/FileList/FileListGrid.tsx` — Cache `parseDxfFile` theo `${filePath}:${editVersion}` + hiển thị chip `Tự đọc từ CAD` và nút mở lại `DwgDxfInspectorModal` cho từng file.

---

### Task 1: Nâng Cấp Rust/WASM DWG Converter (Nổ `MINSERT`, Bảo Toàn `ATTRIB` & Tên File UTF-8)

**Files:**
- Modify: `smart-cut-quote/src-tauri/src/commands/dwg_converter.rs:195-240`
- Modify: `wasm/src/dwg.rs:56-96`
- Modify: `smart-cut-quote/src/services/dwgConverterService.ts:40-61`
- Test: `smart-cut-quote/src-tauri/src/commands/dwg_converter.rs` (`#[cfg(test)]`) & `wasm/src/dwg.rs`

- [ ] **Step 1: Viết unit test thất bại trong `dwg_converter.rs`**
  - Thêm test `native_dwg_explodes_minsert_and_preserves_insert_attributes_as_text`:
    - Tạo `CadDocument` chứa 1 `INSERT` có `ATTRIB` (`tag = "QTY"`, `value = "SL: 15 cái"`) và 1 `MINSERT` lưới `2×2` (`row_count = 2`, `column_count = 2`, `row_spacing = 150.0`, `column_spacing = 250.0`) trỏ vào block bản mã `100×80 mm`.
    - Gọi `convert_dwg_bytes_native` $\to$ xác nhận DXF đầu ra chứa `4` bản sao `LWPOLYLINE` từ `MINSERT` và chứa thực thể `TEXT` có nội dung `"SL: 15 cái"`.
- [ ] **Step 2: Chạy test xác nhận FAIL**
  - Lệnh: `. ".\.tools\Enter-SmartCutEnvironment.ps1"; Set-Location smart-cut-quote-tauri\smart-cut-quote\src-tauri; cargo test --lib commands::dwg_converter`
  - Kỳ vọng: FAIL vì `explode_model_space_inserts` hiện bỏ qua `!ins.is_minsert()` và xóa mất `ATTRIB` gắn kèm `INSERT`.
- [ ] **Step 3: Cài đặt nổ `MINSERT` & trích xuất `ATTRIB` trong `dwg_converter.rs` và `wasm/src/dwg.rs`**
  - Trong `explode_model_space_inserts`:
    - Trước khi xóa `INSERT`, duyệt `ins.attributes` (nếu có) và tạo thực thể `EntityType::Text` tương ứng tại vị trí thế giới (`attr.insert_point`, `attr.value`, `attr.height`, `attr.rotation`, giữ nguyên `layer`) đưa vào ModelSpace.
    - Với `ins.is_minsert()` (`row_count > 1 || column_count > 1`): sinh từng bản sao `Insert` đơn lẻ tại từng ô lưới `(r, c)` có tính tới góc xoay `ins.rotation` và khoảng bước `(c * column_spacing, r * row_spacing)`, giới hạn tổng `<= MAX_EXPLODED_ENTITIES`, rồi gọi `doc.explode_entity` như bình thường.
  - Kiểm tra `dwgConverterService.ts`: trả `displayName` chính xác từ tên file gốc UTF-8 để UI không bao giờ hiển thị tên bị thay dấu gạch dưới từ `sanitize_stem`.
- [ ] **Step 4: Chạy lại Rust test & biên dịch kiểm chứng WASM**
  - Lệnh: `cargo test --lib commands::dwg_converter` và kiểm tra biên dịch `wasm` (`cargo test` trong `wasm/`).
  - Kỳ vọng: PASS 100%.

---

### Task 2: DXF Preprocessor (`INSERT`/`MINSERT`, `Paper_Space`, `$INSUNITS`) & Bộ Quét Chú Thích Mở Rộng (`MLEADER`, `LEADER`, `ATTRIB`, `ACAD_TABLE`)

**Files:**
- Create: `packages/core/src/lib/dxf-converter/cadAnnotationScanner.ts`
- Create: `packages/core/src/lib/dxf-converter/dxfPreprocessor.ts`
- Modify: `packages/core/src/lib/dxf-converter/types.ts`
- Modify: `packages/core/src/lib/dxf-converter/index.ts`
- Test: `smart-cut-quote/src/__tests__/dwgDxfMultipartSmartTriage.test.tsx` (block Test Suite 1)

- [ ] **Step 1: Viết unit tests thất bại cho `cadAnnotationScanner` & `dxfPreprocessor`**
  - Test 1a: DXF chứa `INSERT` xoay `90°`, `INSERT` đối xứng gương (`xScale = -1` có `LWPOLYLINE` chứa `bulge`), và `MINSERT` `2×2` $\to$ `preprocessParsedDxf` nổ ra đủ thực thể với tọa độ & hướng cung `bulge` chính xác, chặn vòng lặp đệ quy vô hạn.
  - Test 1b: DXF có thực thể `inPaperSpace: true` (khung giấy PaperSpace) $\to$ bị loại khỏi `modelGeometryEntities`, không tạo part rác.
  - Test 1c: DXF có `$INSUNITS = 1` (Inch) $\to$ trả `unitInfo = { rawCode: 1, unitName: 'inch', scaleToMm: 25.4, needsConfirmation: true }`, và `scaleDxfEntities` nhân chuẩn mọi điểm/bán kính lên `25.4×`.
  - Test 1d: ASCII DXF chứa `MULTILEADER` (mũi tên trỏ vào `(50, 50)`, text `"THÉP ĐEN 5LY SL: 6"`), `LEADER`, `ATTRIB`, `ACAD_TABLE`, và bảng `TABLES -> STYLE` có font `.VnArial` $\to$ `scanExtendedCadAnnotations` trích xuất đủ `leaderCallouts`, `attribTexts`, `bomTables`, `styleFontMap`.
- [ ] **Step 2: Chạy Vitest xác nhận FAIL**
  - Lệnh: `npx vitest run src/__tests__/dwgDxfMultipartSmartTriage.test.tsx`
- [ ] **Step 3: Cài đặt `cadAnnotationScanner.ts` & `dxfPreprocessor.ts` + cập nhật `types.ts`**
  - Định nghĩa các interface sạch: `CadLeaderCallout`, `CadAttribText`, `CadBomTable`, `DxfUnitInfo`, `PreprocessedDxfResult`.
  - Cài `scanExtendedCadAnnotations(dxfContent: string)` bằng vòng lặp đọc cặp `(groupCode, value)` 1-pass cực nhanh ($O(N)$, không regex backtracking).
  - Cài `preprocessParsedDxf(dxf: DxfDocument, rawContent: string, options?: { applyUnitScale?: boolean })` và `serializeNormalizedDxf(entities, textEntities)` (xuất chuẩn AC1021 `$INSUNITS = 4` giữ `bulge` `42` và layer gốc).
- [ ] **Step 4: Chạy Vitest xác nhận PASS**
  - Kỳ vọng: Toàn bộ test Suite 1 PASS (`0` lỗi TypeScript).

---

### Task 3: Vá 4 Lỗi P0 Cốt Lõi (`textEntities`, `handle-`, Khung Tên / Bảng BOM, `bulge` + `ELLIPSE` + Sát Mép)

**Files:**
- Create: `packages/core/src/lib/dxf-converter/frameAndNoiseFilter.ts`
- Modify: `packages/core/src/lib/dxf-converter/geometryUtils.ts`
- Modify: `packages/core/src/lib/dxf-converter/contourBuilder.ts`
- Modify: `packages/core/src/lib/dxf-converter/dxfParser.ts:94-126`
- Modify: `packages/core/src/lib/dxf-converter/multiPartDetector.ts:550-655, 895-1126`
- Modify: `packages/core/src/services/dxfPartSplitterService.ts:825-1035`
- Modify: `packages/core/src/lib/dxf-converter/converter.ts:272-285`
- Test: `smart-cut-quote/src/__tests__/dwgDxfMultipartSmartTriage.test.tsx` (block Test Suite 2)

- [ ] **Step 1: Viết unit tests thất bại cho cả 4 lỗi P0**
  - Test 2a: DXF chứa 2 part + `TEXT` `"SL: 10"` + `MTEXT` `"{\\fArial;Inox 304\\Pt=2mm}"` $\to$ `analyzeDxfContentForParts` trả về `originalDxfData.textEntities.length === 2` (không rỗng `[]` nữa!).
  - Test 2b: DXF có khung viền A3 (`840×594 mm`) trên layer `0` (hoặc `BORDER`) bao quanh 4 chi tiết rời + ô khung tên góc dưới phải + bảng BOM 3×4 ô $\to$ `frameAndNoiseFilter` loại khung A3 & bảng BOM sang `excludedNoiseItems`, tách chính xác `4` chi tiết con (không nuốt thành 1 khung!).
  - Test 2c: DXF có lỗ hạt đậu (slot `LWPOLYLINE` 4 đỉnh có `bulge = 1`) và 1 chi tiết `ELLIPSE` $\to$ `exteriorPolygon` / `holePolygons` được nội suy cung cong trơn (`>= 16` đỉnh cho slot), chu vi cắt sai số `< 0.5 mm` so với giải tích.
  - Test 2d: DXF có 2 hình chữ nhật `100×60 mm` đặt cách mép nhau `0.5 mm` $\to$ tách đúng thành **2 part** `100×60 mm` (không bị `mergeAdjacentParts` gộp thành 1 hình `200.5×60 mm`!).
- [ ] **Step 2: Chạy Vitest xác nhận FAIL**
- [ ] **Step 3: Cài đặt `frameAndNoiseFilter.ts` và vá 5 file lõi**
  - Thêm `bulgeSegmentToPoints` & `ellipseToPoints` vào `geometryUtils.ts` và nối vào `contourBuilder.ts` + `dxfPartSplitterService.ts`.
  - Mở rộng `ANNOTATION_LAYER_KEYWORDS` trong `dxfParser.ts`, bật gọi `filterOutAnnotationLayers()` trong `dxfPartSplitterService.ts` **sau** `partitionNonCuttingSheetMetalEntities()`.
  - Cài `filterDrawingFramesAndTables(contours, polygons, textEntities)` trong `frameAndNoiseFilter.ts` bảo đảm tấm đục nhiều lỗ thật (diện tích lỗ hoặc thiếu chữ rời ngoài biên con) không bao giờ bị nhận nhầm là khung giấy.
  - Sửa `detectMultipleParts` nhận `rawEntitiesForOriginalData` (chứa đủ `TEXT`/`MTEXT`) để xây `originalDxfData.textEntities` & `leaderCallouts`; đặt mặc định `mergeAdjacentParts: false` trong `MultiPartDetectionConfig`.
- [ ] **Step 4: Chạy Vitest mới + hồi quy toàn bộ test Milestone 1–4**
  - Lệnh: `npx vitest run src/__tests__/dwgDxfMultipartSmartTriage.test.tsx src/__tests__/milestone1CoreGeometryFixes.test.ts src/__tests__/milestone4CypcutZipAndPdfCards.test.tsx`
  - Kỳ vọng: 100% PASS.

---

### Task 4: Bộ Giải Mã Font VN (`TCVN3`/`VNI`), Bộ Đọc Ghi Chú 4 Tầng & Khử Trùng Lặp Hình Học Trong File

**Files:**
- Create: `packages/core/src/services/vnCadFontDecoder.ts`
- Create: `packages/core/src/services/cadTextAnnotationParser.ts`
- Create: `packages/core/src/services/dxfGeometryDeduplicator.ts`
- Modify: `packages/core/src/types/quote.ts:9-80`
- Test: `smart-cut-quote/src/__tests__/dwgDxfMultipartSmartTriage.test.tsx` (block Test Suite 3)

- [ ] **Step 1: Viết unit tests thất bại cho giải mã font, regex chống bẫy, gắn 4 tầng & gộp hình trùng**
  - Test 3a (`vnCadFontDecoder`): Chuỗi TCVN3 `"T«n m¹ kÏm dµy 1.5ly - SL: 25 c¸i"` (font `.VnArial`) $\to$ `"Tôn mạ kẽm dày 1.5ly - SL: 25 cái"`; chuỗi VNI `"Theùp ñen daøy 3ly - SL 8 caùi"` (font `VNI-Times`) $\to$ `"Thép đen dày 3ly - SL 8 cái"`; chuỗi UTF-8 sẵn `"Inox 304 dày 2mm"` giữ nguyên 100%.
  - Test 3b (`cadTextAnnotationParser` — chống bẫy):
    - `"Khoan 4xØ10, Taro M8 x 6 lỗ, Vát 2x45°, R5, KT 200x100"` $\to$ `quantity = undefined`, `thicknessMm = undefined` (`0` dương tính giả!).
    - `"Nhôm 5052 - t=3ly - SL 12 tấm"` $\to$ `quantity = 12`, `thicknessMm = 3`, `materialMatch.status = 'auto_matched'` (`Aluminum / 5052 / 3mm`).
    - `"CT3 dày 7.5mm - x3"` $\to$ `quantity = 3`, `thicknessMm = 7.5`, `materialMatch.status = 'needs_review'` (thiếu độ dày `7.5mm` trong DB chuẩn, giữ nguyên trích dẫn gốc).
  - Test 3c (Gắn nhãn không gian 4 tầng):
    - `MLEADER` mũi tên trỏ vào part 2 thắng text gần hơn của part 1.
    - Tiêu đề vùng `"INOX 304 DÀY 2MM"` phía trên hàng 3 part truyền kế thừa vật liệu/độ dày cho cả 3 part, nhưng part số 3 có ghi chú nội bộ `"t=3mm"` sẽ ghi đè độ dày thành `3mm`.
  - Test 3d (`dxfGeometryDeduplicator`):
    - 8 hình chữ nhật L-bracket giống hệt nhau xoay `0°/90°/180°/270°` + 2 lỗ lệch tâm $\to$ gộp đúng thành `1` nhóm `instanceCount = 8`, `suggestedQuantity = 8`.
    - 2 hình giống nhau nhưng khác độ dày ghi chú (`2mm` vs `5mm`) $\to$ **KHÔNG gộp chung** (giữ thành 2 mã khác vật liệu!).
- [ ] **Step 2: Chạy Vitest xác nhận FAIL**
- [ ] **Step 3: Cài đặt `vnCadFontDecoder.ts`, `cadTextAnnotationParser.ts`, `dxfGeometryDeduplicator.ts` và thêm `cadAnnotationMeta` vào `quote.ts`**
  - Cài đầy đủ bảng map 134 ký tự TCVN3 & VNI NFC.
  - Cài bộ mặt nạ chống bẫy kích thước + regex VN + từ điển đồng nghĩa khớp vào `MaterialStock[]`.
  - Cài `computePartGeometricSignature` (dùng Rotating Calipers 2D Minimum OBB + diện tích/chu vi + danh sách lỗ sắp xếp) và `deduplicateSplitParts`.
- [ ] **Step 4: Chạy Vitest xác nhận PASS**
  - Kỳ vọng: Toàn bộ Suite 3 PASS 100%.

---

### Task 5: Smart Auto-Routing, Hộp Thoại `DwgDxfInspectorModal` (Light Studio) & Tối Ưu `OriginalDxfViewer` / `FileListGrid`

**Files:**
- Create: `smart-cut-quote/src/services/dxfSmartTriageService.ts`
- Create: `smart-cut-quote/src/components/DxfInspector/DwgDxfInspectorModal.tsx`
- Modify: `smart-cut-quote/src/components/SplitPreview/OriginalDxfViewer.tsx`
- Modify: `smart-cut-quote/src/components/Viewer/PartViewer.tsx`
- Modify: `smart-cut-quote/src/components/FileList/FileUploadButton.tsx`
- Modify: `smart-cut-quote/src/pages/FileUpload.tsx`
- Modify: `smart-cut-quote/src/components/FileList/FileListGrid.tsx`
- Test: `smart-cut-quote/src/__tests__/dwgDxfMultipartSmartTriage.test.tsx` (block Test Suite 4 — UI & Routing)

- [ ] **Step 1: Viết component & routing tests thất bại**
  - Test 4a (Smart Auto-Routing — file đơn sạch): Nạp 1 file `.DXF` 1 chi tiết sạch có text `"Inox 304 - t=2mm - SL 5"` $\to$ **KHÔNG mở `DwgDxfInspectorModal`**, đẩy thẳng vào `quoteStore.files` với `quantity === 5`, `materialGroup === 'Stainless Steel'`, `materialThickness === 2`, và `cadAnnotationMeta.materialStatus === 'auto_matched'`.
  - Test 4b (Smart Auto-Routing — file đa chi tiết / khung tên / Inch): Nạp file chứa khung A3 + 4 chi tiết $\to$ tự động mở `DwgDxfInspectorModal`, hiển thị đúng 4 chi tiết tự tích chọn + khung A3 ở mục bỏ chọn; bật/tắt công tắc **"Gộp hình giống nhau"** đổi số dòng tức thì; bấm **"Đưa vào Báo giá"** đẩy đúng số chi tiết & số lượng vào `quoteStore`.
  - Test 4c (`OriginalDxfViewer` highlight fix + `FileListGrid` cache): Kiểm tra `OriginalDxfViewer` nhận khớp cả `handle-10` lẫn `10` và vẽ `textEntities`; kiểm tra nạp 1 file 10 part chỉ gọi `parseDxfFile` đúng **1 lần** trong `FileListGrid`.
- [ ] **Step 2: Chạy Vitest xác nhận FAIL**
- [ ] **Step 3: Cài đặt `dxfSmartTriageService.ts`, `DwgDxfInspectorModal.tsx`, và nâng cấp `OriginalDxfViewer` / `PartViewer` / `FileUpload` / `FileUploadButton` / `FileListGrid`**
  - Bảo đảm giao diện `DwgDxfInspectorModal` đồng bộ 100% **Light Engineering Studio** (`#f8fafc` dot-grid, `#e8eef5` even-odd sheet fill, Frosted White HUD, song ngữ `EN`/`VI`).
  - Hỗ trợ hàng đợi tuần tự `dxfInspectorQueue` khi nạp nhiều file hỗn hợp (file đơn vào thẳng, file đa chi tiết đi qua Modal theo thứ tự `Tệp 1/N`).
  - Bổ sung nút mở lại `DwgDxfInspectorModal` ngay trên `FileListGrid` cho các file đã nạp.
- [ ] **Step 4: Chạy Vitest + `tsc --noEmit` xác nhận PASS**
  - Lệnh: `.\smart-cut-quote\node_modules\.bin\tsc.cmd -p packages\core\tsconfig.json --noEmit`, `.\smart-cut-quote\node_modules\.bin\tsc.cmd -p smart-cut-quote\tsconfig.json --noEmit`, và `npx vitest run src/__tests__/dwgDxfMultipartSmartTriage.test.tsx src/components/FileList/__tests__/fileUploadDragDrop.test.tsx`.

---

### Task 6: Tự Tạo Bộ 4 File Mẫu `.DWG` & `.DXF` Công Nghiệp Thực Tế + Cổng Kiểm Chứng Toàn Trình

**Files:**
- Create: `smart-cut-quote/scripts/generate-dwg-dxf-test-samples.mjs`
- Modify: `smart-cut-quote/src-tauri/src/commands/dwg_converter.rs` (thêm test generator xuất 2 file `.DWG` chuẩn AutoCAD 2018 vào `debug_output/dwg-dxf-multipart-samples/`)
- Test: `smart-cut-quote/src/__tests__/dwgDxfMultipartSmartTriage.test.tsx` (block Test Suite 5 — chạy trực tiếp trên 4 file mẫu thực tế!)

- [ ] **Step 1: Sinh đủ 4 bộ file mẫu vào `debug_output/dwg-dxf-multipart-samples/`**
  1. `Don_Hang_Khung_A3_Nhieu_Do_Day.dwg` (6 chi tiết, khung A3 + BOM, lỗ hạt đậu `bulge`, `ELLIPSE`, đường chấn `BEND_UP`/`BEND_DOWN`, 2 tiêu đề nhóm Inox 304 2mm & Thép đen SS400 5ly, mũi tên `MLEADER`).
  2. `Ban_Ve_Font_TCVN3_Lap_Hinh_Block.dwg` (8 bản mã lặp hình xoay 4 góc + `INSERT` + `MINSERT` + chữ mã hóa TCVN3/VNI + khung giả `*Paper_Space`).
  3. `Ban_Ve_Bay_Ghi_Chu_Gia_Cong.dxf` (3 chi tiết kèm bẫy `DIMENSION`, `4xØ10`, `M8 x 6 lỗ`, `2x45°`, `Nhôm 5052 t=3ly SL 12`, và `CT3 7.5mm SL 3` thiếu trong DB).
  4. `Ban_Ve_Inch_Va_Xep_Sat_Canh.dxf` (`$INSUNITS = 1` Inch + 2 chi tiết xếp cách nhau `0.02"` $\approx 0.5\text{ mm}$).
- [ ] **Step 2: Viết & chạy test E2E tự động đọc trực tiếp cả 4 file mẫu**
  - Xác minh từng mẫu ra đúng số chi tiết, đúng vật liệu/độ dày/số lượng, `0` dương tính giả từ bẫy kích thước, đúng `bulge`/`ELLIPSE`, và chạy thông suốt tiếp sang **Nesting + Báo giá**.
- [ ] **Step 3: Biên dịch lại `wasm` (Web DWG converter) + Chạy Full Verification Gate**
  - Rust `cargo test --lib` (Desktop `src-tauri`) + `cargo test` (`wasm/`) + build lại `smart-cut-wasm` nếu `wasm/src/dwg.rs` thay đổi.
  - `tsc --noEmit` trên `packages/core` và `smart-cut-quote`.
  - Full Vitest suite trên `smart-cut-quote` (`0` failures).
  - Clean `npm run build:web` (`CONSOLE_LOG_COUNT=0`).
  - Cập nhật [PROJECT_STATUS.md](./PROJECT_STATUS.md).

---

## Tự Rà Soát Kế Hoạch (Plan Self-Review)
1. **Độ phủ đặc tả:** Mọi yêu cầu trong [spec-dwg-dxf-multipart-smart-triage.md](./spec-dwg-dxf-multipart-smart-triage.md) (4 lỗi P0, nổ `INSERT`/`MINSERT` cho cả DWG & DXF, giữ `ATTRIB`, lọc `Paper_Space`, `$INSUNITS`, giải mã TCVN3/VNI, quét `MLEADER`/`LEADER`/`ACAD_TABLE`, gắn nhãn 4 tầng, chống bẫy kích thước, khớp từ điển VN vào DB, gộp hình trùng bất biến xoay, Smart Auto-Routing, `DwgDxfInspectorModal` Light Studio, cache `FileListGrid`, và 4 file mẫu tự sinh) đều đã có Task, File cụ thể và bước kiểm thử tương ứng.
2. **Không có placeholder:** Không còn mục mơ hồ `TBD`/`TODO`.
3. **Tính nhất quán kiểu dữ liệu:** Các tên hàm & cấu trúc dữ liệu (`preprocessParsedDxf`, `scanExtendedCadAnnotations`, `filterDrawingFramesAndTables`, `vnCadFontDecoder`, `cadTextAnnotationParser`, `dxfGeometryDeduplicator`, `dxfSmartTriageService`, `DwgDxfInspectorModal`) thống nhất xuyên suốt từ Task 1 đến Task 6 và tương thích ngược với API cũ.
