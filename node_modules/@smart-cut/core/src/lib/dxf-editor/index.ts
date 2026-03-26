/**
 * DXF Repair Editor - Library Index
 * Main entry point for the dxf-editor library
 */

// Store
export { useEditorStore } from './store';

// Types
export type {
  // Geometry types
  Point2D,
  BoundingBox,

  // Entity types
  EntityType,
  CADEntity,
  LineEntity,
  CircleEntity,
  ArcEntity,
  PolylineEntity,

  // Error types
  ErrorType,
  GeometryError,
  GapError,
  DanglingError,
  OverlapError,
  DuplicateError,
  EndpointInfo,

  // Editor state types
  ToolType,
  Camera,
  EditorSettings,
  DrawingState,
  SelectionBox,

  // Snap types
  SnapType,
  SnapResult,

  // Command types
  Command,

  // State types
  EditorState,
  SpatialIndexItem,
  ToolContext,

  // Component props
  DxfRepairEditorProps,

  // Parser types
  DxfParserEntity,

  // Stats
  ErrorStats,
} from './types';

// Utility functions
export {
  // DXF conversion
  convertDxfToCADEntity,
  convertDxfEntitiesToCAD,
  convertCADEntityToDxf,
  generateDxfContent,
  calculateBoundingBox,
  validateEntity,
  cloneEntity,

  // Geometry utilities
  distance,
  pointsEqual,
  midpoint,
  lerp,
  normalize,
  dot,
  cross,
  perpendicular,
  angleToPoint,
  pointAtAngle,
  distanceToLineSegment,
  nearestPointOnLineSegment,
  lineSegmentsIntersect,
  getEntityEndpoints,
  getEntityCenter,
  getEntityLength,
  pointInPolygon,
  isPointNearEntity,
  translateEntity,
  areLinesCollinear,
} from './utils';

// Auto-fix functions
export {
  fixError,
  fixAllErrorsOfType,
  fixAllErrors,
  applyFixResults,
  fixGap,
  fixAllGaps,
  fixDangling,
  fixAllDangling,
  fixOverlap,
  fixAllOverlaps,
  fixDuplicate,
  findDuplicates,
} from './autofix';
