-- Migration: Populate auto tasks for existing 'sent' quotes
-- Purpose: Create auto-tasks for all quotes that are already in 'sent' status
-- Created: 2025-01-23

-- Create auto tasks for all existing quotes with status = 'sent'
INSERT INTO tasks (id, type, title, priority, status, quote_id, quote_name, client_name, created_at)
SELECT
  'task_' || q.id || '_auto' as id,
  'auto' as type,
  'Liên hệ với ' || COALESCE(c.company_name, 'Client') || ' để xác nhận đơn hàng ' || q.quote_number as title,
  'high' as priority,
  'pending' as status,
  q.id as quote_id,
  q.quote_number as quote_name,
  c.company_name as client_name,
  datetime('now') as created_at
FROM quotes q
LEFT JOIN clients c ON q.client_id = c.id
WHERE q.status = 'sent'
  AND NOT EXISTS (
    SELECT 1 FROM tasks t
    WHERE t.quote_id = q.id AND t.type = 'auto'
  );
