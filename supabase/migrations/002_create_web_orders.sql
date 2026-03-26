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
