# Plan: Thêm hỗ trợ DWG cho Smart Cut Quote (Desktop Tauri + Web)

Updated: 2026-04-21 (rev 2 — sau khi user xác nhận constraints)

## 0. Constraints từ user (rev 3 — sau khi user xác nhận)

- **Version**: TẤT CẢ DWG từ R2018 đến **R2024+**.
- **License**: chấp nhận **bundle ODAFileConverter** (Community Agreement, free, dùng cho dev/internal/R&D).
- **Web backend**: hiện chạy **localhost** → KHÔNG cần lo serverless/cloud infra.
- **Platform**: chỉ **Windows** — bỏ macOS/Linux khỏi scope.
- **Test fixtures**: user sẽ cung cấp folder DWG sau.

### Lưu ý license cho tương lai
- Hiện trạng (dev/localhost/internal) → **free, OK bundle**.
- Khi go-production thương mại có phân phối installer ra ngoài → **PHẢI** mua ODA Membership (~$1,500+/năm) HOẶC chuyển sang `acadrust` (MIT, free) làm fallback.
- Phase 0 sẽ spike song song cả 2 để có đường lùi.

## 1. Mục tiêu

Cho phép user upload `.dwg` (R2018, R2024, và tất cả version trung gian) bên cạnh `.dxf`. Pipeline phía sau (part splitter, nesting, quote, SVG preview) **giữ nguyên** — chỉ thêm tầng `DWG → DXF` ở mặt trước.

## 2. Bối cảnh hiện tại

- Desktop (Tauri): file dialog filter chỉ `extensions: ['dxf']` ([FileUploadButton.tsx:38-39](smart-cut-quote/src/components/FileList/FileUploadButton.tsx#L38-L39)); FileUpload filter `.dxf` ([FileUpload.tsx:43](smart-cut-quote/src/pages/FileUpload.tsx#L43)).
- Web: input `accept=".dxf,.DXF"` ([FileUpload.tsx:140](web/src/components/Upload/FileUpload.tsx#L140)).
- Core: `packages/core/src/lib/dxf-converter/` xây trên `dxf-parser` (text DXF). `dxfPartSplitterService.ts`, WASM nesting đều ăn entities DXF.

## 3. Đánh giá lại các phương án (sau research Tavily)

| # | Lib/Tool | Versions support | Hiệu năng | Độ chính xác | Web | Desktop | Verdict |
|---|----------|------------------|-----------|--------------|-----|---------|---------|
| A | `@mlightcad/libredwg-web` | **R13–R2018 (KHÔNG có R2024)** | Trung bình (WASM) | Trung bình–khá | ✅ | ✅ | **LOẠI** — không đáp ứng R2024 |
| B | `acadrust` Rust crate | R13–R2018+ (claim) | Cao (native) | Chưa kiểm chứng kỹ; lib mới | ❌ | ✅ | Phụ — verify thực tế trong Phase 0 |
| C | **ODA File Converter** (binary chính chủ ODA) | **R12 → R2018, R2024, R2025** (latest v27.x) | Cao | **Cao nhất** (chuẩn công nghiệp, do chính ODA cấp DWG spec) | ❌ trực tiếp | ✅ (sidecar) | **CHÍNH** cho desktop |
| D | **ODA Drawings SDK** (Teigha) | Mọi version đến R2025 | Rất cao | Cao nhất | ✅ (qua server) | ✅ | Phụ — cần subscription thương mại + backend |

### Quyết định kiến trúc (đã đổi so với rev 1)

**Desktop (Tauri, Windows-only)**: Phương án **C — ODA File Converter sidecar (bundled)**.
- Bundle `ODAFileConverter.exe` (~50–80 MB) làm Tauri sidecar (chỉ Windows x64).
- Convert DWG → DXF (text, R2018) trên đĩa, rồi feed vào pipeline DXF hiện tại.
- Free dưới Community Agreement cho giai đoạn dev/internal hiện tại.

**Web (localhost backend)**: Cùng cách tiếp cận.
- Backend Node/Rust nhỏ chạy localhost → spawn ODAFileConverter.
- Không cần lo serverless/cloud.

### Lý do loại libredwg-web

Tài liệu chính thức libredwg (LibrePlanet wiki) ghi rõ:
> "Currently we support all R13 - R2018 DWG versions. R11 and earlier is under construction."

Không có R2024 → loại khỏi giải pháp chính.

### Lý do CHỌN ODA File Converter cho desktop

- Do chính Open Design Alliance phát hành (organization sở hữu DWG spec) → **fidelity cao nhất**.
- Latest version (v27.x, 2026) support **R12 đến R2025**.
- Free để dùng (Community User Agreement) — chỉ giới hạn không bán lại bản thân converter; convert file output là tự do.
- Đã được nhiều thư viện open source (`ezdxf`, FreeCAD…) wrap → battle-tested.

⚠️ **License caveat**: ODA File Converter EULA quy định "Community User may not directly or indirectly resell or distribute a Community Application, or any part thereof, as part of any commercial application." → Cần **rà soát kỹ** với người dùng:
- Nếu Smart Cut Quote phân phối thương mại có bundle binary này → cần **ODA membership** (subscription thương mại) để được redistribute.
- Workaround: ship app **không** bundle binary, hướng dẫn user tự tải ODAFileConverter từ ODA website và app tự detect path (giống cách `ezdxf` làm).

## 4. Kiến trúc đề xuất (rev 2)

```
┌──────────────────────────── DESKTOP (Tauri) ────────────────────────────┐
│                                                                         │
│  User upload .dwg                                                       │
│         │                                                               │
│         ▼                                                               │
│  ┌────────────────────────┐                                             │
│  │ Tauri Rust command:    │  spawn ODAFileConverter sidecar             │
│  │ dwg_to_dxf(path)       │  → đọc DXF text output                      │
│  └──────────┬─────────────┘                                             │
│             ▼                                                           │
│  packages/core/lib/dxf-converter (giữ nguyên)                           │
│             ▼                                                           │
│      part splitter, nesting, quote (giữ nguyên)                         │
└─────────────────────────────────────────────────────────────────────────┘

┌────────────────────────────── WEB ──────────────────────────────────────┐
│                                                                         │
│  User upload .dwg                                                       │
│         │                                                               │
│         ▼                                                               │
│  POST /api/dwg-to-dxf  (backend mới)                                    │
│         │                                                               │
│         ▼                                                               │
│  Backend: spawn ODAFileConverter (hoặc acadrust)                        │
│         │                                                               │
│         ▼ DXF text                                                      │
│  Frontend: feed vào pipeline DXF hiện tại                               │
└─────────────────────────────────────────────────────────────────────────┘
```

## 5. Các bước thực thi

### Phase 0 — Spike & verify (1–2 ngày)
- [ ] Tải ODA File Converter v27.x từ opendesign.com.
- [ ] Test CLI thủ công với 5 file DWG mẫu của user (mix R2018, R2020, R2024).
  - Lệnh: `ODAFileConverter.exe <inDir> <outDir> "ACAD2018" "DXF" "0" "1" "*.DWG"`
- [ ] Verify output DXF mở được bằng `dxf-parser` hiện tại của project.
- [ ] So sánh entity count, geometry với DXF reference (nếu có).
- [ ] Đo thời gian convert: file 1MB / 10MB / 50MB.
- [ ] Spike `acadrust` crate: thử parse cùng file → kiểm tra có fallback Rust thuần được không.
- [ ] **Checkpoint**: nếu ODA Converter convert OK → tiến hành Phase 1.

### Phase 1 — Core: tầng `dwg-converter`
- [ ] Tạo `packages/core/src/lib/dwg-converter/index.ts` (interface chung).
  ```ts
  export interface DwgConverter {
    convertToDxf(input: Buffer | string, opts?: { targetVersion?: 'R2018' }): Promise<string>;
  }
  ```
- [ ] Implement `OdaConverterAdapter` (gọi binary qua child_process / Tauri).
- [ ] (Optional) Implement `AcadrustAdapter` làm fallback.
- [ ] Unit tests với DWG mẫu.
- [ ] Re-export từ `packages/core/src/index.ts`.

### Phase 2 — Desktop (Tauri)
- [ ] Bundle ODA File Converter làm sidecar (HOẶC require user install — tùy quyết định license).
  - Tham chiếu: [Tauri externalBin](https://tauri.app/v1/guides/building/sidecar/).
  - `src-tauri/tauri.conf.json`:
    ```json
    "bundle": { "externalBin": ["bin/ODAFileConverter"] }
    ```
  - Đặt binary: `src-tauri/bin/ODAFileConverter-x86_64-pc-windows-msvc.exe`.
- [ ] Tauri Rust command mới: `commands/dwg_converter.rs`:
  - Nhận DWG path → tạo temp dir → spawn sidecar → đọc DXF output → trả string về frontend.
  - Cleanup temp.
- [ ] Update `FileUploadButton.tsx`: filter `[{ name: 'CAD Files', extensions: ['dxf', 'dwg'] }]`.
- [ ] Update `FileUpload.tsx`: detect `.dwg` → invoke `dwg_to_dxf` command → tiếp tục flow DXF.
- [ ] i18n vi/en strings: "DXF/DWG file".

### Phase 3 — Web
- [ ] **Quyết định trước**: deploy backend ở đâu (Vercel serverless function? Self-hosted? Docker?).
- [ ] Tạo backend endpoint `POST /api/dwg-to-dxf`:
  - Multipart upload DWG.
  - Spawn ODAFileConverter (hoặc `acadrust`).
  - Return DXF text + metadata.
  - Limit file size (e.g. 100MB).
  - Auth/rate-limit nếu cần.
- [ ] Frontend `web/src/components/Upload/FileUpload.tsx`:
  - `accept=".dxf,.DXF,.dwg,.DWG"`.
  - Nếu `.dwg` → upload qua API → nhận DXF → tiếp tục flow.
  - Loading indicator (DWG convert chậm hơn).
- [ ] Update `validation.ts`, `quoteStore.ts`, i18n.

### Phase 4 — UX & edge cases
- [ ] Loading indicator riêng cho DWG conversion (có thể mất 5–30s).
- [ ] Error message thân thiện:
  - "DWG version không hỗ trợ" (nếu vượt R2025).
  - "File DWG bị hỏng" (Audit fail).
  - "ODAFileConverter chưa cài đặt" (nếu không bundle).
- [ ] Logging: ghi DWG version detected + entity count vào debug log.
- [ ] Security web: scan upload, virus check nếu cần.

### Phase 5 — Testing & verification
- [ ] Unit tests `dwg-converter` với fixtures user cung cấp.
- [ ] Integration test: DWG → pipeline → so sánh nesting result với DXF tương ứng.
- [ ] Test matrix versions: R2018, R2020, R2024, R2025.
- [ ] Cross-platform desktop test: Windows, macOS, Linux (binary khác nhau).
- [ ] Web: test với file 1MB, 10MB, 50MB → đo latency, timeout policy.
- [ ] Build & verify cả 2 app.

### Phase 6 — Docs & rollout
- [ ] Update `smart-cut-quote/docs/USER_GUIDE.md` — supported formats.
- [ ] `docs/DECISIONS.md`: ghi quyết định ODA Converter, license caveat.
- [ ] `docs/DWG_INTEGRATION.md`: hướng dẫn install ODAFileConverter (nếu không bundle).
- [ ] Update README cả 2 app.

## 6. Rủi ro & mitigations

| Rủi ro | Impact | Mitigation |
|--------|--------|------------|
| ODA EULA cấm redistribute → không bundle được binary trong installer thương mại | **High** | Lựa chọn 1: yêu cầu user tự cài (giảm friction nhưng UX kém). Lựa chọn 2: mua **ODA membership** ($$/năm) để có quyền redistribute. Cần user quyết. |
| Binary size 50–80MB tăng installer | Medium | Chấp nhận hoặc download on-demand sau khi install |
| Cross-platform: ODA Converter có Windows/macOS/Linux build riêng | Medium | Bundle 3 binary; CI build matrix |
| Web cần backend mới → infra cost + dev time | Medium | Bắt đầu với serverless (Vercel/Cloud Run); cache convert results bằng hash |
| ODA Converter chậm với file lớn (50MB+) trên web | Medium | Async job queue; user nhận notification khi xong; dùng SSE/polling |
| Conversion fail với file edge case (corrupted, encrypted) | Low | Audit flag bật; trả lỗi thân thiện |
| Sidecar process crash → leak temp file | Low | Cleanup defer; periodic temp dir sweep |

## 7. Out of scope

- Ghi DWG (chỉ đọc).
- DGN, IGES, STEP, STL.
- Edit DWG trực tiếp.
- DWG attributes/xdata phức tạp ngoài geometry.

## 8. Acceptance criteria

- [ ] Upload `.dwg` (R2018, R2020, R2024, R2025) thành công cả Tauri và web.
- [ ] Kết quả nesting tương đương khi user save cùng file ra DXF rồi upload.
- [ ] Không regression với DXF flow.
- [ ] All tests pass.
- [ ] Convert time hợp lý: <5s cho file <5MB, <30s cho file <50MB.

## 9. Confirmed context (rev 4)

- **Test fixtures**: `E:\DEV_CONTEXT_PROJECTs\smart-cut-quote-tauri\dwg_test\`
  - `khuon9.DWG` (~9 KB)
  - `pressure base.DWG` (~9 KB, tên có khoảng trắng → test edge case escaping args)
- **Web backend**: dùng **Next.js API routes** có sẵn trong `web/src/app/api/` (đã có `settings`, `orders`, `referral`). Sẽ thêm route mới `web/src/app/api/dwg-to-dxf/route.ts`.
- Không còn open questions, sẵn sàng vào Phase 0.
