/**
 * Type definitions for Smart Cut Quote application
 * Based on IMPLEMENTATION_PLAN.md section 6.3
 */

import type { SheetMetalPartMeta } from './stepUnfold';
export * from './stepUnfold';

export interface DxfFile {
  id: string;
  name: string;
  path: string;
  size: number;
  quantity: number;
  material?: Material;
  machine?: string;
  operations: string[];
  status: 'pending' | 'ok' | 'error';
  preview?: string; // base64 or blob URL
  metadata?: {
    cutLength: number;
    pierceCount: number;
    area: number;
    dimensions: { width: number; height: number };
    holeDetails?: { perimeter: number }[];
  };
  smallHoleCount?: number;
  smallHoleChargedCount?: number;
  smallHoleSurcharge?: number;
  chargedPierces?: number;
  piercingCost?: number;
  volumeDiscountPercent?: number;
  // Part Library specific fields
  materialGroup?: string;
  materialGrade?: string;
  materialThickness?: number;
  priceMarkup?: number; // % markup on fabrication cost only
  bendingCost?: number; // Total bending cost for this part (before overall markup)
  sheetMetalMeta?: SheetMetalPartMeta;
  unitFabricationCost?: number; // Cost per unit for cutting + piercing + operations + bending (NO material)
  totalFabricationCost?: number; // unitFabricationCost * quantity
  selected?: boolean; // Whether this file is selected for nesting and quoting

  // Multi-part DXF fields
  /** Original file path (for parts split from multi-part DXF) */
  originalFilePath?: string;
  /** Part index within the original multi-part DXF file (0-based, array index) */
  partIndex?: number;
  /** Detection ID from multiPartDetector (used for partEntityMapping lookup in OriginalDxfViewer) */
  detectionId?: number;
  /** Source contour indices for this part */
  sourceContourIndices?: number[];
  /** Original entity IDs that belong to this part (Phase 3: for accurate save) */
  originalEntityIds?: string[];
  /** Whether this is a part split from a multi-part DXF */
  isFromMultiPart?: boolean;
  /** Parent file ID (for grouped display) */
  parentFileId?: string;
  /** Version counter for tracking edits (incremented after each save from editor) */
  editVersion?: number;
  /** Whether file has open contours that need to be fixed before processing */
  hasOpenContours?: boolean;
  /** Polygon data for rendering (only for multi-part files) */
  partPolygon?: {
    exterior: [number, number][];
    holes: [number, number][][];
    internalLines?: {
      start: [number, number];
      end: [number, number];
    }[];
    boundingBox: {
      minX: number;
      minY: number;
      maxX: number;
      maxY: number;
      width: number;
      height: number;
    };
  };
  /** Optional human-readable original filename (preserving UTF-8 Vietnamese for converted DWG files) */
  sourceDisplayName?: string;
  /** Optional offline CAD annotation & deduplication provenance */
  cadAnnotationMeta?: {
    materialStatus: 'auto_matched' | 'needs_review' | 'unannotated';
    rawNoteQuotes: string[];
    primaryTier: string;
    detectedQuantity?: number;
    detectedThicknessMm?: number;
    detectedMaterialHint?: string;
    detectedGradeHint?: string;
    deduplicatedInstanceCount?: number;
    groupedPartIndices?: number[];
    groupedEntityIds?: string[];
    quantityWarning?: string;
  };
}

export interface NestingItemSource {
  itemId: number;
  fileId: string;
  name: string;
  path: string;
  cleanCutDxfPath?: string;
  originalFilePath?: string;
  isFromMultiPart?: boolean;
  originalEntityIds?: string[];
  partPolygon?: DxfFile['partPolygon'];
}

export interface NestingResult {
  stripWidth: number;
  stripHeight: number;
  utilization: number;
  itemsPlaced: number;
  placements: Placement[];
  svgPath: string;
  svgString?: string; // SVG content for recreating blob URL after database load
  multiBinResult?: MultiBinResult; // Multi-bin splitting result
  solverUsed?: string;
  pairedItemsCount?: number;
  sharedCutLengthMm?: number;
  commonLineEnabled?: boolean;
  commonLineKerfMm?: number;
  itemSources?: NestingItemSource[];
  itemCentroids?: Record<number, { cx: number; cy: number }>;
}

export type RotationMode =
  | 'auto'
  | 'fine_15deg'
  | 'continuous'
  | 'orthogonal'
  | 'grain_locked'
  | 'none';

export interface Placement {
  itemId: number;
  x: number;
  y: number;
  rotation: number;
  reflected?: boolean;
  extTransform?: boolean;
  nestedInHoleOf?: number;
}

export interface Material {
  id: string;
  name: string;
  grade: string;
  thickness: number;
  pricePerKg: number;
  density: number;
  cuttingSpeed: number;
  pierceCost: number;
  cutPricePerMeter: number; // Price per meter for length-based cutting cost
}

export interface Machine {
  id: string;
  name: string;
  hourlyRate: number;
  maxSheetWidth: number;
  maxSheetHeight: number;
}

export interface Client {
  id: string;
  name: string;
  email?: string;
  phone?: string;
  company?: string;
}

export interface MaterialCostByType {
  materialGroup: string; // e.g., "Stainless Steel"
  grade: string; // e.g., "304"
  thickness: number; // e.g., 3 (mm)
  area: number; // Total area in m² for this material type
  costPerM2: number; // Cost per square meter
  totalCost: number; // Total cost for this material (with markup)
  stripWidth?: number; // Nesting result width (optional, for reference)
  stripHeight?: number; // Nesting result height (optional, for reference)
}

export interface QuoteSummary {
  // Fabrication costs (per-part)
  totalFabricationCost: number; // Sum of all part fabrication costs

  // Material costs (grouped by material type)
  materialCostsByType: MaterialCostByType[]; // Array of material costs grouped by material+grade+thickness
  totalMaterialCost: number; // Sum of all material costs (0 when customerSuppliedMaterial is true)

  // Customer-supplied material (cut-only subcontracting mode)
  customerSuppliedMaterial?: boolean;

  // Other costs & commercial adjustments
  shipping: number;
  minimumOrderAdjustment?: number; // Surcharge applied when subtotal < minimum_order_amount
  discountAmount?: number; // Pre-tax discount amount (>= 0)
  discountPercent?: number; // Optional percent label when percent discount was used
  roundingAdjustment?: number; // Post-tax adjustment when rounding up to a target total

  // Totals
  subtotal: number; // fabrication + material + shipping - discountAmount
  taxRate?: number; // Actual VAT % used (e.g. 0, 8, 10)
  tax: number;
  total: number; // subtotal + tax + (roundingAdjustment || 0)

  // Optional deposit info (for VietQR / Zalo / PDF / Excel)
  depositPercent?: number;
  depositAmount?: number;
}

// Quote lifecycle status
export type QuoteStatus =
  | 'draft'      // Nháp - chưa gửi khách
  | 'sent'       // Đã gửi khách - chờ phản hồi
  | 'accepted'   // Khách chấp nhận báo giá
  | 'rejected';  // Khách từ chối không cắt

// Production workflow status (separate from quote status)
export type ProductionStatus =
  | 'in_production' // Đang sản xuất
  | 'completed'     // Hoàn thành sản xuất
  | null;           // Chưa vào sản xuất

export interface Quote {
  id: string;
  client: Client;
  files: DxfFile[];
  nestingResult?: NestingResult;
  summary?: QuoteSummary;

  // Quote status tracking
  status: QuoteStatus;

  // Production tracking (separate workflow)
  productionStatus: ProductionStatus;
  productionStartedAt?: Date;
  productionCompletedAt?: Date;

  // Soft delete for archiving
  deleted: boolean;
  deletedAt?: Date;

  createdAt: Date;
  updatedAt: Date;
}

// ============================================================================
// Edit Cost Types
// ============================================================================

export interface CostLineItem {
  id: string;
  label: string;
  category: 'material' | 'cutting' | 'piercing' | 'bending' | 'operation' | 'setup' | 'custom';
  baseCost: number;        // Chi phí gốc (tính toán tự động)
  adjustedCost: number;    // Chi phí sau điều chỉnh
  markup: number;          // Markup % cho line item này
  isEditable: boolean;
}

export interface CostGroupSummary {
  groupKey: string;         // VD: "Stainless Steel-304-3mm"
  materialGroup: string;
  grade: string;
  thickness: number;
  items: CostLineItem[];
  subtotal: number;
  materialCost: number;
  fabricationCost: number;
}

export interface EditCostState {
  groups: CostGroupSummary[];
  totalCost: number;
  totalMaterialCost: number;
  totalFabricationCost: number;
  estimatedProfit: number;
  profitMargin: number;      // % profit
  overallMarkup: number;     // % markup applied
}

// ============================================================================
// Multi-Bin & Assorted Sheet Types (Phase 5)
// ============================================================================

export interface SheetSpec {
  id?: string;
  label?: string;
  width: number;
  height: number;
  /** Available sheet count; undefined means unlimited supply */
  quantity?: number;
  /** Prioritize burning leftover remnants before standard full sheets */
  isRemnant?: boolean;
}

export interface BinPlacement {
  itemId: number;
  x: number;
  y: number;
  rotation: number;
  originalStripX: number;
  reflected?: boolean;
  extTransform?: boolean;
  nestedInHoleOf?: number;
}

export interface BinResult {
  binIndex: number;
  widthUsed: number;
  height: number;
  maxWidth: number;
  placedItems: BinPlacement[];
  utilization: number;
  svgString?: string;
  sheetId?: string;
  sheetLabel?: string;
  isRemnant?: boolean;
  usableRemnantWidth?: number;
}

export interface MultiBinResult {
  bins: BinResult[];
  totalSheets: number;
  overallUtilization: number;
  unplacedItemIds: number[];
  effectiveSheets?: number;
  usableRemnantWidth?: number;
  usableRemnantHeight?: number;
  remnantSheetsUsed?: number;
  remnantAreaMm2?: number;
  standardAreaMm2?: number;
}

// Task type (for quote-related tasks)
export type QuoteTaskType = 'auto' | 'custom';

// Re-export Task types from ./task for convenience (consumers historically
// imported them from ./quote before task.ts was split out).
export type { Task, TaskPriority, TaskStatus, TaskCategory, CreateTaskInput, UpdateTaskInput, TaskStats } from './task';
export type TaskType = QuoteTaskType;
