-- Migration 8: Vietnam 2026 realistic VND workshop defaults & Bending v2 hygiene
-- Non-destructive: ONLY upgrades untouched legacy AUD/USD seed rows and never overwrites custom user data.

-- 1. Fix legacy AUD currency / min-order / hourly-rate defaults when still untouched
UPDATE settings SET value = 'VND' WHERE key = 'currency_code' AND value = 'AUD';
UPDATE settings SET value = 'VNĐ' WHERE key = 'currency_symbol' AND value IN ('$', '');
UPDATE settings SET value = '200000' WHERE key = 'minimum_order_amount' AND value = '100';
UPDATE machines SET hourly_rate = 500000 WHERE id = 'default_laser' AND hourly_rate = 75.0;

-- 2. Initialize new safe defaults for hole anti-double-charge & strict fixed-material CAD matching
INSERT OR IGNORE INTO settings (key, value) VALUES
    ('hole_fee_combination_mode', 'max_only'),
    ('strict_fixed_material_cad_match', 'true');

-- 3. Soft-disable untouched legacy "$2.50 Bending" seed row (CNC Bending is computed automatically)
--    and seed realistic Vietnamese secondary operations in VND
UPDATE operations SET is_active = 0 WHERE id = 'op_bending' AND name = 'Bending' AND ABS(cost - 2.50) < 0.01;

INSERT OR IGNORE INTO operations (id, name, cost_type, cost, description, is_active) VALUES
    ('op_tapping', 'Taro ren (M4–M10)', 'per_count', 3000, 'Taro ren thủ công hoặc máy taro cần theo số lỗ', 1),
    ('op_welding_tig', 'Hàn kín góc (TIG / MIG)', 'per_unit', 15000, 'Hàn đính & mài phẳng mối hàn góc hộp', 1),
    ('op_deburring_vn', 'Mài ba via & làm sạch cạnh', 'per_unit', 5000, 'Đánh cạnh sắc, ba via sau cắt laser', 1),
    ('op_powder_coat', 'Sơn tĩnh điện', 'per_area', 140000, 'Sơn tĩnh điện 2 mặt tiêu chuẩn ngoài trời (/m²)', 1);

-- 4. Upgrade untouched legacy AUD material_stock rows (price_per_kg <= 10) to realistic VN 2026 VND rates
UPDATE material_stock SET price_per_kg = 16500, cutting_speed = 5500, pierce_cost = 250, cut_price_per_meter = 5000 WHERE id = 'ms_1.6' AND price_per_kg <= 10;
UPDATE material_stock SET price_per_kg = 16000, cutting_speed = 4500, pierce_cost = 300, cut_price_per_meter = 6000 WHERE id = 'ms_2.0' AND price_per_kg <= 10;
UPDATE material_stock SET price_per_kg = 16000, cutting_speed = 3200, pierce_cost = 400, cut_price_per_meter = 9000 WHERE id = 'ms_3.0' AND price_per_kg <= 10;

UPDATE material_stock SET sheet_width = 1220, sheet_max_length = 2440, price_per_kg = 72000, density = 7930, cutting_speed = 7500, pierce_cost = 300, cut_price_per_meter = 6500 WHERE id = 'ss304_0.9' AND price_per_kg <= 10;
UPDATE material_stock SET sheet_width = 1220, sheet_max_length = 2440, price_per_kg = 70000, density = 7930, cutting_speed = 6000, pierce_cost = 400, cut_price_per_meter = 8500 WHERE id = 'ss304_1.2' AND price_per_kg <= 10;
UPDATE material_stock SET sheet_width = 1220, sheet_max_length = 2440, price_per_kg = 68000, density = 7930, cutting_speed = 5000, pierce_cost = 500, cut_price_per_meter = 10500 WHERE id = 'ss304_1.5' AND price_per_kg <= 10;
UPDATE material_stock SET sheet_width = 1220, sheet_max_length = 2440, price_per_kg = 68000, density = 7930, cutting_speed = 3800, pierce_cost = 600, cut_price_per_meter = 14000 WHERE id = 'ss304_2.0' AND price_per_kg <= 10;
UPDATE material_stock SET sheet_width = 1220, sheet_max_length = 2440, price_per_kg = 64000, density = 7930, cutting_speed = 2400, pierce_cost = 900, cut_price_per_meter = 22000 WHERE id = 'ss304_3.0' AND price_per_kg <= 10;

UPDATE material_stock SET sheet_width = 1220, sheet_max_length = 2440, price_per_kg = 88000, cutting_speed = 5500, pierce_cost = 400, cut_price_per_meter = 9000 WHERE id = 'al_1.0' AND price_per_kg <= 10;
UPDATE material_stock SET sheet_width = 1220, sheet_max_length = 2440, price_per_kg = 88000, cutting_speed = 3500, pierce_cost = 600, cut_price_per_meter = 16000 WHERE id = 'al_2.0' AND price_per_kg <= 10;

-- 5. Seed common additional VN workshop thicknesses (non-destructive INSERT OR IGNORE)
INSERT OR IGNORE INTO material_stock (id, name, grade, thickness, sheet_width, sheet_max_length, price_per_kg, density, cutting_speed, pierce_time, pierce_cost, cut_price_per_meter, quantity_in_stock, min_quantity, is_active) VALUES
    ('ms_1.0', 'Mild Steel', 'SS400', 1.0, 1250, 2500, 17000, 7850, 8000, 0.25, 200, 4000, 50, 10, 1),
    ('ms_4.0', 'Mild Steel', 'A36', 4.0, 1500, 6000, 16000, 7850, 2500, 0.65, 500, 12000, 60, 10, 1),
    ('ms_5.0', 'Mild Steel', 'A36', 5.0, 1500, 6000, 16000, 7850, 2000, 0.80, 600, 15000, 50, 10, 1),
    ('ms_6.0', 'Mild Steel', 'A36', 6.0, 1500, 6000, 16000, 7850, 1700, 1.00, 700, 18000, 40, 10, 1),
    ('ms_8.0', 'Mild Steel', 'A36', 8.0, 1500, 6000, 16000, 7850, 1300, 1.30, 900, 25000, 30, 5, 1),
    ('ms_10.0', 'Mild Steel', 'A36', 10.0, 1500, 6000, 16000, 7850, 1000, 1.60, 1200, 32000, 20, 5, 1),
    ('gi_1.0', 'Galvanized Steel', 'SGCC', 1.0, 1200, 2400, 22500, 7850, 7000, 0.25, 200, 4500, 50, 10, 1),
    ('gi_1.5', 'Galvanized Steel', 'SGCC', 1.5, 1200, 2400, 22500, 7850, 5500, 0.35, 250, 5500, 50, 10, 1),
    ('gi_2.0', 'Galvanized Steel', 'SGCC', 2.0, 1200, 2400, 22500, 7850, 4200, 0.40, 300, 6500, 40, 10, 1),
    ('ss304_4.0', 'Stainless Steel', '304', 4.0, 1220, 2440, 62000, 7930, 1700, 1.00, 1200, 30000, 30, 5, 1),
    ('ss304_5.0', 'Stainless Steel', '304', 5.0, 1220, 2440, 62000, 7930, 1200, 1.30, 1500, 42000, 20, 5, 1),
    ('al_1.5', 'Aluminum', '5052', 1.5, 1220, 2440, 88000, 2700, 4500, 0.35, 500, 12000, 40, 10, 1),
    ('al_3.0', 'Aluminum', '5052', 3.0, 1220, 2440, 88000, 2700, 2200, 0.65, 900, 24000, 30, 5, 1),
    ('al_4.0', 'Aluminum', '5052', 4.0, 1220, 2440, 88000, 2700, 1500, 0.90, 1200, 35000, 20, 5, 1);
