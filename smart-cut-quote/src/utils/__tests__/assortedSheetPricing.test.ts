import { describe, it, expect } from 'vitest';
import {
  computeAssortedMaterialBilling,
  resolveRemnantChargePercent,
} from '../assortedSheetPricing';
import type { MaterialStock } from '@smart-cut/core/database';
import type { NestingResult } from '../../types/quote';

const mockSteel3mm: MaterialStock = {
  id: 'steel-ss400-3',
  name: 'Mild Steel',
  grade: 'SS400',
  thickness: 3,
  sheet_width: 1220,
  sheet_max_length: 2440,
  price_per_kg: 30000,
  density: 7850,
  quantity_in_stock: 10,
  min_quantity: 2,
  cutting_speed: 3500,
  pierce_time: 0.4,
  pierce_cost: 500,
  cut_price_per_meter: 12000,
  is_active: 1,
};

describe('assortedSheetPricing (Phase 5)', () => {
  it('resolves remnant charge percent with 50% fallback when scrap setting is 0 or out of range', () => {
    expect(resolveRemnantChargePercent(30)).toBe(30);
    expect(resolveRemnantChargePercent(0)).toBe(50);
    expect(resolveRemnantChargePercent(100)).toBe(50);
    expect(resolveRemnantChargePercent(undefined)).toBe(50);
  });

  it('keeps workshop margin by default when discountRemnantForCustomer is false', () => {
    // 1 remnant sheet (1.0 m²) + 1 standard sheet (2.0 m²) = 3.0 m² total consumed
    const nesting: NestingResult = {
      stripWidth: 2459.02,
      stripHeight: 1220,
      utilization: 0.78,
      itemsPlaced: 20,
      placements: [],
      svgPath: '',
      multiBinResult: {
        bins: [],
        totalSheets: 2,
        overallUtilization: 0.78,
        unplacedItemIds: [],
        effectiveSheets: 1.01,
        usableRemnantWidth: 800,
        usableRemnantHeight: 1220,
        remnantSheetsUsed: 1,
        remnantAreaMm2: 1_000_000,
        standardAreaMm2: 2_000_000,
      },
    };

    const billing = computeAssortedMaterialBilling(nesting, mockSteel3mm, 15, {
      discountRemnantForCustomer: false,
      scrapValuePercent: 30,
    });

    // Customer billed full 3.0 m² (remnant charge factor = 1.0)
    expect(billing.billableAreaM2).toBe(3);
    expect(billing.remnantAreaM2).toBe(1);
    expect(billing.standardAreaM2).toBe(2);
    expect(billing.remnantChargeFactor).toBe(1);

    // Raw cost of 1 m² of 3mm SS400: 1 * 0.003 * 7850 * 30000 = 706,500 VND
    // 3 m² raw = 2,119,500 VND; with 15% markup = 2,437,425 VND
    expect(billing.baseMaterialCost).toBeCloseTo(2119500, 0);
    expect(billing.totalMaterialCost).toBeCloseTo(2437425, 0);
    // Internal workshop savings on 1 m² remnant at 30% scrap value = 70% * 706,500 = 494,550 VND
    expect(billing.workshopRemnantSavings).toBe(494550);
  });

  it('discounts remnant portion when discountRemnantForCustomer is true', () => {
    const nesting: NestingResult = {
      stripWidth: 2459.02,
      stripHeight: 1220,
      utilization: 0.78,
      itemsPlaced: 20,
      placements: [],
      svgPath: '',
      multiBinResult: {
        bins: [],
        totalSheets: 2,
        overallUtilization: 0.78,
        unplacedItemIds: [],
        effectiveSheets: 1.01,
        usableRemnantWidth: 800,
        usableRemnantHeight: 1220,
        remnantSheetsUsed: 1,
        remnantAreaMm2: 1_000_000,
        standardAreaMm2: 2_000_000,
      },
    };

    const billing = computeAssortedMaterialBilling(nesting, mockSteel3mm, 15, {
      discountRemnantForCustomer: true,
      scrapValuePercent: 30,
    });

    // Billable area = 2.0 + 1.0 * 0.30 = 2.30 m²
    expect(billing.billableAreaM2).toBe(2.3);
    expect(billing.remnantChargeFactor).toBe(0.3);
    expect(billing.workshopRemnantSavings).toBe(0);
    // 2.3 m² raw = 2.3 * 706,500 = 1,624,950 VND; +15% markup = 1,868,692.5 VND
    expect(billing.baseMaterialCost).toBeCloseTo(1624950, 0);
    expect(billing.totalMaterialCost).toBeCloseTo(1868692.5, 1);
  });

  it('preserves exact uniform strip pricing when multiBinResult is absent', () => {
    const nesting: NestingResult = {
      stripWidth: 2000,
      stripHeight: 1500,
      utilization: 0.85,
      itemsPlaced: 12,
      placements: [],
      svgPath: '',
    };

    const billing = computeAssortedMaterialBilling(nesting, mockSteel3mm, 10);
    expect(billing.billableAreaM2).toBe(3);
    expect(billing.remnantAreaM2).toBe(0);
    expect(billing.workshopRemnantSavings).toBe(0);
    expect(billing.totalMaterialCost).toBeCloseTo(2119500 * 1.1, 0);
  });
});
