# 📋 KẾ HOẠCH TỔNG QUAN - SMART CUT QUOTE O2O

**Ngày tạo:** 2025-11-23
**Phiên bản:** 1.0
**Mục tiêu:** Chuyển đổi sang mô hình Online-to-Offline (O2O)

---

## 🎯 MỤC TIÊU DỰ ÁN

### Tầm Nhìn
Xây dựng hệ thống Web App cho phép khách hàng tự phục vụ báo giá online, đồng thời Desktop App nhận đơn tự động để xử lý và sản xuất.

### Mục Tiêu Cụ Thể
1. ✅ Khách hàng upload file DXF và nhận giá ngay lập tức
2. ✅ WASM nesting engine chạy trên browser (zero server cost)
3. ✅ Multi-tenant qua subdomain (xuong1.domain.vn, xuong2.domain.vn)
4. ✅ Desktop App tự động đồng bộ đơn từ cloud
5. ✅ Hỗ trợ Referral Program (khách giới thiệu khách)

### Nguyên Tắc Thiết Kế
- **Đơn giản:** Không cần OTP/Auth phức tạp (giai đoạn đầu)
- **Minh bạch:** Giá hiển thị = Giá thực (markup cài đặt được)
- **Tự động:** Đồng bộ đơn hàng real-time
- **Hiệu quả:** WASM chạy local, không timeout

---

## 🏗️ KIẾN TRÚC HỆ THỐNG

```
┌─────────────────────────────────────────────────────────┐
│                  CLOUD INFRASTRUCTURE                    │
│  ┌──────────────────┐      ┌──────────────────┐        │
│  │   Next.js Web    │◄────►│    Supabase      │        │
│  │    (Vercel)      │      │  - PostgreSQL    │        │
│  │                  │      │  - Storage (DXF) │        │
│  │  - Multi-tenant  │      │  - Realtime      │        │
│  │  - WASM Nesting  │      └──────────────────┘        │
│  │  - DXF Viewer    │               ▲                   │
│  └──────────────────┘               │                   │
│         ▲                            │                   │
└─────────┼────────────────────────────┼───────────────────┘
          │                            │
    ┌─────┴─────┐              ┌───────┴────────┐
    │ Customer  │              │  Desktop App   │
    │  Browser  │              │    (Tauri)     │
    │           │              │                │
    │ - Upload  │              │ - Auto Sync    │
    │ - WASM    │              │ - Approve      │
    │ - Quote   │              │ - Production   │
    └───────────┘              └────────────────┘
```

### Các Thành Phần Chính

#### 1. Web App (Next.js 15)
- **Hosting:** Vercel
- **Framework:** Next.js 15 App Router
- **UI Library:** MUI v6 hoặc Tailwind + shadcn/ui
- **State Management:** Zustand hoặc React Context
- **3D Viewer:** Three.js (lightweight)
- **WASM Engine:** Rust nesting engine compiled to WASM

#### 2. Cloud Backend (Supabase)
- **Database:** PostgreSQL
- **Storage:** S3-compatible file storage
- **Realtime:** WebSocket cho sync
- **Auth:** API key based (simple)

#### 3. Desktop App (Tauri - Existing + Enhancements)
- **Sync Service:** Auto-poll hoặc WebSocket
- **New Tab:** Web Orders management
- **Integration:** Seamless với workflow hiện tại

#### 4. WASM Nesting Engine
- **Source:** refactor_sparrow_rust
- **Build Target:** wasm32-unknown-unknown
- **Size:** ~2-5MB (optimized)
- **Performance:** Near-native speed

---

## 📊 DATABASE SCHEMA

### 1. workshops (Xưởng)
```sql
CREATE TABLE workshops (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  subdomain VARCHAR(50) UNIQUE NOT NULL,
  name VARCHAR(255) NOT NULL,
  logo_url TEXT,
  settings JSONB NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- settings structure:
{
  "company_info": {
    "name": "Xưởng Gia Công Laser ABC",
    "address": "123 Đường ABC, TP.HCM",
    "phone": "0901234567",
    "email": "contact@xuong1.vn"
  },
  "materials": [...], // Same as desktop app
  "machines": [...],
  "operations": [...],
  "pricing": {
    "web_markup_percentage": 20,
    "tax_rate": 10,
    "material_markup_percentage": 15
  },
  "referral": {
    "enabled": true,
    "discount_percentage": 5,
    "referee_discount_percentage": 3
  }
}
```

### 2. web_orders (Đơn từ Web)
```sql
CREATE TABLE web_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workshop_id UUID REFERENCES workshops(id) ON DELETE CASCADE,
  order_number VARCHAR(50) UNIQUE NOT NULL, -- WO-001, WO-002

  -- Customer info
  customer_name VARCHAR(255) NOT NULL,
  customer_phone VARCHAR(20) NOT NULL,
  customer_notes TEXT,

  -- Referral
  referral_code VARCHAR(50),
  referred_by_phone VARCHAR(20),
  discount_applied DECIMAL(10,2) DEFAULT 0,

  -- Order data
  files JSONB NOT NULL,
  nesting_result JSONB,
  pricing JSONB NOT NULL,

  -- Status
  status VARCHAR(20) DEFAULT 'pending',
  synced_to_desktop BOOLEAN DEFAULT false,

  -- Timestamps
  created_at TIMESTAMPTZ DEFAULT NOW(),
  reviewed_at TIMESTAMPTZ,
  approved_at TIMESTAMPTZ
);

-- Indexes
CREATE INDEX idx_web_orders_workshop ON web_orders(workshop_id);
CREATE INDEX idx_web_orders_status ON web_orders(status);
CREATE INDEX idx_web_orders_phone ON web_orders(customer_phone);
```

### 3. referral_codes (Mã giới thiệu)
```sql
CREATE TABLE referral_codes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workshop_id UUID REFERENCES workshops(id) ON DELETE CASCADE,
  code VARCHAR(50) UNIQUE NOT NULL, -- XUONG1-NGUYEN-VAN-A
  customer_phone VARCHAR(20) NOT NULL,
  customer_name VARCHAR(255),

  -- Stats
  total_uses INTEGER DEFAULT 0,
  total_discount_given DECIMAL(10,2) DEFAULT 0,

  created_at TIMESTAMPTZ DEFAULT NOW(),

  UNIQUE(workshop_id, customer_phone)
);

CREATE INDEX idx_referral_codes_workshop ON referral_codes(workshop_id);
CREATE INDEX idx_referral_codes_code ON referral_codes(code);
```

### 4. sync_logs (Desktop sync tracking)
```sql
CREATE TABLE sync_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workshop_id UUID REFERENCES workshops(id) ON DELETE CASCADE,
  desktop_device_id VARCHAR(255) NOT NULL,
  last_sync_at TIMESTAMPTZ DEFAULT NOW(),
  orders_synced INTEGER DEFAULT 0,

  UNIQUE(workshop_id, desktop_device_id)
);
```

---

## 🔄 USER FLOW CHI TIẾT

### Customer Flow (Web App)

**Step 1: Landing Page**
- URL: xuong1.giaconglaser.vn
- Hero section với video demo
- Bảng giá vật liệu tham khảo
- Input referral code (optional)
- [BẮT ĐẦU BÁO GIÁ] button

**Step 2: Upload Files**
- Drag & Drop zone (multi-file support)
- File list với preview thumbnail
- Mỗi file:
  - Material selector (dropdown từ workshop settings)
  - Quantity input
  - Remove button
- [TIẾP TỤC] button

**Step 3: Processing (WASM)**
- Loading animation với progress
- "Đang phân tích file DXF..."
- "Đang tối ưu bố trí cắt..."
- "Đang tính toán giá..."
- Max timeout: 30s

**Step 4: Quote Result**
- Nesting Visualization (SVG Interactive)
  - Zoom/Pan controls
  - Utilization percentage
- Chi tiết báo giá:
  - Vật liệu
  - Chi phí gia công
  - Chiết khấu (nếu có referral)
  - Thuế VAT
  - TỔNG CỘNG
- [TẢI XUỐNG PDF THAM KHẢO]
- [ĐẶT HÀNG NGAY]

**Step 5: Contact Form**
- Họ tên (required)
- Số điện thoại (required)
- Ghi chú thêm (optional)
- Checkbox đồng ý điều khoản
- [XÁC NHẬN ĐẶT HÀNG]

**Step 6: Confirmation**
- Mã đơn hàng: WO-0042
- Thông báo: "Xưởng sẽ liên hệ trong vòng 24h"
- Hiển thị mã giới thiệu cá nhân
- Share buttons (Facebook, Zalo)
- [TẢI PDF BÁO GIÁ] [ĐẶT THÊM ĐƠN MỚI]

---

### Desktop App Flow (Sale)

**Dashboard - Tab: "Đơn Hàng Web"**
- Auto Sync status indicator
- Badge số lượng đơn mới
- [ĐỒNG BỘ NGAY] button
- List view với filters:
  - Status: Pending / Reviewing / Approved / Rejected
  - Date range
  - Customer search

**Order Detail View**
- Customer info (name, phone, notes)
- Referral info (nếu có)
- Files list (giống Part Library)
- Nesting visualization
- Pricing breakdown
- Actions:
  - [✅ DUYỆT ĐƠN & GỬI PDF]
  - [❌ TỪ CHỐI (Ghi lý do)]
  - [✏️ CHỈNH SỬA GIÁ]
  - [🔄 CHẠY LẠI NESTING]
  - [🔧 SỬA FILE (HEALING)]
  - [💬 GỌI ĐIỆN] [📧 GỬI EMAIL]

**Approval Process**
1. Review order details
2. Optionally re-run nesting or heal files
3. Adjust pricing if needed
4. Click [DUYỆT ĐƠN]
5. System:
   - Generates official PDF
   - Saves to desktop database as regular quote
   - Updates cloud status to 'approved'
   - (Optional) Sends email to customer

---

## 🛠️ CÔNG NGHỆ STACK

### Frontend (Web App)
```json
{
  "framework": "Next.js 15",
  "language": "TypeScript",
  "ui": "Tailwind CSS + shadcn/ui",
  "state": "Zustand",
  "3d_viewer": "Three.js",
  "pdf": "jsPDF",
  "validation": "Zod",
  "forms": "React Hook Form"
}
```

### WASM (Nesting Engine)
```toml
[package]
name = "smart-cut-wasm"
version = "0.1.0"

[lib]
crate-type = ["cdylib"]

[dependencies]
wasm-bindgen = "0.2"
serde = { version = "1.0", features = ["derive"] }
serde-wasm-bindgen = "0.6"
```

### Backend (Cloud)
```json
{
  "database": "Supabase (PostgreSQL)",
  "storage": "Supabase Storage",
  "realtime": "Supabase Realtime",
  "hosting_web": "Vercel",
  "hosting_db": "Supabase Cloud"
}
```

### Desktop App
```json
{
  "framework": "Tauri 2 (existing)",
  "additions": {
    "http_client": "fetch API",
    "realtime": "Supabase JS Client",
    "notification": "Tauri notification plugin"
  }
}
```

---

## 📦 CẤU TRÚC DỰ ÁN

```
smart-cut-quote-tauri/
├── o2o-project-plan/           # 📁 Folder này
│   ├── 01-KE-HOACH-TONG-QUAN.md
│   ├── 02-KE-HOACH-THUC-THI.md
│   ├── 03-DATABASE-SCHEMA.sql
│   ├── 04-API-SPECIFICATION.md
│   └── 05-DEPLOYMENT-GUIDE.md
│
├── web/                        # 🆕 Next.js Web App
│   ├── app/
│   │   ├── (marketing)/
│   │   │   └── page.tsx
│   │   ├── quote/
│   │   │   ├── upload/
│   │   │   ├── result/
│   │   │   └── submit/
│   │   ├── api/
│   │   │   ├── orders/
│   │   │   ├── referral/
│   │   │   └── workshop/
│   │   └── middleware.ts
│   ├── components/
│   ├── lib/
│   │   ├── wasm/
│   │   ├── dxf/
│   │   ├── pricing/
│   │   └── supabase/
│   └── public/
│       └── wasm/
│
├── wasm/                       # 🆕 WASM Rust Project
│   ├── src/
│   │   ├── lib.rs
│   │   └── nesting/
│   ├── Cargo.toml
│   └── build.sh
│
├── supabase/                   # 🆕 Supabase Config
│   ├── migrations/
│   ├── config.toml
│   └── seed.sql
│
└── smart-cut-quote/           # ✅ Existing Desktop App
    ├── src/
    │   ├── services/
    │   │   ├── webOrderSync.ts      # 🆕 NEW
    │   │   └── supabaseClient.ts    # 🆕 NEW
    │   ├── components/
    │   │   └── WebOrders/           # 🆕 NEW
    │   └── pages/
    │       └── Dashboard.tsx        # Modified
    └── src-tauri/
        └── src/
            └── commands/
                └── sync.rs          # 🆕 NEW
```

---

## 🎯 REFERRAL PROGRAM

### Cách Hoạt Động

1. **Tạo mã:** Khách A đặt đơn → Hệ thống tạo `XUONG1-NGUYEN-VAN-A`
2. **Chia sẻ:** Khách A share mã cho Khách B
3. **Sử dụng:** Khách B nhập mã khi đặt đơn
4. **Nhận ưu đãi:**
   - Khách B: Giảm 5% (referee_discount)
   - Khách A: Giảm 3% cho đơn tiếp theo (referrer_reward)

### Database Flow
```sql
-- When order is created with referral code
INSERT INTO web_orders (referral_code, referred_by_phone, discount_applied, ...)
VALUES ('XUONG1-NGUYEN-VAN-A', '0909999999', 100000, ...);

-- Update referral stats
UPDATE referral_codes
SET total_uses = total_uses + 1,
    total_discount_given = total_discount_given + 100000
WHERE code = 'XUONG1-NGUYEN-VAN-A';
```

### UI Components

**Landing Page:**
```tsx
<Input
  placeholder="Nhập mã giới thiệu (nếu có)"
  onChange={validateReferralCode}
/>
```

**Quote Result:**
```tsx
{referralDiscount > 0 && (
  <Alert severity="success">
    🎉 Bạn được giảm {formatCurrency(referralDiscount)}
  </Alert>
)}
```

**Confirmation Page:**
```tsx
<ReferralCodeCard
  code="XUONG1-NGUYEN-VAN-A"
  shareUrl="https://xuong1.vn?ref=XUONG1-NGUYEN-VAN-A"
/>
```

---

## 🔐 BẢO MẬT & HIỆU NĂNG

### Bảo Mật (Phase 1 - Basic)

1. **Rate Limiting**
   - 10 requests/minute per IP
   - 5 orders/day per phone number

2. **Input Validation**
   - Zod schema validation
   - File type whitelist (.dxf only)
   - Max file size: 10MB per file
   - Max 20 files per order

3. **File Upload Security**
   - Signed URLs (24h expiry)
   - Virus scanning (ClamAV integration later)
   - Storage bucket policies

4. **API Security**
   - CORS whitelist
   - API key for desktop app
   - SQL injection prevention (parameterized queries)

### Performance Optimization

1. **WASM**
   - Lazy loading (only when needed)
   - Optimize with wasm-opt (-Oz flag)
   - Service Worker caching

2. **Web App**
   - Next.js Image optimization
   - Code splitting
   - Static page generation
   - Edge caching (Vercel)

3. **Database**
   - Proper indexing (see schema)
   - Connection pooling (PgBouncer)
   - Query optimization

4. **File Storage**
   - CDN for static assets
   - Image resizing on-the-fly
   - Lazy loading images

---

## 📈 METRICS & ANALYTICS

### Key Performance Indicators (KPIs)

**Web App:**
- Conversion rate: visitors → orders
- Average order value
- Referral usage rate
- Page load time (<3s)
- WASM load time (<5s)

**Desktop App:**
- Sync success rate (>95%)
- Approval rate (>80%)
- Average approval time (<2h)

**Business:**
- Total web orders per month
- Web vs Desktop order ratio
- Customer acquisition cost
- Referral ROI

### Analytics Tools
- **Vercel Analytics** (built-in)
- **PostHog** (open-source, self-hostable)
- **Supabase Analytics** (database queries)

---

## 🚀 SUCCESS CRITERIA

### Technical
- ✅ WASM nesting works on 95% of browsers
- ✅ Page load < 3s on 4G connection
- ✅ Desktop sync latency < 30s
- ✅ 99.9% uptime

### Business
- ✅ 15% conversion rate (visitors → orders)
- ✅ 80% approval rate (web orders → approved)
- ✅ 20% referral usage rate
- ✅ Web giá vs Desktop giá diff <5%

### User Experience
- ✅ Mobile-friendly (responsive design)
- ✅ Vietnamese language support
- ✅ Easy to use (max 5 clicks to order)
- ✅ Clear pricing breakdown

---

## 📝 NOTES & ASSUMPTIONS

### Assumptions
1. Khách hàng có kiến thức cơ bản về file DXF
2. Desktop App luôn online trong giờ làm việc
3. Workshop có cấu hình giá đầy đủ trong settings
4. File DXF hợp lệ (không quá phức tạp)

### Limitations (Phase 1)
1. Chưa có authentication phức tạp
2. Chưa hỗ trợ payment gateway
3. Chưa có email notification tự động
4. Chưa có mobile app native
5. Chưa hỗ trợ multi-language (chỉ Vietnamese)

### Future Enhancements (Phase 2+)
1. OTP verification qua SMS
2. Email automation (SendGrid, AWS SES)
3. Payment integration (Momo, ZaloPay)
4. AI-powered material recommendation
5. CAD plugin integration
6. Mobile app (React Native)
7. Advanced analytics dashboard
8. CRM integration

---

**Cập nhật lần cuối:** 2025-11-23
**Người tạo:** Claude
**Trạng thái:** Draft v1.0
