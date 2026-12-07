/**
 * Enhanced Pricing Service V2
 * Calculate costs using database configuration
 * Supports operations with different cost types
 */

import {
  getAllMaterials,
  getAllMachines,
  getAllOperations,
  getAppSettings,
  MaterialStock,
  Machine as DbMachine,
  Operation,
  AppSettings,
  type HoleFeeCombinationMode,
} from '../database';
import type { SheetMetalPartMeta } from '../types/stepUnfold';
import {
  calculatePartBendingCost,
  estimatePartWeightKg,
} from './bendingPricingService';

export interface CostBreakdown {
  material: number;
  cutting: number;
  piercing: number;
  bending?: number;
  operations: number;
  markup: number;
  unitCost: number;
  totalCost: number;
}

export interface PartCost {
  partId: string;
  quantity: number;
  breakdown: CostBreakdown;
}

export interface QuoteCostSummary {
  parts: PartCost[];
  materialCost: number;
  cuttingCost: number;
  bendingCost?: number;
  operationsCost: number;
  subtotal: number;
  priceMarkup: number;
  materialMarkup: number;
  discount: number;
  hiddenDiscount: number;
  tax: number;
  total: number;
}

// Cache for database data
let cachedMaterials: MaterialStock[] | null = null;
let cachedMachines: DbMachine[] | null = null;
let cachedOperations: Operation[] | null = null;
let cachedSettings: AppSettings | null = null;

/**
 * Load and cache database data
 */
export async function loadPricingData(): Promise<void> {
  try {
    [cachedMaterials, cachedMachines, cachedOperations, cachedSettings] = await Promise.all([
      getAllMaterials(),
      getAllMachines(),
      getAllOperations(),
      getAppSettings(),
    ]);
  } catch (err) {
    console.error('Failed to load pricing data:', err);
    throw err;
  }
}

/**
 * Get cached materials or load from database
 */
export async function getMaterials(): Promise<MaterialStock[]> {
  if (!cachedMaterials) {
    cachedMaterials = await getAllMaterials();
  }
  return cachedMaterials;
}

/**
 * Get cached machines or load from database
 */
export async function getMachines(): Promise<DbMachine[]> {
  if (!cachedMachines) {
    cachedMachines = await getAllMachines();
  }
  return cachedMachines;
}

/**
 * Get cached operations or load from database
 */
export async function getOperations(): Promise<Operation[]> {
  if (!cachedOperations) {
    cachedOperations = await getAllOperations();
  }
  return cachedOperations;
}

/**
 * Get cached settings or load from database
 */
export async function getSettings(): Promise<AppSettings> {
  if (!cachedSettings) {
    cachedSettings = await getAppSettings();
  }
  return cachedSettings;
}

/**
 * Clear cache to force reload
 */
export function clearPricingCache(): void {
  cachedMaterials = null;
  cachedMachines = null;
  cachedOperations = null;
  cachedSettings = null;
}

/**
 * Calculate material cost from nesting result (total sheet area)
 * Formula: Volume(m³) = Area(m²) × Thickness(m)
 *          Weight(kg) = Volume(m³) × Density(kg/m³)
 *          Cost = Weight(kg) × Price per kg
 */
export function calculateMaterialCost(
  stripWidth: number,
  stripHeight: number,
  material: MaterialStock,
  quantity: number
): number {
  // Convert mm to m for area calculation
  const usedArea = (stripWidth * stripHeight) / 1_000_000; // m²

  // Convert thickness from mm to m
  const thicknessM = material.thickness / 1000; // m

  // Calculate volume (m³)
  const volume = usedArea * thicknessM;

  // Calculate weight (kg)
  const weight = volume * material.density;

  // Calculate cost
  const cost = weight * material.price_per_kg * quantity;

  return Math.round(cost * 100) / 100;
}

/**
 * Calculate material cost per part using bounding box
 * This calculates material cost for individual part pricing
 * Formula: Volume(m³) = (Width × Height)(m²) × Thickness(m)
 *          Weight(kg) = Volume(m³) × Density(kg/m³)
 *          Cost = Weight(kg) × Price per kg × Quantity
 */
export function calculateMaterialCostPerPart(
  partWidth: number, // mm (bounding box width)
  partHeight: number, // mm (bounding box height)
  material: MaterialStock,
  quantity: number
): number {
  // Convert mm to m for area calculation
  const partArea = (partWidth * partHeight) / 1_000_000; // m²

  // Convert thickness from mm to m
  const thicknessM = material.thickness / 1000; // m

  // Calculate volume (m³)
  const volume = partArea * thicknessM;

  // Calculate weight (kg)
  const weight = volume * material.density;

  // Calculate cost
  const cost = weight * material.price_per_kg * quantity;

  return Math.round(cost * 100) / 100;
}

/**
 * Resolve cutting unit price per meter (VND/m) according to Pricing Engine V3 settings:
 *
 * 1. 'length_x_thickness' (default for VN workshops):
 *      pricePerMeter = material.thickness (mm) × ratePerMMm (VND/m/mm)
 *      where ratePerMMm looks up settings.cut_rates_by_material_group[material.name]
 *      (case-insensitive) and falls back to settings.default_cut_rate_per_m_mm (default 3000).
 *
 * 2. 'price_per_meter':
 *      Uses material.cut_price_per_meter directly (falls back to length × thickness if <= 0).
 *
 * 3. 'hourly_rate':
 *      Uses machine.hourly_rate (or settings.default_hourly_rate) divided by cutting speed in m/hour.
 *      Note: material.cutting_speed in DB is stored in mm/min (e.g. 3000 mm/min = 3 m/min = 180 m/hour).
 */
export function resolveCutRatePerMMm(
  materialName: string,
  settings?: Pick<AppSettings, 'default_cut_rate_per_m_mm' | 'cut_rates_by_material_group'>
): number {
  const fallback =
    typeof settings?.default_cut_rate_per_m_mm === 'number' &&
    Number.isFinite(settings.default_cut_rate_per_m_mm) &&
    settings.default_cut_rate_per_m_mm > 0
      ? settings.default_cut_rate_per_m_mm
      : 3000;

  const map = settings?.cut_rates_by_material_group;
  if (map && materialName) {
    const target = materialName.trim().toLowerCase();
    for (const [k, v] of Object.entries(map)) {
      if (k.trim().toLowerCase() === target && Number.isFinite(v) && v > 0) {
        return v;
      }
    }
  }
  return fallback;
}

export function resolveCutPricePerMeter(
  material: Pick<MaterialStock, 'name' | 'thickness' | 'cut_price_per_meter' | 'cutting_speed'>,
  settings?: Pick<
    AppSettings,
    | 'cutting_pricing_mode'
    | 'default_cut_rate_per_m_mm'
    | 'cut_rates_by_material_group'
    | 'default_hourly_rate'
  >,
  machine?: Pick<DbMachine, 'hourly_rate'> | null
): number {
  const mode = settings?.cutting_pricing_mode || 'length_x_thickness';

  if (mode === 'price_per_meter') {
    if (material.cut_price_per_meter > 0) {
      return material.cut_price_per_meter;
    }
    return Math.max(0, material.thickness) * resolveCutRatePerMMm(material.name, settings);
  }

  if (mode === 'hourly_rate') {
    const hourlyRate =
      machine && machine.hourly_rate > 0
        ? machine.hourly_rate
        : settings?.default_hourly_rate || 0;
    if (hourlyRate > 0 && material.cutting_speed > 0) {
      // DB cutting_speed is mm/min -> convert to m/min, then m/hour
      const speedMetersPerMin = material.cutting_speed / 1000;
      const speedMetersPerHour = speedMetersPerMin * 60;
      return Math.round((hourlyRate / speedMetersPerHour) * 100) / 100;
    }
    return material.cut_price_per_meter > 0
      ? material.cut_price_per_meter
      : Math.max(0, material.thickness) * resolveCutRatePerMMm(material.name, settings);
  }

  // Default: 'length_x_thickness'
  const ratePerMMm = resolveCutRatePerMMm(material.name, settings);
  return Math.round(Math.max(0, material.thickness) * ratePerMMm * 100) / 100;
}

/**
 * Calculate cutting cost (Length-based)
 * Formula: Cutting Cost = Cut Length (m) × Price Per Meter × Quantity
 */
export function calculateCuttingCost(
  cutLength: number,           // mm
  cutPricePerMeter: number,    // price per meter
  quantity: number
): number {
  const cutLengthM = cutLength / 1000;
  const cost = cutLengthM * cutPricePerMeter * quantity;
  return Math.round(cost * 100) / 100;
}

/**
 * Calculate piercing cost with configurable free-pierce threshold per part.
 * Only pierces strictly above freePierces are billed:
 *   chargedPierces = max(0, pierceCount - freePierces)
 */
export function calculatePiercingCostWithThreshold(
  pierceCount: number,
  pierceCost: number,
  quantity: number,
  freePierces: number = 0
): { cost: number; pierceCount: number; chargedPierces: number } {
  const safeCount = Math.max(0, Math.floor(pierceCount || 0));
  const safeFree = Math.max(0, Math.floor(freePierces || 0));
  const chargedPierces = Math.max(0, safeCount - safeFree);
  const cost = Math.round(chargedPierces * Math.max(0, pierceCost || 0) * Math.max(0, quantity || 0) * 100) / 100;
  return { cost, pierceCount: safeCount, chargedPierces };
}

/**
 * Calculate piercing cost (backwards-compatible wrapper with optional freePierces threshold)
 */
export function calculatePiercingCost(
  pierceCount: number,
  pierceCost: number,
  quantity: number,
  freePierces: number = 0
): number {
  return calculatePiercingCostWithThreshold(pierceCount, pierceCost, quantity, freePierces).cost;
}

/**
 * Calculate small hole surcharge
 * Small holes (perimeter < threshold) cause extra wear on cutting head.
 * First N holes are free, surcharge applied to excess.
 */
export function calculateSmallHoleSurcharge(
  holeDetails: { perimeter: number }[] | undefined,
  threshold: number,
  freeCount: number,
  surchargePerHole: number,
  quantity: number
): { surcharge: number; smallHoleCount: number; chargedCount: number } {
  if (!holeDetails || holeDetails.length === 0) {
    return { surcharge: 0, smallHoleCount: 0, chargedCount: 0 };
  }

  const smallHoleCount = holeDetails.filter(h => h.perimeter < threshold).length;
  const chargedCount = Math.max(0, smallHoleCount - freeCount);
  const surcharge = Math.round(chargedCount * surchargePerHole * quantity * 100) / 100;

  return { surcharge, smallHoleCount, chargedCount };
}

/**
 * Combine piercing threshold fee and small-hole surcharge without double-charging by default.
 * - 'max_only' (recommended): charges Math.max(piercingCost, smallHoleSurcharge)
 * - 'additive': charges piercingCost + smallHoleSurcharge
 */
export function combinePiercingAndSmallHoleFees(
  piercingCost: number,
  smallHoleSurcharge: number,
  mode: HoleFeeCombinationMode = 'max_only'
): {
  totalHoleCost: number;
  appliedPiercingCost: number;
  appliedSmallHoleSurcharge: number;
} {
  const safePierce = Math.max(0, Number.isFinite(piercingCost) ? piercingCost : 0);
  const safeSmall = Math.max(0, Number.isFinite(smallHoleSurcharge) ? smallHoleSurcharge : 0);

  if (mode === 'additive') {
    return {
      totalHoleCost: Math.round((safePierce + safeSmall) * 100) / 100,
      appliedPiercingCost: safePierce,
      appliedSmallHoleSurcharge: safeSmall,
    };
  }

  if (safeSmall >= safePierce) {
    return {
      totalHoleCost: Math.round(safeSmall * 100) / 100,
      appliedPiercingCost: 0,
      appliedSmallHoleSurcharge: safeSmall,
    };
  }
  return {
    totalHoleCost: Math.round(safePierce * 100) / 100,
    appliedPiercingCost: safePierce,
    appliedSmallHoleSurcharge: 0,
  };
}

/**
 * Prevent double-charging when a part already has automatic CNC bending calculated
 * AND a legacy 'Bending' / 'Chấn' operation name is still attached to the part.
 */
export function filterDuplicateBendingOperations(
  operationNames: string[],
  autoBendingActive: boolean
): string[] {
  if (!autoBendingActive || !operationNames || operationNames.length === 0) {
    return operationNames || [];
  }
  return operationNames.filter((name) => {
    const norm = name.trim().toLowerCase();
    return norm !== 'bending' && norm !== 'chấn' && norm !== 'chan' && norm !== 'cnc bending';
  });
}

/**
 * Calculate operation cost based on cost type
 */
export function calculateOperationCost(
  operation: Operation,
  params: {
    quantity: number;
    area?: number; // m²
    length?: number; // m
    count?: number;
    hourlyRate?: number;
  }
): number {
  let cost = 0;

  switch (operation.cost_type) {
    case 'per_unit':
      cost = operation.cost * params.quantity;
      break;

    case 'per_area':
      cost = operation.cost * (params.area || 0) * params.quantity;
      break;

    case 'per_length':
      cost = operation.cost * (params.length || 0) * params.quantity;
      break;

    case 'per_count':
      cost = operation.cost * (params.count || 0) * params.quantity;
      break;

    case 'time_based':
      if (operation.time_minutes && params.hourlyRate) {
        const hours = operation.time_minutes / 60;
        cost = hours * params.hourlyRate * params.quantity;
      }
      break;
  }

  return Math.round(cost * 100) / 100;
}

/**
 * Calculate total operations cost for a part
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

  return totalCost;
}

/**
 * Calculate complete cost breakdown for a part
 */
export async function calculatePartCost(
  partData: {
    id: string;
    quantity: number;
    materialId: string;
    machineName: string;
    cutLength: number;
    pierceCount: number;
    area: number;
    operations: string[];
    boundingBox?: { width: number; height: number }; // Optional: for more accurate material cost
    sheetMetalMeta?: SheetMetalPartMeta;
    manualBendStrokesOverride?: number;
  }
): Promise<PartCost> {
  const materials = await getMaterials();
  const machines = await getMachines();
  const operations = await getOperations();
  const settings = await getSettings();

  const material = materials.find((m) => m.id === partData.materialId);
  const machine = machines.find((m) => m.name === partData.machineName);

  if (!material || !machine) {
    throw new Error(`Material or machine not found for part ${partData.id}`);
  }

  // Calculate individual costs (Pricing Engine V3)
  const cutPricePerMeter = resolveCutPricePerMeter(material, settings, machine);
  const cuttingCost = calculateCuttingCost(
    partData.cutLength,
    cutPricePerMeter,
    partData.quantity
  );

  const effectivePierceCost =
    settings.default_pierce_cost !== undefined && settings.default_pierce_cost > 0
      ? settings.default_pierce_cost
      : material.pierce_cost;
  const piercingCost = calculatePiercingCost(
    partData.pierceCount,
    effectivePierceCost,
    partData.quantity,
    settings.free_pierces ?? 0
  );

  // Smart Bending Cost (Milestone 1 + v2 material/tier/setup — strictly isolated from pierceCount/cutLength)
  const meta = partData.sheetMetalMeta;
  const effectiveAreaMm2 = meta?.netAreaMm2 || partData.area || 0;
  const partWeightKg =
    meta?.partWeightKg && meta.partWeightKg > 0
      ? meta.partWeightKg
      : estimatePartWeightKg(effectiveAreaMm2, material.thickness, material.density);
  const bendRes = calculatePartBendingCost({
    quantity: partData.quantity,
    thicknessMm: material.thickness,
    partWeightKg,
    effectiveBendStrokes: meta?.effectiveBendStrokes || 0,
    manualBendStrokesOverride:
      partData.manualBendStrokesOverride !== undefined
        ? partData.manualBendStrokesOverride
        : meta?.manualBendStrokesOverride,
    bendGroups: meta?.bendGroups,
    maxBendSpanMm: meta?.maxBendSpanMm,
    materialGroup: material.name,
    settings,
  });
  const bendingCost = bendRes.totalBendingCost;

  const filteredOperations = filterDuplicateBendingOperations(
    partData.operations,
    bendingCost > 0 && settings.bending_enabled_auto !== false
  );
  const operationsCost = calculateOperationsCost(
    filteredOperations,
    operations,
    {
      quantity: partData.quantity,
      area: partData.area / 1_000_000, // Convert mm² to m²
      length: partData.cutLength / 1000, // Convert mm to m
      count: partData.pierceCount,
      hourlyRate: machine.hourly_rate,
    }
  );

  // Calculate material cost based on bounding box or area
  let materialCost = 0;
  if (partData.boundingBox) {
    // Use bounding box for more accurate material cost
    materialCost = calculateMaterialCostPerPart(
      partData.boundingBox.width,
      partData.boundingBox.height,
      material,
      partData.quantity
    );
  } else if (partData.area > 0) {
    // Fallback: Estimate bounding box from area (assume square-ish shape)
    const estimatedSide = Math.sqrt(partData.area);
    materialCost = calculateMaterialCostPerPart(
      estimatedSide,
      estimatedSide,
      material,
      partData.quantity
    );
  }

  // Calculate subtotal
  const subtotal = materialCost + cuttingCost + piercingCost + bendingCost + operationsCost;

  // Apply markup
  const markupPercent = settings.default_price_markup;
  const markup = subtotal * (markupPercent / 100);

  const unitCost = (subtotal + markup) / partData.quantity;
  const totalCost = subtotal + markup;

  return {
    partId: partData.id,
    quantity: partData.quantity,
    breakdown: {
      material: materialCost,
      cutting: cuttingCost,
      piercing: piercingCost,
      bending: bendingCost,
      operations: operationsCost,
      markup,
      unitCost: Math.round(unitCost * 100) / 100,
      totalCost: Math.round(totalCost * 100) / 100,
    },
  };
}

/**
 * Calculate costs for all parts in the quote
 * This is the main function to call from Summary page
 */
export async function calculateAllPartsCosts(
  files: Array<{
    id: string;
    name: string;
    quantity: number;
    materialGroup?: string;
    materialGrade?: string;
    materialThickness?: number;
    machine?: string;
    operations: string[];
    sheetMetalMeta?: SheetMetalPartMeta;
    metadata?: {
      cutLength: number;
      pierceCount: number;
      area: number;
      dimensions: { width: number; height: number };
    };
  }>
): Promise<{
  partCosts: PartCost[];
  summary: QuoteCostSummary;
}> {
  // Load pricing data
  const materials = await getMaterials();
  const settings = await getSettings();

  // Calculate cost for each part
  const partCosts: PartCost[] = [];
  let totalMaterialCost = 0;
  let totalCuttingCost = 0;
  let totalBendingCost = 0;
  let totalOperationsCost = 0;

  for (const file of files) {
    // Skip if missing required data
    if (!file.metadata || !file.materialGroup || !file.materialThickness || !file.machine) {
      console.warn(`Skipping ${file.name}: missing metadata or material/machine info`);
      continue;
    }

    // Find matching material by name, grade, and thickness
    const material = materials.find(
      (m) =>
        m.name === file.materialGroup &&
        (!file.materialGrade || m.grade === file.materialGrade) &&
        m.thickness === file.materialThickness
    );

    if (!material) {
      console.warn(`Material not found for ${file.name}: ${file.materialGroup} ${file.materialThickness}mm`);
      continue;
    }

    try {
      const partCost = await calculatePartCost({
        id: file.id,
        quantity: file.quantity,
        materialId: material.id,
        machineName: file.machine,
        cutLength: file.metadata.cutLength,
        pierceCount: file.metadata.pierceCount,
        area: file.metadata.area,
        operations: file.operations,
        boundingBox: file.metadata.dimensions,
        sheetMetalMeta: file.sheetMetalMeta,
      });

      partCosts.push(partCost);
      totalMaterialCost += partCost.breakdown.material;
      totalCuttingCost += partCost.breakdown.cutting;
      totalBendingCost += partCost.breakdown.bending || 0;
      totalOperationsCost += partCost.breakdown.operations;
    } catch (err) {
      console.error(`Failed to calculate cost for ${file.name}:`, err);
    }
  }

  // Calculate totals
  const subtotal = totalMaterialCost + totalCuttingCost + totalBendingCost + totalOperationsCost;
  const priceMarkup = subtotal * (settings.default_price_markup / 100);
  const materialMarkup = 0; // Not used in current implementation
  const beforeTax = subtotal + priceMarkup + materialMarkup;
  const tax = beforeTax * (settings.default_tax_rate / 100);
  const total = beforeTax + tax;

  const summary: QuoteCostSummary = {
    parts: partCosts,
    materialCost: Math.round(totalMaterialCost * 100) / 100,
    cuttingCost: Math.round(totalCuttingCost * 100) / 100,
    bendingCost: Math.round(totalBendingCost * 100) / 100,
    operationsCost: Math.round(totalOperationsCost * 100) / 100,
    subtotal: Math.round(subtotal * 100) / 100,
    priceMarkup: Math.round(priceMarkup * 100) / 100,
    materialMarkup: Math.round(materialMarkup * 100) / 100,
    discount: 0,
    hiddenDiscount: 0,
    tax: Math.round(tax * 100) / 100,
    total: Math.round(total * 100) / 100,
  };

  return { partCosts, summary };
}

/**
 * Apply discounts and tax to calculate final quote total
 */
export function calculateQuoteTotal(
  subtotal: number,
  settings: AppSettings,
  discountPercent: number = 0,
  hiddenDiscountPercent: number = 0
): {
  discount: number;
  hiddenDiscount: number;
  tax: number;
  total: number;
} {
  const discount = subtotal * (discountPercent / 100);
  const hiddenDiscount = subtotal * (hiddenDiscountPercent / 100);
  const afterDiscounts = subtotal - discount - hiddenDiscount;
  const tax = afterDiscounts * (settings.default_tax_rate / 100);
  const total = afterDiscounts + tax;

  return {
    discount: Math.round(discount * 100) / 100,
    hiddenDiscount: Math.round(hiddenDiscount * 100) / 100,
    tax: Math.round(tax * 100) / 100,
    total: Math.round(total * 100) / 100,
  };
}

export default {
  loadPricingData,
  getMaterials,
  getMachines,
  getOperations,
  getSettings,
  clearPricingCache,
  calculateMaterialCost,
  calculateMaterialCostPerPart,
  resolveCutRatePerMMm,
  resolveCutPricePerMeter,
  calculateCuttingCost,
  calculatePiercingCostWithThreshold,
  calculatePiercingCost,
  calculateSmallHoleSurcharge,
  combinePiercingAndSmallHoleFees,
  filterDuplicateBendingOperations,
  calculateOperationCost,
  calculateOperationsCost,
  calculatePartCost,
  calculateAllPartsCosts,
  calculateQuoteTotal,
};
