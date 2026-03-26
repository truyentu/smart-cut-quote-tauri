-- =====================================================
-- Migration 007: Create Workshop Tables (11 tables)
-- Matches desktop SQLite schema, adapted for PostgreSQL multi-tenant
-- =====================================================

-- =====================================================
-- Table 1: workshop_settings (key-value store)
-- =====================================================
CREATE TABLE workshop_settings (
  row_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workshop_id UUID NOT NULL REFERENCES workshops(id) ON DELETE CASCADE,
  key TEXT NOT NULL,
  value TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  UNIQUE(workshop_id, key)
);

CREATE INDEX idx_workshop_settings_workshop ON workshop_settings(workshop_id);

CREATE TRIGGER update_workshop_settings_updated_at
  BEFORE UPDATE ON workshop_settings
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at_column();

COMMENT ON TABLE workshop_settings IS 'Key-value settings per workshop (converted from SQLite settings table)';

-- =====================================================
-- Table 2: workshop_company_info
-- =====================================================
CREATE TABLE workshop_company_info (
  row_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workshop_id UUID NOT NULL REFERENCES workshops(id) ON DELETE CASCADE,
  company_name TEXT NOT NULL,
  business_no TEXT,
  address_line1 TEXT,
  address_line2 TEXT,
  city TEXT,
  state TEXT,
  zip TEXT,
  country TEXT,
  phone TEXT,
  email TEXT,
  website TEXT,
  logo_path TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  UNIQUE(workshop_id)
);

CREATE INDEX idx_workshop_company_info_workshop ON workshop_company_info(workshop_id);

CREATE TRIGGER update_workshop_company_info_updated_at
  BEFORE UPDATE ON workshop_company_info
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at_column();

COMMENT ON TABLE workshop_company_info IS 'Company information per workshop (one row per workshop)';

-- =====================================================
-- Table 3: workshop_material_stock
-- =====================================================
CREATE TABLE workshop_material_stock (
  row_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workshop_id UUID NOT NULL REFERENCES workshops(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  grade TEXT NOT NULL,
  thickness REAL NOT NULL,
  sheet_width REAL NOT NULL,
  sheet_max_length REAL NOT NULL,
  price_per_kg REAL NOT NULL,
  density REAL NOT NULL,
  quantity_in_stock INTEGER DEFAULT 0,
  min_quantity INTEGER DEFAULT 0,
  cutting_speed REAL,
  pierce_time REAL,
  pierce_cost REAL,
  cut_price_per_meter REAL DEFAULT 0,
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  UNIQUE(workshop_id, id)
);

CREATE INDEX idx_workshop_material_stock_workshop ON workshop_material_stock(workshop_id);
CREATE INDEX idx_workshop_material_stock_name_grade ON workshop_material_stock(workshop_id, name, grade);
CREATE INDEX idx_workshop_material_stock_thickness ON workshop_material_stock(workshop_id, thickness);

CREATE TRIGGER update_workshop_material_stock_updated_at
  BEFORE UPDATE ON workshop_material_stock
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at_column();

COMMENT ON TABLE workshop_material_stock IS 'Material stock inventory per workshop';

-- =====================================================
-- Table 4: workshop_machines
-- =====================================================
CREATE TABLE workshop_machines (
  row_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workshop_id UUID NOT NULL REFERENCES workshops(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  hourly_rate REAL NOT NULL,
  max_sheet_width REAL,
  max_sheet_length REAL,
  power_kw REAL,
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  UNIQUE(workshop_id, id),
  UNIQUE(workshop_id, name)
);

CREATE INDEX idx_workshop_machines_workshop ON workshop_machines(workshop_id);

CREATE TRIGGER update_workshop_machines_updated_at
  BEFORE UPDATE ON workshop_machines
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at_column();

COMMENT ON TABLE workshop_machines IS 'CNC machines configuration per workshop';

-- =====================================================
-- Table 5: workshop_operations
-- =====================================================
CREATE TABLE workshop_operations (
  row_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workshop_id UUID NOT NULL REFERENCES workshops(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  cost_type TEXT NOT NULL CHECK(cost_type IN ('per_unit','per_area','per_length','per_count','time_based')),
  cost REAL NOT NULL,
  time_minutes REAL,
  description TEXT,
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  UNIQUE(workshop_id, id),
  UNIQUE(workshop_id, name)
);

CREATE INDEX idx_workshop_operations_workshop ON workshop_operations(workshop_id);

CREATE TRIGGER update_workshop_operations_updated_at
  BEFORE UPDATE ON workshop_operations
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at_column();

COMMENT ON TABLE workshop_operations IS 'Post-processing operations per workshop';

-- =====================================================
-- Table 6: workshop_clients
-- =====================================================
CREATE TABLE workshop_clients (
  row_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workshop_id UUID NOT NULL REFERENCES workshops(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  company_name TEXT NOT NULL,
  phone TEXT,
  email TEXT,
  business_no TEXT,
  billing_address_line1 TEXT,
  billing_address_line2 TEXT,
  billing_city TEXT,
  billing_state TEXT,
  billing_zip TEXT,
  billing_country TEXT,
  shipping_address_line1 TEXT,
  shipping_address_line2 TEXT,
  shipping_city TEXT,
  shipping_state TEXT,
  shipping_zip TEXT,
  shipping_country TEXT,
  additional_price_markup REAL DEFAULT 0,
  additional_material_markup REAL DEFAULT 0,
  quote_prefix TEXT DEFAULT 'Q',
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  UNIQUE(workshop_id, id)
);

CREATE INDEX idx_workshop_clients_workshop ON workshop_clients(workshop_id);
CREATE INDEX idx_workshop_clients_company_name ON workshop_clients(workshop_id, company_name);
CREATE INDEX idx_workshop_clients_phone ON workshop_clients(workshop_id, phone);

CREATE TRIGGER update_workshop_clients_updated_at
  BEFORE UPDATE ON workshop_clients
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at_column();

COMMENT ON TABLE workshop_clients IS 'Client/customer records per workshop';

-- =====================================================
-- Table 7: workshop_client_contacts
-- =====================================================
CREATE TABLE workshop_client_contacts (
  row_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workshop_id UUID NOT NULL REFERENCES workshops(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  client_id TEXT NOT NULL,
  name TEXT NOT NULL,
  phone TEXT,
  email TEXT,
  is_primary BOOLEAN DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  UNIQUE(workshop_id, id),
  FOREIGN KEY (workshop_id, client_id) REFERENCES workshop_clients(workshop_id, id) ON DELETE CASCADE
);

CREATE INDEX idx_workshop_client_contacts_workshop ON workshop_client_contacts(workshop_id);
CREATE INDEX idx_workshop_client_contacts_client ON workshop_client_contacts(workshop_id, client_id);

COMMENT ON TABLE workshop_client_contacts IS 'Contact persons for each client';

-- =====================================================
-- Table 8: workshop_quotes
-- =====================================================
CREATE TABLE workshop_quotes (
  row_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workshop_id UUID NOT NULL REFERENCES workshops(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  quote_number TEXT NOT NULL,
  client_id TEXT,
  status TEXT DEFAULT 'draft' CHECK(status IN ('draft','sent','accepted','rejected','expired')),
  validity_days INTEGER DEFAULT 7,
  price_markup REAL DEFAULT 0,
  material_markup REAL DEFAULT 0,
  tax_rate REAL DEFAULT 0,
  discount REAL DEFAULT 0,
  hidden_discount REAL DEFAULT 0,
  subtotal REAL DEFAULT 0,
  total REAL DEFAULT 0,
  notes TEXT,
  reference TEXT,
  data JSONB DEFAULT '{}'::JSONB,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  production_status TEXT,
  production_started_at TIMESTAMPTZ,
  production_completed_at TIMESTAMPTZ,
  deleted BOOLEAN DEFAULT false,
  deleted_at TIMESTAMPTZ,

  UNIQUE(workshop_id, id),
  UNIQUE(workshop_id, quote_number),
  FOREIGN KEY (workshop_id, client_id) REFERENCES workshop_clients(workshop_id, id) ON DELETE SET NULL (client_id)
);

CREATE INDEX idx_workshop_quotes_workshop ON workshop_quotes(workshop_id);
CREATE INDEX idx_workshop_quotes_status ON workshop_quotes(workshop_id, status);
CREATE INDEX idx_workshop_quotes_client ON workshop_quotes(workshop_id, client_id);
CREATE INDEX idx_workshop_quotes_created ON workshop_quotes(workshop_id, created_at DESC);
CREATE INDEX idx_workshop_quotes_not_deleted ON workshop_quotes(workshop_id) WHERE deleted = false;

CREATE TRIGGER update_workshop_quotes_updated_at
  BEFORE UPDATE ON workshop_quotes
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at_column();

COMMENT ON TABLE workshop_quotes IS 'Quotes/estimates per workshop';
COMMENT ON COLUMN workshop_quotes.data IS 'Full quote data as JSONB (parts, nesting results, etc.)';

-- =====================================================
-- Table 9: workshop_quote_counter
-- =====================================================
CREATE TABLE workshop_quote_counter (
  row_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workshop_id UUID NOT NULL REFERENCES workshops(id) ON DELETE CASCADE,
  prefix TEXT NOT NULL,
  last_number INTEGER DEFAULT 0,

  UNIQUE(workshop_id, prefix)
);

CREATE INDEX idx_workshop_quote_counter_workshop ON workshop_quote_counter(workshop_id);

COMMENT ON TABLE workshop_quote_counter IS 'Auto-increment counter for quote numbers per workshop per prefix';

-- =====================================================
-- Table 10: workshop_quote_revisions
-- =====================================================
CREATE TABLE workshop_quote_revisions (
  row_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workshop_id UUID NOT NULL REFERENCES workshops(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  quote_id TEXT NOT NULL,
  revision_number INTEGER NOT NULL,
  data JSONB NOT NULL,
  total REAL NOT NULL,
  change_summary TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  UNIQUE(workshop_id, id),
  FOREIGN KEY (workshop_id, quote_id) REFERENCES workshop_quotes(workshop_id, id)
);

CREATE INDEX idx_workshop_quote_revisions_workshop ON workshop_quote_revisions(workshop_id);
CREATE INDEX idx_workshop_quote_revisions_quote ON workshop_quote_revisions(workshop_id, quote_id);

COMMENT ON TABLE workshop_quote_revisions IS 'Revision history for quotes';

-- =====================================================
-- Table 11: workshop_tasks
-- =====================================================
CREATE TABLE workshop_tasks (
  row_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workshop_id UUID NOT NULL REFERENCES workshops(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  type TEXT NOT NULL CHECK(type IN ('auto','custom')),
  title TEXT NOT NULL,
  description TEXT,
  priority TEXT NOT NULL CHECK(priority IN ('high','medium','low')),
  status TEXT NOT NULL CHECK(status IN ('pending','completed')) DEFAULT 'pending',
  quote_id TEXT,
  quote_name TEXT,
  client_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ,

  UNIQUE(workshop_id, id),
  FOREIGN KEY (workshop_id, quote_id) REFERENCES workshop_quotes(workshop_id, id) ON DELETE CASCADE
);

CREATE INDEX idx_workshop_tasks_workshop ON workshop_tasks(workshop_id);
CREATE INDEX idx_workshop_tasks_status ON workshop_tasks(workshop_id, status);
CREATE INDEX idx_workshop_tasks_quote ON workshop_tasks(workshop_id, quote_id);

COMMENT ON TABLE workshop_tasks IS 'Task management per workshop';
