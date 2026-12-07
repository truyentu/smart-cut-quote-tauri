/**
 * Settings Repository
 * CRUD operations for application settings
 */

import { query, execute } from './connection';
import type {
  Setting,
  AppSettings,
  CompanyInfo,
  BendCompensationMode,
  BendingPricingMode,
  BendingThicknessTier,
  HoleFeeCombinationMode,
  ShopBendDeductionRule,
} from './types';
import type { DiscountTier } from '../services/calculationHelpers';
import { DEFAULT_SHOP_BEND_RULES } from '../services/bendCompensationService';
import {
  DEFAULT_BENDING_MATERIAL_MULTIPLIERS,
  DEFAULT_BENDING_THICKNESS_TIERS,
  VN_2026_CUT_RATES_BY_GROUP,
} from '../services/vnWorkshopPresets';

function parseFiniteFloat(raw: string | undefined, fallback: number): number {
  if (raw === undefined || raw === '') return fallback;
  const n = parseFloat(raw);
  return Number.isFinite(n) ? n : fallback;
}

/**
 * Get a single setting value
 */
export async function getSetting(key: string): Promise<string | null> {
  const results = await query<Setting>(
    'SELECT value FROM settings WHERE key = ?',
    [key]
  );
  return results.length > 0 ? results[0].value : null;
}

/**
 * Set a setting value
 */
export async function setSetting(key: string, value: string): Promise<void> {
  await execute(
    `INSERT OR REPLACE INTO settings (key, value, updated_at)
     VALUES (?, ?, datetime('now'))`,
    [key, value]
  );
}

/**
 * Get all settings as AppSettings object
 */
export async function getAppSettings(): Promise<AppSettings> {
  const results = await query<Setting>('SELECT key, value FROM settings');

  const settingsMap = new Map<string, string>();
  results.forEach(s => settingsMap.set(s.key, s.value));

  const rawSelectionMode = settingsMap.get('material_selection_mode');
  const material_selection_mode: AppSettings['material_selection_mode'] =
    rawSelectionMode === 'full' ||
    rawSelectionMode === 'auto_collapse' ||
    rawSelectionMode === 'fixed_default'
      ? rawSelectionMode
      : 'auto_collapse';

  const rawCutMode = settingsMap.get('cutting_pricing_mode');
  const cutting_pricing_mode: AppSettings['cutting_pricing_mode'] =
    rawCutMode === 'length_x_thickness' ||
    rawCutMode === 'price_per_meter' ||
    rawCutMode === 'hourly_rate'
      ? rawCutMode
      : 'length_x_thickness';

  const DEFAULT_CUT_RATES_BY_GROUP: Record<string, number> = {
    ...VN_2026_CUT_RATES_BY_GROUP,
  };
  let cut_rates_by_material_group: Record<string, number> = { ...DEFAULT_CUT_RATES_BY_GROUP };
  const rawCutRatesJson = settingsMap.get('cut_rates_by_material_group');
  if (rawCutRatesJson) {
    try {
      const parsed = JSON.parse(rawCutRatesJson);
      if (parsed && typeof parsed === 'object') {
        cut_rates_by_material_group = { ...DEFAULT_CUT_RATES_BY_GROUP, ...parsed };
      }
    } catch {
      // Keep defaults
    }
  }

  const rawBendPricingMode = settingsMap.get('bending_pricing_mode');
  const bending_pricing_mode: BendingPricingMode =
    rawBendPricingMode === 'per_stroke_tier' ||
    rawBendPricingMode === 'per_meter_tier' ||
    rawBendPricingMode === 'linear_legacy'
      ? rawBendPricingMode
      : 'per_stroke_tier';

  let bending_thickness_tiers: BendingThicknessTier[] = DEFAULT_BENDING_THICKNESS_TIERS.map((t) => ({ ...t }));
  const rawBendTiersJson = settingsMap.get('bending_thickness_tiers');
  if (rawBendTiersJson) {
    try {
      const parsed = JSON.parse(rawBendTiersJson);
      if (Array.isArray(parsed) && parsed.length > 0) {
        const cleaned = parsed
          .filter(
            (t): t is BendingThicknessTier =>
              Boolean(t) &&
              Number.isFinite(Number(t.maxThicknessMm)) &&
              Number.isFinite(Number(t.ratePerStroke)) &&
              Number.isFinite(Number(t.ratePerMeter))
          )
          .map((t) => ({
            maxThicknessMm: Math.max(0.1, Number(t.maxThicknessMm)),
            ratePerStroke: Math.max(0, Number(t.ratePerStroke)),
            ratePerMeter: Math.max(0, Number(t.ratePerMeter)),
          }))
          .sort((a, b) => a.maxThicknessMm - b.maxThicknessMm);
        if (cleaned.length > 0) {
          bending_thickness_tiers = cleaned;
        }
      }
    } catch {
      // Keep defaults on malformed JSON
    }
  }

  let bending_material_multipliers: Record<string, number> = { ...DEFAULT_BENDING_MATERIAL_MULTIPLIERS };
  const rawBendMatMultJson = settingsMap.get('bending_material_multipliers');
  if (rawBendMatMultJson) {
    try {
      const parsed = JSON.parse(rawBendMatMultJson);
      if (parsed && typeof parsed === 'object') {
        const merged: Record<string, number> = { ...DEFAULT_BENDING_MATERIAL_MULTIPLIERS };
        for (const [k, v] of Object.entries(parsed)) {
          const num = Number(v);
          if (Number.isFinite(num) && num > 0) {
            merged[k] = num;
          }
        }
        bending_material_multipliers = merged;
      }
    } catch {
      // Keep defaults on malformed JSON
    }
  }

  const rawHoleCombo = settingsMap.get('hole_fee_combination_mode');
  const hole_fee_combination_mode: HoleFeeCombinationMode =
    rawHoleCombo === 'max_only' || rawHoleCombo === 'additive'
      ? rawHoleCombo
      : 'max_only';

  const rawBendCompMode = settingsMap.get('bend_compensation_mode');
  const bend_compensation_mode: BendCompensationMode =
    rawBendCompMode === 'shop_bend_deduction' ||
    rawBendCompMode === 'k_factor' ||
    rawBendCompMode === 'din_6935'
      ? rawBendCompMode
      : 'shop_bend_deduction';

  let shop_bend_deduction_rules: ShopBendDeductionRule[] = DEFAULT_SHOP_BEND_RULES.map((r) => ({ ...r }));
  const rawBendRulesJson = settingsMap.get('shop_bend_deduction_rules');
  if (rawBendRulesJson) {
    try {
      const parsed = JSON.parse(rawBendRulesJson);
      if (Array.isArray(parsed) && parsed.length > 0) {
        shop_bend_deduction_rules = parsed.filter(
          (r): r is ShopBendDeductionRule =>
            Boolean(r) &&
            typeof r.materialGroup === 'string' &&
            Number.isFinite(Number(r.thicknessMm)) &&
            Number.isFinite(Number(r.vDieWidthMm)) &&
            Number.isFinite(Number(r.bendDeduction90Mm))
        );
        if (shop_bend_deduction_rules.length === 0) {
          shop_bend_deduction_rules = DEFAULT_SHOP_BEND_RULES.map((r) => ({ ...r }));
        }
      }
    } catch {
      // Keep defaults on malformed JSON
    }
  }

  return {
    default_price_markup: parseFloat(settingsMap.get('default_price_markup') || '45'),
    default_material_markup: parseFloat(settingsMap.get('default_material_markup') || '25'),
    default_tax_rate: parseFloat(settingsMap.get('default_tax_rate') || '10'),
    minimum_order_amount: parseFloat(settingsMap.get('minimum_order_amount') || '0'),
    pricing_strategy: (settingsMap.get('pricing_strategy') || 'hybrid') as AppSettings['pricing_strategy'],
    min_utilization_threshold: parseFloat(settingsMap.get('min_utilization_threshold') || '75'),
    scrap_value_percent: parseFloat(settingsMap.get('scrap_value_percent') || '40'),
    default_validity_days: parseInt(settingsMap.get('default_validity_days') || '7'),
    currency_symbol: settingsMap.get('currency_symbol') || '',
    currency_code: settingsMap.get('currency_code') || 'VND',
    default_hourly_rate: parseFloat(settingsMap.get('default_hourly_rate') || '500000'),
    show_fabrication_in_quote: (settingsMap.get('show_fabrication_in_quote') || 'true') === 'true',
    small_hole_threshold: parseFloat(settingsMap.get('small_hole_threshold') || '30'),
    free_small_holes: parseInt(settingsMap.get('free_small_holes') || '5'),
    small_hole_surcharge: parseFloat(settingsMap.get('small_hole_surcharge') || '2000'),
    cutting_pricing_mode,
    default_cut_rate_per_m_mm: parseFloat(settingsMap.get('default_cut_rate_per_m_mm') || '3000'),
    cut_rates_by_material_group,
    free_pierces: parseInt(settingsMap.get('free_pierces') || '5'),
    default_pierce_cost: parseFloat(settingsMap.get('default_pierce_cost') || '1000'),
    material_selection_mode,
    default_material_group: settingsMap.get('default_material_group') || '',
    default_material_grade: settingsMap.get('default_material_grade') || '',
    default_material_id: settingsMap.get('default_material_id') || '',
    bank_bin: settingsMap.get('bank_bin') || '',
    bank_name: settingsMap.get('bank_name') || '',
    bank_account_no: settingsMap.get('bank_account_no') || '',
    bank_account_name: settingsMap.get('bank_account_name') || '',
    default_deposit_percent: parseFloat(settingsMap.get('default_deposit_percent') || '50'),
    show_vietqr_in_pdf: (settingsMap.get('show_vietqr_in_pdf') || 'true') === 'true',
    last_backup_at: settingsMap.get('last_backup_at') || '',
    bend_compensation_mode,
    default_k_factor: parseFiniteFloat(settingsMap.get('default_k_factor'), 0.38),
    shop_bend_deduction_rules,
    bending_enabled_auto: (settingsMap.get('bending_enabled_auto') ?? 'true') === 'true',
    bending_base_rate_per_stroke: parseFiniteFloat(settingsMap.get('bending_base_rate_per_stroke'), 3000),
    bending_thickness_factor_per_mm: parseFiniteFloat(settingsMap.get('bending_thickness_factor_per_mm'), 0.25),
    bending_long_span_threshold_mm: parseFiniteFloat(settingsMap.get('bending_long_span_threshold_mm'), 1200),
    bending_long_span_multiplier: parseFiniteFloat(settingsMap.get('bending_long_span_multiplier'), 1.5),
    bending_heavy_part_threshold_kg: parseFiniteFloat(settingsMap.get('bending_heavy_part_threshold_kg'), 20),
    bending_heavy_part_multiplier: parseFiniteFloat(settingsMap.get('bending_heavy_part_multiplier'), 1.8),
    bending_min_charge_per_part_type: parseFiniteFloat(settingsMap.get('bending_min_charge_per_part_type'), 0),
    bending_pricing_mode,
    bending_thickness_tiers,
    bending_material_multipliers,
    bending_setup_fee_per_part: parseFiniteFloat(settingsMap.get('bending_setup_fee_per_part'), 0),
    bending_min_charge_per_stroke: parseFiniteFloat(settingsMap.get('bending_min_charge_per_stroke'), 3000),
    hole_fee_combination_mode,
    quote_rounding_step: parseFiniteFloat(settingsMap.get('quote_rounding_step'), 0),
    strict_fixed_material_cad_match: (settingsMap.get('strict_fixed_material_cad_match') ?? 'true') === 'true',
  };
}

/**
 * Update multiple settings at once
 */
export async function updateAppSettings(settings: Partial<AppSettings>): Promise<void> {
  const updates: [string, string][] = [];

  if (settings.default_price_markup !== undefined) {
    updates.push(['default_price_markup', settings.default_price_markup.toString()]);
  }
  if (settings.default_material_markup !== undefined) {
    updates.push(['default_material_markup', settings.default_material_markup.toString()]);
  }
  if (settings.default_tax_rate !== undefined) {
    updates.push(['default_tax_rate', settings.default_tax_rate.toString()]);
  }
  if (settings.minimum_order_amount !== undefined) {
    updates.push(['minimum_order_amount', settings.minimum_order_amount.toString()]);
  }
  if (settings.pricing_strategy !== undefined) {
    updates.push(['pricing_strategy', settings.pricing_strategy]);
  }
  if (settings.min_utilization_threshold !== undefined) {
    updates.push(['min_utilization_threshold', settings.min_utilization_threshold.toString()]);
  }
  if (settings.scrap_value_percent !== undefined) {
    updates.push(['scrap_value_percent', settings.scrap_value_percent.toString()]);
  }
  if (settings.default_validity_days !== undefined) {
    updates.push(['default_validity_days', settings.default_validity_days.toString()]);
  }
  if (settings.currency_symbol !== undefined) {
    updates.push(['currency_symbol', settings.currency_symbol]);
  }
  if (settings.currency_code !== undefined) {
    updates.push(['currency_code', settings.currency_code]);
  }
  if (settings.show_fabrication_in_quote !== undefined) {
    updates.push(['show_fabrication_in_quote', settings.show_fabrication_in_quote.toString()]);
  }
  if (settings.default_hourly_rate !== undefined) {
    updates.push(['default_hourly_rate', settings.default_hourly_rate.toString()]);
  }
  if (settings.small_hole_threshold !== undefined) {
    updates.push(['small_hole_threshold', settings.small_hole_threshold.toString()]);
  }
  if (settings.free_small_holes !== undefined) {
    updates.push(['free_small_holes', settings.free_small_holes.toString()]);
  }
  if (settings.small_hole_surcharge !== undefined) {
    updates.push(['small_hole_surcharge', settings.small_hole_surcharge.toString()]);
  }
  if (settings.cutting_pricing_mode !== undefined) {
    updates.push(['cutting_pricing_mode', settings.cutting_pricing_mode]);
  }
  if (settings.default_cut_rate_per_m_mm !== undefined) {
    updates.push(['default_cut_rate_per_m_mm', settings.default_cut_rate_per_m_mm.toString()]);
  }
  if (settings.cut_rates_by_material_group !== undefined) {
    updates.push(['cut_rates_by_material_group', JSON.stringify(settings.cut_rates_by_material_group)]);
  }
  if (settings.free_pierces !== undefined) {
    updates.push(['free_pierces', settings.free_pierces.toString()]);
  }
  if (settings.default_pierce_cost !== undefined) {
    updates.push(['default_pierce_cost', settings.default_pierce_cost.toString()]);
  }
  if (settings.material_selection_mode !== undefined) {
    updates.push(['material_selection_mode', settings.material_selection_mode]);
  }
  if (settings.default_material_group !== undefined) {
    updates.push(['default_material_group', settings.default_material_group]);
  }
  if (settings.default_material_grade !== undefined) {
    updates.push(['default_material_grade', settings.default_material_grade]);
  }
  if (settings.default_material_id !== undefined) {
    updates.push(['default_material_id', settings.default_material_id]);
  }
  if (settings.bank_bin !== undefined) {
    updates.push(['bank_bin', settings.bank_bin]);
  }
  if (settings.bank_name !== undefined) {
    updates.push(['bank_name', settings.bank_name]);
  }
  if (settings.bank_account_no !== undefined) {
    updates.push(['bank_account_no', settings.bank_account_no]);
  }
  if (settings.bank_account_name !== undefined) {
    updates.push(['bank_account_name', settings.bank_account_name]);
  }
  if (settings.default_deposit_percent !== undefined) {
    updates.push(['default_deposit_percent', settings.default_deposit_percent.toString()]);
  }
  if (settings.show_vietqr_in_pdf !== undefined) {
    updates.push(['show_vietqr_in_pdf', settings.show_vietqr_in_pdf.toString()]);
  }
  if (settings.last_backup_at !== undefined) {
    updates.push(['last_backup_at', settings.last_backup_at]);
  }
  if (settings.bend_compensation_mode !== undefined) {
    updates.push(['bend_compensation_mode', settings.bend_compensation_mode]);
  }
  if (settings.default_k_factor !== undefined) {
    updates.push(['default_k_factor', settings.default_k_factor.toString()]);
  }
  if (settings.shop_bend_deduction_rules !== undefined) {
    updates.push(['shop_bend_deduction_rules', JSON.stringify(settings.shop_bend_deduction_rules)]);
  }
  if (settings.bending_enabled_auto !== undefined) {
    updates.push(['bending_enabled_auto', settings.bending_enabled_auto.toString()]);
  }
  if (settings.bending_base_rate_per_stroke !== undefined) {
    updates.push(['bending_base_rate_per_stroke', settings.bending_base_rate_per_stroke.toString()]);
  }
  if (settings.bending_thickness_factor_per_mm !== undefined) {
    updates.push(['bending_thickness_factor_per_mm', settings.bending_thickness_factor_per_mm.toString()]);
  }
  if (settings.bending_long_span_threshold_mm !== undefined) {
    updates.push(['bending_long_span_threshold_mm', settings.bending_long_span_threshold_mm.toString()]);
  }
  if (settings.bending_long_span_multiplier !== undefined) {
    updates.push(['bending_long_span_multiplier', settings.bending_long_span_multiplier.toString()]);
  }
  if (settings.bending_heavy_part_threshold_kg !== undefined) {
    updates.push(['bending_heavy_part_threshold_kg', settings.bending_heavy_part_threshold_kg.toString()]);
  }
  if (settings.bending_heavy_part_multiplier !== undefined) {
    updates.push(['bending_heavy_part_multiplier', settings.bending_heavy_part_multiplier.toString()]);
  }
  if (settings.bending_min_charge_per_part_type !== undefined) {
    updates.push(['bending_min_charge_per_part_type', settings.bending_min_charge_per_part_type.toString()]);
  }
  if (settings.bending_pricing_mode !== undefined) {
    updates.push(['bending_pricing_mode', settings.bending_pricing_mode]);
  }
  if (settings.bending_thickness_tiers !== undefined) {
    updates.push(['bending_thickness_tiers', JSON.stringify(settings.bending_thickness_tiers)]);
  }
  if (settings.bending_material_multipliers !== undefined) {
    updates.push(['bending_material_multipliers', JSON.stringify(settings.bending_material_multipliers)]);
  }
  if (settings.bending_setup_fee_per_part !== undefined) {
    updates.push(['bending_setup_fee_per_part', settings.bending_setup_fee_per_part.toString()]);
  }
  if (settings.bending_min_charge_per_stroke !== undefined) {
    updates.push(['bending_min_charge_per_stroke', settings.bending_min_charge_per_stroke.toString()]);
  }
  if (settings.hole_fee_combination_mode !== undefined) {
    updates.push(['hole_fee_combination_mode', settings.hole_fee_combination_mode]);
  }
  if (settings.quote_rounding_step !== undefined) {
    updates.push(['quote_rounding_step', settings.quote_rounding_step.toString()]);
  }
  if (settings.strict_fixed_material_cad_match !== undefined) {
    updates.push(['strict_fixed_material_cad_match', settings.strict_fixed_material_cad_match.toString()]);
  }

  for (const [key, value] of updates) {
    await setSetting(key, value);
  }
}

/**
 * Get company information
 */
export async function getCompanyInfo(): Promise<CompanyInfo | null> {
  const results = await query<CompanyInfo>('SELECT * FROM company_info LIMIT 1');
  return results.length > 0 ? results[0] : null;
}

/**
 * Update company information
 */
export async function updateCompanyInfo(info: Partial<CompanyInfo>): Promise<void> {
  const existing = await getCompanyInfo();

  if (existing && existing.id) {
    await execute(
      `UPDATE company_info SET
        company_name = ?, business_no = ?, address_line1 = ?, address_line2 = ?,
        city = ?, state = ?, zip = ?, country = ?, phone = ?, email = ?, website = ?,
        logo_path = ?, updated_at = datetime('now')
      WHERE id = ?`,
      [
        info.company_name ?? existing.company_name,
        info.business_no ?? existing.business_no,
        info.address_line1 ?? existing.address_line1,
        info.address_line2 ?? existing.address_line2,
        info.city ?? existing.city,
        info.state ?? existing.state,
        info.zip ?? existing.zip,
        info.country ?? existing.country,
        info.phone ?? existing.phone,
        info.email ?? existing.email,
        info.website ?? existing.website,
        info.logo_path ?? existing.logo_path,
        existing.id,
      ]
    );
  } else {
    await execute(
      `INSERT INTO company_info (
        company_name, business_no, address_line1, address_line2,
        city, state, zip, country, phone, email, website, logo_path
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        info.company_name ?? '',
        info.business_no ?? '',
        info.address_line1 ?? '',
        info.address_line2 ?? '',
        info.city ?? '',
        info.state ?? '',
        info.zip ?? '',
        info.country ?? '',
        info.phone ?? '',
        info.email ?? '',
        info.website ?? '',
        info.logo_path ?? '',
      ]
    );
  }
}

/**
 * Nesting Settings Interface
 */
export interface NestingSettings {
  stripHeight: number;
  partSpacing: number;
  timeLimit: number;
}

/**
 * Get nesting settings from database
 */
export async function getNestingSettings(): Promise<NestingSettings> {
  const [stripHeight, partSpacing, timeLimit] = await Promise.all([
    getSetting('nesting_strip_height'),
    getSetting('nesting_part_spacing'),
    getSetting('nesting_time_limit'),
  ]);

  return {
    stripHeight: stripHeight ? parseFloat(stripHeight) : 6000,
    partSpacing: partSpacing ? parseFloat(partSpacing) : 5,
    timeLimit: timeLimit ? parseFloat(timeLimit) : 60,
  };
}

/**
 * Save nesting settings to database
 */
export async function saveNestingSettings(settings: NestingSettings): Promise<void> {
  await Promise.all([
    setSetting('nesting_strip_height', settings.stripHeight.toString()),
    setSetting('nesting_part_spacing', settings.partSpacing.toString()),
    setSetting('nesting_time_limit', settings.timeLimit.toString()),
  ]);
}

// =====================================================
// Volume Discount Tiers
// =====================================================

/**
 * Get volume discount tiers from settings
 */
export async function getVolumeDiscountTiers(): Promise<DiscountTier[]> {
  const json = await getSetting('volume_discount_tiers');
  if (!json) return [];
  try {
    return JSON.parse(json) as DiscountTier[];
  } catch {
    return [];
  }
}

/**
 * Save volume discount tiers to settings
 */
export async function saveVolumeDiscountTiers(tiers: DiscountTier[]): Promise<void> {
  await setSetting('volume_discount_tiers', JSON.stringify(tiers));
}

export default {
  getSetting,
  setSetting,
  getAppSettings,
  updateAppSettings,
  getCompanyInfo,
  updateCompanyInfo,
  getNestingSettings,
  saveNestingSettings,
  getVolumeDiscountTiers,
  saveVolumeDiscountTiers,
};
