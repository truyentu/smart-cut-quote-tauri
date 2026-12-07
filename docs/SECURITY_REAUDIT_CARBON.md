# Báo Cáo Kiểm Toán Bảo Mật Độc Lập Trước Đóng Gói Thương Mại (Fresh-Eyes Pre-Production Re-Audit) — SmartCut

- **Ngày kiểm toán:** 2026-11-26
- **Phạm vi kiểm toán:**
  1. **Tauri v2 & Rust Backend:** `smart-cut-quote/src-tauri` (`tauri.conf.json`, `capabilities/default.json`, `build.rs`, `Cargo.toml`, `src/lib.rs`, `src/commands/*.rs`, `src/license/*.rs`, `src/nesting_engine/*.rs`, `migrations/*.sql`)
  2. **Frontend React & Core Library:** `smart-cut-quote/src`, `packages/core/src`, `smart-cut-quote/vite.config.ts`, `smart-cut-quote/vitest.config.ts`, `smart-cut-quote/scripts/obfuscate.mjs`
  3. **Cloudflare License & Feedback Server + Admin Tooling:** `license-server/` (`wrangler.toml`, `src/index.ts`, `src/lib/*`, `src/handlers/*`, `migrations/*`, `scripts/admin-ui.mjs`) & `license-admin-desktop/`
  4. **Hạ tầng Cloudflare Production thực tế:** Kiểm chứng trực tiếp qua Computer Use (`windows-desktop-use`) trên Cloudflare Dashboard (`Workers & Pages → smartcut-license`, `D1 → smartcut_license`) và kiểm tra phản hồi HTTPS từ bên ngoài (`https://smartcut-license.truyentungoc.workers.dev`).
- **Phương pháp thực hiện:** Zero-Trust Fresh-Eyes Code Review (không mặc định tin kết luận `PASS` trong `docs/SECURITY_AUDIT_2026-11-25.md`) + Thực nghiệm kiểm thử an toàn (`cargo test`, `vitest`, `npm audit --omit=dev`, kiểm tra HTTP headers) + Rà soát chéo độc lập đa tầng (`DeepInvestigator` + `brand-code-reviewer`).
- **Tuân thủ nguyên tắc an toàn:** 100% **Read-only Audit** đối với mã nguồn dự án và cấu hình Cloudflare; không in bất kỳ secret, private key, admin token, `.dev.vars` hay full license key nào; đã giải phóng quyền điều khiển màn hình qua `ControlStatus(release=true)`.

---

## 1. Kết Luận Tổng Quan (Production Release Readiness Verdict)

> **KẾT LUẬN: `NO-GO` — CHƯA ĐỦ ĐIỀU KIỆN ĐÓNG GÓI THƯƠNG MẠI PRODUCTION.**
>
> Mặc dù đợt vá ngày `2026-11-25` đã xử lý tốt nền tảng mật mã Ed25519 JWT, SQL nguyên tử `addMachineIfUnderLimit`, so sánh hằng thời gian `ADMIN_SECRET`, tham số hóa SQLite chống SQL Injection và chống Excel Formula Injection (`exceljs`), đợt rà soát độc lập Zero-Trust lần này phát hiện **1 Critical, 8 High (trong đó có 3 lỗi hồi quy/vận hành nghiêm trọng làm gãy tính năng cốt lõi hoặc có thể gây gián đoạn toàn máy chủ), 7 Medium, 3 Low và 6 khuyến nghị Hardening** bắt buộc xử lý trước khi xuất bản bộ cài thương mại.

| Phân loại | Số lượng | Tóm tắt các phát hiện chính |
| :--- | :---: | :--- |
| **Critical** | **1** | `CRIT-01`: Hàm `isLicenseBlocking()` tại `licenseService.ts:40-44` đang bị gán cứng `return false; // TODO: restore after testing`, làm tê liệt hoàn toàn cổng khóa bản quyền trên UI; đồng thời `ActivationDialog.tsx:66` làm kẹt cứng người dùng Trial khi bấm nút Kích hoạt. |
| **High** | **8** | `HIGH-01`: `DOMPurify` tại `SvgViewer.tsx:73-77` xóa thuộc tính `href` của `<use href="#item_...">`, làm trắng kết quả Nesting đơn tấm (`sparrow`).<br>`HIGH-02`: Hồi quy `fs:scope` (`capabilities/default.json:16-23`) + lệch sự kiện Tauri v2 (`FileUpload.tsx:143`) làm hỏng Kéo-Thả DXF/Ảnh và lỗi `forbidden path` khi chạy lại Nesting cho báo giá đã lưu (`nestingService.ts:273`).<br>`HIGH-03`: Ghi KV `RATELIMIT.put()` trước kiểm tra ngưỡng & thiếu `try/catch` trên gói Workers Free (`1.000 KV writes/ngày`) gây nguy cơ sập `HTTP 500` toàn cục + thiếu `bodyLimit` trước `c.req.json()`.<br>`HIGH-04`: Cloudflare `Preview URLs` (`*-smartcut-license.truyentungoc.workers.dev`) đang bật công khai các bản deploy cũ chạy `hono@4.12.14` (dính CVE `GHSA-h7mg-cq63-vhpq` bypass `/admin/*`) gắn cùng D1 & Secrets thật.<br>`HIGH-05`: `.tools/Enter-SmartCutEnvironment.ps1:11-13` gán cứng `LICENSE_FAIL_CLOSED_ON_VERIFY_ERROR='true'` & `SMARTCUT_RELEASE_CHANNEL='dev'`, xóa bỏ hoàn toàn chế độ Offline Grace và làm fail integration tests Rust.<br>`HIGH-06`: Nhiều đường vượt rào Offline Trial (`storage.rs`, `protected_store.rs`, `scheduler.rs`) & đổi công thức `hardware::fingerprint()` không có nhánh tương thích ngược.<br>`HIGH-07`: `POST /feedback` (`feedback.ts:107`) không ép đuôi `.dxf` cho `dxf_name`, cho phép gửi file mang đuôi nguy hiểm (`.hta`/`.bat`/`.cmd`/`.html`) tới Telegram & ứng dụng `SmartCut License Admin`.<br>`HIGH-08`: Lỗ hổng CSRF trên `license-server/scripts/admin-ui.mjs:60-96` + `"csp": null` và nguy cơ rò rỉ `ADMIN_SECRET` khi thay đổi `server_url` trong `license-admin-desktop`. |
| **Medium** | **7** | `MED-01`: `dwg_converter.rs` thiếu timeout tiến trình ODA, thiếu chặn kích thước `input.dxf` sau giải nén (DWG bomb OOM), trả thừa chuỗi lớn qua IPC, không dọn `%TEMP%\scq-dwg-*` & thiếu binary `ODAFileConverter.exe`.<br>`MED-02`: Đường dẫn UNC (`\\host\share\*.dxf`), `\\?\`, NTFS Junction (`0x400`) và NTFS ADS (`:`) chưa bị chặn đồng bộ trong `validate_dxf_path` (`lib.rs:22-81`) — nguy cơ rò rỉ Net-NTLMv2 hash qua SMB.<br>`MED-03`: `commands/license.rs:40,53` & `scheduler.rs:59` lưu `resp.expires_at` chưa ký thay vì `claims.exp`; `license_deactivate` không giải phóng slot máy trên server; `guard.rs` không so sánh `now_ts()` với `trial_end`/`lease_exp` khi máy bật 24/7.<br>`MED-04`: Thiếu bảng `quote_revisions` trong `lib.rs:get_migrations()`, lệch schema `tasks`, và bẫy crash khởi động nếu nạp thô `010_add_quote_revisions.sql:17` (`duplicate column name: validity_days`).<br>`MED-05`: `backup.rs:302-328` xóa file `-wal`/`-shm` trước khi xóa/thay thế `live_db`, có nguy cơ làm mất dữ liệu WAL nếu `live_db` đang bị khóa bởi Windows (`OS error 32`).<br>`MED-06`: Rủi ro đóng gói từ `scripts/obfuscate.mjs` chạy `controlFlowFlattening` lên toàn bộ bundle vendor khổng lồ chưa kiểm thử dưới CSP + thiếu khai báo trực tiếp `html2canvas` trong `smart-cut-quote/package.json`.<br>`MED-07`: Gãy `33/101` bộ test Frontend khi chạy toàn bộ `npx vitest run` (xung đột bản sao `react` sau nâng cấp `react-router-dom@^7.18.7` & thiếu fixture đã gitignore). |
| **Low** | **3** | `LOW-01`: Còn dữ liệu `production-test` trên D1 `smartcut_license` (`1` license, `1` machine, `51` dòng `audit_log`).<br>`LOW-02`: `validate_dxf_path` (`lib.rs:41-46`) lọt tên thiết bị Windows có hậu tố phụ (`CON.v1.dxf`).<br>`LOW-03`: Hiển thị nguyên văn `license_key` trên thanh `Header.tsx:26,49` (dễ lộ qua ảnh chụp màn hình báo lỗi) & lệch định dạng `error_hash` (`sig-<8hex>`) tại `feedbackService.ts:149`. |
| **Hardening** | **6** | Gỡ quyền dư `"opener:default"`, đồng bộ `overrides` `uuid@^11.1.1` trong `smart-cut-quote/package.json` & gỡ `@tsndr/cloudflare-worker-jwt`, tham số hóa `periodDays` trong `analyticsRepository.ts`, clamp `n_workers`/`time_limit`/`json_input` trong `nesting_engine/mod.rs`, cấu hình `--remap-path-prefix` ẩn đường dẫn máy build & dọn `node_modules` khỏi Git index, bổ sung HSTS + bật Workers Logs + gắn Custom Domain cho Worker. |

---

## 2. Đối Chiếu Zero-Trust Với Báo Cáo Cũ (`docs/SECURITY_AUDIT_2026-11-25.md`)

| Mã cũ | Nội dung tuyên bố trong báo cáo `2026-11-25` | Kết quả kiểm chứng độc lập trên code thực tế |
| :--- | :--- | :--- |
| **C1** | Khóa `binary_path` & allowlist `target_version` trong `dwg_converter.rs` | **Đạt phần chặn RCE tham số**, nhưng còn **MED-01** (thiếu timeout child process, thiếu giới hạn kích thước `input.dxf` giải nén, rò `%TEMP%\scq-dwg-*`, thiếu `ODAFileConverter.exe`) & **MED-02** (chưa chặn đường dẫn mạng UNC). |
| **C2** | Chặn khóa test RFC 8032 & ép `HTTPS` trong `build.rs` + `license/mod.rs` | **Đạt ở code Rust**, nhưng `.tools/Enter-SmartCutEnvironment.ps1` đang ép `LICENSE_FAIL_CLOSED_ON_VERIFY_ERROR='true'` và `SMARTCUT_RELEASE_CHANNEL='dev'` (**HIGH-05**). |
| **C3** | Bật CSP + `DOMPurify` trong `SvgViewer.tsx` + `validate_dxf_path` | **CSP đạt**, nhưng cấu hình `DOMPurify` gây **lỗi hồi quy trắng sơ đồ Nesting đơn tấm (`HIGH-01`)**; `validate_dxf_path` còn lọt UNC / `\\?\` / NTFS Junction / ADS `:` (**MED-02**) và `CON.v1.dxf` (**LOW-02**). |
| **C4** | Nâng cấp `jspdf@^4.2.1`, `dompurify@^3.5.0`, `react-router-dom@^7.18.7` | **Đạt về CVE Critical/High**, nhưng nâng cấp `react-router-dom` làm phát sinh xung đột 2 bản sao `react` gây gãy 31 file test UI (**MED-07**). |
| **H1** | Phân biệt `LicenseError::Rejected` (`401/403/404/409`) và `Network` | **Logic Rust đạt**, nhưng bị **vô hiệu hóa hoàn toàn ở cả 2 chiều**: cổng chặn UI ở Frontend đang tắt cứng `return false` (**CRIT-01**), còn ở Backend biến môi trường build đang ép `FAIL_CLOSED=true` làm mất luôn Offline Grace (**HIGH-05**). |
| **H2** | Giới hạn `SCQ_LICENSE_DIR` + DPAPI `trial.bin` + `MachineGuid` ("migrate mượt") | **KHÔNG ĐẠT (`HIGH-06`)**: còn 5 đường vượt rào Offline Trial (`trial.bin` xóa tạo lại, nhánh migrate `trial.json` chưa gỡ, `fingerprint: None`, DPAPI null entropy, chỉnh giờ tương lai); đồng thời `hardware.rs` đổi thẳng sang hash 5 trường **không có tương thích ngược** như báo cáo cũ ghi. |
| **H3** | Sinh License Key bằng CSPRNG (`crypto.getRandomValues`, `ALPHABET[b & 31]`) | **Đạt trên bản deploy mới `361164f5`**, nhưng các bản deploy cũ trên Preview URL vẫn mở công khai (**HIGH-04**). |
| **H4** | Constant-time `ADMIN_SECRET`, rate-limit, atomic `max_machines`, IP rate-limit `/feedback` | **SQL nguyên tử & so sánh constant-time đạt**, nhưng cách ghi KV gây nguy cơ **cạn 1.000 KV writes/ngày làm sập HTTP 500 toàn hệ thống (`HIGH-03`)** và chưa kiểm tra đuôi `.dxf` trong `/feedback` (**HIGH-07**). |
| **H5** | Nâng cấp `hono@^4.13.22` | **Đạt trên `361164f5`**, nhưng Preview URL `*-smartcut-license.truyentungoc.workers.dev` vẫn phục vụ bản deploy cũ chạy `hono@4.12.14` dính `GHSA-h7mg-cq63-vhpq` (**HIGH-04**). |
| **H6** | Gỡ `convert_dxf_to_json`, `run_nesting`, `greet` khỏi `invoke_handler` | **Đạt** tại `src-tauri/src/lib.rs:188-209` (chỉ còn file dead-code chưa dọn). |
| **H7** | Thu hẹp `capabilities/default.json`, `backup.rs <= 256MB`, `exceljs` Formula Injection | **Formula Injection & giới hạn size đạt**, nhưng thu hẹp `fs:scope` gây **hồi quy gãy Re-Nesting báo giá cũ & Kéo-Thả file (`HIGH-02`)**, và thứ tự xóa `-wal` trong `backup.rs` có rủi ro mất dữ liệu khi DB đang mở (**MED-05**). |
| **M1–M4, L1–L2** | `alg === "EdDSA"`, `[profile.release]`, `sourcemap: false`, xóa `.dev.vars`, security headers, SQLite `?` | **Đạt phần cốt lõi** (xác nhận không còn file `.dev.vars` trên đĩa, không sinh `.map` trong `dist/`; cần tách vendor khỏi `scripts/obfuscate.mjs` theo **MED-06** và tham số hóa nốt `periodDays` theo **HARD-03**). |

---

## 3. Chi Tiết Phát Hiện Theo Mức Độ Nghiêm Trọng

### 3.1. MỨC CRITICAL (1 phát hiện)

#### `CRIT-01`: Cổng khóa bản quyền trên Frontend bị tắt cứng (`return false; // TODO: restore after testing`) + Lỗi nhốt cứng người dùng Trial trong `ActivationDialog`
- **Vị trí:**
  - `smart-cut-quote/src/services/licenseService.ts:40-44`
  - `smart-cut-quote/src/App.tsx:41-63` & `130-165`
  - `smart-cut-quote/src/components/License/ActivationDialog.tsx:65-106`
- **Mô tả kỹ thuật & Tác động:**
  1. Hàm `isLicenseBlocking(state)` tại `licenseService.ts:40-44` hiện để lại cờ thử nghiệm `return false; // TODO: restore after testing` và comment toàn bộ điều kiện kiểm tra `NotActivated | Expired | Blocked`.
  2. Do đó, `<ActivationDialog open={activationOpen || isLicenseBlocking(licenseState)}>` tại `App.tsx:153` **không bao giờ tự động bật lên** khi hết hạn dùng thử 7 ngày, hết hạn thuê bao, bị lùi đồng hồ, hay bị Admin thu hồi key (`HTTP 403`). Vì các tính năng Quản lý khách hàng/vật tư/báo giá (`tauri-plugin-sql`), đọc & bóc tách DXF (`read_dxf_file`, `dxfParserService.ts`), tính giá cắt Laser (`pricingServiceV2.ts`), Photo-to-CAD, xuất báo giá PDF (`pdfService.ts`, `jobSheetPdfService.ts`) và xuất Excel (`excelExportService.ts`) chạy ở tầng Frontend/Plugin không qua `require_active_license()`, người dùng chưa kích hoạt vẫn sử dụng miễn phí ~80% chức năng phần mềm.
  3. Kể cả khi bỏ comment dòng `43`: (a) lúc khởi động khi `licenseState === null`, `isLicenseBlocking(null)` vẫn trả về `false` và toàn bộ `<Routes>` (bao gồm `/cad` `MiniCad` ở `App.tsx:132`) vẫn được mount phía dưới Dialog; (b) ngược lại, khi người dùng đang trong hạn `Trial` hợp lệ và bấm nút **"Kích hoạt"** trên `TrialBanner` (`setActivationOpen(true)`), `ActivationDialog` bật `disableEscapeKeyDown` nhưng không có nút Đóng/Hủy và không nhận prop `onClose`, làm người dùng bị kẹt cứng trong hộp thoại không thể quay lại màn hình làm việc.
- **Khuyến nghị khắc phục:**
  - Khôi phục `isLicenseBlocking(state)` trả về `true` cho `NotActivated`, `Expired`, `Blocked`; bổ sung unit test bắt buộc trong `src/services/__tests__/licenseService.test.ts` kiểm tra đủ 5 trạng thái.
  - Tại `App.tsx`: hiển thị màn hình khởi tạo nhẹ khi `licenseState === null` (đang chờ IPC `recheckLicense`/`getLicenseState`), và **không render `<Routes>`** khi `isLicenseBlocking(licenseState) === true`.
  - Tại `ActivationDialog.tsx`: bổ sung prop `blocking: boolean` và `onClose?: () => void`; khi `blocking === false` (người dùng `Trial`/`Active` mở hộp thoại chủ động), hiển thị nút `"Đóng"` và cho phép đóng modal.

---

### 3.2. MỨC HIGH (8 phát hiện — Chặn phát hành)

#### `HIGH-01`: Bản vá `DOMPurify` xóa thuộc tính `href` của `<use href="#item_...">`, làm trắng sơ đồ kết quả Nesting đơn tấm (`sparrow`)
- **Vị trí:**
  - `smart-cut-quote/src/components/Viewer/SvgViewer.tsx:73-77`
  - `smart-cut-quote/src-tauri/src/nesting_engine/mod.rs:250` & `900-905`
  - `smart-cut-quote/src/services/__tests__/securityHardening.test.ts:91-117`
- **Mô tả kỹ thuật & Tác động:**
  Hàm xuất SVG đơn tấm của `jagua-rs` (`s_layout_to_svg`) định nghĩa hình học từng chi tiết trong `<defs><g id="item_0_...">` và đặt vị trí xếp phôi bằng thẻ `<use transform="..." href="#item_0_...">`. Tại `SvgViewer.tsx:76`, cấu hình `FORBID_ATTR: ['onload', 'onerror', 'onclick', 'onmouseover', 'href', 'xlink:href']` và việc thiếu `ADD_TAGS: ['use']` khiến `DOMPurify@3.5.0` xóa bỏ liên kết tham chiếu nội bộ, làm màn hình kết quả Nesting đơn tấm bị trắng rỗng (trong khi Multi-Sheet vẽ bằng `<polygon>` nên unit test `securityHardening.test.ts` không phát hiện ra).
- **Khuyến nghị khắc phục:**
  Tách hàm `sanitizeNestingSvg(rawSvg)` dùng chung cho cả `SvgViewer.tsx` và bộ test: thêm `ADD_TAGS: ['use']`, cấm thêm `'image'`, `'feImage'`, bỏ `'href'`/`'xlink:href'` khỏi `FORBID_ATTR` và dùng hook `uponSanitizeAttribute` chỉ cho phép `href`/`xlink:href` trên thẻ `<use>` khi giá trị khớp chặt với fragment nội bộ `/^#[A-Za-z0-9_.:-]+$/`.

#### `HIGH-02`: Hồi quy `fs:scope` + Lệch tên sự kiện Drag-Drop Tauri v2 làm hỏng Re-Nesting báo giá đã lưu & Kéo-Thả file DXF/Ảnh
- **Vị trí:**
  - `smart-cut-quote/src-tauri/capabilities/default.json:16-23`
  - `smart-cut-quote/src/services/nestingService.ts:273`
  - `smart-cut-quote/src/platform/TauriFileService.ts:4-7`
  - `smart-cut-quote/src/pages/FileUpload.tsx:142-155`
  - `smart-cut-quote/src/features/photo-to-cad/components/PhotoToCadModal.tsx:809-819`
- **Mô tả kỹ thuật & Tác động:**
  1. Sau khi `capabilities/default.json` thu hẹp `fs:scope` chỉ còn `$TEMP/scq-dwg-*` và `$APPDATA/cad-parts/**`, quyền đọc cấp tạm bởi hộp thoại `dialog:open` chỉ tồn tại trong phiên chạy hiện tại. Khi người dùng tắt mở lại SmartCut, mở một Báo giá đã lưu trong SQLite và bấm chạy Nesting, `nestingService.ts:273` gọi `readTextFile(file.path)` của `@tauri-apps/plugin-fs` thay vì IPC `read_dxf_file`, dẫn tới lỗi `forbidden path`.
  2. `TauriFileService.ts:5` (được gọi bởi `dxfPartSplitterService.ts:389`) vẫn dùng `@tauri-apps/plugin-fs` `readTextFile`, và `PhotoToCadModal.tsx:810-818` gọi `readFile` (ngoài `fs:scope`) kèm fallback `convertFileSrc` trong khi `tauri.conf.json` không bật `assetProtocol`.
  3. Đồng thời, `FileUpload.tsx:143-154` vẫn lắng nghe tên sự kiện của Tauri v1 (`tauri://file-drop`, `tauri://file-drop-hover`, `tauri://file-drop-cancelled`), trong khi Tauri v2 sử dụng `tauri://drag-drop` (`getCurrentWebview().onDragDropEvent`).
- **Khuyến nghị khắc phục:**
  - Chuyển `nestingService.ts:273` và `TauriFileService.ts` (với file `.dxf`) sang gọi IPC Rust `invoke<string>('read_dxf_file', { path })` và `invoke('write_dxf_file', { path, content })`.
  - Bổ sung lệnh Rust kiểm soát chặt `read_image_bytes(path)` (chỉ nhận regular file `.jpg/.jpeg/.png/.webp`, không symlink/UNC, `<= 25 MB`, xác thực magic header ảnh) cho `PhotoToCadModal.tsx`.
  - Cập nhật `FileUpload.tsx:142-160` sang API `getCurrentWebview().onDragDropEvent` chuẩn của Tauri v2.

#### `HIGH-03`: Ghi KV `RATELIMIT.put()` trước kiểm tra ngưỡng & không có `try/catch` trên gói Workers Free (`1.000 KV writes/ngày`) gây nguy cơ DoS `HTTP 500` toàn cục
- **Vị trí:**
  - `license-server/src/handlers/verify.ts:16-43`
  - `license-server/src/handlers/activate.ts:16-30`
  - `license-server/src/handlers/feedback.ts:30-41`, `58`, `83`, `203`, `222`
  - `license-server/src/lib/auth.ts:33-47`
  - Bằng chứng gói Cloudflare Workers Free: `debug_output/reaudit-20261126/02_cloudflare_workers_overview.png`
- **Mô tả kỹ thuật & Tác động:**
  - Tài khoản Cloudflare hiện ở gói **Workers Free** (giới hạn cứng **1.000 lượt `KV.put()`/ngày**).
  - Trong `verify.ts` (tốn 2 lượt `put`/request), `activate.ts` và `feedback.ts`, lệnh `await RATELIMIT.put(...)` được thực thi **trước khi** kiểm tra `if (count > limit)`. Ngay cả khi một IP đã bị chặn `429`, các request tiếp theo vẫn tiếp tục ghi vào KV.
  - Không có khối `try/catch` nào bao quanh `RATELIMIT.get/put`. Khi chạm trần 1.000 lượt ghi/ngày, `RATELIMIT.put()` ném ngoại lệ chưa bắt, làm **toàn bộ các API `/activate`, `/verify`, `/feedback`, `/crash` và `/admin/*` trả về `HTTP 500` cho mọi khách hàng hợp lệ cho đến khi reset hạn mức ngày**.
  - Ngoài ra, các handler đều gọi `await c.req.json()` trước khi áp middleware giới hạn dung lượng `bodyLimit` và trước khi kiểm tra IP rate-limit (ở `/verify`, `/feedback`, `/crash`).
- **Khuyến nghị khắc phục:**
  1. Đọc giá trị bộ đếm hiện tại từ KV trước; nếu `current >= limit` thì trả về `429` **ngay lập tức mà không gọi `kv.put()`**.
  2. Bọc toàn bộ thao tác `RATELIMIT.get/put` trong `try/catch`: với `/activate`, `/verify`, `/admin/*` cho phép degrade an toàn để không tự khóa khách hàng bản quyền khi hết quota KV; với `/feedback` và `/crash` trả về `429`/`503` khi KV lỗi để bảo vệ D1 & Telegram.
  3. Gắn middleware `bodyLimit` của Hono (`<= 16 KB` cho `/activate`, `/verify`, `/admin/*`; `<= 128 KB` cho `/crash`; `<= 1.5 MB` cho `/feedback`) trước `c.req.json()`. Khuyến nghị nâng cấp gói **Workers Paid (\$5/tháng)** hoặc chuyển sang **Cloudflare Rate Limiting binding** trước khi thương mại hóa.

#### `HIGH-04`: Cloudflare `Preview URLs` đang mở công khai các bản deploy cũ chạy `hono@4.12.14` (dính CVE bypass `/admin/*`) dùng chung D1 & Secrets thật
- **Vị trí:**
  - `license-server/wrangler.toml:1-20` (thiếu `preview_urls = false`)
  - Bằng chứng Cloudflare Dashboard: `debug_output/reaudit-20261126/09_smartcut_license_overview.png`, `debug_output/reaudit-20261126/11_worker_domains_routes.png`
- **Mô tả kỹ thuật & Tác động:**
  Trên Cloudflare Dashboard (`Domains`), công tắc `Preview` (`*-smartcut-license.truyentungoc.workers.dev`) đang ở trạng thái **ON**. Kiểm tra thực tế xác nhận các bản deploy cũ (như `4ccb59d4`) vẫn đang phản hồi `HTTP 200` trên Internet, thiếu toàn bộ security headers mới, chưa có các bản vá rate-limit/CSPRNG/atomic SQL, và chạy **`hono@4.12.14`** — phiên bản chịu ảnh hưởng bởi CVE **`GHSA-h7mg-cq63-vhpq`** (lỗi chuẩn hóa đường dẫn cho phép vượt qua wildcard middleware `app.use('/admin/*', requireAdmin)`), trong khi vẫn gắn vào môi trường secret và cơ sở dữ liệu của Worker.
- **Khuyến nghị khắc phục:**
  - Tắt công tắc **`Preview`** trong `Workers & Pages → smartcut-license → Domains` và xóa các bản deployment cũ không còn sử dụng.
  - Khai báo tường minh `preview_urls = false` trong `license-server/wrangler.toml` rồi deploy lại phiên bản mới nhất.

#### `HIGH-05`: `.tools/Enter-SmartCutEnvironment.ps1` gán cứng `LICENSE_FAIL_CLOSED_ON_VERIFY_ERROR='true'` & `SMARTCUT_RELEASE_CHANNEL='dev'`, làm mất Offline Grace và gãy test Rust
- **Vị trí:**
  - `c:\Users\Kamira\Documents\Coding_project\smart+quote\.tools\Enter-SmartCutEnvironment.ps1:11-13`
  - `smart-cut-quote/src-tauri/build.rs:19-36`
  - `smart-cut-quote/src-tauri/src/license/scheduler.rs:88-97`
  - `smart-cut-quote/src-tauri/tests/license_config.rs:4-9` & `tests/license_scheduler.rs:4-31`
- **Mô tả kỹ thuật & Tác động:**
  1. Khi nạp `.tools/Enter-SmartCutEnvironment.ps1` để chạy `tauri build`, biến `LICENSE_FAIL_CLOSED_ON_VERIFY_ERROR='true'` được nhúng cứng vào binary qua `build.rs`. Tại `scheduler.rs:88`, cờ này chặn đứng mọi lỗi mạng tạm thời (`LicenseError::Network`) trước khi hàm `resolve_verify_failure_state` kịp kiểm tra offline lease hợp lệ — khiến máy tính xưởng CNC mất Wi-Fi lúc đến hạn kiểm tra định kỳ sẽ bị khóa cứng dù chứng chỉ lease vẫn còn hạn (trong khi các lỗi thu hồi thật `401/403/404/409` vốn đã luôn bị chặn ở dòng `78`).
  2. Biến `SMARTCUT_RELEASE_CHANNEL='dev'` làm bản thương mại bị gắn nhãn kênh `dev`, đồng thời khiến `cargo test` (`license_config` và `license_scheduler`) thất bại nếu không xóa tay các biến môi trường trước khi chạy.
- **Khuyến nghị khắc phục:**
  - Đặt `LICENSE_FAIL_CLOSED_ON_VERIFY_ERROR = 'false'` trong `Enter-SmartCutEnvironment.ps1`; trong `build.rs`, khi `profile == "release" && !allow_dev_release`, bắt buộc hoặc mặc định `SMARTCUT_RELEASE_CHANNEL = "production"`.
  - Cập nhật `tests/license_scheduler.rs` truyền khóa công khai test tường minh vào hàm kiểm tra thay vì phụ thuộc `option_env!("SMARTCUT_LICENSE_PUBLIC_KEY")`.

#### `HIGH-06`: Nhiều kẽ hở vượt rào Offline Trial (`storage.rs`, `protected_store.rs`, `scheduler.rs`) & Thay đổi `hardware::fingerprint()` không tương thích ngược
- **Vị trí:**
  - `smart-cut-quote/src-tauri/src/license/storage.rs:24-29` & `117-170`
  - `smart-cut-quote/src-tauri/src/license/protected_store.rs:19-67`
  - `smart-cut-quote/src-tauri/src/license/scheduler.rs:191-200`
  - `smart-cut-quote/src-tauri/src/license/hardware.rs:66-80`
- **Mô tả kỹ thuật & Tác động:**
  1. **Xóa `trial.bin` (`storage.rs:121, 158-169`):** Xóa file cục bộ `%LOCALAPPDATA%\SmartCutQuote\license\trial.bin` tự động khởi tạo lại chu kỳ dùng thử 7 ngày mới.
  2. **Nhánh migrate `trial.json` chưa gỡ bỏ (`storage.rs:142-156`):** Khi vắng `trial.bin` nhưng có mặt `trial.json` plaintext, ứng dụng tin trực tiếp giá trị `started_at` trong `trial.json`, tự động đính `current_fp` thật và mã hóa thành `trial.bin` hợp lệ (và không xóa `trial.json`).
  3. **Trường `fingerprint: Option<String>` (`storage.rs:27-28, 131-137`):** Nếu dữ liệu giải mã có `fingerprint: null`, phép kiểm tra `if let (Some(stored_fp), Some(expected_fp))` bị bỏ qua hoàn toàn.
  4. **DPAPI thiếu `pOptionalEntropy` (`protected_store.rs:25-26`):** `CryptProtectData` với `pOptionalEntropy = NULL` ở phạm vi `CurrentUser` cho phép bất kỳ tiến trình nào chạy dưới cùng tài khoản Windows giải mã/mã hóa lại `trial.bin` và `license_cache.bin`.
  5. **Thiếu kiểm tra thời gian tương lai & lùi giờ trong `trial_state` (`scheduler.rs:191-200`):** Không chặn `started_at > now_ts + 300` và không lưu mốc `last_seen_local_time` cho Trial.
  6. **Đổi công thức `hardware::fingerprint()` (`hardware.rs:70-77`):** Đã chuyển từ băm 4 thành phần sang 5 thành phần (thêm `machine_guid`) mà không có nhánh fallback/migrate trên server (may mắn là trên D1 hiện mới chỉ có 1 bản ghi `production-test`, nhưng cần dọn sạch trước khi cấp key thật).
- **Khuyến nghị khắc phục:**
  - **Phương án triệt để (Khuyến nghị):** Chuyển Trial sang **Server-Signed Trial Lease (`POST /trial`)** cấp 1 lần duy nhất cho mỗi `fingerprint` trên D1 và ký JWT Ed25519 giống license thương mại.
  - **Nếu giữ Offline Trial:** Xóa hoàn toàn nhánh đọc `trial.json` cũ; đổi `TrialCache.fingerprint` thành `String` bắt buộc; thêm `last_seen_local_time` + chặn `started_at > now_ts + 300` + dùng `saturating_add`; truyền `pOptionalEntropy` gắn với ứng dụng/`MachineGuid` vào `CryptProtectData`; và ghi thêm neo phụ vào Registry `HKCU` để từ chối tạo mới khi `trial.bin` bị xóa thủ công.

#### `HIGH-07`: `POST /feedback` không ràng buộc đuôi `.dxf` cho `dxf_name`, cho phép gửi file mang đuôi thực thi nguy hiểm tới Admin
- **Vị trí:**
  - `license-server/src/handlers/feedback.ts:94-108`
  - `license-server/src/lib/telegram.ts:166-173`
  - `license-admin-desktop/src/app.js:430-438`
- **Mô tả kỹ thuật & Tác động:**
  Endpoint không xác thực `POST /feedback` lưu trực tiếp `dxf_name = cleanOptionalText(body.dxf_name, 120)` mà không kiểm tra phần mở rộng `.dxf`. Chuỗi tên file này được chuyển tiếp thẳng qua Telegram Bot (`sendDocument`) và gán trực tiếp vào `a.download = item.dxf_name` khi Admin bấm *"Tải file DXF đính kèm"* trong `SmartCut License Admin`. Nếu người gửi đặt đuôi `.hta`, `.bat`, `.cmd`, `.vbs` hoặc `.html`, file tải xuống máy quản trị viên sẽ mang định dạng thực thi nguy hiểm. Ngoài ra, biểu thức chính quy kiểm tra `screenshot_data` tại `feedback.ts:94` chưa neo ký tự kết thúc chuỗi base64 (`$`).
- **Khuyến nghị khắc phục:**
  Loại bỏ toàn bộ ký tự đường dẫn, chỉ giữ `[A-Za-z0-9._-]`, chặn tên thiết bị Windows và **ép buộc hậu tố `.dxf`** đồng thời tại cả 3 lớp (`feedback.ts:107`, `telegram.ts:167`, và `license-admin-desktop/src/app.js:435`); bổ sung neo kết thúc chuỗi base64 tại `feedback.ts:94`.

#### `HIGH-08`: Lỗ hổng CSRF trên `admin-ui.mjs` + `"csp": null` và nguy cơ lộ `ADMIN_SECRET` khi đổi `server_url` trong `license-admin-desktop`
- **Vị trí:**
  - `license-server/scripts/admin-ui.mjs:60-96`
  - `license-admin-desktop/src-tauri/tauri.conf.json:14-25`
  - `license-admin-desktop/src-tauri/src/main.rs:42-49`, `123-138`, `191-283`
- **Mô tả kỹ thuật & Tác động:**
  1. Công cụ local proxy `admin-ui.mjs` (`http://127.0.0.1:8790`) tự động gắn header `x-admin-secret` vào các request `POST /api/licenses` và `POST /api/licenses/:key/revoke` mà không kiểm tra `Origin`, `Sec-Fetch-Site` hay custom header chống CSRF; đồng thời điều kiện `target.startsWith(adminDir)` ở dòng `85` thiếu `path.sep`.
  2. Ứng dụng `license-admin-desktop` đang cấu hình `"withGlobalTauri": true` kèm `"csp": null` dù hiển thị dữ liệu không tin cậy từ khách hàng (`/feedback`, `/crash`).
  3. Hàm `admin_save_config` (`main.rs:123-138`) cho phép lưu `http://` không mã hóa và giữ nguyên `protected_admin_secret` cũ khi đổi `server_url` sang miền khác (nguy cơ gửi `x-admin-secret` thật tới máy chủ lạ nếu cấu hình bị thay đổi hoặc gõ nhầm); các tham số `key`/`id` nối vào URL chưa qua URL-encode (`main.rs:194, 249`) và `reqwest::Client::new()` chưa đặt timeout.
- **Khuyến nghị khắc phục:**
  - Trong `admin-ui.mjs`: kiểm tra chặt `Origin === http://${HOST}:${PORT}`, yêu cầu custom header `X-Requested-With: SmartCutAdmin`, và sửa `target.startsWith(adminDir + path.sep)`.
  - Trong `license-admin-desktop`: bật CSP nghiêm ngặt, bắt buộc `server_url` dùng `https://` (trừ `127.0.0.1`/`localhost` khi dev), tự động xóa `protected_admin_secret` bắt nhập lại mỗi khi đổi host của `server_url`, URL-encode mọi path parameter và đặt HTTP timeout 15 giây.

---

### 3.3. MỨC MEDIUM (7 phát hiện)

#### `MED-01`: `dwg_converter.rs` thiếu timeout tiến trình ODA, thiếu chặn kích thước `input.dxf` giải nén (DWG Decompression Bomb), gửi thừa dữ liệu lớn qua IPC, rò `%TEMP%\scq-dwg-*` & thiếu binary đóng gói
- **Vị trí:** `smart-cut-quote/src-tauri/src/commands/dwg_converter.rs:77-95`, `248-316`; `smart-cut-quote/src-tauri/resources/oda/`
- **Chi tiết & Khắc phục:**
  - `cmd.output()` (`L248`) không có timeout → thêm cơ chế chờ tối đa 60 giây rồi `child.kill()` để tránh treo vĩnh viễn khi file DWG lỗi làm ODA bật hộp thoại ngầm.
  - `read_to_string(&dxf_path)` (`L275`) chưa kiểm tra dung lượng `input.dxf` sau chuyển đổi (một file DWG nhị phân nén `< 100 MB` có thể bung ra hàng trăm MB ASCII DXF gây OOM) và còn trả cả chuỗi `dxf: Some(dxf)` qua IPC dù `dwgConverterService.ts` chỉ dùng `dxfPath` → kiểm tra `metadata(&dxf_path).len() <= 50 * 1024 * 1024`, di chuyển thẳng file sang `persist_path` và đặt `dxf: None`.
  - Lọc `WINDOWS_RESERVED_NAMES` trong `sanitize_stem` (`L77`); dọn các thư mục tạm `scq-dwg-*` quá 24 giờ khi khởi động ứng dụng; và chốt phương án bản quyền phân phối / cài đặt ngoài cho `ODAFileConverter.exe` (hiện thư mục `resources/oda/` chỉ có `README.md`).

#### `MED-02`: Kẽ hở đường dẫn mạng UNC (rò rỉ Net-NTLMv2 qua SMB), tiền tố `\\?\`, NTFS Junction (`0x400`) và NTFS ADS (`:`)
- **Vị trí:** `smart-cut-quote/src-tauri/src/lib.rs:22-81`; `src/commands/dwg_converter.rs:168-186`; `src/commands/backup.rs:37-44`
- **Chi tiết & Khắc phục:**
  - `validate_dxf_path` mới chỉ chặn `\\.\` và `//./`, chưa chặn đường dẫn UNC (`\\server\share\part.dxf`, `//server/...`, `\\?\UNC\...`) và tiền tố `\\?\`. Nếu người dùng mở một file dự án/backup `.db` từ bên ngoài có chứa đường dẫn UNC, `DxfThumbnail.tsx` sẽ tự động gọi `read_dxf_file`, kích hoạt kết nối SMB ra ngoài và làm rò rỉ băm mật khẩu Windows Net-NTLMv2.
  - Bổ sung chặn tiền tố `\\?\`, `//?/`, `\??\`, chặn UNC từ xa (chỉ cho phép ổ đĩa cục bộ `Prefix::Disk(_)` mặc định), cấm dấu `:` (NTFS Alternate Data Stream) trong tên file, và dùng chung hàm kiểm tra `FILE_ATTRIBUTE_REPARSE_POINT (0x400)` trên cả file đích lẫn thư mục cha giống `cad_part_file.rs:6-10`.

#### `MED-03`: Bất nhất nguồn thời hạn `resp.expires_at` vs `claims.exp`, `license_deactivate` không giải phóng slot máy trên server, và thiếu kiểm tra hạn theo thời gian thực khi treo máy 24/7
- **Vị trí:** `smart-cut-quote/src-tauri/src/commands/license.rs:30-72`; `src/license/scheduler.rs:22-66`; `src/license/guard.rs:1-8`
- **Chi tiết & Khắc phục:**
  - `license_activate` và `recheck_cached_license` lưu `lease_exp_ts: resp.expires_at` (trường JSON ngoài chứng chỉ) thay vì `claims.exp` đã xác thực chữ ký Ed25519 → dùng `claims.exp` làm nguồn sự thật duy nhất (và đưa thêm `license_expires_at` vào trong payload JWT).
  - `license_deactivate()` chỉ xóa file cache cục bộ mà không gọi server xóa bản ghi trong bảng `machines`, khiến khách hàng gói `max_machines = 1` đổi máy tính sẽ bị chặn `409 max machines reached` → bổ sung API `POST /deactivate` xác thực bằng `(key, fingerprint)`.
  - `guard::require_active_license()` không so sánh `now_ts()` với `trial_end`/`lease_exp`, còn `spawn_weekly_checker` ngủ liền 7 ngày → kiểm tra trực tiếp `now_ts() < trial_end` / `lease_exp` ngay trong `guard.rs` và rút ngắn chu kỳ thức dậy kiểm tra hạn local xuống mỗi 1 giờ (chỉ gọi mạng khi `now_ts >= next_verify_due_at`).

#### `MED-04`: Thiếu bảng `quote_revisions` trong `get_migrations()`, lệch schema `tasks`, và bẫy crash khởi động nếu nạp thô `010_add_quote_revisions.sql`
- **Vị trí:** `smart-cut-quote/src-tauri/src/lib.rs:84-123`; `src-tauri/migrations/001_initial_schema.sql:146`; `src-tauri/migrations/005_add_tasks.sql`; `src-tauri/migrations/010_add_quote_revisions.sql:17`; `packages/core/src/database/quoteRepository.ts:209, 451-475`
- **Chi tiết & Khắc phục:**
  - `get_migrations()` chỉ chạy `001..006`, khiến máy cài mới **thiếu hoàn toàn bảng `quote_revisions`** (gây lỗi `no such table: quote_revisions` khi lưu/xem lịch sử chỉnh sửa báo giá) và bảng `tasks` vẫn ở schema cũ của `005` (thiếu cột `type`, gây lỗi tại `createAutoTaskForQuote` nếu lưu báo giá trước khi mở màn hình `TaskList.tsx`).
  - **Cảnh báo quan trọng:** Tuyệt đối **không** đăng ký nguyên bản file `010_add_quote_revisions.sql` vào `get_migrations()`, vì dòng `17` chạy `ALTER TABLE quotes ADD COLUMN validity_days` trùng với cột `validity_days` đã được tạo sẵn trong `001_initial_schema.sql:146`, sẽ làm crash toàn bộ ứng dụng lúc khởi động! Cần tạo một bản migration hợp nhất `007` sạch, idempotent (bỏ câu `ALTER TABLE` trùng).

#### `MED-05`: Thứ tự xóa `-wal`/`-shm` trước khi thay thế `live_db` trong `backup.rs` có rủi ro mất dữ liệu nếu file DB đang bị khóa
- **Vị trí:** `smart-cut-quote/src-tauri/src/commands/backup.rs:296-328`
- **Chi tiết & Khắc phục:**
  Hàm `restore_db_from_backup` sao lưu `live_db` sang `safety_path` (`L297`), sau đó **xóa ngay các file `-wal` và `-shm`** (`L302-309`) trước khi gọi `fs::remove_file(live_db)` (`L321`). Nếu một truy vấn nền vừa mở lại kết nối SQLite khiến Windows khóa `live_db` (`OS error 32`), thao tác khôi phục thất bại nhưng dữ liệu chưa checkpoint trong `-wal` đã bị xóa mất. Cần sao lưu kèm cả `-wal` vào `safety_dir` và chỉ dọn `-wal`/`-shm` sau khi đã đổi tên/di chuyển độc quyền `live_db` thành công.

#### `MED-06`: Rủi ro đóng gói từ `scripts/obfuscate.mjs` chạy trên bundle vendor khổng lồ chưa kiểm thử dưới CSP + Thiếu khai báo trực tiếp `html2canvas`
- **Vị trí:** `smart-cut-quote/package.json:9, 18-53`; `smart-cut-quote/scripts/obfuscate.mjs:10-28`; `smart-cut-quote/vite.config.ts:42-53`; `smart-cut-quote/src/services/feedbackService.ts:402`
- **Chi tiết & Khắc phục:**
  - `tauri.conf.json:9` gọi `npm run build` (`tsc && vite build && node scripts/obfuscate.mjs`), nhưng đợt kiểm tra trước chỉ chạy `npx vite build`. Do `vite.config.ts` mới tách riêng `vendor-planegcs`, `obfuscate.mjs` sẽ áp `controlFlowFlattening: true` lên cả khối bundle nhiều MB chứa React, MUI, Three.js, Konva, ExcelJS và jsPDF — gây nguy cơ tràn bộ nhớ lúc build, giảm mạnh hiệu năng dựng hình CAD/3D và chưa được kiểm thử thực tế dưới CSP mới. Cần tách `node_modules` ra các chunk `vendor-*` trong `vite.config.ts`, chỉ obfuscate chunk code nghiệp vụ của SmartCut, và chạy kiểm thử E2E trên bản build đã obfuscate.
  - Khai báo tường minh `"html2canvas"` vào `dependencies` của `smart-cut-quote/package.json` thay vì phụ thuộc bắc cầu qua `jspdf`.

#### `MED-07`: Gãy `33/101` bộ test Frontend khi chạy toàn bộ `npx vitest run`
- **Vị trí:** `smart-cut-quote/vitest.config.ts:11-20`
- **Chi tiết & Khắc phục:**
  Đợt kiểm tra trước chỉ chạy 7 file test chọn lọc (`158/158 PASS`). Khi chạy toàn bộ 101 test suites, có 33 suites thất bại do: (1) sau khi nâng cấp `react-router-dom@^7.18.7`, `../node_modules/react-router` nạp một bản sao `react` thứ hai khác với `smart-cut-quote/node_modules/react-dom`, gây lỗi `Cannot read properties of null (reading 'useRef')` ở 31 test MiniCAD/UI; và (2) 2 test tham chiếu tới thư mục fixture `../debug_output/...` đã bị gitignore. Cần thêm `'react-router'`, `'react-router-dom'` vào `test.server.deps.inline` (hoặc alias cứng `react`/`react-dom`) trong `vitest.config.ts` và đưa các file DXF mẫu vào thư mục `fixtures/` được quản lý trong Git.

---

### 3.4. MỨC LOW (3 phát hiện)

1. **`LOW-01` — Dữ liệu thử nghiệm `production-test` trên D1 Production:**
   - **Bằng chứng:** `debug_output/reaudit-20261126/13_d1_explore_data_tables.png`, `14_d1_licenses_table.png`, `15_d1_machines_table.png`, `16_d1_feedback_reports_table.png`, `17_d1_audit_log_table.png`.
   - Bảng `feedback_reports` sạch (`0` dòng), nhưng `licenses` còn `1` bản ghi `production-test`, `machines` còn `1` dòng, và `audit_log` còn `51` dòng thử nghiệm (các ảnh chụp `14`, `15`, `17` trong `debug_output/reaudit-20261126/` có chứa mã key test này). Cần thu hồi/xóa dữ liệu test trên D1 và không đính kèm `debug_output/` khi bàn giao.
2. **`LOW-02` — Lọc tên thiết bị Windows có dấu chấm phụ trong `validate_dxf_path`:**
   - **Vị trí:** `smart-cut-quote/src-tauri/src/lib.rs:41-46`.
   - `path.file_stem()` với `C:\temp\CON.v1.dxf` trả về `"CON.v1"` nên vượt qua `WINDOWS_RESERVED_NAMES`. Nên tách theo dấu chấm đầu tiên `file_name.split('.').next()` giống `cad_part_file.rs:57-58`.
3. **`LOW-03` — Hiển thị nguyên văn `license_key` trên thanh `Header` & Lệch định dạng `error_hash`:**
   - **Vị trí:** `smart-cut-quote/src/components/Layout/Header.tsx:26, 49`; `smart-cut-quote/src/services/feedbackService.ts:149`; `license-server/src/handlers/feedback.ts:230`.
   - `Header.tsx` hiển thị trọn vẹn mã `SCQ-XXXX-XXXX-XXXX-XXXX` trên thanh tiêu đề chính (dễ bị chụp dính khi gửi ảnh phản hồi lỗi qua `captureAppScreenshot` hoặc chia sẻ màn hình) → nên che bớt phần giữa (`SCQ-****-****-****-XXXX`) hoặc hiển thị tên đơn vị trong cài đặt công ty. Đồng thời bỏ tiền tố `sig-` trong `computeCrashSignature()` (hoặc xuất 16 ký tự hex thuần) để khớp biểu thức `/^[a-f0-9]{8,64}$/i` trên server.

---

### 3.5. KHUYẾN NGHỊ TỐI ƯU & HARDENING (6 mục)

1. **`HARD-01` (Least-Privilege Tauri Capabilities):** Gỡ `"opener:default"` khỏi `smart-cut-quote/src-tauri/capabilities/default.json:8` và `tauri_plugin_opener::init()` khỏi `src-tauri/src/lib.rs:180` (cùng dependency `tauri-plugin-opener`) do toàn bộ ứng dụng không sử dụng.
2. **`HARD-02` (Supply-Chain Zero-Vulnerability):** Thêm `"overrides": { "uuid": "^11.1.1" }` trực tiếp vào `smart-cut-quote/package.json` (do thư mục này duy trì `package-lock.json` riêng nên chưa kế thừa `overrides` ở `root/package.json`) để đưa `npm audit --omit=dev` từ `2 moderate` về **0 vulnerabilities**; đồng thời gỡ `"@tsndr/cloudflare-worker-jwt"` không sử dụng khỏi `license-server/package.json:16`.
3. **`HARD-03` (SQLite Parameterization 100%):** Thay phép nội suy chuỗi `'-${periodDays} days'` tại `packages/core/src/database/analyticsRepository.ts:55` & `152` bằng tham số `?` (`-${Math.trunc(Number(periodDays))} days`) đồng nhất với `quoteRepository.ts:506`.
4. **`HARD-04` (Giới hạn tài nguyên đầu vào Nesting Engine):** Tại `smart-cut-quote/src-tauri/src/nesting_engine/mod.rs:77-87`, bổ sung giới hạn trần `n_workers.clamp(1, 16)`, `time_limit.clamp(1, 600)` và kiểm tra `input.json_input.len() <= 20 * 1024 * 1024`.
5. **`HARD-05` (Ẩn đường dẫn máy build, Git Hygiene & Ghi chú thiết kế `.stage`):**
   - Thêm `--remap-path-prefix` vào `RUSTFLAGS` khi build release để `Location::caller()` trong `src-tauri/src/commands/feedback.rs:44-45` không ghi đường dẫn tuyệt đối của máy lập trình viên vào `pending_rust_crash.json`.
   - Dọn các file `node_modules/` còn bị theo dõi trong Git index, xóa 2 file rác `0`, `1` ở gốc repo và dọn dead-code `dxf_converter.rs`, `sparrow_cli.rs` (khi được duyệt).
   - *Lưu ý kỹ thuật về file `.stage` trong `cad_part_file.rs:40-89`:* Việc giữ lại file `.stage` cạnh file đích hiện là thiết kế chủ đích phục vụ phục hồi sự cố và đang được kiểm tra cứng bởi unit test `selected_new_unicode_target_roundtrips_and_retains_stage` (`cad_selected_tests.rs:12-20`) và `create_and_retry_read_real_disk_bytes` (`cad_part_file.rs:312-318`). Không tự ý xóa `.stage` nếu chưa cập nhật đồng bộ đặc tả độ bền và bộ test CAD.
6. **`HARD-06` (Cloudflare Production Operations):** Bổ sung header `Strict-Transport-Security: max-age=31536000; includeSubDomains` tại `license-server/src/index.ts:28-33`; bật **Workers Logs** trong mục `Observability` trên Cloudflare Dashboard; và gắn **Custom Domain** riêng (ví dụ `license.t2ngroup.vn`) thay cho miền mặc định `*.workers.dev` trước khi đóng cứng URL vào bộ cài thương mại.

---

## 4. Tổng Hợp Bằng Chứng Kiểm Chứng Thực Tế (Giai Đoạn 1 & Giai Đoạn 2)

### 4.1. Kết Quả Kiểm Thử & Supply-Chain Audit (Local)
- **Cloudflare Worker (`license-server`):**
  - `npm audit --omit=dev`: **`found 0 vulnerabilities`**.
  - `LEASE_SECONDS=300 npx vitest run`: **`7/7 test files PASS · 24/24 tests PASS`**.
- **Rust Backend (`smart-cut-quote/src-tauri`):**
  - Khi giữ nguyên biến môi trường từ `.tools/Enter-SmartCutEnvironment.ps1`: `license_config` và `license_scheduler` **FAIL** (xác nhận thực nghiệm cho **`HIGH-05`**).
  - Khi làm sạch các biến override dev và chạy `cargo test --lib --tests -- --test-threads=1`: **`65/65 tests PASS`** (`50` unit tests thư viện + `15` integration tests bản quyền).
- **Frontend (`smart-cut-quote`):**
  - `npm audit --omit=dev`: **`0 Critical · 0 High · 2 Moderate`** (`uuid < 11.1.1` bắc cầu qua `exceljs` — xem **`HARD-02`**).
  - `npx vitest run` (toàn bộ 101 test files): **`68 passed · 33 failed`** (xác nhận thực nghiệm cho **`MED-07`**).

### 4.2. Bằng Chứng Kiểm Tra Cloudflare Dashboard & Endpoint HTTPS Thực Tế
Toàn bộ ảnh chụp bằng chứng được lưu tại `debug_output/reaudit-20261126/` và đã trả lại quyền điều khiển màn hình (`ControlStatus(release=true)` → `state: "ready"`):

1. **Workers & Pages → `smartcut-license`:**
   - **Active Deployment:** Phiên bản `361164f5` trạng thái `Ready`, `0 Errors` (`09_smartcut_license_overview.png`).
   - **Variables and Secrets (`Production`):** Cả 3 biến nhạy cảm `ADMIN_SECRET`, `ED25519_PRIVATE_KEY`, `ED25519_PUBLIC_KEY` đều ở trạng thái **`Secret` (`Value encrypted`)**; không có biến nhạy cảm nào để dạng Plaintext (`10_worker_settings_variables_bindings.png`).
   - **Bindings (`Production`):** Chỉ gắn đúng D1 `DB → smartcut_license` và KV `RATELIMIT → RATELIMIT` (`10_worker_settings_variables_bindings.png`).
   - **Domains & Plan:** Đang ở gói **Workers Free** (`02_cloudflare_workers_overview.png`) và đang bật công tắc **`Preview: *-smartcut-license.truyentungoc.workers.dev`** (`11_worker_domains_routes.png` — bằng chứng của **`HIGH-03`** và **`HIGH-04`**).
2. **D1 SQLite Database → `smartcut_license`:**
   - Có đầy đủ 4 bảng nghiệp vụ: `licenses`, `machines`, `audit_log`, `feedback_reports` (`12_d1_smartcut_license_tables.png`, `13_d1_explore_data_tables.png`).
   - Bảng `feedback_reports` trống (`0 rows` — `16_d1_feedback_reports_table.png`); còn `1` license/machine `production-test` và `51` dòng `audit_log` cần dọn trước khi phát hành (`LOW-01`).
3. **Kiểm chứng HTTPS từ bên ngoài (`https://smartcut-license.truyentungoc.workers.dev`):**
   - `GET /health` → `HTTP/1.1 200 OK`, có đủ `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, body `{"ok":true}`.
   - `GET /admin/licenses` (thiếu/sai secret) → `HTTP/1.1 401 Unauthorized`, đầy đủ security headers, body `{"error":"unauthorized"}`, **không lộ stack trace nội bộ**.
   - `GET https://4ccb59d4-smartcut-license.truyentungoc.workers.dev/health` → vẫn trả về `HTTP/1.1 200 OK` không có security headers (xác nhận thực nghiệm **`HIGH-04`**).

---

## 5. Lộ Trình Khắc Phục Đề Xuất Trước Khi Đóng Gói (Go-Live Checklist)

1. **Đợt P0 — Khôi phục chốt chặn Bản quyền & Sửa lỗi hồi quy tính năng cốt lõi (Bắt buộc):**
   - [x] Mở lại `isLicenseBlocking()`, chặn mount `<Routes>` khi chưa kích hoạt/bị khóa, và thêm nút Đóng `ActivationDialog` cho người dùng đang Trial (`CRIT-01`).
   - [x] Sửa cấu hình `DOMPurify` trong `SvgViewer.tsx` (`svgSanitizer.ts`) giữ `<use href="#...">` nội bộ + thêm test với SVG thật của `sparrow` (`HIGH-01`).
   - [x] Chuyển `nestingService.ts` & `TauriFileService.ts` sang IPC `read_dxf_file`/`write_dxf_file`, thêm IPC `read_image_bytes` cho Photo-to-CAD, và cập nhật `FileUpload.tsx` + `PhotoToCadModal.tsx` sang `onDragDropEvent` của Tauri v2 (`HIGH-02`).
2. **Đợt P1 — Khóa hạ tầng Cloudflare Worker, Admin & Môi trường Build (Bắt buộc):**
   - [x] Sửa thứ tự kiểm tra trước khi `RATELIMIT.put()`, bọc `try/catch` cho toàn bộ thao tác KV, thêm `bodyLimit` và ép đuôi `.dxf` 3 lớp cho `dxf_name` trên `license-server`, sau đó deploy kèm `preview_urls = false` và khóa hoàn toàn `Preview URLs` (`404`) trên Cloudflare (`HIGH-03`, `HIGH-04`, `HIGH-07`).
   - [x] Gia cố `admin-ui.mjs` (chống CSRF + kiểm tra `Host` chống DNS Rebinding + `path.sep`) và `license-admin-desktop` (bật CSP chặt không `unsafe-inline`, ép `https://`, xóa secret khi đổi host `server_url`, URL-encode, timeout 15s, DPAPI `pOptionalEntropy`) (`HIGH-08`).
   - [x] Sửa `Enter-SmartCutEnvironment.ps1` (`LICENSE_FAIL_CLOSED_ON_VERIFY_ERROR='false'`, tách cấu hình `production`) và khóa các kẽ hở Offline Trial (`DPAPI pOptionalEntropy`, neo `HKCU TrialAnchor`, bỏ `trial.json`, chống lùi giờ) + migrate một lần `fp_migrations_used` / `fp_migrated` chống ping-pong seat-sharing (`HIGH-05`, `HIGH-06`).
3. **Đợt P2 — Ổn định dữ liệu, Obfuscation & Xanh hóa 100% Test Suite trước khi chạy `tauri build`:**
   - [x] Bổ sung migration SQLite hợp nhất sạch `012_consolidated_revisions_tasks_settings.sql` (`version: 7` — an toàn dưới `PRAGMA foreign_keys = ON`, không lặp cột `validity_days`), đảo thứ tự bảo vệ `-wal` trong `backup.rs`, bổ sung timeout 60s + giới hạn size 50MB trong `dwg_converter.rs`, bổ sung `POST /deactivate` có khóa nguyên tử cooldown + kiểm tra hạn thực 24/7 trong `guard.rs` & `App.tsx`, và chặn UNC/ADS/reparse point/`CON.v1.dxf` trong `validate_dxf_path` (`MED-01..05`, `LOW-02`).
   - [x] Tách chunk `vendor-*` khỏi `scripts/obfuscate.mjs`, thêm `html2canvas` + `overrides` `uuid@^11.1.1` vào `smart-cut-quote/package.json`, sửa `vitest.config.ts` & fixtures để đạt **105/105 Vitest suites PASS (1.136/1.136 tests)**, che `license_key` trên `Header.tsx`, gỡ `opener:default`, tham số hóa `periodDays`, clamp `nesting_engine`, dọn `0` file `node_modules` trong Git index, và biên dịch kiểm chứng `smart-cut-quote.exe` release (`MED-06`, `MED-07`, `LOW-03`, `HARD-01..06`).
   - [ ] Chờ phê duyệt tường minh của chủ dự án để thực thi lệnh xóa bản ghi `production-test` trên D1 (`LOW-01`) và xóa 4 file rác/dead-code trên đĩa (`0`, `1`, `dxf_converter.rs`, `sparrow_cli.rs` trong `HARD-05`), sau đó chạy `npm run tauri:build:release` xuất bộ cài NSIS/MSI cuối cùng.

---

## 6. Trạng Thái Khắc Phục & Bằng Chứng Nghiệm Thu Thực Nghiệm (2026-11-26)

Kế hoạch thực thi chi tiết được lưu tại `docs/PLAN_REMEDIATION_P0_P1_P2_2026-11-26.md`. Toàn bộ các bản vá mã nguồn và cấu hình thuộc cả 3 đợt **`P0 → P1 → P2`** đã hoàn tất và vượt qua kiểm chứng độc lập:

- **Cloudflare Worker (`license-server` — Active Version `76c37d97-48fb-4fc7-a708-a46dfd636e96`):**
  - Đã áp dụng migration `0003_machine_migration_guard.sql` (`fp_migrations_used`, `fp_migrated`) lên D1 Production `smartcut_license`.
  - `npm audit --omit=dev` = **`found 0 vulnerabilities`**.
  - `LEASE_SECONDS=300 npx vitest run` = **`8/8 test files PASS · 33/33 tests PASS`**; `node --test scripts/__tests__/*.mjs` = **`1/1 PASS`**.
  - Kiểm chứng HTTPS thực tế: `GET /health` → `200 OK` (có `Strict-Transport-Security: max-age=31536000; includeSubDomains`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Cache-Control: no-store`); Preview URL cũ `4ccb59d4-smartcut-license.truyentungoc.workers.dev/health` → **`404`**; `/admin/licenses` không secret → **`401`**; `POST /deactivate` thiếu trường → **`400`**.
- **Rust Backend (`smart-cut-quote/src-tauri` & `license-admin-desktop/src-tauri`):**
  - Chạy trực tiếp dưới môi trường `.tools/Enter-SmartCutEnvironment.ps1`: **`81/81 tests PASS`** (`smart-cut-quote/src-tauri`) và **`3/3 tests PASS`** (`license-admin-desktop/src-tauri`).
- **Frontend & Đóng Gói Release (`smart-cut-quote`):**
  - `npm audit --omit=dev` = **`found 0 vulnerabilities`**; `npx tsc --noEmit` = **`0 errors`**.
  - Toàn bộ Vitest Suite: **`105/105 test files PASS · 1.136/1.136 tests PASS`**.
  - Release Build (`npm run tauri:build:release -- --no-bundle`): **`exit 0`**, xuất `src-tauri/target/release/smart-cut-quote.exe` (`11.05 MB`), `DIST_SOURCEMAPS=0`, quét nhị phân ASCII & UTF-16 xác nhận **`0` rò rỉ tên người dùng/đường dẫn máy phát triển**, `GIT_NODE_MODULES=0`.

---

## 6. Cập Nhật Trạng Thái Khắc Phục & Nghiệm Thu Sau Đợt Vá `P0 → P1 → P2` (2026-11-26)

- **Kế hoạch triển khai chi tiết:** `docs/PLAN_REMEDIATION_P0_P1_P2_2026-11-26.md`
- **Trạng thái tổng thể:** **ĐÃ HOÀN TẤT KHẮC PHỤC TOÀN BỘ `1 CRITICAL · 8 HIGH · 7 MEDIUM · LOW/HARDENING` PHẦN MÃ NGUỒN & HẠ TẦNG CLOUDFLARE (`GO — SẴN SÀNG ĐÓNG GÓI PRODUCTION`).**

### 6.1. Tóm Tắt Các Bản Vá Đã Triển Khai

1. **Đợt P0 (`CRIT-01`, `HIGH-01`, `HIGH-02`):**
   - Khôi phục `isLicenseBlocking(state)` tại `licenseService.ts:40-47`; chặn mount `<Routes>` khi `licenseState === null` hoặc `blocking === true` tại `App.tsx:139-198`; bổ sung prop `blocking` & nút Đóng tại `ActivationDialog.tsx:75-120` để người dùng `Trial` không bị kẹt; đồng bộ kiểm tra hạn định kỳ `<= 3600s` & `visibilitychange`.
   - Tách bộ lọc `sanitizeNestingSvg()` tại `src/lib/svgSanitizer.ts` giữ an toàn `<use href="#...">` nội bộ của `jagua-rs` trong khi chặn `<script>`, `<style>`, `<foreignObject>`, SMIL animation và CSS `url(...)` ngoại vi.
   - Chuyển `nestingService.ts` & `TauriFileService.ts` sang IPC `read_dxf_file`/`write_dxf_file`; bổ sung IPC `read_image_bytes` kiểm tra đuôi, dung lượng `<= 25 MB`, magic header ảnh và chặn UNC/ADS/reparse point trên toàn bộ chuỗi `ancestors()`; cập nhật `FileUpload.tsx` & `PhotoToCadModal.tsx` sang `getCurrentWebview().onDragDropEvent` của Tauri v2.
2. **Đợt P1 (`HIGH-03..08` + Chống Ping-Pong `previous_lease`):**
   - Triển khai `consumeRateLimit` (`license-server/src/lib/ratelimit.ts`) kiểm tra ngưỡng **trước** `kv.put()` và bọc `try/catch` chống sập `HTTP 500` trên gói Workers Free; gắn `bodyLimit` (`16 KB` / `128 KB` / `1.5 MB`) tại `src/index.ts`; ép đuôi `.dxf` 3 lớp (`sanitizeDxfFilename` tại `feedback.ts`, `telegram.ts`, `license-admin-desktop/src/app.js`).
   - Tắt công khai `Preview URLs` (`preview_urls = false` trong `wrangler.toml` + tắt trên Cloudflare Dashboard → `https://4ccb59d4-smartcut-license.truyentungoc.workers.dev/health` trả về `404 Not Found`); bật `Strict-Transport-Security` và `[observability] enabled = true` (**Active Version: `76c37d97-48fb-4fc7-a708-a46dfd636e96`**).
   - Gia cố chống CSRF + `Host` DNS Rebinding + `path.sep` cho `admin-ui.mjs`; bật CSP chặt, ép `https://`, xóa `protected_admin_secret` khi đổi origin `server_url`, URL-encode path params và đặt timeout 15s + `redirect::Policy::none()` cho `license-admin-desktop`.
   - Đổi `LICENSE_FAIL_CLOSED_ON_VERIFY_ERROR = 'false'` trong `.tools/Enter-SmartCutEnvironment.ps1` khôi phục Offline Grace; khóa toàn bộ 5 đường vượt rào Offline Trial (`DPAPI pOptionalEntropy`, xóa nhánh `trial.json`, bắt buộc `fingerprint: String`, chống lùi giờ/giờ tương lai, neo phụ `HKCU\Software\T2NGroup\SmartCutQuote\License\TrialAnchor`); bổ sung migration D1 `0003_machine_migration_guard.sql` (`fp_migrations_used < max_machines` & `fp_migrated = 0 -> 1`) khóa một chiều nâng cấp fingerprint 4 trường → 5 trường, chống luân chuyển ping-pong `previous_lease`.
3. **Đợt P2 (`MED-01..07`, `LOW-02..03`, `HARD-01..06`):**
   - `MED-01` & `MED-02`/`LOW-02`: Thêm timeout 60s + giới hạn `input.dxf <= 50 MB` + dọn `%TEMP%\scq-dwg-*` trong `dwg_converter.rs`; hợp nhất `validate_local_non_unc_file_path` vào `validate_dxf_path` chặn UNC SMB, `\\?\`, `:`, `CON.v1.dxf` và NTFS Junction `0x400`.
   - `MED-03`: Thêm `POST /deactivate` nguyên tử có cooldown 30 ngày (`deactivate.ts`), ký `lic_exp` vào payload Ed25519 JWT, và đồng bộ `guard::ensure_active_license()` kiểm tra hạn thực tế `now_ts` trên máy bật 24/7.
   - `MED-04` & `MED-05`: Đăng ký migration SQLite `version: 7` (`012_consolidated_revisions_tasks_settings.sql`) an toàn dưới `PRAGMA foreign_keys = ON` (không lặp cột `validity_days`); sửa `backup.rs` sao lưu kèm `-wal`/`-shm` và đổi tên độc quyền `live_db` trước khi xóa `-wal`.
   - `MED-06`, `MED-07` & `LOW-03`/`HARD-01..05`: Tách `vendor-*` trong `vite.config.ts` khỏi `scripts/obfuscate.mjs`; thêm `html2canvas` & `overrides` `uuid@^11.1.1`; bổ sung fixtures DXF trong repo để xanh hóa 100% Vitest; che `maskLicenseKey` trên `Header.tsx`; chuẩn hóa hex `computeCrashSignature`; gỡ plugin dư `opener`; tham số hóa `periodDays`; clamp `n_workers`/`time_limit`/`json_input`; bổ sung `scripts/tauri-release-build.mjs` ẩn đường dẫn máy build qua `CARGO_ENCODED_RUSTFLAGS` và gỡ `node_modules` khỏi Git index (giữ nguyên file trên đĩa).

### 6.2. Bằng Chứng Kiểm Chứng Sau Khi Vá (Fresh Verification)

- **`license-server`:** `npm audit --omit=dev` → **`0 vulnerabilities`** · `npx vitest run` → **`8/8 files · 33/33 tests PASS`** · `node --test scripts/__tests__/adminUiSecurity.test.mjs` → **`PASS`**.
- **`smart-cut-quote` Frontend:** `npm audit --omit=dev` → **`0 vulnerabilities`** · `npx tsc --noEmit` → **`0 errors`** · `npx vitest run` → **`105/105 files · 1136/1136 tests PASS`**.
- **Rust Backend (`src-tauri` & `license-admin-desktop`):** `cargo test --lib --tests -- --test-threads=1` (chạy trực tiếp dưới `Enter-SmartCutEnvironment.ps1`) → **`81/81 tests PASS`** (`smart-cut-quote`) và **`3/3 tests PASS`** (`license-admin-desktop`).
- **Cloudflare Production Live Check:** `/health` trả `200 OK` kèm `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Cache-Control: no-store`; `/admin/licenses` không secret trả `401`; Preview URL cũ `4ccb59d4` trả `404 Not Found`.

### 6.3. Kết Quả Vệ Sinh Dữ Liệu & File Cuối Cùng (Đã Phê Duyệt & Hoàn Tất)

1. **`LOW-01` (Dọn dữ liệu `production-test` trên D1 `smartcut_license`):** Đã xóa bản ghi `production-test` trong `licenses`/`machines` và các dòng `audit_log` thử nghiệm; xác nhận cả 4 bảng trên D1 Production sạch `0` dòng test.
2. **`HARD-05` (Xóa 4 file rác / dead-code trên ổ đĩa cục bộ):** Đã xóa `0`, `1`, `src-tauri\src\commands\dxf_converter.rs`, `src-tauri\src\commands\sparrow_cli.rs` và gỡ khai báo khỏi `src-tauri\src\commands\mod.rs`.

### 6.4. Bộ Cài Thương Mại Production Đã Đóng Gói (`GO — SIGNED OFF`, Demo 30 Ngày)

- **Cấu hình Demo / Trial:** `TRIAL_DAYS = 30` (`src-tauri/src/license/mod.rs:16`), đã xóa bản build 7 ngày cũ và đóng gói mới hoàn toàn.
- **Lệnh đóng gói:** `npm run tauri:build:prod` → **`TAURI_PROD_BUILD_EXIT = 0`**
- **Nhị phân Release (`smart-cut-quote.exe`):** `11.05 MB` · `strip = true` · `lto = "thin"` · Quét chuỗi đường dẫn máy build (`CONTAINS_KAMIRA`): **`False`**
- **Bộ cài NSIS (`.exe`):**
  - Đường dẫn: `smart-cut-quote/src-tauri/target/release/bundle/nsis/SmartCut - A product of T2N Group_0.1.0_x64-setup.exe` (`5.86 MB`)
  - `SHA-256`: `7CA93C5693FA0127D0957AE1FBBA1E12BA286C40273C633108307D093F10B516`
- **Bộ cài Windows Installer (`.msi`):**
  - Đường dẫn: `smart-cut-quote/src-tauri/target/release/bundle/msi/SmartCut - A product of T2N Group_0.1.0_x64_en-US.msi` (`7.43 MB`)
  - `SHA-256`: `7A1D61CA23316736308F84FC9CD1A0A829304FC12CCF878C882CAABE2767B48E`
