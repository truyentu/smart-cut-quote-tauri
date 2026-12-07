# SmartCut Pre-Production Security Remediation Plan (P0 → P1 → P2)

> **For agentic workers:** REQUIRED SUB-SKILL: Use brand-dev-kit:subagent-driven-development (recommended) or brand-dev-kit:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Khắc phục triệt để các lỗ hổng bảo mật và lỗi hồi quy trong `docs/SECURITY_REAUDIT_CARBON.md` theo đúng lộ trình ưu tiên `P0 → P1 → P2`, bao gồm toàn bộ nhóm **Critical + High (`P0` & `P1`: `CRIT-01`, `HIGH-01..08`, kèm khóa chống `previous_lease` ping-pong seat-sharing và đồng bộ `guard::ensure_active_license()`)** và toàn bộ các hạng mục code/cấu hình của **Đợt `P2` (`MED-01..07`, `LOW-02..03`, `HARD-01..06`)** — ngoại trừ các thao tác xóa file trên đĩa hoặc xóa dòng trên D1 (`LOW-01`, một phần vệ sinh file rác `HARD-05`) đang chờ phê duyệt tường minh của người dùng.

**Architecture:** Áp dụng nguyên lý Defense-in-Depth kết hợp TDD (Red → Green → Refactor) trên cả 3 mặt phẳng: (1) **Desktop Frontend & Tauri v2 IPC** (`smart-cut-quote` + `src-tauri`) khôi phục cổng chặn bản quyền ở tầng Router + `guard::ensure_active_license()` đồng bộ sau `startup_check()` với hạn thời gian thực (`now_ts` vs `lease_exp`/`license_exp`/`trial_end`), sửa sanitizer SVG cho `<use href="#...">` nội bộ, chuyển đọc/ghi DXF & ảnh sang IPC Rust kiểm soát chặt ngoài `fs:scope` (chặn UNC/ADS/Reparse Point/Reserved Names), đồng bộ `onDragDropEvent` của Tauri v2, tách `vendor-*` khỏi obfuscation, và hợp nhất SQLite migration `version: 7` (`012_consolidated_revisions_tasks_settings.sql`); (2) **Cloudflare Worker & Hạ tầng Production** (`license-server`) kiểm tra ngưỡng rate-limit trước `RATELIMIT.put()`, bọc `try/catch` chống cạn quota gói Free, thêm `bodyLimit`, cưỡng bức đuôi `.dxf` 3 lớp, khóa migrate fingerprint 1 chiều có giới hạn định mức `fp_migrations_used < max_machines` & `machines.fp_migrated = 0` trên D1 (`0003_machine_migration_guard.sql`), bổ sung `POST /deactivate` có giới hạn chống lạm dụng 30 ngày + ký `lic_exp` trong Ed25519 JWT, bật `[observability]` và tắt toàn bộ `Preview URLs`; (3) **Admin Tooling & Build/Trial Hardening** (`admin-ui.mjs`, `license-admin-desktop`, `Enter-SmartCutEnvironment.ps1`, `build.rs`, `tauri-release-build.mjs` với `--remap-path-prefix`, DPAPI `pOptionalEntropy` + Registry `HKCU` Trial Anchor).

**Tech Stack:** Rust (`tauri@2`, `ed25519-dalek@2`, `reqwest@0.12`, `windows-sys@0.61` DPAPI + Registry), TypeScript/React 19 (`vite`, `vitest`, `@mui/material`, `dompurify@3.5.0`), Cloudflare Workers (`hono@^4.13.22`, D1 SQLite, Workers KV, WebCrypto Ed25519).

---

## Tổng Quan Phân Bổ & Trạng Thái Hoàn Thành Theo Lộ Trình `P0 → P1 → P2`

| Giai đoạn | Mã phát hiện | Trạng thái hiện tại (2026-11-26) | Tệp trọng tâm |
| :--- | :--- | :--- | :--- |
| **Đợt P0** | `CRIT-01`, `HIGH-01`, `HIGH-02` (kèm cấu hình `vitest.config.ts` chống trùng `react` / `react-dom/server`) | **ĐÃ HOÀN TẤT & PASS TEST 100%** | `licenseService.ts`, `App.tsx`, `ActivationDialog.tsx`, `svgSanitizer.ts`, `SvgViewer.tsx`, `nestingService.ts`, `TauriFileService.ts`, `FileUpload.tsx`, `PhotoToCadModal.tsx`, `src-tauri/src/lib.rs`, `vitest.config.ts` |
| **Đợt P1** | `HIGH-03`, `HIGH-04`, `HIGH-05`, `HIGH-06` (kèm bản vá Vòng 2 chống `previous_lease` ping-pong & đồng bộ `guard.rs`), `HIGH-07`, `HIGH-08` | **ĐÃ HOÀN TẤT, APPLY D1 `0003`, DEPLOY WORKER (`76c37d97-48fb-4fc7-a708-a46dfd636e96`) & KHÓA PREVIEW URL (`404`)** | `license-server/src/**`, `migrations/0003_machine_migration_guard.sql`, `wrangler.toml`, `scripts/admin-ui.mjs`, `admin/app.js`, `license-admin-desktop/**`, `.tools/Enter-SmartCutEnvironment.ps1`, `src-tauri/build.rs`, `src-tauri/src/license/**` |
| **Đợt P2** | `MED-01..07`, `LOW-02..03`, `HARD-01..06` (`LOW-01` & xóa file rác trên đĩa chờ người dùng phê duyệt) | **ĐÃ HOÀN TẤT CODE/CONFIG & PASS BUILD/AUDIT/TEST 100%** *(chờ phê duyệt xóa `LOW-01` D1 & file rác trên đĩa)* | `dwg_converter.rs`, `lib.rs`, `backup.rs`, `migrations/012_consolidated_revisions_tasks_settings.sql`, `vite.config.ts`, `scripts/obfuscate.mjs`, `scripts/tauri-release-build.mjs`, `Header.tsx`, `feedbackService.ts`, `deactivate.ts` |

---

## ĐỢT P0 — Khôi Phục Chốt Chặn Bản Quyền & Vá Lỗi Hồi Quy Tính Năng Cốt Lõi (Triển Khai Ngay)

### Task P0.1 (`CRIT-01`): Khôi phục cổng khóa bản quyền `isLicenseBlocking`, chặn mount `<Routes>` khi chưa kích hoạt & thêm nút Đóng cho người dùng Trial

**Files:**
- Modify: `smart-cut-quote/vitest.config.ts`
- Modify: `smart-cut-quote/src/services/licenseService.ts`
- Modify: `smart-cut-quote/src/components/License/ActivationDialog.tsx`
- Modify: `smart-cut-quote/src/App.tsx`
- Create: `smart-cut-quote/src/services/__tests__/licenseGate.test.tsx`

- [x] **Step 1: Chuẩn hóa `vitest.config.ts` tránh nạp 2 bản sao `react` khi test `react-router-dom` & viết unit/component test thất bại (`RED`)**

Trong `smart-cut-quote/vitest.config.ts`, bổ sung alias `react`/`react-dom` trỏ về `smart-cut-quote/node_modules` và thêm `'react-router'`, `'react-router-dom'` vào `test.server.deps.inline`. Sau đó tạo `smart-cut-quote/src/services/__tests__/licenseGate.test.tsx` kiểm tra:
1. `isLicenseBlocking(state)` trả về `true` cho `NotActivated`, `Expired`, `Blocked`, và trả về `false` cho `Active`, `Trial`.
2. `ActivationDialog` khi `blocking={false}` hiển thị nút Đóng (`onClose` được gọi khi bấm Đóng/Escape), và khi `blocking={true}` ẩn nút Đóng + không gọi `onClose`.
3. `App` khi `licenseState === null` hiển thị màn hình kiểm tra bản quyền (không mount route con), khi `NotActivated`/`Expired`/`Blocked` không mount `<Routes>` mà chỉ hiển thị `ActivationDialog` ở chế độ khóa, và khi `Trial` cho phép mở rồi đóng `ActivationDialog` quay lại làm việc.

- [x] **Step 2: Chạy test xác nhận `FAIL` (`RED`)**

Run: `. 'c:\Users\Kamira\Documents\Coding_project\smart+quote\.tools\Enter-SmartCutEnvironment.ps1'; Set-Location 'smart-cut-quote'; npx vitest run src/services/__tests__/licenseGate.test.tsx`
Expected: `FAIL` do `isLicenseBlocking` đang trả về `false` cho mọi trạng thái.

- [x] **Step 3: Triển khai code tối thiểu để vượt qua test (`GREEN`)**

1. Trong `smart-cut-quote/src/services/licenseService.ts`:
```ts
export function isLicenseBlocking(state: LicenseState | null): boolean {
  if (!state) return true;
  return (
    state.state === 'NotActivated' ||
    state.state === 'Expired' ||
    state.state === 'Blocked'
  );
}
```
2. Trong `smart-cut-quote/src/components/License/ActivationDialog.tsx`:
   - Thêm props `blocking?: boolean` (mặc định `true`) và `onClose?: () => void`.
   - Cấu hình `<Dialog open={open} maxWidth="xs" fullWidth disableEscapeKeyDown={blocking} onClose={() => { if (!blocking) onClose?.(); }}>`.
   - Hiển thị nút `<Button onClick={onClose} disabled={loading || checking}>{t.common.close}</Button>` khi `!blocking && onClose`.
3. Trong `smart-cut-quote/src/App.tsx`:
   - Khi `licenseState === null`: render màn hình chờ kiểm tra bản quyền (`CircularProgress` + `t.license.statusChecking`), không mount `<Routes>`.
   - Khi `isLicenseBlocking(licenseState) === true`: không render `<Routes>` (kể cả `/cad`), chỉ render khung nền khóa kèm `<ActivationDialog open={true} blocking={true} ... />`.
   - Khi `Trial` hoặc `Active`: render `<Routes>` bình thường và truyền `blocking={false}` + `onClose={() => setActivationOpen(false)}` cho `<ActivationDialog>`.

- [x] **Step 4: Chạy lại test xác nhận `PASS` (`GREEN`)**

Run: `. 'c:\Users\Kamira\Documents\Coding_project\smart+quote\.tools\Enter-SmartCutEnvironment.ps1'; Set-Location 'smart-cut-quote'; npx vitest run src/services/__tests__/licenseGate.test.tsx`
Expected: `PASS`.

---

### Task P0.2 (`HIGH-01`): Sửa `DOMPurify` giữ `<use href="#...">` nội bộ của sơ đồ Nesting đơn tấm (`sparrow` / `jagua-rs`)

**Files:**
- Create: `smart-cut-quote/src/lib/svgSanitizer.ts`
- Modify: `smart-cut-quote/src/components/Viewer/SvgViewer.tsx`
- Modify: `smart-cut-quote/src/services/__tests__/securityHardening.test.ts`

- [x] **Step 1: Bổ sung test thất bại (`RED`) với cấu trúc SVG đơn tấm thật của `jagua-rs`**

Trong `smart-cut-quote/src/services/__tests__/securityHardening.test.ts`:
- Import `sanitizeNestingSvg` từ `../../lib/svgSanitizer`.
- Kiểm tra SVG đơn tấm có `<defs><g id="item_0_part"><path d="M 0 0 L 100 0 L 100 50 Z"/></g></defs>` và `<use transform="translate(10 20) rotate(90)" href="#item_0_part"/>` giữ nguyên `<use` và `href="#item_0_part"` (cũng như `xlink:href="#item_0_part"`).
- Kiểm tra các vector tấn công bị loại bỏ triệt để: `<use href="https://evil.example/payload.svg#x"/>`, `<use href="data:image/svg+xml;base64,PHN2Zz4="/>`, `<use href="javascript:alert(1)"/>`, `<image href="https://evil.example/leak.png"/>`, `<feImage xlink:href="https://evil.example/leak.png"/>`, `<a href="javascript:alert(1)">`, `<script>`, `<foreignObject>`, `onload`/`onclick`/`onerror`.

- [x] **Step 2: Chạy test xác nhận `FAIL` (`RED`)**

Run: `. 'c:\Users\Kamira\Documents\Coding_project\smart+quote\.tools\Enter-SmartCutEnvironment.ps1'; Set-Location 'smart-cut-quote'; npx vitest run src/services/__tests__/securityHardening.test.ts`
Expected: `FAIL`.

- [x] **Step 3: Triển khai `sanitizeNestingSvg` và tích hợp vào `SvgViewer.tsx` (`GREEN`)**

Tạo `smart-cut-quote/src/lib/svgSanitizer.ts`:
```ts
import DOMPurify, { type UponSanitizeAttributeHook } from 'dompurify';

const INTERNAL_SVG_FRAGMENT_RE = /^#[A-Za-z0-9_.:-]+$/;

export function sanitizeNestingSvg(rawSvg: string): string {
  const attrHook: UponSanitizeAttributeHook = (currentNode, hookEvent) => {
    const attr = hookEvent.attrName.toLowerCase();
    if (attr === 'href' || attr === 'xlink:href') {
      const tag = currentNode.tagName?.toLowerCase();
      const isSafeInternalUse =
        tag === 'use' && INTERNAL_SVG_FRAGMENT_RE.test(hookEvent.attrValue);
      if (!isSafeInternalUse) {
        hookEvent.keepAttr = false;
      }
    }
  };

  DOMPurify.addHook('uponSanitizeAttribute', attrHook);
  try {
    return DOMPurify.sanitize(rawSvg, {
      USE_PROFILES: { svg: true, svgFilters: true },
      ADD_TAGS: ['use'],
      ADD_ATTR: ['href', 'xlink:href'],
      FORBID_TAGS: [
        'script',
        'foreignObject',
        'iframe',
        'object',
        'embed',
        'a',
        'image',
        'feImage',
        'animate',
        'set',
      ],
      FORBID_ATTR: [
        'onload',
        'onerror',
        'onclick',
        'onmouseover',
        'onfocus',
        'onmouseenter',
      ],
    });
  } finally {
    DOMPurify.removeHook('uponSanitizeAttribute', attrHook);
  }
}
```
Cập nhật `SvgViewer.tsx:73-77` gọi `sanitizeNestingSvg(cleaned)`.

- [x] **Step 4: Chạy lại test xác nhận `PASS` (`GREEN`)**

Run: `. 'c:\Users\Kamira\Documents\Coding_project\smart+quote\.tools\Enter-SmartCutEnvironment.ps1'; Set-Location 'smart-cut-quote'; npx vitest run src/services/__tests__/securityHardening.test.ts`
Expected: `PASS`.

---

### Task P0.3 (`HIGH-02`): Vá hồi quy `fs:scope` (Re-Nesting báo giá cũ, `TauriFileService`, Photo-to-CAD `read_image_bytes`) & Drag-Drop Tauri v2 (`FileUpload.tsx`)

**Files:**
- Modify: `smart-cut-quote/src-tauri/src/lib.rs`
- Modify: `smart-cut-quote/src/services/nestingService.ts`
- Modify: `smart-cut-quote/src/platform/TauriFileService.ts`
- Modify: `smart-cut-quote/src/features/photo-to-cad/components/PhotoToCadModal.tsx`
- Modify: `smart-cut-quote/src/pages/FileUpload.tsx`
- Create: `smart-cut-quote/src/services/__tests__/fsScopeAndDragDrop.test.ts`

- [x] **Step 1: Viết bộ unit test Rust cho `validate_and_read_image_bytes` & unit test Frontend cho `nestingService`/`TauriFileService`/`onDragDropEvent` (`RED`)**

1. Trong `smart-cut-quote/src-tauri/src/lib.rs` (`#[cfg(test)] mod image_security_tests`):
   - Cho phép đọc ảnh PNG/JPEG/WEBP hợp lệ có đúng magic header.
   - Chặn đuôi lạ (`.exe`, `.dxf`, `.svg`), chặn file `.png` giả mạo chứa nội dung text/PE header, chặn đường dẫn UNC (`\\evil\share\part.png`), chặn NTFS ADS (`part.png:secret`), chặn tên thiết bị Windows có hậu tố (`CON.v1.png`), chặn file `> 25 MB`.
2. Trong `smart-cut-quote/src/services/__tests__/fsScopeAndDragDrop.test.ts`:
   - Kiểm tra `runNestingWorkflow` đọc file DXF của báo giá cũ ngoài `fs:scope` qua `invoke('read_dxf_file', { path })` ngay cả khi `plugin-fs` `readTextFile` ném lỗi `forbidden path`.
   - Kiểm tra `tauriFileService.readTextFile` / `writeTextFile` định tuyến `.dxf` sang `invoke('read_dxf_file')` / `invoke('write_dxf_file')` và định tuyến file không phải `.dxf` sang `plugin-fs`.

- [x] **Step 2: Chạy test xác nhận `FAIL` (`RED`)**

Run:
- Frontend: `npx vitest run src/services/__tests__/fsScopeAndDragDrop.test.ts`
- Rust: `cargo test --lib image_security_tests`

- [x] **Step 3: Triển khai IPC `read_image_bytes` và cập nhật Frontend (`GREEN`)**

1. Trong `smart-cut-quote/src-tauri/src/lib.rs`:
   - Cài đặt `pub fn validate_and_read_image_bytes(raw: &str) -> Result<Vec<u8>, String>` (kiểm tra đường dẫn cục bộ không UNC/`\\?\`/ADS/reparse point `0x400`/reserved names `split('.')`, đuôi `.jpg|.jpeg|.png|.webp`, kích thước `1..=25MB`, kiểm tra magic bytes PNG `\x89PNG\r\n\x1a\n`, JPEG `\xFF\xD8\xFF`, WEBP `RIFF....WEBP`).
   - Đăng ký `#[tauri::command] async fn read_image_bytes(path: String) -> Result<tauri::ipc::Response, String>` vào `tauri::generate_handler![]`.
2. Trong `smart-cut-quote/src/services/nestingService.ts`:
   - Đọc nội dung DXF qua `invoke<string>('read_dxf_file', { path: file.path })` (chỉ fallback sang `readTextFile` nếu môi trường test không mock trả chuỗi từ `invoke`).
3. Trong `smart-cut-quote/src/platform/TauriFileService.ts`:
   - Với đường dẫn kết thúc bằng `.dxf` (không phân biệt hoa thường), gọi `invoke<string>('read_dxf_file', { path })` và `invoke<void>('write_dxf_file', { path, content })`.
4. Trong `smart-cut-quote/src/features/photo-to-cad/components/PhotoToCadModal.tsx`:
   - Thay `readFile(filePath)` + `convertFileSrc(filePath)` bằng `invoke<ArrayBuffer | Uint8Array | number[]>('read_image_bytes', { path: filePath })`.
5. Trong `smart-cut-quote/src/pages/FileUpload.tsx`:
   - Chuyển từ `listen('tauri://file-drop*')` của Tauri v1 sang `getCurrentWebview().onDragDropEvent(...)` chuẩn của Tauri v2 (`enter`/`over` -> `setDragActive(true)`, `drop` -> `setDragActive(false)` + `handleDroppedFiles(event.payload.paths)`, `leave` -> `setDragActive(false)`), xử lý dọn listener an toàn khi unmount.

- [x] **Step 4: Chạy lại toàn bộ test liên quan xác nhận `PASS` (`GREEN`)**

Run:
- `npx vitest run src/services/__tests__/fsScopeAndDragDrop.test.ts src/services/__tests__/nestingCadPart.test.ts src/services/__tests__/nestingReadErrors.test.ts`
- `cargo test --lib`

---

## ĐỢT P1 — Khóa Hạ Tầng Cloudflare Worker, Admin & Môi Trường Build/Trial (Triển Khai Ngay)

### Task P1.1 (`HIGH-03`, `HIGH-07`, `HIGH-06` Server Migration): Gia cố KV Rate-Limit chống cạn quota, `bodyLimit`, ép đuôi `.dxf` 3 lớp & hỗ trợ migrate fingerprint có chữ ký `previous_lease`

**Files:**
- Create: `license-server/src/lib/ratelimit.ts`
- Create: `license-server/src/lib/sanitize.ts`
- Modify: `license-server/src/index.ts`
- Modify: `license-server/src/lib/auth.ts`
- Modify: `license-server/src/lib/db.ts`
- Modify: `license-server/src/lib/telegram.ts`
- Modify: `license-server/src/handlers/activate.ts`
- Modify: `license-server/src/handlers/verify.ts`
- Modify: `license-server/src/handlers/feedback.ts`
- Modify: `license-server/wrangler.toml`
- Modify: `license-server/test/verifyRateLimit.test.ts`
- Modify: `license-server/test/feedback.test.ts`
- Modify: `license-server/test/verify.test.ts`

- [x] **Step 1: Viết các test thất bại (`RED`) trên `license-server`**

1. Trong `verifyRateLimit.test.ts`:
   - Kiểm tra khi đã chạm ngưỡng 20 request, các request thứ 21..30 trả về `429` và **không gọi thêm `kv.put()` lần nào** (`putCalls === 20`).
   - Kiểm tra khi `kv.put()` ném lỗi `KV put() limit exceeded for the day`, `/verify` và `/activate` degrade an toàn (không sập `HTTP 500`), trong khi `/feedback` và `/crash` từ chối an toàn (`503`).
2. Trong `feedback.test.ts`:
   - Kiểm tra `POST /feedback` với `dxf_name: "../../payload.hta"`, `"run.bat"`, `"CON.v1.cmd"` được ép buộc thành tên file an toàn có hậu tố `.dxf` (`payload_hta.dxf`, `run_bat.dxf`, `part_CON_v1_cmd.dxf`).
   - Kiểm tra `screenshot_data` có phần đuôi rác sau base64 (`data:image/png;base64,AAAA<script>`) bị từ chối `400`.
   - Kiểm tra payload vượt ngưỡng `bodyLimit` trả về `413`.
3. Trong `verify.test.ts`:
   - Kiểm tra máy đã kích hoạt với fingerprint cũ (`fp-legacy-v1`) khi gửi kèm chứng chỉ `previous_lease` hợp lệ do chính server ký Ed25519 được tự động cập nhật sang fingerprint mới (`fp-guid-v2`) mà không tăng tổng số dòng `machines`, đồng thời từ chối `previous_lease` giả mạo.

- [x] **Step 2: Chạy test `license-server` xác nhận `FAIL` (`RED`)**

Run: `. 'c:\Users\Kamira\Documents\Coding_project\smart+quote\.tools\Enter-SmartCutEnvironment.ps1'; Set-Location 'license-server'; $env:LEASE_SECONDS='300'; npx vitest run`
Expected: `FAIL`.

- [x] **Step 3: Triển khai bản vá trên `license-server` (`GREEN`)**

1. Tạo `license-server/src/lib/ratelimit.ts`: đọc `kv.get(key)` trước, nếu `current >= limit` trả `{ allowed: false }` ngay **không gọi `kv.put()`**; bọc toàn bộ `get`/`put` trong `try/catch` với chính sách `'allow'` cho `/activate`, `/verify`, `/admin/*` và `'deny'` (`503`) cho `/feedback`, `/crash`.
2. Tạo `license-server/src/lib/sanitize.ts`: cài đặt `sanitizeDxfFilename(raw, fallback)` (loại bỏ đường dẫn, chuẩn hóa ASCII `[A-Za-z0-9_-]`, đổi `.` trong phần thân thành `_` chống hai phần mở rộng, chặn `CON/PRN/AUX/NUL/COM1..9/LPT1..9`, luôn gắn hậu tố `.dxf`) và `isValidScreenshotDataUrl(raw)` (neo chặt `^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$`).
3. Áp dụng `sanitizeDxfFilename` trong cả `handlers/feedback.ts` và `lib/telegram.ts`; kiểm tra IP rate-limit trước khi đọc/lưu dữ liệu trong `feedback.ts` và `verify.ts`.
4. Trong `src/index.ts`: gắn middleware `bodyLimit` của Hono (`16 KB` cho `/activate`, `/verify`, `/admin/*`; `128 KB` cho `/crash`; `1.5 MB` cho `/feedback`).
5. Trong `src/lib/db.ts` & `src/handlers/verify.ts`: bổ sung `migrateMachineFingerprint(db, key, oldFp, newFp)` nguyên tử khi client cung cấp `previous_lease` hợp lệ (`verifyLease(previousLease, env.ED25519_PUBLIC_KEY)` khớp `sub === lic.key`, `fp !== fingerprint` và `exp > iat` — kể cả khi lease ngắn hạn 7 ngày đã hết hạn trong khi `lic.expires_at >= serverTime`).
6. Trong `license-server/wrangler.toml`: thêm `preview_urls = false`.

- [x] **Step 4: Chạy lại toàn bộ test `license-server` xác nhận `PASS` (`GREEN`)**

Run: `. 'c:\Users\Kamira\Documents\Coding_project\smart+quote\.tools\Enter-SmartCutEnvironment.ps1'; Set-Location 'license-server'; $env:LEASE_SECONDS='300'; npx vitest run`
Expected: Toàn bộ suites `PASS`.

---

### Task P1.2 (`HIGH-04`): Deploy `license-server` lên Cloudflare Production & Khóa công khai `Preview URLs`

**Files:**
- Modify: `license-server/wrangler.toml` (đã thêm `preview_urls = false` ở Task P1.1)

- [x] **Step 1: Deploy bản vá lên Cloudflare Worker `smartcut-license`**

Run: `. 'c:\Users\Kamira\Documents\Coding_project\smart+quote\.tools\Enter-SmartCutEnvironment.ps1'; Set-Location 'license-server'; npx wrangler deploy`
(Tuyệt đối không in secret nào ra màn hình).

- [x] **Step 2: Kiểm tra trạng thái `Preview URLs` từ bên ngoài & tắt trên Cloudflare Dashboard nếu vẫn mở**

1. Gửi request kiểm tra `https://4ccb59d4-smartcut-license.truyentungoc.workers.dev/health` và `https://smartcut-license.truyentungoc.workers.dev/health`.
2. Nếu Preview URL cũ vẫn phản hồi `HTTP 200` (hoặc cần xác nhận công tắc `Preview` trên Dashboard đã `Disabled`): dùng `windows-desktop-use` trên cửa sổ Chrome đang mở Cloudflare Dashboard (`Workers & Pages -> smartcut-license -> Settings / Domains`) tắt `Preview URLs`, sau đó **gọi ngay `ControlStatus(release=true)`** trả lại quyền điều khiển màn hình.
3. Kiểm tra lại qua HTTPS xác nhận `https://4ccb59d4-smartcut-license.truyentungoc.workers.dev/health` bị từ chối/vô hiệu hóa hoàn toàn, trong khi `https://smartcut-license.truyentungoc.workers.dev/health` trả về `200 OK` kèm đầy đủ security headers.

---

### Task P1.3 (`HIGH-08` & lớp thứ 3 của `HIGH-07`): Gia cố CSRF + Path Traversal trong `admin-ui.mjs` và CSP + HTTPS + Xóa Secret khi đổi Host trong `license-admin-desktop`

**Files:**
- Modify: `license-server/scripts/admin-ui.mjs`
- Modify: `license-server/admin/app.js`
- Create: `license-server/test/adminUiSecurity.test.mjs`
- Modify: `license-admin-desktop/src-tauri/tauri.conf.json`
- Modify: `license-admin-desktop/src-tauri/src/main.rs`
- Modify: `license-admin-desktop/src/app.js`
- Modify: `license-admin-desktop/src/index.html`
- Modify: `license-admin-desktop/src/styles.css`

- [x] **Step 1: Viết test bảo mật cho `admin-ui.mjs` & `license-admin-desktop` (`RED`)**

1. Tạo `license-server/test/adminUiSecurity.test.mjs` (chạy bằng `node --test`) kiểm tra:
   - Chặn CSRF khi `POST /api/licenses` thiếu `X-Requested-With: SmartCutAdmin` hoặc sai `Origin` / `Sec-Fetch-Site: cross-site` (`403`).
   - Chặn path traversal đồng cấp kiểu `/../admin-evil/secret.txt` (`target.startsWith(adminDir + path.sep)` -> `403`).
   - Cho phép request hợp lệ cùng `Origin` có `X-Requested-With: SmartCutAdmin`.
2. Trong `license-admin-desktop/src-tauri/src/main.rs` (`#[cfg(test)] mod tests`), kiểm tra:
   - Chặn `http://evil.example.com` (chỉ cho phép `https://` hoặc `http://127.0.0.1` / `http://localhost` khi dev).
   - Khi đổi origin của `server_url` mà không nhập `admin_secret` mới, `protected_admin_secret` cũ bị xóa sạch (`None`).
   - `encode_uri_component` mã hóa an toàn các ký tự `/`, `?`, `#`, `&`, `%`, khoảng trắng trong `key` và `id`.
   - `protected_store` sử dụng `pOptionalEntropy` gắn ứng dụng.

- [x] **Step 2: Chạy test xác nhận `FAIL` (`RED`)**

Run:
- `node --test license-server/test/adminUiSecurity.test.mjs`
- `cargo test` trong `license-admin-desktop/src-tauri`

- [x] **Step 3: Triển khai bản vá cho `admin-ui.mjs` và `license-admin-desktop` (`GREEN`)**

1. Trong `license-server/scripts/admin-ui.mjs` & `license-server/admin/app.js`:
   - Kiểm tra chặt `X-Requested-With === 'SmartCutAdmin'`, `Origin === http://${HOST}:${PORT}` (bắt buộc có mặt trên `POST/PUT/PATCH/DELETE`), `Sec-Fetch-Site` không phải `cross-site`/`same-site`; sửa kiểm tra thư mục tĩnh dùng `resolvedAdminDir + path.sep`; gắn CSP + `X-Frame-Options: DENY` + `X-Content-Type-Options: nosniff`.
   - Cập nhật `requestJson` trong `license-server/admin/app.js` gửi `'x-requested-with': 'SmartCutAdmin'`.
2. Trong `license-admin-desktop`:
   - Bật CSP chặt trong `tauri.conf.json`: `"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' ipc: http://ipc.localhost; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'"` và chuyển `style="margin-top: 20px;"` ở `index.html:117` vào class CSS trong `styles.css` (không cần cả `'unsafe-inline'`!).
   - Trong `src/app.js:429-436`: áp dụng `sanitizeDxfFilename(item.dxf_name, ...)` ép đuôi `.dxf` trước khi gán `a.download`.
   - Trong `src-tauri/src/main.rs`: ép `https://` (trừ localhost), xóa `protected_admin_secret` khi đổi origin của `server_url`, URL-encode mọi path/query param, đặt HTTP timeout 15s + `redirect::Policy::none()`, và thêm `pOptionalEntropy` vào DPAPI.

- [x] **Step 4: Chạy lại test xác nhận `PASS` (`GREEN`)**

Run:
- `node --test license-server/test/adminUiSecurity.test.mjs`
- `cargo test` trong `license-admin-desktop/src-tauri`

---

### Task P1.4 (`HIGH-05` & `HIGH-06`): Khôi phục Offline Grace trong môi trường Build & Khóa chặt toàn bộ 5 kẽ hở Offline Trial + Migrate Fingerprint phía Rust

**Files:**
- Modify: `c:\Users\Kamira\Documents\Coding_project\smart+quote\.tools\Enter-SmartCutEnvironment.ps1`
- Modify: `smart-cut-quote/src-tauri/build.rs`
- Modify: `smart-cut-quote/src-tauri/src/license/hardware.rs`
- Modify: `smart-cut-quote/src-tauri/src/license/protected_store.rs`
- Modify: `smart-cut-quote/src-tauri/src/license/storage.rs`
- Modify: `smart-cut-quote/src-tauri/src/license/api.rs`
- Modify: `smart-cut-quote/src-tauri/src/license/scheduler.rs`
- Modify: `smart-cut-quote/src-tauri/src/commands/license.rs`
- Modify: `smart-cut-quote/src-tauri/tests/license_scheduler.rs`
- Modify: `smart-cut-quote/src-tauri/tests/license_storage.rs`

- [x] **Step 1: Viết các unit & integration tests thất bại (`RED`) cho `HIGH-05` & `HIGH-06`**

Trong `tests/license_storage.rs`, `tests/license_scheduler.rs` và `#[cfg(test)]` của `protected_store.rs` / `storage.rs`:
1. Kiểm tra `protected_store::protect` sử dụng `pOptionalEntropy` (giải mã bằng `CryptUnprotectData` với `pOptionalEntropy = NULL` phải thất bại!).
2. Kiểm tra `TrialCache` bắt buộc trường `fingerprint: String` (JSON có `"fingerprint": null` hoặc thiếu `fingerprint` hoặc sai `fingerprint` phải trả lỗi).
3. Kiểm tra nhánh migrate `trial.json` plaintext đã bị loại bỏ hoàn toàn.
4. Kiểm tra khi `trial.bin` bị xóa thủ công nhưng neo phụ `TrialAnchor` (Registry `HKCU` / anchor store) đã tồn tại trên máy, `read_or_create_trial` từ chối cấp lại chu kỳ 7 ngày mới (chuyển thẳng về trạng thái cần kích hoạt / chặn gian lận).
5. Kiểm tra `trial_state` chặn `started_at > now_ts + 300`, chặn lùi đồng hồ (`now_ts + 120 < last_seen_local_time`), và không bị tràn số nguyên khi `started_at` lớn (`saturating_add`).
6. Kiểm tra `license_config` và `license_scheduler` đều `PASS` ngay trong phiên PowerShell đã nạp `.tools/Enter-SmartCutEnvironment.ps1`.

- [x] **Step 2: Chạy `cargo test` xác nhận `FAIL` (`RED`)**

Run: `. 'c:\Users\Kamira\Documents\Coding_project\smart+quote\.tools\Enter-SmartCutEnvironment.ps1'; Set-Location 'smart-cut-quote\src-tauri'; cargo test -- --test-threads=1`
Expected: `FAIL`.

- [x] **Step 3: Triển khai bản vá cho `Enter-SmartCutEnvironment.ps1`, `build.rs` và `src/license/*` (`GREEN`)**

1. Trong `.tools/Enter-SmartCutEnvironment.ps1`: đổi `$env:LICENSE_FAIL_CLOSED_ON_VERIFY_ERROR = 'false'` và chỉ gán mặc định `$env:SMARTCUT_RELEASE_CHANNEL = 'dev'` nếu biến chưa được đặt trước. (Tuyệt đối không đụng hay in giá trị key).
2. Trong `smart-cut-quote/src-tauri/build.rs`: khi `profile == "release" && !allow_dev_release`, nếu `SMARTCUT_RELEASE_CHANNEL` chưa là `"production"` thì tự động phát `cargo:rustc-env=SMARTCUT_RELEASE_CHANNEL=production`.
3. Trong `hardware.rs`: cung cấp thêm `pub fn legacy_fingerprint() -> Result<String, String>` (4 trường cũ phục vụ đối chiếu migrate cache có chữ ký) và `pub fn dpapi_entropy() -> Vec<u8>` kết hợp hằng ứng dụng + `MachineGuid`.
4. Trong `protected_store.rs`: truyền `dpapi_entropy()` vào `pOptionalEntropy` của cả `CryptProtectData` và `CryptUnprotectData`.
5. Trong `storage.rs`:
   - Xóa hoàn toàn nhánh đọc/migrate `trial.json`.
   - Đổi `TrialCache` sang `{ pub started_at: i64, pub fingerprint: String, #[serde(default)] pub last_seen_local_time: i64 }`.
   - Ghi đồng bộ neo phụ `TrialAnchor` được mã hóa DPAPI vào `HKCU\Software\T2NGroup\SmartCutQuote\License` (`TrialAnchor`); nếu file `trial.bin` bị xóa trong khi `TrialAnchor` đã tồn tại trên máy, trả lỗi `TrialDeletedOrTampered` để `trial_state` chuyển thẳng về `LicenseState::NotActivated` (từ chối cấp lại 7 ngày mới).
6. Trong `scheduler.rs`, `api.rs`, `commands/license.rs`:
   - Dùng `claims.exp` đã xác thực chữ ký làm `lease_exp_ts`.
   - Bổ sung `resolve_cached_state_with_public_key_at` & `resolve_verify_failure_state_with_public_key`; nếu cache cũ khớp `legacy_fingerprint()` và chữ ký JWT hợp lệ thì trả `NeedsOnlineVerify` và gửi kèm `previous_lease` lên `/verify` để server nâng cấp mượt sang fingerprint 5 trường.
   - Ràng buộc chặt `trial_state`: chặn `started_at <= 0 || started_at > now_ts.saturating_add(300)`, chặn lùi đồng hồ qua `last_seen_local_time`, dùng `saturating_add` và cập nhật `last_seen_local_time`.

- [x] **Step 4: Chạy toàn bộ test Rust trực tiếp dưới môi trường `Enter-SmartCutEnvironment.ps1` (`GREEN`)**

Run: `. 'c:\Users\Kamira\Documents\Coding_project\smart+quote\.tools\Enter-SmartCutEnvironment.ps1'; Set-Location 'smart-cut-quote\src-tauri'; cargo test --lib --tests -- --test-threads=1`
Expected: `100% PASS` (0 failures).

---

### Task P1.5 (Vòng 2 — `HIGH-06` Anti-Ping-Pong & `guard.rs` Real-Time Sync): Khóa chặt lỗ hổng `previous_lease` seat-sharing bypass `max_machines` & đồng bộ `guard::ensure_active_license()`

**Files:**
- Create: `license-server/migrations/0003_machine_migration_guard.sql`
- Modify: `license-server/src/lib/db.ts`
- Modify: `license-server/src/handlers/verify.ts`
- Modify: `license-server/test/verify.test.ts`
- Modify: `smart-cut-quote/src-tauri/src/license/scheduler.rs`
- Modify: `smart-cut-quote/src-tauri/src/license/guard.rs`
- Modify: `smart-cut-quote/src-tauri/src/license/mod.rs`
- Modify: `smart-cut-quote/src-tauri/src/lib.rs`
- Modify: `smart-cut-quote/src-tauri/tests/license_scheduler.rs`

- [x] **Step 1: Khóa định mức migrate 1 chiều trên D1 & `license-server` (`0003_machine_migration_guard.sql`)**
  - Bổ sung `licenses.fp_migrations_used INTEGER NOT NULL DEFAULT 0` và `machines.fp_migrated INTEGER NOT NULL DEFAULT 0` trên D1 local & remote (`smartcut_license`).
  - Trong `migrateMachineFingerprint`: chỉ cho phép nâng cấp nguyên tử khi `fp_migrations_used < max_machines`, dòng máy cũ có `fp_migrated = 0`, và `newFp` chưa tồn tại; đánh dấu `fp_migrated = 1` + tăng `fp_migrations_used = fp_migrations_used + 1` (rollback nếu tranh chấp đồng thời).
  - Bổ sung test hồi quy chặn chuỗi ping-pong `Máy A → B → C`, `Máy A → B → A`, chuỗi nâng cấp kép trên gói `max_machines > 1`, và chặn lách `fp_migrations_used` qua chu trình `deactivate + activate`.
  - Deploy lại Cloudflare Worker `smartcut-license` (**Active Version ID: `76c37d97-48fb-4fc7-a708-a46dfd636e96`**).

- [x] **Step 2: Khóa `select_migration_previous_lease_with_public_key` ở phía Rust Client (`scheduler.rs`)**
  - Chỉ gửi `previous_lease` khi `cache.fingerprint == hardware::legacy_fingerprint()` **và** `cache.lease` có chữ ký Ed25519 hợp lệ khớp `(cache.key, legacy_fp)`.
  - Nếu `cache.bin` mang fingerprint của máy khác (không khớp cả `current_fp` lẫn `legacy_fp`), xóa ngay cache cục bộ và chuyển thẳng sang `LicenseState::Blocked { reason: "machine mismatch" }` mà **không** gửi `previous_lease` lên `/verify`.

- [x] **Step 3: Đồng bộ `guard::ensure_active_license()` với `ensure_startup_checked()` & hạn thời gian thực (`guard.rs`, `lib.rs`)**
  - Bổ sung `pub async fn ensure_active_license() -> Result<(), String>`: đợi `scheduler::ensure_startup_checked().await` hoàn tất (không bị race ở đầu phiên khởi động), tự động thử gia hạn online 1 lần nếu `lease_exp <= now_ts < license_exp`, sau đó kiểm tra trực tiếp `require_active_license_at(now_ts())` đối với cả `lease_exp`, `license_exp` và `trial_end` (chuyển trạng thái `CURRENT_STATE` ngay khi hết hạn).
  - Gắn `guard::ensure_active_license().await?` cho toàn bộ các IPC bảo vệ: `read_dxf_file`, `write_dxf_file`, `read_image_bytes`, `run_nesting_integrated`, `convert_dwg_to_dxf`, `create_cad_part_copy`, `create_cad_selected_copy`, `replace_cad_file`.

---

## ĐỢT P2 — Triển Khai Ổn Định Dữ Liệu, Obfuscation & Vệ Sinh Trước Khi Xuất Bản Bộ Cài (`MED-01..07`, `LOW-01..03`, `HARD-01..06`)

- [x] **1. `MED-01` (`dwg_converter.rs` Timeout + Chống DWG Decompression Bomb + Cleanup Temp):**
  - Thay `cmd.output()` tại `smart-cut-quote/src-tauri/src/commands/dwg_converter.rs` bằng `run_command_with_timeout` (`cmd.spawn()` + luồng hút `stderr` chống kẹt pipe + kiểm tra `try_wait()` tối đa **60 giây**, quá hạn gọi `child.kill()` + `child.wait()`).
  - Kiểm tra đầu vào bằng `validate_local_non_unc_file_path` (chặn UNC/Reparse Point/ADS), chặn kích thước đầu ra DXF `<= 50 * 1024 * 1024` (50 MB), di chuyển trực tiếp sang `persist_path` và trả `dxf: None` qua IPC.
  - Lọc `WINDOWS_RESERVED_NAMES` trong `sanitize_stem` và gọi `cleanup_stale_dwg_temp_dirs(24h)` trong `.setup()` của `lib.rs`.
- [x] **2. `MED-02` & `LOW-02` (`validate_dxf_path` Chặn UNC / `\\?\` / NTFS ADS / Reparse Point / `CON.v1.dxf`):**
  - Hợp nhất `validate_local_non_unc_file_path` vào `validate_dxf_path` tại `smart-cut-quote/src-tauri/src/lib.rs` (chỉ nhận ổ đĩa cục bộ `Prefix::Disk(_)`, chặn UNC `\\`/`//`/`\??\` chống rò rỉ Net-NTLMv2 SMB, chặn `:` ADS, chặn `FILE_ATTRIBUTE_REPARSE_POINT 0x400` trên cả file đích và toàn bộ thư mục cha, tách `split('.').next()` khi kiểm tra tên thiết bị Windows như `CON.v1.dxf`).
- [x] **3. `MED-03` (`POST /deactivate` nguyên tử + Ký `lic_exp` trong JWT + Kiểm tra hạn thời gian thực 24/7 trong `guard.rs`, `commands/license.rs` & `App.tsx`):**
  - Thêm `POST /deactivate` tại `license-server/src/handlers/deactivate.ts` + `deactivateMachineWithCooldown` nguyên tử trong `src/lib/db.ts` yêu cầu `lease` ký Ed25519 hợp lệ khớp `(key, fingerprint)`, áp trần chống lạm dụng luân chuyển máy `max(2, max_machines * 2)` lần / 30 ngày trượt không bị rò TOCTOU hay đốt kép quota khi gọi song song, xóa dòng máy trong `machines` và ghi `audit_log`; nối vào `api::deactivate` & `commands::license::license_deactivate` phía Tauri.
  - Ký thêm `lic_exp` vào payload Ed25519 JWT trên `/activate` và `/verify` và kiểm chứng phía Rust (`verify.rs`).
  - Giảm chu kỳ thức dậy kiểm tra hạn cục bộ trong `spawn_weekly_checker` và `App.tsx` xuống `<= 3600` giây (kèm đồng bộ `commands::license::license_state()` với `guard::ensure_active_license()` và bảo vệ `STATE_MUTATION_EPOCH` chống ghi đè khi kích hoạt đồng thời với `startup_check()`).
- [x] **4. `MED-04` (Migration SQLite hợp nhất `version: 7` — không xóa file `007..011` có sẵn trên đĩa):**
  - Tạo `smart-cut-quote/src-tauri/migrations/012_consolidated_revisions_tasks_settings.sql` và đăng ký làm `version: 7` trong `lib.rs:get_migrations()`: khởi tạo idempotent `quote_revisions`, `material_remnants`, `volume_discount_tiers`, nâng cấp bảng `tasks` bảo toàn dữ liệu cũ (kể cả dòng `tasks` mồ côi `quote_id` dưới `PRAGMA foreign_keys = ON`), tuyệt đối không lặp câu `ALTER TABLE quotes ADD COLUMN validity_days`; kiểm chứng thực tế từ DB trắng & DB nâng cấp qua `001..007` bằng `node:sqlite` (`sqliteMigrations.test.ts`).
- [x] **5. `MED-05` (`backup.rs` Bảo toàn dữ liệu `-wal` khi `live_db` đang bị khóa):**
  - Trong `smart-cut-quote/src-tauri/src/commands/backup.rs`: sao lưu cả `-wal`/`-shm` sang `safety_dir`, thực hiện đổi tên độc quyền `live_db` (`fs::rename`) thành công **trước**, rồi mới dọn `-wal`/`-shm` cũ; đã kiểm chứng bằng unit test khóa `FILE_SHARE_READ` thật trên Windows.
- [x] **6. `MED-06` & `HARD-02` (Tách chunk `vendor-*` khỏi `obfuscate.mjs` + `html2canvas` + `uuid@^11.1.1`):**
  - Trong `smart-cut-quote/vite.config.ts` & `scripts/obfuscate.mjs`: tách toàn bộ `node_modules/` sang các chunk `vendor-*` và chỉ làm rối code ứng dụng (`dist` sạch `eval`, `new Function`, `.map`).
  - Khai báo trực tiếp `"html2canvas": "^1.4.1"`, đồng bộ `"uuid": "^11.1.1"` + `"overrides": { "uuid": "^11.1.1" }`, gỡ `"@tsndr/cloudflare-worker-jwt"` khỏi `license-server/package.json`; đạt **`0 vulnerabilities`** với `npm audit --omit=dev` trên cả `license-server` và `smart-cut-quote`.
- [x] **7. `MED-07` (Fixtures DXF được theo dõi trong repo & xanh hóa 100% Vitest):**
  - Bổ sung bộ fixture DXF chuẩn khớp SHA-256 trong `smart-cut-quote/src/test/fixtures/mini-cad/` và đồng bộ tự động trong `src/test/setup.ts` cùng alias `react-dom/server*` và `maxWorkers: 2` trong `vitest.config.ts` (không sửa đổi hay làm yếu bất kỳ file test hiện hữu nào) → đạt **`105/105 test files PASS` (`1136/1136 tests PASS`)**.
- [x] **8. `LOW-03` & `HARD-01, 03, 04, 05 (code/git index), 06 (headers & observability)`:**
  - `LOW-03`: Che khóa bản quyền `maskLicenseKey` (`SCQ-****-****-****-XXXX`) trên `Header.tsx` và chuẩn hóa `computeCrashSignature` trả về chuỗi hex 16 ký tự `/^[a-f0-9]{16}$/` không có tiền tố `sig-`; gỡ lệnh debug ghi cứng `E:/DEV_CONTEXT_PROJECTs/...` trong `DxfRepairDialog.tsx`.
  - `HARD-01`: Gỡ bỏ hoàn toàn plugin không dùng `tauri-plugin-opener` / `@tauri-apps/plugin-opener` và quyền `"opener:default"`.
  - `HARD-03`: Tham số hóa `periodDays` bằng placeholder `?` trong `packages/core/src/database/analyticsRepository.ts`.
  - `HARD-04`: Giới hạn `n_workers` (`1..=16`), `time_limit` (`1..=600s`) và `json_input` (`<= 20 MB`) trong `smart-cut-quote/src-tauri/src/nesting_engine/mod.rs`.
  - `HARD-05` (phần code & Git index): Bổ sung `sanitize_panic_location_path` trong `feedback.rs`, chuẩn hóa `smart-cut-quote/scripts/tauri-release-build.mjs` dùng `CARGO_ENCODED_RUSTFLAGS` gắn `--remap-path-prefix` cho cả `repoRoot`, `CARGO_HOME`, `RUSTUP_HOME` và `USERPROFILE` (`npm run tauri:build:release` / `npm run tauri:build:prod`), và gỡ toàn bộ `node_modules` bị theo dõi nhầm khỏi Git index ở cả thư mục gốc lẫn `refactor_dxf_converter_js/node_modules` (`0` file `node_modules` còn tracked, giữ nguyên file trên đĩa).
  - `HARD-06` (phần code/config): Header `Strict-Transport-Security` + `X-Content-Type-Options` + `X-Frame-Options` + `Cache-Control` và `[observability] enabled = true` trong `license-server/wrangler.toml` đã hoạt động trên production (`76c37d97-48fb-4fc7-a708-a46dfd636e96`).

### Các Mục Tồn Đọng Chờ Phê Duyệt Xóa / Quyết Định Vận Hành Của Người Dùng

- [x] **`LOW-01` (Đã dọn sạch dòng dữ liệu thử nghiệm `production-test` & `audit_log` test trên Cloudflare D1 `smartcut_license` sau khi người dùng phê duyệt):**
  - Xác nhận cả 4 bảng `licenses`, `machines`, `audit_log`, `feedback_reports` trên D1 Production sạch `0` dòng rác thử nghiệm trước phát hành.
- [x] **`HARD-05` (Đã xóa 4 file rác / dead-code trên ổ đĩa cục bộ & gỡ khỏi `commands/mod.rs` sau khi người dùng phê duyệt):**
  - Đã xóa `0`, `1`, `smart-cut-quote/src-tauri/src/commands/dxf_converter.rs`, `smart-cut-quote/src-tauri/src/commands/sparrow_cli.rs`.
- [ ] **`HARD-06` & `MED-01` (Quyết định hạ tầng DNS / Gói thương mại bên ngoài code):**
  - Gắn Custom Domain chính thức (ví dụ `license.t2ngroup.vn`) thay cho `*.workers.dev` và nâng cấp gói Cloudflare Workers Paid ($5/tháng) khi lưu lượng thương mại tăng cao.
  - Xác nhận phương án bản quyền phân phối nhị phân `ODAFileConverter` đi kèm bộ cài hoặc yêu cầu khách hàng tự cài đặt ODA File Converter hợp lệ tại `C:\Program Files\ODA\...`.

---

## Bảng Kết Quả Kiểm Chứng Thực Tế (2026-11-26)

| Thành phần | Lệnh kiểm chứng | Kết quả |
| :--- | :--- | :--- |
| **`license-server` Unit & Integration** | `$env:LEASE_SECONDS='300'; npx vitest run` | **`8/8` test files PASS (`33/33` tests PASS)** |
| **`license-server` Admin UI Proxy Security** | `node --test scripts/__tests__/*.mjs` | **`1/1` suite PASS** |
| **`license-server` Production Dependency Audit** | `npm audit --omit=dev` | **`found 0 vulnerabilities`** |
| **`license-server` D1 Migration & Worker Deploy** | `wrangler d1 execute ... 0003` + `wrangler deploy` | **Active Version `76c37d97-48fb-4fc7-a708-a46dfd636e96` · `/health` `200` · Preview URL `404`** |
| **`smart-cut-quote/src-tauri` Rust Suite** | `cargo test -- --test-threads=1` | **`81/81` tests PASS (`59` lib + `22` integration)** |
| **`license-admin-desktop/src-tauri` Rust Suite** | `cargo test -- --test-threads=1` | **`3/3` tests PASS** |
| **`smart-cut-quote` Full Vitest Suite** | `npx vitest run` | **`105/105` test files PASS (`1136/1136` tests PASS)** |
| **`smart-cut-quote` Production Build + Release Binary** | `npm run tauri:build:release -- --no-bundle` | **`exit 0` (`vendor-*` tách rời, `hasEval=false`, `hasNewFunction=false`, `0` `.map`, `0` rò rỉ đường dẫn `Kamira` trong `smart-cut-quote.exe`)** |
| **`smart-cut-quote` Production Dependency Audit** | `npm audit --omit=dev` | **`found 0 vulnerabilities`** |
