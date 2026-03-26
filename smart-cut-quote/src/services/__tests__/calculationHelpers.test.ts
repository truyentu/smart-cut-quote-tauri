import { describe, it, expect } from 'vitest';
import {
  calculatePartWeight,
  formatWeight,
  calculateCuttingTime,
  formatCuttingTime,
  applyVolumeDiscount,
  type DiscountTier,
} from '../calculationHelpers';

// ─── Material constants for realistic tests ─────────────────────────
const STEEL_DENSITY = 7850; // kg/m³
const STAINLESS_DENSITY = 7930; // kg/m³
const ALUMINIUM_DENSITY = 2700; // kg/m³

// =====================================================================
// calculatePartWeight
// =====================================================================
describe('calculatePartWeight', () => {
  describe('basic formula verification', () => {
    it('returns correct weight for 1 m² × 1 mm × 7850 kg/m³ steel', () => {
      // 1_000_000 mm² = 1 m², 1 mm = 0.001 m → volume = 0.001 m³
      // weight = 0.001 × 7850 = 7.85 kg
      const result = calculatePartWeight(1_000_000, 1, STEEL_DENSITY);
      expect(result).toBeCloseTo(7.85, 6);
    });

    it('returns correct weight for unit cube (1m³) equivalent', () => {
      // 1_000_000 mm² area, 1000 mm thick → 1 m³
      const result = calculatePartWeight(1_000_000, 1000, STEEL_DENSITY);
      expect(result).toBeCloseTo(7850, 4);
    });

    it('returns 0 when area is 0', () => {
      expect(calculatePartWeight(0, 10, STEEL_DENSITY)).toBe(0);
    });

    it('returns 0 when thickness is 0', () => {
      expect(calculatePartWeight(50000, 0, STEEL_DENSITY)).toBe(0);
    });

    it('returns 0 when density is 0', () => {
      expect(calculatePartWeight(50000, 10, 0)).toBe(0);
    });
  });

  describe('realistic industrial parts – steel (7850)', () => {
    it('small bracket: 100×50mm plate, 3mm thick', () => {
      // area = 100 × 50 = 5000 mm²
      // weight = (5000/1e6) × (3/1000) × 7850 = 0.005 × 0.003 × 7850 = 0.11775 kg
      const result = calculatePartWeight(5000, 3, STEEL_DENSITY);
      expect(result).toBeCloseTo(0.11775, 6);
    });

    it('medium plate: 500×300mm, 6mm thick', () => {
      // area = 150_000 mm²
      // weight = (150_000/1e6) × (6/1000) × 7850 = 7.065 kg
      const result = calculatePartWeight(150_000, 6, STEEL_DENSITY);
      expect(result).toBeCloseTo(7.065, 4);
    });

    it('large sheet: 1500×3000mm, 10mm thick', () => {
      // area = 4_500_000 mm²
      // weight = (4_500_000/1e6) × (10/1000) × 7850 = 353.25 kg
      const result = calculatePartWeight(4_500_000, 10, STEEL_DENSITY);
      expect(result).toBeCloseTo(353.25, 4);
    });
  });

  describe('realistic industrial parts – aluminium (2700)', () => {
    it('aluminium panel: 400×200mm, 2mm thick', () => {
      // area = 80_000 mm²
      // weight = (80_000/1e6) × (2/1000) × 2700 = 0.432 kg
      const result = calculatePartWeight(80_000, 2, ALUMINIUM_DENSITY);
      expect(result).toBeCloseTo(0.432, 6);
    });

    it('aluminium sheet: 1000×2000mm, 5mm thick', () => {
      // area = 2_000_000 mm²
      // weight = 2 × 0.005 × 2700 = 27 kg
      const result = calculatePartWeight(2_000_000, 5, ALUMINIUM_DENSITY);
      expect(result).toBeCloseTo(27, 4);
    });
  });

  describe('realistic industrial parts – stainless steel (7930)', () => {
    it('stainless flange: 200×200mm, 8mm thick', () => {
      // area = 40_000 mm²
      // weight = (40_000/1e6) × (8/1000) × 7930 = 2.5376 kg
      const result = calculatePartWeight(40_000, 8, STAINLESS_DENSITY);
      expect(result).toBeCloseTo(2.5376, 4);
    });
  });

  describe('edge cases', () => {
    it('handles very small area (1 mm²)', () => {
      const result = calculatePartWeight(1, 1, STEEL_DENSITY);
      // (1/1e6) × (1/1000) × 7850 = 7.85e-6 kg
      expect(result).toBeCloseTo(7.85e-6, 10);
    });

    it('handles very large area', () => {
      // 6000×12000mm sheet = 72_000_000 mm²
      const result = calculatePartWeight(72_000_000, 25, STEEL_DENSITY);
      // (72/1) × (25/1000) × 7850 = 72 × 0.025 × 7850 = 14_130 kg
      expect(result).toBeCloseTo(14_130, 2);
    });

    it('negative area returns negative weight (no guard)', () => {
      // The function does not guard against negatives; it applies the formula
      const result = calculatePartWeight(-1000, 5, STEEL_DENSITY);
      expect(result).toBeLessThan(0);
    });

    it('negative thickness returns negative weight (no guard)', () => {
      const result = calculatePartWeight(1000, -5, STEEL_DENSITY);
      expect(result).toBeLessThan(0);
    });

    it('fractional thickness (0.5mm thin sheet)', () => {
      const result = calculatePartWeight(100_000, 0.5, STEEL_DENSITY);
      // (0.1) × (0.0005) × 7850 = 0.3925 kg
      expect(result).toBeCloseTo(0.3925, 6);
    });
  });
});

// =====================================================================
// formatWeight
// =====================================================================
describe('formatWeight', () => {
  describe('zero and negative', () => {
    it('returns "0 g" for 0', () => {
      expect(formatWeight(0)).toBe('0 g');
    });

    it('returns "0 g" for negative weight', () => {
      expect(formatWeight(-5)).toBe('0 g');
    });

    it('returns "0 g" for very small negative', () => {
      expect(formatWeight(-0.001)).toBe('0 g');
    });
  });

  describe('kilogram range (≥ 1 kg)', () => {
    it('formats exactly 1 kg', () => {
      expect(formatWeight(1)).toBe('1.0 kg');
    });

    it('formats 2.5 kg', () => {
      expect(formatWeight(2.5)).toBe('2.5 kg');
    });

    it('formats large weight 353.25 kg', () => {
      expect(formatWeight(353.25)).toBe('353.3 kg');
    });

    it('rounds to 1 decimal place', () => {
      expect(formatWeight(7.849)).toBe('7.8 kg');
      expect(formatWeight(7.851)).toBe('7.9 kg');
    });

    it('formats 1000 kg', () => {
      expect(formatWeight(1000)).toBe('1000.0 kg');
    });
  });

  describe('gram range (> 0 and < 1 kg)', () => {
    it('formats 0.5 kg as 500 g', () => {
      expect(formatWeight(0.5)).toBe('500 g');
    });

    it('formats 0.35 kg as 350 g', () => {
      expect(formatWeight(0.35)).toBe('350 g');
    });

    it('formats 0.001 kg as 1 g', () => {
      expect(formatWeight(0.001)).toBe('1 g');
    });

    it('formats very small weight 0.0001 kg as 0 g (rounds to 0)', () => {
      expect(formatWeight(0.0001)).toBe('0 g');
    });

    it('formats 0.999 kg as 999 g (just under 1 kg)', () => {
      expect(formatWeight(0.999)).toBe('999 g');
    });

    it('formats 0.9999 kg as 1000 g', () => {
      // 0.9999 × 1000 = 999.9 → toFixed(0) → "1000"
      expect(formatWeight(0.9999)).toBe('1000 g');
    });
  });

  describe('boundary at exactly 1 kg', () => {
    it('0.9999999 is in gram range', () => {
      // Just below 1 → gram format
      const result = formatWeight(0.9999999);
      // 0.9999999 < 1, so gram path: 0.9999999 * 1000 = 999.9999 → "1000 g"
      expect(result).toBe('1000 g');
    });

    it('1.0 is in kg range', () => {
      expect(formatWeight(1.0)).toBe('1.0 kg');
    });

    it('1.04 rounds to 1.0 kg', () => {
      expect(formatWeight(1.04)).toBe('1.0 kg');
    });

    it('1.05 rounds to 1.1 kg', () => {
      // toFixed(1) rounding
      expect(formatWeight(1.05)).toBe('1.1 kg');
    });
  });
});

// =====================================================================
// calculateCuttingTime
// =====================================================================
describe('calculateCuttingTime', () => {
  describe('basic formula verification', () => {
    it('simple case: 1000mm at 1 m/min, no pierces, qty 1', () => {
      // 1000mm = 1m, speed = 1 m/min → 1 min cutting, 0 pierce time
      expect(calculateCuttingTime(1000, 1, 0, 0, 1)).toBeCloseTo(1, 6);
    });

    it('includes pierce time correctly', () => {
      // 1000mm at 1m/min = 1 min cutting + 2 pierces × 3s / 60 = 0.1 min
      // total = 1.1 min × 1 qty
      expect(calculateCuttingTime(1000, 1, 2, 3, 1)).toBeCloseTo(1.1, 6);
    });

    it('multiplies by quantity', () => {
      const singlePart = calculateCuttingTime(1000, 1, 2, 3, 1);
      const tenParts = calculateCuttingTime(1000, 1, 2, 3, 10);
      expect(tenParts).toBeCloseTo(singlePart * 10, 6);
    });
  });

  describe('speed ≤ 0 guard', () => {
    it('returns 0 when speed is 0', () => {
      expect(calculateCuttingTime(1000, 0, 2, 3, 5)).toBe(0);
    });

    it('returns 0 when speed is negative', () => {
      expect(calculateCuttingTime(1000, -5, 2, 3, 5)).toBe(0);
    });
  });

  describe('realistic laser cutting scenarios', () => {
    it('steel 3mm: 2000mm contour, 5m/min, 4 pierces × 0.5s, qty 10', () => {
      // lengthM = 2, perPart = (2/5) + (4×0.5/60) = 0.4 + 0.0333 = 0.4333 min
      // total = 0.4333 × 10 = 4.333 min
      const result = calculateCuttingTime(2000, 5, 4, 0.5, 10);
      expect(result).toBeCloseTo(4.3333, 3);
    });

    it('stainless 6mm: 5000mm contour, 2.5m/min, 8 pierces × 1.5s, qty 5', () => {
      // lengthM = 5, perPart = (5/2.5) + (8×1.5/60) = 2 + 0.2 = 2.2 min
      // total = 2.2 × 5 = 11 min
      const result = calculateCuttingTime(5000, 2.5, 8, 1.5, 5);
      expect(result).toBeCloseTo(11, 4);
    });

    it('aluminium 2mm: 800mm contour, 8m/min, 2 pierces × 0.3s, qty 100', () => {
      // lengthM = 0.8, perPart = (0.8/8) + (2×0.3/60) = 0.1 + 0.01 = 0.11 min
      // total = 0.11 × 100 = 11 min
      const result = calculateCuttingTime(800, 8, 2, 0.3, 100);
      expect(result).toBeCloseTo(11, 4);
    });

    it('thick steel 20mm: 3000mm contour, 0.8m/min, 3 pierces × 5s, qty 2', () => {
      // lengthM = 3, perPart = (3/0.8) + (3×5/60) = 3.75 + 0.25 = 4.0 min
      // total = 4.0 × 2 = 8.0 min
      const result = calculateCuttingTime(3000, 0.8, 3, 5, 2);
      expect(result).toBeCloseTo(8, 4);
    });
  });

  describe('edge cases', () => {
    it('zero length returns only pierce time', () => {
      // perPart = (0/5) + (3×2/60) = 0.1 min × 1 = 0.1 min
      expect(calculateCuttingTime(0, 5, 3, 2, 1)).toBeCloseTo(0.1, 6);
    });

    it('zero pierce count returns only cutting time', () => {
      // perPart = (1000/1000 / 2) + 0 = 0.5 min × 1 = 0.5
      expect(calculateCuttingTime(1000, 2, 0, 10, 1)).toBeCloseTo(0.5, 6);
    });

    it('zero pierce time with pierces returns only cutting time', () => {
      expect(calculateCuttingTime(1000, 2, 5, 0, 1)).toBeCloseTo(0.5, 6);
    });

    it('quantity of 0 returns 0', () => {
      expect(calculateCuttingTime(1000, 2, 3, 1, 0)).toBe(0);
    });

    it('very high speed gives very short time', () => {
      // 1000mm at 100 m/min = 0.01 min
      const result = calculateCuttingTime(1000, 100, 0, 0, 1);
      expect(result).toBeCloseTo(0.01, 6);
    });

    it('very long cut path', () => {
      // 50_000mm (50m) at 3m/min, no pierce, qty 1 → 16.667 min
      const result = calculateCuttingTime(50_000, 3, 0, 0, 1);
      expect(result).toBeCloseTo(16.6667, 3);
    });
  });
});

// =====================================================================
// formatCuttingTime
// =====================================================================
describe('formatCuttingTime', () => {
  describe('less than 1 minute', () => {
    it('returns "< 1m" for 0', () => {
      expect(formatCuttingTime(0)).toBe('< 1m');
    });

    it('returns "< 1m" for 0.5', () => {
      expect(formatCuttingTime(0.5)).toBe('< 1m');
    });

    it('returns "< 1m" for 0.99', () => {
      expect(formatCuttingTime(0.99)).toBe('< 1m');
    });

    it('returns "< 1m" for negative value', () => {
      expect(formatCuttingTime(-5)).toBe('< 1m');
    });
  });

  describe('minutes only (< 60)', () => {
    it('formats 1 minute', () => {
      expect(formatCuttingTime(1)).toBe('1m');
    });

    it('formats 30 minutes', () => {
      expect(formatCuttingTime(30)).toBe('30m');
    });

    it('formats 59.4 → 59m (rounds minutes within hour)', () => {
      // hrs = floor(59.4/60) = 0, mins = round(59.4 % 60) = round(59.4) = 59
      expect(formatCuttingTime(59.4)).toBe('59m');
    });

    it('rounds 1.5 to 2m', () => {
      // hrs = floor(1.5/60) = 0, mins = round(1.5 % 60) = round(1.5) = 2
      expect(formatCuttingTime(1.5)).toBe('2m');
    });

    it('formats 45.3 → 45m', () => {
      expect(formatCuttingTime(45.3)).toBe('45m');
    });
  });

  describe('hours only (exact hours)', () => {
    it('formats exactly 60 minutes as 1h', () => {
      expect(formatCuttingTime(60)).toBe('1h');
    });

    it('formats exactly 120 minutes as 2h', () => {
      expect(formatCuttingTime(120)).toBe('2h');
    });

    it('formats exactly 480 minutes as 8h (full work day)', () => {
      expect(formatCuttingTime(480)).toBe('8h');
    });
  });

  describe('hours and minutes', () => {
    it('formats 61 minutes as 1h 1m', () => {
      expect(formatCuttingTime(61)).toBe('1h 1m');
    });

    it('formats 90 minutes as 1h 30m', () => {
      expect(formatCuttingTime(90)).toBe('1h 30m');
    });

    it('formats 125.5 → 2h 6m', () => {
      // hrs = floor(125.5/60) = 2, mins = round(125.5 % 60) = round(5.5) = 6
      expect(formatCuttingTime(125.5)).toBe('2h 6m');
    });

    it('formats 185 → 3h 5m', () => {
      expect(formatCuttingTime(185)).toBe('3h 5m');
    });
  });

  describe('boundary at 59.5 minutes', () => {
    it('59.5 minutes → hrs=0, mins=round(59.5)=60 → shows 60m', () => {
      // This is an interesting edge: hrs=0, mins=round(59.5%60)=round(59.5)=60
      // The function returns "60m" because hrs===0
      const result = formatCuttingTime(59.5);
      expect(result).toBe('60m');
    });
  });

  describe('large values', () => {
    it('formats 1440 minutes (24h) as 24h', () => {
      expect(formatCuttingTime(1440)).toBe('24h');
    });

    it('formats 1500 minutes as 25h 0m → 25h', () => {
      expect(formatCuttingTime(1500)).toBe('25h');
    });

    it('formats 1501 minutes as 25h 1m', () => {
      expect(formatCuttingTime(1501)).toBe('25h 1m');
    });
  });
});

// =====================================================================
// applyVolumeDiscount
// =====================================================================
describe('applyVolumeDiscount', () => {
  const standardTiers: DiscountTier[] = [
    { minQty: 10, discountPercent: 5 },
    { minQty: 50, discountPercent: 10 },
    { minQty: 100, discountPercent: 15 },
    { minQty: 500, discountPercent: 20 },
  ];

  describe('tier selection logic', () => {
    it('no discount when quantity below all tiers', () => {
      const result = applyVolumeDiscount(100, 5, standardTiers);
      expect(result).toEqual({
        unitPrice: 100,
        discountPercent: 0,
        tierLabel: '',
      });
    });

    it('picks the first tier at exact minQty boundary', () => {
      const result = applyVolumeDiscount(100, 10, standardTiers);
      expect(result.discountPercent).toBe(5);
      expect(result.unitPrice).toBeCloseTo(95, 6);
      expect(result.tierLabel).toBe('10+ → -5%');
    });

    it('picks the 50+ tier for qty 50', () => {
      const result = applyVolumeDiscount(100, 50, standardTiers);
      expect(result.discountPercent).toBe(10);
      expect(result.unitPrice).toBeCloseTo(90, 6);
      expect(result.tierLabel).toBe('50+ → -10%');
    });

    it('picks the 100+ tier for qty 100', () => {
      const result = applyVolumeDiscount(100, 100, standardTiers);
      expect(result.discountPercent).toBe(15);
      expect(result.unitPrice).toBeCloseTo(85, 6);
      expect(result.tierLabel).toBe('100+ → -15%');
    });

    it('picks the 500+ tier for qty 500', () => {
      const result = applyVolumeDiscount(100, 500, standardTiers);
      expect(result.discountPercent).toBe(20);
      expect(result.unitPrice).toBeCloseTo(80, 6);
      expect(result.tierLabel).toBe('500+ → -20%');
    });

    it('picks highest applicable tier for qty between tiers (qty=75)', () => {
      const result = applyVolumeDiscount(100, 75, standardTiers);
      // qty 75 ≥ 50 but < 100 → 50+ tier (10%)
      expect(result.discountPercent).toBe(10);
      expect(result.unitPrice).toBeCloseTo(90, 6);
    });

    it('picks highest tier for qty far above all tiers (qty=10000)', () => {
      const result = applyVolumeDiscount(100, 10000, standardTiers);
      expect(result.discountPercent).toBe(20);
      expect(result.unitPrice).toBeCloseTo(80, 6);
    });
  });

  describe('empty and single-tier lists', () => {
    it('returns base price when tiers is empty', () => {
      const result = applyVolumeDiscount(200, 100, []);
      expect(result).toEqual({
        unitPrice: 200,
        discountPercent: 0,
        tierLabel: '',
      });
    });

    it('works with a single tier – below', () => {
      const result = applyVolumeDiscount(50, 5, [{ minQty: 10, discountPercent: 5 }]);
      expect(result.discountPercent).toBe(0);
      expect(result.unitPrice).toBe(50);
    });

    it('works with a single tier – at boundary', () => {
      const result = applyVolumeDiscount(50, 10, [{ minQty: 10, discountPercent: 5 }]);
      expect(result.discountPercent).toBe(5);
      expect(result.unitPrice).toBeCloseTo(47.5, 6);
    });

    it('works with a single tier – above', () => {
      const result = applyVolumeDiscount(50, 100, [{ minQty: 10, discountPercent: 5 }]);
      expect(result.discountPercent).toBe(5);
      expect(result.unitPrice).toBeCloseTo(47.5, 6);
    });
  });

  describe('unsorted input tiers', () => {
    it('correctly handles tiers given in random order', () => {
      const shuffledTiers: DiscountTier[] = [
        { minQty: 100, discountPercent: 15 },
        { minQty: 10, discountPercent: 5 },
        { minQty: 500, discountPercent: 20 },
        { minQty: 50, discountPercent: 10 },
      ];
      const result = applyVolumeDiscount(100, 75, shuffledTiers);
      expect(result.discountPercent).toBe(10);
      expect(result.unitPrice).toBeCloseTo(90, 6);
    });

    it('correctly handles reverse-sorted tiers', () => {
      const reverseTiers: DiscountTier[] = [
        { minQty: 500, discountPercent: 20 },
        { minQty: 100, discountPercent: 15 },
        { minQty: 50, discountPercent: 10 },
        { minQty: 10, discountPercent: 5 },
      ];
      const result = applyVolumeDiscount(100, 200, reverseTiers);
      expect(result.discountPercent).toBe(15);
    });
  });

  describe('price calculation accuracy', () => {
    it('calculates exact unit price with 5% discount', () => {
      const result = applyVolumeDiscount(200, 15, standardTiers);
      // 200 × (1 - 5/100) = 200 × 0.95 = 190
      expect(result.unitPrice).toBe(190);
    });

    it('calculates exact unit price with 20% discount', () => {
      const result = applyVolumeDiscount(200, 500, standardTiers);
      // 200 × 0.80 = 160
      expect(result.unitPrice).toBe(160);
    });

    it('handles fractional base prices correctly', () => {
      const result = applyVolumeDiscount(33.33, 50, standardTiers);
      // 33.33 × 0.90 = 29.997
      expect(result.unitPrice).toBeCloseTo(29.997, 6);
    });

    it('handles very large base price', () => {
      const result = applyVolumeDiscount(99_999.99, 100, standardTiers);
      // 99_999.99 × 0.85 = 84_999.9915
      expect(result.unitPrice).toBeCloseTo(84_999.9915, 4);
    });
  });

  describe('tier label format', () => {
    it('produces correct label format for 10+ tier', () => {
      const result = applyVolumeDiscount(100, 10, standardTiers);
      expect(result.tierLabel).toBe('10+ → -5%');
    });

    it('produces correct label format for 500+ tier', () => {
      const result = applyVolumeDiscount(100, 500, standardTiers);
      expect(result.tierLabel).toBe('500+ → -20%');
    });

    it('returns empty string for no tier match', () => {
      const result = applyVolumeDiscount(100, 1, standardTiers);
      expect(result.tierLabel).toBe('');
    });
  });

  describe('edge cases', () => {
    it('quantity of 0 gets no discount', () => {
      const result = applyVolumeDiscount(100, 0, standardTiers);
      expect(result.discountPercent).toBe(0);
    });

    it('quantity of 1 below all tiers gets no discount', () => {
      const result = applyVolumeDiscount(100, 1, standardTiers);
      expect(result.discountPercent).toBe(0);
    });

    it('base price of 0 results in 0 unit price regardless of discount', () => {
      const result = applyVolumeDiscount(0, 100, standardTiers);
      expect(result.unitPrice).toBe(0);
      expect(result.discountPercent).toBe(15);
    });

    it('100% discount tier results in 0 unit price', () => {
      const fullDiscountTiers: DiscountTier[] = [
        { minQty: 1, discountPercent: 100 },
      ];
      const result = applyVolumeDiscount(50, 1, fullDiscountTiers);
      expect(result.unitPrice).toBe(0);
      expect(result.discountPercent).toBe(100);
    });

    it('tier with minQty = 1 applies to all quantities ≥ 1', () => {
      const tiers: DiscountTier[] = [
        { minQty: 1, discountPercent: 2 },
        { minQty: 50, discountPercent: 10 },
      ];
      const result = applyVolumeDiscount(100, 3, tiers);
      expect(result.discountPercent).toBe(2);
      expect(result.unitPrice).toBeCloseTo(98, 6);
    });

    it('does not mutate the original tiers array', () => {
      const originalTiers: DiscountTier[] = [
        { minQty: 10, discountPercent: 5 },
        { minQty: 50, discountPercent: 10 },
      ];
      const tiersCopy = JSON.parse(JSON.stringify(originalTiers));
      applyVolumeDiscount(100, 25, originalTiers);
      expect(originalTiers).toEqual(tiersCopy);
    });
  });
});
