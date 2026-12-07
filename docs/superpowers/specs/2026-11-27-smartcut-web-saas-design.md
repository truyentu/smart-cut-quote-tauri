# Đặc tả Thiết kế: Kiến trúc SmartCut Web SaaS (Single-Codebase + Cloudflare D1/R2 + WASM)

- **Ngày tạo:** 2026-11-27
- **Phạm vi dự án:** `smart-cut-quote-tauri` (`smart-cut-quote`, `wasm`, `license-server`, `marketing-web`)
- **Hạ tầng đích:** Cloudflare Pages / Workers + Cloudflare D1 (`smartcut_license`) + Cloudflare R2 (`smartcut-workspaces`) + Cloudflare KV (`RATELIMIT`)
- **Trạng thái:** Chờ người dùng duyệt Spec để chuyển sang lập kế hoạch triển khai (`writing-plans`)

---

## 1. Mục tiêu & Giới hạn Phạm vi (Goals & Non-Goals)

### 1.1. Mục tiêu
1. **Chạy 100% tính năng của SmartCut trực tiếp trên trình duyệt Web không cần cài đặt (Zero-Install Web SaaS):** Bao gồm đọc đa file `.dxf` & AutoCAD `.dwg`, tự động tách chi tiết & hàn mạch hở (Auto-Heal), dựng hình MiniCAD 2D (`planegcs` WASM) & QuickPart, chuyển ảnh chụp phôi sang CAD (Photo-to-CAD), tính giá V3, tối ưu xếp phôi Hybrid Nesting (`sparrow` + `jagua-rs` + Lồng trong lỗ + Kho Đề-xê), xuất Báo giá PDF + VietQR, Phiếu lệnh cắt xưởng PDF, Excel và DXF CAM 4-layer (CypCut / SheetCAM).
2. **Dùng chung một mã nguồn giao diện & nghiệp vụ duy nhất (`Single Codebase`):** Giữ nguyên gói `smart-cut-quote` (React 19 + MUI v7 + Zustand + `@smart-cut/core`) để vừa biên dịch ra bộ cài Windows (`.exe` / `.msi` qua Tauri v2), vừa biên dịch ra ứng dụng Web SaaS (`vite build --mode web`) thông qua lớp trừu tượng `PlatformAdapter`.
3. **Tài khoản đám mây & Quản trị bản quyền hợp nhất:** Người dùng tự đăng ký bằng Email + Mật khẩu trên Web, tự động nhận **30 ngày dùng thử** lưu trên đám mây và liên thông trực tiếp với bảng `licenses` hiện có trên `license-server` (quản lý gia hạn/thu hồi tập trung ngay trên `license-admin-desktop` và trang Admin hiện hữu).
4. **Hiệu năng 0ms & Chi phí máy chủ tối ưu (~0 USD phí CPU):** Chạy các tác vụ nặng (`sparrow` Nesting & giải mã `.dwg` bằng `acadrust`) trong **Web Worker WebAssembly** trên trình duyệt khách; chạy cơ sở dữ liệu nghiệp vụ bằng **SQLite WASM** ngay trên trình duyệt (tương thích 100% với 7 file SQLite migration chuẩn đã hợp nhất: `001`..`006` + `012_consolidated_revisions_tasks_settings.sql`) kèm cơ chế đồng bộ tự động nén `gzip` lên **Cloudflare D1 & R2**.

### 1.2. Không nằm trong phạm vi (Non-Goals — YAGNI)
- **Không phát triển tiếp thư mục `web/` (Next.js 15 + Supabase cũ):** Nhánh `web/` cũ thiếu MiniCAD, Photo-to-CAD, VietQR, DXF CAM 4-layer và dùng bộ dịch regex SQLite-sang-Postgres dễ lỗi; giữ nguyên không đụng tới (tránh xóa file khi chưa cần) và lấy `smart-cut-quote` làm codebase chuẩn duy nhất.
- **Không mở cổng nhận câu lệnh SQL thô từ trình duyệt lên Server:** Mọi giao tiếp đám mây đi qua API định danh theo `workspace_id` trích xuất từ JWT đã xác thực.
- **Không làm tính năng nhiều con trỏ cùng vẽ chung 1 bản vẽ CAD tại cùng một mili-giây (Google Docs-style CRDT):** Sử dụng cơ chế kiểm soát phiên bản lạc quan (`db_revision` + `409 Conflict` bảo vệ dữ liệu), phù hợp thực tế vận hành 1–2 kỹ thuật viên báo giá của xưởng cơ khí.

---

## 2. Phân tách Lộ trình 3 Giai đoạn Độc lập (Sub-Project Decomposition)

Để đảm bảo an toàn tuyệt đối cho bản cài đặt Windows `.exe` đang chạy thực tế và dễ kiểm thử nghiệm thu từng phần, toàn bộ dự án được chia thành **3 giai đoạn kế tiếp nhau** (mỗi giai đoạn có kế hoạch `writing-plans` và bộ kiểm thử riêng):

| Giai đoạn | Tên gọi | Đầu ra nghiệm thu cụ thể |
| :--- | :--- | :--- |
| **Giai đoạn 1** | **Single-Codebase `PlatformAdapter` & Full Browser WASM Runtime** | `smart-cut-quote` chạy trọn vẹn 100% tính năng trên trình duyệt Chrome/Edge (`npm run dev:web` & `npm run build:web`): đọc `.dxf` + `.dwg` (`acadrust` WASM), MiniCAD, Photo-to-CAD, Nesting `sparrow` trong Web Worker, lưu SQLite WASM cục bộ (OPFS/IndexedDB) và xuất PDF VietQR / Lệnh cắt / Excel / DXF CAM tải về máy, đồng thời không hồi quy bản build `.exe`. |
| **Giai đoạn 2** | **Cloudflare SaaS Auth, Hợp nhất License & Đồng bộ Đám mây D1/R2** | Cổng Đăng ký / Đăng nhập Email + Mật khẩu (tự động cấp 30 ngày dùng thử gắn với bảng `licenses`), API Worker `/saas/*`, tự động đồng bộ database SQLite nén `gzip` và file CAD (`SHA-256`) lên Cloudflare D1 + R2 theo từng xưởng, khôi phục 100% dữ liệu khi đăng nhập trên máy tính/trình duyệt khác. |
| **Giai đoạn 3** | **Liên thông Trang chủ Thương mại & Đồng bộ Đám mây tùy chọn cho Desktop** | Triển khai Web SaaS lên production URL (ví dụ `smartcut-app.pages.dev`), gắn nút **“Dùng ngay trên Web”** lên `baogianhanh.pages.dev`, và cho phép người dùng bản `.exe` đăng nhập tài khoản để đồng bộ báo giá hai chiều với Web. |

---

## 3. Kiến trúc Hệ thống Chi tiết

```mermaid
flowchart TB
  subgraph Client["Ứng dụng SmartCut (Dùng chung 1 Codebase smart-cut-quote)"]
    UI["Pages & Features: Upload, PartLibrary, MiniCAD, Photo-to-CAD, Nesting, Summary"]
    Core["@smart-cut/core: 10 SQLite Repositories + Pricing V3 + DXF Splitter/Healer"]
    Adapter["src/platform/ runtime selector (isTauriRuntime)"]

    subgraph WebMode["Chế độ Trình duyệt (Web SaaS Mode)"]
      SQLWasm["WebSqliteDatabase (SQLite WASM + IndexedDB/OPFS, 12 Migrations)"]
      VFS["WebFileService (vfs://workspace/<sha256>/<name> + Blob Download)"]
      WorkerWasm["smartCutCompute.worker.ts (smart-cut-wasm: sparrow + acadrust)"]
      SyncMgr["CloudSyncManager (Gzip Snapshot + Debounce 2s + Conflict Guard)"]
    end

    subgraph DesktopMode["Chế độ Cài đặt Windows (Tauri .exe Mode)"]
      TauriSQL["TauriDatabase (@tauri-apps/plugin-sql)"]
      TauriFS["TauriFileService + Native Dialogs"]
      TauriRust["Rust IPC Commands (sparrow + acadrust + MachineGuid License)"]
    end

    UI --> Core
    UI --> Adapter
    Core --> Adapter
    Adapter --> WebMode
    Adapter --> DesktopMode
  end

  subgraph Cloudflare["Hạ tầng Đám mây Cloudflare"]
    CFWorker["Cloudflare Worker (smartcut-license mở rộng /saas/*)"]
    CFD1[("Cloudflare D1: licenses + saas_users + saas_workspaces")]
    CFR2[("Cloudflare R2: workspaces/<id>/db.sqlite.gz & files/<sha256>")]
    CFKV[("Cloudflare KV: RATELIMIT")]
    CFWorker --> CFD1
    CFWorker --> CFR2
    CFWorker --> CFKV
  end

  SyncMgr <-->|"HTTPS + Ed25519 JWT"| CFWorker
```

---

## 4. Thiết kế Lớp `PlatformAdapter` (Giai đoạn 1)

### 4.1. Cấu trúc thư mục `smart-cut-quote/src/platform/`
```text
smart-cut-quote/src/platform/
├── index.ts                      # Phát hiện isTauriRuntime(), khởi tạo bộ Adapter tương ứng
├── types.ts                      # IAppPlatform: database, files, dialogs, compute, license, backup
├── tauri/
│   ├── TauriDatabase.ts          # Giữ nguyên kết nối @tauri-apps/plugin-sql
│   ├── TauriFileService.ts       # Giữ nguyên read_dxf_file / write_dxf_file / read_image_bytes
│   ├── TauriDialogService.ts     # Bọc @tauri-apps/plugin-dialog + writeFile
│   └── TauriComputeService.ts    # Bọc invoke('run_nesting_integrated') & invoke('convert_dwg_to_dxf')
└── web/
    ├── WebSqliteDatabase.ts      # SQLite WASM + lưu bền vững IndexedDB/OPFS + chạy 12 migrations
    ├── WebFileService.ts         # Quản lý kho file ảo vfs://workspace/<sha256>/<filename>
    ├── WebDialogService.ts       # HTML5 <input type="file"> + Drag-Drop + Tải Blob / Xem trước PDF
    ├── WebComputeService.ts      # Giao tiếp bất đồng bộ & hủy tác vụ với smartCutCompute.worker.ts
    └── worker/
        └── smartCutCompute.worker.ts # Nạp smart-cut-wasm (run_nesting_wasm + convert_dwg_to_dxf_wasm)
```

### 4.2. Giải mã `.DWG` và Chạy Nesting trong `wasm/` (`smart-cut-wasm`)
1. **Bổ sung `acadrust` vào `wasm/Cargo.toml`:**
   - Thêm dependency `acadrust = "0.6.8"` (thuần Rust, làm việc hoàn toàn trên bộ nhớ `std::io::Cursor<&[u8]>`).
   - Chuyển module chuyển đổi `DwgDocument -> DxfWriter` từ `smart-cut-quote/src-tauri/src/dwg_convert.rs` sang hàm dùng chung xuất qua `#[wasm_bindgen]`:
     ```rust
     #[wasm_bindgen]
     pub fn convert_dwg_to_dxf_wasm(dwg_bytes: &[u8]) -> Result<String, JsValue>
     ```
   - Kiểm soát an toàn bộ nhớ trình duyệt: giới hạn kích thước đầu vào `.dwg` tối đa `50 MB` và đầu ra `.dxf` tối đa `100 MB` ngay trong Rust WASM (tương tự giới hạn `MAX_DWG_INPUT_BYTES` trên Desktop).
2. **Chạy Nesting bất đồng bộ không khóa giao diện (`WebComputeService`):**
   - `smartCutCompute.worker.ts` nạp module `smart_cut_wasm_bg.wasm` một lần duy nhất (lazy-load khi người dùng tải `.dwg` hoặc vào màn hình Nesting).
   - Khi người dùng bấm **Bắt đầu xếp phôi**, `WebComputeService` gửi JSON bài toán sang Worker; nếu người dùng bấm **Dừng / Chạy lại**, `worker.terminate()` hủy ngay lập tức tiến trình tính toán cũ và tạo Worker sạch mới mà không làm đơ luồng giao diện chính.

### 4.3. Hệ thống File Ảo (`vfs://`) & Tương thích toàn bộ ~20 điểm gọi Tauri
- Thay vì truyền đường dẫn vật lý `C:\Users\...\part.dxf`, trên môi trường Web mọi file tải lên hoặc sinh ra từ MiniCAD (`create_cad_part_copy`, `replace_cad_file`, `create_cad_selected_copy`) và Photo-to-CAD đều được cấp định danh chuẩn:
  `vfs://workspace/<sha256_hex>/<ten_file_goc>.dxf`
- Nội dung văn bản/nhị phân được lưu trong bảng `vfs_blobs` của IndexedDB trên trình duyệt (key theo `sha256_hex`, tự động chống trùng lặp khi 1 file DXF có nhiều chi tiết tách lẻ).
- Toàn bộ 20 điểm đang gọi trực tiếp `@tauri-apps/*` (trong `FileUpload.tsx`, `FileUploadButton.tsx`, `DxfViewer.tsx`, `DxfThumbnail.tsx`, `SvgViewer.tsx`, `DxfRepairDialog.tsx`, `QuickPartDialog.tsx`, `dxfFileSession.ts`, `useCadFiles.ts`, `quoteBridge.ts`, `PhotoToCadModal.tsx`, `photoCadQuoteBridge.ts`, `dwgConverterService.ts`, `dxfParserService.ts`, `dxfWriterService.ts`, `nestingService.ts`, `nestingDxfExportService.ts`, `pdfService.ts`, `jobSheetPdfService.ts`, `excelExportService.ts`, `databaseBackupService.ts`, `feedbackService.ts`) được chuyển sang gọi qua `getAppPlatform()` — **không còn bất kỳ lệnh `import ... from '@tauri-apps/*'` trực tiếp nào nằm ngoài `src/platform/tauri/`**.

---

## 5. Thiết kế Tài khoản SaaS, Liên thông Bản quyền & Đồng bộ D1/R2 (Giai đoạn 2)

### 5.1. Mở rộng Schema Cloudflare D1 (`license-server/migrations/0004_saas_workspaces.sql`)
Giữ nguyên 100% các bảng `licenses`, `machines`, `audit_log`, `feedback_reports` hiện tại, bổ sung 2 bảng mới:

```sql
CREATE TABLE saas_users (
  id TEXT PRIMARY KEY,                       -- UUID v4
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,               -- pbkdf2_sha256$100000$<salt_b64>$<hash_b64>
  company_name TEXT NOT NULL,
  phone TEXT,
  token_version INTEGER NOT NULL DEFAULT 1,  -- Tăng lên khi đổi mật khẩu / đăng xuất mọi thiết bị
  created_at INTEGER NOT NULL,
  last_login_at INTEGER
);

CREATE TABLE saas_workspaces (
  id TEXT PRIMARY KEY,                       -- UUID v4
  owner_user_id TEXT NOT NULL UNIQUE REFERENCES saas_users(id) ON DELETE CASCADE,
  license_key TEXT NOT NULL REFERENCES licenses(key),
  db_revision INTEGER NOT NULL DEFAULT 0,    -- Số thứ tự phiên bản chống ghi đè (Optimistic Lock)
  db_sha256 TEXT,
  db_size_bytes INTEGER NOT NULL DEFAULT 0,
  storage_used_bytes INTEGER NOT NULL DEFAULT 0,
  storage_quota_bytes INTEGER NOT NULL DEFAULT 524288000, -- Mặc định 500 MB / xưởng
  updated_at INTEGER NOT NULL
);

CREATE INDEX idx_saas_workspaces_license ON saas_workspaces(license_key);
```

### 5.2. Cơ chế Liên thông Bản quyền & Tự động Cấp 30 Ngày Dùng Thử
1. Khi khách hàng gửi `POST /saas/auth/register` (`email`, `password`, `company_name`, `phone`):
   - Kiểm tra chống spam bằng KV `RATELIMIT` (tối đa 5 lần đăng ký / IP / giờ).
   - Tạo mã `SCQ-WEB-<ngẫu nhiên>` trong bảng `licenses` với `plan = 'trial_30d'`, `issued_at = now`, `expires_at = now + 30 * 86400`, `revoked = 0`.
   - Tạo `saas_users` và `saas_workspaces` liên kết tới `license_key` vừa tạo, trả về Access Token ký bằng khóa `ED25519_PRIVATE_KEY` sẵn có của `license-server`.
2. **Kiểm tra quyền sử dụng thống nhất:**
   - Mọi thao tác đẩy đồng bộ mới hoặc kiểm tra phiên (`GET /saas/me`) đều đối chiếu trực tiếp cột `expires_at` và `revoked` của bảng `licenses`.
   - Khi khách hàng mua gói chính thức, Admin chỉ cần mở `license-admin-desktop` (hoặc Admin Web), tìm theo `customer_email`, đổi `plan = 'subscription_1y'` và gia hạn `expires_at` — tài khoản Web của khách được mở khóa tức thì mà không cần nhập lại key thủ công.
   - Nếu khách đã mua sẵn mã `SCQ-XXXX-...` trước đó, trang Tài khoản Web hỗ trợ nút **“Liên kết mã bản quyền đã mua”** (`POST /saas/license/link`).

### 5.3. Giao thức Đồng bộ Đám mây (`CloudSyncManager`) & Lưu trữ R2
1. **Các API Endpoint trên Worker (`/saas/*`):**
   - `POST /saas/auth/register` | `POST /saas/auth/login` | `POST /saas/auth/change-password`
   - `GET /saas/me`: Trả thông tin người dùng, trạng thái gói bản quyền (`Active` / `Trial` / `Expired` / `Revoked`), và metadata `db_revision`, `db_sha256`.
   - `GET /saas/workspace/db`: Tải luồng nhị phân `workspaces/<workspace_id>/smart_cut_quote.db.gz` từ R2 (kèm header `X-DB-Revision`).
   - `PUT /saas/workspace/db`: Nhận bản nén `gzip` của SQLite (tối đa `25 MB` sau nén) kèm header bắt buộc `X-Expected-Revision: <n>`.
     - Worker thực thi câu lệnh nguyên tử trên D1:
       `UPDATE saas_workspaces SET db_revision = db_revision + 1, db_sha256 = ?, db_size_bytes = ?, updated_at = ? WHERE id = ? AND db_revision = ?`
     - Nếu `rowsAffected === 0` (đã có máy khác lưu bản `n + 1` trước đó): trả ngay `409 Conflict` kèm `latest_revision`, **tuyệt đối không ghi đè lên R2**.
   - `PUT /saas/workspace/files/:sha256` & `GET /saas/workspace/files/:sha256`: Đồng bộ các file CAD/ảnh gốc vào `workspaces/<workspace_id>/files/<sha256>` trên R2 (kiểm tra `sha256` thực tế của body khớp với URL và không vượt `storage_quota_bytes`).
   - *Phương án dự phòng hạ tầng:* Nếu môi trường triển khai chưa kích hoạt R2, Worker hỗ trợ chế độ lưu trữ dự phòng các khối nén chia nhỏ (`<= 1 MB/chunk`) vào bảng `saas_blob_chunks` trên D1 thông qua giao diện `IBlobStore` phía Server, giúp hệ thống vận hành ngay lập tức và chuyển sang R2 chỉ bằng cấu hình binding.
2. **Xử lý Mất mạng & Đóng Tab sớm trên Trình duyệt:**
   - Mọi thay đổi được ghi vào IndexedDB/OPFS cục bộ ngay lập tức (`< 5 ms`), sau đó xếp hàng đồng bộ lên đám mây với thời gian gom nhóm (debounce) `2000 ms`.
   - Thanh tiêu đề hiển thị huy hiệu trạng thái rõ ràng: `Đã lưu đám mây` | `Đang đồng bộ...` | `Chờ kết nối mạng` | `Cần xử lý xung đột phiên bản`.
   - Đăng ký sự kiện `window.addEventListener('beforeunload')` để cảnh báo nếu người dùng đóng trình duyệt khi còn bản ghi đang tải dở lên đám mây.

---

## 6. Bảo mật & Chiến lược Kiểm thử

### 6.1. Các chốt chặn bảo mật bắt buộc
1. **Cách ly dữ liệu tuyệt đối giữa các xưởng (Tenant Isolation):** `workspace_id` chỉ được phép đọc từ payload JWT đã xác thực chữ ký `Ed25519` trên Worker, không bao giờ tin tham số `workspace_id` do client gửi lên body/query.
2. **Mật khẩu & Phiên đăng nhập:** Băm mật khẩu bằng `WebCrypto PBKDF2-SHA256` (`100,000` vòng lặp + salt ngẫu nhiên 16 bytes, so sánh hằng số thời gian chống timing attack); kiểm tra `token_version` để vô hiệu hóa token cũ ngay khi đổi mật khẩu hoặc khi Admin khóa tài khoản.
3. **CORS & Bảo vệ API:** Chỉ cho phép origin chính thức (`https://baogianhanh.pages.dev`, domain Web App production và `http://localhost:*` khi dev); áp dụng `RATELIMIT` cho đăng nhập, đăng ký và upload.
4. **Chế độ Hết hạn gói (`Expired` / `Revoked`):** Không xóa dữ liệu của khách — vẫn cho phép khách đăng nhập xem lại danh sách báo giá cũ và tải bản sao lưu `.db` về máy, nhưng chặn tạo báo giá mới, chạy Nesting và ghi đè đồng bộ mới cho đến khi gia hạn.

### 6.2. Chiến lược kiểm thử nghiệm thu
1. **Unit & Adapter Tests (`vitest` trong `smart-cut-quote`):**
   - Kiểm thử `WebSqliteDatabase` chạy sạch toàn bộ 12 file SQLite migrations (`001` → `012`) và thực thi đúng các hàm của `quoteRepository`, `materialRepository`, `remnantRepository`.
   - Kiểm thử `WebFileService` (`vfs://`) với đầy đủ luồng tách chi tiết DXF, sửa file trong MiniCAD và xuất 4-layer DXF CAM.
   - Kiểm thử tĩnh (Static Guard Test): quét toàn bộ `smart-cut-quote/src` đảm bảo không có file nào ngoài `src/platform/tauri/` import trực tiếp `@tauri-apps/*`.
2. **WASM Tests (`cargo test` & `wasm-pack build` trong `wasm/`):**
   - Kiểm thử `convert_dwg_to_dxf_wasm` với file `.dwg` thực tế (bao gồm bản vẽ hoa văn CNC nhiều đường cong/spline) và `run_nesting_wasm` với cấu hình Part-in-Hole + tấm phôi tùy chỉnh.
3. **Cloudflare Worker Tests (`@cloudflare/vitest-pool-workers` trong `license-server`):**
   - Kiểm thử đăng ký tự tạo gói `trial_30d`, đăng nhập sai mật khẩu, giới hạn `RATELIMIT`, cách ly chéo giữa 2 tài khoản xưởng A & B, và trả mã `409 Conflict` khi gửi sai `X-Expected-Revision`.
4. **Kiểm thử Hồi quy Song song & E2E Thực tế:**
   - Xác nhận cả lệnh `npm run build:web` lẫn `npm run tauri build` đều thành công không lỗi TypeScript.
   - Kiểm thử E2E trên trình duyệt thật: Đăng ký tài khoản xưởng mới → Upload nhiều file `.dxf` & `.dwg` → Sửa số lượng → Chỉnh kích thước phôi tùy chỉnh & chạy Nesting → Xuất PDF báo giá có VietQR → Mở cửa sổ trình duyệt ẩn danh đăng nhập lại tài khoản vừa tạo → Xác nhận báo giá và file CAD được khôi phục nguyên vẹn 100% từ đám mây.
