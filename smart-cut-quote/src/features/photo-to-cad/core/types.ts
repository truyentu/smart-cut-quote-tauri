/**
 * Shared Data Contract for SmartCut Photo -> 2D CAD Lab.
 * Consumed by @aruco-calib, @cv-fitter, @app-ui, and @verifier.
 */

export interface RgbaImage {
  width: number;
  height: number;
  data: Uint8ClampedArray;
  filename?: string;
  exifWarning?: string;
}

export interface Point2D {
  x: number;
  y: number;
}

export type CalibrationMode = 'aruco-auto' | 'manual-reference' | 'a4-paper';

export type BoardType = 'a4-board' | 'lsquare-300x200';

export interface CalibrationConfig {
  mode: CalibrationMode;
  boardType: BoardType;
  /** Sheet metal thickness in mm (used for top-face parallax compensation) */
  thicknessMm: number;
  /** Approximate camera-to-table height in mm (default ~450 mm) */
  cameraHeightMm: number;
  /** Known real-world dimension in mm for manual-reference mode */
  referenceMm?: number;
  /** Axis or two-point caliper segment that referenceMm corresponds to */
  referenceAxis?: 'width' | 'height' | 'two-point';
  /** Caliper start point in pixel coordinates (for referenceAxis === 'two-point') */
  refP1?: Point2D;
  /** Caliper end point in pixel coordinates (for referenceAxis === 'two-point') */
  refP2?: Point2D;
  /** Optional nominal fallback scale (mm/px) when uncalibrated (default 0.15) */
  fallbackMmPerPx?: number;
}

export interface DetectedArucoMarker {
  id: number;
  /** Corner points in source image pixel coordinates (TL, TR, BR, BL) */
  corners: [Point2D, Point2D, Point2D, Point2D];
  center: Point2D;
  hammingDistance?: number;
}

export interface CalibrationResult {
  ok: boolean;
  modeUsed: CalibrationMode;
  /** Millimeters per pixel of rectifiedImage (already parallax-adjusted if applicable) */
  mmPerPx: number;
  /** 9-element row-major 3x3 homography matrix (source px -> rectified px) */
  homography?: number[];
  detectedMarkerIds: number[];
  detectedMarkers?: DetectedArucoMarker[];
  tiltDegEstimate: number;
  warnings: string[];
  rectifiedImage: RgbaImage;
  /** Top-face parallax multiplier: clamp(1 - thicknessMm / cameraHeightMm, 0.85, 1.0) */
  parallaxScaleFactor: number;
}

export type PrimitiveRole = 'outer' | 'hole' | 'slot';
export type CadLayer = '0' | 'DIM';

export interface CadPrimitiveBase {
  id: string;
  role: PrimitiveRole;
  layer: CadLayer;
}

export interface LinePrimitive extends CadPrimitiveBase {
  type: 'LINE';
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface CirclePrimitive extends CadPrimitiveBase {
  type: 'CIRCLE';
  cx: number;
  cy: number;
  r: number;
  source?: 'bright-hole' | 'dark-cavity';
  suggestedStdMm?: number;
}

export interface ArcPrimitive extends CadPrimitiveBase {
  type: 'ARC';
  cx: number;
  cy: number;
  r: number;
  /** Start angle in degrees (CCW from +X) */
  startAngleDeg: number;
  /** End angle in degrees (CCW from +X) */
  endAngleDeg: number;
}

export interface SlotPrimitive extends CadPrimitiveBase {
  type: 'SLOT';
  center: Point2D;
  /** Overall slot length end-to-end in mm */
  length: number;
  /** Slot width (= 2 * radius) in mm */
  width: number;
  /** Orientation of slot major axis in degrees */
  angleDeg: number;
  /** End-cap radius (= width / 2) in mm */
  radius: number;
  source?: 'bright-hole' | 'dark-cavity';
}

export interface PolylineVertex {
  x: number;
  y: number;
  /** DXF bulge = tan(includedAngle / 4) for arc segment from this vertex to the next */
  bulge?: number;
}

export interface PolylinePrimitive extends CadPrimitiveBase {
  type: 'POLYLINE';
  vertices: PolylineVertex[];
  closed: boolean;
}

export type CadPrimitive =
  | LinePrimitive
  | CirclePrimitive
  | ArcPrimitive
  | SlotPrimitive
  | PolylinePrimitive;

export type SymmetryMasterSide = 'auto' | 'left' | 'right';

export interface TraceParams {
  /** Foreground segmentation sensitivity (0..1) */
  sensitivity: number;
  /** Cast shadow rejection strength (0..1) */
  shadowReject: number;
  /** Dark-cavity small hole/slot detection sensitivity (0..1) */
  darkHoleBoost: number;
  minHoleDiaMm: number;
  maxHoleDiaMm: number;
  /** Snap nearly horizontal/vertical outer edges to 0/90 degrees */
  snapOrtho: boolean;
  /** Round detected circular holes to nearest metric standard drill/bolt clearance size */
  roundStandardHoles: boolean;
  /** Douglas-Peucker / primitive fit tolerance in mm */
  fitToleranceMm: number;
  /** v2: Automatically detect & enforce bilateral reflection symmetry (default true) */
  enforceSymmetry?: boolean;
  /** v2: Which side drives symmetric reconstruction ('auto' uses sub-pixel edge SNR) */
  symmetryMasterSide?: SymmetryMasterSide;
  /** v2: Enforce parallel opposing edges & constant strip width on ribbons/frames (default true) */
  enforceParallelStrip?: boolean;
  /** v2: Equalize symmetric or clustered hole & slot groups to unified dimensions (default true) */
  equalizeHoleGroups?: boolean;
  /** v2: Auto-level exported DXF to upright 0.00 deg datum frame (default true) */
  autoLevelDxf?: boolean;
}

export type ScaleStatus = 'calibrated-aruco' | 'calibrated-manual' | 'estimated-uncalibrated';

export interface DesignIntentSummary {
  datumAngleDeg: number;
  symmetryApplied: boolean;
  symmetryScore: number;
  symmetryAxisCenterMm?: Point2D;
  symmetryAxisAngleDeg?: number;
  parallelStripApplied: boolean;
  stripWidthMm?: number;
  solverUsed: 'planegcs' | 'analytic-fallback';
  equalizedHoleGroups: number;
  constraintsSummary: string[];
}

export interface HoleReportEntry {
  id: string;
  kind: 'circle' | 'slot';
  cxMm: number;
  cyMm: number;
  diameterMm: number;
  lengthMm?: number;
  widthMm?: number;
  angleDeg?: number;
  suggestedStdMm?: number;
  source: 'bright-hole' | 'dark-cavity';
  /** Optional equalized hole/slot group identifier (e.g. 'G1', 'S1') */
  groupId?: string;
}

export interface TraceReport {
  widthMm: number;
  heightMm: number;
  areaMm2: number;
  cutPerimeterMm: number;
  outerCount: number;
  holeCount: number;
  slotCount: number;
  holes: HoleReportEntry[];
  warnings: string[];
  scaleStatus: ScaleStatus;
  /** Optional bounding box in mm space matching primitives coordinates */
  bboxMm?: { minX: number; minY: number; maxX: number; maxY: number };
  /** v2: Detected GlobFit design intent & PlaneGCS constraint solve metadata */
  designIntent?: DesignIntentSummary;
}

export interface TraceOutput {
  calibration: CalibrationResult;
  primitives: CadPrimitive[];
  report: TraceReport;
  dxfText: string;
  debugMasks?: {
    foreground: Uint8Array;
    holes: Uint8Array;
    width: number;
    height: number;
  };
}

/** Alias matching SmartCut Quote integration contract (`TracePipelineOutput`). */
export type TracePipelineOutput = TraceOutput;

export interface DxfExportOptions {
  /** Include non-cut dimension annotations on layer DIM (default true) */
  includeDimensions?: boolean;
  /** Optional part name / filename label for title note on layer DIM */
  partName?: string;
  /** Optional custom note appended on layer DIM */
  note?: string;
  /** Rotate exported CAD entities by -datumAngleDeg so DXF opens dead-level 0.00 deg (default true) */
  autoLevelDxf?: boolean;
}

export const DEFAULT_CALIBRATION_CONFIG: CalibrationConfig = {
  mode: 'aruco-auto',
  boardType: 'a4-board',
  thicknessMm: 2,
  cameraHeightMm: 450,
  referenceAxis: 'width',
  fallbackMmPerPx: 0.15,
};

export const DEFAULT_TRACE_PARAMS: TraceParams = {
  sensitivity: 0.5,
  shadowReject: 0.55,
  darkHoleBoost: 0.55,
  minHoleDiaMm: 2.5,
  maxHoleDiaMm: 200,
  snapOrtho: true,
  roundStandardHoles: true,
  fitToleranceMm: 0.4,
  enforceSymmetry: true,
  symmetryMasterSide: 'auto',
  enforceParallelStrip: true,
  equalizeHoleGroups: true,
  autoLevelDxf: true,
};

export const STANDARD_METRIC_HOLES_MM: readonly number[] = [
  3.0, 3.2, 3.5, 4.0, 4.2, 4.5, 5.0, 5.2, 5.5, 6.0, 6.5, 6.8, 7.0,
  8.0, 8.5, 9.0, 10.0, 10.5, 11.0, 12.0, 12.5, 13.0, 14.0, 15.0,
  16.0, 17.5, 18.0, 20.0, 22.0, 24.0, 25.0, 28.0, 30.0, 32.0, 35.0,
  40.0, 45.0, 50.0, 60.0, 70.0, 80.0, 90.0, 100.0, 110.0, 120.0,
];
