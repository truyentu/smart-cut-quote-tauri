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
