export * from './types';
export * from './services/bendCompensationService';
export * from './services/bendingPricingService';
export * from './services/vnWorkshopPresets';
export * from './services/vnCadFontDecoder';
export * from './services/cadTextAnnotationParser';
export * from './services/dxfGeometryDeduplicator';
export * from './services/miniErpHelpers';

// DXF Converter - re-export all except names that conflict with ./types (DxfEntity, DxfEntityType)
// Consumers should import those directly from '@smart-cut/core/lib/dxf-converter' if needed.
export {
  // Converter functions
  convertDxfToJson,
  convertSingleDxf,
  getConversionStats,

  // JSON formatter
  formatSparrowJson,
  validateSparrowJson,
  stringifySparrowJson,
  getJsonStats,

  // Multi-part detection
  MultiPartDetector,
  detectMultipleParts,
  detectMultiplePartsWithValidation,

  // Part validator
  validatePart,
  validateAllParts,
  findOpenContourIndices,
  getValidationSummary,

  // Line classification
  LineClassifier,
  AdvancedLineClassifier,
  classifyAndFilterLines,
  classifyDxfEntities,
  classifyExplicitSheetMetalLayer,
  isNonCuttingSheetMetalLayer,
  isLineEntity,
  getInternalLines,
  getContourEntities,
  isAnnotationLineType,
  LINE_COLORS,
  LINE_STYLES,

  // Utility modules
  UnionFind,
  SpatialIndex,
  computeBoundingBox,
  bboxContains,
  bboxOverlaps,
  buildContainmentHierarchy,
  extractPartsFromHierarchy,
  extractSimpleParts,
  pointInPolygon,
  polygonContains,
  ensureCCW,
  ensureCW,

  // Main entry points
  convertDxfContent,
  convertMultipleDxf,
} from './lib/dxf-converter';

// Re-export DXF converter types that don't conflict with ./types
export type {
  // Basic geometry
  Point2D,
  Point3D,
  PointTuple,
  BoundingBox,

  // DXF entities (specific converter entity types - no conflict)
  DxfLineEntity,
  DxfCircleEntity,
  DxfArcEntity,
  DxfPolylineEntity,
  DxfEllipseEntity,
  DxfSplineEntity,
  DxfDocument,

  // Options & configuration
  DxfConverterOptions,
  ConversionSettings,

  // Output types
  SparrowJson,
  SparrowItem,
  SparrowShape,
  NestingInputItem,
  NestingInputShape,

  // Results
  ConversionResult,
  ConversionError,
  ConversionWarning,
  ConversionStats,

  // Input types
  DxfFileInput,

  // Multi-part detection types
  ContourWithMetadata,
  ContourNode,
  DetectedPart,
  MultiPartDetectionConfig,
  MultiPartDetectionResult,
  MultiPartDetectionResultWithErrors,
  DetectedPartWithErrors,
  PartError,
  PartValidationStatus,
  OpenContourInfo,

  // Line classification types
  LineType,
  ClassifiedEntity,
  LineClassificationOptions,
  ClassificationResult,

  // Main entry point types
  ConvertDxfContentOptions,
  ConvertDxfContentResult,
} from './lib/dxf-converter';

// Re-export conflicting DXF types with prefixed aliases
export type {
  DxfEntity as DxfConverterEntity,
  DxfEntityType as DxfConverterEntityType,
} from './lib/dxf-converter';

// DWG Converter — Node/Tauri backend only (spawns ODAFileConverter).
// Do NOT import this namespace from browser code; it uses node:fs/child_process.
// Browser code should call the server API that wraps it.
export {
  OdaConverterAdapter,
  getDefaultAdapter as getDwgDefaultAdapter,
  setDefaultAdapter as setDwgDefaultAdapter,
  convertDwgFile,
  convertDwgBuffer,
  isDwgConversionAvailable,
  DwgConvertError,
} from './lib/dwg-converter';

export type {
  DwgConverterAdapter,
  DwgConvertOptions,
  DwgConvertResult,
  DwgTargetDxfVersion,
} from './lib/dwg-converter';
