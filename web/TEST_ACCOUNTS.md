# Test Accounts - SmartCut Quote Web App

## URL
- **Local:** http://localhost:3000
- **Production:** (Vercel URL sau khi deploy)

---

## Test Accounts

Tạo trên Supabase Dashboard > Authentication > Users > Add user

| # | Email | Password | Role | Mục đích |
|---|-------|----------|------|----------|
| 1 | tester1@smartcut.test | Test@2024! | Owner | Test full workflow |
| 2 | tester2@smartcut.test | Test@2024! | Member | Test member access |
| 3 | tester3@smartcut.test | Test@2024! | Member | Test concurrent usage |
| 4 | demo@smartcut.test | Demo@2024! | Owner | Demo cho khách hàng |

---

## Setup Workshop cho Test User

Sau khi tạo user, cần setup data trong Supabase:

### 1. Tạo Workshop
```sql
INSERT INTO workshops (id, subdomain, name)
VALUES
  ('00000000-0000-0000-0000-000000000001', 'testshop', 'Test Workshop');
```

### 2. Gán User vào Workshop
```sql
-- Thay <user_id> bằng UUID từ Supabase Auth
INSERT INTO workshop_members (workshop_id, user_id, role)
VALUES
  ('00000000-0000-0000-0000-000000000001', '<user_id_tester1>', 'owner'),
  ('00000000-0000-0000-0000-000000000001', '<user_id_tester2>', 'member'),
  ('00000000-0000-0000-0000-000000000001', '<user_id_tester3>', 'member'),
  ('00000000-0000-0000-0000-000000000001', '<user_id_demo>', 'owner');
```

### 3. Tạo Material Stock (vật liệu test)
```sql
INSERT INTO material_stock (workshop_id, name, grade, thickness, price_per_kg, density, cutting_speed, pierce_cost, is_active)
VALUES
  ('00000000-0000-0000-0000-000000000001', 'Stainless Steel', '304', 1.5, 85000, 7930, 3500, 500, true),
  ('00000000-0000-0000-0000-000000000001', 'Stainless Steel', '304', 2.0, 85000, 7930, 3000, 600, true),
  ('00000000-0000-0000-0000-000000000001', 'Stainless Steel', '304', 3.0, 85000, 7930, 2000, 800, true),
  ('00000000-0000-0000-0000-000000000001', 'Stainless Steel', '201', 1.5, 55000, 7930, 3500, 500, true),
  ('00000000-0000-0000-0000-000000000001', 'Mild Steel', '', 1.6, 18000, 7850, 4000, 400, true),
  ('00000000-0000-0000-0000-000000000001', 'Mild Steel', '', 3.0, 18000, 7850, 2500, 600, true),
  ('00000000-0000-0000-0000-000000000001', 'Mild Steel', '', 5.0, 18000, 7850, 1500, 1000, true),
  ('00000000-0000-0000-0000-000000000001', 'Aluminum', '6061', 2.0, 75000, 2710, 5000, 300, true),
  ('00000000-0000-0000-0000-000000000001', 'Aluminum', '5052', 3.0, 70000, 2680, 4000, 400, true);
```

### 4. Tạo Machines (máy test)
```sql
INSERT INTO machines (workshop_id, name, hourly_rate, max_thickness, is_active)
VALUES
  ('00000000-0000-0000-0000-000000000001', 'Fiber Laser 3kW', 800000, 15, true),
  ('00000000-0000-0000-0000-000000000001', 'Fiber Laser 6kW', 1200000, 25, true),
  ('00000000-0000-0000-0000-000000000001', 'CO2 Laser', 500000, 20, true),
  ('00000000-0000-0000-0000-000000000001', 'Plasma CNC', 350000, 50, true);
```

### 5. Tạo Operations (công đoạn test)
```sql
INSERT INTO operations (workshop_id, name, cost_type, cost, time_minutes, is_active)
VALUES
  ('00000000-0000-0000-0000-000000000001', 'Bending', 'per_unit', 5000, 2, true),
  ('00000000-0000-0000-0000-000000000001', 'Welding', 'per_length', 15000, null, true),
  ('00000000-0000-0000-0000-000000000001', 'Deburring', 'per_unit', 3000, 1, true),
  ('00000000-0000-0000-0000-000000000001', 'Painting', 'per_area', 50000, null, true),
  ('00000000-0000-0000-0000-000000000001', 'Tapping', 'per_count', 2000, null, true),
  ('00000000-0000-0000-0000-000000000001', 'Assembly', 'time_based', 0, 30, true);
```

---

## Test Workflow

### Flow 1: Quick Quote (80% use case)
1. Login → tester1@smartcut.test
2. Vào /parts → Upload 2-3 file DXF
3. Chọn Material, Machine, Quantity cho mỗi part
4. Click **"Calculate Quote"** → xem giá trên table
5. Click **"Save as Quote"** → redirect sang Quote detail

### Flow 2: Optimize Nesting (20% use case)
1. Sau Flow 1, vào /nesting
2. Xem SVG layout từ Library
3. Adjust params (spacing, time limit) → Click Recalculate
4. Nếu utilization tốt hơn → Click **"Apply to Quote"**
5. Quay lại /parts → xem giá material đã update

### Flow 3: Quote Management
1. Vào /quotes → xem danh sách
2. Click vào quote → xem chi tiết
3. Mark Sent / Accept / Reject

---

## DXF Test Files

Tạo thư mục test files tại: `web/test-files/`

Có thể dùng bất kỳ file DXF 2D nào. Hoặc tải sample từ:
- https://github.com/jscad/sample-files (DXF samples)
- FreeCAD export 2D sketch → DXF

---

## Known Limitations (Test Phase)

- [ ] WASM nesting engine cần initialize lần đầu (~2-3s)
- [ ] Supabase free tier: max 50MB database
- [ ] Email confirmation có thể bị tắt (check Supabase Auth settings)
- [ ] Nesting page chạy single nest (không batched theo material)
