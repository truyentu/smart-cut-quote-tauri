/**
 * TypeScript types for DXF converter
 * Ported from refactor_dxf_converter_js
 */

// ===== DXF Parser Types =====

export interface Point2D {
  x: number;
  y: number;
}

export interface Point3D extends Point2D {
  z: number;
}

export interface DxfEntity {
  type: string;
  handle: string;
  layer: string;
  color?: number;
  vertices?: Point2D[];
  center?: Point2D;
  radius?: number;
  startAngle?: number;
  endAngle?: number;
  majorAxisEndPoint?: Point2D;
  bulge?: number;
  controlPoints?: Point2D[];
}

export interface DxfData {
  entities: DxfEntity[];
  tables?: any;
  blocks?: any;
  header?: any;
}

export interface ParseResult {
  success: boolean;
  data: DxfData | null;
  error: string | null;
}

// ===== Contour Types =====

export interface Contour {
  entities: DxfEntity[];
  isClosed: boolean;
  length: number;
}

export interface ContourBuildOptions {
  tolerance?: number;
  autoClose?: boolean;
  minContourLength?: number;
}

// ===== Geometry Types =====

export type Polygon = [number, number][];

export interface BoundingBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
}

export interface Shape {
  exterior: Polygon;
  holes: Polygon[];
  boundingBox: BoundingBox;
}

// ===== Nesting Input Types (Sparrow Format) =====

export interface NestingItem {
  id: number;
  quantity: number;
  shape: {
    exterior: Polygon;
    interiors: Polygon[];
  };
  allowed_rotations: number[];
  metadata?: {
    filename: string;
    originalEntityCount: number;
    contourCount: number;
    boundingBox: BoundingBox;
  };
}

export interface NestingConfig {
  bin: {
    width: number;
    height: number;
  };
  spacing: number;
  arcSegments?: number;
  splineSegments?: number;
  allowRotations?: boolean;
  rotationSteps?: number;
  tolerance?: number;
  autoClose?: boolean;
}

export interface NestingInput {
  items: NestingItem[];
  config: NestingConfig;
}

// ===== Conversion Types =====

export interface DxfFileInput {
  name: string;
  content: string;
  quantity?: number;
}

export interface ConversionError {
  file: string;
  stage: string;
  message: string;
}

export interface ConversionWarning {
  file: string;
  message: string;
}

export interface ConversionResult {
  success: boolean;
  json: NestingInput | null;
  errors: ConversionError[];
  warnings: ConversionWarning[];
  message?: string;
  stats?: {
    totalFiles: number;
    successfulFiles: number;
    failedFiles: number;
    totalItems: number;
  };
}

export interface ConversionSettings {
  bin?: {
    width: number;
    height: number;
  };
  spacing?: number;
  arcSegments?: number;
  splineSegments?: number;
  allowRotations?: boolean;
  rotationSteps?: number;
  tolerance?: number;
  autoClose?: boolean;
}

// ===== Validation Types =====

export interface ValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
}

// ===== Statistics Types =====

export interface EntityStats {
  [entityType: string]: number;
}

export interface ConversionStats {
  status: 'success' | 'failed';
  message?: string;
  totalFiles?: number;
  successfulFiles?: number;
  failedFiles?: number;
  totalItems?: number;
  errorCount: number;
  warningCount: number;
  totalPoints?: number;
  jsonSize?: number;
}
