import { describe, expect, it } from 'vitest';
import {
  calculateCuttingCost,
  calculateOperationsCost,
  calculatePiercingCost,
  calculatePiercingCostWithThreshold,
  resolveCutPricePerMeter,
  resolveCutRatePerMMm,
} from '../pricingServiceV2';
import {
  allocateMaterialCostsByBatch,
  computePartOuterAreaMm2,
  computeQuoteSummary,
  formatZaloQuoteText,
} from '../../utils/summaryCalculations';
import type { DxfFile, MaterialCostByType } from '../../types/quote';
import type { AppSettings, MaterialStock, Operation } from '../database/types';

const mildSteel3mm: MaterialStock = {
  id: 'ms_3',
  name: 'Mild Steel',
  grade: 'A36',
  thickness: 3,
  sheet_width: 1220,
  sheet_max_length: 2440,
  price_per_kg: 22000,
  density: 7850,
  quantity_in_stock: 10,
  min_quantity: 2,
  cutting_speed: 3000, // 3000 mm/min = 3 m/min = 180 m/hour
  pierce_time: 0.5,
  pierce_cost: 0.15, // Legacy USD seed
  cut_price_per_meter: 2.25, // Legacy USD seed
  is_active: 1,
};

const inox2mm: MaterialStock = {
  ...mildSteel3mm,
  id: 'ss_2',
  name: 'Stainless Steel',
  grade: '304',
  thickness: 2,
  cut_price_per_meter: 12000,
};

const baseSettings: Pick<
  AppSettings,
  | 'cutting_pricing_mode'
  | 'default_cut_rate_per_m_mm'
  | 'cut_rates_by_material_group'
  | 'default_hourly_rate'
> = {
  cutting_pricing_mode: 'length_x_thickness',
  default_cut_rate_per_m_mm: 3000,
  cut_rates_by_material_group: {
    'Mild Steel': 3000,
    'Stainless Steel': 4000,
    Aluminum: 4500,
  },
  default_hourly_rate: 540000,
};

describe('Pricing Engine V3 — Cutting Modes & Pierce Threshold', () => {
  it('computes length × thickness × group rate cleanly (ignores legacy USD cut_price_per_meter)', () => {
    // Mild Steel 3mm × 3000 = 9,000 VND/m
    expect(resolveCutRatePerMMm('Mild Steel', baseSettings)).toBe(3000);
    expect(resolveCutPricePerMeter(mildSteel3mm, baseSettings)).toBe(9000);
    // Stainless Steel 2mm × 4000 = 8,000 VND/m
    expect(resolveCutPricePerMeter(inox2mm, baseSettings)).toBe(8000);
    // Cutting cost: 2.5m × 9,000 × 10 pcs = 225,000 VND
    expect(calculateCuttingCost(2500, resolveCutPricePerMeter(mildSteel3mm, baseSettings), 10)).toBe(225000);
  });

  it('supports fixed price_per_meter mode directly from material_stock', () => {
    const fixedSettings = { ...baseSettings, cutting_pricing_mode: 'price_per_meter' as const };
    expect(resolveCutPricePerMeter(inox2mm, fixedSettings)).toBe(12000);
  });

  it('fixes the 1,000× mm/min-vs-m/min bug in hourly_rate mode', () => {
    const hourlySettings = { ...baseSettings, cutting_pricing_mode: 'hourly_rate' as const };
    // 540,000 VND/h ÷ (3000 mm/min / 1000 * 60 = 180 m/h) = 3,000 VND/m (NOT 3 VND/m!)
    expect(resolveCutPricePerMeter(mildSteel3mm, hourlySettings)).toBe(3000);
    // Machine hourly rate overrides default
    expect(resolveCutPricePerMeter(mildSteel3mm, hourlySettings, { hourly_rate: 720000 })).toBe(4000);
  });

  it('applies free_pierces threshold accurately and remains backwards-compatible', () => {
    // 5 holes with free_pierces = 5 -> 0 charged
    const under = calculatePiercingCostWithThreshold(5, 1000, 10, 5);
    expect(under.chargedPierces).toBe(0);
    expect(under.cost).toBe(0);

    // 12 holes with free_pierces = 5 -> 7 charged × 1,000 × 10 pcs = 70,000 VND
    const over = calculatePiercingCostWithThreshold(12, 1000, 10, 5);
    expect(over.chargedPierces).toBe(7);
    expect(over.cost).toBe(70000);

    // Backwards compatibility when freePierces omitted (defaults to 0)
    expect(calculatePiercingCost(4, 1500, 2)).toBe(12000);
  });

  it('calculates per_area secondary operations accurately in m² (not mm²)', () => {
    const paintOp: Operation = {
      id: 'op_paint',
      name: 'Powder Coating',
      cost_type: 'per_area',
      cost: 100000, // 100,000 VND / m²
      is_active: 1,
    };
    // 500×500 mm = 250,000 mm² = 0.25 m² × 4 pcs = 1.0 m² -> 100,000 VND
    const cost = calculateOperationsCost(['Powder Coating'], [paintOp], {
      quantity: 4,
      area: 250_000 / 1_000_000,
    });
    expect(cost).toBe(100000);
  });
});

describe('Pricing Engine V3 — Batch Outer-Area Material Allocation & Minimum Order', () => {
  const files: DxfFile[] = [
    // Batch 1 (Mild Steel A36 3mm): Big 500x500 plate (outer area 250,000 mm²), qty 1, cheap fab (10k)
    {
      id: 'ms_big',
      name: 'TamLon_500x500.dxf',
      path: 'C:/parts/big.dxf',
      size: 100,
      quantity: 1,
      operations: [],
      status: 'ok',
      materialGroup: 'Mild Steel',
      materialGrade: 'A36',
      materialThickness: 3,
      unitFabricationCost: 10000,
      totalFabricationCost: 10000,
      partPolygon: {
        exterior: [
          [0, 0],
          [500, 0],
          [500, 500],
          [0, 500],
        ],
        holes: [],
        boundingBox: { minX: 0, minY: 0, maxX: 500, maxY: 500, width: 500, height: 500 },
      },
      metadata: { cutLength: 2000, pierceCount: 1, area: 250000, dimensions: { width: 500, height: 500 } },
    },
    // Batch 1 (Mild Steel A36 3mm): Tiny 100x100 perforated plate (outer area 10,000 mm²), qty 1, expensive fab (90k)
    {
      id: 'ms_tiny',
      name: 'LuoiNho_100x100_50Lo.dxf',
      path: 'C:/parts/tiny.dxf',
      size: 100,
      quantity: 1,
      operations: [],
      status: 'ok',
      materialGroup: 'Mild Steel',
      materialGrade: 'A36',
      materialThickness: 3,
      unitFabricationCost: 90000,
      totalFabricationCost: 90000,
      partPolygon: {
        exterior: [
          [0, 0],
          [100, 0],
          [100, 100],
          [0, 100],
        ],
        holes: [
          [
            [20, 20],
            [80, 20],
            [80, 80],
            [20, 80],
          ],
        ],
        boundingBox: { minX: 0, minY: 0, maxX: 100, maxY: 100, width: 100, height: 100 },
      },
      metadata: { cutLength: 4000, pierceCount: 51, area: 6400, dimensions: { width: 100, height: 100 } },
    },
    // Batch 2 (Stainless Steel 304 2mm): Independent material batch
    {
      id: 'ss_flange',
      name: 'MatBichInox.dxf',
      path: 'C:/parts/ss.dxf',
      size: 100,
      quantity: 2,
      operations: [],
      status: 'ok',
      materialGroup: 'Stainless Steel',
      materialGrade: '304',
      materialThickness: 2,
      unitFabricationCost: 25000,
      totalFabricationCost: 50000,
      metadata: { cutLength: 1000, pierceCount: 9, area: 20000, dimensions: { width: 200, height: 200 } },
    },
  ];

  const materialBatches: MaterialCostByType[] = [
    {
      materialGroup: 'Mild Steel',
      grade: 'A36',
      thickness: 3,
      area: 0.5,
      costPerM2: 520000,
      totalCost: 260000, // 250k + 10k ratio -> ms_big = 250,000; ms_tiny = 10,000
    },
    {
      materialGroup: 'Stainless Steel',
      grade: '304',
      thickness: 2,
      area: 0.3,
      costPerM2: 1000000,
      totalCost: 300000, // 100% allocated exclusively to ss_flange
    },
  ];

  it('uses exterior footprint area (including internal cutout scrap) for outer area weight', () => {
    expect(computePartOuterAreaMm2(files[0])).toBeCloseTo(250000, 1);
    expect(computePartOuterAreaMm2(files[1])).toBeCloseTo(10000, 1);
  });

  it('allocates nested sheet cost strictly within each material batch by outer area × qty', () => {
    const map = allocateMaterialCostsByBatch(files, materialBatches, 560000);

    // Big Mild Steel plate (25/26 of 260k) = 250,000 VND (NOT skewed by tiny part's 90k fab cost!)
    expect(map.get('ms_big')).toBeCloseTo(250000, 2);
    // Tiny Mild Steel plate (1/26 of 260k) = 10,000 VND
    expect(map.get('ms_tiny')).toBeCloseTo(10000, 2);
    // Stainless Steel flange gets 100% of Stainless Steel sheet cost (300,000 VND)
    expect(map.get('ss_flange')).toBeCloseTo(300000, 2);

    // Exact sum conservation
    const sum = (map.get('ms_big') || 0) + (map.get('ms_tiny') || 0) + (map.get('ss_flange') || 0);
    expect(sum).toBeCloseTo(560000, 2);
  });

  it('applies minimumOrderAmount surcharge cleanly and formats Zalo text with it', () => {
    const smallSummary = computeQuoteSummary({
      files: [files[0]], // 10,000 fab
      materialCostsByType: [],
      defaultMaterialMarkup: 0,
      summaryMaterialMarkup: 0,
      shipping: 0,
      taxRate: 10,
      customerSuppliedMaterial: true,
      discountMode: 'none',
      discountValue: 0,
      minimumOrderAmount: 200000,
    });

    expect(smallSummary.minimumOrderAdjustment).toBe(190000);
    expect(smallSummary.subtotal).toBe(200000);
    expect(smallSummary.tax).toBe(20000);
    expect(smallSummary.total).toBe(220000);

    const zalo = formatZaloQuoteText({
      files: [files[0]],
      summary: smallSummary,
      showFabInQuote: true,
      formatAmount: (n) => `${Math.round(n).toLocaleString('en-US')} ₫`,
    });
    expect(zalo).toContain('Phụ thu đơn tối thiểu: +190,000 ₫');
  });
});
