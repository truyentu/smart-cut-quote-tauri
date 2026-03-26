-- =====================================================
-- Migration 001: Create Workshops Table
-- =====================================================

CREATE TABLE workshops (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  subdomain VARCHAR(50) UNIQUE NOT NULL,
  name VARCHAR(255) NOT NULL,
  logo_url TEXT,
  settings JSONB NOT NULL DEFAULT '{}',

  -- Metadata
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT subdomain_lowercase CHECK (subdomain = lower(subdomain)),
  CONSTRAINT subdomain_alphanumeric CHECK (subdomain ~ '^[a-z0-9-]+$')
);

-- Indexes
CREATE INDEX idx_workshops_subdomain ON workshops(subdomain);

-- Trigger for auto-update updated_at
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER update_workshops_updated_at
  BEFORE UPDATE ON workshops
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at_column();

-- Comments
COMMENT ON TABLE workshops IS 'Quản lý thông tin các xưởng (multi-tenant)';
COMMENT ON COLUMN workshops.subdomain IS 'Subdomain duy nhất (vd: xuong1)';
COMMENT ON COLUMN workshops.settings IS 'Cấu hình JSON: materials, machines, pricing, referral';
-- =====================================================
-- Migration 002: Create Web Orders Table
-- =====================================================

CREATE TABLE web_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workshop_id UUID NOT NULL REFERENCES workshops(id) ON DELETE CASCADE,
  order_number VARCHAR(50) UNIQUE NOT NULL,

  -- Customer Information
  customer_name VARCHAR(255) NOT NULL,
  customer_phone VARCHAR(20) NOT NULL,
  customer_notes TEXT,

  -- Referral System
  referral_code VARCHAR(50),
  referred_by_phone VARCHAR(20),
  discount_applied DECIMAL(10,2) DEFAULT 0,

  -- Order Data (JSON Blobs)
  files JSONB NOT NULL,
  nesting_result JSONB,
  pricing JSONB NOT NULL,

  -- Status Tracking
  status VARCHAR(20) NOT NULL DEFAULT 'pending',
  synced_to_desktop BOOLEAN NOT NULL DEFAULT false,

  -- Timestamps
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reviewed_at TIMESTAMPTZ,
  approved_at TIMESTAMPTZ,
  rejected_at TIMESTAMPTZ,
  rejection_reason TEXT,

  CONSTRAINT valid_status CHECK (status IN ('pending', 'reviewing', 'approved', 'rejected', 'completed')),
  CONSTRAINT valid_phone CHECK (customer_phone ~ '^0[0-9]{9,10}$')
);

-- Indexes
CREATE INDEX idx_web_orders_workshop ON web_orders(workshop_id);
CREATE INDEX idx_web_orders_status ON web_orders(status);
CREATE INDEX idx_web_orders_phone ON web_orders(customer_phone);
CREATE INDEX idx_web_orders_created ON web_orders(created_at DESC);
CREATE INDEX idx_web_orders_synced ON web_orders(synced_to_desktop) WHERE synced_to_desktop = false;

-- Comments
COMMENT ON TABLE web_orders IS 'Đơn hàng từ Web App (khách tự đặt)';
COMMENT ON COLUMN web_orders.order_number IS 'Mã đơn tự động (WO-0001, WO-0002...)';
COMMENT ON COLUMN web_orders.status IS 'pending: chờ xử lý, reviewing: đang xem, approved: đã duyệt, rejected: từ chối';
-- =====================================================
-- Migration 003: Create Referral Codes Table
-- =====================================================

CREATE TABLE referral_codes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workshop_id UUID NOT NULL REFERENCES workshops(id) ON DELETE CASCADE,
  code VARCHAR(50) UNIQUE NOT NULL,
  customer_phone VARCHAR(20) NOT NULL,
  customer_name VARCHAR(255),

  -- Statistics
  total_uses INTEGER NOT NULL DEFAULT 0,
  total_discount_given DECIMAL(10,2) NOT NULL DEFAULT 0,

  -- Metadata
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_used_at TIMESTAMPTZ,

  CONSTRAINT code_uppercase CHECK (code = upper(code)),
  CONSTRAINT unique_workshop_phone UNIQUE(workshop_id, customer_phone)
);

-- Indexes
CREATE INDEX idx_referral_codes_workshop ON referral_codes(workshop_id);
CREATE INDEX idx_referral_codes_code ON referral_codes(code);
CREATE INDEX idx_referral_codes_phone ON referral_codes(workshop_id, customer_phone);
CREATE INDEX idx_referral_codes_uses ON referral_codes(total_uses DESC);

-- Comments
COMMENT ON TABLE referral_codes IS 'Mã giới thiệu của khách hàng';
COMMENT ON COLUMN referral_codes.code IS 'Mã dạng: XUONG1-NGUYEN-VAN-A';
-- =====================================================
-- Migration 004: Create Sync Logs Table
-- =====================================================

CREATE TABLE sync_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workshop_id UUID NOT NULL REFERENCES workshops(id) ON DELETE CASCADE,
  desktop_device_id VARCHAR(255) NOT NULL,

  -- Sync Info
  last_sync_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  orders_synced INTEGER NOT NULL DEFAULT 0,

  -- Metadata
  app_version VARCHAR(20),
  os_info VARCHAR(100),

  CONSTRAINT unique_workshop_device UNIQUE(workshop_id, desktop_device_id)
);

-- Indexes
CREATE INDEX idx_sync_logs_workshop ON sync_logs(workshop_id);
CREATE INDEX idx_sync_logs_last_sync ON sync_logs(last_sync_at DESC);

-- Comments
COMMENT ON TABLE sync_logs IS 'Theo dõi đồng bộ từ Desktop App';
COMMENT ON COLUMN sync_logs.desktop_device_id IS 'ID thiết bị (MAC address hoặc UUID)';
-- =====================================================
-- Migration 005: Create Helper Functions
-- =====================================================

-- Function: Generate order number
CREATE OR REPLACE FUNCTION generate_order_number(p_workshop_id UUID)
RETURNS VARCHAR AS $$
DECLARE
  v_count INTEGER;
  v_number VARCHAR;
BEGIN
  -- Get count of orders for this workshop
  SELECT COUNT(*) INTO v_count
  FROM web_orders
  WHERE workshop_id = p_workshop_id;

  -- Format: WO-0001, WO-0002, etc.
  v_number := 'WO-' || LPAD((v_count + 1)::TEXT, 4, '0');

  RETURN v_number;
END;
$$ LANGUAGE plpgsql;

-- Function: Generate referral code
CREATE OR REPLACE FUNCTION generate_referral_code(
  p_workshop_id UUID,
  p_customer_name VARCHAR
)
RETURNS VARCHAR AS $$
DECLARE
  v_subdomain VARCHAR;
  v_name_slug VARCHAR;
  v_code VARCHAR;
BEGIN
  -- Get workshop subdomain
  SELECT subdomain INTO v_subdomain
  FROM workshops
  WHERE id = p_workshop_id;

  -- Convert name to slug (simple version)
  v_name_slug := UPPER(REPLACE(p_customer_name, ' ', '-'));

  -- Format: XUONG1-NGUYEN-VAN-A
  v_code := UPPER(v_subdomain) || '-' || v_name_slug;

  RETURN v_code;
END;
$$ LANGUAGE plpgsql;

-- Function: Validate referral code
CREATE OR REPLACE FUNCTION validate_referral_code(
  p_workshop_id UUID,
  p_code VARCHAR
)
RETURNS TABLE(
  is_valid BOOLEAN,
  discount_percentage INTEGER,
  customer_name VARCHAR
) AS $$
BEGIN
  RETURN QUERY
  SELECT
    true AS is_valid,
    (SELECT (settings->'referral'->>'discount_percentage')::INTEGER
     FROM workshops WHERE id = p_workshop_id),
    rc.customer_name
  FROM referral_codes rc
  WHERE rc.workshop_id = p_workshop_id
    AND rc.code = p_code;

  -- If no results, return invalid
  IF NOT FOUND THEN
    RETURN QUERY SELECT false, 0, NULL::VARCHAR;
  END IF;
END;
$$ LANGUAGE plpgsql;

-- Function: Update referral usage
CREATE OR REPLACE FUNCTION update_referral_usage(
  p_code VARCHAR,
  p_discount_amount DECIMAL
)
RETURNS VOID AS $$
BEGIN
  UPDATE referral_codes
  SET
    total_uses = total_uses + 1,
    total_discount_given = total_discount_given + p_discount_amount,
    last_used_at = NOW()
  WHERE code = p_code;
END;
$$ LANGUAGE plpgsql;
-- =====================================================
-- Migration 006: Create Useful Views
-- =====================================================

-- View: Pending orders for sync
CREATE OR REPLACE VIEW v_pending_orders_for_sync AS
SELECT
  wo.id,
  wo.workshop_id,
  wo.order_number,
  wo.customer_name,
  wo.customer_phone,
  wo.created_at,
  wo.status,
  (wo.pricing->>'total')::DECIMAL as total_amount
FROM web_orders wo
WHERE wo.synced_to_desktop = false
  AND wo.status = 'pending'
ORDER BY wo.created_at ASC;

-- View: Top referrers
CREATE OR REPLACE VIEW v_top_referrers AS
SELECT
  rc.workshop_id,
  rc.customer_name,
  rc.customer_phone,
  rc.code,
  rc.total_uses,
  rc.total_discount_given,
  rc.created_at
FROM referral_codes rc
WHERE rc.total_uses > 0
ORDER BY rc.total_uses DESC, rc.total_discount_given DESC;

-- View: Workshop statistics
CREATE OR REPLACE VIEW v_workshop_stats AS
SELECT
  w.id as workshop_id,
  w.name as workshop_name,
  w.subdomain,
  COUNT(wo.id) as total_orders,
  COUNT(wo.id) FILTER (WHERE wo.status = 'pending') as pending_orders,
  COUNT(wo.id) FILTER (WHERE wo.status = 'approved') as approved_orders,
  SUM((wo.pricing->>'total')::DECIMAL) FILTER (WHERE wo.status = 'approved') as total_revenue,
  COUNT(DISTINCT rc.id) as total_referral_codes,
  SUM(rc.total_uses) as total_referral_uses
FROM workshops w
LEFT JOIN web_orders wo ON w.id = wo.workshop_id
LEFT JOIN referral_codes rc ON w.id = rc.workshop_id
GROUP BY w.id, w.name, w.subdomain;
-- ========================================
-- SEED DATA
-- ========================================
-- =====================================================
-- SEED DATA - Demo Workshop
-- =====================================================

-- Insert demo workshop
INSERT INTO workshops (subdomain, name, logo_url, settings)
VALUES (
  'demo',
  'Xưởng Demo - Smart Cut Quote',
  'https://via.placeholder.com/200x80?text=DEMO',
  '{
    "company_info": {
      "name": "Xưởng Demo - Smart Cut Quote",
      "address": "123 Đường Demo, Quận 1, TP.HCM",
      "phone": "0901234567",
      "email": "demo@giaconglaser.vn",
      "website": "https://demo.giaconglaser.vn"
    },
    "materials": [
      {
        "id": "mat-001",
        "name": "Thép CT3",
        "grade": "CT3",
        "thickness": 3,
        "pricePerKg": 25000,
        "density": 7850,
        "cuttingSpeed": 1.5,
        "pierceCost": 500,
        "cutPricePerMeter": 1000
      },
      {
        "id": "mat-002",
        "name": "Inox 304",
        "grade": "304",
        "thickness": 2,
        "pricePerKg": 120000,
        "density": 8000,
        "cuttingSpeed": 1.2,
        "pierceCost": 800,
        "cutPricePerMeter": 1500
      },
      {
        "id": "mat-003",
        "name": "Thép CT3",
        "grade": "CT3",
        "thickness": 5,
        "pricePerKg": 25000,
        "density": 7850,
        "cuttingSpeed": 1.2,
        "pierceCost": 700,
        "cutPricePerMeter": 1200
      }
    ],
    "machines": [
      {
        "id": "mac-001",
        "name": "Laser Fiber 3000W",
        "hourlyRate": 500000,
        "maxThickness": 20
      }
    ],
    "operations": [
      {
        "id": "op-001",
        "name": "Uốn cạnh",
        "pricePerUnit": 5000
      },
      {
        "id": "op-002",
        "name": "Hàn",
        "pricePerUnit": 10000
      },
      {
        "id": "op-003",
        "name": "Mạ kẽm",
        "pricePerUnit": 15000
      }
    ],
    "pricing": {
      "web_markup_percentage": 20,
      "tax_rate": 10,
      "material_markup_percentage": 15,
      "default_shipping": 0
    },
    "referral": {
      "enabled": true,
      "discount_percentage": 5,
      "referee_discount_percentage": 3
    }
  }'::JSONB
)
ON CONFLICT (subdomain) DO NOTHING;
