# 🚀 Hướng Dẫn Setup Supabase - Chi Tiết

## Bước 1: Tạo Supabase Project

1. **Truy cập:** https://supabase.com
2. **Sign in/Sign up** với GitHub hoặc email
3. **Click "New Project"**
4. Điền thông tin:
   - **Name:** `smart-cut-quote-o2o`
   - **Database Password:** (tạo mật khẩu mạnh, **LƯU LẠI**)
   - **Region:** **Southeast Asia (Singapore)** - gần VN nhất
   - **Pricing Plan:** Free (đủ cho development)
5. **Click "Create new project"**
6. ⏳ Đợi ~2-3 phút để project được provisioned

---

## Bước 2: Lấy API Keys

Sau khi project được tạo xong:

1. Click vào **Settings** (icon bánh răng ⚙️ ở sidebar bên trái)
2. Click **API** trong menu Settings
3. Copy **3 thông tin quan trọng** sau:

### ✅ Project URL
```
https://xxxxxxxxxxxxx.supabase.co
```

### ✅ Anon/Public Key
```
eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS...
```

### ✅ Service Role Key (⚠️ BẢO MẬT)
```
eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS...
```

**⚠️ LƯU Ý:** Service role key rất quan trọng và có quyền admin. KHÔNG share public!

---

## Bước 3: Cập Nhật .env.local

1. Mở file: `web/.env.local`
2. Thay thế các giá trị dummy bằng API keys thật từ bước 2:

```env
# Supabase Configuration
NEXT_PUBLIC_SUPABASE_URL=https://xxxxxxxxxxxxx.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...
SUPABASE_SERVICE_ROLE_KEY=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...

# App Configuration
NEXT_PUBLIC_APP_URL=http://localhost:3001
```

3. **Lưu file**

---

## Bước 4: Run Database Migrations

### Phương Án 1: SQL Editor (KHUYẾN NGHỊ - Đơn giản nhất)

1. Trong Supabase Dashboard, click **SQL Editor** (icon </> ở sidebar)
2. Click **New query**
3. Mở file: `supabase/combined_migrations.sql` (đã được tạo sẵn)
4. **Copy toàn bộ nội dung** file đó
5. **Paste** vào SQL Editor
6. Click **Run** (hoặc Ctrl+Enter)
7. ✅ Đợi ~5-10 giây, sẽ thấy "Success. No rows returned"

**Nếu có lỗi**, chạy từng file migration riêng lẻ theo thứ tự:

```sql
-- Chạy lần lượt từng file trong thư mục supabase/migrations/
001_create_workshops.sql
002_create_web_orders.sql
003_create_referral_codes.sql
004_create_sync_logs.sql
005_create_functions.sql
006_create_views.sql

-- Sau đó chạy seed data
seed.sql
```

### Phương Án 2: Supabase CLI (Nâng cao - Optional)

Nếu bạn muốn dùng CLI:

```bash
# Windows: Download từ https://github.com/supabase/cli/releases
# Tải file supabase_windows_amd64.zip
# Giải nén và add vào PATH

# Hoặc dùng Scoop
scoop install supabase

# Login
supabase login

# Link project
supabase link --project-ref YOUR_PROJECT_REF

# Run migrations
supabase db push
```

---

## Bước 5: Verify Database Setup

Sau khi chạy migrations, kiểm tra:

1. Vào **Table Editor** trong Supabase Dashboard
2. Bạn sẽ thấy các tables sau:
   - ✅ `workshops`
   - ✅ `web_orders`
   - ✅ `referral_codes`
   - ✅ `sync_logs`

3. Click vào table `workshops`, bạn sẽ thấy **1 row** demo data:
   - subdomain: `demo`
   - name: Demo Workshop
   - settings chứa materials, pricing config

---

## Bước 6: Restart Web App

```bash
# Nếu server đang chạy, restart để load env mới
# Ctrl+C để dừng
# Sau đó:
cd web
npm run dev
```

---

## Bước 7: Test Kết Nối

1. Mở browser: http://localhost:3001
2. Click **"Bắt Đầu Báo Giá"**
3. Nếu thành công:
   - ✅ Không còn lỗi "Failed to load workshop settings"
   - ✅ Có thể thấy danh sách materials trong dropdown
   - ✅ Upload file và xem preview

---

## 🔧 Troubleshooting

### Lỗi: "Failed to load workshop settings"

**Nguyên nhân:** API keys chưa đúng hoặc chưa restart server

**Giải pháp:**
1. Kiểm tra `.env.local` có đúng API keys
2. Restart dev server (Ctrl+C rồi `npm run dev`)
3. Clear browser cache (Ctrl+Shift+R)

### Lỗi: "Invalid API key"

**Nguyên nhân:** Copy nhầm hoặc thiếu ký tự

**Giải pháp:**
1. Copy lại API keys từ Supabase Dashboard
2. Đảm bảo không có khoảng trắng thừa
3. Anon key thường dài ~200+ ký tự

### Lỗi khi run migrations: "permission denied"

**Nguyên nhân:** Đang dùng anon key thay vì service role

**Giải pháp:**
1. Chạy migrations qua SQL Editor (có quyền admin)
2. Hoặc dùng service_role key nếu dùng CLI

---

## 📊 Database Schema Overview

Sau khi setup xong, database của bạn sẽ có:

### Tables
- **workshops**: Lưu thông tin xưởng (multi-tenant)
- **web_orders**: Đơn hàng từ web app
- **referral_codes**: Mã giới thiệu
- **sync_logs**: Log đồng bộ desktop

### Functions
- `generate_order_number()`: Tạo số đơn hàng tự động
- `validate_referral_code()`: Validate mã giới thiệu
- `generate_referral_code()`: Tạo mã giới thiệu
- `update_referral_usage()`: Cập nhật usage count

### Views
- `workshop_stats`: Thống kê workshop
- `recent_orders`: Đơn hàng gần đây

---

## ✅ Checklist Hoàn Thành

- [ ] Tạo Supabase project
- [ ] Lấy API keys (URL, anon key, service role key)
- [ ] Cập nhật `.env.local`
- [ ] Run migrations (`combined_migrations.sql`)
- [ ] Verify tables trong Table Editor
- [ ] Restart web app
- [ ] Test connection (click "Bắt Đầu Báo Giá")

---

## 🎯 Next Steps

Sau khi setup Supabase xong:

1. ✅ Test upload workflow trong web app
2. ⏳ Port WASM nesting engine (Week 2)
3. ⏳ Hoàn thiện DXF converter (Week 3)

---

**Gặp vấn đề?** Hãy cho tôi biết error message cụ thể để tôi hỗ trợ!
