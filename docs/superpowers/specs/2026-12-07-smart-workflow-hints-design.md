# Design Spec: Smart Hover Tooltips & Context-Aware Workflow Hints (Hướng A)

**Ngày tạo:** 2026-12-07  
**Phạm vi:** `smart-cut-quote` (Desktop Tauri + Web PC; tự tắt hover trên Mobile cảm ứng)  
**Trạng thái:** Chờ người dùng duyệt spec trước khi lập kế hoạch & triển khai

---

## 1. Mục tiêu & Bài toán

Người dùng xưởng cơ khí (chủ xưởng, kế toán báo giá, thợ vận hành CNC) khi mới dùng SmartCut thường gặp 2 rào cản chính:
1. **Chưa rõ tác dụng của các nút kỹ thuật chuyên ngành** (*Phôi lẻ / Đề-xê*, *Tự bù khổ chuẩn*, *Cắt chung đường Co-Edge*, *DXF chuẩn CypCut*, *Tính báo giá* vs *Cập nhật giá vào báo giá*, *Lệnh cắt xưởng PDF*...).
2. **Chưa hình dung liền mạch luồng báo giá 4 bước** (*Tải file lên → Thư viện chi tiết → Tối ưu bố trí → Tổng kết báo giá*) — ví dụ chọn số lượng ở *Thư viện* nhưng chưa biết phải bấm *Tính báo giá* sang *Bố trí (Nesting)* để chốt lượng tôn thực tế rồi mới ra tổng giá.

Giải pháp là hệ thống **Smart Workflow Tooltip** kiểu phần mềm CAD/CAM công nghiệp (SolidWorks / AutoCAD / CypCut):
- Rê chuột dừng ~0.45 giây lên nút chức năng → hiện thẻ mô tả ngắn tác dụng nút đó.
- Rê chuột dừng lên các mục menu chính (**Sidebar**) và thanh bước (**Stepper 4 bước**) → hiện mô tả bước này làm gì **kèm gợi ý "Tiếp theo →"** thích ứng theo trạng thái thực tế của đơn báo giá hiện tại.
- Có công tắc bật/tắt trong **Cài đặt → Công ty**, **mặc định `ON`**.

---

## 2. Kiến trúc & Dữ liệu

### 2.1. Store tùy chọn giao diện — `src/stores/uiPreferencesStore.ts`
- Dùng **Zustand** (đồng nhất với `quoteStore.ts` và `dxfHealingStore.ts`), lưu bền vào `localStorage` tại key `'smartcut_show_workflow_hints_v1'`.
- **Giá trị mặc định:** `showWorkflowHints: true` (khi key chưa tồn tại hoặc không đọc được `localStorage`).
- **API:**
  - `showWorkflowHints: boolean`
  - `setShowWorkflowHints(enabled: boolean): void`
  - `toggleWorkflowHints(): void`
- **Lưu ý an toàn:** Mọi thao tác đọc/ghi `localStorage` đều bọc `try/catch` để không lỗi trong môi trường ẩn danh hoặc jsdom. Không lưu lên server hay SQLite (thuần tùy chọn UX cục bộ trên máy).

### 2.2. Công tắc trong Cài đặt — `src/components/Settings/CompanyTab.tsx`
- Bổ sung 1 khối `Paper variant="outlined"` đặt ngay phía trên thẻ Auto-Crash trong `CompanyTab.tsx`:
  - Tiêu đề: *"Gợi ý thao tác & hướng dẫn quy trình"* / *"Hover Tooltips & Workflow Hints"*
  - `FormControlLabel` + `Switch` (`data-testid="settings-workflow-hints-switch"`)
  - Ghi chú ngắn: giải thích mặc định bật cho người mới, có thể tắt bất cứ lúc nào khi đã quen thao tác.
- Bật/tắt có hiệu lực **ngay lập tức** trên toàn ứng dụng và hiển thị `Snackbar` xác nhận, không cần bấm *Lưu thông tin công ty* hay tải lại trang.

### 2.3. Component dùng chung — `src/components/Common/SmartHintTooltip.tsx`
- Bọc MUI `<Tooltip>` với cấu hình chống rối mắt:
  - `enterDelay={450}`, `enterNextDelay={250}`, `leaveDelay={80}`
  - `disableTouchListener` (trên màn hình cảm ứng Mobile/Tablet không cản thao tác chạm)
  - `arrow`, `maxWidth: 320`, nền tối slate (`#0F172A`), viền nhẹ `#334155`, chữ sáng rõ dễ đọc trên cả nền trắng lẫn vùng canvas.
- **Props:**
  - `hintId?: ActionHintId` — tra cứu từ điển nút chức năng.
  - `workflowNavId?: WorkflowNavId` — tra cứu mô tả + bước tiếp theo động từ `useQuoteWorkflowProgress()`.
  - `fallbackTitle?: string` — nhãn ngắn dự phòng dùng cho nút **chỉ có icon** (ví dụ Sidebar thu gọn trên Tablet hoặc nút icon-only) khi người dùng đã tắt `showWorkflowHints = false`. Nếu `showWorkflowHints === false` và không có `fallbackTitle`, component tắt hoàn toàn `Tooltip` (trả về trực tiếp `children` không overhead).
  - `wrapDisabled?: boolean` — nếu nút con có thể `disabled`, bọc thêm `<span style={{ display: 'inline-flex' }}>` để người dùng vẫn rê chuột xem giải thích tại sao nút tồn tại / khi nào dùng.
  - `placement?: TooltipProps['placement']`
- **2 bố cục hiển thị bên trong thẻ:**
  1. **Action Hint (`hintId`):**
     - Tiêu đề đậm (`13px`)
     - Mô tả 1–2 câu ngắn gọn, thực tế (`12px`, màu `#CBD5E1`)
     - Dòng chân mờ (`10.5px`, `#94A3B8`): *"Tắt gợi ý trong Cài đặt → Công ty"*
  2. **Workflow Hint (`workflowNavId`):**
     - Tiêu đề bước (`13px`, VD: `Bước 2/4 · Thư viện chi tiết`)
     - Mô tả ngắn nhiệm vụ của bước (`12px`)
     - Hộp nổi bật **"Tiếp theo →"** (viền trái xanh `#38BDF8`, nền `rgba(56,189,248,0.10)`): chỉ rõ bước/nút nên bấm kế tiếp theo đúng trạng thái đơn hiện tại
     - Dòng chân mờ: *"Tắt gợi ý trong Cài đặt → Công ty"*

### 2.4. Từ điển song ngữ & Logic Workflow Động — `src/data/workflowHints.ts`
- Module TypeScript thuần (không phụ thuộc React) giúp dễ bảo trì, dịch song ngữ `vi`/`en` và viết unit test 100% nhánh:
  - `interface QuoteWorkflowProgress`:
    ```ts
    export interface QuoteWorkflowProgress {
      totalFiles: number;
      selectedFiles: number;
      missingMaterialCount: number;
      hasNestingResult: boolean;
      hasClient: boolean;
      currentPath: string;
    }
    ```
  - `resolveWorkflowNavHint(navId: WorkflowNavId, progress: QuoteWorkflowProgress, lang: 'vi' | 'en')` xử lý 8 mục điều hướng chính:
    1. `nav.upload` (*Bước 1/4 · Tải file lên*):
       - `totalFiles === 0` → *"Kéo thả DXF/DWG/STEP (hoặc bấm Tải 3 mẫu thử) → Xong bấm **Tiếp tục** sang Thư viện."*
       - `totalFiles > 0` → *"Đã có N chi tiết → Sang **Thư viện** để gán vật liệu, độ dày & số lượng."*
    2. `nav.library` (*Bước 2/4 · Thư viện chi tiết*):
       - `totalFiles === 0` → *"Chưa có chi tiết nào → Vào **Tải file lên** (hoặc bấm Vẽ Part Mới / Từ ảnh chụp) trước."*
       - `missingMaterialCount > 0` → *"Gán vật liệu, độ dày & số lượng cho N chi tiết còn thiếu → Sau đó bấm **Tính báo giá** để sang Bố trí chốt giá tôn."*
       - Đã đủ vật liệu & `!hasNestingResult` → *"Đã đủ vật liệu! Bấm nút xanh **Tính báo giá** để sang **Bố trí (Nesting)** tính lượng tôn thực tế & tổng giá."*
       - Đã đủ vật liệu & `hasNestingResult` → *"Có thể sửa lại số lượng/công đoạn tại đây, sau đó chạy lại **Bố trí** để cập nhật giá mới."*
    3. `nav.nesting` (*Bước 3/4 · Tối ưu bố trí cắt*):
       - `totalFiles === 0` → *"Cần nạp file ở **Tải file lên** và gán vật liệu ở **Thư viện** trước khi xếp phôi."*
       - `!hasNestingResult` → *"Chọn khổ tôn chuẩn (hoặc bật **Dùng phôi lẻ / Đề-xê**) → Bấm **Tính lại** để xếp phôi tối ưu."*
       - `hasNestingResult` → *"Kiểm tra hiệu suất & tôn dư → Bấm **Cập nhật giá vào báo giá** hoặc **Tiếp tục** sang **Tổng kết** để xuất PDF."*
    4. `nav.summary` (*Bước 4/4 · Tổng kết báo giá*):
       - `totalFiles === 0` → *"Chưa có dữ liệu đơn → Bắt đầu từ **Tải file lên** để tạo báo giá mới."*
       - `!hasClient` → *"Chọn khách hàng, kiểm tra chiết khấu/VAT/QR → Bấm **Lưu & Xuất PDF** hoặc **Copy Zalo**."*
       - `hasClient` → *"Rà soát tổng tiền → Bấm **Lưu & Xuất PDF**, **Xuất Excel**, hoặc **Lệnh cắt xưởng PDF**."*
    5. `nav.dashboard` (*Bảng điều khiển*): Xem lịch sử báo giá, công việc xưởng → bấm **Tạo báo giá mới** để bắt đầu đơn mới.
    6. `nav.cad` (*Mini CAD 2D*): Vẽ mới hoặc sửa nhanh bản vẽ DXF → vẽ xong bấm **Kiểm tra part** để đưa thẳng vào báo giá.
    7. `nav.reports` (*Báo cáo*): Thống kê doanh thu, vật tư tiêu thụ & tỷ lệ chốt đơn theo thời gian.
    8. `nav.settings` (*Cài đặt*): Cấu hình bảng giá vật tư, máy cắt/chấn, công đoạn phụ, thông tin xưởng & bật/tắt gợi ý này.

---

## 3. Phạm vi phủ các màn hình & nút chức năng

| Khu vực / Trang | Các thành phần được gắn `<SmartHintTooltip>` |
| :--- | :--- |
| **Sidebar** (`Sidebar.tsx`) | Toàn bộ 7 mục menu (`workflowNavId`, giữ `fallbackTitle={item.label}` khi rail thu gọn). |
| **Stepper 4 bước** (`Stepper.tsx`) | Cả 4 bước *Tải lên → Thư viện → Bố trí → Tổng kết* (`workflowNavId`). |
| **Header** (`Header.tsx`) | Nút *Góp ý*, *Tài khoản*, *Đồng bộ/Local-First*. |
| **Dashboard** (`Dashboard.tsx`) | *Tạo báo giá mới*, *Tải 3 chi tiết mẫu*, *Mở Mini CAD*. |
| **FileUpload** (`FileUpload.tsx`) | *Chọn file DXF/DWG/STEP*, *Tải 3 chi tiết mẫu*, *Vẽ part mới*, *Từ ảnh chụp*, *Tiếp tục sang Thư viện*. |
| **PartLibrary** (`PartLibrary.tsx`) | *Quay lại*, *Vẽ part mới*, *Từ ảnh chụp*, *Chế độ xuất DXF chuẩn CypCut*, *Xuất ZIP DXF*, *Sửa giá*, *Gán vật liệu hàng loạt*, *Tính báo giá*. |
| **Nesting** (`Nesting.tsx`) | *Khổ tôn chuẩn*, *Dùng phôi lẻ / Đề-xê*, *Tự bù khổ chuẩn*, *Chế độ Nhanh / Tối ưu kỹ*, *Hướng tôn / Góc xoay*, *Cắt chung đường Co-Edge*, *Thông số kỹ thuật nâng cao*, *Tính lại*, *Cập nhật giá vào báo giá*, *Xuất DXF*, *Mở trong MiniCAD*, *Lệnh cắt xưởng (PDF)*, *Lưu làm đề-xê*, *Tiếp tục*. |
| **Summary** (`Summary.tsx`) | *Lưu & Xuất PDF*, *Copy báo giá Zalo*, *Xuất Excel*, *Lệnh cắt xưởng PDF*, *Sửa bảng giá chi tiết*. |
| **Mini CAD** (`MiniCad.tsx`) | **Chỉ 4 nút cầu nối báo giá** theo lựa chọn đã chốt: *Lưu DXF (Save/Save As)*, *Xuất bản sao DXF / DXF+*, *Quay về báo giá*, *Kiểm tra part / Kiểm tra thay đổi* (và nút *Plot / Xuất PDF* nếu tách riêng) — **giữ nguyên toàn bộ tooltip phím tắt kiểu AutoCAD** của các công cụ vẽ/chỉnh sửa. |

---

## 4. Những thứ KHÔNG làm (YAGNI)

- Không làm popup Guided Tour / che mờ màn hình cưỡng bức khi mới vào app.
- Không thay đổi hay ghi đè tooltip phím tắt vẽ/chỉnh sửa sẵn có trong `CadRibbon` của Mini CAD.
- Không thêm bảng mới vào SQLite hay API mới lên `license-server`.
- Không thay đổi bất kỳ `data-testid` hay logic nghiệp vụ báo giá/nesting nào đã có.

---

## 5. Chiến lược kiểm thử & xác minh

1. **Unit tests (`src/data/__tests__/workflowHints.test.ts`):**
   - `uiPreferencesStore` mặc định `showWorkflowHints === true`, bật/tắt đồng bộ `localStorage` chính xác.
   - `resolveWorkflowNavHint` trả đúng gợi ý "Tiếp theo →" trên đủ mọi tổ hợp trạng thái (chưa có file, thiếu vật liệu, chưa nesting, đã nesting, đã chọn khách) ở cả `vi` và `en`.
   - Mọi `ActionHintId` đều có đầy đủ `title` và `description` ở cả `vi` và `en` (không bỏ sót chuỗi rỗng).
2. **Component & Integration tests (`src/components/Common/__tests__/SmartHintTooltip.test.tsx`):**
   - Hover vào nút với mặc định `ON` hiển thị đúng thẻ mô tả (và hộp `Tiếp theo →` cho `workflowNavId`).
   - Tắt công tắc `settings-workflow-hints-switch` trong `CompanyTab` → tooltip nút thường không còn hiển thị, trong khi nút icon-only có `fallbackTitle` vẫn hiển thị tên ngắn.
3. **Regression & Build check:**
   - `npx tsc --noEmit` = 0 lỗi.
   - Chạy lại các test UI hiện có (`webSaasUiGate`, `webGuestModeFlow`, `webPhoneTrialFlow`) bảo đảm 100% không vỡ test cũ.
   - `npm run build:web:plain` build sạch không lỗi.
