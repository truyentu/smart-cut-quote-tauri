/**
 * Geometry Utilities for DXF to JSON Conversion
 * Handles arc discretization, area calculation, and shape detection
 */

import type {
  Point2D,
  PointTuple,
  BoundingBox,
  DxfArcEntity,
  DxfCircleEntity,
  DxfEllipseEntity,
  DxfPolylineEntity,
  DxfPolylineVertex,
  DxfSplineEntity,
} from './types';

/**
 * Convert ARC entity to array of points
 */
export function arcToPoints(
  arc: DxfArcEntity,
  segments: number = 16
): PointTuple[] {
  const points: PointTuple[] = [];

  // NOTE: dxf-parser already converts DXF angles from degrees to RADIANS
  // DO NOT convert again!
  const startAngle = arc.startAngle;
  const endAngle = arc.endAngle;

  let totalAngle = endAngle - startAngle;

  if (arc.reversed) {
    // Reversed arc: sweep clockwise (short way, negative angle)
    // After reverseEntity() swaps start/end, totalAngle is negative for original CCW arcs.
    // We need to keep it negative (CW sweep) — do NOT add 2π.
    if (totalAngle > 0) totalAngle -= 2 * Math.PI;
  } else {
    // Normal arc: sweep counter-clockwise (short way, positive angle)
    if (totalAngle < 0) totalAngle += 2 * Math.PI;
  }

  const angleStep = totalAngle / segments;

  for (let i = 0; i <= segments; i++) {
    const angle = startAngle + angleStep * i;
    const x = arc.center.x + arc.radius * Math.cos(angle);
    const y = arc.center.y + arc.radius * Math.sin(angle);
    points.push([x, y]);
  }

  return points;
}

/**
 * Convert CIRCLE entity to array of points
 */
export function circleToPoints(
  circle: DxfCircleEntity | { center: Point2D; radius: number },
  segments: number = 32
): PointTuple[] {
  const points: PointTuple[] = [];
  const angleStep = (2 * Math.PI) / segments;

  for (let i = 0; i < segments; i++) {
    const angle = angleStep * i;
    const x = circle.center.x + circle.radius * Math.cos(angle);
    const y = circle.center.y + circle.radius * Math.sin(angle);
    points.push([x, y]);
  }

  // Close the circle by adding first point at end
  points.push(points[0]);

  return points;
}

/**
 * Discretize a DXF LWPOLYLINE bulge arc segment between v0 and v1.
 * `bulge = tan(theta / 4)`: positive = CCW sweep, negative = CW sweep.
 */
export function bulgeSegmentToPoints(
  v0: Point2D,
  v1: Point2D,
  bulge: number,
  arcSegments: number = 16,
): PointTuple[] {
  if (!Number.isFinite(bulge) || Math.abs(bulge) < 1e-7) {
    return [
      [v0.x, v0.y],
      [v1.x, v1.y],
    ];
  }
  const dx = v1.x - v0.x;
  const dy = v1.y - v0.y;
  const chord = Math.hypot(dx, dy);
  if (chord < 1e-9) {
    return [[v0.x, v0.y]];
  }

  const theta = 4 * Math.atan(bulge); // signed included angle in radians
  const halfChord = chord / 2;
  const distToCenter = (halfChord * (1 - bulge * bulge)) / (2 * bulge);
  const mx = (v0.x + v1.x) / 2;
  const my = (v0.y + v1.y) / 2;
  const nx = -dy / chord;
  const ny = dx / chord;
  const cx = mx + nx * distToCenter;
  const cy = my + ny * distToCenter;
  const radius = Math.hypot(v0.x - cx, v0.y - cy);
  const startAngle = Math.atan2(v0.y - cy, v0.x - cx);

  const steps = Math.max(4, Math.ceil((Math.abs(theta) / (Math.PI * 2)) * Math.max(16, arcSegments * 2)));
  const pts: PointTuple[] = [];
  for (let i = 0; i <= steps; i++) {
    const a = startAngle + (theta * i) / steps;
    pts.push([cx + radius * Math.cos(a), cy + radius * Math.sin(a)]);
  }
  return pts;
}

/**
 * Discretize an entire LWPOLYLINE/POLYLINE entity, honoring vertex `bulge` arcs
 * and the closing segment when `shape || closed` is true.
 */
export function polylineToPoints(
  poly: DxfPolylineEntity,
  arcSegments: number = 16,
): PointTuple[] {
  const verts: DxfPolylineVertex[] = poly.vertices || [];
  if (verts.length === 0) return [];
  if (verts.length === 1) return [[verts[0].x, verts[0].y]];

  const isClosed = Boolean(poly.shape || poly.closed);
  const segCount = isClosed ? verts.length : verts.length - 1;
  const pts: PointTuple[] = [];

  for (let i = 0; i < segCount; i++) {
    const v0 = verts[i];
    const v1 = verts[(i + 1) % verts.length];
    const segPts = bulgeSegmentToPoints(v0, v1, v0.bulge || 0, arcSegments);
    for (let k = 0; k < segPts.length; k++) {
      if (i > 0 && k === 0 && pts.length > 0) continue;
      pts.push(segPts[k]);
    }
  }
  return pts;
}

/**
 * Discretize a DXF ELLIPSE entity to polygon points.
 */
export function ellipseToPoints(
  ellipse: DxfEllipseEntity,
  segments: number = 48,
): PointTuple[] {
  if (!ellipse.center || !ellipse.majorAxisEndPoint) return [];
  const cx = ellipse.center.x;
  const cy = ellipse.center.y;
  const mx = ellipse.majorAxisEndPoint.x;
  const my = ellipse.majorAxisEndPoint.y;
  const a = Math.hypot(mx, my);
  if (a < 1e-9) return [];
  const ratio = Number.isFinite(ellipse.axisRatio) && (ellipse.axisRatio as number) > 0 ? (ellipse.axisRatio as number) : 1;
  const b = a * ratio;
  const rot = Math.atan2(my, mx);
  const cosR = Math.cos(rot);
  const sinR = Math.sin(rot);

  const startAngle = ellipse.startAngle ?? 0;
  let endAngle = ellipse.endAngle ?? Math.PI * 2;
  if (endAngle <= startAngle) endAngle += Math.PI * 2;

  const steps = Math.max(16, segments);
  const pts: PointTuple[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = startAngle + ((endAngle - startAngle) * i) / steps;
    const lx = a * Math.cos(t);
    const ly = b * Math.sin(t);
    pts.push([cx + lx * cosR - ly * sinR, cy + lx * sinR + ly * cosR]);
  }
  return pts;
}

/**
 * Calculate signed area of polygon using Shoelace formula
 */
export function calculateSignedArea(points: PointTuple[]): number {
  if (!points || points.length < 3) return 0;

  let area = 0;
  for (let i = 0; i < points.length; i++) {
    const j = (i + 1) % points.length;
    area += points[i][0] * points[j][1];
    area -= points[j][0] * points[i][1];
  }
  return area / 2;
}

/**
 * Ensure polygon is counter-clockwise (CCW)
 */
export function ensureCounterClockwise(points: PointTuple[]): PointTuple[] {
  if (!points || points.length < 3) return points;

  const signedArea = calculateSignedArea(points);

  // If area is negative, polygon is clockwise - reverse it
  if (signedArea < 0) {
    return [...points].reverse();
  }

  return points;
}

/**
 * Detect shape structure: exterior vs holes based on signed area
 */
export function detectShape(
  polygons: PointTuple[][]
): { exterior: PointTuple[]; holes: PointTuple[][] } {
  if (!polygons || polygons.length === 0) {
    return { exterior: [], holes: [] };
  }

  const exteriors: PointTuple[][] = [];
  const holes: PointTuple[][] = [];

  polygons.forEach((polygon) => {
    const area = calculateSignedArea(polygon);

    if (area > 0) {
      // CCW = Exterior (outer boundary)
      exteriors.push(polygon);
    } else if (area < 0) {
      // CW = Hole (inner boundary), reverse to CCW for sparroWASM
      holes.push([...polygon].reverse());
    }
  });

  // Use largest exterior if multiple
  const sortedExteriors = exteriors.sort(
    (a, b) =>
      Math.abs(calculateSignedArea(b)) - Math.abs(calculateSignedArea(a))
  );

  return {
    exterior: sortedExteriors[0] || [],
    holes: holes,
  };
}

/**
 * Calculate distance between two points
 */
export function pointDistance(p1: Point2D, p2: Point2D): number {
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  return Math.sqrt(dx * dx + dy * dy);
}

/**
 * Check if a contour is closed (start point = end point within tolerance)
 */
export function isClosedContour(
  points: PointTuple[],
  tolerance: number = 0.1
): boolean {
  if (!points || points.length < 3) return false;

  const first = points[0];
  const last = points[points.length - 1];

  const distance = Math.sqrt(
    Math.pow(last[0] - first[0], 2) + Math.pow(last[1] - first[1], 2)
  );

  return distance < tolerance;
}

/**
 * Close a contour by adding first point to end if not already closed
 */
export function closeContour(
  points: PointTuple[],
  tolerance: number = 0.1
): PointTuple[] {
  if (!points || points.length < 3) return points;

  if (isClosedContour(points, tolerance)) {
    return points;
  }

  // Add first point to close
  return [...points, points[0]];
}

/**
 * Calculate bounding box of points
 */
export function calculateBoundingBox(points: PointTuple[]): BoundingBox {
  if (!points || points.length === 0) {
    return { minX: 0, minY: 0, maxX: 0, maxY: 0, width: 0, height: 0 };
  }

  let minX = Infinity,
    minY = Infinity;
  let maxX = -Infinity,
    maxY = -Infinity;

  points.forEach(([x, y]) => {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  });

  return {
    minX,
    minY,
    maxX,
    maxY,
    width: maxX - minX,
    height: maxY - minY,
  };
}

/**
 * Filter duplicate consecutive points from an array of points
 */
function filterDuplicatePoints(
  points: PointTuple[],
  tolerance: number = 0.0001
): PointTuple[] {
  if (!points || points.length === 0) {
    return [];
  }

  const filtered: PointTuple[] = [points[0]];

  for (let i = 1; i < points.length; i++) {
    const current = points[i];
    const prev = filtered[filtered.length - 1];

    const dist = Math.sqrt(
      Math.pow(current[0] - prev[0], 2) + Math.pow(current[1] - prev[1], 2)
    );

    // Only add if not a duplicate
    if (dist >= tolerance) {
      filtered.push(current);
    }
  }

  return filtered;
}

/**
 * Catmull-Rom spline interpolation
 */
function catmullRomInterpolate(
  p0: Point2D,
  p1: Point2D,
  p2: Point2D,
  p3: Point2D,
  t: number
): Point2D {
  const t2 = t * t;
  const t3 = t2 * t;

  const x =
    0.5 *
    (2 * p1.x +
      (-p0.x + p2.x) * t +
      (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
      (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3);

  const y =
    0.5 *
    (2 * p1.y +
      (-p0.y + p2.y) * t +
      (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 +
      (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3);

  return { x, y };
}

/**
 * Convert SPLINE entity to array of points using parametric sampling
 */
export function splineToPoints(
  spline: DxfSplineEntity,
  segments: number = 32
): PointTuple[] {
  const points: PointTuple[] = [];

  // Get control points from spline entity
  let controlPoints = spline.controlPoints || [];

  if (controlPoints.length === 0) {
    console.warn('  SPLINE has no control points');
    return points;
  }

  // CRITICAL FIX: Filter out control points that are artifacts
  const originTolerance = 0.01;
  const duplicateTolerance = 0.0001;

  // Step 1: Remove ALL control points at or very near origin [0,0]
  let filteredControlPoints = controlPoints.filter((p, index) => {
    const distFromOrigin = Math.sqrt(p.x * p.x + p.y * p.y);

    if (distFromOrigin < originTolerance) {
      console.log(
        `  SPLINE: Removing control point ${index} at [${p.x.toFixed(6)}, ${p.y.toFixed(6)}] - too close to origin (artifact)`
      );
      return false;
    }

    return true;
  });

  // Step 2: Remove consecutive duplicate points
  const uniqueControlPoints: Point2D[] = [];

  for (let i = 0; i < filteredControlPoints.length; i++) {
    const p = filteredControlPoints[i];

    if (uniqueControlPoints.length > 0) {
      const prev = uniqueControlPoints[uniqueControlPoints.length - 1];
      const dist = Math.sqrt(
        Math.pow(p.x - prev.x, 2) + Math.pow(p.y - prev.y, 2)
      );

      if (dist < duplicateTolerance) {
        console.log(
          `  SPLINE: Skipping duplicate control point [${p.x}, ${p.y}] (distance: ${dist})`
        );
        continue;
      }
    }

    uniqueControlPoints.push(p);
  }

  if (uniqueControlPoints.length !== controlPoints.length) {
    console.log(
      `  SPLINE: Filtered control points ${controlPoints.length} → ${uniqueControlPoints.length} (removed ${controlPoints.length - uniqueControlPoints.length} artifacts/duplicates)`
    );
  }

  controlPoints = uniqueControlPoints;

  if (controlPoints.length === 0) {
    console.warn('  SPLINE has no valid control points after filtering');
    return points;
  }

  // If spline has fit points, use them instead
  if (spline.fitPoints && spline.fitPoints.length > 0) {
    console.log(`  SPLINE: Using ${spline.fitPoints.length} fit points`);

    const filteredFitPoints = spline.fitPoints.filter((p, index) => {
      const distFromOrigin = Math.sqrt(p.x * p.x + p.y * p.y);
      if (distFromOrigin < originTolerance) {
        console.log(
          `  SPLINE: Removing fit point ${index} at [${p.x.toFixed(6)}, ${p.y.toFixed(6)}] - too close to origin (artifact)`
        );
        return false;
      }
      return true;
    });

    const fitPoints: PointTuple[] = filteredFitPoints.map((p) => [p.x, p.y]);
    const outputTolerance = 0.01;
    return filterDuplicatePoints(fitPoints, outputTolerance);
  }

  const degree = spline.degree || 3;

  console.log(
    `  SPLINE: degree=${degree}, ${controlPoints.length} control points, ${segments} segments`
  );

  if (degree === 1 || controlPoints.length <= 2) {
    // Linear spline - just connect control points
    const linearPoints: PointTuple[] = controlPoints.map((p) => [p.x, p.y]);
    return filterDuplicatePoints(linearPoints, 0.0001);
  }

  // For higher degree splines, use Catmull-Rom interpolation as approximation
  for (let i = 0; i < controlPoints.length - 1; i++) {
    const p0 = controlPoints[Math.max(0, i - 1)];
    const p1 = controlPoints[i];
    const p2 = controlPoints[i + 1];
    const p3 = controlPoints[Math.min(controlPoints.length - 1, i + 2)];

    const segmentsPerSection = Math.ceil(segments / (controlPoints.length - 1));

    for (let j = 0; j < segmentsPerSection; j++) {
      const t = j / segmentsPerSection;
      const point = catmullRomInterpolate(p0, p1, p2, p3, t);
      points.push([point.x, point.y]);
    }
  }

  // Add last control point
  const last = controlPoints[controlPoints.length - 1];
  points.push([last.x, last.y]);

  // CRITICAL: Filter duplicate consecutive points in final output
  const outputTolerance = 0.01;
  const filteredPoints = filterDuplicatePoints(points, outputTolerance);

  if (filteredPoints.length !== points.length) {
    console.log(
      `  SPLINE: Filtered output ${points.length} → ${filteredPoints.length} points (removed ${points.length - filteredPoints.length} duplicates)`
    );
  }

  return filteredPoints;
}

// ============================================
// POINT-IN-POLYGON (WINDING NUMBER ALGORITHM)
// ============================================

/**
 * Determine if point (px, py) is on the left side of line from (x1,y1) to (x2,y2)
 * Returns: >0 if left, <0 if right, =0 if on line
 */
function isLeft(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  px: number,
  py: number
): number {
  return (x2 - x1) * (py - y1) - (px - x1) * (y2 - y1);
}

/**
 * Point-in-polygon test using Winding Number algorithm
 * More robust than ray casting for complex polygons
 *
 * @param point - Point to test [x, y]
 * @param polygon - Array of points forming closed polygon
 * @returns true if point is inside polygon
 */
export function pointInPolygon(
  point: PointTuple,
  polygon: PointTuple[]
): boolean {
  if (polygon.length < 3) return false;

  const [px, py] = point;
  let windingNumber = 0;
  const n = polygon.length;

  for (let i = 0; i < n; i++) {
    const [x1, y1] = polygon[i];
    const [x2, y2] = polygon[(i + 1) % n];

    if (y1 <= py) {
      // Upward crossing
      if (y2 > py) {
        if (isLeft(x1, y1, x2, y2, px, py) > 0) {
          windingNumber++;
        }
      }
    } else {
      // Downward crossing
      if (y2 <= py) {
        if (isLeft(x1, y1, x2, y2, px, py) < 0) {
          windingNumber--;
        }
      }
    }
  }

  return windingNumber !== 0;
}

/**
 * Check if polygonA fully contains polygonB
 * (All vertices of B are inside A)
 *
 * @param outer - Outer polygon
 * @param inner - Inner polygon to test
 * @returns true if outer contains inner
 */
export function polygonContains(
  outer: PointTuple[],
  inner: PointTuple[]
): boolean {
  // Quick check: test first point
  if (!pointInPolygon(inner[0], outer)) {
    return false;
  }

  // For robustness, check a few more points
  // (In case first point is exactly on edge)
  const checkIndices = [
    0,
    Math.floor(inner.length / 3),
    Math.floor((inner.length * 2) / 3),
  ];

  for (const idx of checkIndices) {
    if (!pointInPolygon(inner[idx], outer)) {
      return false;
    }
  }

  return true;
}

/**
 * Calculate centroid of polygon
 */
export function polygonCentroid(polygon: PointTuple[]): PointTuple {
  if (polygon.length === 0) return [0, 0];

  let sumX = 0;
  let sumY = 0;

  for (const [x, y] of polygon) {
    sumX += x;
    sumY += y;
  }

  return [sumX / polygon.length, sumY / polygon.length];
}

/**
 * Ensure polygon has counter-clockwise winding order
 * Reverse if currently clockwise
 */
export function ensureCCW(polygon: PointTuple[]): PointTuple[] {
  const area = calculateSignedArea(polygon);
  if (area < 0) {
    // Currently clockwise, reverse to CCW
    return [...polygon].reverse();
  }
  return polygon;
}

/**
 * Ensure polygon has clockwise winding order
 * Reverse if currently counter-clockwise
 */
export function ensureCW(polygon: PointTuple[]): PointTuple[] {
  const area = calculateSignedArea(polygon);
  if (area > 0) {
    // Currently CCW, reverse to CW
    return [...polygon].reverse();
  }
  return polygon;
}

export default {
  arcToPoints,
  circleToPoints,
  calculateSignedArea,
  ensureCounterClockwise,
  detectShape,
  pointDistance,
  isClosedContour,
  closeContour,
  calculateBoundingBox,
  splineToPoints,
  pointInPolygon,
  polygonContains,
  polygonCentroid,
  ensureCCW,
  ensureCW,
};
