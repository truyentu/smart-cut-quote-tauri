# SMART CUT QUOTE - Product Vision & Roadmap

> Tài liệu tổng hợp từ các buổi thảo luận thiết kế sản phẩm.
> Cập nhật: 2026-03-26

---

## MỤC LỤC

1. [Tổng quan sản phẩm](#1-tổng-quan-sản-phẩm)
2. [3 Phiên bản sản phẩm](#2-ba-phiên-bản-sản-phẩm)
3. [Hybrid Workflow - Triết lý thiết kế](#3-hybrid-workflow---triết-lý-thiết-kế)
4. [Nesting Batched theo vật liệu](#4-nesting-batched-theo-vật-liệu)
5. [Hiển thị Nesting Multi-Batch (Grid + Zoom)](#5-hiển-thị-nesting-multi-batch-grid--zoom)
6. [Tính giá gia công không cần chọn Machine](#6-tính-giá-gia-công-không-cần-chọn-machine)
7. [Toggle hiện/ẩn giá gia công trong báo giá](#7-toggle-hiệnẩn-giá-gia-công-trong-báo-giá)
8. [Format tiền VND](#8-format-tiền-vnd)
9. [Web Pro - Multi-user](#9-web-pro---multi-user)
10. [Web Auto-Quote - SaaS Multi-tenant](#10-web-auto-quote---saas-multi-tenant)
11. [Chống share tài khoản (Session Lock)](#11-chống-share-tài-khoản-session-lock)
12. [Kiến trúc kỹ thuật tổng thể](#12-kiến-trúc-kỹ-thuật-tổng-thể)
13. [Mô hình kinh doanh](#13-mô-hình-kinh-doanh)
14. [Bugs đã phát hiện và fix](#14-bugs-đã-phát-hiện-và-fix)

---

## 1. Tổng quan sản phẩm

### Lấy cảm hứng từ SmartCutQuote (NCTools Tech, Australia)

Nghiên cứu workflow của smartcutquote.com (20+ quốc gia, chuyên sheet metal quoting) để inspire:

- **Geometry-Based Costing**: Dùng actual geometry để tính cutting time, không phải ước lượng
- **Nesting → True Material Cost**: Hai loại cost — rectangular equivalent (ước tính) và nesting-based (chính xác)
- **Live Profit Calculation**: Thấy profit trước khi gửi quote cho khách
- **2D CAD Clean & Repair**: Auto fix overlapping lines, gaps
- **Dual-Track Cost**: Fabrication (per-part) + Material (grouped by type)

### Triết lý cốt lõi

> **Dùng actual geometry data thay vì assumptions để tính giá chính xác, và cho người dùng thấy profit thực trước khi gửi quote.**

---

## 2. Ba phiên bản sản phẩm

```
┌─────────────────────────────────────────────────────────┐
│                    SHARED CORE                           │
│                                                          │
│  DXF Parser (TypeScript) | Pricing Engine (TypeScript)   │
│  Nesting Engine (Rust)   | PDF Export (jsPDF)            │
│  UI Components (MUI)                                     │
│                                                          │
├──────────┬──────────────────┬────────────────────────────┤
│ DESKTOP  │  WEB PRO         │  WEB AUTO-QUOTE            │
│ (Tauri)  │  (Next.js)       │  (Next.js lite)            │
│          │                  │                            │
│ Full     │  Full            │  Cắt giảm                  │
│ features │  features        │  3 bước xong               │
│          │  + Multi-user    │                            │
│ Offline  │  + Auth          │  Upload → Config → Giá     │
│ 1 user   │  + Admin panel   │                            │
│          │  + Session lock  │  Embed vào website shop    │
│          │                  │                            │
│ Bán      │  Bán theo        │  SaaS multi-tenant         │
│ license  │  subscription    │  subdomain per shop        │
└──────────┴──────────────────┴────────────────────────────┘
```

### 2.1 Desktop (Tauri) - Hiện tại

- **Đối tượng**: Chủ xưởng dùng nội bộ
- **Cách bán**: License 1 lần
- **Đặc điểm**: Offline, full features, single user
- **Tech**: Tauri + React + Rust nesting engine + SQLite

### 2.2 Web Pro (Next.js)

- **Đối tượng**: Team báo giá, công ty nhiều nhân viên
- **Cách bán**: Subscription/tháng
- **Đặc điểm**: Multi-user, auth (ID/Pass do admin cấp), session lock
- **Tech**: Next.js + Supabase (PostgreSQL + Auth + RLS) + Rust API server
- **Tính khả thi**: 93% code desktop tái sử dụng, folder `/web` đã scaffold sẵn

### 2.3 Web Auto-Quote (Next.js lite)

- **Đối tượng**: Khách hàng cuối (end-customer) của xưởng
- **Cách bán**: SaaS multi-tenant, subdomain per shop
- **Đặc điểm**: 3 bước (Upload → Chọn VL → Ra giá), preset sẵn mọi thứ
- **Domain**: `cuahang1.catlaser.vn`, `cuahang2.catlaser.vn`...

---

## 3. Hybrid Workflow - Triết lý thiết kế

### Vấn đề ban đầu

- Library có nút nest → nhưng Nesting page cũng có nút nest → chức năng trùng?
- Nếu chỉ nest ở Nesting page → Library không có giá → vô dụng cho quick quote
- Nếu all-in-one ở Library → UI quá tải, không đủ không gian cho SVG viewer

### Quyết định: Hybrid

> **Library = nơi user dành 80% thời gian → phải có ĐẦY ĐỦ giá**
> **Nesting Page = nơi tối ưu chuyên sâu → optional, cho pro users**

### Workflow chi tiết

```
LIBRARY PAGE (chính):
  Config parts → Material, Machine, Qty
  Click [Calculate Quote]
    → Batch theo material + thickness + grade
    → Nest tự động (2-5 giây)
    → Tính fabrication cost + material cost
    → Hiển thị giá CHÍNH XÁC trên DataGrid
  90% cases dừng ở đây.

NESTING PAGE (optional):
  → Xem SVG layout chi tiết
  → Adjust params (spacing, strip size, multi-bin...)
  → Recalculate với params mới
  → [Apply to Quote] → sync giá ngược về store
```

### Không cần Estimate price

> Estimate (bounding box) KHÔNG phải giá báo cho khách. Nest luôn chỉ mất 2-5 giây → ra giá chính xác ngay. Không cần 2 loại giá.

---

## 4. Nesting Batched theo vật liệu

### Nguyên tắc: KHÔNG nest chung khác vật liệu

```
ĐÚNG:  Inox 304 3mm → nest riêng trên tấm Inox 304 3mm
       Nhôm 5052 2mm → nest riêng trên tấm Nhôm 5052 2mm

SAI:   Inox + Nhôm trên cùng 1 tấm phôi
```

### Batch key bao gồm 3 thành phần

```
batchKey = materialGroup + grade + thickness

Ví dụ:
  "Stainless Steel-304-3mm"  → batch riêng
  "Stainless Steel-316-3mm"  → batch riêng (khác mác = khác giá)
  "Aluminum-5052-2mm"        → batch riêng
  "Mild Steel-A36-3mm"       → batch riêng
```

### Bug đã fix

- **Trước**: `batchKey = materialGroup + thickness` → thiếu `grade` → Nhôm 6061 và 7075 cùng dày bị gộp chung
- **Sau**: `batchKey = materialGroup + grade + thickness` → tách đúng

---

## 5. Hiển thị Nesting Multi-Batch (Grid + Zoom)

### Quyết định: Cách 3 - HYBRID (Grid overview + Click zoom)

```
┌──────────────────────────────────────────────┐
│ Tổng quan Nesting (4 batches)                │
├──────────┬──────────┬──────────┬─────────────┤
│ AL 2mm   │ MS 1.6mm │ SS304 3mm│ MS 3mm      │
│ [thumb]  │ [thumb]  │ [thumb]  │ [thumb]     │
│ 85%      │ 72%      │ 91%      │ 65%         │
│ 169K VND │ 154K VND │ 856K VND │ 85K VND     │
├──────────┴──────────┴──────────┴─────────────┤
│                                              │
│  Click 1 card → SVG FULL SIZE bên dưới       │
│  [========== SVG viewer lớn ===========]     │
│                                              │
└──────────────────────────────────────────────┘
```

**Ưu điểm**:
- Tổng quan nhanh tất cả batches
- SVG vẫn lớn rõ ràng khi click vào 1 batch
- Scale tốt với nhiều batch

---

## 6. Tính giá gia công không cần chọn Machine

### Vấn đề

- Hiện tại: `if (material && machine)` → không chọn machine = giá GC = 0
- Thực tế: cutting cost phụ thuộc `cutLength + material.cutting_speed + hourly_rate`
- `hourly_rate` có thể lấy từ default setting thay vì bắt buộc chọn machine

### Giải pháp

- Thêm `default_hourly_rate` vào AppSettings
- Nếu không chọn machine → dùng default rate
- Nếu chọn machine → dùng machine rate (override)

### Giá GC/đơn vị (Unit Fabrication Cost) bao gồm

```
Fabrication Cost = Cutting Cost + Piercing Cost + Operations Cost
                   (KHÔNG bao gồm material cost)

Cutting Cost = Cut Length (m) × Price Per Meter × Quantity
  Price Per Meter = Hourly Rate / Cutting Speed / 60

Piercing Cost = Pierce Count × Pierce Cost × Quantity

Operations Cost = Tùy loại (per unit, per area, per length, per count, time-based)
```

---

## 7. Toggle hiện/ẩn giá gia công trong báo giá

### Ý tưởng

Cho phép user chọn hiển thị trong PDF/báo giá cuối:
- **Bật**: Hiện cột "Giá GC/đơn vị" + "Giá VL" riêng → khách thấy chi tiết
- **Tắt**: Chỉ hiện "Đơn giá tổng" (GC + VL gộp lại) → khách thấy gọn

### Implementation

- Setting `show_fabrication_in_quote: boolean` (lưu DB)
- Toggle Switch trên Summary page
- Ảnh hưởng cả UI và PDF export

---

## 8. Format tiền VND

### Quy tắc

```
Format: 1,350,500 VND

- Dấu phẩy (,) ngăn cách hàng ngàn
- KHÔNG có số thập phân (VND đơn vị nhỏ nhất = 1 đồng)
- Hậu tố " VND"
- Áp dụng toàn bộ app (UI + PDF)
```

### Đã fix

- `formatCurrency()` → `en-US` locale + " VND" suffix
- `formatVND()` (PDF) → `en-US` locale + " VND" suffix
- 22+ components tự động đúng vì import từ cùng 1 source

---

## 9. Web Pro - Multi-user

### Auth model: Admin cấp ID/Password

```
- KHÔNG cho phép tự đăng ký
- KHÔNG verify email
- Admin tạo account → gửi ID/Pass cho user
- User chỉ có login form đơn giản
```

### Tech stack

```
Frontend:  Next.js (Vercel)
Database:  Supabase PostgreSQL
Auth:      Supabase Auth
Realtime:  Supabase Realtime
Nesting:   Rust API server (VPS)
```

### Migration từ Desktop

- 93% code tái sử dụng (React/TypeScript thuần)
- 15/182 files cần thay Tauri API → web API
- Folder `/web` đã scaffold sẵn (Next.js 15 + Supabase)
- Timeline ước tính: 7-8 tuần

---

## 10. Web Auto-Quote - SaaS Multi-tenant

### Wildcard Subdomain Architecture

```
*.catlaser.vn → cùng 1 server

catlaser.vn           → Landing page
cuahang1.catlaser.vn  → Shop 1 (brand riêng, vật liệu riêng, giá riêng)
cuahang2.catlaser.vn  → Shop 2
admin.catlaser.vn     → Super admin panel (anh quản lý)
```

### Flow khách hàng cuối: 3 bước

```
Bước 1: Upload file DXF (kéo thả)
Bước 2: Chọn vật liệu + độ dày + số lượng (dropdown đơn giản)
Bước 3: Ra giá tự động (nest ẩn, tính giá tự động, hiện kết quả)
         [Tải PDF] [Gửi email]
```

### Mỗi shop cấu hình riêng (admin của shop)

- Logo, màu brand
- Vật liệu cho phép (filter từ danh sách chung)
- Giá vật liệu riêng
- Machine preset (ẩn khỏi end-user)
- Markup riêng
- Nesting settings preset

### Database: 1 DB, tách theo tenant_id

```sql
-- Mọi table đều có tenant_id
-- Supabase RLS tự động filter
CREATE POLICY "tenant_isolation" ON tenant_materials
  USING (tenant_id = current_setting('app.tenant_id'));
```

### Chi phí test

```
Vercel Free:              $0
Supabase Free:            $0
VPS nesting (Hetzner):    ~$5/tháng
─────────────────────────────
Tổng test:                ~$5/tháng
```

---

## 11. Chống share tài khoản (Session Lock)

### Cơ chế: 1 ID = 1 session active

```
Login mới → kick session cũ (không block)
  → Session cũ nhận realtime event → popup "Đã đăng nhập nơi khác"
  → Kẻ share pass bị kick liên tục → bỏ share
```

### Chống bypass

| Trick | Giải pháp |
|---|---|
| 2 tab cùng browser | Cùng session → OK |
| 2 browser khác nhau | Login mới kick cũ |
| Dùng xong đưa pass | Rate limit: max 3 login/giờ |
| VPN cùng IP | Browser fingerprint detect |

### Realtime notification (< 1 giây)

```
Supabase Realtime channel: "session:{user_id}"
→ PC cũ nhận event kick NGAY LẬP TỨC
→ Popup → redirect login
```

---

## 12. Kiến trúc kỹ thuật tổng thể

```
┌─────────────────────────────────────────────────────┐
│                   CLIENTS                            │
├──────────┬──────────────────┬────────────────────────┤
│ Desktop  │  Web Pro         │  Auto-Quote            │
│ (Tauri)  │  (Next.js)       │  (Next.js lite)        │
│ Offline  │  Vercel          │  Vercel                │
│ SQLite   │                  │  *.catlaser.vn         │
└──────────┴────────┬─────────┴───────────┬────────────┘
                    │                     │
              ┌─────▼─────────────────────▼──────┐
              │         BACKEND                   │
              ├───────────────┬──────────────────┤
              │  Supabase     │  Rust Nesting    │
              │  PostgreSQL   │  API Server      │
              │  Auth + RLS   │  (VPS $5/mo)     │
              │  Realtime     │                  │
              │  (Free tier)  │  POST /api/nest  │
              └───────────────┴─────────────���────┘
```

### Shared packages

```
/packages/
  /core/              ← Dùng chung cả 3 phiên bản
    /services/          pricingServiceV2, nestingService,
                        dxfParserService, pdfService
    /lib/               formatCurrency
    /types/             quote.ts, material types

  /desktop/           ← Tauri (hiện tại)
  /web-pro/           ← Full web + auth
  /web-auto-quote/    ← Lite 3-step
```

---

## 13. Mô hình kinh doanh

### Desktop

- Bán license 1 lần
- Target: chủ xưởng nhỏ, dùng nội bộ

### Web Pro

- Subscription/tháng
- Target: công ty có team báo giá

### Auto-Quote SaaS

```
Gói Basic:      500K VND/tháng
  → 1 subdomain, 100 quotes/tháng, 5 loại vật liệu

Gói Pro:        1,500K VND/tháng
  → 1 subdomain, unlimited quotes, unlimited vật liệu

Gói Enterprise: Thỏa thuận
  → Custom domain, API integration, multi-user

Chi phí vận hành: ~$5-10/tháng
Margin: Rất cao (SaaS model)
```

---

## 14. Bugs đã phát hiện và fix

### Bug 1: Nesting page không batch theo vật liệu

- **Triệu chứng**: 4 loại vật liệu khác nhau nhưng SVG chỉ hiện 1 tấm nest chung
- **Nguyên nhân**: Nesting page gọi `runNestingWorkflow` (single) thay vì `runNestingWorkflowWithBatching`
- **Fix**: Nesting page phải dùng batched workflow

### Bug 2: Batch key thiếu `grade`

- **Triệu chứng**: Nhôm 6061 và 7075 cùng 2mm bị gộp nest chung
- **Nguyên nhân**: `batchKey = materialGroup + thickness` → thiếu grade
- **Fix**: `batchKey = materialGroup + grade + thickness`

### Bug 3: Giá GC = 0 khi chưa chọn machine

- **Triệu chứng**: Click "Tính báo giá" xong nhưng cột giá GC/đơn vị = 0
- **Nguyên nhân**: `if (material && machine)` block → không có machine = skip
- **Fix**: Dùng `default_hourly_rate` từ settings khi không chọn machine

### Bug 4: PDF hiện "N/A" ở cột vật liệu

- **Triệu chứng**: PDF báo giá cột "Vật liệu" hiện N/A cho tất cả parts
- **Nguyên nhân**: PDF đọc `file.material.name` (undefined) thay vì `file.materialGroup`
- **Fix**: Fallback sang `materialGroup + materialGrade + materialThickness`

### Bug 5: Load quote đã lưu → materialCostsByType mất

- **Triệu chứng**: Edit quote đã lưu → chi phí vật liệu = 0
- **Nguyên nhân**: `loadQuoteForEditing` không restore `materialCostsByType` vào store
- **Fix**: Thêm `materialCostsByType: quote.summary?.materialCostsByType || []`

### Bug 6: Format tiền sai cho VND

- **Triệu chứng**: Hiện "1.350.500" (European) thay vì "1,350,500 VND"
- **Fix**: Đổi locale `vi-VN` → `en-US` + thêm suffix " VND"

---

## Appendix: Timeline tổng thể

```
Phase 1 (Hiện tại): Desktop Tauri - Hoàn thiện bugs + features
  ✅ Fix nesting batching
  ✅ Fix batch key thiếu grade
  ✅ Fix giá GC không cần machine
  ✅ Fix PDF material display
  ✅ Fix VND format
  ✅ Fix load quote materialCosts
  ⬜ Nesting page multi-batch display (Grid + Zoom)
  ⬜ Nesting page [Apply to Quote] sync
  ⬜ Toggle giá GC trong báo giá

Phase 2 (Tiếp theo): Web Pro
  ⬜ Rust nesting → REST API server
  ⬜ SQLite → Supabase PostgreSQL
  ⬜ Auth system (admin cấp ID/Pass)
  ⬜ Session lock (1 ID = 1 session)
  ⬜ Thay 15 Tauri-dependent files → web API
  Timeline: ~7-8 tuần

Phase 3 (Sau cùng): Web Auto-Quote SaaS
  ⬜ Wildcard subdomain (*.catlaser.vn)
  ⬜ Multi-tenant database (tenant_id + RLS)
  ⬜ Admin panel (tạo shop, cấu hình)
  ⬜ Lite UI (3 bước)
  ⬜ Shop branding (logo, màu)
  Timeline: ~4-6 tuần (sau khi Web Pro xong)
```
