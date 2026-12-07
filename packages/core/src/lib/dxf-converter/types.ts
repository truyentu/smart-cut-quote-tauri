/**
 * TypeScript type definitions for DXF Converter
 */

// ============================================================================
// Basic Geometry Types
// ============================================================================

export interface Point2D {
  x: number;
  y: number;
  z?: number;
}

export interface Point3D {
  x: number;
  y: number;
  z: number;
}

export type PointTuple = [number, number];

export interface BoundingBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
}

// ============================================================================
// DXF Entity Types
// ============================================================================

export type DxfEntityType =
  | 'LINE'
  | 'CIRCLE'
  | 'ARC'
  | 'LWPOLYLINE'
  | 'POLYLINE'
  | 'ELLIPSE'
  | 'SPLINE';

export interface DxfEntityBase {
  type: DxfEntityType;
  handle?: string;
  layer?: string;
  /** Line type name (e.g., 'Continuous', 'CENTERX2', 'HIDDEN') */
  lineType?: string;
  /** True when the entity lives in Paper Space (group code 67 = 1) */
  inPaperSpace?: boolean;
}

export interface DxfLineEntity extends DxfEntityBase {
  type: 'LINE';
  vertices: [Point2D, Point2D];
}

export interface DxfCircleEntity extends DxfEntityBase {
  type: 'CIRCLE';
  center: Point2D;
  radius: number;
}

export interface DxfArcEntity extends DxfEntityBase {
  type: 'ARC';
  center: Point2D;
  radius: number;
  startAngle: number;
  endAngle: number;
  /** Set by reverseEntity() — sweep clockwise instead of CCW */
  reversed?: boolean;
}

export interface DxfPolylineVertex extends Point2D {
  bulge?: number;
}

export interface DxfPolylineEntity extends DxfEntityBase {
  type: 'LWPOLYLINE' | 'POLYLINE';
  vertices: DxfPolylineVertex[];
  shape?: boolean;
  closed?: boolean;
}

export interface DxfEllipseEntity extends DxfEntityBase {
  type: 'ELLIPSE';
  center: Point2D;
  majorAxisEndPoint?: Point2D;
  axisRatio?: number;
  startAngle?: number;
  endAngle?: number;
}

export interface DxfSplineEntity extends DxfEntityBase {
  type: 'SPLINE';
  degree?: number;
  closed?: boolean; // Set by dxf-parser when DXF group code 70 bit 1 is set
  flags?: number;   // Raw DXF group code 70 value (for reference)
  controlPoints?: Point2D[];
  fitPoints?: Point2D[];
}

export type DxfEntity =
  | DxfLineEntity
  | DxfCircleEntity
  | DxfArcEntity
  | DxfPolylineEntity
  | DxfEllipseEntity
  | DxfSplineEntity;

// ============================================================================
// DXF Document Types
// ============================================================================

export interface DxfHeader {
  $ACADVER?: string;
  $INSUNITS?: number;
  $LIMMIN?: Point2D;
  $LIMMAX?: Point2D;
}

export interface DxfDocument {
  header?: DxfHeader;
  entities?: DxfEntity[];
  tables?: unknown;
  blocks?: unknown;
}

export interface DxfParseResult {
  success: boolean;
  data: DxfDocument | null;
  error: string | null;
}

export interface DxfHeaderInfo {
  version: string;
  units: number;
  drawingLimitsMin: Point2D;
  drawingLimitsMax: Point2D;
}

export interface DxfValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
}

export interface DxfEntityStats {
  total: number;
  byType: Record<string, number>;
  byLayer: Record<string, number>;
  closedShapes: number;
  openShapes: number;
}

// ============================================================================
// Contour Types
// ============================================================================

export interface Contour {
  entities: DxfEntity[];
  closed: boolean;
  single: boolean;
  boundingBox: BoundingBox;
  warning?: string | null;
}

export interface ContourValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
}

export interface ShapeWithHoles {
  exterior: Contour;
  holes: Contour[];
}

// ============================================================================
// Converter Options & Configuration
// ============================================================================

export interface DxfConverterOptions {
  /** Strip height in mm (default: 6000) */
  stripHeight?: number;
  /** Part spacing in mm (default: 5) */
  spacing?: number;
  /** Number of segments for arc/circle discretization (default: 32) */
  arcSegments?: number;
  /** Number of segments for spline discretization (default: 100) */
  splineSegments?: number;
  /** Point matching tolerance in mm (default: 0.1) */
  tolerance?: number;
  /** Automatically close open contours (default: true) */
  autoClose?: boolean;
  /** Allow rotations [0, 90, 180, 270] (default: true) */
  allowRotations?: boolean;
  /** Problem name for output (default: 'dxf_conversion') */
  problemName?: string;
}

export interface ConversionSettings {
  bin: {
    width: number | null;
    height: number;
  };
  spacing: number;
  arcSegments: number;
  splineSegments: number;
  allowRotations: boolean;
  rotationSteps: number;
  tolerance: number;
  autoClose: boolean;
  problemName?: string;
  stripHeight?: number;
}

// ============================================================================
// Output Types (sparroWASM Format)
// ============================================================================

export interface SparrowSimplePolygonShape {
  type: 'simple_polygon';
  data: PointTuple[];
}

export interface SparrowPolygonShape {
  type: 'polygon';
  data: {
    outer: PointTuple[];
    inner: PointTuple[][];
  };
}

export type SparrowShape = SparrowSimplePolygonShape | SparrowPolygonShape;

export interface SparrowItem {
  id: number;
  demand: number;
  dxf: string;
  allowed_orientations: number[];
  shape: SparrowShape;
}

export interface SparrowJson {
  name: string;
  items: SparrowItem[];
  strip_height: number;
}

export interface NestingInputShape {
  exterior: PointTuple[];
  interiors: PointTuple[][];
}

export interface NestingInputItem {
  id: number;
  quantity: number;
  shape: NestingInputShape;
  allowed_rotations: number[];
  metadata: {
    filename: string;
    /** Part index within the source file (for multi-part DXF files) */
    partIndex?: number;
    originalEntityCount: number;
    contourCount: number;
    /** Source contour indices that make up this part */
    sourceContourIndices?: number[];
    boundingBox: BoundingBox;
  };
}

// ============================================================================
// Conversion Result Types
// ============================================================================

export interface ConversionError {
  file: string;
  stage: string;
  message: string;
}

export interface ConversionWarning {
  file: string;
  message: string;
}

export interface ConversionStats {
  totalFiles: number;
  successfulFiles: number;
  failedFiles: number;
  totalItems: number;
}

export interface ConversionResult {
  success: boolean;
  json: SparrowJson | null;
  errors: ConversionError[];
  warnings: ConversionWarning[];
  stats?: ConversionStats;
  message?: string;
  /** Map itemId → holes polygons, cho SVG post-processing */
  holesMap?: Map<number, PointTuple[][]>;
}

export interface PolygonValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
}

// ============================================================================
// Input File Types
// ============================================================================

export interface DxfFileInput {
  name: string;
  content: string;
  quantity?: number;
}

export interface DxfFileWithQuantity {
  file: DxfFileInput;
  quantity: number;
}

// ============================================================================
// JSON Formatter Types
// ============================================================================

export interface JsonSizeInfo {
  bytes: number;
  kilobytes: number;
  formatted: string;
}

export interface JsonStats {
  itemCount: number;
  totalPoints: number;
  totalDemand: number;
  stripHeight: number;
  problemName?: string;
  fileSize?: JsonSizeInfo;
}

// ============================================================================
// Multi-Part Detection Types
// ============================================================================

/**
 * Contour với metadata cho multi-part detection
 */
export interface ContourWithMetadata {
  /** Original contour data */
  contour: Contour;
  /** Discretized points */
  polygon: PointTuple[];
  /** Bounding box */
  boundingBox: BoundingBox;
  /** Absolute area (always positive) */
  area: number;
  /** Index trong original array */
  originalIndex: number;
}

/**
 * Node trong containment hierarchy tree
 */
export interface ContourNode {
  /** Contour data */
  contourData: ContourWithMetadata;
  /** Parent node (null nếu là root) */
  parent: ContourNode | null;
  /** Child nodes */
  children: ContourNode[];
  /** Depth in tree (0 = root/exterior) */
  depth: number;
  /** Classification */
  type: 'exterior' | 'hole';
}

/**
 * Internal line trong part (đường chấn, đường tâm, etc.)
 */
export interface InternalLine {
  /** Start point */
  start: PointTuple;
  /** End point */
  end: PointTuple;
  /** Original entity reference (optional) */
  entityIndex?: number;
}

/**
 * Detected part với exterior và holes
 */
export interface DetectedPart {
  /** Part ID */
  id: number;
  /** Exterior boundary (CCW winding) */
  exterior: PointTuple[];
  /** Interior holes (CCW winding - will be converted) */
  holes: PointTuple[][];
  /** Internal lines (bend lines, centerlines, etc.) */
  internalLines: InternalLine[];
  /** Bounding box của part */
  boundingBox: BoundingBox;
  /** Source contour indices */
  sourceContourIndices: number[];
  /**
   * Mapping về entity IDs trong DXF gốc
   * Dùng để highlight part trong original view
   */
  originalEntityIds?: string[];
  /**
   * Bounding box trong DXF gốc (trước khi normalize)
   * Dùng để zoom-to-fit khi highlight
   */
  originalBoundingBox?: BoundingBox;
}

/**
 * Configuration cho multi-part detection
 */
export interface MultiPartDetectionConfig {
  /** Tolerance cho endpoint matching (default: 0.0001) */
  connectionTolerance: number;
  /** Minimum gap giữa các parts riêng biệt (default: 0.1) */
  partSeparationGap: number;
  /** Số segments cho arc/circle discretization (default: 32) */
  curveSegments: number;
  /** Reject detection if there are open contours (default: true) */
  rejectIfHasOpenContours?: boolean;
  /**
   * Merge adjacent/touching separate closed contours into a single bbox rectangle.
   * Default `false` so distinct parts placed close together (< 1 mm) stay separate and intact.
   */
  mergeAdjacentParts?: boolean;
}

/**
 * Result của multi-part detection
 */
export interface MultiPartDetectionResult {
  /** Detected parts */
  parts: DetectedPart[];
  /** Warnings during detection */
  warnings: string[];
  /** Statistics */
  stats: {
    totalContours: number;
    totalParts: number;
    partsWithHoles: number;
  };
  /**
   * Original DXF data để hiển thị trong split view
   */
  originalDxfData?: OriginalDxfData;
}

/**
 * Multi-part detection result with validation (Phase 2)
 * Extended version that includes per-part error tracking
 */
export interface MultiPartDetectionResultWithErrors {
  /** Detected parts with validation status */
  parts: DetectedPartWithErrors[];
  /** Warnings during detection */
  warnings: string[];
  /** Statistics */
  stats: {
    totalContours: number;
    totalParts: number;
    partsWithHoles: number;
    /** New: Parts with errors */
    partsWithErrors: number;
    /** New: Total errors across all parts */
    totalErrors: number;
    /** New: Auto-fixable errors */
    autoFixableCount: number;
  };
  /**
   * Original DXF data để hiển thị trong split view
   */
  originalDxfData?: OriginalDxfData;
  /**
   * Validation summary
   */
  validationSummary: {
    hasErrors: boolean;
    hasWarnings: boolean;
    errorPartIndices: number[];
    warningPartIndices: number[];
  };
}

// ============================================================================
// TEXT ENTITY & SPLIT PREVIEW TYPES
// ============================================================================

/**
 * Text entity extracted từ DXF
 */
export interface DxfTextEntity {
  /** Entity ID/Handle */
  id: string;
  /** Loại text */
  type: 'TEXT' | 'MTEXT' | 'ATTRIB' | 'MLEADER';
  /** Nội dung text (đã normalize & giải mã font VN) */
  content: string;
  /** Raw content (chưa strip formatting) */
  rawContent: string;
  /** Vị trí */
  position: {
    x: number;
    y: number;
  };
  /** Chiều cao text */
  height: number;
  /** Góc xoay (degrees) */
  rotation: number;
  /** Layer */
  layer: string;
  /** Horizontal alignment */
  hAlign: 'left' | 'center' | 'right';
  /** Vertical alignment */
  vAlign: 'baseline' | 'bottom' | 'middle' | 'top';
  /** DXF text style name (for TCVN3/VNI detection) */
  style?: string;
  /** True when text resides in Paper Space */
  inPaperSpace?: boolean;
  /** Optional ATTRIB tag name (e.g. QTY, SL, MATERIAL, THICKNESS) */
  attribTag?: string;
}

export interface CadLeaderCallout {
  id: string;
  type: 'MLEADER' | 'LEADER';
  /** Arrowhead tip coordinate pointing at the target part */
  arrowTip: Point2D;
  /** Landing / tail point near the text label */
  tailPoint: Point2D;
  /** Polyline vertices along leader line */
  vertices: Point2D[];
  /** Raw text string (for MLEADER directly; for LEADER linked to nearest TEXT/MTEXT) */
  rawText?: string;
  /** Normalized & decoded text */
  content?: string;
  layer: string;
  height?: number;
  style?: string;
  inPaperSpace?: boolean;
}

export interface CadBomTable {
  id: string;
  layer: string;
  position: Point2D;
  rowCount: number;
  columnCount: number;
  /** Flat list of cell strings (row-major order) */
  cells: string[];
  /** Parsed structured rows (if header row matched Part/Qty/Material/Thickness) */
  parsedRows?: Array<{
    partCode?: string;
    materialRaw?: string;
    thicknessRaw?: string;
    quantityRaw?: string;
    rawRowText: string;
  }>;
  inPaperSpace?: boolean;
}

export interface DxfUnitInfo {
  /** Raw DXF $INSUNITS code (0=unitless, 1=inch, 2=feet, 4=mm, 5=cm, 6=m) */
  rawCode: number;
  /** Human-readable unit label */
  unitName: 'unitless' | 'inch' | 'feet' | 'mm' | 'cm' | 'm' | 'other';
  /** Multiplicative scale factor to convert coordinates into millimeters */
  scaleToMm: number;
  /** True when rawCode indicates a non-mm explicit unit (e.g. inch, feet, cm, m) */
  needsConfirmation: boolean;
}

export interface ExcludedNoiseItem {
  id: string;
  reason: 'drawing_frame' | 'bom_table' | 'annotation_layer';
  label: string;
  boundingBox: BoundingBox;
  exteriorPolygon: PointTuple[];
  holePolygons: PointTuple[][];
  sourceContourIndices: number[];
  originalEntityIds: string[];
  estimatedCutLength: number;
}

/**
 * Original DXF data để hiển thị trong split view & DwgDxfInspectorModal
 */
export interface OriginalDxfData {
  /** Tất cả entities hình học (để render) */
  entities: DxfEntity[];
  /** Text entities (để hiển thị annotations & đọc ghi chú) */
  textEntities: DxfTextEntity[];
  /** Leader/MLeader callouts pointing to parts */
  leaderCallouts?: CadLeaderCallout[];
  /** Excluded drawing frames / BOM tables (rendered dashed gray in viewer) */
  excludedPolygons?: Array<{
    id: string;
    reason: ExcludedNoiseItem['reason'];
    exterior: PointTuple[];
    boundingBox: BoundingBox;
  }>;
  /** Overall bounding box */
  boundingBox: BoundingBox;
  /** Mapping: partId → entityIds */
  partEntityMapping: Map<number, string[]>;
}

/**
 * Material từ database (cho Split Preview)
 */
export interface SplitPreviewMaterial {
  id: string;
  group: string;      // "Steel", "Aluminum", "Stainless"
  grade: string;      // "SS304", "AL6061", "A36"
  thickness: number;  // mm
  thicknessDisplay: string; // "3mm", "0.125\""
  pricePerKg?: number;
  density?: number;   // kg/m³
}

/**
 * Part configuration (để lưu và link với Part Library)
 */
export interface PartConfiguration {
  partId: number;
  partName: string;
  /** Material đã chọn */
  material?: {
    group: string;
    grade: string;
    thickness: number;
  };
  /** Số lượng */
  quantity: number;
  /** Notes từ user */
  notes?: string;
  /** Timestamp */
  configuredAt: Date;
}

// ============================================================================
// LINE CLASSIFICATION TYPES
// ============================================================================

/**
 * Loại đường trong DXF
 */
export type LineType =
  | 'contour' // Đường viền cắt
  | 'bend' // Đường chấn
  | 'centerline' // Đường tâm
  | 'construction' // Đường dựng hình
  | 'unknown'; // Chưa xác định

/**
 * Entity đã được phân loại
 */
export interface ClassifiedEntity {
  /** ID unique */
  id: string;
  /** Entity gốc từ DXF */
  entity: DxfEntity;
  /** Loại đường */
  lineType: LineType;
  /** Độ tin cậy (0-1) */
  confidence: number;
  /** Nguồn classification */
  source: 'layer' | 'linetype' | 'geometry' | 'manual';
  /** Có thuộc closed contour không */
  isPartOfContour: boolean;
  /** Có nên hiển thị không */
  visible: boolean;
}

/**
 * Options cho line classification
 */
export interface LineClassificationOptions {
  /** Tolerance để check point on boundary */
  boundaryTolerance: number;
  /** Threshold cho construction lines (% of diagonal) */
  constructionThreshold: number;
  /** Threshold cho centerline extension (% of bbox) */
  centerlineExtensionThreshold: number;
}

/**
 * Result của classification
 */
export interface ClassificationResult {
  /** Tất cả entities đã classified */
  entities: ClassifiedEntity[];
  /** Thống kê */
  stats: {
    total: number;
    contour: number;
    bend: number;
    centerline: number;
    construction: number;
    unknown: number;
  };
  /** Warnings */
  warnings: string[];
}

// ============================================================================
// PART ERROR TRACKING TYPES (Phase 2)
// ============================================================================

/**
 * Type of error that can occur in a part
 */
export type PartErrorType =
  | 'OPEN_CONTOUR'      // Contour is not closed
  | 'SELF_INTERSECTING' // Contour intersects itself
  | 'DUPLICATE_ENTITY'  // Duplicate geometry detected
  | 'ZERO_LENGTH'       // Entity has zero length
  | 'INVALID_GEOMETRY'; // Generic invalid geometry

/**
 * Severity of the error
 */
export type PartErrorSeverity = 'error' | 'warning';

/**
 * Error information for a specific part
 */
export interface PartError {
  /** Unique error ID */
  id: string;
  /** Type of error */
  type: PartErrorType;
  /** Severity level */
  severity: PartErrorSeverity;
  /** Human-readable error message */
  message: string;
  /** Index of the contour with the error (if applicable) */
  contourIndex?: number;
  /** IDs of entities involved in this error */
  entityIds: string[];
  /** Can this error be automatically fixed? */
  autoFixable: boolean;
  /** Suggested fix description */
  fixSuggestion?: string;
  /** Location of the error (for UI highlighting) */
  location?: {
    x: number;
    y: number;
  };
}

/**
 * Information about an open contour in a part
 */
export interface OpenContourInfo {
  /** Index of the contour in the source contours array */
  contourIndex: number;
  /** Start point of the gap */
  gapStart: { x: number; y: number };
  /** End point of the gap */
  gapEnd: { x: number; y: number };
  /** Distance of the gap in mm */
  gapDistance: number;
  /** Can this gap be automatically fixed? */
  canAutoFix: boolean;
  /** Entity IDs involved in this open contour */
  entityIds: string[];
}

/**
 * Validation status of a part
 */
export type PartValidationStatus = 'valid' | 'has_errors' | 'has_warnings' | 'unchecked';

/**
 * Extended DetectedPart with error tracking (Phase 2)
 * This extends the base DetectedPart interface
 */
export interface DetectedPartWithErrors extends DetectedPart {
  /** Validation status of this part */
  validationStatus: PartValidationStatus;
  /** List of errors found in this part */
  errors: PartError[];
  /** List of open contours that need to be fixed */
  openContours: OpenContourInfo[];
  /** Count of auto-fixable errors */
  autoFixableCount: number;
}
