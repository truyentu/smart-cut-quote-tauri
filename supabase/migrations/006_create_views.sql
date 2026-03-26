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
