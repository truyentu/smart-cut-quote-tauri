/**
 * Assorted Multi-Size Sheet & Remnant Material Billing Helper (Phase 5)
 *
 * Separates physical remnant consumption from customer quote pricing:
 * - Default (`discountRemnantForCustomer = false`): Customer is billed standard
 *   sheet rate for total consumed area (after crediting reusable >=300mm offcuts),
 *   and the workshop keeps the extra margin from burning leftover remnants.
 * - Optional (`discountRemnantForCustomer = true`): The remnant portion is billed
 *   at the configured scrap/remnant value percentage (`scrapValuePercent`).
 */

import type { MaterialStock } from '@smart-cut/core/database';
import { calculateMaterialCost } from '../services/pricingServiceV2';
import type { NestingResult } from '../types/quote';

export interface AssortedMaterialBilling {
  /** Billable area charged to customer (m²) */
  billableAreaM2: number;
  /** Equivalent width (mm) at `stripHeight` matching `billableAreaM2` */
  equivalentBillableWidthMm: number;
  /** Physical total consumed area (remnant + standard, after crediting usable offcuts) (m²) */
  totalConsumedAreaM2: number;
  /** Area consumed from remnant sheets (m²) */
  remnantAreaM2: number;
  /** Area consumed from standard / non-remnant sheets (m²) */
  standardAreaM2: number;
  /** Remnant billing factor used (1.0 when workshop keeps margin, or discount factor < 1.0) */
  remnantChargeFactor: number;
  /** Discounted remnant charge percentage (e.g., 50 for 50%) */
  remnantDiscountChargePercent: number;
  /** Base material cost before markup */
  baseMaterialCost: number;
  /** Final material cost including material markup */
  totalMaterialCost: number;
  /** Estimated internal workshop savings when remnants are billed at full price */
  workshopRemnantSavings: number;
}

export function resolveRemnantChargePercent(scrapValuePercent?: number): number {
  if (
    typeof scrapValuePercent === 'number' &&
    Number.isFinite(scrapValuePercent) &&
    scrapValuePercent > 0 &&
    scrapValuePercent < 100
  ) {
    return Math.round(scrapValuePercent);
  }
  return 50;
}

export function computeAssortedMaterialBilling(
  data: NestingResult,
  material: MaterialStock,
  materialMarkupPercent: number,
  options?: {
    discountRemnantForCustomer?: boolean;
    scrapValuePercent?: number;
  }
): AssortedMaterialBilling {
  const markupMultiplier = 1 + (materialMarkupPercent || 0) / 100;
  const discountChargePct = resolveRemnantChargePercent(options?.scrapValuePercent);
  const discountFactor = discountChargePct / 100;
  const discountForCustomer = Boolean(options?.discountRemnantForCustomer);

  const mb = data.multiBinResult;
  let remnantAreaMm2 = 0;
  let standardAreaMm2 = 0;

  if (
    mb &&
    typeof mb.remnantAreaMm2 === 'number' &&
    typeof mb.standardAreaMm2 === 'number' &&
    mb.remnantAreaMm2 + mb.standardAreaMm2 > 0
  ) {
    remnantAreaMm2 = mb.remnantAreaMm2;
    standardAreaMm2 = mb.standardAreaMm2;
  } else if (mb && mb.effectiveSheets && mb.bins.length > 0) {
    standardAreaMm2 = mb.effectiveSheets * mb.bins[0].maxWidth * mb.bins[0].height;
  } else {
    standardAreaMm2 = data.stripWidth * data.stripHeight;
  }

  const remnantAreaM2 = remnantAreaMm2 / 1_000_000;
  const standardAreaM2 = standardAreaMm2 / 1_000_000;
  const totalConsumedAreaM2 = remnantAreaM2 + standardAreaM2;

  const remnantChargeFactor =
    remnantAreaM2 > 0 && discountForCustomer ? discountFactor : 1.0;

  const billableAreaMm2 = standardAreaMm2 + remnantAreaMm2 * remnantChargeFactor;
  const billableAreaM2 = billableAreaMm2 / 1_000_000;

  const safeHeight = data.stripHeight > 0 ? data.stripHeight : 1000;
  const equivalentBillableWidthMm = billableAreaMm2 / safeHeight;

  const baseMaterialCost = calculateMaterialCost(
    equivalentBillableWidthMm,
    safeHeight,
    material,
    1
  );
  const totalMaterialCost = Math.round(baseMaterialCost * markupMultiplier * 100) / 100;

  // Internal savings: if workshop bills full sheet rate for remnant area, the workshop saves
  // `(1 - discountFactor)` of the raw material cost on the remnant portion.
  let workshopRemnantSavings = 0;
  if (remnantAreaMm2 > 0 && !discountForCustomer) {
    const remnantFullRawCost = calculateMaterialCost(
      remnantAreaMm2 / safeHeight,
      safeHeight,
      material,
      1
    );
    workshopRemnantSavings = Math.round(remnantFullRawCost * (1 - discountFactor));
  }

  return {
    billableAreaM2: Math.round(billableAreaM2 * 100) / 100,
    equivalentBillableWidthMm,
    totalConsumedAreaM2: Math.round(totalConsumedAreaM2 * 100) / 100,
    remnantAreaM2: Math.round(remnantAreaM2 * 100) / 100,
    standardAreaM2: Math.round(standardAreaM2 * 100) / 100,
    remnantChargeFactor,
    remnantDiscountChargePercent: discountChargePct,
    baseMaterialCost,
    totalMaterialCost,
    workshopRemnantSavings,
  };
}
