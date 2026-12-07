# Báo cáo Kiểm toán Bảo mật Pre-Production — SmartCut (`smart-cut-quote-tauri`)

- **Ngày khảo sát:** 2026-11-25
- **Phạm vi:** Tauri v2 Desktop App (`smart-cut-quote` + `src-tauri`), Core Library (`packages/core`), và License & Feedback Server (`license-server` Cloudflare Worker).
- **Phương pháp khảo sát:** OWASP Desktop App Security + Tauri v2 Security Checklist + Static Code Review (Rust IPC, Capabilities, CSP, DOM/SVG XSS, SQLite, License Crypto/Storage, Cloudflare Worker API) + Supply-Chain Audit (`npm audit`).
- **Tổng quan kết quả:** **4 Critical · 7 High · 5 Medium · 2 Low** (SQLite parameterized queries: **PASS — 0 SQL Injection**).

---

## 1. Nhóm CRITICAL (Bắt buộc khắc phục trước khi đóng gói Production)

### C1. Thực thi file `.exe` tùy ý (RCE) qua `convert_dwg_to_dxf`
- **Vị trí:** `smart-cut-quote/src-tauri/src/commands/dwg_converter.rs` (`L18`, `L48-L54`, `L136`, `L165`, `L169`).
- **Nguyên nhân:** `DwgConvertOptions.binary_path` nhận đường dẫn thực thi trực tiếp từ frontend IPC và gọi `Command::new(&binary)` mà không xác thực; `target_version` cũng không qua allowlist.
- **Khắc phục:**
  - Gỡ bỏ hoàn toàn việc cho phép IPC truyền `binary_path` tùy ý (chỉ dùng binary bundled `resources/oda/ODAFileConverter.exe` hoặc đường dẫn chuẩn `C:\Program Files\ODA\...\ODAFileConverter.exe` có tên file chính xác là `ODAFileConverter.exe`).
  - Giới hạn `target_version` theo allowlist cố định (`ACAD2018`, `ACAD2013`, `ACAD2010`, `ACAD2007`, `ACAD2004`, `ACAD2000`, `ACAD14`, `ACAD12`).
  - Sanitize `original_stem` và giới hạn dung lượng input DWG (`<= 100 MB`).

### C2. Fallback Public Key mặc định là khóa test công khai RFC 8032 & URL `http://127.0.0.1:8787`
- **Vị trí:** `smart-cut-quote/src-tauri/src/license/mod.rs` (`L15`, `L63-L69`).
- **Nguyên nhân:** `DEFAULT_LICENSE_PUBLIC_KEY` (`11qYAYKxCrfVS/7TyWQHOg7hcvPapiMlrwIaaPcHURo=`) là public key mẫu RFC 8032 Vector #1 (private key công khai). Nếu build release quên truyền `SMARTCUT_LICENSE_PUBLIC_KEY` hoặc `LICENSE_SERVER_URL`, bản thương mại có thể bị giả mạo license offline vô hạn và kết nối plaintext HTTP localhost.
- **Khắc phục:**
  - Ở build release (`#[cfg(not(debug_assertions))]`), enforce kiểm tra cứng: từ chối biên dịch hoặc fail-closed nếu `SMARTCUT_LICENSE_PUBLIC_KEY` trống/trùng khóa test RFC 8032 hoặc `LICENSE_SERVER_URL` không phải `https://`.

### C3. Chuỗi leo thang XSS → Đọc/Ghi file tùy ý trên Windows (`csp: null` + SVG XSS + IPC không giới hạn)
- **Vị trí:**
  - `smart-cut-quote/src-tauri/tauri.conf.json` (`L26`): `"csp": null`.
  - `smart-cut-quote/src/components/Viewer/SvgViewer.tsx` (`L54`, `L70`, `L309`): `dangerouslySetInnerHTML={{ __html: svgContent }}` chưa sanitize + cho phép `fetch` URL `http`/`https`.
  - `smart-cut-quote/src-tauri/src/lib.rs` (`L81-L107`): `write_debug_log`, `read_dxf_file`, `write_dxf_file` đọc/ghi bất kỳ đường dẫn & đuôi file nào trên ổ đĩa, vượt qua `fs:scope`.
- **Khắc phục đồng bộ 3 lớp:**
  1. Bật **CSP nghiêm ngặt** trong `tauri.conf.json` (chặn inline script, external script, `object-src 'none'`, `frame-ancestors 'none'`).
  2. Sanitize SVG trong `SvgViewer.tsx` (dùng `DOMPurify` profile SVG, chặn `<script>`, `<foreignObject>`, `on*`, `javascript:`), đồng thời chặn `http://`/`https://` trong `loadSvg`.
  3. Siết chặt IPC file trong `lib.rs`:
     - `read_dxf_file` / `write_dxf_file`: chỉ cho phép file thường (không symlink/reparse point) có đuôi `.dxf`, giới hạn dung lượng (`<= 50 MB`), chặn đường dẫn thiết bị Windows reserved.
     - `write_debug_log`: chỉ cho phép ghi file `.json`/`.log`/`.txt` dung lượng `<= 10 MB` trong thư mục log ứng dụng (hoặc tách riêng lệnh export feedback bundle có kiểm tra đuôi `.json`), tắt tự động ghi debug log ra ổ đĩa khi ở chế độ production.

### C4. Thư viện `jspdf <= 4.2.0` dính CVE Critical & High (`GHSA-f8cm-6447-x5h2`, `GHSA-pqxr-3g65-p328`)
- **Vị trí:** `smart-cut-quote/package.json` (`"jspdf": "^3.0.3"`).
- **Khắc phục:** Nâng cấp `jspdf` lên `>= 4.2.1` (cùng bản vá `dompurify`, `react-router-dom`, `vite`, `rollup`) và chạy lại toàn bộ unit test PDF.

---

## 2. Nhóm HIGH (Nên xử lý triệt để trước khi đóng gói)

### H1. License Client Fail-Open khi server trả về `HTTP 403` (Revoked / Expired)
- **Vị trí:** `smart-cut-quote/src-tauri/src/license/api.rs` (`L28-L56`), `scheduler.rs` (`L71-L93`).
- **Khắc phục:** Phân biệt rõ `LicenseError::Rejected` (HTTP 401/403/404 → khóa ngay + xóa cache) với `LicenseError::Network` (mất mạng thật → cho chạy offline đến hết `lease_exp`); bổ sung HTTP timeout 15 giây cho `reqwest::Client`.

### H2. Bypass Trial & DPAPI qua biến môi trường `SCQ_LICENSE_DIR` + `trial.json` plaintext + Fingerprint yếu
- **Vị trí:** `smart-cut-quote/src-tauri/src/license/storage.rs` (`L29-L32`, `L50-L52`, `L100-L114`), `hardware.rs`.
- **Khắc phục:** Giới hạn `SCQ_LICENSE_DIR` / `SCQ_TELEMETRY_DIR` chỉ hoạt động trong `#[cfg(any(test, debug_assertions))]`; mã hóa DPAPI cho file trial (`trial.bin`) kèm ràng buộc fingerprint; bổ sung Windows `MachineGuid` vào `hardware::fingerprint()` (giữ tương thích migrate mượt).

### H3. `license-server`: Sinh License Key bằng `Math.random()` (không an toàn mật mã)
- **Vị trí:** `license-server/src/handlers/admin.ts` (`L7`).
- **Khắc phục:** Dùng `crypto.getRandomValues()` với rejection sampling (hoặc modulo trên `ALPHABET.length === 32` vì 32 là lũy thừa của 2 → `byte & 31` hoàn toàn không lệch phân phối!).

### H4. `license-server`: Auth timing leak, thiếu Rate-Limit `/activate` & `/admin/*`, Race Condition `max_machines`, và Bypass Rate-Limit `/feedback`
- **Vị trí:** `license-server/src/lib/auth.ts`, `handlers/activate.ts`, `handlers/feedback.ts` (`L82`, `L221`), `handlers/admin.ts`.
- **Khắc phục:**
  - Constant-time compare trên SHA-256 digest cho `ADMIN_SECRET` + kiểm tra secret không rỗng + rate-limit brute-force theo IP cho `/admin/*`.
  - Thêm KV rate-limit theo IP cho `/activate` + kiểm tra đầu vào (`admin.ts`) + gom lỗi enumeration hợp lý.
  - Sửa TOCTOU `max_machines` bằng truy vấn SQL có điều kiện nguyên tử.
  - Trong `feedback.ts`: luôn áp rate-limit theo **IP** (không cho override bằng `license_key` tùy ý) để chống spam D1/Telegram.

### H5. `hono <= 4.13.15` có CVE bypass wildcard middleware (`GHSA-h7mg-cq63-vhpq`) trên `/admin/*`
- **Vị trí:** `license-server/package.json`.
- **Khắc phục:** Nâng cấp `hono >= 4.13.16` và kiểm tra lại toàn bộ test `license-server`.

### H6. Lệnh CLI cũ (`convert_dxf_to_json`, `run_nesting`, `greet`) vẫn đăng ký trong IPC
- **Vị trí:** `smart-cut-quote/src-tauri/src/lib.rs` (`L123-L127`), `dxf_converter.rs`, `sparrow_cli.rs`, `tauri.conf.json` (`L40-L41`).
- **Khắc phục:** Gỡ `greet`, `convert_dxf_to_json`, `run_nesting` khỏi `invoke_handler` và kiểm tra bỏ đóng gói `dxf-converter.exe`/`sparrow-cli.exe` nếu không còn tham chiếu.

### H7. Quyền `fs` quá rộng (`capabilities/default.json`), Excel Formula Injection & `xlsx@0.18.5` + Giới hạn size trong `backup.rs`
- **Vị trí:** `src-tauri/capabilities/default.json` (`L11-L16`), `src-tauri/src/commands/backup.rs` (`L109`, `L319-L349`), `src/services/excelExportService.ts`.
- **Khắc phục:**
  - Gỡ `fs:allow-download-read-recursive` và `fs:allow-desktop-write` (dùng scope động từ `dialog:open`/`dialog:save`).
  - Trong `backup.rs`: giới hạn kích thước đọc `<= 256 MB`, kiểm tra đuôi `.db`/`.bak`/`.sqlite`, kiểm tra regular file (chặn symlink).
  - Trong `excelExportService.ts`: sanitize ô chuỗi chống CSV/Excel Formula Injection (`=`, `+`, `-`, `@`, `\t`, `\r`); cân nhắc chuyển từ `xlsx@0.18.5` sang `exceljs` hoặc bản SheetJS đã vá.

---

## 3. Nhóm MEDIUM & LOW (Tối ưu trước khi đóng gói phát hành)

- **M1 (`license/verify.rs` & `scheduler.rs`):** Xác thực JWT header `alg === "EdDSA"`, kiểm tra `claims.sub === cache.key` và chặn `claims.iat` vượt xa thời gian hiện tại.
- **M2 (`src-tauri/Cargo.toml`):** Thêm `[profile.release]` (`strip = true`, `lto = "thin"`, `codegen-units = 1`, `panic = "abort"`) để xóa debug symbols & giảm dung lượng binary.
- **M3 (`vite.config.ts`):** Bật `esbuild: { drop: ['console', 'debugger'] }` và `build.sourcemap = false` khi build production.
- **M4 (Secrets Hygiene):** File `debug_output/cad-mvp/license-diagnostic-20261123/.dev.vars` tuy đã nằm trong `.gitignore` (`debug_output/` & `.dev.vars`) nhưng cần dọn sạch cục bộ trước khi nén/chuyển giao mã nguồn.
- **L1 (`license-server/src/index.ts`):** Thêm middleware gắn header `X-Content-Type-Options: nosniff` và `Cache-Control: no-store`.
- **L2 (SQLite):** Toàn bộ `packages/core/src/database/*.ts` và `license-server/src/lib/db.ts` đã dùng parameterized `?` — **không có lỗ hổng SQL Injection**.

---

## 4. Lộ trình khắc phục đề xuất (3 đợt gọn, dễ kiểm chứng)

1. **Đợt 1 — Vá ngay toàn bộ Critical & High phía Desktop (Rust + Tauri + React):**
   - Khóa `dwg_converter.rs` (C1), bật CSP + DOMPurify SVG + siết `read_dxf_file`/`write_dxf_file`/`write_debug_log` (C3), thu hẹp `capabilities/default.json` & `backup.rs` (H7), gỡ legacy CLI IPC (H6), hardening `license/` (`mod.rs`, `verify.rs`, `api.rs`, `scheduler.rs`, `storage.rs`) (C2, H1, H2, M1), hardening `Cargo.toml` + `vite.config.ts` (M2, M3), chống Formula Injection trong `excelExportService.ts` (H7).
2. **Đợt 2 — Vá toàn bộ License Server (Cloudflare Worker):**
   - `crypto.getRandomValues` tạo key (H3), constant-time `ADMIN_SECRET` + rate-limit `/admin/*` & `/activate` + atomic `max_machines` + IP rate-limit `/feedback` (H4), thêm security headers (L1), nâng cấp `hono >= 4.13.16` (H5).
3. **Đợt 3 — Nâng cấp Dependencies có CVE:**
   - Nâng cấp `jspdf >= 4.2.1` (C4), `dompurify`, `react-router-dom`, `vite`, `rollup`, đánh giá thay thế `xlsx@0.18.5` (H7), chạy toàn bộ test Rust + Vitest + License Server + Build Production.

---

## 5. Trạng thái khắc phục & Bằng chứng kiểm chứng (2026-11-25)

**Trạng thái:** ĐÃ HOÀN TẤT CẢ 3 ĐỢT (C1–C4, H1–H7, M1–M4, L1) — Sẵn sàng đóng gói Production.

- **Rust Desktop Backend (`smart-cut-quote/src-tauri`):** **65/65 tests PASS** (`--lib`: 50/50 PASS gồm `dwg_converter`, `dxf_path_security_tests`, `backup`, `hardware` Windows `MachineGuid`, CAD file durability, Sparrow nesting; integration `license_config` 1/1, `license_scheduler` 7/7, `license_storage` 2/2, `license_verify` 5/5).
- **Cloudflare `license-server`:** **7/7 suites · 24/24 tests PASS** (`LEASE_SECONDS=300 npx vitest run`) · `npm audit --omit=dev` = **0 vulnerabilities** (`hono@^4.13.22`).
- **Desktop Frontend (`smart-cut-quote`):** `npx tsc --noEmit` = **0 errors** · Vitest **7/7 suites · 158/158 tests PASS** (gồm `securityHardening.test.ts` 3/3 cho `exceljs@^4.4.0` + Formula Injection + `dompurify@^3.5.0` SVG XSS, và `plotExportPdf.test.ts` 4/4 với `jspdf@^4.2.1`) · `npx vite build` = **exit code 0** (`sourcemap: false`, `drop: ['console', 'debugger']`) · `npm audit --omit=dev` = **0 Critical · 0 High** (chỉ còn 2 Moderate gián tiếp `uuid < 11.1.1` nhánh v3/v5/v6 không sử dụng trong `exceljs`).
- **Secrets Hygiene (M4):** Đã xóa file diagnostic cục bộ `debug_output/cad-mvp/license-diagnostic-20261123/.dev.vars`.
- **Lưu ý đóng gói Production:** Khi chạy `tauri build` / `cargo build --release`, bắt buộc truyền `LICENSE_SERVER_URL=https://...` (non-local) và `SMARTCUT_LICENSE_PUBLIC_KEY=<production_ed25519_pub_b64>` (không chấp nhận khóa test RFC 8032). Đồng thời đảm bảo ổ `C:` còn trống tối thiểu ~3–5 GB trước khi đóng gói release installer.
