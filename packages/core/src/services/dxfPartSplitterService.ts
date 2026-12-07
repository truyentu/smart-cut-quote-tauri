/**
 * DXF Part Splitter Service
 *
 * Detects and splits multi-part DXF files into separate logical parts.
 * Each part can then have its own configuration (quantity, material, thickness).
 */

import { getFileService } from '../platform';
import {
  parseDxf,
  filterEntitiesByType,
  filterOutAnnotationLayers,
  filterOutAnnotationLineTypes,
  getStartPoint,
  getEndPoint,
  isClosedEntity,
} from '../lib/dxf-converter/dxfParser';
import { buildContours } from '../lib/dxf-converter/contourBuilder';
import {
  classifyExplicitSheetMetalLayer,
  isNonCuttingSheetMetalLayer,
} from '../lib/dxf-converter/lineClassifier';
import { detectMultipleParts } from '../lib/dxf-converter/multiPartDetector';
import {
  preprocessParsedDxf,
  serializeNormalizedDxf,
} from '../lib/dxf-converter/dxfPreprocessor';
import { filterDrawingFramesAndTables } from '../lib/dxf-converter/frameAndNoiseFilter';
import {
  arcToPoints,
  calculateSignedArea,
  circleToPoints,
  ellipseToPoints,
  pointInPolygon,
  polylineToPoints,
  splineToPoints,
} from '../lib/dxf-converter/geometryUtils';
import {
  groupCollinearBendSegments,
  type Raw2DBendSegment,
} from './bendingPricingService';
import { decodeCadText } from './vnCadFontDecoder';
import type {
  Contour,
  PointTuple,
  DetectedPart,
  DxfEntity,
  DxfLineEntity,
  DxfCircleEntity,
  DxfArcEntity,
  DxfEllipseEntity,
  DxfPolylineEntity,
  DxfSplineEntity,
  DxfTextEntity,
  CadBomTable,
  CadLeaderCallout,
  DxfUnitInfo,
  ExcludedNoiseItem,
  BoundingBox,
  InternalLine,
  OriginalDxfData,
} from '../lib/dxf-converter/types';
import type { DxfFile, SheetMetalPartMeta } from '../types/quote';

// ============================================================================
// Duplicate Entity Detection & Removal
// ============================================================================

/**
 * Check if two entities have the same geometry
 * Handles LINE, POLYLINE, LWPOLYLINE, CIRCLE, ARC
 */
function areEntitiesGeometricallyEqual(a: DxfEntity, b: DxfEntity, tolerance: number = 0.01): boolean {
  // Must be same type
  if (a.type !== b.type) return false;

  switch (a.type) {
    case 'LINE': {
      const lineA = a as DxfLineEntity;
      const lineB = b as DxfLineEntity;
      if (lineA.vertices.length !== 2 || lineB.vertices.length !== 2) return false;

      // Check both directions (A→B or B→A)
      const sameDirection =
        Math.abs(lineA.vertices[0].x - lineB.vertices[0].x) < tolerance &&
        Math.abs(lineA.vertices[0].y - lineB.vertices[0].y) < tolerance &&
        Math.abs(lineA.vertices[1].x - lineB.vertices[1].x) < tolerance &&
        Math.abs(lineA.vertices[1].y - lineB.vertices[1].y) < tolerance;

      const reversedDirection =
        Math.abs(lineA.vertices[0].x - lineB.vertices[1].x) < tolerance &&
        Math.abs(lineA.vertices[0].y - lineB.vertices[1].y) < tolerance &&
        Math.abs(lineA.vertices[1].x - lineB.vertices[0].x) < tolerance &&
        Math.abs(lineA.vertices[1].y - lineB.vertices[0].y) < tolerance;

      return sameDirection || reversedDirection;
    }

    case 'LWPOLYLINE':
    case 'POLYLINE': {
      const polyA = a as DxfPolylineEntity;
      const polyB = b as DxfPolylineEntity;

      // Must have same vertex count
      if (polyA.vertices.length !== polyB.vertices.length) return false;
      if (polyA.vertices.length === 0) return false;

      // Check if all vertices match (with possible starting point offset for closed polylines)
      const vertexCount = polyA.vertices.length;

      // Try direct match
      let directMatch = true;
      for (let i = 0; i < vertexCount; i++) {
        if (Math.abs(polyA.vertices[i].x - polyB.vertices[i].x) > tolerance ||
            Math.abs(polyA.vertices[i].y - polyB.vertices[i].y) > tolerance) {
          directMatch = false;
          break;
        }
      }
      if (directMatch) return true;

      // For closed polylines, try rotated match (different starting vertex)
      if (polyA.closed || polyB.closed) {
        for (let offset = 1; offset < vertexCount; offset++) {
          let rotatedMatch = true;
          for (let i = 0; i < vertexCount; i++) {
            const j = (i + offset) % vertexCount;
            if (Math.abs(polyA.vertices[i].x - polyB.vertices[j].x) > tolerance ||
                Math.abs(polyA.vertices[i].y - polyB.vertices[j].y) > tolerance) {
              rotatedMatch = false;
              break;
            }
          }
          if (rotatedMatch) return true;
        }
      }

      return false;
    }

    case 'CIRCLE': {
      const circleA = a as DxfCircleEntity;
      const circleB = b as DxfCircleEntity;
      return Math.abs(circleA.center.x - circleB.center.x) < tolerance &&
             Math.abs(circleA.center.y - circleB.center.y) < tolerance &&
             Math.abs(circleA.radius - circleB.radius) < tolerance;
    }

    case 'ARC': {
      const arcA = a as DxfArcEntity;
      const arcB = b as DxfArcEntity;
      return Math.abs(arcA.center.x - arcB.center.x) < tolerance &&
             Math.abs(arcA.center.y - arcB.center.y) < tolerance &&
             Math.abs(arcA.radius - arcB.radius) < tolerance &&
             Math.abs(arcA.startAngle - arcB.startAngle) < 0.1 &&
             Math.abs(arcA.endAngle - arcB.endAngle) < 0.1;
    }

    default:
      return false;
  }
}

/**
 * Remove duplicate entities from array
 * Keeps the first occurrence, removes subsequent duplicates
 *
 * @param entities - Array of DXF entities
 * @param tolerance - Tolerance for geometry comparison (default 0.01mm)
 * @returns Array with duplicates removed and count of removed entities
 */
function removeDuplicateEntities(
  entities: DxfEntity[],
  tolerance: number = 0.01
): { entities: DxfEntity[]; removedCount: number } {
  const result: DxfEntity[] = [];
  let removedCount = 0;

  for (const entity of entities) {
    // Check if this entity is duplicate of any already added
    let isDuplicate = false;

    for (const existing of result) {
      if (areEntitiesGeometricallyEqual(entity, existing, tolerance)) {
        isDuplicate = true;
        removedCount++;
        break;
      }
    }

    if (!isDuplicate) {
      result.push(entity);
    }
  }

  return { entities: result, removedCount };
}

// ============================================================================
// Text Glyph / Annotation Filter
// ============================================================================

/**
 * Minimum bounding box dimension (mm) for a real cutting part.
 * Entities/contours smaller than this are considered text annotations,
 * dimension markers, or other CAD artifacts from SolidWorks/AutoCAD.
 *
 * Rationale: Laser/plasma cut parts are almost always > 15mm.
 * Text glyphs from SolidWorks DXF export are typically 1-11mm.
 */
const MIN_REAL_PART_DIMENSION_MM = 15;

/**
 * Get bounding box dimensions of an entity
 */
function getEntityBoundingBox(entity: DxfEntity): { width: number; height: number } {
  switch (entity.type) {
    case 'LINE': {
      const line = entity as DxfLineEntity;
      const w = Math.abs(line.vertices[1].x - line.vertices[0].x);
      const h = Math.abs(line.vertices[1].y - line.vertices[0].y);
      // LINE length is the diagonal, use it as max dimension proxy
      return { width: w, height: h };
    }
    case 'CIRCLE': {
      const circle = entity as DxfCircleEntity;
      const d = circle.radius * 2;
      return { width: d, height: d };
    }
    case 'ARC': {
      const arc = entity as DxfArcEntity;
      const d = arc.radius * 2;
      return { width: d, height: d };
    }
    case 'LWPOLYLINE':
    case 'POLYLINE': {
      const poly = entity as DxfPolylineEntity;
      if (!poly.vertices || poly.vertices.length === 0) return { width: 0, height: 0 };
      const pts = polylineToPoints(poly, 16);
      if (pts.length === 0) return { width: 0, height: 0 };
      const xs = pts.map(v => v[0]);
      const ys = pts.map(v => v[1]);
      return {
        width: Math.max(...xs) - Math.min(...xs),
        height: Math.max(...ys) - Math.min(...ys),
      };
    }
    case 'ELLIPSE': {
      const ellipse = entity as DxfEllipseEntity;
      const pts = ellipseToPoints(ellipse, 32);
      if (pts.length === 0) return { width: 0, height: 0 };
      const xs = pts.map(v => v[0]);
      const ys = pts.map(v => v[1]);
      return {
        width: Math.max(...xs) - Math.min(...xs),
        height: Math.max(...ys) - Math.min(...ys),
      };
    }
    case 'SPLINE': {
      const spline = entity as DxfSplineEntity;
      if (!spline.controlPoints || spline.controlPoints.length === 0) return { width: 0, height: 0 };
      const xs = spline.controlPoints.map(v => v.x);
      const ys = spline.controlPoints.map(v => v.y);
      return {
        width: Math.max(...xs) - Math.min(...xs),
        height: Math.max(...ys) - Math.min(...ys),
      };
    }
    default:
      return { width: 0, height: 0 };
  }
}

/**
 * Filter out text glyph entities exported from SolidWorks / AutoCAD.
 *
 * When SolidWorks exports DXF with text annotations (notes, dimensions, etc.),
 * the text characters are converted to tiny closed LWPOLYLINE shapes
 * (typically 1-11mm bounding box). These are NOT real cutting geometry.
 *
 * This filter removes:
 * 1. Self-contained closed entities (CIRCLE, closed LWPOLYLINE) smaller than threshold
 * 2. Open entities (LINE, ARC) smaller than threshold that are NOT connected to larger entities
 *
 * For open entities (LINE, ARC), we only filter if the entity is "isolated" —
 * its endpoints don't connect to any larger entity within tolerance.
 * This prevents removing small LINE/ARC segments that are part of a real part contour.
 */
function filterTextGlyphEntities(
  entities: DxfEntity[],
  minDimension: number = MIN_REAL_PART_DIMENSION_MM,
  connectionTolerance: number = 1.0
): { entities: DxfEntity[]; removedCount: number } {
  // Separate into large entities (definitely keep) and small entities (check further)
  const large: DxfEntity[] = [];
  const small: DxfEntity[] = [];

  for (const entity of entities) {
    const bbox = getEntityBoundingBox(entity);
    const maxDim = Math.max(bbox.width, bbox.height);

    if (maxDim >= minDimension) {
      large.push(entity);
    } else {
      small.push(entity);
    }
  }

  if (small.length === 0) {
    return { entities, removedCount: 0 };
  }

  // For small entities, check if they are self-contained (text glyphs)
  // or connected to large entities (part of a real contour)

  // Collect all endpoints from large entities for connectivity check
  const largeEndpoints: Array<{ x: number; y: number }> = [];
  for (const entity of large) {
    if (!isClosedEntity(entity)) {
      const start = getStartPoint(entity);
      const end = getEndPoint(entity);
      if (start) largeEndpoints.push(start);
      if (end) largeEndpoints.push(end);
    }
  }

  const result: DxfEntity[] = [...large];
  let removedCount = 0;

  for (const entity of small) {
    // Small closed entities could be bolt holes inside a part — keep them
    if (isClosedEntity(entity)) {
      result.push(entity);
      continue;
    }

    // Open small entities (LINE, ARC): check connectivity to large entities
    const start = getStartPoint(entity);
    const end = getEndPoint(entity);
    let connected = false;

    for (const ep of largeEndpoints) {
      const distToStart = Math.sqrt((ep.x - start.x) ** 2 + (ep.y - start.y) ** 2);
      const distToEnd = Math.sqrt((ep.x - end.x) ** 2 + (ep.y - end.y) ** 2);

      if (distToStart < connectionTolerance || distToEnd < connectionTolerance) {
        connected = true;
        break;
      }
    }

    if (connected) {
      // Small but connected to larger geometry → keep (part of a real contour)
      result.push(entity);
    } else {
      // Small and isolated → text glyph → remove
      removedCount++;
    }
  }

  return { entities: result, removedCount };
}

// ============================================================================
// Main Service Functions
// ============================================================================

/**
 * Result of splitting a DXF file into parts
 */
export interface SplitPartResult {
  /** Part index within the original file (array index, stable across re-parsing) */
  partIndex: number;
  /** Detection ID from multiPartDetector (used for partEntityMapping lookup) */
  detectionId: number;
  /** Bounding box of this part */
  boundingBox: BoundingBox;
  /** Number of contours in this part */
  contourCount: number;
  /** Number of holes in this part */
  holeCount: number;
  /** Estimated cut length for this part (mm) */
  estimatedCutLength: number;
  /** Source contour indices */
  sourceContourIndices: number[];
  /** Original entity IDs that belong to this part (Phase 3: for accurate save) */
  originalEntityIds: string[];
  /** Exterior polygon points */
  exteriorPolygon: PointTuple[];
  /** Hole polygons */
  holePolygons: PointTuple[][];
  /** Internal lines (bend lines, centerlines, etc.) */
  internalLines: InternalLine[];
  /** Auto-extracted 2D sheet metal bend metadata (when BEND layers exist) */
  sheetMetalMeta?: SheetMetalPartMeta;
}

/**
 * Result of analyzing a DXF file for multi-part splitting
 */
export interface DxfAnalysisResult {
  /** Whether the file contains multiple parts */
  isMultiPart: boolean;
  /** Total number of parts detected */
  partCount: number;
  /** Individual part details */
  parts: SplitPartResult[];
  /** Any warnings during analysis */
  warnings: string[];
  /** Original file path */
  originalFilePath: string;
  /** Original file name */
  originalFileName: string;
  /** Original DXF data for split preview (entities, text, leaders, excluded frames) */
  originalDxfData?: OriginalDxfData;
  /** Whether file has open contours (cannot be processed) */
  hasOpenContours?: boolean;
  /** Detected DXF $INSUNITS info (for non-mm conversion confirmation) */
  unitInfo?: DxfUnitInfo;
  /** Excluded drawing frames / BOM tables separated before clustering */
  excludedNoiseItems?: ExcludedNoiseItem[];
  /** Extracted BOM tables from ACAD_TABLE entities */
  bomTables?: CadBomTable[];
  /** Extracted leader/MLeader callouts */
  leaderCallouts?: CadLeaderCallout[];
  /** Map of UPPERCASE DXF text style name -> font filename */
  styleFontMap?: Record<string, string>;
  /** Fallback text entities extracted from Paper Space (used only if ModelSpace has none) */
  paperSpaceTexts?: DxfTextEntity[];
  /** True when INSERT/MINSERT were exploded, PaperSpace removed, or unit scaling applied */
  wasTransformed?: boolean;
  /** Serialized normalized mm DXF when `wasTransformed` is true */
  normalizedDxfContent?: string;
}

export interface AnalyzeDxfOptions {
  /** Convert explicit non-mm $INSUNITS (inch/feet/cm/m) to mm automatically (default: true) */
  applyUnitScale?: boolean;
  /** Explicit scale override (e.g. 1 to keep raw coordinates despite $INSUNITS=1) */
  explicitScaleOverride?: number;
  /** Disable drawing-frame / BOM filtering when user wants raw contours (default: false) */
  disableFrameFilter?: boolean;
}

function partitionNonCuttingSheetMetalEntities(entities: DxfEntity[]): {
  bendLayerEntities: DxfEntity[];
  nonCuttingMarkEntities: DxfEntity[];
  cuttingCandidateEntities: DxfEntity[];
} {
  const bendLayerEntities: DxfEntity[] = [];
  const nonCuttingMarkEntities: DxfEntity[] = [];
  const cuttingCandidateEntities: DxfEntity[] = [];

  for (const entity of entities) {
    const explicitType = classifyExplicitSheetMetalLayer(entity.layer);
    if (explicitType === 'bend') {
      bendLayerEntities.push(entity);
    } else if (isNonCuttingSheetMetalLayer(entity.layer)) {
      nonCuttingMarkEntities.push(entity);
    } else {
      cuttingCandidateEntities.push(entity);
    }
  }

  return { bendLayerEntities, nonCuttingMarkEntities, cuttingCandidateEntities };
}

function extractRaw2DBendSegments(bendEntities: DxfEntity[]): Raw2DBendSegment[] {
  const { entities: deduped } = removeDuplicateEntities(bendEntities, 0.01);
  const segments: Raw2DBendSegment[] = [];

  for (const entity of deduped) {
    if (entity.type === 'LINE') {
      const line = entity as DxfLineEntity;
      if (line.vertices && line.vertices.length >= 2) {
        segments.push({
          start: [line.vertices[0].x, line.vertices[0].y],
          end: [line.vertices[1].x, line.vertices[1].y],
          layer: entity.layer,
        });
      }
    } else if ((entity.type === 'LWPOLYLINE' || entity.type === 'POLYLINE') && !isClosedEntity(entity)) {
      const poly = entity as DxfPolylineEntity;
      if (poly.vertices && poly.vertices.length >= 2) {
        for (let i = 0; i < poly.vertices.length - 1; i++) {
          segments.push({
            start: [poly.vertices[i].x, poly.vertices[i].y],
            end: [poly.vertices[i + 1].x, poly.vertices[i + 1].y],
            layer: entity.layer,
          });
        }
      }
    }
  }

  return segments;
}

function isPointNearPolygonEdge(pt: PointTuple, poly: PointTuple[], tolMm: number): boolean {
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const lenSq = dx * dx + dy * dy;
    const t =
      lenSq > 1e-8
        ? Math.max(0, Math.min(1, ((pt[0] - a[0]) * dx + (pt[1] - a[1]) * dy) / lenSq))
        : 0;
    const projX = a[0] + t * dx;
    const projY = a[1] + t * dy;
    if (Math.hypot(pt[0] - projX, pt[1] - projY) <= tolMm) {
      return true;
    }
  }
  return false;
}

function isPointNearOrInsidePart(pt: PointTuple, part: DetectedPart, tolMm: number = 1.0): boolean {
  const bb = part.boundingBox;
  if (
    pt[0] < bb.minX - tolMm ||
    pt[0] > bb.maxX + tolMm ||
    pt[1] < bb.minY - tolMm ||
    pt[1] > bb.maxY + tolMm
  ) {
    return false;
  }
  if (part.exterior.length < 3) return true;

  const insideExterior =
    pointInPolygon(pt, part.exterior) || isPointNearPolygonEdge(pt, part.exterior, tolMm);
  if (!insideExterior) return false;

  // Points strictly inside an internal cutout hole (away from hole perimeter) are not on metal skin
  if (part.holes && part.holes.length > 0) {
    for (const hole of part.holes) {
      if (hole.length >= 3 && pointInPolygon(pt, hole) && !isPointNearPolygonEdge(pt, hole, tolMm)) {
        return false;
      }
    }
  }
  return true;
}

function areSegmentEndpointsWithinPartBounds(
  seg: Raw2DBendSegment,
  part: DetectedPart,
  overhangTolMm: number
): boolean {
  const bb = part.boundingBox;
  return (
    seg.start[0] >= bb.minX - overhangTolMm &&
    seg.start[0] <= bb.maxX + overhangTolMm &&
    seg.start[1] >= bb.minY - overhangTolMm &&
    seg.start[1] <= bb.maxY + overhangTolMm &&
    seg.end[0] >= bb.minX - overhangTolMm &&
    seg.end[0] <= bb.maxX + overhangTolMm &&
    seg.end[1] >= bb.minY - overhangTolMm &&
    seg.end[1] <= bb.maxY + overhangTolMm
  );
}

function assign2DBendMetadataToParts(
  parts: DetectedPart[],
  bendEntities: DxfEntity[]
): Map<number, SheetMetalPartMeta> {
  const metaMap = new Map<number, SheetMetalPartMeta>();
  if (parts.length === 0 || bendEntities.length === 0) return metaMap;

  const rawSegments = extractRaw2DBendSegments(bendEntities);
  if (rawSegments.length === 0) return metaMap;

  const perPartSegments = new Map<number, Raw2DBendSegment[]>();
  // Sort candidate parts smallest-bbox-first so nested inner parts win over outer frames
  const partsBySmallestArea = [...parts].sort(
    (a, b) => a.boundingBox.width * a.boundingBox.height - b.boundingBox.width * b.boundingBox.height
  );

  for (const seg of rawSegments) {
    const segLen = Math.hypot(seg.end[0] - seg.start[0], seg.end[1] - seg.start[1]);
    const mid: PointTuple = [(seg.start[0] + seg.end[0]) / 2, (seg.start[1] + seg.end[1]) / 2];
    const q1: PointTuple = [
      seg.start[0] * 0.75 + seg.end[0] * 0.25,
      seg.start[1] * 0.75 + seg.end[1] * 0.25,
    ];
    const q3: PointTuple = [
      seg.start[0] * 0.25 + seg.end[0] * 0.75,
      seg.start[1] * 0.25 + seg.end[1] * 0.75,
    ];
    const inset = segLen > 4 ? 1.5 / segLen : 0.25;
    const nearStart: PointTuple = [
      seg.start[0] + (seg.end[0] - seg.start[0]) * inset,
      seg.start[1] + (seg.end[1] - seg.start[1]) * inset,
    ];
    const nearEnd: PointTuple = [
      seg.end[0] - (seg.end[0] - seg.start[0]) * inset,
      seg.end[1] - (seg.end[1] - seg.start[1]) * inset,
    ];

    let owner: DetectedPart | null = null;
    if (parts.length === 1) {
      if (
        isPointNearOrInsidePart(mid, parts[0], 1.5) ||
        isPointNearOrInsidePart(seg.start, parts[0], 1.5) ||
        isPointNearOrInsidePart(seg.end, parts[0], 1.5) ||
        isPointNearOrInsidePart(nearStart, parts[0], 1.5) ||
        isPointNearOrInsidePart(nearEnd, parts[0], 1.5)
      ) {
        owner = parts[0];
      }
    } else {
      const overhangTolMm = Math.min(15.0, Math.max(2.0, segLen * 0.12));
      for (const candidate of partsBySmallestArea) {
        if (!areSegmentEndpointsWithinPartBounds(seg, candidate, overhangTolMm)) {
          continue;
        }
        if (
          isPointNearOrInsidePart(mid, candidate, 1.0) ||
          (isPointNearOrInsidePart(q1, candidate, 1.0) && isPointNearOrInsidePart(q3, candidate, 1.0)) ||
          (isPointNearOrInsidePart(nearStart, candidate, 1.0) &&
            isPointNearOrInsidePart(nearEnd, candidate, 1.0))
        ) {
          owner = candidate;
          break;
        }
      }
    }

    if (owner) {
      const list = perPartSegments.get(owner.id) || [];
      list.push(seg);
      perPartSegments.set(owner.id, list);

      // Ensure bend line is also present in internalLines for thumbnail rendering
      const existsInInternal = owner.internalLines.some(
        (il) =>
          (Math.hypot(il.start[0] - seg.start[0], il.start[1] - seg.start[1]) < 0.5 &&
            Math.hypot(il.end[0] - seg.end[0], il.end[1] - seg.end[1]) < 0.5) ||
          (Math.hypot(il.start[0] - seg.end[0], il.start[1] - seg.end[1]) < 0.5 &&
            Math.hypot(il.end[0] - seg.start[0], il.end[1] - seg.start[1]) < 0.5)
      );
      if (!existsInInternal) {
        owner.internalLines.push({ start: seg.start, end: seg.end, entityIndex: -1 });
      }
    }
  }

  for (const part of parts) {
    const segs = perPartSegments.get(part.id);
    if (!segs || segs.length === 0) continue;

    const bendGroups = groupCollinearBendSegments(segs);
    const effectiveBendStrokes = bendGroups.reduce((sum, g) => sum + g.strokesCount, 0);
    if (effectiveBendStrokes <= 0) continue;

    const maxBendSpanMm = bendGroups.reduce((maxS, g) => Math.max(maxS, g.spanLengthMm), 0);
    const outerArea = Math.abs(calculateSignedArea(part.exterior));
    const holesArea = part.holes.reduce((sum, h) => sum + Math.abs(calculateSignedArea(h)), 0);
    const netAreaMm2 = Math.max(
      0,
      outerArea > 0 ? outerArea - holesArea : part.boundingBox.width * part.boundingBox.height
    );

    metaMap.set(part.id, {
      sourceFormat: 'dxf_2d',
      classification: 'folded_sheet',
      detectedThicknessMm: 0,
      netAreaMm2: Math.round(netAreaMm2 * 100) / 100,
      partWeightKg: 0,
      chirality: 'symmetric',
      autoRippedSeamCount: 0,
      autoRippedLengthMm: 0,
      countersinkCount: 0,
      formingFeatureCount: 0,
      bendGroups,
      effectiveBendStrokes,
      maxBendSpanMm,
      maxRequiredTonnage: 0,
      lockMirrorInNesting: false,
      dfmWarnings: [],
    });
  }

  return metaMap;
}

/**
 * Analyze a DXF file to detect multiple parts
 */
export async function analyzeDxfForParts(
  filePath: string,
  options?: AnalyzeDxfOptions,
): Promise<DxfAnalysisResult> {
  const fileName = filePath.split(/[/\\]/).pop() || filePath;

  try {
    // Read file content
    const content = await getFileService().readTextFile(filePath);
    const result = await analyzeDxfContentForParts(content, fileName, options);
    return {
      ...result,
      originalFilePath: filePath,
      originalFileName: fileName,
    };
  } catch (error) {
    console.error('Error analyzing DXF for parts:', error);
    return {
      isMultiPart: false,
      partCount: 0,
      parts: [],
      warnings: [error instanceof Error ? error.message : String(error)],
      originalFilePath: filePath,
      originalFileName: fileName,
    };
  }
}

/**
 * Create DxfFile entries for each part in a multi-part DXF
 */
export function createDxfFilesFromParts(
  analysis: DxfAnalysisResult,
  baseId: string
): DxfFile[] {
  // If file has open contours, return as single file with error status
  if (analysis.hasOpenContours) {
    return [
      {
        id: baseId,
        name: analysis.originalFileName,
        path: analysis.originalFilePath,
        size: 0,
        quantity: 1,
        operations: [],
        status: 'error',
        selected: true,
        hasOpenContours: true,
        metadata: undefined,
      },
    ];
  }

  if (analysis.partCount <= 1) {
    // Single part - return as-is with original file info + extracted partPolygon for unified preview & nesting
    const part = analysis.parts[0];
    const hasValidPolygon = Boolean(part && part.exteriorPolygon && part.exteriorPolygon.length >= 3);
    return [
      {
        id: baseId,
        name: analysis.originalFileName,
        path: analysis.originalFilePath,
        size: 0,
        quantity: 1,
        operations: [],
        status: 'pending',
        selected: true,
        sheetMetalMeta: part?.sheetMetalMeta,
        ...(hasValidPolygon && part
          ? {
              detectionId: part.detectionId,
              sourceContourIndices: part.sourceContourIndices,
              originalEntityIds: part.originalEntityIds,
              partPolygon: {
                exterior: part.exteriorPolygon,
                holes: part.holePolygons,
                internalLines: part.internalLines,
                boundingBox: part.boundingBox,
              },
            }
          : {}),
        metadata: part
          ? {
              cutLength: part.estimatedCutLength,
              pierceCount: 1 + part.holeCount,
              area: part.boundingBox.width * part.boundingBox.height,
              dimensions: {
                width: part.boundingBox.width,
                height: part.boundingBox.height,
              },
              holeDetails: getHoleDetails(part.holePolygons),
            }
          : undefined,
      },
    ];
  }

  // Multiple parts - create separate DxfFile for each
  // IMPORTANT: Use array index (not detection ID) for consistent partIndex
  // This ensures parts maintain stable IDs across re-parsing
  return analysis.parts.map((part, arrayIndex) => {
    // Use array index + 1 for display number (stable across re-parsing)
    const partNumber = arrayIndex + 1;
    const baseName = analysis.originalFileName.replace(/\.dxf$/i, '');

    return {
      id: `${baseId}-part${partNumber}`,
      name: `${baseName}_Part${partNumber}.dxf`,
      path: analysis.originalFilePath,
      size: 0,
      quantity: 1,
      operations: [],
      status: 'pending',
      selected: true,
      sheetMetalMeta: part.sheetMetalMeta,
      // Multi-part fields
      originalFilePath: analysis.originalFilePath,
      partIndex: arrayIndex, // Use array index for stable partIndex across re-parsing
      detectionId: part.detectionId, // Detection ID for partEntityMapping lookup
      sourceContourIndices: part.sourceContourIndices,
      // Phase 3: Include original entity IDs for accurate save
      originalEntityIds: part.originalEntityIds,
      isFromMultiPart: true,
      parentFileId: baseId,
      // Store polygon data for rendering
      partPolygon: {
        exterior: part.exteriorPolygon,
        holes: part.holePolygons,
        internalLines: part.internalLines,
        boundingBox: part.boundingBox,
      },
      metadata: {
        cutLength: part.estimatedCutLength,
        pierceCount: 1 + part.holeCount,
        area: part.boundingBox.width * part.boundingBox.height,
        dimensions: {
          width: part.boundingBox.width,
          height: part.boundingBox.height,
        },
        holeDetails: getHoleDetails(part.holePolygons),
      },
    } as DxfFile;
  });
}

/**
 * Process uploaded DXF files and split multi-part files
 */
export async function processAndSplitDxfFiles(
  filePaths: string[]
): Promise<{
  files: DxfFile[];
  analysisResults: Map<string, DxfAnalysisResult>;
}> {
  const files: DxfFile[] = [];
  const analysisResults = new Map<string, DxfAnalysisResult>();

  for (const filePath of filePaths) {
    const baseId = `file-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;

    // Analyze DXF for multi-part
    const analysis = await analyzeDxfForParts(filePath);
    analysisResults.set(filePath, analysis);

    // Create DxfFile entries
    const dxfFiles = createDxfFilesFromParts(analysis, baseId);
    files.push(...dxfFiles);

    // Log results
    if (analysis.isMultiPart) {
      console.log(
        `📦 Split "${analysis.originalFileName}" into ${analysis.partCount} parts`
      );
    }
  }

  return { files, analysisResults };
}

// ============================================================================
// Helper Functions
// ============================================================================

/**
 * Convert contour to polygon points
 */
function contourToPolygon(
  contour: Contour,
  arcSegments: number,
  splineSegments: number
): PointTuple[] {
  const points: PointTuple[] = [];

  for (const entity of contour.entities) {
    const entityPoints = entityToPoints(entity, arcSegments, splineSegments);
    points.push(...entityPoints);
  }

  // Remove duplicate consecutive points
  return removeDuplicatePoints(points);
}

/**
 * Convert entity to points
 */
function entityToPoints(
  entity: DxfEntity,
  arcSegments: number,
  splineSegments: number
): PointTuple[] {
  const points: PointTuple[] = [];

  switch (entity.type) {
    case 'LINE': {
      const lineEntity = entity as DxfLineEntity;
      points.push([lineEntity.vertices[0].x, lineEntity.vertices[0].y]);
      points.push([lineEntity.vertices[1].x, lineEntity.vertices[1].y]);
      break;
    }

    case 'CIRCLE': {
      const circleEntity = entity as DxfCircleEntity;
      const circlePoints = circleToPoints(circleEntity, arcSegments);
      points.push(...circlePoints);
      break;
    }

    case 'ARC': {
      const arcEntity = entity as DxfArcEntity;
      const arcPoints = arcToPoints(arcEntity, arcSegments);
      points.push(...arcPoints);
      break;
    }

    case 'LWPOLYLINE':
    case 'POLYLINE': {
      const polyEntity = entity as DxfPolylineEntity;
      points.push(...polylineToPoints(polyEntity, arcSegments));
      break;
    }

    case 'ELLIPSE': {
      const ellipseEntity = entity as DxfEllipseEntity;
      points.push(...ellipseToPoints(ellipseEntity, Math.max(32, arcSegments * 2)));
      break;
    }

    case 'SPLINE': {
      const splineEntity = entity as DxfSplineEntity;
      const splinePoints = splineToPoints(splineEntity, splineSegments);
      points.push(...splinePoints);
      break;
    }
  }

  return points;
}

/**
 * Remove duplicate consecutive points
 */
function removeDuplicatePoints(points: PointTuple[], tolerance = 0.001): PointTuple[] {
  if (points.length === 0) return [];

  const result: PointTuple[] = [points[0]];

  for (let i = 1; i < points.length; i++) {
    const prev = result[result.length - 1];
    const curr = points[i];
    const dist = Math.sqrt(Math.pow(curr[0] - prev[0], 2) + Math.pow(curr[1] - prev[1], 2));

    if (dist > tolerance) {
      result.push(curr);
    }
  }

  return result;
}

/**
 * Estimate cut length for a part
 */
function estimatePartCutLength(part: DetectedPart): number {
  let totalLength = 0;

  // Calculate exterior perimeter
  totalLength += calculatePolygonPerimeter(part.exterior);

  // Calculate hole perimeters
  for (const hole of part.holes) {
    totalLength += calculatePolygonPerimeter(hole);
  }

  return Math.round(totalLength * 100) / 100;
}

/**
 * Get hole details (perimeter) for each hole in a part
 */
function getHoleDetails(holes: PointTuple[][]): { perimeter: number }[] {
  return holes.map(hole => ({
    perimeter: Math.round(calculatePolygonPerimeter(hole) * 100) / 100,
  }));
}

/**
 * Calculate polygon perimeter
 */
export function calculatePolygonPerimeter(polygon: PointTuple[]): number {
  if (polygon.length < 2) return 0;

  let perimeter = 0;
  for (let i = 0; i < polygon.length; i++) {
    const p1 = polygon[i];
    const p2 = polygon[(i + 1) % polygon.length];
    perimeter += Math.sqrt(Math.pow(p2[0] - p1[0], 2) + Math.pow(p2[1] - p1[1], 2));
  }

  return perimeter;
}

function extractRawTextEntities(
  rawEntities: Array<Record<string, unknown>>,
  styleFontMap?: Record<string, string>,
): DxfTextEntity[] {
  const texts: DxfTextEntity[] = [];
  for (const ent of rawEntities) {
    const t = String(ent.type || '').toUpperCase();
    if (t === 'TEXT') {
      const raw = String(ent.text || '');
      const style = ent.style ? String(ent.style) : undefined;
      const content = decodeCadText(raw, {
        isMText: false,
        styleName: style,
        styleFontMap,
      }).text;
      if (!content) continue;
      const pos = (ent.startPoint || ent.position) as { x?: number; y?: number } | undefined;
      texts.push({
        id: ent.handle ? `handle-${ent.handle}` : `text-${texts.length}`,
        type: 'TEXT',
        content,
        rawContent: raw,
        position: { x: Number(pos?.x ?? 0), y: Number(pos?.y ?? 0) },
        height: Number(ent.textHeight || 2.5),
        rotation: Number(ent.rotation || 0),
        layer: String(ent.layer || '0'),
        hAlign: ent.halign === 1 ? 'center' : ent.halign === 2 ? 'right' : 'left',
        vAlign:
          ent.valign === 1
            ? 'bottom'
            : ent.valign === 2
              ? 'middle'
              : ent.valign === 3
                ? 'top'
                : 'baseline',
        style,
        inPaperSpace: ent.inPaperSpace === true,
      });
    } else if (t === 'MTEXT') {
      const raw = String(ent.text || '');
      const style = ent.style ? String(ent.style) : undefined;
      const content = decodeCadText(raw, {
        isMText: true,
        styleName: style,
        styleFontMap,
      }).text;
      if (!content) continue;
      const pos = ent.position as { x?: number; y?: number } | undefined;
      texts.push({
        id: ent.handle ? `handle-${ent.handle}` : `mtext-${texts.length}`,
        type: 'MTEXT',
        content,
        rawContent: raw,
        position: { x: Number(pos?.x ?? 0), y: Number(pos?.y ?? 0) },
        height: Number(ent.height || 2.5),
        rotation: ((Number(ent.rotation || 0) * 180) / Math.PI),
        layer: String(ent.layer || '0'),
        hAlign: 'left',
        vAlign: 'top',
        style,
        inPaperSpace: ent.inPaperSpace === true,
      });
    }
  }
  return texts;
}

/**
 * Analyze DXF content string for multiple parts (no file system access needed).
 * Identical logic to analyzeDxfForParts but accepts content directly.
 * Use this in web/browser environments where file paths are not available.
 */
export async function analyzeDxfContentForParts(
  content: string,
  fileName: string = 'unknown.dxf',
  options: AnalyzeDxfOptions = {},
): Promise<DxfAnalysisResult> {
  try {
    const parseResult = parseDxf(content);
    if (!parseResult.success || !parseResult.data) {
      throw new Error(parseResult.error || 'Failed to parse DXF');
    }

    const applyUnitScale = options.applyUnitScale ?? true;
    const pre = preprocessParsedDxf(parseResult.data, content, {
      applyUnitScale,
      explicitScaleOverride: options.explicitScaleOverride,
    });

    const allModelEntities = pre.modelEntities;
    if (allModelEntities.length === 0) {
      return {
        isMultiPart: false,
        partCount: 0,
        parts: [],
        warnings: ['No entities found in DXF file'],
        originalFilePath: fileName,
        originalFileName: fileName,
        unitInfo: pre.unitInfo,
      };
    }

    const styleFontMap = pre.extendedAnnotations.styleFontMap;

    // Extract ALL text annotations BEFORE filtering out non-geometry types, decoding VN CAD fonts!
    const modelTexts = extractRawTextEntities(
      allModelEntities as unknown as Array<Record<string, unknown>>,
      styleFontMap,
    );
    const modelAttribs: DxfTextEntity[] = pre.extendedAnnotations.attribTexts
      .filter((a) => !a.inPaperSpace)
      .map((a) => ({
        ...a,
        content: decodeCadText(a.rawContent || a.content, {
          isMText: false,
          styleName: a.style,
          styleFontMap,
        }).text,
      }))
      .filter((a) => a.content.length > 0);

    const modelLeaders: CadLeaderCallout[] = pre.extendedAnnotations.leaderCallouts
      .filter((l) => !l.inPaperSpace)
      .map((l) => ({
        ...l,
        content: l.content
          ? decodeCadText(l.rawText || l.content, {
              isMText: true,
              styleName: l.style,
              styleFontMap,
            }).text
          : l.content,
      }));

    const mleaderTexts: DxfTextEntity[] = modelLeaders
      .filter((l) => l.type === 'MLEADER' && l.content && l.content.trim().length > 0)
      .map((l) => ({
        id: l.id,
        type: 'MLEADER' as const,
        content: l.content || '',
        rawContent: l.rawText || l.content || '',
        position: { x: l.tailPoint.x, y: l.tailPoint.y },
        height: l.height || 2.5,
        rotation: 0,
        layer: l.layer,
        hAlign: 'left' as const,
        vAlign: 'top' as const,
        style: l.style,
      }));
    const mergedTextEntities: DxfTextEntity[] = [...modelTexts, ...modelAttribs, ...mleaderTexts];
    const paperSpaceTexts: DxfTextEntity[] = [
      ...extractRawTextEntities(pre.paperSpaceEntities, styleFontMap),
      ...pre.extendedAnnotations.attribTexts
        .filter((a) => a.inPaperSpace)
        .map((a) => ({
          ...a,
          content: decodeCadText(a.rawContent || a.content, {
            isMText: false,
            styleName: a.style,
            styleFontMap,
          }).text,
        })),
    ];
    const decodedBomTables: CadBomTable[] = pre.extendedAnnotations.bomTables
      .filter((tb) => !tb.inPaperSpace)
      .map((tb) => ({
        ...tb,
        cells: tb.cells.map((c) => decodeCadText(c, { isMText: true, styleFontMap }).text),
      }));

    const supportedTypes = ['LINE', 'CIRCLE', 'ARC', 'LWPOLYLINE', 'POLYLINE', 'ELLIPSE', 'SPLINE'];
    const typeFilteredEntities = filterEntitiesByType(allModelEntities, supportedTypes);
    // Step A: Preserve explicit sheet-metal bend/forming layers BEFORE annotation layer filtering
    const { bendLayerEntities, cuttingCandidateEntities } =
      partitionNonCuttingSheetMetalEntities(typeFilteredEntities);
    // Step B: Filter out annotation/frame/dimension layers (BORDER, TITLEBLOCK, DIM, KHUNGTEN, BOM...)
    const annotationLayerFiltered = filterOutAnnotationLayers(cuttingCandidateEntities);
    const filteredEntities = filterOutAnnotationLineTypes(annotationLayerFiltered);
    const { entities: dedupedEntities, removedCount } = removeDuplicateEntities(filteredEntities, 0.01);
    if (removedCount > 0) console.log(`🔧 Removed ${removedCount} duplicate entities from ${fileName}`);

    const { entities, removedCount: textGlyphCount } = filterTextGlyphEntities(dedupedEntities);
    if (textGlyphCount > 0) console.log(`🔤 Filtered out ${textGlyphCount} text glyph entities from ${fileName}`);

    if (entities.length === 0) {
      return {
        isMultiPart: false,
        partCount: 0,
        parts: [],
        warnings: ['No supported geometry entities found'],
        originalFilePath: fileName,
        originalFileName: fileName,
        unitInfo: pre.unitInfo,
      };
    }

    const rawContours = buildContours(entities, {
      tolerance: 1.0,
      autoClose: true,
      minContourLength: 1,
      separateClosedEntities: true,
    });
    const sizedContours = rawContours.filter((contour) => {
      const bb = contour.boundingBox;
      const maxDim = Math.max(bb.width, bb.height);
      if (maxDim < MIN_REAL_PART_DIMENSION_MM) {
        // Keep small single closed contours — they could be bolt holes
        if (contour.single && contour.closed) {
          return true;
        }
        return false;
      }
      return true;
    });

    if (sizedContours.length === 0) {
      return {
        isMultiPart: false,
        partCount: 0,
        parts: [],
        warnings: ['No closed contours found'],
        originalFilePath: fileName,
        originalFileName: fileName,
        unitInfo: pre.unitInfo,
      };
    }

    const sizedPolygons = sizedContours.map((contour) => contourToPolygon(contour, 32, 100));

    // Step C: Separate A0-A4 drawing frames & BOM table grids BEFORE containment clustering
    let contours = sizedContours;
    let polygons = sizedPolygons;
    let excludedNoiseItems: ExcludedNoiseItem[] = [];
    if (!options.disableFrameFilter) {
      const frameRes = filterDrawingFramesAndTables(
        sizedContours,
        sizedPolygons,
        mergedTextEntities,
      );
      contours = frameRes.keptIndices.map((idx) => sizedContours[idx]);
      polygons = frameRes.keptIndices.map((idx) => sizedPolygons[idx]);
      excludedNoiseItems = frameRes.excludedItems;
    }

    const openContourIndices: number[] = [];
    for (let i = 0; i < contours.length; i++) {
      if (!contours[i].closed) openContourIndices.push(i);
    }
    if (openContourIndices.length > 0) {
      console.warn(
        `⚠️ "${fileName}" has ${openContourIndices.length} open contour(s) - will skip them and split from closed contours only.`,
      );
    }

    const detectionResult = detectMultipleParts(
      contours,
      polygons,
      {
        connectionTolerance: 1.0,
        partSeparationGap: 0.1,
        curveSegments: 32,
        rejectIfHasOpenContours: false,
        mergeAdjacentParts: false,
      },
      entities,
    );
    const bendMetaMap = assign2DBendMetadataToParts(detectionResult.parts, bendLayerEntities);

    const parts: SplitPartResult[] = detectionResult.parts.map((part, arrayIndex) => ({
      partIndex: arrayIndex,
      detectionId: part.id,
      boundingBox: part.boundingBox,
      contourCount: 1 + part.holes.length,
      holeCount: part.holes.length,
      estimatedCutLength: estimatePartCutLength(part),
      sourceContourIndices: part.sourceContourIndices,
      originalEntityIds: part.originalEntityIds || [],
      exteriorPolygon: part.exterior,
      holePolygons: part.holes,
      internalLines: part.internalLines,
      sheetMetalMeta: bendMetaMap.get(part.id),
    }));

    // Build enriched OriginalDxfData with FULL entities, FULL textEntities, leaders, and excluded frames
    const enrichedOriginalData: OriginalDxfData | undefined = detectionResult.originalDxfData
      ? {
          ...detectionResult.originalDxfData,
          entities: typeFilteredEntities,
          textEntities: mergedTextEntities,
          leaderCallouts: modelLeaders,
          excludedPolygons: excludedNoiseItems.map((ex) => ({
            id: ex.id,
            reason: ex.reason,
            exterior: ex.exteriorPolygon,
            boundingBox: ex.boundingBox,
          })),
        }
      : undefined;

    const normalizedDxfContent = pre.wasTransformed
      ? serializeNormalizedDxf(allModelEntities as unknown as Array<Record<string, unknown>>)
      : undefined;

    return {
      isMultiPart: parts.length > 1,
      partCount: parts.length,
      parts,
      warnings: detectionResult.warnings,
      originalFilePath: fileName,
      originalFileName: fileName,
      originalDxfData: enrichedOriginalData,
      unitInfo: pre.unitInfo,
      excludedNoiseItems,
      bomTables: decodedBomTables,
      leaderCallouts: modelLeaders,
      styleFontMap,
      paperSpaceTexts,
      wasTransformed: pre.wasTransformed,
      normalizedDxfContent,
    };
  } catch (error) {
    console.error('Error analyzing DXF content for parts:', error);
    return {
      isMultiPart: false,
      partCount: 0,
      parts: [],
      warnings: [error instanceof Error ? error.message : String(error)],
      originalFilePath: fileName,
      originalFileName: fileName,
    };
  }
}

export default {
  analyzeDxfForParts,
  analyzeDxfContentForParts,
  createDxfFilesFromParts,
  processAndSplitDxfFiles,
};
