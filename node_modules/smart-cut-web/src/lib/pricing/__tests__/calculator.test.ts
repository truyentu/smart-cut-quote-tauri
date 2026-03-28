/**
 * Pricing Calculator Tests
 *
 * Verify all pricing formulas and calculations
 */

import { describe, it, expect } from '@jest/globals';
import {
  calculateMaterialCost,
  calculateCuttingCost,
  calculatePiercingCost,
  calculateOperationCost,
  calculatePartCost,
  calculateQuoteSummary,
} from '../calculator';
import type {
  Material,
  Operation,
  PartPricingInput,
  PricingSettings,
} from '../types';

// Test material: Thép CT3 3mm
const TEST_MATERIAL: Material = {
  id: 'mat-001',
  name: 'Thép CT3',
  grade: 'CT3',
  thickness: 3, // mm
  pricePerKg: 25000, // VND/kg
  density: 7850, // kg/m³
  cutPricePerMeter: 1000, // VND/m
  pierceCost: 500, // VND/pierce
};

const TEST_PRICING_SETTINGS: PricingSettings = {
  webMarkupPercentage: 20,
  taxRate: 10,
  materialMarkupPercentage: 15,
  defaultShipping: 50000,
};

describe('Pricing Calculator', () => {
  describe('calculateMaterialCost', () => {
    it('should calculate material cost for 100x100mm part', () => {
      // 100x100mm, 3mm thickness, CT3 steel
      const cost = calculateMaterialCost(100, 100, TEST_MATERIAL, 1);

      // Area = 0.01 m²
      // Volume = 0.01 × 0.003 = 0.00003 m³
      // Weight = 0.00003 × 7850 = 0.2355 kg
      // Cost = 0.2355 × 25000 = 5887.5 VND
      expect(cost).toBeCloseTo(5887.5, 1);
    });

    it('should scale with quantity', () => {
      const cost1 = calculateMaterialCost(100, 100, TEST_MATERIAL, 1);
      const cost10 = calculateMaterialCost(100, 100, TEST_MATERIAL, 10);

      expect(cost10).toBeCloseTo(cost1 * 10, 1);
    });

    it('should scale with area', () => {
      const cost100x100 = calculateMaterialCost(100, 100, TEST_MATERIAL, 1);
      const cost200x200 = calculateMaterialCost(200, 200, TEST_MATERIAL, 1);

      // 200x200 is 4x the area of 100x100
      expect(cost200x200).toBeCloseTo(cost100x100 * 4, 1);
    });
  });

  describe('calculateCuttingCost', () => {
    it('should calculate cutting cost for 1000mm length', () => {
      // 1000mm = 1m, 1000 VND/m
      const cost = calculateCuttingCost(1000, 1000, 1);

      expect(cost).toBe(1000);
    });

    it('should convert mm to meters correctly', () => {
      // 500mm = 0.5m
      const cost = calculateCuttingCost(500, 1000, 1);

      expect(cost).toBe(500);
    });

    it('should scale with quantity', () => {
      const cost = calculateCuttingCost(1000, 1000, 5);

      expect(cost).toBe(5000);
    });
  });

  describe('calculatePiercingCost', () => {
    it('should calculate piercing cost', () => {
      const cost = calculatePiercingCost(10, 500, 1);

      expect(cost).toBe(5000); // 10 × 500
    });

    it('should scale with quantity', () => {
      const cost = calculatePiercingCost(10, 500, 5);

      expect(cost).toBe(25000); // 10 × 500 × 5
    });
  });

  describe('calculateOperationCost', () => {
    it('should calculate per_unit operation', () => {
      const operation: Operation = {
        id: 'op-001',
        name: 'Uốn cạnh',
        costType: 'per_unit',
        cost: 10000,
      };

      const cost = calculateOperationCost(operation, { quantity: 5 });

      expect(cost).toBe(50000); // 10000 × 5
    });

    it('should calculate per_area operation', () => {
      const operation: Operation = {
        id: 'op-002',
        name: 'Phủ sơn',
        costType: 'per_area',
        cost: 50000,
      };

      // 200x200mm = 0.04 m², quantity 2
      const area = 200 * 200; // mm²
      const cost = calculateOperationCost(operation, { quantity: 2, area });

      expect(cost).toBeCloseTo(4000, 0); // 0.04 × 50000 × 2
    });

    it('should calculate per_length operation', () => {
      const operation: Operation = {
        id: 'op-003',
        name: 'Hàn',
        costType: 'per_length',
        cost: 5000,
      };

      // 500mm = 0.5m, quantity 3
      const cost = calculateOperationCost(operation, { quantity: 3, length: 500 });

      expect(cost).toBeCloseTo(7500, 0); // 0.5 × 5000 × 3
    });

    it('should calculate time_based operation', () => {
      const operation: Operation = {
        id: 'op-004',
        name: 'Gia công đặc biệt',
        costType: 'time_based',
        cost: 0,
        timeMinutes: 30,
      };

      const cost = calculateOperationCost(operation, {
        quantity: 1,
        hourlyRate: 120000,
      });

      expect(cost).toBe(60000); // (30/60) × 120000
    });
  });

  describe('calculatePartCost', () => {
    it('should calculate complete part cost', () => {
      const part: PartPricingInput = {
        id: 'part-001',
        quantity: 1,
        material: TEST_MATERIAL,
        cutLength: 400, // mm (perimeter of 100x100)
        pierceCount: 1,
        area: 10000, // 100x100 mm²
        boundingBox: {
          width: 100,
          height: 100,
        },
        operations: [],
      };

      const cost = calculatePartCost(part, []);

      expect(cost.breakdown.material).toBeGreaterThan(0);
      expect(cost.breakdown.cutting).toBeGreaterThan(0);
      expect(cost.breakdown.piercing).toBe(500); // 1 × 500
      expect(cost.breakdown.subtotal).toBeGreaterThan(0);
    });

    it('should apply material markup', () => {
      const part: PartPricingInput = {
        id: 'part-001',
        quantity: 1,
        material: TEST_MATERIAL,
        cutLength: 400,
        pierceCount: 1,
        area: 10000,
        boundingBox: { width: 100, height: 100 },
        operations: [],
      };

      const cost = calculatePartCost(part, [], 15);

      // Material markup = materialCost × 15%
      // Note: The markup here is the priceMarkupPercentage applied to subtotal
      expect(cost.breakdown.markup).toBeCloseTo(cost.breakdown.subtotal * 0.15, 1);
    });

    it('should apply price markup', () => {
      const part: PartPricingInput = {
        id: 'part-001',
        quantity: 1,
        material: TEST_MATERIAL,
        cutLength: 400,
        pierceCount: 1,
        area: 10000,
        boundingBox: { width: 100, height: 100 },
        operations: [],
      };

      const cost = calculatePartCost(part, [], 20);

      // Price markup = subtotal × 20%
      expect(cost.breakdown.markup).toBeCloseTo(cost.breakdown.subtotal * 0.2, 1);
    });
  });

  describe('calculateQuoteSummary', () => {
    it('should calculate complete quote with multiple parts', () => {
      const parts: PartPricingInput[] = [
        {
          id: 'part-001',
          quantity: 2,
          material: TEST_MATERIAL,
          cutLength: 400,
          pierceCount: 1,
          area: 10000,
          boundingBox: { width: 100, height: 100 },
          operations: [],
        },
        {
          id: 'part-002',
          quantity: 1,
          material: TEST_MATERIAL,
          cutLength: 600,
          pierceCount: 2,
          area: 20000,
          boundingBox: { width: 100, height: 200 },
          operations: [],
        },
      ];

      const summary = calculateQuoteSummary({
        parts,
        pricingSettings: TEST_PRICING_SETTINGS,
      });

      expect(summary.parts).toHaveLength(2);
      expect(summary.totalMaterialCost).toBeGreaterThan(0);
      expect(summary.totalCuttingCost).toBeGreaterThan(0);
      expect(summary.total).toBeGreaterThan(0);
    });

    it('should apply referral discount', () => {
      const parts: PartPricingInput[] = [
        {
          id: 'part-001',
          quantity: 1,
          material: TEST_MATERIAL,
          cutLength: 400,
          pierceCount: 1,
          area: 10000,
          boundingBox: { width: 100, height: 100 },
          operations: [],
        },
      ];

      const withoutDiscount = calculateQuoteSummary({
        parts,
        pricingSettings: TEST_PRICING_SETTINGS,
      });

      const withDiscount = calculateQuoteSummary({
        parts,
        pricingSettings: TEST_PRICING_SETTINGS,
        referralDiscountPercentage: 10,
      });

      expect(withDiscount.referralDiscount).toBeGreaterThan(0);
      expect(withDiscount.total).toBeLessThan(withoutDiscount.total);
    });

    it('should add shipping cost', () => {
      const parts: PartPricingInput[] = [
        {
          id: 'part-001',
          quantity: 1,
          material: TEST_MATERIAL,
          cutLength: 400,
          pierceCount: 1,
          area: 10000,
          boundingBox: { width: 100, height: 100 },
          operations: [],
        },
      ];

      const summary = calculateQuoteSummary({
        parts,
        pricingSettings: TEST_PRICING_SETTINGS,
        shipping: 100000,
      });

      expect(summary.shipping).toBe(100000);
    });

    it('should calculate tax correctly', () => {
      const parts: PartPricingInput[] = [
        {
          id: 'part-001',
          quantity: 1,
          material: TEST_MATERIAL,
          cutLength: 400,
          pierceCount: 1,
          area: 10000,
          boundingBox: { width: 100, height: 100 },
          operations: [],
        },
      ];

      const summary = calculateQuoteSummary({
        parts,
        pricingSettings: TEST_PRICING_SETTINGS,
      });

      // Tax = (subtotal after markup - discount + shipping) × taxRate
      const taxBase =
        summary.subtotalAfterMarkup - summary.referralDiscount + summary.shipping;
      const expectedTax = taxBase * (TEST_PRICING_SETTINGS.taxRate / 100);

      expect(summary.tax).toBeCloseTo(expectedTax, 0);
    });

    it('should calculate final total correctly', () => {
      const parts: PartPricingInput[] = [
        {
          id: 'part-001',
          quantity: 1,
          material: TEST_MATERIAL,
          cutLength: 400,
          pierceCount: 1,
          area: 10000,
          boundingBox: { width: 100, height: 100 },
          operations: [],
        },
      ];

      const summary = calculateQuoteSummary({
        parts,
        pricingSettings: TEST_PRICING_SETTINGS,
        shipping: 50000,
      });

      // Total = subtotal after markup - discount + shipping + tax
      const expectedTotal =
        summary.subtotalAfterMarkup -
        summary.referralDiscount +
        summary.shipping +
        summary.tax;

      expect(summary.total).toBeCloseTo(expectedTotal, 0);
    });
  });
});
