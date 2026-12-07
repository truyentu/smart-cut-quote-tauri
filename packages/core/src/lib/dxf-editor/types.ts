/**
 * DXF Repair Editor - Type Definitions
 * Based on DXF_REPAIR_EDITOR_IMPLEMENTATION_GUIDE.md Section 4
 */

// ============================================
// GEOMETRY TYPES
// ============================================

export interface Point2D {
  x: number;
  y: number;
}

export interface BoundingBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

// ============================================
// ENTITY TYPES
// ============================================

export type EntityType = 'LINE' | 'CIRCLE' | 'ARC' | 'POLYLINE';

interface BaseEntity {
  id: string;
  type: EntityType;
  layer: string;
  color: string;
  visible: boolean;
  locked: boolean;
}

export interface LineEntity extends BaseEntity {
  type: 'LINE';
  start: Point2D;
  end: Point2D;
}

export interface CircleEntity extends BaseEntity {
  type: 'CIRCLE';
  center: Point2D;
  radius: number;
}

export interface ArcEntity extends BaseEntity {
  type: 'ARC';
  center: Point2D;
  radius: number;
  startAngle: number; // radians
  endAngle: number;   // radians
}

export type PolylineVertex = Point2D & { bulge?: number };

export interface PolylineEntity extends BaseEntity {
  type: 'POLYLINE';
  vertices: PolylineVertex[];
  closed: boolean;
}

export type CADEntity = LineEntity | CircleEntity | ArcEntity | PolylineEntity;

// ============================================
// ERROR TYPES
// ============================================

export type ErrorType = 'gap' | 'dangling' | 'overlap' | 'duplicate' | 'self-intersect';

export interface GeometryError {
  id: string;
  type: ErrorType;
  entityIds: string[];
  location: Point2D;
  autoFixable: boolean;
  message?: string;
}

export interface GapError extends GeometryError {
  type: 'gap';
  distance: number;
  endpoint1: EndpointInfo;
  endpoint2?: EndpointInfo;
}

export interface DanglingError extends GeometryError {
  type: 'dangling';
  endpoint: EndpointInfo;
}

export interface OverlapError extends GeometryError {
  type: 'overlap';
  overlapLength: number;
  mergeResult: LineEntity;
}

export interface DuplicateError extends GeometryError {
  type: 'duplicate';
  removeEntityId: string;
}

export interface EndpointInfo {
  entityId: string;
  point: Point2D;
  isStart: boolean;
}

// ============================================
// EDITOR STATE TYPES
// ============================================

export type ToolType = 'select' | 'move' | 'drawLine' | 'drawCircle' | 'drawArc' | 'extend' | 'trim' | 'copy' | 'join' | 'delete';

export interface Camera {
  x: number;
  y: number;
  zoom: number;
}

export interface EditorSettings {
  snapEnabled: boolean;
  snapTolerance: number;   // pixels
  showGrid: boolean;
  gridSize: number;        // world units
  gapTolerance: number;    // mm - for gap detection
  autoDetectErrors: boolean;
}

export interface DrawingState {
  tool: 'drawLine' | 'drawArc' | 'drawCircle';
  startPoint: Point2D;
  currentPoint: Point2D;
  previewPoints?: Point2D[];
}

export interface SelectionBox {
  start: Point2D;
  end: Point2D;
}

// ============================================
// SNAP TYPES
// ============================================

export type SnapType =
  | 'endpoint'
  | 'midpoint'
  | 'center'
  | 'intersection'
  | 'quadrant'
  | 'perpendicular'
  | 'tangent'
  | 'nearest'
  | 'grid';

export interface SnapResult {
  point: Point2D;
  type: SnapType;
  entityId?: string;
  distance?: number;
}

// ============================================
// COMMAND TYPES
// ============================================

export interface Command {
  name: string;
  execute(state: EditorState): EditorState;
  undo(state: EditorState): EditorState;
}

// ============================================
// STORE STATE
// ============================================

export interface EditorState {
  // Entities
  entities: Map<string, CADEntity>;

  // Selection
  selectedIds: Set<string>;

  // Errors
  errors: GeometryError[];

  // Camera/View
  camera: Camera;

  // Tool state
  activeTool: ToolType;
  drawingState: DrawingState | null;
  selectionBox: SelectionBox | null;

  // Snap
  currentSnap: SnapResult | null;

  // Undo/Redo
  undoStack: Command[];
  redoStack: Command[];

  // Settings
  settings: EditorSettings;

  // UI state
  isDragging: boolean;
  isLoading: boolean;
}

// ============================================
// SPATIAL INDEX TYPES
// ============================================

export interface SpatialIndexItem {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  entityId: string;
  type: 'entity' | 'endpoint';
  data?: Record<string, unknown>;
}

// ============================================
// TOOL CONTEXT
// ============================================

export interface ToolContext {
  worldPos: Point2D;
  screenPos: Point2D;
  snap: SnapResult | null;
  shiftKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
}

// ============================================
// PART ISOLATION TYPES (for multi-part DXF editing)
// ============================================

export interface PartIsolationInfo {
  /** Part index within the multi-part DXF (0-based) */
  partIndex: number;
  /** Source contour indices for this part */
  sourceContourIndices: number[];
  /** Bounding box of the part for edit restriction */
  boundingBox: BoundingBox;
  /** Original entity IDs that belong to this part (Phase 3: for accurate save) */
  originalEntityIds?: string[];
}

// ============================================
// COMPONENT PROPS
// ============================================

export interface DxfRepairEditorProps {
  initialEntities: CADEntity[];
  /** Part isolation info for editing a specific part from multi-part DXF */
  partIsolation?: PartIsolationInfo;
  onSave: (entities: CADEntity[]) => void;
  onCancel: () => void;
  width?: number;
  height?: number;
}

// ============================================
// DXF PARSER ENTITY (for conversion)
// ============================================

export interface DxfParserEntity {
  type: string;
  handle?: string;
  layer?: string;
  color?: number;
  vertices?: Array<{ x: number; y: number; z?: number }>;
  center?: { x: number; y: number; z?: number };
  radius?: number;
  startAngle?: number;
  endAngle?: number;
  shape?: boolean; // closed polyline
}

// ============================================
// ERROR STATS
// ============================================

export interface ErrorStats {
  total: number;
  gaps: number;
  danglers: number;
  overlaps: number;
  duplicates: number;
  autoFixable: number;
}

// ============================================
// DIMENSION INPUT TYPES
// ============================================

export type DimensionInputMode = 'line' | 'circle' | 'arc' | null;

export interface DimensionInputState {
  /** Current input mode based on active drawing tool */
  mode: DimensionInputMode;
  /** Whether input is currently active (waiting for user input) */
  isActive: boolean;
  /** Screen position for the input overlay */
  screenPosition: Point2D;
  /** Current values being edited */
  values: {
    length?: number;
    angle?: number;
    radius?: number;
  };
  /** Which field is currently focused */
  activeField: 'length' | 'angle' | 'radius' | null;
  /** Start point for the current drawing operation */
  startPoint: Point2D | null;
  /** Entity ID being edited (for editing existing entities via double-click) */
  editingEntityId: string | null;
}
