# Đặc tả Thiết kế: Tích hợp Photo-to-2D-CAD vào SmartCut Quote & MiniCAD

- **Ngày tạo:** 2026-11-25
- **Phạm vi dự án:** `smart-cut-quote-tauri/smart-cut-quote`
- **Nguồn thuật toán kiểm chứng:** `photo-to-cad-lab/src/core/` (MVTec HALCON v3 `Inside-Out Select='first'` + `Closed 360° Polar DP Seam` + FreeCAD `@salusoft89/planegcs` WASM 2D Constraint Solver — đã nghiệm thu `22/22` tests PASS)
- **Trạng thái:** Chờ người dùng duyệt Spec để chuyển sang `writing-plans`

---

## 1. Mục tiêu & Giới hạn Phạm vi (Goals & Non-Goals)

### Mục tiêu
1. Cho phép người làm báo giá chuyển đổi nhanh **1 hoặc hàng đợi nhiều ảnh chụp phôi thực tế** (`.jpg`, `.jpeg`, `.png`, `.webp`, `.heic`, `.heif` khách gửi qua Zalo hoặc chụp tại xưởng) thành chi tiết báo giá chuẩn `mm` hoặc bản vẽ CAD 2D chỉnh sửa được ngay trong SmartCut Quote.
2. Kết hợp linh hoạt hai luồng đầu ra trong cùng một hộp thoại **Photo-to-CAD Queue**:
   - **"Thêm thẳng vào Báo giá"** (1-click khi tỷ lệ `mm` đã được xác thực bằng bảng chuẩn ArUco hoặc 1 kích thước thước kẹp thực tế).
   - **"Mở trong MiniCAD (`/cad`)"** để chỉnh sửa hình học/kích thước chuyên sâu bằng bộ công cụ CAD 2D trước khi đẩy về báo giá (đồng thời có nút **Import Ảnh** ngay trên thanh `CadRibbon` của MiniCAD).
3. Đảm bảo **0 KB tải thêm lúc khởi động ứng dụng**, không làm khựng giao diện khi kéo-thả hàng đợi nhiều ảnh độ phân giải cao, và tương thích 100% với quy trình build Tauri + `scripts/obfuscate.mjs`.

### Không nằm trong phạm vi (Non-Goals — YAGNI)
- Không tạo trang menu riêng trên Sidebar chính (tích hợp gọn vào `/upload`, `/library` và `/cad`).
- Không dùng mô hình AI/LLM chạy local hay gọi API đám mây (100% chạy offline nội bộ bằng thuật toán thị giác máy công nghiệp + `PlaneGCS` WASM).
- Không tự động đoán mò tỷ lệ `mm` để báo giá khi ảnh chụp chay không có bảng ArUco và chưa nhập kích thước chuẩn.

---

## 2. Kiến trúc Module & Đóng gói Lazy Web Worker (`src/features/photo-to-cad/`)

### 2.1. Cấu trúc thư mục
```text
smart-cut-quote/src/features/photo-to-cad/
├── core/                         # Bộ lõi thị giác máy & CAD 2D thuần TypeScript (từ photo-to-cad-lab)
│   ├── calibration/              # arucoDict.ts, homography.ts, arucoDetector.ts, browserImageLoader.ts
│   ├── vision/                   # coarseRoi.ts, subpixelEdges.ts (HALCON v3), segmentPart.ts, tracePipeline.ts
│   ├── primitives/               # fitPrimitives.ts (GlobFit + MAD-trimmed TLS + G1 fillet + slot)
│   ├── cad-solver/               # designIntent.ts, planeGcsSolver.ts (@salusoft89/planegcs WASM)
│   ├── dxfWriter.ts              # Xuất AC1015 ($INSUNITS=4), tách sạch Layer 0 [CUT] & Layer DIM [NON-CUT]
│   └── types.ts                  # Kiểu dữ liệu dùng chung giữa Main Thread & Web Worker
├── worker/
│   ├── photoCad.worker.ts        # Web Worker nạp WASM PlaneGCS & chạy traceWorkshopPhoto tuần tự
│   └── photoCadWorkerClient.ts   # Hàng đợi bất đồng bộ (cancellation, re-trace khi đổi thước kẹp)
├── bridge/
│   ├── photoCadQuoteBridge.ts    # Lưu DXF Layer 0 qua create_cad_part_copy -> processAndSplitDxfFiles -> quoteStore
│   └── photoCadMiniCadBridge.ts  # Mở tab mới trong MiniCAD (/cad) kèm Layer 0 [CUT] + Layer DIM [NON-CUT]
└── components/
    ├── PhotoToCadButton.tsx      # Nút mở hộp thoại cho /upload và /library
    ├── PhotoToCadModal.tsx       # Hộp thoại chính hỗ trợ Hàng đợi nhiều ảnh (Queue)
    ├── PhotoQueueStrip.tsx       # Cột danh sách ảnh trong Queue + trạng thái từng ảnh
    └── PhotoOverlayCanvas.tsx    # Khung xem Ảnh gốc + Viền Overlay / Bản vẽ 2D + Chấm đo 2 điểm
```

### 2.2. Tương thích Vite Build, Tauri WebView2 & `javascript-obfuscator`
- **Dependencies bổ sung vào `smart-cut-quote/package.json`:**
  - `@salusoft89/planegcs: "^1.3.0"` (`~845 KB` WASM, `0` dependency phụ thuộc).
  - `exifr: "^7.1.3"` (đọc hướng xoay EXIF ảnh iPhone/Android chụp dọc).
- **Tách chunk WASM trong `vite.config.ts`:**
  - Cấu hình `build.rollupOptions.output.manualChunks` gom `@salusoft89/planegcs` vào chunk riêng `vendor-planegcs-[hash].js` và cấu hình `worker.format = 'es'`.
  - Chỉ khởi tạo `new Worker(new URL('./photoCad.worker.ts', import.meta.url), { type: 'module' })` khi người dùng thực sự mở `PhotoToCadModal` → lúc khởi động SmartCut Quote tốn **0 KB** JS/WASM tăng thêm.
- **Bảo vệ bước Obfuscate trong `scripts/obfuscate.mjs`:**
  - Bỏ qua các file `vendor-planegcs-*.js` (thư viện mã nguồn mở Emscripten glue — nếu chạy `controlFlowFlattening` lên Emscripten glue sẽ gây chậm build hoặc lỗi định vị `.wasm`), trong khi toàn bộ code nhận diện ảnh HALCON v3, bộ giải ý đồ thiết kế và cầu nối báo giá vẫn được obfuscate đầy đủ như hiện tại.

---

## 3. Điểm chạm Giao diện & Luồng Hàng đợi nhiều ảnh (`Multi-Photo Queue`)

```mermaid
flowchart LR
    U1["Trang /upload & /library<br/>Nút 'Từ ảnh chụp'"] --> M["PhotoToCadModal<br/>(Hàng đợi 1..N ảnh)"]
    U2["Kéo-thả file (tauri://file-drop)<br/>.jpg/.png/.webp/.heic"] --> M
    U3["MiniCAD (/cad) Ribbon<br/>Nút 'Import Ảnh'"] --> M
    M --> W["photoCad.worker.ts<br/>(HALCON v3 + PlaneGCS WASM)"]
    W --> M
    M -- "Đã chuẩn tỷ lệ (ArUco / Thước kẹp)" --> Q["Thêm thẳng vào Báo giá<br/>(quoteStore + Tự chuyển ảnh kế)"]
    M -- "Mọi trạng thái tỷ lệ" --> C["Mở tab mới trong MiniCAD (/cad)<br/>(Chỉnh sửa CAD -> Thêm vào Báo giá)"]
```

### 3.1. Ba điểm kích hoạt
1. **Trang Upload (`FileUpload.tsx`) & Thư viện Part (`PartLibrary.tsx`):**
   - Đặt `<PhotoToCadButton origin="/upload" />` (và `origin="/library"`) ngay cạnh `<NewPartButton />` và `<FileUploadButton />`.
2. **Kéo-thả trực tiếp (`tauri://file-drop`) tại `FileUpload.tsx`:**
   - Mở rộng bộ lọc nhận file kéo-thả để phân loại tự động trong cùng một lần thả:
     - Nhóm `.dxf`, `.dwg`: giữ nguyên 100% luồng `handleDroppedFiles` hiện hữu.
     - Nhóm `.jpg`, `.jpeg`, `.png`, `.webp`, `.heic`, `.heif`: đọc dữ liệu ảnh qua `@tauri-apps/plugin-fs` (`readFile`), mở `PhotoToCadModal` và nạp toàn bộ danh sách ảnh vừa thả vào Queue.
3. **Trong MiniCAD (`MiniCad.tsx` & `CadRibbon.tsx`):**
   - Thêm nút **"Import Ảnh"** trên tab `Home` của `CadRibbon`. Khi mở từ trong `/cad`, hành động chính của hộp thoại là **"Đưa vào bản vẽ hiện tại / Mở Tab CAD mới"**.

### 3.2. Vòng đời từng ảnh trong Hàng đợi (`QueueItem`)
Mỗi ảnh trong hàng đợi giữ cấu hình độc lập (`calibration`, `traceParams`, `quantity`, `result`, `status`):
1. `queued` → `processing`: Worker tự động chạy lần lượt từng ảnh ngay khi thả vào hàng đợi (mặc định thử dò bảng chuẩn `aruco-auto` trước; nếu không thấy đủ 4 mã ArUco sẽ dò biên phôi ở chế độ chờ thước kẹp `manual-reference`).
2. Sau khi Worker trả kết quả (`~80–150 ms/ảnh`):
   - Nếu tìm thấy bảng ArUco (`calibrated-aruco`): gắn nhãn xanh **`✅ Đã chuẩn ArUco`** — sẵn sàng thêm ngay vào báo giá.
   - Nếu là ảnh chụp chay (`estimated-uncalibrated`): gắn nhãn vàng **`⚠️ Cần nhập 1 kích thước`** — con trỏ tự động đặt sẵn vào ô `Rộng (mm)` để người dùng gõ số đo thước kẹp và bấm `Enter` (re-trace lại tức thì trong `< 60 ms` để chuyển sang **`✅ Đã chuẩn thước kẹp`**).
3. Khi người dùng bấm **"Thêm vào Báo giá"** trên ảnh hiện tại:
   - Đánh dấu ảnh đó là **`✔ Đã thêm vào báo giá`** và **tự động chuyển chọn sang ảnh kế tiếp đang chờ** trong hàng đợi.
   - Có thêm nút tiện ích **"Thêm tất cả ảnh đã chuẩn (`K` ảnh)"** khi người dùng chụp hàng loạt phôi trên bảng ArUco A4.

---

## 4. Cầu nối Dữ liệu & Chốt chặn An toàn Tỷ lệ (`Scale Safety Gate`)

### 4.1. Chốt chặn an toàn tỷ lệ (`Scale Safety Gate`)
- Điều kiện mở khóa nút **"Thêm vào Báo giá"**:
  `scaleStatus === 'calibrated-aruco' || scaleStatus === 'calibrated-manual'` (đã nhận diện bảng ArUco HOẶC người dùng đã nhập giá trị `> 0 mm` cho `Rộng` / `Cao` / `Đo 2 điểm`).
- Khi `scaleStatus === 'estimated-uncalibrated'`:
  - Nút **"Thêm vào Báo giá"** bị vô hiệu hóa kèm dòng giải thích trực quan ngay cạnh nút: *"Chưa có tỷ lệ thực tế — hãy nhập 1 kích thước thước kẹp (Rộng/Cao) hoặc chụp cùng bảng ArUco để tính giá chính xác."*
  - Nút **"Mở trong MiniCAD"** vẫn hoạt động bình thường để người dùng mở sang môi trường CAD chỉnh tay / dùng lệnh `Scale` hoặc `Align` sau; khi mở sang MiniCAD sẽ hiển thị banner nhắc *"Bản vẽ từ ảnh chưa hiệu chuẩn tỷ lệ (0.15 mm/px) — vui lòng kiểm tra kích thước trước khi báo giá."*

### 4.2. Cầu nối 1 — Đẩy thẳng vào Báo giá (`photoCadQuoteBridge.ts`)
1. Gọi `writeCadDxf(primitives, report, { includeDimensions: false, autoLevelDxf: true, partName })` để sinh nội dung DXF **chỉ gồm các đường cắt khép kín trên Layer `0`** (tuyệt đối không xuất các đoạn thẳng gióng kích thước hay mũi tên của Layer `DIM` vào file báo giá để tránh bộ phân tích biên dạng báo nhầm hở mạch `hasOpenContours`).
2. Gọi Tauri command có sẵn `invoke('create_cad_part_copy', { requestId, content })` để lưu file `.dxf` quản lý nội bộ và kiểm tra toàn vẹn đọc lại (`result.content === content`).
3. Đưa đường dẫn `result.path` qua `processAndSplitDxfFiles([result.path])` (cùng đường ống chuẩn của `FileUpload.tsx` nên hỗ trợ đầy đủ `LWPOLYLINE` có `bulge` bo góc, `SLOT`, `CIRCLE`, tự tính chính xác diện tích trừ lỗ, chu vi cắt, `pierceCount`, `partPolygon`).
4. Cập nhật tên hiển thị theo tên ảnh gốc (`<ten-anh>.dxf`), gán `quantity` theo số lượng người dùng nhập trong hộp thoại, và đẩy vào `useQuoteStore` (`addFiles` + `addDxfAnalysisResults`).

### 4.3. Cầu nối 2 — Đẩy sang MiniCAD (`photoCadMiniCadBridge.ts` & `partDocument.ts`)
1. Sinh nội dung DXF đầy đủ cả Layer `0` (`[CUT]`) và Layer `DIM` (`[NON-CUT]` kích thước kiểm tra, đã khử đè nhãn bằng PAV).
2. Lưu bản sao qua `create_cad_part_copy` và nạp qua `inspectForgivingDxf` vào một tab bản vẽ mới trong `workspaceSession.ts` (`openCadFromQuote(origin)` / `createCadDrawing()`), thiết lập:
   - Các thực thể trên Layer `0` mang màu cắt chuẩn của MiniCAD (`#a4e7c2`).
   - Các thực thể kích thước trên Layer `DIM` được gắn `cncIntents = 'non-cut'` trong `auxDoc` để tự động loại trừ khi cắt CNC / tính báo giá.
3. **Nâng cấp tương thích đường cong trong `src/components/mini-cad/partDocument.ts`:**
   - Hiện tại hàm `edges()` và `validate()` trong `partDocument.ts` chỉ nối thẳng các đỉnh `POLYLINE` (bỏ qua hệ số cong `bulge`) và từ chối thực thể `ARC`.
   - Cập nhật `partDocument.ts` hỗ trợ thực thể `ARC` và nội suy các cạnh `POLYLINE` có `|bulge| > 1e-7` thành chuỗi đoạn thẳng mịn (sai số dây cung `sagitta <= 0.02 mm`, giới hạn an toàn số đoạn) khi xây dựng `ScratchPart` — giúp các chi tiết có góc bo `R` (`001.jpg`), lỗ rãnh `SLOT` (`004.jpg`) và chạc cong (`005.jpg`) khi chỉnh sửa xong trong MiniCAD bấm **"Thêm vào báo giá"** hoạt động trơn tru 100% và giữ nguyên biên dạng cong chính xác.

---

## 5. Xử lý Lỗi & Trường hợp Biên (Error Handling)

- **Ảnh không tách được phôi / nền quá nhiễu (`outerCount === 0`):** Hiển thị trạng thái lỗi rõ ràng trên item đó trong Queue kèm gợi ý tăng độ tương phản nền hoặc chuyển sang vẽ tay trong MiniCAD; các ảnh còn lại trong Queue vẫn xử lý bình thường.
- **Chi tiết uốn / hàn 3D (như `005.jpg`):** Hiển thị hộp cảnh báo màu cam ngay trong hộp thoại (*"Phát hiện chi tiết có chiều cao/gờ 3D: bản vẽ chỉ trích xuất hình chiếu mặt trên 2D"*), không khóa thao tác người dùng.
- **Định dạng ảnh `.heic/.heif` trên Windows:** Thử giải mã qua trình duyệt WebView2 (`createImageBitmap` / `<img decode>`); nếu Windows máy khách thiếu HEVC/HEIF codec hệ thống, thông báo rõ *"Máy chưa cài tiện ích đọc ảnh HEIC của Windows — vui lòng lưu/gửi qua Zalo dạng JPG hoặc PNG"* thay vì báo lỗi chung chung.
- **Đóng hộp thoại giữa chừng / Đổi báo giá (`draftSessionId`):** Hủy các tác vụ đang chờ trong `photoCadWorkerClient` khi đóng Modal (tránh rò rỉ bộ nhớ ảnh full-res) và kiểm tra khớp `draftSessionId` trước khi ghi vào `quoteStore`.

---

## 6. Kế hoạch Kiểm thử & Nghiệm thu (Verification Plan)

1. **Kiểm thử Đơn vị & Độ chính xác Đo lường (`photo-to-cad` unit suite trong Vitest):**
   - Benchmark bảng ArUco A4 & L-Square nghiêng phối cảnh (`100 × 60 mm`, lỗ `Ø20 mm`) đạt sai số `<= ±0.40 mm`.
   - Benchmark số đo thước kẹp thực tế trên ảnh xưởng (`002.jpg @ 183.0 mm` → `ID = 120.00 mm`, thô `120.21 mm`; `004.jpg @ 146.5 mm` → `H = 196.57 mm`, `Bore = 80.00 mm`, thô `80.34 mm`).
   - Kiểm tra `Scale Safety Gate`: từ chối `addPhotoItemToQuote` khi `scaleStatus === 'estimated-uncalibrated'`, cho phép ngay khi `calibrated-manual` hoặc `calibrated-aruco`.
2. **Kiểm thử Tích hợp Cầu nối (`QuoteStore` & `MiniCAD`):**
   - Đẩy Queue 3 ảnh vào `useQuoteStore`: xác minh `hasOpenContours === false`, đúng `quantity`, diện tích `area`, chu vi cắt `cutLength`, số lỗ đục `pierceCount`, không lọt bất kỳ đường `DIM` nào vào biên cắt.
   - Mở ảnh có góc bo `R` (`001.jpg`) và rãnh `SLOT` (`004.jpg`) vào `MiniCAD` rồi chạy `preparePartDocument` (`quoteBridge.ts`): xác minh pass `validate()`, giữ đúng diện tích & chu vi đường cong.
3. **Cổng Kiểm định Toàn Hệ thống (`Zero Regression Gates`):**
   - `npx tsc --noEmit`: `0` lỗi TypeScript.
   - `npx vitest run`: toàn bộ `83+` test suites hiện hữu của SmartCut Quote + các test suites mới của Photo-to-CAD đạt **`100% PASS`**.
   - `npm run build`: chạy trọn vẹn `tsc && vite build && node scripts/obfuscate.mjs` (`exit 0`), xác nhận chunk `vendor-planegcs` và file `.wasm` đóng gói đúng trong `dist/assets/`.
   - Kiểm tra trực quan giao diện thực tế (`1440×900`): mở hộp thoại từ `/upload`, nạp hàng đợi ảnh mẫu `001..005.jpg`, nhập thước kẹp, đẩy vào danh sách báo giá và mở sang MiniCAD không có lỗi console hay tràn khung hình.
