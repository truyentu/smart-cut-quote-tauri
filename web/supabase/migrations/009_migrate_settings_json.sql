-- =====================================================
-- Migration 009: Migrate workshops.settings JSON to new tables
-- Reads existing workshops.settings JSONB and populates
-- the new normalized tables
-- =====================================================

-- Function: Migrate settings JSON for a single workshop
CREATE OR REPLACE FUNCTION migrate_workshop_settings_json(p_workshop_id UUID)
RETURNS VOID AS $$
DECLARE
  v_settings JSONB;
  v_material JSONB;
  v_machine JSONB;
  v_operation JSONB;
  v_company JSONB;
  v_pricing JSONB;
  v_nesting JSONB;
BEGIN
  -- Get the settings JSON for this workshop
  SELECT settings INTO v_settings
  FROM workshops
  WHERE id = p_workshop_id;

  IF v_settings IS NULL OR v_settings = '{}'::JSONB THEN
    RETURN;
  END IF;

  -- ===== Migrate materials =====
  IF v_settings ? 'materials' AND jsonb_typeof(v_settings->'materials') = 'array' THEN
    FOR v_material IN SELECT * FROM jsonb_array_elements(v_settings->'materials')
    LOOP
      INSERT INTO workshop_material_stock (
        workshop_id, id, name, grade, thickness,
        sheet_width, sheet_max_length, price_per_kg, density,
        quantity_in_stock, min_quantity, cutting_speed, pierce_time,
        pierce_cost, cut_price_per_meter, is_active
      ) VALUES (
        p_workshop_id,
        COALESCE(v_material->>'id', v_material->>'name' || '_' || v_material->>'thickness'),
        COALESCE(v_material->>'name', 'Unknown'),
        COALESCE(v_material->>'grade', ''),
        COALESCE((v_material->>'thickness')::REAL, 0),
        COALESCE((v_material->>'sheetWidth')::REAL, (v_material->>'sheet_width')::REAL, 0),
        COALESCE((v_material->>'sheetMaxLength')::REAL, (v_material->>'sheet_max_length')::REAL, 0),
        COALESCE((v_material->>'pricePerKg')::REAL, (v_material->>'price_per_kg')::REAL, 0),
        COALESCE((v_material->>'density')::REAL, 0),
        COALESCE((v_material->>'quantityInStock')::INTEGER, (v_material->>'quantity_in_stock')::INTEGER, 0),
        COALESCE((v_material->>'minQuantity')::INTEGER, (v_material->>'min_quantity')::INTEGER, 0),
        (v_material->>'cuttingSpeed')::REAL,
        (v_material->>'pierceTime')::REAL,
        (v_material->>'pierceCost')::REAL,
        COALESCE((v_material->>'cutPricePerMeter')::REAL, (v_material->>'cut_price_per_meter')::REAL, 0),
        COALESCE((v_material->>'isActive')::BOOLEAN, (v_material->>'is_active')::BOOLEAN, true)
      )
      ON CONFLICT (workshop_id, id) DO NOTHING;
    END LOOP;
  END IF;

  -- ===== Migrate machines =====
  IF v_settings ? 'machines' AND jsonb_typeof(v_settings->'machines') = 'array' THEN
    FOR v_machine IN SELECT * FROM jsonb_array_elements(v_settings->'machines')
    LOOP
      INSERT INTO workshop_machines (
        workshop_id, id, name, hourly_rate,
        max_sheet_width, max_sheet_length, power_kw, is_active
      ) VALUES (
        p_workshop_id,
        COALESCE(v_machine->>'id', v_machine->>'name'),
        COALESCE(v_machine->>'name', 'Unknown'),
        COALESCE((v_machine->>'hourlyRate')::REAL, (v_machine->>'hourly_rate')::REAL, 0),
        (v_machine->>'maxSheetWidth')::REAL,
        (v_machine->>'maxSheetLength')::REAL,
        (v_machine->>'powerKw')::REAL,
        COALESCE((v_machine->>'isActive')::BOOLEAN, (v_machine->>'is_active')::BOOLEAN, true)
      )
      ON CONFLICT (workshop_id, id) DO NOTHING;
    END LOOP;
  END IF;

  -- ===== Migrate operations =====
  IF v_settings ? 'operations' AND jsonb_typeof(v_settings->'operations') = 'array' THEN
    FOR v_operation IN SELECT * FROM jsonb_array_elements(v_settings->'operations')
    LOOP
      INSERT INTO workshop_operations (
        workshop_id, id, name, cost_type, cost,
        time_minutes, description, is_active
      ) VALUES (
        p_workshop_id,
        COALESCE(v_operation->>'id', v_operation->>'name'),
        COALESCE(v_operation->>'name', 'Unknown'),
        COALESCE(v_operation->>'costType', v_operation->>'cost_type', 'per_unit'),
        COALESCE((v_operation->>'cost')::REAL, 0),
        (v_operation->>'timeMinutes')::REAL,
        v_operation->>'description',
        COALESCE((v_operation->>'isActive')::BOOLEAN, (v_operation->>'is_active')::BOOLEAN, true)
      )
      ON CONFLICT (workshop_id, id) DO NOTHING;
    END LOOP;
  END IF;

  -- ===== Migrate company info =====
  v_company := v_settings->'companyInfo';
  IF v_company IS NOT NULL AND v_company != 'null'::JSONB THEN
    INSERT INTO workshop_company_info (
      workshop_id, company_name, business_no,
      address_line1, address_line2, city, state, zip, country,
      phone, email, website, logo_path
    ) VALUES (
      p_workshop_id,
      COALESCE(v_company->>'companyName', v_company->>'company_name', ''),
      v_company->>'businessNo',
      v_company->>'addressLine1',
      v_company->>'addressLine2',
      v_company->>'city',
      v_company->>'state',
      v_company->>'zip',
      v_company->>'country',
      v_company->>'phone',
      v_company->>'email',
      v_company->>'website',
      v_company->>'logoPath'
    )
    ON CONFLICT (workshop_id) DO NOTHING;
  END IF;

  -- ===== Migrate pricing defaults to workshop_settings =====
  v_pricing := v_settings->'pricingDefaults';
  IF v_pricing IS NOT NULL AND v_pricing != 'null'::JSONB THEN
    INSERT INTO workshop_settings (workshop_id, key, value)
    VALUES (p_workshop_id, 'pricing.priceMarkup', COALESCE(v_pricing->>'priceMarkup', '0'))
    ON CONFLICT (workshop_id, key) DO NOTHING;

    INSERT INTO workshop_settings (workshop_id, key, value)
    VALUES (p_workshop_id, 'pricing.materialMarkup', COALESCE(v_pricing->>'materialMarkup', '0'))
    ON CONFLICT (workshop_id, key) DO NOTHING;

    INSERT INTO workshop_settings (workshop_id, key, value)
    VALUES (p_workshop_id, 'pricing.taxRate', COALESCE(v_pricing->>'taxRate', '0'))
    ON CONFLICT (workshop_id, key) DO NOTHING;

    INSERT INTO workshop_settings (workshop_id, key, value)
    VALUES (p_workshop_id, 'pricing.validityDays', COALESCE(v_pricing->>'validityDays', '7'))
    ON CONFLICT (workshop_id, key) DO NOTHING;
  END IF;

  -- ===== Migrate nesting settings to workshop_settings =====
  v_nesting := v_settings->'nestingSettings';
  IF v_nesting IS NOT NULL AND v_nesting != 'null'::JSONB THEN
    INSERT INTO workshop_settings (workshop_id, key, value)
    VALUES (p_workshop_id, 'nesting.stripHeight', COALESCE(v_nesting->>'stripHeight', '6000'))
    ON CONFLICT (workshop_id, key) DO NOTHING;

    INSERT INTO workshop_settings (workshop_id, key, value)
    VALUES (p_workshop_id, 'nesting.partSpacing', COALESCE(v_nesting->>'partSpacing', '5'))
    ON CONFLICT (workshop_id, key) DO NOTHING;

    INSERT INTO workshop_settings (workshop_id, key, value)
    VALUES (p_workshop_id, 'nesting.timeLimit', COALESCE(v_nesting->>'timeLimit', '60'))
    ON CONFLICT (workshop_id, key) DO NOTHING;
  END IF;

END;
$$ LANGUAGE plpgsql;

COMMENT ON FUNCTION migrate_workshop_settings_json(UUID) IS 'Migrate workshops.settings JSON into normalized workshop_* tables';

-- ===== Execute migration for all existing workshops =====
DO $$
DECLARE
  v_workshop_id UUID;
BEGIN
  FOR v_workshop_id IN SELECT id FROM workshops
  LOOP
    PERFORM migrate_workshop_settings_json(v_workshop_id);
  END LOOP;
END;
$$;
