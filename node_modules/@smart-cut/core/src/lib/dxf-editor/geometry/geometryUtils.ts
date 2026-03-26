/**
 * DXF Repair Editor - Geometry Utilities
 * Based on DXF_REPAIR_EDITOR_IMPLEMENTATION_GUIDE.md Section 7.1
 */

import type { Point2D, CADEntity, BoundingBox, Camera } from '../types';

// ============================================
// COORDINATE TRANSFORMS
// ============================================

/**
 * Convert screen coordinates to world coordinates
 * @param screenPos - Screen position (from getPointerPosition)
 * @param camera - Camera state with x, y, zoom
 * @param canvasHeight - Optional canvas height for Y-axis flip support
 *                       When provided, Y coordinate is flipped to match CAD system (Y-up)
 */
export function screenToWorld(screenPos: Point2D, camera: Camera, canvasHeight?: number): Point2D {
  if (canvasHeight !== undefined) {
    // With Y-axis flip: worldY = (height - screenY) / zoom + camera.y
    return {
      x: screenPos.x / camera.zoom + camera.x,
      y: (canvasHeight - screenPos.y) / camera.zoom + camera.y,
    };
  }
  // Default (no flip)
  return {
    x: screenPos.x / camera.zoom + camera.x,
    y: screenPos.y / camera.zoom + camera.y,
  };
}

/**
 * Convert world coordinates to screen coordinates
 */
export function worldToScreen(worldPos: Point2D, camera: Camera): Point2D {
  return {
    x: (worldPos.x - camera.x) * camera.zoom,
    y: (worldPos.y - camera.y) * camera.zoom,
  };
}

// ============================================
// BASIC GEOMETRY
// ============================================

/**
 * Calculate distance between two points
 */
export function distance(p1: Point2D, p2: Point2D): number {
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  return Math.sqrt(dx * dx + dy * dy);
}

/**
 * Calculate midpoint between two points
 */
export function midpoint(p1: Point2D, p2: Point2D): Point2D {
  return {
    x: (p1.x + p2.x) / 2,
    y: (p1.y + p2.y) / 2,
  };
}

/**
 * Check if two points are equal within tolerance
 */
export function pointsEqual(p1: Point2D, p2: Point2D, tolerance: number = 0.001): boolean {
  return distance(p1, p2) <= tolerance;
}

/**
 * Calculate perpendicular distance from point to line segment
 */
export function pointToSegmentDistance(point: Point2D, lineStart: Point2D, lineEnd: Point2D): number {
  const dx = lineEnd.x - lineStart.x;
  const dy = lineEnd.y - lineStart.y;
  const lengthSq = dx * dx + dy * dy;

  if (lengthSq === 0) {
    // Line segment is a point
    return distance(point, lineStart);
  }

  // Calculate parameter t for projection onto line
  let t = ((point.x - lineStart.x) * dx + (point.y - lineStart.y) * dy) / lengthSq;
  t = Math.max(0, Math.min(1, t));

  // Calculate projection point
  const projX = lineStart.x + t * dx;
  const projY = lineStart.y + t * dy;

  return distance(point, { x: projX, y: projY });
}

// ============================================
// ENTITY HELPERS
// ============================================

/**
 * Get bounding box of an entity
 */
export function getEntityBounds(entity: CADEntity): BoundingBox {
  switch (entity.type) {
    case 'LINE':
      return {
        minX: Math.min(entity.start.x, entity.end.x),
        minY: Math.min(entity.start.y, entity.end.y),
        maxX: Math.max(entity.start.x, entity.end.x),
        maxY: Math.max(entity.start.y, entity.end.y),
      };

    case 'CIRCLE':
      return {
        minX: entity.center.x - entity.radius,
        minY: entity.center.y - entity.radius,
        maxX: entity.center.x + entity.radius,
        maxY: entity.center.y + entity.radius,
      };

    case 'ARC':
      // Simplified: use center +/- radius
      return {
        minX: entity.center.x - entity.radius,
        minY: entity.center.y - entity.radius,
        maxX: entity.center.x + entity.radius,
        maxY: entity.center.y + entity.radius,
      };

    case 'POLYLINE': {
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;

      entity.vertices.forEach((v) => {
        minX = Math.min(minX, v.x);
        minY = Math.min(minY, v.y);
        maxX = Math.max(maxX, v.x);
        maxY = Math.max(maxY, v.y);
      });

      return { minX, minY, maxX, maxY };
    }

    default:
      return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  }
}

/**
 * Get endpoints of an entity
 */
export function getEntityEndpoints(entity: CADEntity): Point2D[] {
  switch (entity.type) {
    case 'LINE':
      return [entity.start, entity.end];

    case 'CIRCLE':
      return []; // Circles have no endpoints

    case 'ARC': {
      // Calculate start and end points on arc
      const startPoint = {
        x: entity.center.x + entity.radius * Math.cos(entity.startAngle),
        y: entity.center.y + entity.radius * Math.sin(entity.startAngle),
      };
      const endPoint = {
        x: entity.center.x + entity.radius * Math.cos(entity.endAngle),
        y: entity.center.y + entity.radius * Math.sin(entity.endAngle),
      };
      return [startPoint, endPoint];
    }

    case 'POLYLINE':
      if (entity.closed || entity.vertices.length === 0) {
        return [];
      }
      return [entity.vertices[0], entity.vertices[entity.vertices.length - 1]];

    default:
      return [];
  }
}

/**
 * Get length of an entity
 */
export function getEntityLength(entity: CADEntity): number {
  switch (entity.type) {
    case 'LINE':
      return distance(entity.start, entity.end);

    case 'CIRCLE':
      return 2 * Math.PI * entity.radius;

    case 'ARC': {
      let sweep = entity.endAngle - entity.startAngle;
      if (sweep < 0) sweep += Math.PI * 2;
      return entity.radius * sweep;
    }

    case 'POLYLINE': {
      let length = 0;
      for (let i = 1; i < entity.vertices.length; i++) {
        length += distance(entity.vertices[i - 1], entity.vertices[i]);
      }
      if (entity.closed && entity.vertices.length > 2) {
        length += distance(entity.vertices[entity.vertices.length - 1], entity.vertices[0]);
      }
      return length;
    }

    default:
      return 0;
  }
}

// ============================================
// BOUNDING BOX HELPERS
// ============================================

/**
 * Expand bounding box by a margin
 */
export function expandBounds(bounds: BoundingBox, margin: number): BoundingBox {
  return {
    minX: bounds.minX - margin,
    minY: bounds.minY - margin,
    maxX: bounds.maxX + margin,
    maxY: bounds.maxY + margin,
  };
}

/**
 * Check if two bounding boxes intersect
 */
export function boundsIntersect(a: BoundingBox, b: BoundingBox): boolean {
  return !(a.maxX < b.minX || a.minX > b.maxX || a.maxY < b.minY || a.minY > b.maxY);
}

/**
 * Check if bounding box A contains bounding box B
 */
export function boundsContains(a: BoundingBox, b: BoundingBox): boolean {
  return a.minX <= b.minX && a.minY <= b.minY && a.maxX >= b.maxX && a.maxY >= b.maxY;
}

/**
 * Normalize bounds from two points (create proper min/max)
 */
export function normalizeBounds(p1: Point2D, p2: Point2D): BoundingBox {
  return {
    minX: Math.min(p1.x, p2.x),
    minY: Math.min(p1.y, p2.y),
    maxX: Math.max(p1.x, p2.x),
    maxY: Math.max(p1.y, p2.y),
  };
}

// ============================================
// LINE GEOMETRY
// ============================================

/**
 * Check if two line segments are collinear (on the same line)
 */
export function linesCollinear(
  l1Start: Point2D,
  l1End: Point2D,
  l2Start: Point2D,
  l2End: Point2D,
  tolerance: number = 0.01
): boolean {
  // Check if all 4 points are collinear using cross product
  const cross1 = crossProduct(l1Start, l1End, l2Start);
  const cross2 = crossProduct(l1Start, l1End, l2End);

  return Math.abs(cross1) < tolerance && Math.abs(cross2) < tolerance;
}

/**
 * Cross product of vectors (p1->p2) and (p1->p3)
 */
function crossProduct(p1: Point2D, p2: Point2D, p3: Point2D): number {
  return (p2.x - p1.x) * (p3.y - p1.y) - (p2.y - p1.y) * (p3.x - p1.x);
}

/**
 * Check if two line segments overlap (for overlap detection)
 */
export function linesOverlap(
  l1Start: Point2D,
  l1End: Point2D,
  l2Start: Point2D,
  l2End: Point2D,
  tolerance: number = 0.01
): boolean {
  // First check if collinear
  if (!linesCollinear(l1Start, l1End, l2Start, l2End, tolerance)) {
    return false;
  }

  // Project all points onto the line (use x if mostly horizontal, y if mostly vertical)
  const dx = Math.abs(l1End.x - l1Start.x);
  const dy = Math.abs(l1End.y - l1Start.y);

  let t1Start: number, t1End: number, t2Start: number, t2End: number;

  if (dx >= dy) {
    // Use x coordinate
    const base = l1Start.x;
    const scale = l1End.x - l1Start.x;
    if (Math.abs(scale) < tolerance) return false;

    t1Start = 0;
    t1End = 1;
    t2Start = (l2Start.x - base) / scale;
    t2End = (l2End.x - base) / scale;
  } else {
    // Use y coordinate
    const base = l1Start.y;
    const scale = l1End.y - l1Start.y;
    if (Math.abs(scale) < tolerance) return false;

    t1Start = 0;
    t1End = 1;
    t2Start = (l2Start.y - base) / scale;
    t2End = (l2End.y - base) / scale;
  }

  // Normalize t2 range
  if (t2Start > t2End) {
    [t2Start, t2End] = [t2End, t2Start];
  }

  // Check for overlap (excluding just touching at endpoints)
  const overlapStart = Math.max(t1Start, t2Start);
  const overlapEnd = Math.min(t1End, t2End);
  const overlapLength = overlapEnd - overlapStart;

  return overlapLength > tolerance;
}

// ============================================
// ADAPTIVE TOLERANCE (Phase 1.1)
// ============================================

/**
 * Calculate adaptive tolerance based on model size
 *
 * Logic:
 * - Small models (< 10mm): use minimum tolerance 0.001mm
 * - Medium models (10-1000mm): use 0.01% of model size
 * - Large models (> 1000mm): cap at 0.1mm
 *
 * @param bbox - Bounding box of the model
 * @param minTolerance - Minimum tolerance (default 0.001mm)
 * @param maxTolerance - Maximum tolerance (default 0.1mm)
 * @returns Adaptive tolerance value
 */
export function calculateAdaptiveTolerance(
  bbox: BoundingBox,
  minTolerance: number = 0.001,
  maxTolerance: number = 0.1
): number {
  const width = bbox.maxX - bbox.minX;
  const height = bbox.maxY - bbox.minY;
  const modelSize = Math.max(width, height);

  // 0.01% of model size, clamped between min and max
  const relativeTolerance = modelSize * 0.0001;

  return Math.max(minTolerance, Math.min(maxTolerance, relativeTolerance));
}

/**
 * Calculate perimeter of a polyline (sum of all segment lengths)
 *
 * @param vertices - Array of vertices
 * @param closed - Whether the polyline is closed
 * @returns Total perimeter length
 */
export function calculatePolylinePerimeter(
  vertices: Point2D[],
  closed: boolean = false
): number {
  if (vertices.length < 2) return 0;

  let perimeter = 0;
  for (let i = 1; i < vertices.length; i++) {
    perimeter += distance(vertices[i - 1], vertices[i]);
  }

  // Add closing segment if closed
  if (closed && vertices.length > 2) {
    perimeter += distance(vertices[vertices.length - 1], vertices[0]);
  }

  return perimeter;
}

/**
 * Calculate gap between first and last vertex of a polyline
 *
 * @param vertices - Array of vertices
 * @returns Gap distance (0 if already closed or too few vertices)
 */
export function calculatePolylineGap(vertices: Point2D[]): number {
  if (vertices.length < 2) return 0;

  const first = vertices[0];
  const last = vertices[vertices.length - 1];

  return distance(first, last);
}

/**
 * Check if a contour/polyline is open based on adaptive tolerance
 *
 * Uses multi-check approach to avoid false positives:
 * 1. Check DXF closed flag (if available)
 * 2. Check absolute gap > tolerance
 * 3. Check relative gap > 0.1% of perimeter
 *
 * @param vertices - Array of vertices
 * @param modelBbox - Bounding box for calculating adaptive tolerance
 * @param dxfClosedFlag - Optional DXF closed flag from metadata
 * @returns Object with isOpen flag and diagnostic info
 */
export interface OpenContourCheckResult {
  isOpen: boolean;
  absoluteGap: number;
  relativeGap: number;
  tolerance: number;
  reason: 'dxf_flag_closed' | 'within_tolerance' | 'small_relative_gap' | 'open_contour';
}

export function checkContourOpen(
  vertices: Point2D[],
  modelBbox: BoundingBox,
  dxfClosedFlag?: boolean
): OpenContourCheckResult {
  // Check 1: Trust DXF closed flag if present and true
  if (dxfClosedFlag === true) {
    return {
      isOpen: false,
      absoluteGap: 0,
      relativeGap: 0,
      tolerance: 0,
      reason: 'dxf_flag_closed',
    };
  }

  // Calculate values
  const gap = calculatePolylineGap(vertices);
  const perimeter = calculatePolylinePerimeter(vertices, false);
  const tolerance = calculateAdaptiveTolerance(modelBbox);
  const relativeGap = perimeter > 0 ? gap / perimeter : 0;

  // Check 2: Absolute gap within tolerance
  if (gap <= tolerance) {
    return {
      isOpen: false,
      absoluteGap: gap,
      relativeGap,
      tolerance,
      reason: 'within_tolerance',
    };
  }

  // Check 3: Relative gap too small (< 0.1% of perimeter)
  // This catches cases where gap is technically > tolerance but trivial compared to shape size
  if (relativeGap <= 0.001) {
    return {
      isOpen: false,
      absoluteGap: gap,
      relativeGap,
      tolerance,
      reason: 'small_relative_gap',
    };
  }

  // Both checks failed - this is a genuine open contour
  return {
    isOpen: true,
    absoluteGap: gap,
    relativeGap,
    tolerance,
    reason: 'open_contour',
  };
}
