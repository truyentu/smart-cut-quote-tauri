-- Migration 010 (file 015): Workshop Mini-ERP v1 (P&L, Break-Even Overhead, Receivables & Shop Stages)
-- Non-destructively extends `quotes` with lean workshop operations/finance fields
-- and adds `workshop_monthly_expenses` for 10-second monthly fixed-cost tracking.

ALTER TABLE quotes ADD COLUMN shop_stage TEXT;
ALTER TABLE quotes ADD COLUMN delivery_due_date TEXT;
ALTER TABLE quotes ADD COLUMN paid_amount REAL NOT NULL DEFAULT 0;
ALTER TABLE quotes ADD COLUMN payment_method TEXT;
ALTER TABLE quotes ADD COLUMN payment_note TEXT;
ALTER TABLE quotes ADD COLUMN payment_due_date TEXT;
ALTER TABLE quotes ADD COLUMN extra_cost REAL NOT NULL DEFAULT 0;
ALTER TABLE quotes ADD COLUMN extra_cost_note TEXT;

-- Backfill shop_stage from existing production_status and accepted quotes
UPDATE quotes
SET shop_stage = CASE
  WHEN production_status = 'completed' THEN 'delivered'
  WHEN production_status = 'in_production' THEN 'laser_cut'
  WHEN status = 'accepted' THEN 'waiting_cut'
  ELSE NULL
END
WHERE shop_stage IS NULL;

-- Monthly fixed operating overhead table (1 row per YYYY-MM)
CREATE TABLE IF NOT EXISTS workshop_monthly_expenses (
  month_key TEXT PRIMARY KEY,
  rent_cost REAL NOT NULL DEFAULT 0,
  payroll_cost REAL NOT NULL DEFAULT 0,
  electricity_cost REAL NOT NULL DEFAULT 0,
  gas_cost REAL NOT NULL DEFAULT 0,
  consumables_cost REAL NOT NULL DEFAULT 0,
  machine_loan_cost REAL NOT NULL DEFAULT 0,
  notes TEXT,
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_quotes_shop_stage_v10 ON quotes(shop_stage);
CREATE INDEX IF NOT EXISTS idx_quotes_delivery_due_v10 ON quotes(delivery_due_date);
