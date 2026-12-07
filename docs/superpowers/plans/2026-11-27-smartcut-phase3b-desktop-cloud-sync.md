# Kế hoạch Thiết kế & Triển khai Giai đoạn 3B: Đồng bộ Đám mây Hai chiều Tùy chọn cho Desktop Windows (`.EXE` / `.MSI` ↔ SmartCut Web SaaS)

- **Ngày lập:** 2026-11-27
- **Đặc tả gốc:** [2026-11-27-smartcut-web-saas-design.md](../specs/2026-11-27-smartcut-web-saas-design.md)
- **Phạm vi:** `smart-cut-quote/src-tauri`, `smart-cut-quote/src/platform`, `smart-cut-quote/src/components/SaaS`, `smart-cut-quote/src/components/Layout/Header.tsx`, `smart-cut-quote/src/components/Settings/CompanyTab.tsx`, `marketing-web/public/downloads`
- **Nguyên tắc bất biến:**
  1. **100% Offline-First mặc định trên Desktop:** Không bắt buộc đăng nhập đám mây, không ảnh hưởng cơ chế kích hoạt/kiểm tra bản quyền `MachineGuid` (`commands::license::*`).
  2. **Không xóa bất kỳ tệp nào (`0` file deletions):** Ngay cả quá trình xuất/nhập SQLite snapshot trên Rust sử dụng trực tiếp SQLite Online Backup API (`sqlite3_backup_init` + `:memory:` `sqlite3_serialize` / `sqlite3_deserialize`) kết hợp `PRAGMA wal_checkpoint(TRUNCATE)` — không cần xóa file tạm hay xóa sidecar `-wal`/`-shm` thủ công, triệt tiêu hoàn toàn lỗi khóa file Windows (`OS error 32`).
  3. **Bảo toàn tuyệt đối CSP của Tauri WebView:** Toàn bộ giao tiếp HTTPS tới `/saas/*` trên Desktop đi qua Rust `reqwest` (`rustls-tls`) thay vì mở rộng `connect-src` trên WebView hay nới lỏng CORS cho `tauri.localhost`.

---

## 1. Kiến trúc Chi tiết 4 Phân hệ Cốt lõi

### 1.1. Phân hệ Rust Native Cloud Sync & Atomic SQLite/VFS Engine (`src-tauri/src/commands/cloud_sync.rs`)
1. **Giao tiếp HTTPS An toàn (`saas_api_json`):**
   - Chỉ cho phép endpoint bắt đầu bằng `/saas/` tới `saas_server_url()` (mặc định `https://smartcut-license.truyentungoc.workers.dev`, hỗ trợ `SCQ_SAAS_API_URL` trong `#[cfg(any(test, debug_assertions))]` phục vụ kiểm thử tích hợp).
2. **Kiểm tra dữ liệu cục bộ & Sao lưu tự động trước đồng bộ lần đầu:**
   - `inspect_local_database_for_sync`: Đếm `quotes_count`, `custom_clients_count` (`id != 'cash_sales'`), `remnants_count` → trả về `has_user_data`.
   - `create_cloud_sync_safety_backup`: Dùng `sqlite3_backup_init` chụp nguyên tử toàn bộ `smart_cut_quote.db` (kể cả các frame đang nằm trong `-wal`) ra `<app_data_dir>/backups/smart_cut_quote.pre_cloud_sync_<timestamp>.bak` và kiểm chứng bằng `validate_sqlite_backup_path` (`SHA-256` + magic header + schema markers).
3. **Chống đồng bộ giả (`compute_desktop_db_fingerprint`):**
   - Băm `SHA-256` tất định trên dữ liệu nghiệp vụ thực tế của các bảng (`company_info`, `settings` trừ `last_backup_at`, `material_stock`, `material_remnants`, `machines`, `operations`, `clients`, `client_contacts`, `quotes`, `quote_counter`, `quote_revisions`, `tasks`) **cộng với chữ ký `SHA-256` nội dung thực tế trên đĩa của các file CAD/ảnh được tham chiếu trong `quotes.data`**.
   - Nếu fingerprint không đổi so với lần đồng bộ gần nhất → bỏ qua `PUT /saas/workspace/db`, giữ nguyên `db_revision`.
4. **Chiều Desktop → Cloud/Web (`push_desktop_workspace_to_cloud`):**
   - Sao chép trực tuyến `smart_cut_quote.db` vào kết nối `:memory:` bằng `sqlite3_backup_init` (không đóng `tauriDatabase`, không khóa giao diện).
   - Quét `quotes.data`, `quote_revisions.data`, `company_info.logo_path`:
     - Đọc nội dung hiện tại trên ổ đĩa của từng file `.dxf` / ảnh (`.png`, `.jpg`, `.jpeg`, `.webp`), tính `SHA-256` thực tế (bắt trọn cả trường hợp sửa trực tiếp bằng `Save` trong MiniCAD).
     - Chuẩn hóa đường dẫn trong bản chụp `:memory:` sang `vfs://workspace/<sha256>/<safe_filename>` (giữ nguyên đường dẫn Windows cục bộ trong `smart_cut_quote.db` gốc trên máy!).
     - Cập nhật bảng `_scq_vfs_manifest` và đồng bộ bảng `_scq_migrations` (`1..7`), kiểm tra `PRAGMA integrity_check == 'ok'`.
   - Tải các blob mới lên `PUT /saas/workspace/files/:sha256`.
   - Xuất byte SQLite sạch ở chế độ rollback journal (`sqlite3_serialize`), nén `gzip` (`flate2`), gửi `PUT /saas/workspace/db` kèm `X-Expected-Revision`.
5. **Chiều Web/Cloud → Desktop (`pull_cloud_workspace_to_desktop` + `resolve_or_materialize_vfs_path`):**
   - Tải `GET /saas/workspace/db`, đối chiếu `X-DB-Sha256`, giải nén `gzip` vào `:memory:` (`sqlite3_deserialize`), kiểm tra `PRAGMA integrity_check == 'ok'` + schema SmartCut + đồng bộ hai chiều `_scq_migrations` ↔ `_sqlx_migrations` (kèm đúng `SHA-384` checksum của 7 file migration để `tauri-plugin-sql` không bao giờ chạy trùng migration khi khởi động lại `.exe`).
   - Tải toàn bộ blob CAD/ảnh từ `_scq_vfs_manifest` và các đường dẫn `vfs://workspace/<sha256>/<filename>` trong `quotes.data` / `quote_revisions.data` / `company_info.logo_path`, kiểm tra `SHA-256` từng file, ghi nguyên tử vào `<app_data_dir>/cloud-vfs-cache/<sha256>/<safe_filename>`.
   - Ánh xạ toàn bộ tham chiếu `vfs://workspace/<sha256>/<filename>` trong `:memory:` sang đường dẫn tuyệt đối Windows `<app_data_dir>\cloud-vfs-cache\<sha256>\<safe_filename>` để mọi lệnh Tauri/Rust (`read_dxf_file`, `write_dxf_file`, `replace_cad_file`, `read_image_bytes`, `run_nesting_integrated`, MiniCAD, Photo-to-CAD, PDF/DXF CAM) hoạt động trực tiếp 100% kể cả sau khi ngắt kết nối đám mây.
   - Đóng an toàn pool `tauri-plugin-sql` dưới khóa độc quyền `withExclusiveTauriDbAccess`, ghi nguyên tử từ `:memory:` xuống `smart_cut_quote.db` qua `sqlite3_backup_init` + `PRAGMA wal_checkpoint(TRUNCATE)` (nếu bước tải/kiểm tra trước đó lỗi, `smart_cut_quote.db` cục bộ chưa hề bị chạm tới).

### 1.2. Phân hệ `TauriDatabase` & `DesktopCloudSyncManager` (`src/platform/tauri/`)
- Nâng cấp `TauriDatabase.ts`:
  - Khử race condition khi nhiều component gọi `getDb()` đồng thời (`dbLoadPromise`).
  - Bổ sung hàng đợi khóa độc quyền `withExclusiveTauriDbAccess(fn)` để mọi truy vấn UI tự xếp hàng êm ái trong vài chục mili-giây khi đang nạp snapshot đám mây.
  - Bổ sung `subscribeTauriDbMutations` lọc sạch `PRAGMA`/`SELECT` và các câu lệnh DML `rowsAffected === 0`.
- Xây dựng `DesktopCloudSyncManager.ts` dùng chung giao diện trạng thái `CloudSyncState` với Web:
  - Mặc định `status: 'idle'` khi chưa đăng nhập (Offline-First 100%).
  - Hỗ trợ kiểm tra xung đột dữ liệu lần đầu (`needs_initial_direction`) khi cả máy Desktop cục bộ (`has_user_data`) lẫn tài khoản đám mây (`db_revision > 0`) đều đã có dữ liệu.
  - Hỗ trợ `disconnectCloudKeepLocal()` (ngắt kết nối đám mây giữ nguyên 100% database cục bộ, kho file CAD cục bộ và bản quyền `MachineGuid` của máy).
  - Xử lý êm trạng thái `readonly` khi gói đám mây hết hạn/thu hồi mà không khóa bất kỳ tính năng cục bộ nào của bản quyền Desktop hợp lệ.

### 1.3. Phân hệ Giao diện Người dùng (UI/UX) trên Desktop & Web
- `Header.tsx`: Hiển thị nút `Đồng bộ Đám mây` (`Cloud Sync`) khi chưa kết nối trên Desktop; khi đã kết nối hiển thị `CloudSyncBadge`, nút `Tài khoản`, `CloudConflictDialog` và `SaasAccountDialog`.
- `DesktopCloudAuthDialog.tsx`: Hộp thoại Đăng nhập / Đăng ký đám mây tùy chọn trên Desktop tích hợp bước xác nhận hướng đồng bộ ban đầu (`InitialCloudSyncDialog` — chọn **Tải dữ liệu Đám mây về máy** hoặc **Giữ dữ liệu máy này & Đẩy lên Đám mây** kèm thông báo tự động tạo bản sao lưu `.bak`).
- `SaasAccountDialog.tsx`: Hỗ trợ đồng nhất cả Web và Desktop (`Đồng bộ ngay`, `Liên kết mã bản quyền SCQ-...`, `Đổi mật khẩu`, `Tải sao lưu .db`, và trên Desktop là nút `Ngắt kết nối Đám mây (Giữ dữ liệu máy)` không chạm tới `deactivateLicense` của Desktop).
- `CompanyTab.tsx` (`Settings`): Bổ sung thẻ cấu hình **Đồng bộ Đám mây Hai chiều (Tùy chọn)** ngay phía trên phần Sao lưu `.db`.
- `ActivationDialog.tsx`: Hiển thị thông báo tiếng Việt/Anh rõ ràng nếu người dùng cố nhập mã dùng thử tự sinh `SCQ-WEB-*` vào hộp thoại kích hoạt bản quyền máy Desktop (`web_trial_not_activatable_on_desktop`).

---

## 2. Kế hoạch Kiểm định Toàn diện (Verification Gate)
1. **Rust Unit & Integration Tests (`cargo test` trong `src-tauri`):**
   - Kiểm thử xuất/nhập SQLite WAL có frame chưa checkpoint, kiểm tra toàn vẹn `SHA-256` & `PRAGMA integrity_check`, từ chối file hỏng không làm bẩn DB đang chạy.
   - Kiểm thử đồng bộ hai chiều bảng `_scq_migrations` ↔ `_sqlx_migrations` (`SHA-384` checksum) mở lại bằng `sqlx::migrate::Migrator` không lỗi.
   - Kiểm thử ánh xạ đường dẫn CAD hai chiều `C:\...\part.dxf` ↔ `vfs://workspace/<sha256>/part.dxf` (bao gồm cả trường hợp sửa file tại chỗ đổi `SHA-256`), lọc bỏ đồng bộ giả khi fingerprint không đổi, và tạo bản sao lưu `.pre_cloud_sync_*.bak`.
2. **TypeScript & Component Tests (`tsc --noEmit` + `vitest` trong `smart-cut-quote`, `@smart-cut/core`, `license-server`, `marketing-web`):**
   - Kiểm thử `DesktopCloudSyncManager` (Offline-First mặc định, tự động sao lưu `.bak` lần đầu, hộp thoại chọn hướng đồng bộ khi cả 2 bên có dữ liệu, `409 Conflict`, `readonly` không khóa Desktop license, `disconnectCloudKeepLocal` giữ nguyên dữ liệu máy & bản quyền máy).
3. **Kiểm thử End-to-End Khép kín Hai chiều Thực tế (Web SaaS HTTPS ↔ Native Desktop App):**
   - Tạo báo giá `Q00001` kèm `.DWG` (`khuon9.DWG`) + `.DXF` (`test-rectangle.dxf`) trên `https://smartcut-app.pages.dev` → mở bản Desktop Windows thực tế đăng nhập cùng tài khoản → xác nhận khôi phục 100% `Q00001` + xem chi tiết CAD + chạy lại Nesting Rust native (`sparrow`) + tạo/lưu báo giá mới `Q00002` trên Desktop → đồng bộ ngược lên Cloudflare Worker → mở `https://smartcut-app.pages.dev` xác nhận nhận đủ 100% cả `Q00001` & `Q00002` kèm đầy đủ hình học CAD.
4. **Đóng gói Release `.EXE` & `.MSI` + Cập nhật `baogianhanh.pages.dev` + Cập nhật `PROJECT_STATUS.md`.**
