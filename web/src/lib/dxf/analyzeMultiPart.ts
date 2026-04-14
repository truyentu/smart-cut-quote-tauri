/**
 * Web Multi-Part DXF Analysis
 *
 * Detects if a DXF file contains multiple parts and splits them.
 * This is the web-specific wrapper that accepts DXF content as a string
 * (no Tauri filesystem dependency).
 *
 * Pipeline:
 *   content string → parseDxf → extractEntities → filterEntitiesByType
 *   → filterOutAnnotationLineTypes → buildContours → contourToPolygon
 *   → detectMultipleParts → WebSplitPartResult[]
 */

// Deep imports for internal pipeline functions (not exported from barrel)
import {
  parseDxf,
  extractEntities,
  filterEntitiesByType,
  filterOutAnnotationLineTypes,
  isClosedEntity,
  getStartPoint,
  getEndPoint,
} from '@smart-cut/core/lib/dxf-converter/dxfParser';
import { buildContours } from '@smart-cut/core/lib/dxf-converter/contourBuilder';
import {
  arcToPoints,
  circleToPoints,
  splineToPoints,
} from '@smart-cut/core/lib/dxf-converter/geometryUtils';

// Barrel import for publicly exported functions
import { detectMultipleParts } from '@smart-cut/core';

// Deep import for internal types (not all exported from barrel)
import type {
  Contour,
  DxfEntity,
  DxfLineEntity,
  DxfCircleEntity,
  DxfArcEntity,
  DxfPolylineEntity,
  DxfSplineEntity,
  PointTuple,
  BoundingBox,
  InternalLine,
} from '@smart-cut/core/lib/dxf-converter/types';

// ============================================================================
// Web-specific result types
// ============================================================================

export interface WebSplitPartResult {
  partIndex: number;
  exteriorPolygon: [number, number][];
  holePolygons: [number, number][][];
  internalLines: { start: [number, number]; end: [number, number] }[];
  boundingBox: {
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
    width: number;
    height: number;
  };
  estimatedCutLength: number;
  holeCount: number;
}

export interface WebDxfAnalysisResult {
  isMultiPart: boolean;
  partCount: number;
  parts: WebSplitPartResult[];
  warnings: string[];
}

// ============================================================================
// Constants (mirrors dxfPartSplitterService)
// ============================================================================

/** Minimum bounding box dimension (mm) for a real cutting part */
const MIN_REAL_PART_DIMENSION_MM = 15;

// ============================================================================
// Main analysis function
// ============================================================================

/**
 * Analyze DXF content string to detect multiple parts.
 * Web-specific version that doesn't need Tauri filesystem.
 *
 * @param content - Raw DXF file content as string
 * @returns Analysis result with detected parts
 */
export async function analyzeMultiPartDxf(
  content: string
): Promise<WebDxfAnalysisResult> {
  const warnings: string[] = [];

  try {
    // Step 1: Parse DXF
    const parseResult = parseDxf(content);
    if (!parseResult.success || !parseResult.data) {
      return {
        isMultiPart: false,
        partCount: 1,
        parts: [],
        warnings: [parseResult.error || 'Failed to parse DXF content'],
      };
    }

    // Step 2: Extract entities
    const allEntities = extractEntities(parseResult.data);
    if (allEntities.length === 0) {
      return {
        isMultiPart: false,
        partCount: 0,
        parts: [],
        warnings: ['No entities found in DXF file'],
      };
    }

    // Step 3: Filter to supported geometry types
    const supportedTypes = [
      'LINE',
      'CIRCLE',
      'ARC',
      'LWPOLYLINE',
      'POLYLINE',
      'SPLINE',
    ];
    const typeFilteredEntities = filterEntitiesByType(
      allEntities,
      supportedTypes
    );

    // Step 4: Filter out annotation line types (centerlines, hidden lines, etc.)
    const filteredEntities = filterOutAnnotationLineTypes(typeFilteredEntities);

    // Step 5: Remove duplicate entities
    const { entities: dedupedEntities, removedCount: dupCount } =
      removeDuplicateEntities(filteredEntities, 0.01);
    if (dupCount > 0) {
      warnings.push(`Removed ${dupCount} duplicate entities`);
    }

    // Step 6: Filter out text glyph entities
    const { entities, removedCount: textGlyphCount } =
      filterTextGlyphEntities(dedupedEntities);
    if (textGlyphCount > 0) {
      warnings.push(
        `Filtered out ${textGlyphCount} text glyph entities (< ${MIN_REAL_PART_DIMENSION_MM}mm)`
      );
    }

    if (entities.length === 0) {
      return {
        isMultiPart: false,
        partCount: 0,
        parts: [],
        warnings: [
          ...warnings,
          'No supported geometry entities found after filtering',
        ],
      };
    }

    // Step 7: Build contours
    const rawContours = buildContours(entities, {
      tolerance: 1.0,
      autoClose: true,
      minContourLength: 1,
      separateClosedEntities: true,
    });

    // Post-filter: remove contours too small to be real parts
    const contours = rawContours.filter((contour) => {
      const bb = contour.boundingBox;
      const maxDim = Math.max(bb.width, bb.height);
      if (maxDim < MIN_REAL_PART_DIMENSION_MM) {
        // Keep single closed entities (CIRCLE, closed POLYLINE) — potential holes
        if (contour.single && contour.closed) {
          console.log(
            `  Keeping small closed contour: ${bb.width.toFixed(1)}x${bb.height.toFixed(1)}mm (potential hole)`
          );
          return true;
        }
        console.log(
          `  Filtered out small contour: ${bb.width.toFixed(1)}x${bb.height.toFixed(1)}mm, ${contour.entities.length} entities (text glyph)`
        );
        return false;
      }
      return true;
    });

    const removedContourCount = rawContours.length - contours.length;
    if (removedContourCount > 0) {
      warnings.push(
        `Removed ${removedContourCount} small contours (text glyphs)`
      );
    }

    if (contours.length === 0) {
      return {
        isMultiPart: false,
        partCount: 0,
        parts: [],
        warnings: [...warnings, 'No closed contours found'],
      };
    }

    // Step 8: Check for open contours
    const openContourCount = contours.filter((c) => !c.closed).length;
    if (openContourCount > 0) {
      return {
        isMultiPart: false,
        partCount: 1,
        parts: [],
        warnings: [
          ...warnings,
          `Cannot split: ${openContourCount} open contour(s) detected. Please fix the file to close all contours.`,
        ],
      };
    }

    // Step 9: Convert contours to polygons
    const polygons = contours.map((contour) =>
      contourToPolygon(contour, 32, 100)
    );

    // Step 10: Detect multiple parts
    const detectionResult = detectMultipleParts(
      contours,
      polygons,
      {
        connectionTolerance: 1.0,
        partSeparationGap: 0.1,
        curveSegments: 32,
      },
      entities
    );

    // Step 11: Map DetectedPart[] → WebSplitPartResult[]
    const parts: WebSplitPartResult[] = detectionResult.parts.map(
      (part, index) => ({
        partIndex: index,
        exteriorPolygon: part.exterior as [number, number][],
        holePolygons: part.holes as [number, number][][],
        internalLines: part.internalLines.map((line: InternalLine) => ({
          start: line.start as [number, number],
          end: line.end as [number, number],
        })),
        boundingBox: part.boundingBox,
        estimatedCutLength: estimatePartCutLength(part.exterior, part.holes),
        holeCount: part.holes.length,
      })
    );

    // Merge warnings
    const allWarnings = [...warnings, ...detectionResult.warnings];

    return {
      isMultiPart: parts.length > 1,
      partCount: parts.length,
      parts,
      warnings: allWarnings,
    };
  } catch (error) {
    console.error('analyzeMultiPartDxf error:', error);
    return {
      isMultiPart: false,
      partCount: 1,
      parts: [],
      warnings: [
        error instanceof Error ? error.message : String(error),
      ],
    };
  }
}

// ============================================================================
// Internal helper functions
// (Mirrors logic from dxfPartSplitterService that isn't exported)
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

  return removeDuplicatePoints(points);
}

/**
 * Convert entity to polygon points
 */
function entityToPoints(
  entity: DxfEntity,
  arcSegments: number,
  splineSegments: number
): PointTuple[] {
  const points: PointTuple[] = [];

  switch (entity.type) {
    case 'LINE': {
      const line = entity as DxfLineEntity;
      points.push([line.vertices[0].x, line.vertices[0].y]);
      points.push([line.vertices[1].x, line.vertices[1].y]);
      break;
    }
    case 'CIRCLE': {
      const circle = entity as DxfCircleEntity;
      points.push(...circleToPoints(circle, arcSegments));
      break;
    }
    case 'ARC': {
      const arc = entity as DxfArcEntity;
      points.push(...arcToPoints(arc, arcSegments));
      break;
    }
    case 'LWPOLYLINE':
    case 'POLYLINE': {
      const poly = entity as DxfPolylineEntity;
      for (const vertex of poly.vertices) {
        points.push([vertex.x, vertex.y]);
      }
      break;
    }
    case 'SPLINE': {
      const spline = entity as DxfSplineEntity;
      points.push(...splineToPoints(spline, splineSegments));
      break;
    }
  }

  return points;
}

/**
 * Remove duplicate consecutive points
 */
function removeDuplicatePoints(
  points: PointTuple[],
  tolerance = 0.001
): PointTuple[] {
  if (points.length === 0) return [];

  const result: PointTuple[] = [points[0]];

  for (let i = 1; i < points.length; i++) {
    const prev = result[result.length - 1];
    const curr = points[i];
    const dist = Math.sqrt(
      (curr[0] - prev[0]) ** 2 + (curr[1] - prev[1]) ** 2
    );
    if (dist > tolerance) {
      result.push(curr);
    }
  }

  return result;
}

/**
 * Estimate cut length for a part (sum of perimeters of exterior + holes)
 */
function estimatePartCutLength(
  exterior: PointTuple[],
  holes: PointTuple[][]
): number {
  let totalLength = calculatePolygonPerimeter(exterior);

  for (const hole of holes) {
    totalLength += calculatePolygonPerimeter(hole);
  }

  return Math.round(totalLength * 100) / 100;
}

/**
 * Calculate polygon perimeter
 */
function calculatePolygonPerimeter(polygon: PointTuple[]): number {
  if (polygon.length < 2) return 0;

  let perimeter = 0;
  for (let i = 0; i < polygon.length; i++) {
    const p1 = polygon[i];
    const p2 = polygon[(i + 1) % polygon.length];
    perimeter += Math.sqrt((p2[0] - p1[0]) ** 2 + (p2[1] - p1[1]) ** 2);
  }

  return perimeter;
}

/**
 * Check if two entities have the same geometry (duplicate detection)
 */
function areEntitiesGeometricallyEqual(
  a: DxfEntity,
  b: DxfEntity,
  tolerance: number = 0.01
): boolean {
  if (a.type !== b.type) return false;

  switch (a.type) {
    case 'LINE': {
      const lineA = a as DxfLineEntity;
      const lineB = b as DxfLineEntity;
      if (lineA.vertices.length !== 2 || lineB.vertices.length !== 2)
        return false;

      const sameDir =
        Math.abs(lineA.vertices[0].x - lineB.vertices[0].x) < tolerance &&
        Math.abs(lineA.vertices[0].y - lineB.vertices[0].y) < tolerance &&
        Math.abs(lineA.vertices[1].x - lineB.vertices[1].x) < tolerance &&
        Math.abs(lineA.vertices[1].y - lineB.vertices[1].y) < tolerance;

      const reverseDir =
        Math.abs(lineA.vertices[0].x - lineB.vertices[1].x) < tolerance &&
        Math.abs(lineA.vertices[0].y - lineB.vertices[1].y) < tolerance &&
        Math.abs(lineA.vertices[1].x - lineB.vertices[0].x) < tolerance &&
        Math.abs(lineA.vertices[1].y - lineB.vertices[0].y) < tolerance;

      return sameDir || reverseDir;
    }
    case 'LWPOLYLINE':
    case 'POLYLINE': {
      const polyA = a as DxfPolylineEntity;
      const polyB = b as DxfPolylineEntity;
      if (polyA.vertices.length !== polyB.vertices.length) return false;
      if (polyA.vertices.length === 0) return false;

      let directMatch = true;
      for (let i = 0; i < polyA.vertices.length; i++) {
        if (
          Math.abs(polyA.vertices[i].x - polyB.vertices[i].x) > tolerance ||
          Math.abs(polyA.vertices[i].y - polyB.vertices[i].y) > tolerance
        ) {
          directMatch = false;
          break;
        }
      }
      return directMatch;
    }
    case 'CIRCLE': {
      const circleA = a as DxfCircleEntity;
      const circleB = b as DxfCircleEntity;
      return (
        Math.abs(circleA.center.x - circleB.center.x) < tolerance &&
        Math.abs(circleA.center.y - circleB.center.y) < tolerance &&
        Math.abs(circleA.radius - circleB.radius) < tolerance
      );
    }
    case 'ARC': {
      const arcA = a as DxfArcEntity;
      const arcB = b as DxfArcEntity;
      return (
        Math.abs(arcA.center.x - arcB.center.x) < tolerance &&
        Math.abs(arcA.center.y - arcB.center.y) < tolerance &&
        Math.abs(arcA.radius - arcB.radius) < tolerance &&
        Math.abs(arcA.startAngle - arcB.startAngle) < 0.1 &&
        Math.abs(arcA.endAngle - arcB.endAngle) < 0.1
      );
    }
    default:
      return false;
  }
}

/**
 * Remove duplicate entities from array
 */
function removeDuplicateEntities(
  entities: DxfEntity[],
  tolerance: number = 0.01
): { entities: DxfEntity[]; removedCount: number } {
  const result: DxfEntity[] = [];
  let removedCount = 0;

  for (const entity of entities) {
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

/**
 * Get bounding box dimensions of a single entity
 */
function getEntityBoundingBox(
  entity: DxfEntity
): { width: number; height: number } {
  switch (entity.type) {
    case 'LINE': {
      const line = entity as DxfLineEntity;
      return {
        width: Math.abs(line.vertices[1].x - line.vertices[0].x),
        height: Math.abs(line.vertices[1].y - line.vertices[0].y),
      };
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
      if (!poly.vertices || poly.vertices.length === 0)
        return { width: 0, height: 0 };
      const xs = poly.vertices.map((v) => v.x);
      const ys = poly.vertices.map((v) => v.y);
      return {
        width: Math.max(...xs) - Math.min(...xs),
        height: Math.max(...ys) - Math.min(...ys),
      };
    }
    case 'SPLINE': {
      const spline = entity as DxfSplineEntity;
      if (!spline.controlPoints || spline.controlPoints.length === 0)
        return { width: 0, height: 0 };
      const xs = spline.controlPoints.map((v) => v.x);
      const ys = spline.controlPoints.map((v) => v.y);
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
 * Filter out text glyph entities (SolidWorks/AutoCAD text exported as tiny polylines)
 */
function filterTextGlyphEntities(
  entities: DxfEntity[],
  minDimension: number = MIN_REAL_PART_DIMENSION_MM,
  connectionTolerance: number = 1.0
): { entities: DxfEntity[]; removedCount: number } {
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
    // Small closed entities could be bolt holes inside a part — keep them.
    // The containment analyzer will classify them as holes (inside exterior)
    // or standalone parts (outside exterior, rejected later by MIN_PART_AREA_MM2).
    if (isClosedEntity(entity)) {
      result.push(entity);
      continue;
    }

    // Open small entities: check connectivity to large entities
    const start = getStartPoint(entity);
    const end = getEndPoint(entity);
    let connected = false;

    for (const ep of largeEndpoints) {
      const distToStart = Math.sqrt(
        (ep.x - start.x) ** 2 + (ep.y - start.y) ** 2
      );
      const distToEnd = Math.sqrt(
        (ep.x - end.x) ** 2 + (ep.y - end.y) ** 2
      );

      if (
        distToStart < connectionTolerance ||
        distToEnd < connectionTolerance
      ) {
        connected = true;
        break;
      }
    }

    if (connected) {
      result.push(entity);
    } else {
      removedCount++;
    }
  }

  return { entities: result, removedCount };
}
