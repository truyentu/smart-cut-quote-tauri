/**
 * Pricing Calculator - Web App Version
 *
 * Simplified version ported from desktop pricingServiceV2.ts
 * Uses workshop settings instead of local database
 */

import type {
  Material,
  Operation,
  PricingSettings,
  CostBreakdown,
  PartPricingInput,
  PartCost,
  QuoteSummary,
  CalculationParams,
  SmallHoleSettings,
} from './types';

/**
 * Calculate material cost using bounding box
 * Formula: Volume(m³) = Area(m²) × Thickness(m)
 *          Weight(kg) = Volume(m³) × Density(kg/m³)
 *          Cost = Weight(kg) × Price per kg
 */
export function calculateMaterialCost(
  width: number, // mm
  height: number, // mm
  material: Material,
  quantity: number = 1
): number {
  // Convert mm² to m²
  const areaM2 = (width * height) / 1_000_000;

  // Convert thickness mm to m
  const thicknessM = material.thickness / 1000;

  // Calculate volume (m³)
  const volumeM3 = areaM2 * thicknessM;

  // Calculate weight (kg)
  const weightKg = volumeM3 * material.density;

  // Calculate cost
  const cost = weightKg * material.pricePerKg * quantity;

  return Math.round(cost * 100) / 100;
}

/**
 * Calculate cutting cost (length-based)
 * Formula: Cutting Cost = Cut Length (m) × Price Per Meter ($/m) × Quantity
 */
export function calculateCuttingCost(
  cutLength: number, // mm
  cutPricePerMeter: number, // $/m
  quantity: number = 1
): number {
  // Convert mm to meters
  const cutLengthM = cutLength / 1000;

  // Calculate cost
  const cost = cutLengthM * cutPricePerMeter * quantity;

  return Math.round(cost * 100) / 100;
}

/**
 * Calculate piercing cost
 * Formula: Piercing Cost = Pierce Count × Cost Per Pierce × Quantity
 */
export function calculatePiercingCost(
  pierceCount: number,
  pierceCost: number,
  quantity: number = 1
): number {
  const cost = pierceCount * pierceCost * quantity;
  return Math.round(cost * 100) / 100;
}

/**
 * Calculate operation cost based on type
 */
export function calculateOperationCost(
  operation: Operation,
  params: {
    quantity: number;
    area?: number; // mm²
    length?: number; // mm
    count?: number;
    hourlyRate?: number;
  }
): number {
  let cost = 0;

  switch (operation.costType) {
    case 'per_unit':
      cost = operation.cost * params.quantity;
      break;

    case 'per_area':
      // Convert mm² to m²
      const areaM2 = (params.area || 0) / 1_000_000;
      cost = operation.cost * areaM2 * params.quantity;
      break;

    case 'per_length':
      // Convert mm to m
      const lengthM = (params.length || 0) / 1000;
      cost = operation.cost * lengthM * params.quantity;
      break;

    case 'per_count':
      cost = operation.cost * (params.count || 0) * params.quantity;
      break;

    case 'time_based':
      if (operation.timeMinutes && params.hourlyRate) {
        const hours = operation.timeMinutes / 60;
        cost = hours * params.hourlyRate * params.quantity;
      }
      break;
  }

  return Math.round(cost * 100) / 100;
}

/**
 * Calculate total operations cost
 */
export function calculateOperationsCost(
  operationNames: string[],
  allOperations: Operation[],
  params: {
    quantity: number;
    area?: number;
    length?: number;
    count?: number;
    hourlyRate?: number;
  }
): number {
  let totalCost = 0;

  operationNames.forEach((opName) => {
    const operation = allOperations.find(
      (op) => op.name.toLowerCase() === opName.toLowerCase()
    );

    if (operation) {
      totalCost += calculateOperationCost(operation, params);
    }
  });

  return Math.round(totalCost * 100) / 100;
}

/**
 * Calculate small hole surcharge
 * Small holes (perimeter below threshold) cause more wear on cutting head
 * First N holes per part are free, rest get surcharge
 */
export function calculateSmallHoleSurcharge(
  holeDetails: { perimeter: number }[] | undefined,
  threshold: number,
  freeCount: number,
  surchargePerHole: number,
  quantity: number
): { surcharge: number; smallHoleCount: number; chargedCount: number } {
  if (!holeDetails || holeDetails.length === 0 || threshold <= 0) {
    return { surcharge: 0, smallHoleCount: 0, chargedCount: 0 };
  }

  const smallHoleCount = holeDetails.filter((h) => h.perimeter < threshold).length;
  const chargedCount = Math.max(0, smallHoleCount - freeCount);
  const surcharge = Math.round(chargedCount * surchargePerHole * quantity * 100) / 100;

  return { surcharge, smallHoleCount, chargedCount };
}

/**
 * Calculate complete cost breakdown for a single part
 */
export function calculatePartCost(
  part: PartPricingInput,
  allOperations: Operation[] = [],
  priceMarkupPercentage: number = 20,
  smallHoleSettings?: SmallHoleSettings
): PartCost {
  // 1. Material cost
  const materialCost = part.boundingBox
    ? calculateMaterialCost(
        part.boundingBox.width,
        part.boundingBox.height,
        part.material,
        part.quantity
      )
    : 0;

  // 2. Cutting cost
  const cuttingCost = part.material.cutPricePerMeter
    ? calculateCuttingCost(
        part.cutLength,
        part.material.cutPricePerMeter,
        part.quantity
      )
    : 0;

  // 3. Piercing cost
  const piercingCost = part.material.pierceCost
    ? calculatePiercingCost(
        part.pierceCount,
        part.material.pierceCost,
        part.quantity
      )
    : 0;

  // 4. Operations cost
  const operationsCost = part.operations
    ? calculateOperationsCost(part.operations, allOperations, {
        quantity: part.quantity,
        area: part.area,
        length: part.cutLength,
        count: part.pierceCount,
      })
    : 0;

  // 5. Small hole surcharge
  const smallHoleResult = smallHoleSettings
    ? calculateSmallHoleSurcharge(
        part.holeDetails,
        smallHoleSettings.threshold,
        smallHoleSettings.freeCount,
        smallHoleSettings.surchargePerHole,
        part.quantity
      )
    : { surcharge: 0, smallHoleCount: 0, chargedCount: 0 };

  // 6. Subtotal (before markup)
  const subtotal = materialCost + cuttingCost + piercingCost + operationsCost + smallHoleResult.surcharge;

  // 7. Markup
  const markup = (subtotal * priceMarkupPercentage) / 100;

  // 8. Unit cost (after markup)
  const unitCost = (subtotal + markup) / (part.quantity || 1);

  // 9. Total cost
  const totalCost = subtotal + markup;

  return {
    partId: part.id,
    quantity: part.quantity,
    breakdown: {
      material: materialCost,
      cutting: cuttingCost,
      piercing: piercingCost,
      operations: operationsCost,
      smallHoleSurcharge: smallHoleResult.surcharge,
      subtotal,
      markup,
      unitCost,
      totalCost,
    },
  };
}

/**
 * Calculate complete quote summary
 */
export function calculateQuoteSummary(
  params: CalculationParams
): QuoteSummary {
  const {
    parts,
    pricingSettings,
    allOperations = [],
    referralDiscountPercentage = 0,
    shipping = 0,
    smallHoleSettings,
  } = params;

  // Calculate cost for each part
  const partCosts = parts.map((part) =>
    calculatePartCost(
      part,
      allOperations,
      pricingSettings.webMarkupPercentage,
      smallHoleSettings
    )
  );

  // Sum up totals
  const totalMaterialCost = partCosts.reduce(
    (sum, p) => sum + p.breakdown.material,
    0
  );
  const totalCuttingCost = partCosts.reduce(
    (sum, p) => sum + p.breakdown.cutting,
    0
  );
  const totalPiercingCost = partCosts.reduce(
    (sum, p) => sum + p.breakdown.piercing,
    0
  );
  const totalOperationsCost = partCosts.reduce(
    (sum, p) => sum + p.breakdown.operations,
    0
  );
  const totalSmallHoleSurcharge = partCosts.reduce(
    (sum, p) => sum + p.breakdown.smallHoleSurcharge,
    0
  );

  // Subtotal before markups
  const subtotal =
    totalMaterialCost +
    totalCuttingCost +
    totalPiercingCost +
    totalOperationsCost +
    totalSmallHoleSurcharge;

  // Material markup
  const materialMarkupAmount =
    (totalMaterialCost * pricingSettings.materialMarkupPercentage) / 100;

  // Price markup (already included in partCosts)
  const priceMarkupAmount = partCosts.reduce(
    (sum, p) => sum + p.breakdown.markup,
    0
  );

  // Subtotal after markups
  const subtotalAfterMarkup = subtotal + materialMarkupAmount + priceMarkupAmount;

  // Referral discount
  const referralDiscount =
    (subtotalAfterMarkup * referralDiscountPercentage) / 100;

  // After discount
  const afterDiscount = subtotalAfterMarkup - referralDiscount;

  // Shipping
  const shippingCost = shipping || pricingSettings.defaultShipping || 0;

  // Tax (applied to subtotal + shipping, after discount)
  const taxableAmount = afterDiscount + shippingCost;
  const tax = (taxableAmount * pricingSettings.taxRate) / 100;

  // Final total
  const total = taxableAmount + tax;

  return {
    parts: partCosts,
    totalMaterialCost: Math.round(totalMaterialCost * 100) / 100,
    totalCuttingCost: Math.round(totalCuttingCost * 100) / 100,
    totalPiercingCost: Math.round(totalPiercingCost * 100) / 100,
    totalOperationsCost: Math.round(totalOperationsCost * 100) / 100,
    totalSmallHoleSurcharge: Math.round(totalSmallHoleSurcharge * 100) / 100,
    subtotal: Math.round(subtotal * 100) / 100,
    materialMarkupAmount: Math.round(materialMarkupAmount * 100) / 100,
    priceMarkupAmount: Math.round(priceMarkupAmount * 100) / 100,
    referralDiscount: Math.round(referralDiscount * 100) / 100,
    subtotalAfterMarkup: Math.round(subtotalAfterMarkup * 100) / 100,
    shipping: Math.round(shippingCost * 100) / 100,
    tax: Math.round(tax * 100) / 100,
    total: Math.round(total * 100) / 100,
  };
}

/**
 * Format currency (Vietnamese Dong)
 */
export function formatCurrency(amount: number): string {
  return new Intl.NumberFormat('vi-VN', {
    style: 'currency',
    currency: 'VND',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(amount);
}

/**
 * Helper: Extract metadata from DXF nesting result
 * This helps convert nesting output to pricing input
 */
export function extractPartMetadata(nestingItem: any): {
  cutLength: number;
  pierceCount: number;
  area: number;
  boundingBox: { width: number; height: number };
} {
  // TODO: Implement based on nesting result format
  // For now, return placeholder
  return {
    cutLength: 0,
    pierceCount: 0,
    area: 0,
    boundingBox: { width: 0, height: 0 },
  };
}
