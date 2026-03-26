# Supabase Setup Guide

## 📋 Hướng dẫn Setup Database

### Bước 1: Tạo Supabase Project

1. Truy cập [https://supabase.com](https://supabase.com)
2. Đăng nhập hoặc tạo account mới
3. Click "New Project"
4. Nhập thông tin:
   - **Name**: smart-cut-o2o
   - **Database Password**: (tạo password mạnh)
   - **Region**: Southeast Asia (Singapore)
   - **Pricing Plan**: Free tier (để bắt đầu)
5. Click "Create new project" (đợi ~2 phút)

### Bước 2: Chạy Migrations

Sau khi project được tạo:

1. Vào **SQL Editor** (menu bên trái)
2. Chạy lần lượt các file migration theo thứ tự:

#### Migration 001: Workshops Table
```sql
-- Copy toàn bộ nội dung từ migrations/001_create_workshops.sql
-- Paste vào SQL Editor
-- Click "RUN"
```

#### Migration 002: Web Orders Table
```sql
-- Copy từ migrations/002_create_web_orders.sql
-- RUN
```

#### Migration 003: Referral Codes Table
```sql
-- Copy từ migrations/003_create_referral_codes.sql
-- RUN
```

#### Migration 004: Sync Logs Table
```sql
-- Copy từ migrations/004_create_sync_logs.sql
-- RUN
```

#### Migration 005: Functions
```sql
-- Copy từ migrations/005_create_functions.sql
-- RUN
```

#### Migration 006: Views
```sql
-- Copy từ migrations/006_create_views.sql
-- RUN
```

### Bước 3: Seed Demo Data

```sql
-- Copy từ seed.sql
-- RUN
```

### Bước 4: Verify Setup

Chạy query sau để kiểm tra:

```sql
-- Kiểm tra tables
SELECT table_name
FROM information_schema.tables
WHERE table_schema = 'public';

-- Kiểm tra demo workshop
SELECT * FROM workshops;

-- Kiểm tra functions
SELECT routine_name
FROM information_schema.routines
WHERE routine_schema = 'public'
  AND routine_type = 'FUNCTION';
```

Bạn phải thấy:
- 4 tables: workshops, web_orders, referral_codes, sync_logs
- 4 functions: generate_order_number, generate_referral_code, validate_referral_code, update_referral_usage
- 1 workshop: demo

### Bước 5: Setup Storage Bucket

1. Vào **Storage** (menu bên trái)
2. Click "Create a new bucket"
3. Nhập:
   - **Name**: dxf-files
   - **Public bucket**: ✅ (checked)
4. Click "Create bucket"

### Bước 6: Get API Keys

1. Vào **Settings** > **API**
2. Copy các keys sau:
   - **Project URL**: `https://xxxxx.supabase.co`
   - **anon public key**: `eyJhbGc...` (dài)
   - **service_role key**: `eyJhbGc...` (dài, GIỮ BÍ MẬT)

### Bước 7: Configure Environment Variables

Tạo file `.env.local` trong folder `web/`:

```env
NEXT_PUBLIC_SUPABASE_URL=https://xxxxx.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=eyJhbGc...
SUPABASE_SERVICE_ROLE_KEY=eyJhbGc...
```

## 🔒 Security Notes

**⚠️ QUAN TRỌNG:**
- **KHÔNG BAO GIỜ** commit `service_role` key vào Git
- Chỉ sử dụng `anon` key ở client-side
- Sử dụng `service_role` key ở server-side (API routes)

## 🧪 Testing

### Test Connection

Chạy query đơn giản:

```sql
SELECT * FROM workshops WHERE subdomain = 'demo';
```

### Test Functions

```sql
-- Test generate order number
SELECT generate_order_number(
  (SELECT id FROM workshops WHERE subdomain = 'demo')
);

-- Test generate referral code
SELECT generate_referral_code(
  (SELECT id FROM workshops WHERE subdomain = 'demo'),
  'Nguyen Van A'
);
```

## 📊 Database Schema

```
workshops
├─ id (UUID, PK)
├─ subdomain (VARCHAR, UNIQUE)
├─ name (VARCHAR)
├─ logo_url (TEXT)
├─ settings (JSONB)
└─ timestamps

web_orders
├─ id (UUID, PK)
├─ workshop_id (UUID, FK)
├─ order_number (VARCHAR, UNIQUE)
├─ customer_* (info fields)
├─ referral_* (fields)
├─ files (JSONB)
├─ nesting_result (JSONB)
├─ pricing (JSONB)
├─ status (VARCHAR)
└─ timestamps

referral_codes
├─ id (UUID, PK)
├─ workshop_id (UUID, FK)
├─ code (VARCHAR, UNIQUE)
├─ customer_* (fields)
└─ stats fields

sync_logs
├─ id (UUID, PK)
├─ workshop_id (UUID, FK)
├─ desktop_device_id (VARCHAR)
└─ sync info
```

## 🛠️ Maintenance

### Backup

Supabase tự động backup hàng ngày trên Free tier. Để manual backup:

1. Vào **Database** > **Backups**
2. Click "Download backup"

### Cleanup Old Data

```sql
-- Xóa sync logs cũ hơn 30 ngày
DELETE FROM sync_logs
WHERE last_sync_at < NOW() - INTERVAL '30 days';
```

## 🔗 Useful Links

- [Supabase Docs](https://supabase.com/docs)
- [PostgreSQL Docs](https://www.postgresql.org/docs/)
- [JSONB Functions](https://www.postgresql.org/docs/current/functions-json.html)

---

**Hoàn thành!** ✅ Database đã sẵn sàng để sử dụng.
