/**
 * Calculation Helpers
 * Shared utility functions for weight, cutting time, and volume discount
 */

/**
 * Calculate part weight from geometry and material properties
 * Weight = Area(m²) × Thickness(m) × Density(kg/m³)
 *
 * @param areaMm2 - Part area in square millimeters (from DXF metadata)
 * @param thicknessMm - Material thickness in millimeters
 * @param densityKgM3 - Material density in kg/m³ (e.g., steel=7850, stainless=7930, aluminium=2700)
 * @returns Weight in kg
 */
export function calculatePartWeight(
  areaMm2: number,
  thicknessMm: number,
  densityKgM3: number
): number {
  const areaM2 = areaMm2 / 1_000_000;
  const thicknessM = thicknessMm / 1000;
  return areaM2 * thicknessM * densityKgM3;
}

/**
 * Format weight to human-readable string
 * e.g., 2.5 → "2.5 kg", 0.35 → "350 g"
 */
export function formatWeight(weightKg: number): string {
  if (weightKg <= 0) return '0 g';
  if (weightKg >= 1) return `${weightKg.toFixed(1)} kg`;
  return `${(weightKg * 1000).toFixed(0)} g`;
}

/**
 * Calculate estimated cutting time
 * Time = CuttingLength(m) / CuttingSpeed(m/min) + PierceCount × PierceTime(s) / 60
 *
 * @param cuttingLengthMm - Total cutting path length in mm
 * @param cuttingSpeedMMin - Machine cutting speed in meters/minute
 * @param pierceCount - Number of pierces (holes + contour starts)
 * @param pierceTimeSec - Time per pierce in seconds
 * @param quantity - Number of parts
 * @returns Estimated time in minutes
 */
export function calculateCuttingTime(
  cuttingLengthMm: number,
  cuttingSpeedMMin: number,
  pierceCount: number,
  pierceTimeSec: number,
  quantity: number
): number {
  if (cuttingSpeedMMin <= 0) return 0;
  const cuttingLengthM = cuttingLengthMm / 1000;
  const perPart = (cuttingLengthM / cuttingSpeedMMin) + (pierceCount * pierceTimeSec / 60);
  return perPart * quantity;
}

/**
 * Format time in minutes to human readable string
 * e.g., 125.5 → "2h 5m", 0.5 → "< 1m"
 */
export function formatCuttingTime(minutes: number): string {
  if (minutes < 1) return '< 1m';
  const hrs = Math.floor(minutes / 60);
  const mins = Math.round(minutes % 60);
  if (hrs === 0) return `${mins}m`;
  if (mins === 0) return `${hrs}h`;
  return `${hrs}h ${mins}m`;
}

/**
 * Volume Discount Tier definition
 */
export interface DiscountTier {
  minQty: number;
  discountPercent: number;
}

/**
 * Calculate volume discount tier price
 * Returns the applicable unit price based on quantity tiers
 *
 * @param baseUnitPrice - Base price per unit
 * @param quantity - Order quantity
 * @param tiers - Discount tiers sorted by minQty ascending
 * @returns Discounted unit price, applied discount, and tier label
 */
export function applyVolumeDiscount(
  baseUnitPrice: number,
  quantity: number,
  tiers: DiscountTier[]
): { unitPrice: number; discountPercent: number; tierLabel: string } {
  // Find the highest tier that applies
  const sortedTiers = [...tiers].sort((a, b) => b.minQty - a.minQty);
  for (const tier of sortedTiers) {
    if (quantity >= tier.minQty) {
      return {
        unitPrice: baseUnitPrice * (1 - tier.discountPercent / 100),
        discountPercent: tier.discountPercent,
        tierLabel: `${tier.minQty}+ → -${tier.discountPercent}%`,
      };
    }
  }
  return { unitPrice: baseUnitPrice, discountPercent: 0, tierLabel: '' };
}
