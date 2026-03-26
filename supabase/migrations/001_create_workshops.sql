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
