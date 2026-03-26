-- =====================================================
-- Migration 008: RLS Policies for Workshop Tables
-- Placeholder policies — will be replaced with proper
-- auth-based policies when auth system is implemented
-- =====================================================

-- Table 1: workshop_settings
ALTER TABLE workshop_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "allow_all_workshop_settings" ON workshop_settings
  FOR ALL USING (true) WITH CHECK (true);

-- Table 2: workshop_company_info
ALTER TABLE workshop_company_info ENABLE ROW LEVEL SECURITY;
CREATE POLICY "allow_all_workshop_company_info" ON workshop_company_info
  FOR ALL USING (true) WITH CHECK (true);

-- Table 3: workshop_material_stock
ALTER TABLE workshop_material_stock ENABLE ROW LEVEL SECURITY;
CREATE POLICY "allow_all_workshop_material_stock" ON workshop_material_stock
  FOR ALL USING (true) WITH CHECK (true);

-- Table 4: workshop_machines
ALTER TABLE workshop_machines ENABLE ROW LEVEL SECURITY;
CREATE POLICY "allow_all_workshop_machines" ON workshop_machines
  FOR ALL USING (true) WITH CHECK (true);

-- Table 5: workshop_operations
ALTER TABLE workshop_operations ENABLE ROW LEVEL SECURITY;
CREATE POLICY "allow_all_workshop_operations" ON workshop_operations
  FOR ALL USING (true) WITH CHECK (true);

-- Table 6: workshop_clients
ALTER TABLE workshop_clients ENABLE ROW LEVEL SECURITY;
CREATE POLICY "allow_all_workshop_clients" ON workshop_clients
  FOR ALL USING (true) WITH CHECK (true);

-- Table 7: workshop_client_contacts
ALTER TABLE workshop_client_contacts ENABLE ROW LEVEL SECURITY;
CREATE POLICY "allow_all_workshop_client_contacts" ON workshop_client_contacts
  FOR ALL USING (true) WITH CHECK (true);

-- Table 8: workshop_quotes
ALTER TABLE workshop_quotes ENABLE ROW LEVEL SECURITY;
CREATE POLICY "allow_all_workshop_quotes" ON workshop_quotes
  FOR ALL USING (true) WITH CHECK (true);

-- Table 9: workshop_quote_counter
ALTER TABLE workshop_quote_counter ENABLE ROW LEVEL SECURITY;
CREATE POLICY "allow_all_workshop_quote_counter" ON workshop_quote_counter
  FOR ALL USING (true) WITH CHECK (true);

-- Table 10: workshop_quote_revisions
ALTER TABLE workshop_quote_revisions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "allow_all_workshop_quote_revisions" ON workshop_quote_revisions
  FOR ALL USING (true) WITH CHECK (true);

-- Table 11: workshop_tasks
ALTER TABLE workshop_tasks ENABLE ROW LEVEL SECURITY;
CREATE POLICY "allow_all_workshop_tasks" ON workshop_tasks
  FOR ALL USING (true) WITH CHECK (true);
