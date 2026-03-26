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
