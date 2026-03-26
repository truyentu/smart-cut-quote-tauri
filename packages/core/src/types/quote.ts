/**
 * Type definitions for Smart Cut Quote application
 * Based on IMPLEMENTATION_PLAN.md section 6.3
 */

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
  };
  // Part Library specific fields
  materialGroup?: string;
  materialGrade?: string;
  materialThickness?: number;
  priceMarkup?: number; // % markup on fabrication cost only
  unitFabricationCost?: number; // Cost per unit for cutting + piercing + operations (NO material)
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
}

export interface Placement {
  itemId: number;
  x: number;
  y: number;
  rotation: number;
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
  totalMaterialCost: number; // Sum of all material costs

  // Other costs
  shipping: number;

  // Totals
  subtotal: number; // fabrication + material + shipping
  tax: number;
  total: number; // subtotal + tax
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
  category: 'material' | 'cutting' | 'piercing' | 'operation' | 'setup' | 'custom';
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
// Multi-Bin Types
// ============================================================================

export interface BinPlacement {
  itemId: number;
  x: number;
  y: number;
  rotation: number;
  originalStripX: number;
}

export interface BinResult {
  binIndex: number;
  widthUsed: number;
  height: number;
  maxWidth: number;
  placedItems: BinPlacement[];
  utilization: number;
  svgString?: string;
}

export interface MultiBinResult {
  bins: BinResult[];
  totalSheets: number;
  overallUtilization: number;
  unplacedItemIds: number[];
}

// Task priority levels
export type TaskPriority = 'high' | 'medium' | 'low';

// Task type
export type TaskType = 'auto' | 'custom';

// Task status
export type TaskStatus = 'pending' | 'completed';

/**
 * Task for reminding sales team
 * - Auto tasks: Created when quote status = 'sent', deleted when status changes
 * - Custom tasks: Created manually by sales team
 */
export interface Task {
  id: string;
  type: TaskType;
  title: string;
  description?: string;
  priority: TaskPriority; // auto tasks always 'high'
  status: TaskStatus;

  // Link to quote (required for auto tasks)
  quoteId?: string;
  quoteName?: string; // e.g., "Q-001"
  clientName?: string; // e.g., "ABC Company"

  createdAt: Date;
  completedAt?: Date;
}
