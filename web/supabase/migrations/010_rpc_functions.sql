-- =====================================================
-- Migration 010: RPC Functions for Complex Queries
--
-- These functions handle SQL queries that cannot be
-- translated to simple PostgREST calls (JOINs, GROUP BY,
-- aggregates, CASE WHEN, date arithmetic).
--
-- ALL functions:
--   • Accept p_workshop_id UUID as first parameter
--   • Filter by workshop_id = p_workshop_id
--   • Are SECURITY DEFINER
--   • Use PostgreSQL syntax (not SQLite)
-- =====================================================

-- =====================================================
-- 1. Search Clients by Phone
-- =====================================================
CREATE OR REPLACE FUNCTION ws_search_clients_by_phone(
  p_workshop_id UUID,
  p_phone TEXT,
  p_limit INT DEFAULT 10
)
RETURNS TABLE (
  id TEXT,
  company_name TEXT,
  phone TEXT,
  total_quotes BIGINT
)
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  RETURN QUERY
  SELECT
    c.id,
    c.company_name,
    c.phone,
    COUNT(q.id) AS total_quotes
  FROM workshop_clients c
  LEFT JOIN workshop_quotes q
    ON q.workshop_id = p_workshop_id
    AND q.client_id = c.id
    AND q.deleted = false
  WHERE c.workshop_id = p_workshop_id
    AND c.phone LIKE (p_phone || '%')
  GROUP BY c.id, c.company_name, c.phone
  ORDER BY c.company_name ASC
  LIMIT p_limit;
END;
$$;

-- =====================================================
-- 2. Customer Analytics
-- =====================================================
CREATE OR REPLACE FUNCTION ws_get_customer_analytics(
  p_workshop_id UUID,
  p_client_id TEXT,
  p_period_days INT DEFAULT NULL
)
RETURNS TABLE (
  client_id TEXT,
  company_name TEXT,
  phone TEXT,
  total_quotes BIGINT,
  sent BIGINT,
  accepted BIGINT,
  rejected BIGINT,
  in_production BIGINT,
  completed BIGINT,
  completed_revenue NUMERIC,
  in_production_value NUMERIC,
  avg_order_value NUMERIC
)
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_date_from TIMESTAMPTZ;
BEGIN
  -- Calculate date filter
  IF p_period_days IS NOT NULL THEN
    v_date_from := NOW() - (p_period_days || ' days')::INTERVAL;
  ELSE
    v_date_from := '1970-01-01'::TIMESTAMPTZ;
  END IF;

  RETURN QUERY
  SELECT
    c.id AS client_id,
    c.company_name,
    c.phone,
    COUNT(q.id) AS total_quotes,
    COALESCE(SUM(CASE WHEN q.status = 'sent' THEN 1 ELSE 0 END), 0) AS sent,
    COALESCE(SUM(CASE WHEN q.status = 'accepted' THEN 1 ELSE 0 END), 0) AS accepted,
    COALESCE(SUM(CASE WHEN q.status = 'rejected' THEN 1 ELSE 0 END), 0) AS rejected,
    COALESCE(SUM(CASE WHEN q.production_status = 'in_production' THEN 1 ELSE 0 END), 0) AS in_production,
    COALESCE(SUM(CASE WHEN q.production_status = 'completed' THEN 1 ELSE 0 END), 0) AS completed,
    COALESCE(SUM(CASE WHEN q.production_status = 'completed' THEN q.total ELSE 0 END), 0) AS completed_revenue,
    COALESCE(SUM(CASE WHEN q.production_status = 'in_production' THEN q.total ELSE 0 END), 0) AS in_production_value,
    COALESCE(AVG(CASE WHEN q.production_status = 'completed' THEN q.total END), 0) AS avg_order_value
  FROM workshop_clients c
  LEFT JOIN workshop_quotes q
    ON q.workshop_id = p_workshop_id
    AND q.client_id = c.id
    AND q.deleted = false
    AND q.created_at >= v_date_from
  WHERE c.workshop_id = p_workshop_id
    AND c.id = p_client_id
  GROUP BY c.id, c.company_name, c.phone;
END;
$$;

-- =====================================================
-- 3. Customer Timeline (monthly aggregated)
-- =====================================================
CREATE OR REPLACE FUNCTION ws_get_customer_timeline(
  p_workshop_id UUID,
  p_client_id TEXT,
  p_period_days INT DEFAULT NULL
)
RETURNS TABLE (
  month TEXT,
  revenue NUMERIC,
  quotes_accepted BIGINT,
  quotes_rejected BIGINT,
  quotes_completed BIGINT
)
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_date_from TIMESTAMPTZ;
BEGIN
  IF p_period_days IS NOT NULL THEN
    v_date_from := NOW() - (p_period_days || ' days')::INTERVAL;
  ELSE
    v_date_from := '1970-01-01'::TIMESTAMPTZ;
  END IF;

  RETURN QUERY
  SELECT
    TO_CHAR(q.created_at, 'YYYY-MM') AS month,
    COALESCE(SUM(CASE WHEN q.production_status = 'completed' THEN q.total ELSE 0 END), 0) AS revenue,
    COALESCE(SUM(CASE WHEN q.status = 'accepted' THEN 1 ELSE 0 END), 0) AS quotes_accepted,
    COALESCE(SUM(CASE WHEN q.status = 'rejected' THEN 1 ELSE 0 END), 0) AS quotes_rejected,
    COALESCE(SUM(CASE WHEN q.production_status = 'completed' THEN 1 ELSE 0 END), 0) AS quotes_completed
  FROM workshop_quotes q
  WHERE q.workshop_id = p_workshop_id
    AND q.client_id = p_client_id
    AND q.deleted = false
    AND q.created_at >= v_date_from
  GROUP BY TO_CHAR(q.created_at, 'YYYY-MM')
  ORDER BY month ASC;
END;
$$;

-- =====================================================
-- 4. Search Quotes (with client name JOIN)
-- =====================================================
CREATE OR REPLACE FUNCTION ws_search_quotes(
  p_workshop_id UUID,
  p_search TEXT
)
RETURNS TABLE (
  id TEXT,
  quote_number TEXT,
  client_id TEXT,
  status TEXT,
  validity_days INT,
  price_markup REAL,
  material_markup REAL,
  tax_rate REAL,
  discount REAL,
  hidden_discount REAL,
  subtotal REAL,
  total REAL,
  notes TEXT,
  reference TEXT,
  data JSONB,
  created_by TEXT,
  created_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ,
  production_status TEXT,
  production_started_at TIMESTAMPTZ,
  production_completed_at TIMESTAMPTZ,
  deleted BOOLEAN,
  deleted_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_pattern TEXT;
BEGIN
  v_pattern := '%' || p_search || '%';

  RETURN QUERY
  SELECT
    q.id, q.quote_number, q.client_id, q.status,
    q.validity_days, q.price_markup, q.material_markup,
    q.tax_rate, q.discount, q.hidden_discount,
    q.subtotal, q.total, q.notes, q.reference,
    q.data, q.created_by,
    q.created_at, q.updated_at,
    q.production_status, q.production_started_at,
    q.production_completed_at, q.deleted, q.deleted_at
  FROM workshop_quotes q
  LEFT JOIN workshop_clients c
    ON c.workshop_id = p_workshop_id AND c.id = q.client_id
  WHERE q.workshop_id = p_workshop_id
    AND (q.quote_number ILIKE v_pattern OR c.company_name ILIKE v_pattern)
  ORDER BY q.created_at DESC;
END;
$$;

-- =====================================================
-- 5. Quote Stats (GROUP BY status)
-- =====================================================
CREATE OR REPLACE FUNCTION ws_get_quote_stats(
  p_workshop_id UUID
)
RETURNS TABLE (
  status TEXT,
  count BIGINT,
  total NUMERIC
)
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  RETURN QUERY
  SELECT
    q.status,
    COUNT(*) AS count,
    COALESCE(SUM(q.total), 0) AS total
  FROM workshop_quotes q
  WHERE q.workshop_id = p_workshop_id
  GROUP BY q.status;
END;
$$;

-- =====================================================
-- 6. Active Quotes (with CASE WHEN priority sort)
-- =====================================================
CREATE OR REPLACE FUNCTION ws_get_active_quotes(
  p_workshop_id UUID,
  p_limit INT DEFAULT 20
)
RETURNS TABLE (
  id TEXT,
  quote_number TEXT,
  client_id TEXT,
  status TEXT,
  validity_days INT,
  price_markup REAL,
  material_markup REAL,
  tax_rate REAL,
  discount REAL,
  hidden_discount REAL,
  subtotal REAL,
  total REAL,
  notes TEXT,
  reference TEXT,
  data JSONB,
  created_by TEXT,
  created_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ,
  production_status TEXT,
  production_started_at TIMESTAMPTZ,
  production_completed_at TIMESTAMPTZ,
  deleted BOOLEAN,
  deleted_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  RETURN QUERY
  SELECT
    q.id, q.quote_number, q.client_id, q.status,
    q.validity_days, q.price_markup, q.material_markup,
    q.tax_rate, q.discount, q.hidden_discount,
    q.subtotal, q.total, q.notes, q.reference,
    q.data, q.created_by,
    q.created_at, q.updated_at,
    q.production_status, q.production_started_at,
    q.production_completed_at, q.deleted, q.deleted_at
  FROM workshop_quotes q
  WHERE q.workshop_id = p_workshop_id
    AND q.status IN ('sent', 'accepted', 'rejected')
    AND q.deleted = false
  ORDER BY
    CASE
      WHEN q.status = 'accepted' AND q.production_status IS NULL THEN 1
      WHEN q.production_status = 'in_production' THEN 2
      WHEN q.status = 'sent' THEN 3
      WHEN q.status = 'rejected' THEN 4
      WHEN q.production_status = 'completed' THEN 5
      ELSE 6
    END,
    q.updated_at DESC
  LIMIT p_limit;
END;
$$;

-- =====================================================
-- 7. Expiring Quotes (within N days)
-- =====================================================
CREATE OR REPLACE FUNCTION ws_get_expiring_quotes(
  p_workshop_id UUID,
  p_within_days INT DEFAULT 7
)
RETURNS TABLE (
  id TEXT,
  quote_number TEXT,
  client_id TEXT,
  total REAL,
  created_at TIMESTAMPTZ,
  validity_days INT,
  expiry_date DATE,
  client_name TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  RETURN QUERY
  SELECT
    q.id,
    q.quote_number,
    q.client_id,
    q.total,
    q.created_at,
    COALESCE(q.validity_days, 30) AS validity_days,
    (q.created_at::DATE + COALESCE(q.validity_days, 30)) AS expiry_date,
    COALESCE(c.company_name, '') AS client_name
  FROM workshop_quotes q
  LEFT JOIN workshop_clients c
    ON c.workshop_id = p_workshop_id AND c.id = q.client_id
  WHERE q.workshop_id = p_workshop_id
    AND q.status = 'sent'
    AND q.deleted = false
    AND (q.created_at::DATE + COALESCE(q.validity_days, 30))
        <= (CURRENT_DATE + p_within_days)
    AND (q.created_at::DATE + COALESCE(q.validity_days, 30))
        >= CURRENT_DATE
  ORDER BY expiry_date ASC;
END;
$$;

-- =====================================================
-- 8. Expired Quotes
-- =====================================================
CREATE OR REPLACE FUNCTION ws_get_expired_quotes(
  p_workshop_id UUID
)
RETURNS TABLE (
  id TEXT,
  quote_number TEXT,
  client_id TEXT,
  total REAL,
  created_at TIMESTAMPTZ,
  validity_days INT,
  expiry_date DATE,
  client_name TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  RETURN QUERY
  SELECT
    q.id,
    q.quote_number,
    q.client_id,
    q.total,
    q.created_at,
    COALESCE(q.validity_days, 30) AS validity_days,
    (q.created_at::DATE + COALESCE(q.validity_days, 30)) AS expiry_date,
    COALESCE(c.company_name, '') AS client_name
  FROM workshop_quotes q
  LEFT JOIN workshop_clients c
    ON c.workshop_id = p_workshop_id AND c.id = q.client_id
  WHERE q.workshop_id = p_workshop_id
    AND q.status = 'sent'
    AND q.deleted = false
    AND (q.created_at::DATE + COALESCE(q.validity_days, 30)) < CURRENT_DATE
  ORDER BY expiry_date DESC
  LIMIT 20;
END;
$$;

-- =====================================================
-- 9. Revenue KPIs
-- =====================================================
CREATE OR REPLACE FUNCTION ws_get_revenue_kpis(
  p_workshop_id UUID,
  p_from DATE,
  p_to DATE
)
RETURNS TABLE (
  total_revenue NUMERIC,
  total_quotes BIGINT,
  accepted BIGINT,
  rejected BIGINT,
  sent BIGINT,
  avg_order NUMERIC
)
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  RETURN QUERY
  SELECT
    COALESCE(SUM(CASE WHEN q.status = 'accepted' THEN q.total ELSE 0 END), 0) AS total_revenue,
    COUNT(*) AS total_quotes,
    COALESCE(SUM(CASE WHEN q.status = 'accepted' THEN 1 ELSE 0 END), 0) AS accepted,
    COALESCE(SUM(CASE WHEN q.status = 'rejected' THEN 1 ELSE 0 END), 0) AS rejected,
    COALESCE(SUM(CASE WHEN q.status = 'sent' THEN 1 ELSE 0 END), 0) AS sent,
    COALESCE(AVG(CASE WHEN q.status = 'accepted' THEN q.total END), 0) AS avg_order
  FROM workshop_quotes q
  WHERE q.workshop_id = p_workshop_id
    AND (q.deleted = false OR q.deleted IS NULL)
    AND q.created_at >= p_from::TIMESTAMPTZ
    AND q.created_at <= (p_to + 1)::TIMESTAMPTZ;
END;
$$;

-- =====================================================
-- 10. Monthly Revenue (for charts)
-- =====================================================
CREATE OR REPLACE FUNCTION ws_get_monthly_revenue(
  p_workshop_id UUID,
  p_from DATE,
  p_to DATE
)
RETURNS TABLE (
  month TEXT,
  revenue NUMERIC,
  quote_count BIGINT,
  accepted_count BIGINT
)
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  RETURN QUERY
  SELECT
    TO_CHAR(q.created_at, 'YYYY-MM') AS month,
    COALESCE(SUM(CASE WHEN q.status = 'accepted' THEN q.total ELSE 0 END), 0) AS revenue,
    COUNT(*) AS quote_count,
    COALESCE(SUM(CASE WHEN q.status = 'accepted' THEN 1 ELSE 0 END), 0) AS accepted_count
  FROM workshop_quotes q
  WHERE q.workshop_id = p_workshop_id
    AND (q.deleted = false OR q.deleted IS NULL)
    AND q.created_at >= p_from::TIMESTAMPTZ
    AND q.created_at <= (p_to + 1)::TIMESTAMPTZ
  GROUP BY TO_CHAR(q.created_at, 'YYYY-MM')
  ORDER BY month ASC;
END;
$$;

-- =====================================================
-- 11. Quote Status Breakdown (for pie chart)
-- =====================================================
CREATE OR REPLACE FUNCTION ws_get_quote_status_breakdown(
  p_workshop_id UUID,
  p_from DATE,
  p_to DATE
)
RETURNS TABLE (
  status TEXT,
  count BIGINT,
  total_value NUMERIC
)
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  RETURN QUERY
  SELECT
    q.status,
    COUNT(*) AS count,
    COALESCE(SUM(q.total), 0) AS total_value
  FROM workshop_quotes q
  WHERE q.workshop_id = p_workshop_id
    AND (q.deleted = false OR q.deleted IS NULL)
    AND q.created_at >= p_from::TIMESTAMPTZ
    AND q.created_at <= (p_to + 1)::TIMESTAMPTZ
  GROUP BY q.status
  ORDER BY count DESC;
END;
$$;

-- =====================================================
-- 12. Top Clients (by revenue, within date range)
-- =====================================================
CREATE OR REPLACE FUNCTION ws_get_top_clients(
  p_workshop_id UUID,
  p_from DATE,
  p_to DATE,
  p_limit INT DEFAULT 10
)
RETURNS TABLE (
  client_id TEXT,
  company_name TEXT,
  phone TEXT,
  total_quotes BIGINT,
  accepted_quotes BIGINT,
  total_revenue NUMERIC,
  last_quote_date TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  RETURN QUERY
  SELECT
    c.id AS client_id,
    COALESCE(c.company_name, 'Unknown') AS company_name,
    COALESCE(c.phone, '') AS phone,
    COUNT(q.id) AS total_quotes,
    COALESCE(SUM(CASE WHEN q.status = 'accepted' THEN 1 ELSE 0 END), 0) AS accepted_quotes,
    COALESCE(SUM(CASE WHEN q.status = 'accepted' THEN q.total ELSE 0 END), 0) AS total_revenue,
    MAX(q.created_at) AS last_quote_date
  FROM workshop_clients c
  INNER JOIN workshop_quotes q
    ON q.workshop_id = p_workshop_id AND q.client_id = c.id
  WHERE c.workshop_id = p_workshop_id
    AND (q.deleted = false OR q.deleted IS NULL)
    AND q.created_at >= p_from::TIMESTAMPTZ
    AND q.created_at <= (p_to + 1)::TIMESTAMPTZ
  GROUP BY c.id, c.company_name, c.phone
  ORDER BY total_revenue DESC
  LIMIT p_limit;
END;
$$;

-- =====================================================
-- 13. Get All Tasks (with CASE WHEN priority sort)
-- =====================================================
CREATE OR REPLACE FUNCTION ws_get_all_tasks(
  p_workshop_id UUID
)
RETURNS TABLE (
  id TEXT,
  type TEXT,
  title TEXT,
  description TEXT,
  priority TEXT,
  status TEXT,
  quote_id TEXT,
  quote_name TEXT,
  client_name TEXT,
  created_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  RETURN QUERY
  SELECT
    t.id, t.type, t.title, t.description,
    t.priority, t.status,
    t.quote_id, t.quote_name, t.client_name,
    t.created_at, t.completed_at
  FROM workshop_tasks t
  WHERE t.workshop_id = p_workshop_id
    AND t.status = 'pending'
  ORDER BY
    CASE t.priority
      WHEN 'high' THEN 1
      WHEN 'medium' THEN 2
      WHEN 'low' THEN 3
    END,
    t.created_at DESC;
END;
$$;

-- =====================================================
-- 14. Generate Quote Number (atomic counter)
-- =====================================================
CREATE OR REPLACE FUNCTION ws_generate_quote_number(
  p_workshop_id UUID,
  p_prefix TEXT DEFAULT 'Q'
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_next_number INT;
BEGIN
  -- Try to increment existing counter
  UPDATE workshop_quote_counter
  SET last_number = last_number + 1
  WHERE workshop_id = p_workshop_id AND prefix = p_prefix
  RETURNING last_number INTO v_next_number;

  -- If no row existed, insert a new counter starting at 1
  IF v_next_number IS NULL THEN
    INSERT INTO workshop_quote_counter (workshop_id, prefix, last_number)
    VALUES (p_workshop_id, p_prefix, 1)
    ON CONFLICT (workshop_id, prefix)
    DO UPDATE SET last_number = workshop_quote_counter.last_number + 1
    RETURNING last_number INTO v_next_number;
  END IF;

  RETURN p_prefix || LPAD(v_next_number::TEXT, 5, '0');
END;
$$;

-- =====================================================
-- Grant execute on all functions to authenticated role
-- (Supabase convention: anon + authenticated)
-- =====================================================
GRANT EXECUTE ON FUNCTION ws_search_clients_by_phone(UUID, TEXT, INT) TO authenticated, anon;
GRANT EXECUTE ON FUNCTION ws_get_customer_analytics(UUID, TEXT, INT) TO authenticated, anon;
GRANT EXECUTE ON FUNCTION ws_get_customer_timeline(UUID, TEXT, INT) TO authenticated, anon;
GRANT EXECUTE ON FUNCTION ws_search_quotes(UUID, TEXT) TO authenticated, anon;
GRANT EXECUTE ON FUNCTION ws_get_quote_stats(UUID) TO authenticated, anon;
GRANT EXECUTE ON FUNCTION ws_get_active_quotes(UUID, INT) TO authenticated, anon;
GRANT EXECUTE ON FUNCTION ws_get_expiring_quotes(UUID, INT) TO authenticated, anon;
GRANT EXECUTE ON FUNCTION ws_get_expired_quotes(UUID) TO authenticated, anon;
GRANT EXECUTE ON FUNCTION ws_get_revenue_kpis(UUID, DATE, DATE) TO authenticated, anon;
GRANT EXECUTE ON FUNCTION ws_get_monthly_revenue(UUID, DATE, DATE) TO authenticated, anon;
GRANT EXECUTE ON FUNCTION ws_get_quote_status_breakdown(UUID, DATE, DATE) TO authenticated, anon;
GRANT EXECUTE ON FUNCTION ws_get_top_clients(UUID, DATE, DATE, INT) TO authenticated, anon;
GRANT EXECUTE ON FUNCTION ws_get_all_tasks(UUID) TO authenticated, anon;
GRANT EXECUTE ON FUNCTION ws_generate_quote_number(UUID, TEXT) TO authenticated, anon;

-- =====================================================
-- ADDITIONAL RPC FUNCTIONS (matched by SQL translator)
-- =====================================================

-- ws_get_overdue_auto_tasks: Get auto tasks older than 7 days still pending
CREATE OR REPLACE FUNCTION ws_get_overdue_auto_tasks(
  p_workshop_id UUID
)
RETURNS TABLE (
  id TEXT,
  type TEXT,
  title TEXT,
  description TEXT,
  priority TEXT,
  status TEXT,
  quote_id TEXT,
  quote_name TEXT,
  client_name TEXT,
  created_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ
)
LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
  RETURN QUERY
  SELECT t.id, t.type, t.title, t.description, t.priority, t.status,
         t.quote_id, t.quote_name, t.client_name, t.created_at, t.completed_at
  FROM workshop_tasks t
  WHERE t.workshop_id = p_workshop_id
    AND t.type = 'auto'
    AND t.status = 'pending'
    AND t.created_at < NOW() - INTERVAL '7 days'
  ORDER BY t.created_at ASC;
END;
$$;

-- ws_search_duplicate_parts: Search quotes by data JSON content
CREATE OR REPLACE FUNCTION ws_search_duplicate_parts(
  p_workshop_id UUID,
  p_search TEXT
)
RETURNS TABLE (
  id TEXT,
  quote_number TEXT,
  client_name TEXT,
  data JSONB,
  total REAL,
  created_at TIMESTAMPTZ
)
LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  v_pattern TEXT := '%' || p_search || '%';
BEGIN
  RETURN QUERY
  SELECT q.id, q.quote_number,
         COALESCE(c.company_name, '') AS client_name,
         q.data, q.total::REAL, q.created_at
  FROM workshop_quotes q
  LEFT JOIN workshop_clients c ON c.workshop_id = q.workshop_id AND c.id = q.client_id
  WHERE q.workshop_id = p_workshop_id
    AND q.deleted = false
    AND q.data IS NOT NULL
    AND q.data::TEXT ILIKE v_pattern
  ORDER BY q.created_at DESC
  LIMIT 50;
END;
$$;

-- ws_get_top_clients_all_time: Top clients by revenue (no date filter)
CREATE OR REPLACE FUNCTION ws_get_top_clients_all_time(
  p_workshop_id UUID,
  p_limit INT DEFAULT 10
)
RETURNS TABLE (
  client_id TEXT,
  company_name TEXT,
  phone TEXT,
  total_quotes BIGINT,
  accepted_quotes BIGINT,
  total_revenue NUMERIC,
  last_quote_date TIMESTAMPTZ
)
LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
  RETURN QUERY
  SELECT c.id AS client_id,
         COALESCE(c.company_name, 'Unknown') AS company_name,
         COALESCE(c.phone, '') AS phone,
         COUNT(q.id) AS total_quotes,
         SUM(CASE WHEN q.status = 'accepted' THEN 1 ELSE 0 END)::BIGINT AS accepted_quotes,
         COALESCE(SUM(CASE WHEN q.status = 'accepted' THEN q.total ELSE 0 END), 0) AS total_revenue,
         MAX(q.created_at) AS last_quote_date
  FROM workshop_clients c
  INNER JOIN workshop_quotes q ON q.workshop_id = c.workshop_id AND q.client_id = c.id
  WHERE c.workshop_id = p_workshop_id
    AND (q.deleted = false OR q.deleted IS NULL)
  GROUP BY c.id, c.company_name, c.phone
  ORDER BY total_revenue DESC
  LIMIT p_limit;
END;
$$;

GRANT EXECUTE ON FUNCTION ws_get_overdue_auto_tasks(UUID) TO authenticated, anon;
GRANT EXECUTE ON FUNCTION ws_search_duplicate_parts(UUID, TEXT) TO authenticated, anon;
GRANT EXECUTE ON FUNCTION ws_get_top_clients_all_time(UUID, INT) TO authenticated, anon;
