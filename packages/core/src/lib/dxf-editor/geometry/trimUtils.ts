/**
 * Trim geometry utilities
 * Trims lines/arcs at cutting boundary
 */

import { CADEntity, LineEntity, Point2D } from '../types';
import { distance } from './geometryUtils';

export interface TrimResult {
  kept: LineEntity | null;
  removed: LineEntity | null;
}

/**
 * Line-line intersection that returns point only if on BOTH segments
 */
function lineLineIntersectionOnBoth(
  l1Start: Point2D,
  l1End: Point2D,
  l2Start: Point2D,
  l2End: Point2D
): Point2D | null {
  const x1 = l1Start.x, y1 = l1Start.y;
  const x2 = l1End.x, y2 = l1End.y;
  const x3 = l2Start.x, y3 = l2Start.y;
  const x4 = l2End.x, y4 = l2End.y;

  const denom = (x1 - x2) * (y3 - y4) - (y1 - y2) * (x3 - x4);
  if (Math.abs(denom) < 1e-10) return null; // Parallel

  const t = ((x1 - x3) * (y3 - y4) - (y1 - y3) * (x3 - x4)) / denom;
  const u = -((x1 - x2) * (y1 - y3) - (y1 - y2) * (x1 - x3)) / denom;

  // Check if intersection is on BOTH line segments
  if (t < 0 || t > 1 || u < 0 || u > 1) return null;

  return {
    x: x1 + t * (x2 - x1),
    y: y1 + t * (y2 - y1),
  };
}

/**
 * Line-circle intersection that returns only points ON the line segment
 */
function lineCircleIntersectionOnSegment(
  lineStart: Point2D,
  lineEnd: Point2D,
  center: Point2D,
  radius: number
): Point2D[] {
  const dx = lineEnd.x - lineStart.x;
  const dy = lineEnd.y - lineStart.y;
  const fx = lineStart.x - center.x;
  const fy = lineStart.y - center.y;

  const a = dx * dx + dy * dy;
  const b = 2 * (fx * dx + fy * dy);
  const c = fx * fx + fy * fy - radius * radius;

  const discriminant = b * b - 4 * a * c;
  if (discriminant < 0) return [];

  const points: Point2D[] = [];
  const sqrtDisc = Math.sqrt(discriminant);

  const t1 = (-b - sqrtDisc) / (2 * a);
  const t2 = (-b + sqrtDisc) / (2 * a);

  // Only return points ON the segment (t between 0 and 1)
  if (t1 >= 0 && t1 <= 1) {
    points.push({
      x: lineStart.x + t1 * dx,
      y: lineStart.y + t1 * dy,
    });
  }
  if (t2 >= 0 && t2 <= 1 && Math.abs(t1 - t2) > 1e-10) {
    points.push({
      x: lineStart.x + t2 * dx,
      y: lineStart.y + t2 * dy,
    });
  }

  return points;
}

/**
 * Check if angle is within arc range
 */
function isAngleInArc(angle: number, startAngle: number, endAngle: number): boolean {
  const normalize = (a: number) => ((a % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  const a = normalize(angle);
  const s = normalize(startAngle);
  const e = normalize(endAngle);

  if (s <= e) {
    return a >= s && a <= e;
  } else {
    return a >= s || a <= e;
  }
}

/**
 * Find all intersections between a line and boundary entities
 */
export function findIntersections(
  line: LineEntity,
  boundaries: CADEntity[]
): { point: Point2D; boundaryId: string }[] {
  const results: { point: Point2D; boundaryId: string }[] = [];

  for (const boundary of boundaries) {
    if (boundary.id === line.id) continue;

    if (boundary.type === 'LINE') {
      const pt = lineLineIntersectionOnBoth(
        line.start,
        line.end,
        boundary.start,
        boundary.end
      );
      if (pt) {
        results.push({ point: pt, boundaryId: boundary.id });
      }
    } else if (boundary.type === 'CIRCLE') {
      const points = lineCircleIntersectionOnSegment(
        line.start,
        line.end,
        boundary.center,
        boundary.radius
      );
      points.forEach(pt => {
        results.push({ point: pt, boundaryId: boundary.id });
      });
    } else if (boundary.type === 'ARC') {
      const points = lineCircleIntersectionOnSegment(
        line.start,
        line.end,
        boundary.center,
        boundary.radius
      );
      // Filter to points on arc
      const arcPoints = points.filter(pt => {
        const angle = Math.atan2(pt.y - boundary.center.y, pt.x - boundary.center.x);
        return isAngleInArc(angle, boundary.startAngle, boundary.endAngle);
      });
      arcPoints.forEach(pt => {
        results.push({ point: pt, boundaryId: boundary.id });
      });
    }
  }

  return results;
}

/**
 * Trim a line at the nearest intersection, keeping portion away from click
 */
export function trimLineAtPoint(
  line: LineEntity,
  intersections: { point: Point2D; boundaryId: string }[],
  clickPoint: Point2D
): TrimResult {
  if (intersections.length === 0) {
    return { kept: line, removed: null };
  }

  // Sort intersections by distance from start
  const sorted = [...intersections].sort(
    (a, b) => distance(line.start, a.point) - distance(line.start, b.point)
  );

  // Find which side of click point to trim
  const clickDistFromStart = distance(line.start, clickPoint);

  // Find the intersection closest to click point
  let closestIntersection = sorted[0];
  let minDist = distance(clickPoint, sorted[0].point);

  for (const inter of sorted) {
    const d = distance(clickPoint, inter.point);
    if (d < minDist) {
      minDist = d;
      closestIntersection = inter;
    }
  }

  const interDistFromStart = distance(line.start, closestIntersection.point);

  if (clickDistFromStart < interDistFromStart) {
    // Click is between start and intersection - keep end portion
    return {
      kept: { ...line, start: closestIntersection.point },
      removed: { ...line, id: `${line.id}-trimmed`, end: closestIntersection.point },
    };
  } else {
    // Click is between intersection and end - keep start portion
    return {
      kept: { ...line, end: closestIntersection.point },
      removed: { ...line, id: `${line.id}-trimmed`, start: closestIntersection.point },
    };
  }
}
