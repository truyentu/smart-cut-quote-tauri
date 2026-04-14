/**
 * Pricing Types - ported from desktop app
 */

// Material from workshop settings
export interface Material {
  id: string;
  name: string;
  grade: string;
  thickness: number; // mm
  pricePerKg: number; // $/kg
  density: number; // kg/m³
  cuttingSpeed?: number; // m/min
  pierceCost?: number; // $ per pierce
  cutPricePerMeter?: number; // $/m
}

// Machine configuration
export interface Machine {
  id: string;
  name: string;
  hourlyRate: number; // $/hour
  maxThickness?: number; // mm
}

// Operation configuration
export interface Operation {
  id: string;
  name: string;
  costType: 'per_unit' | 'per_area' | 'per_length' | 'per_count' | 'time_based';
  cost: number;
  timeMinutes?: number;
}

// Pricing settings from workshop
export interface PricingSettings {
  webMarkupPercentage: number; // Web price markup
  taxRate: number; // VAT/tax rate
  materialMarkupPercentage: number; // Material price markup
  defaultShipping?: number;
}

// Cost breakdown for a single part
export interface CostBreakdown {
  material: number;
  cutting: number;
  piercing: number;
  operations: number;
  smallHoleSurcharge: number;
  subtotal: number; // Sum of above
  markup: number; // Price markup amount
  unitCost: number; // After markup, per unit
  totalCost: number; // unitCost × quantity
}

// Part pricing input
export interface PartPricingInput {
  id: string;
  quantity: number;
  material: Material;
  cutLength: number; // mm
  pierceCount: number;
  area: number; // mm²
  boundingBox?: {
    width: number; // mm
    height: number; // mm
  };
  operations?: string[]; // Operation names
  holeDetails?: { perimeter: number }[]; // Hole perimeters for small hole surcharge
}

// Small hole surcharge settings
export interface SmallHoleSettings {
  threshold: number;      // mm - holes with perimeter below this are "small"
  freeCount: number;      // free small holes per part before surcharge
  surchargePerHole: number; // cost per excess small hole
}

// Part cost output
export interface PartCost {
  partId: string;
  quantity: number;
  breakdown: CostBreakdown;
}

// Quote summary
export interface QuoteSummary {
  parts: PartCost[];

  // Totals
  totalMaterialCost: number;
  totalCuttingCost: number;
  totalPiercingCost: number;
  totalOperationsCost: number;
  totalSmallHoleSurcharge: number;

  // Subtotal before markups
  subtotal: number;

  // Markups & discounts
  materialMarkupAmount: number;
  priceMarkupAmount: number;
  referralDiscount: number; // From referral code

  // After markups/discounts
  subtotalAfterMarkup: number;

  // Shipping & tax
  shipping: number;
  tax: number;

  // Final total
  total: number;
}

// Calculation params
export interface CalculationParams {
  parts: PartPricingInput[];
  pricingSettings: PricingSettings;
  allOperations?: Operation[];
  referralDiscountPercentage?: number; // 0-100
  shipping?: number;
  smallHoleSettings?: SmallHoleSettings;
}
