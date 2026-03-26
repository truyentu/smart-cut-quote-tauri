-- Workshop quotes table
CREATE TABLE IF NOT EXISTS workshop_quotes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workshop_id UUID NOT NULL REFERENCES workshops(id) ON DELETE CASCADE,
  quote_number VARCHAR(50) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'draft',
  data JSONB NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT valid_status CHECK (status IN ('draft', 'sent', 'accepted', 'rejected'))
);

-- Index for workshop queries
CREATE INDEX idx_workshop_quotes_workshop_id ON workshop_quotes(workshop_id);
CREATE INDEX idx_workshop_quotes_status ON workshop_quotes(workshop_id, status);

-- Auto-update updated_at
CREATE TRIGGER set_workshop_quotes_updated_at
  BEFORE UPDATE ON workshop_quotes
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at_column();

-- RPC: Generate next quote number for a workshop
-- Format: QT-YYYY-0001
CREATE OR REPLACE FUNCTION generate_quote_number(p_workshop_id UUID)
RETURNS TEXT AS $$
DECLARE
  current_year TEXT;
  next_num INTEGER;
  result TEXT;
BEGIN
  current_year := to_char(now(), 'YYYY');

  SELECT COUNT(*) + 1 INTO next_num
  FROM workshop_quotes
  WHERE workshop_id = p_workshop_id
    AND quote_number LIKE 'QT-' || current_year || '-%';

  result := 'QT-' || current_year || '-' || lpad(next_num::TEXT, 4, '0');
  RETURN result;
END;
$$ LANGUAGE plpgsql;

-- Enable RLS
ALTER TABLE workshop_quotes ENABLE ROW LEVEL SECURITY;

-- RLS policy: workshop members can CRUD their own quotes
CREATE POLICY "workshop_quotes_access" ON workshop_quotes
  FOR ALL
  USING (
    workshop_id IN (
      SELECT workshop_id FROM workshop_members
      WHERE user_id = auth.uid()
    )
  );
