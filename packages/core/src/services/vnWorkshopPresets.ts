/**
 * Vietnam Sheet Metal Workshop Market Defaults & Presets (2025–2026)
 *
 * Grounded in current VN Fiber Laser (3kW–6kW) & CNC Press Brake market rates:
 * - Sheet metal stock prices in VND/kg (SS400/A36, SGCC Galvanized, SUS304, Aluminum 5052)
 * - Laser cutting rates in VND/meter & pierce costs per thickness
 * - CNC bending thickness tiers (per-stroke & per-meter) + material multipliers
 * - Secondary workshop operations in VND (no legacy $2.50 Bending)
 * - Synchronized currency presets (VND / USD / AUD)
 */

import type {
  AppSettings,
  BendingThicknessTier,
  MaterialStockInput,
  OperationInput,
} from '../database/types';

export interface CurrencyPreset {
  code: 'VND' | 'USD' | 'AUD';
  symbol: string;
  labelVi: string;
  labelEn: string;
  suggestedMinOrder: number;
  suggestedRoundingStep: number;
}

export const CURRENCY_PRESETS: ReadonlyArray<CurrencyPreset> = [
  {
    code: 'VND',
    symbol: 'VNĐ',
    labelVi: 'VND — Việt Nam Đồng (VNĐ)',
    labelEn: 'VND — Vietnamese Dong (VNĐ)',
    suggestedMinOrder: 200000,
    suggestedRoundingStep: 1000,
  },
  {
    code: 'USD',
    symbol: '$',
    labelVi: 'USD — Đô la Mỹ ($)',
    labelEn: 'USD — US Dollar ($)',
    suggestedMinOrder: 50,
    suggestedRoundingStep: 1,
  },
  {
    code: 'AUD',
    symbol: 'A$',
    labelVi: 'AUD — Đô la Úc (A$)',
    labelEn: 'AUD — Australian Dollar (A$)',
    suggestedMinOrder: 50,
    suggestedRoundingStep: 1,
  },
];

export const DEFAULT_BENDING_THICKNESS_TIERS: ReadonlyArray<BendingThicknessTier> = [
  { maxThicknessMm: 2.0, ratePerStroke: 3000, ratePerMeter: 10000 },
  { maxThicknessMm: 3.0, ratePerStroke: 4500, ratePerMeter: 14000 },
  { maxThicknessMm: 5.0, ratePerStroke: 7500, ratePerMeter: 20000 },
  { maxThicknessMm: 8.0, ratePerStroke: 13000, ratePerMeter: 28000 },
  { maxThicknessMm: 999, ratePerStroke: 20000, ratePerMeter: 38000 },
];

export const DEFAULT_BENDING_MATERIAL_MULTIPLIERS: Readonly<Record<string, number>> = {
  'Mild Steel': 1.0,
  'Galvanized Steel': 1.0,
  'Stainless Steel': 1.4,
  'Aluminum': 1.15,
  'Copper': 1.2,
};

export const VN_2026_CUT_RATES_BY_GROUP: Readonly<Record<string, number>> = {
  'Mild Steel': 3000,
  'Galvanized Steel': 3200,
  'Stainless Steel': 6500,
  'Aluminum': 7500,
  'Copper': 8500,
};

/**
 * Realistic Vietnam 2025–2026 workshop material stock seed rows (VND).
 * Covers the most common thicknesses for Mild Steel, Galvanized Steel, SUS304, and Aluminum 5052.
 */
export const VN_2026_MATERIAL_STOCK_PRESET: ReadonlyArray<
  MaterialStockInput & { id: string }
> = [
  // Mild Steel (SS400 / A36) — 16,000 VND/kg, 1500x6000mm
  { id: 'ms_1.0', name: 'Mild Steel', grade: 'SS400', thickness: 1.0, sheet_width: 1250, sheet_max_length: 2500, price_per_kg: 17000, density: 7850, cutting_speed: 8000, pierce_time: 0.25, pierce_cost: 200, cut_price_per_meter: 4000, quantity_in_stock: 50, min_quantity: 10 },
  { id: 'ms_1.6', name: 'Mild Steel', grade: 'A36', thickness: 1.6, sheet_width: 1500, sheet_max_length: 6000, price_per_kg: 16500, density: 7850, cutting_speed: 5500, pierce_time: 0.35, pierce_cost: 250, cut_price_per_meter: 5000, quantity_in_stock: 120, min_quantity: 20 },
  { id: 'ms_2.0', name: 'Mild Steel', grade: 'A36', thickness: 2.0, sheet_width: 1500, sheet_max_length: 6000, price_per_kg: 16000, density: 7850, cutting_speed: 4500, pierce_time: 0.4, pierce_cost: 300, cut_price_per_meter: 6000, quantity_in_stock: 100, min_quantity: 20 },
  { id: 'ms_3.0', name: 'Mild Steel', grade: 'A36', thickness: 3.0, sheet_width: 1500, sheet_max_length: 6000, price_per_kg: 16000, density: 7850, cutting_speed: 3200, pierce_time: 0.5, pierce_cost: 400, cut_price_per_meter: 9000, quantity_in_stock: 80, min_quantity: 15 },
  { id: 'ms_4.0', name: 'Mild Steel', grade: 'A36', thickness: 4.0, sheet_width: 1500, sheet_max_length: 6000, price_per_kg: 16000, density: 7850, cutting_speed: 2500, pierce_time: 0.65, pierce_cost: 500, cut_price_per_meter: 12000, quantity_in_stock: 60, min_quantity: 10 },
  { id: 'ms_5.0', name: 'Mild Steel', grade: 'A36', thickness: 5.0, sheet_width: 1500, sheet_max_length: 6000, price_per_kg: 16000, density: 7850, cutting_speed: 2000, pierce_time: 0.8, pierce_cost: 600, cut_price_per_meter: 15000, quantity_in_stock: 50, min_quantity: 10 },
  { id: 'ms_6.0', name: 'Mild Steel', grade: 'A36', thickness: 6.0, sheet_width: 1500, sheet_max_length: 6000, price_per_kg: 16000, density: 7850, cutting_speed: 1700, pierce_time: 1.0, pierce_cost: 700, cut_price_per_meter: 18000, quantity_in_stock: 40, min_quantity: 10 },
  { id: 'ms_8.0', name: 'Mild Steel', grade: 'A36', thickness: 8.0, sheet_width: 1500, sheet_max_length: 6000, price_per_kg: 16000, density: 7850, cutting_speed: 1300, pierce_time: 1.3, pierce_cost: 900, cut_price_per_meter: 25000, quantity_in_stock: 30, min_quantity: 5 },
  { id: 'ms_10.0', name: 'Mild Steel', grade: 'A36', thickness: 10.0, sheet_width: 1500, sheet_max_length: 6000, price_per_kg: 16000, density: 7850, cutting_speed: 1000, pierce_time: 1.6, pierce_cost: 1200, cut_price_per_meter: 32000, quantity_in_stock: 20, min_quantity: 5 },
  { id: 'ms_12.0', name: 'Mild Steel', grade: 'A36', thickness: 12.0, sheet_width: 1500, sheet_max_length: 6000, price_per_kg: 16000, density: 7850, cutting_speed: 800, pierce_time: 2.0, pierce_cost: 1500, cut_price_per_meter: 45000, quantity_in_stock: 15, min_quantity: 5 },

  // Galvanized Steel (SGCC / GI) — 22,500 VND/kg, 1200x2400mm
  { id: 'gi_1.0', name: 'Galvanized Steel', grade: 'SGCC', thickness: 1.0, sheet_width: 1200, sheet_max_length: 2400, price_per_kg: 22500, density: 7850, cutting_speed: 7000, pierce_time: 0.25, pierce_cost: 200, cut_price_per_meter: 4500, quantity_in_stock: 50, min_quantity: 10 },
  { id: 'gi_1.5', name: 'Galvanized Steel', grade: 'SGCC', thickness: 1.5, sheet_width: 1200, sheet_max_length: 2400, price_per_kg: 22500, density: 7850, cutting_speed: 5500, pierce_time: 0.35, pierce_cost: 250, cut_price_per_meter: 5500, quantity_in_stock: 50, min_quantity: 10 },
  { id: 'gi_2.0', name: 'Galvanized Steel', grade: 'SGCC', thickness: 2.0, sheet_width: 1200, sheet_max_length: 2400, price_per_kg: 22500, density: 7850, cutting_speed: 4200, pierce_time: 0.4, pierce_cost: 300, cut_price_per_meter: 6500, quantity_in_stock: 40, min_quantity: 10 },

  // Stainless Steel 304 (SUS304, N2 cutting) — 68k (<=2mm) / 62k (>=3mm), 1220x2440mm
  { id: 'ss304_0.9', name: 'Stainless Steel', grade: '304', thickness: 0.9, sheet_width: 1220, sheet_max_length: 2440, price_per_kg: 72000, density: 7930, cutting_speed: 7500, pierce_time: 0.3, pierce_cost: 300, cut_price_per_meter: 6500, quantity_in_stock: 100, min_quantity: 10 },
  { id: 'ss304_1.2', name: 'Stainless Steel', grade: '304', thickness: 1.2, sheet_width: 1220, sheet_max_length: 2440, price_per_kg: 70000, density: 7930, cutting_speed: 6000, pierce_time: 0.35, pierce_cost: 400, cut_price_per_meter: 8500, quantity_in_stock: 80, min_quantity: 10 },
  { id: 'ss304_1.5', name: 'Stainless Steel', grade: '304', thickness: 1.5, sheet_width: 1220, sheet_max_length: 2440, price_per_kg: 68000, density: 7930, cutting_speed: 5000, pierce_time: 0.45, pierce_cost: 500, cut_price_per_meter: 10500, quantity_in_stock: 60, min_quantity: 10 },
  { id: 'ss304_2.0', name: 'Stainless Steel', grade: '304', thickness: 2.0, sheet_width: 1220, sheet_max_length: 2440, price_per_kg: 68000, density: 7930, cutting_speed: 3800, pierce_time: 0.55, pierce_cost: 600, cut_price_per_meter: 14000, quantity_in_stock: 50, min_quantity: 10 },
  { id: 'ss304_3.0', name: 'Stainless Steel', grade: '304', thickness: 3.0, sheet_width: 1220, sheet_max_length: 2440, price_per_kg: 64000, density: 7930, cutting_speed: 2400, pierce_time: 0.75, pierce_cost: 900, cut_price_per_meter: 22000, quantity_in_stock: 40, min_quantity: 10 },
  { id: 'ss304_4.0', name: 'Stainless Steel', grade: '304', thickness: 4.0, sheet_width: 1220, sheet_max_length: 2440, price_per_kg: 62000, density: 7930, cutting_speed: 1700, pierce_time: 1.0, pierce_cost: 1200, cut_price_per_meter: 30000, quantity_in_stock: 30, min_quantity: 5 },
  { id: 'ss304_5.0', name: 'Stainless Steel', grade: '304', thickness: 5.0, sheet_width: 1220, sheet_max_length: 2440, price_per_kg: 62000, density: 7930, cutting_speed: 1200, pierce_time: 1.3, pierce_cost: 1500, cut_price_per_meter: 42000, quantity_in_stock: 20, min_quantity: 5 },
  { id: 'ss304_6.0', name: 'Stainless Steel', grade: '304', thickness: 6.0, sheet_width: 1220, sheet_max_length: 2440, price_per_kg: 62000, density: 7930, cutting_speed: 900, pierce_time: 1.6, pierce_cost: 1800, cut_price_per_meter: 55000, quantity_in_stock: 15, min_quantity: 5 },

  // Aluminum 5052 (H32, N2 cutting) — 88,000 VND/kg, 1220x2440mm
  { id: 'al_1.0', name: 'Aluminum', grade: '5052', thickness: 1.0, sheet_width: 1220, sheet_max_length: 2440, price_per_kg: 88000, density: 2700, cutting_speed: 5500, pierce_time: 0.3, pierce_cost: 400, cut_price_per_meter: 9000, quantity_in_stock: 50, min_quantity: 10 },
  { id: 'al_1.5', name: 'Aluminum', grade: '5052', thickness: 1.5, sheet_width: 1220, sheet_max_length: 2440, price_per_kg: 88000, density: 2700, cutting_speed: 4500, pierce_time: 0.35, pierce_cost: 500, cut_price_per_meter: 12000, quantity_in_stock: 40, min_quantity: 10 },
  { id: 'al_2.0', name: 'Aluminum', grade: '5052', thickness: 2.0, sheet_width: 1220, sheet_max_length: 2440, price_per_kg: 88000, density: 2700, cutting_speed: 3500, pierce_time: 0.45, pierce_cost: 600, cut_price_per_meter: 16000, quantity_in_stock: 40, min_quantity: 10 },
  { id: 'al_3.0', name: 'Aluminum', grade: '5052', thickness: 3.0, sheet_width: 1220, sheet_max_length: 2440, price_per_kg: 88000, density: 2700, cutting_speed: 2200, pierce_time: 0.65, pierce_cost: 900, cut_price_per_meter: 24000, quantity_in_stock: 30, min_quantity: 5 },
  { id: 'al_4.0', name: 'Aluminum', grade: '5052', thickness: 4.0, sheet_width: 1220, sheet_max_length: 2440, price_per_kg: 88000, density: 2700, cutting_speed: 1500, pierce_time: 0.9, pierce_cost: 1200, cut_price_per_meter: 35000, quantity_in_stock: 20, min_quantity: 5 },
  { id: 'al_5.0', name: 'Aluminum', grade: '5052', thickness: 5.0, sheet_width: 1220, sheet_max_length: 2440, price_per_kg: 88000, density: 2700, cutting_speed: 1100, pierce_time: 1.2, pierce_cost: 1500, cut_price_per_meter: 45000, quantity_in_stock: 15, min_quantity: 5 },
];

export const VN_2026_OPERATIONS_PRESET: ReadonlyArray<OperationInput & { id: string }> = [
  { id: 'op_tapping', name: 'Taro ren (M4–M10)', cost_type: 'per_count', cost: 3000, description: 'Taro ren thủ công hoặc máy taro cần theo số lỗ' },
  { id: 'op_welding_tig', name: 'Hàn kín góc (TIG / MIG)', cost_type: 'per_unit', cost: 15000, description: 'Hàn đính & mài phẳng mối hàn góc hộp' },
  { id: 'op_deburring_vn', name: 'Mài ba via & làm sạch cạnh', cost_type: 'per_unit', cost: 5000, description: 'Đánh cạnh sắc, ba via sau cắt laser' },
  { id: 'op_powder_coat', name: 'Sơn tĩnh điện', cost_type: 'per_area', cost: 140000, description: 'Sơn tĩnh điện 2 mặt tiêu chuẩn ngoài trời (/m²)' },
];

/**
 * Full Vietnam 2026 Workshop Pricing Preset (applied on 1-click button in PricingTab).
 * Uses direct selling rates (default_price_markup = 0%) so prices are transparent and never silently inflated.
 */
export function buildVn2026PricingPreset(): Partial<AppSettings> {
  return {
    currency_code: 'VND',
    currency_symbol: 'VNĐ',
    cutting_pricing_mode: 'length_x_thickness',
    default_cut_rate_per_m_mm: 3000,
    cut_rates_by_material_group: { ...VN_2026_CUT_RATES_BY_GROUP },
    free_pierces: 5,
    default_pierce_cost: 500,
    small_hole_threshold: 30,
    free_small_holes: 5,
    small_hole_surcharge: 1500,
    hole_fee_combination_mode: 'max_only',
    bending_enabled_auto: true,
    bending_pricing_mode: 'per_stroke_tier',
    bending_base_rate_per_stroke: 3000,
    bending_thickness_factor_per_mm: 0.25,
    bending_thickness_tiers: DEFAULT_BENDING_THICKNESS_TIERS.map((t) => ({ ...t })),
    bending_material_multipliers: { ...DEFAULT_BENDING_MATERIAL_MULTIPLIERS },
    bending_long_span_threshold_mm: 1200,
    bending_long_span_multiplier: 1.5,
    bending_heavy_part_threshold_kg: 20,
    bending_heavy_part_multiplier: 1.8,
    bending_setup_fee_per_part: 20000,
    bending_min_charge_per_part_type: 30000,
    bending_min_charge_per_stroke: 3000,
    default_price_markup: 0,
    default_material_markup: 10,
    default_tax_rate: 8,
    minimum_order_amount: 200000,
    default_validity_days: 7,
    default_deposit_percent: 50,
    default_hourly_rate: 500000,
    quote_rounding_step: 1000,
  };
}
