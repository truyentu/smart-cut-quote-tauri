import { describe, expect, it, vi } from 'vitest';
import * as dbConn from '@smart-cut/core/database/connection';
import * as coreDb from '@smart-cut/core/database';
import * as corePlatform from '@smart-cut/core/platform';
import { getAppSettings, updateAppSettings } from '@smart-cut/core/database/settingsRepository';
import { convertDxfContent } from '@smart-cut/core/lib/dxf-converter';
import {
  analyzeDxfContentForParts,
  createDxfFilesFromParts,
  processAndSplitDxfFiles,
} from '@smart-cut/core/services/dxfPartSplitterService';
import { calculatePartCost, clearPricingCache } from '@smart-cut/core/services/pricingServiceV2';
import { buildEditCostState } from '@smart-cut/core/services/editCostService';
import {
  computeAngleScaledBendAllowance,
  computeDin6935KFactor,
  DEFAULT_SHOP_BEND_RULES,
  resolveShopBendRule,
} from '@smart-cut/core/services/bendCompensationService';
import {
  calculatePartBendingCost,
  estimateAirBendingTonnage,
  estimatePartWeightKg,
  groupCollinearBendSegments,
} from '@smart-cut/core/services/bendingPricingService';

describe('Milestone 1 — Dual Bend Compensation & Smart Bending Pricing', () => {
  it('provides 18 default Vietnamese shop bend rules and interpolates intermediate thicknesses', () => {
    expect(DEFAULT_SHOP_BEND_RULES.length).toBe(18);

    const exact = resolveShopBendRule('Mild Steel', 2.0, DEFAULT_SHOP_BEND_RULES);
    expect(exact.vDieWidthMm).toBe(16);
    expect(exact.bendDeduction90Mm).toBeCloseTo(3.4, 3);

    // Midpoint between 1.5mm (V12, BD 2.6) and 2.0mm (V16, BD 3.4) -> 1.75mm => V14, BD 3.0
    const interp = resolveShopBendRule('Mild Steel', 1.75, DEFAULT_SHOP_BEND_RULES);
    expect(interp.vDieWidthMm).toBeCloseTo(14, 3);
    expect(interp.bendDeduction90Mm).toBeCloseTo(3.0, 3);

    // Fallback for unlisted material group (e.g. Galvanized Steel) falls back cleanly to Mild Steel pool
    const galv = resolveShopBendRule('Galvanized Steel', 1.5, DEFAULT_SHOP_BEND_RULES);
    expect(galv.vDieWidthMm).toBe(12);
    expect(galv.bendDeduction90Mm).toBeCloseTo(2.6, 3);

    // Vietnamese & CAD material aliases ('Inox 304', 'SUS304', 'Nhôm 5052') resolve to matching canonical pools
    const inoxAlias = resolveShopBendRule('Inox 304', 2.0, DEFAULT_SHOP_BEND_RULES);
    expect(inoxAlias.bendDeduction90Mm).toBeCloseTo(3.6, 3);
    const susAlias = resolveShopBendRule('SUS304', 2.0, DEFAULT_SHOP_BEND_RULES);
    expect(susAlias.bendDeduction90Mm).toBeCloseTo(3.6, 3);
    const nhomAlias = resolveShopBendRule('Nhôm 5052', 2.0, DEFAULT_SHOP_BEND_RULES);
    expect(nhomAlias.bendDeduction90Mm).toBeCloseTo(3.2, 3);
  });

  it('reproduces exact shop 90° total flat length regardless of CAD inner radius (including R_CAD = 0)', () => {
    // Case A: CAD drawn with R_CAD = 2.0mm, two flanges with OML = 50mm + 50mm at 90°
    const compCadR2 = computeAngleScaledBendAllowance({
      angleDeg: 90,
      thicknessMm: 2.0,
      cadInnerRadiusMm: 2.0,
      materialGroup: 'Mild Steel',
      mode: 'shop_bend_deduction',
      defaultKFactor: 0.38,
      shopRules: DEFAULT_SHOP_BEND_RULES,
    });
    expect(compCadR2.bendAllowanceShopMm).toBeGreaterThan(0);
    const flatLenR2 =
      2 * (50 - (2.0 + 2.0) * 1.0 - compCadR2.trimSetbackPerSideMm) +
      compCadR2.bendAllowanceShopMm;
    expect(flatLenR2).toBeCloseTo(100 - 3.4, 4); // Exact 96.60 mm!

    // Case A2: Same part drawn as sharp-corner CAD (R_CAD = 0) at 90° -> MUST ALSO give 96.60 mm!
    const compCadR0 = computeAngleScaledBendAllowance({
      angleDeg: 90,
      thicknessMm: 2.0,
      cadInnerRadiusMm: 0,
      materialGroup: 'Mild Steel',
      mode: 'shop_bend_deduction',
      defaultKFactor: 0.38,
      shopRules: DEFAULT_SHOP_BEND_RULES,
    });
    const flatLenR0 =
      2 * (50 - (0 + 2.0) * 1.0 - compCadR0.trimSetbackPerSideMm) +
      compCadR0.bendAllowanceShopMm;
    expect(flatLenR0).toBeCloseTo(100 - 3.4, 4);

    // Case B: Sharp-corner STEP with R_CAD = 0 at obtuse bend θ = 135° on 3.0mm Mild Steel (V24)
    const compSharpObtuse = computeAngleScaledBendAllowance({
      angleDeg: 135,
      thicknessMm: 3.0,
      cadInnerRadiusMm: 0,
      materialGroup: 'Mild Steel',
      mode: 'shop_bend_deduction',
      defaultKFactor: 0.38,
      shopRules: DEFAULT_SHOP_BEND_RULES,
    });
    expect(compSharpObtuse.neutralRadiusShopMm).toBeGreaterThan(0.3);
    expect(compSharpObtuse.bendAllowanceShopMm).toBeGreaterThan(2.0);
    expect(compSharpObtuse.trimSetbackPerSideMm).toBeGreaterThan(0);
  });

  it('computes DIN 6935 K-factor bounded safely within [0.1, 0.5]', () => {
    const k = computeDin6935KFactor(2.0, 2.0);
    // k_DIN = 0.65 + 0.5*log10(1) = 0.65 => ANSI K = 0.325
    expect(k).toBeCloseTo(0.325, 3);
    expect(computeDin6935KFactor(0, 3.0)).toBeGreaterThanOrEqual(0.1);
    expect(computeDin6935KFactor(100, 1.0)).toBeLessThanOrEqual(0.5);
  });

  it('groups split collinear 2D bend segments, handles reversed/overlapping segments, and counts HEM as 2 strokes', () => {
    const groups = groupCollinearBendSegments([
      // Split along x = 80 with cutout gap y=40..60 (second segment reversed!) -> 1 stroke
      { start: [80, 0], end: [80, 40], layer: 'BEND_UP' },
      { start: [80, 120], end: [80, 60], layer: 'BEND_UP' },
      // Second distinct bend at x = 220 (DOWN) with overlapping segments -> activeLengthMm = 120 (NOT 140)
      { start: [220, 0], end: [220, 70], layer: 'BEND_DOWN' },
      { start: [220, 50], end: [220, 120], layer: 'BEND_DOWN' },
      // Third bend: HEM_UP -> strokesCount = 2
      { start: [300, 0], end: [300, 100], layer: 'BEND_HEM_UP' },
    ]);

    expect(groups.length).toBe(3);
    expect(groups[0].direction).toBe('UP');
    expect(groups[0].activeLengthMm).toBeCloseTo(100, 2);
    expect(groups[0].spanLengthMm).toBeCloseTo(120, 2);
    expect(groups[0].strokesCount).toBe(1);

    expect(groups[1].direction).toBe('DOWN');
    expect(groups[1].activeLengthMm).toBeCloseTo(120, 2);
    expect(groups[1].spanLengthMm).toBeCloseTo(120, 2);
    expect(groups[1].strokesCount).toBe(1);

    expect(groups[2].direction).toBe('HEM_UP');
    expect(groups[2].strokesCount).toBe(2);
  });

  it('calculates Smart Bending Cost with thickness, long-span (>1.2m & >2.4m), heavy (>20kg), minCharge, and manual override', () => {
    const baseSettings = {
      bending_enabled_auto: true,
      bending_base_rate_per_stroke: 3000,
      bending_thickness_factor_per_mm: 0.25, // 1 + (4-2)*0.25 = 1.5x
      bending_long_span_threshold_mm: 1200,
      bending_long_span_multiplier: 1.5,
      bending_heavy_part_threshold_kg: 20,
      bending_heavy_part_multiplier: 1.8,
      bending_min_charge_per_part_type: 0,
    };

    // 4mm steel, 1500mm span (>1200mm => 1.5x), 25kg weight (>20kg => 1.8x), 2 strokes, qty = 3
    const res = calculatePartBendingCost({
      quantity: 3,
      thicknessMm: 4.0,
      partWeightKg: 25,
      effectiveBendStrokes: 2,
      maxBendSpanMm: 1500,
      settings: baseSettings,
    });
    // Per stroke = 3000 * 1.5 (thick) * 1.5 (span) * 1.8 (heavy) = 12,150 VND
    // Unit = 2 * 12,150 = 24,300 VND; Total (qty 3) = 72,900 VND
    expect(res.unitBendingCost).toBeCloseTo(24300, 2);
    expect(res.totalBendingCost).toBeCloseTo(72900, 2);

    // Manual override to 0 strokes -> 0 cost
    const zeroOverride = calculatePartBendingCost({
      quantity: 3,
      thicknessMm: 4.0,
      partWeightKg: 25,
      effectiveBendStrokes: 2,
      manualBendStrokesOverride: 0,
      maxBendSpanMm: 1500,
      settings: baseSettings,
    });
    expect(zeroOverride.effectiveStrokes).toBe(0);
    expect(zeroOverride.totalBendingCost).toBe(0);

    // Extra-long span (> 2400mm => 2.2x) & min_charge_per_part_type floor
    const ultraLong = calculatePartBendingCost({
      quantity: 1,
      thicknessMm: 2.0,
      partWeightKg: 10,
      effectiveBendStrokes: 1,
      maxBendSpanMm: 2500,
      settings: { ...baseSettings, bending_min_charge_per_part_type: 20000 },
    });
    // Raw = 3000 * 1.0 * 2.2 * 1.0 = 6,600 < minCharge 20,000 => 20,000
    expect(ultraLong.totalBendingCost).toBe(20000);

    // When shop explicitly disables span surcharge (bending_long_span_multiplier = 1.0), >2.4m span stays 1.0x
    const disabledSpanMult = calculatePartBendingCost({
      quantity: 1,
      thicknessMm: 2.0,
      partWeightKg: 10,
      effectiveBendStrokes: 1,
      maxBendSpanMm: 2500,
      settings: { ...baseSettings, bending_long_span_multiplier: 1.0 },
    });
    expect(disabledSpanMult.unitBendingCost).toBe(3000);

    // Weight helper supports both kg/m³ (7850) and kg/dm³ (7.85)
    expect(estimatePartWeightKg(1_000_000, 2.0, 7850)).toBeCloseTo(15.7, 2);
    expect(estimatePartWeightKg(1_000_000, 2.0, 7.85)).toBeCloseTo(15.7, 2);

    // Tonnage sanity check on 4mm Mild Steel (420 MPa), V32, L=1500mm
    const tons = estimateAirBendingTonnage(4.0, 1500, 32, 420);
    expect(tons).toBeGreaterThan(40);
  });
});

describe('Milestone 1 — SQLite Settings Persistence for Bending & Compensation', () => {
  it('persists and reloads bend_compensation_mode, shop_bend_deduction_rules, bending rates, and survives corrupt JSON', async () => {
    const store = new Map<string, string>();
    const querySpy = vi.spyOn(dbConn, 'query').mockImplementation(async () => {
      return Array.from(store.entries()).map(([key, value]) => ({ key, value })) as any;
    });
    const execSpy = vi
      .spyOn(dbConn, 'execute')
      .mockImplementation(async (_sql: string, params?: any[]) => {
        if (params && params.length >= 2) {
          store.set(String(params[0]), String(params[1]));
        }
        return { rowsAffected: 1 } as any;
      });

    try {
      const defaults = await getAppSettings();
      expect(defaults.bend_compensation_mode).toBe('shop_bend_deduction');
      expect(defaults.default_k_factor).toBeCloseTo(0.38, 3);
      expect(defaults.bending_enabled_auto).toBe(true);
      expect(defaults.bending_base_rate_per_stroke).toBe(3000);
      expect(defaults.bending_thickness_factor_per_mm).toBeCloseTo(0.25, 3);
      expect(defaults.bending_long_span_threshold_mm).toBe(1200);
      expect(defaults.bending_long_span_multiplier).toBeCloseTo(1.5, 3);
      expect(defaults.bending_heavy_part_threshold_kg).toBe(20);
      expect(defaults.bending_heavy_part_multiplier).toBeCloseTo(1.8, 3);
      expect(defaults.bending_min_charge_per_part_type).toBe(0);
      expect(defaults.shop_bend_deduction_rules?.length).toBe(18);

      await updateAppSettings({
        bend_compensation_mode: 'k_factor',
        default_k_factor: 0.42,
        bending_enabled_auto: false,
        bending_base_rate_per_stroke: 4500,
        bending_thickness_factor_per_mm: 0.3,
        bending_long_span_threshold_mm: 1500,
        bending_long_span_multiplier: 1.6,
        bending_heavy_part_threshold_kg: 25,
        bending_heavy_part_multiplier: 2.0,
        bending_min_charge_per_part_type: 15000,
        shop_bend_deduction_rules: [
          {
            materialGroup: 'Stainless Steel',
            thicknessMm: 2.0,
            vDieWidthMm: 16,
            bendDeduction90Mm: 3.7,
          },
        ],
      });

      const reloaded = await getAppSettings();
      expect(reloaded.bend_compensation_mode).toBe('k_factor');
      expect(reloaded.default_k_factor).toBeCloseTo(0.42, 3);
      expect(reloaded.bending_enabled_auto).toBe(false);
      expect(reloaded.bending_base_rate_per_stroke).toBe(4500);
      expect(reloaded.bending_thickness_factor_per_mm).toBeCloseTo(0.3, 3);
      expect(reloaded.bending_long_span_threshold_mm).toBe(1500);
      expect(reloaded.bending_long_span_multiplier).toBeCloseTo(1.6, 3);
      expect(reloaded.bending_heavy_part_threshold_kg).toBe(25);
      expect(reloaded.bending_heavy_part_multiplier).toBeCloseTo(2.0, 3);
      expect(reloaded.bending_min_charge_per_part_type).toBe(15000);
      expect(reloaded.shop_bend_deduction_rules?.length).toBe(1);
      expect(reloaded.shop_bend_deduction_rules?.[0]?.bendDeduction90Mm).toBeCloseTo(3.7, 3);

      // Corrupt JSON fallback check
      store.set('shop_bend_deduction_rules', '{not-valid-json');
      const fallbackReloaded = await getAppSettings();
      expect(fallbackReloaded.shop_bend_deduction_rules?.length).toBe(18);
    } finally {
      querySpy.mockRestore();
      execSpy.mockRestore();
    }
  });
});

const SAMPLE_2D_BEND_DXF = [
  '0', 'SECTION', '2', 'ENTITIES',
  // Closed 200x100 outer contour on Layer 0 (perimeter = 600mm)
  '0', 'LWPOLYLINE', '8', '0', '90', '4', '70', '1',
  '10', '0', '20', '0',
  '10', '200', '20', '0',
  '10', '200', '20', '100',
  '10', '0', '20', '100',
  // Continuous bend line 1 on BEND_UP (length = 100mm) — MUST NOT add to cutLength!
  '0', 'LINE', '8', 'BEND_UP', '6', 'CONTINUOUS',
  '10', '40', '20', '0', '11', '40', '21', '100',
  // Collinear split bend line 2 on BEND_DOWN (2 segments across a cutout -> 1 stroke, span = 100mm)
  '0', 'LINE', '8', 'BEND_DOWN', '6', 'DASHDOT',
  '10', '160', '20', '0', '11', '160', '21', '40',
  '0', 'LINE', '8', 'BEND_DOWN', '6', 'DASHDOT',
  '10', '160', '20', '60', '11', '160', '21', '100',
  // Non-cutting mark layers (COUNTERSINK_MARK circle, FORMING_MARK line, BEND_NOTE line)
  '0', 'CIRCLE', '8', 'COUNTERSINK_MARK', '6', 'CONTINUOUS',
  '10', '100', '20', '50', '40', '8',
  '0', 'LINE', '8', 'FORMING_MARK', '6', 'CONTINUOUS',
  '10', '80', '20', '20', '11', '120', '21', '20',
  '0', 'LINE', '8', 'BEND_NOTE', '6', 'CONTINUOUS',
  '10', '42', '20', '45', '11', '42', '21', '55',
  '0', 'ENDSEC', '0', 'EOF',
].join('\n');

const SAMPLE_MULTI_PART_BEND_DXF = [
  '0', 'SECTION', '2', 'ENTITIES',
  // Part 1: 200x100 with 2 bends at x=0..200
  '0', 'LWPOLYLINE', '8', '0', '90', '4', '70', '1',
  '10', '0', '20', '0',
  '10', '200', '20', '0',
  '10', '200', '20', '100',
  '10', '0', '20', '100',
  '0', 'LINE', '8', 'BEND_UP', '6', 'CONTINUOUS',
  '10', '50', '20', '0', '11', '50', '21', '100',
  '0', 'LINE', '8', 'BEND_DOWN', '6', 'DASHED',
  '10', '150', '20', '0', '11', '150', '21', '100',
  // Part 2: 120x80 flat plate at x=350..470 (0 bends)
  '0', 'LWPOLYLINE', '8', '0', '90', '4', '70', '1',
  '10', '350', '20', '0',
  '10', '470', '20', '0',
  '10', '470', '20', '80',
  '10', '350', '20', '80',
  '0', 'ENDSEC', '0', 'EOF',
].join('\n');

describe('Milestone 1 — 2D DXF Bend Layer Extraction, CutLength Isolation & Pricing Integration', () => {
  it('excludes BEND* / COUNTERSINK_MARK / FORMING_MARK from cutLength & nesting holes while extracting 2 bend strokes', async () => {
    const fsSpy = vi.spyOn(corePlatform, 'getFileService').mockReturnValue({
      readTextFile: async () => SAMPLE_2D_BEND_DXF,
    } as any);

    try {
      const { files } = await processAndSplitDxfFiles(['vfs://test/u_channel_200x100.dxf']);
      expect(files.length).toBe(1);
      const part = files[0];
      expect(part.metadata?.cutLength).toBeCloseTo(600, 1);
      expect(part.metadata?.pierceCount).toBe(1);
      expect(part.sheetMetalMeta?.sourceFormat).toBe('dxf_2d');
      expect(part.sheetMetalMeta?.effectiveBendStrokes).toBe(2);
      expect(part.sheetMetalMeta?.maxBendSpanMm).toBeCloseTo(100, 1);

      // Content-based entrypoint (Web) must behave identically
      const webAnalysis = await analyzeDxfContentForParts(SAMPLE_2D_BEND_DXF, 'u_channel_web.dxf');
      const webFiles = createDxfFilesFromParts(webAnalysis, 'web-id');
      expect(webFiles[0].metadata?.cutLength).toBeCloseTo(600, 1);
      expect(webFiles[0].sheetMetalMeta?.effectiveBendStrokes).toBe(2);

      // Nesting DXF-to-Sparrow converter must also ignore COUNTERSINK_MARK circles & continuous BEND_UP lines
      const conv = await convertDxfContent(SAMPLE_2D_BEND_DXF, { filename: 'u_channel.dxf' });
      expect(conv.success).toBe(true);
      expect(conv.json?.items.length).toBe(1);
      expect(conv.holesMap).toBeUndefined();
    } finally {
      fsSpy.mockRestore();
    }
  });

  it('isolates bend strokes accurately per part in multi-part 2D DXF files', async () => {
    const analysis = await analyzeDxfContentForParts(SAMPLE_MULTI_PART_BEND_DXF, 'multi.dxf');
    const files = createDxfFilesFromParts(analysis, 'mp');
    expect(files.length).toBe(2);

    const bentPart = files.find((f) => (f.metadata?.dimensions.width ?? 0) > 150)!;
    const flatPart = files.find((f) => (f.metadata?.dimensions.width ?? 0) < 150)!;
    expect(bentPart.metadata?.cutLength).toBeCloseTo(600, 1);
    expect(bentPart.sheetMetalMeta?.effectiveBendStrokes).toBe(2);
    expect(flatPart.metadata?.cutLength).toBeCloseTo(400, 1);
    expect(flatPart.sheetMetalMeta?.effectiveBendStrokes ?? 0).toBe(0);
  });

  it('assigns bend lines accurately when a small bent part is nested inside the open pocket of a larger C-frame part', async () => {
    const nestedPocketDxf = [
      '0', 'SECTION', '2', 'ENTITIES',
      // Outer C-frame: 400x300 overall bbox with open right throat (60..400 x 60..240)
      '0', 'LWPOLYLINE', '8', '0', '90', '8', '70', '1',
      '10', '0', '20', '0',
      '10', '400', '20', '0',
      '10', '400', '20', '60',
      '10', '60', '20', '60',
      '10', '60', '20', '240',
      '10', '400', '20', '240',
      '10', '400', '20', '300',
      '10', '0', '20', '300',
      // Continuous bend line across top & bottom arms of C-frame at x=200, y=0..300
      // (Its midpoint (200, 150) falls directly inside the nested inner part!)
      '0', 'LINE', '8', 'BEND_UP', '6', 'DASHDOT',
      '10', '200', '20', '0', '11', '200', '21', '300',
      // Small nested part inside the C-throat: 120..260 x 100..200 (140x100)
      '0', 'LWPOLYLINE', '8', '0', '90', '4', '70', '1',
      '10', '120', '20', '100',
      '10', '260', '20', '100',
      '10', '260', '20', '200',
      '10', '120', '20', '200',
      // Inner part's own horizontal bend line at y=150, x=120..260
      '0', 'LINE', '8', 'BEND_UP', '6', 'DASHED',
      '10', '120', '20', '150', '11', '260', '21', '150',
      '0', 'ENDSEC', '0', 'EOF',
    ].join('\n');

    const analysis = await analyzeDxfContentForParts(nestedPocketDxf, 'nested_c_frame.dxf');
    const files = createDxfFilesFromParts(analysis, 'ncf');
    expect(files.length).toBe(2);

    const outerFrame = files.find((f) => (f.metadata?.dimensions.width ?? 0) > 300)!;
    const innerPart = files.find((f) => (f.metadata?.dimensions.width ?? 0) < 300)!;
    expect(outerFrame).toBeDefined();
    expect(innerPart).toBeDefined();
    expect(outerFrame.sheetMetalMeta?.effectiveBendStrokes).toBe(1);
    expect(outerFrame.sheetMetalMeta?.maxBendSpanMm).toBeCloseTo(300, 1);
    expect(innerPart.sheetMetalMeta?.effectiveBendStrokes).toBe(1);
    expect(innerPart.sheetMetalMeta?.maxBendSpanMm).toBeCloseTo(140, 1);
  });

  it('wires Smart Bending Cost into calculatePartCost and separates bending line items in buildEditCostState', async () => {
    clearPricingCache();
    const matSpy = vi.spyOn(coreDb, 'getAllMaterials').mockResolvedValue([
      {
        id: 'ms_2',
        name: 'Mild Steel',
        grade: 'SS400',
        thickness: 2,
        sheet_width: 1220,
        sheet_max_length: 2440,
        price_per_kg: 20000,
        density: 7850,
        quantity_in_stock: 10,
        min_quantity: 1,
        cutting_speed: 3000,
        pierce_time: 0.5,
        pierce_cost: 1000,
        cut_price_per_meter: 6000,
        is_active: 1,
      },
    ]);
    const machSpy = vi.spyOn(coreDb, 'getAllMachines').mockResolvedValue([
      { id: 'm1', name: 'Fiber 3kW', hourly_rate: 500000, is_active: 1 },
    ]);
    const opsSpy = vi.spyOn(coreDb, 'getAllOperations').mockResolvedValue([]);
    const settingsSpy = vi.spyOn(coreDb, 'getAppSettings').mockResolvedValue({
      default_price_markup: 20,
      default_material_markup: 10,
      default_tax_rate: 10,
      minimum_order_amount: 0,
      pricing_strategy: 'hybrid',
      min_utilization_threshold: 75,
      scrap_value_percent: 40,
      default_validity_days: 7,
      currency_symbol: '₫',
      currency_code: 'VND',
      default_hourly_rate: 500000,
      show_fabrication_in_quote: true,
      small_hole_threshold: 30,
      free_small_holes: 5,
      small_hole_surcharge: 2000,
      cutting_pricing_mode: 'length_x_thickness',
      default_cut_rate_per_m_mm: 3000,
      free_pierces: 5,
      default_pierce_cost: 1000,
      bending_enabled_auto: true,
      bending_base_rate_per_stroke: 3000,
      bending_thickness_factor_per_mm: 0.25,
      bending_long_span_threshold_mm: 1200,
      bending_long_span_multiplier: 1.5,
      bending_heavy_part_threshold_kg: 20,
      bending_heavy_part_multiplier: 1.8,
      bending_min_charge_per_part_type: 0,
    });

    try {
      const partCost = await calculatePartCost({
        id: 'p1',
        quantity: 2,
        materialId: 'ms_2',
        machineName: 'Fiber 3kW',
        cutLength: 600,
        pierceCount: 8, // Must NOT leak into bend strokes!
        area: 20000,
        operations: [],
        boundingBox: { width: 200, height: 100 },
        sheetMetalMeta: {
          sourceFormat: 'dxf_2d',
          classification: 'folded_sheet',
          detectedThicknessMm: 2,
          netAreaMm2: 20000,
          partWeightKg: 0.314,
          chirality: 'symmetric',
          autoRippedSeamCount: 0,
          autoRippedLengthMm: 0,
          countersinkCount: 0,
          formingFeatureCount: 0,
          bendGroups: [],
          effectiveBendStrokes: 2,
          maxBendSpanMm: 100,
          maxRequiredTonnage: 2.5,
          lockMirrorInNesting: false,
          dfmWarnings: [],
        },
      });

      // 2 strokes * 3000 * qty 2 = 12,000 VND bending cost
      expect(partCost.breakdown.bending).toBe(12000);

      // EditCostState splits fabrication into laser + bending when bendingCost > 0
      const editState = await buildEditCostState(
        [
          {
            id: 'p1',
            name: 'u_channel.dxf',
            path: 'vfs://u_channel.dxf',
            size: 100,
            quantity: 2,
            operations: [],
            status: 'ok',
            selected: true,
            materialGroup: 'Mild Steel',
            materialGrade: 'SS400',
            materialThickness: 2,
            bendingCost: 12000,
            totalFabricationCost: 30000,
            sheetMetalMeta: {
              sourceFormat: 'dxf_2d',
              classification: 'folded_sheet',
              detectedThicknessMm: 2,
              netAreaMm2: 20000,
              partWeightKg: 0.314,
              chirality: 'symmetric',
              autoRippedSeamCount: 0,
              autoRippedLengthMm: 0,
              countersinkCount: 0,
              formingFeatureCount: 0,
              bendGroups: [],
              effectiveBendStrokes: 2,
              maxBendSpanMm: 100,
              maxRequiredTonnage: 2.5,
              lockMirrorInNesting: false,
              dfmWarnings: [],
            },
          },
        ],
        []
      );

      expect(editState.groups.length).toBe(1);
      const group = editState.groups[0];
      expect(group.fabricationCost).toBe(30000);
      const bendItem = group.items.find((i) => i.category === 'bending');
      const cutItem = group.items.find((i) => i.category === 'cutting');
      expect(bendItem).toBeDefined();
      expect(bendItem?.baseCost).toBe(12000);
      expect(bendItem?.label).toContain('2 nhát');
      expect(cutItem?.baseCost).toBe(18000);
    } finally {
      clearPricingCache();
      matSpy.mockRestore();
      machSpy.mockRestore();
      opsSpy.mockRestore();
      settingsSpy.mockRestore();
    }
  });
});
