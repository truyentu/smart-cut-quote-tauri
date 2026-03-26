/**
 * Extend geometry utilities
 * Extends lines/arcs to meet boundary entities
 */

import { CADEntity, LineEntity, Point2D } from '../types';
import { distance } from './geometryUtils';

/**
 * Line-line intersection (boundary must be actual segment)
 */
export function lineLineIntersection(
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

  // Check if intersection is on boundary line (u between 0 and 1)
  if (u < 0 || u > 1) return null;

  return {
    x: x1 + t * (x2 - x1),
    y: y1 + t * (y2 - y1),
  };
}

/**
 * Line-circle intersection
 */
export function lineCircleIntersection(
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

  // Only return points that extend the line (t > 1 or t < 0)
  if (t1 > 1 || t1 < 0) {
    points.push({
      x: lineStart.x + t1 * dx,
      y: lineStart.y + t1 * dy,
    });
  }
  if (Math.abs(t1 - t2) > 1e-10 && (t2 > 1 || t2 < 0)) {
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
  // Normalize angles to [0, 2*PI)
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
 * Extend a line to meet a boundary entity
 */
export function extendLineToEntity(
  line: LineEntity,
  boundary: CADEntity,
  extendFromStart: boolean
): LineEntity | null {
  const extendPoint = extendFromStart ? line.start : line.end;
  const fixedPoint = extendFromStart ? line.end : line.start;

  let intersection: Point2D | null = null;

  if (boundary.type === 'LINE') {
    intersection = lineLineIntersection(
      extendPoint,
      fixedPoint,
      boundary.start,
      boundary.end
    );
  } else if (boundary.type === 'CIRCLE') {
    const points = lineCircleIntersection(
      fixedPoint,
      extendPoint,
      boundary.center,
      boundary.radius
    );
    // Pick closest to extend point
    if (points.length > 0) {
      intersection = points.reduce((closest, pt) =>
        distance(pt, extendPoint) < distance(closest, extendPoint) ? pt : closest
      );
    }
  } else if (boundary.type === 'ARC') {
    const points = lineCircleIntersection(
      fixedPoint,
      extendPoint,
      boundary.center,
      boundary.radius
    );
    // Filter to points on arc and pick closest
    const arcPoints = points.filter(pt => {
      const angle = Math.atan2(pt.y - boundary.center.y, pt.x - boundary.center.x);
      return isAngleInArc(angle, boundary.startAngle, boundary.endAngle);
    });
    if (arcPoints.length > 0) {
      intersection = arcPoints.reduce((closest, pt) =>
        distance(pt, extendPoint) < distance(closest, extendPoint) ? pt : closest
      );
    }
  }

  if (!intersection) return null;

  return {
    ...line,
    start: extendFromStart ? intersection : line.start,
    end: extendFromStart ? line.end : intersection,
  };
}

/**
 * Get endpoints of an entity as {start, end} object
 */
export function getEntityEndpointsObj(entity: CADEntity): { start: Point2D; end: Point2D } | null {
  switch (entity.type) {
    case 'LINE':
      return { start: entity.start, end: entity.end };
    case 'ARC': {
      const startPoint = {
        x: entity.center.x + entity.radius * Math.cos(entity.startAngle),
        y: entity.center.y + entity.radius * Math.sin(entity.startAngle),
      };
      const endPoint = {
        x: entity.center.x + entity.radius * Math.cos(entity.endAngle),
        y: entity.center.y + entity.radius * Math.sin(entity.endAngle),
      };
      return { start: startPoint, end: endPoint };
    }
    case 'POLYLINE':
      if (entity.vertices.length < 2 || entity.closed) return null;
      return { start: entity.vertices[0], end: entity.vertices[entity.vertices.length - 1] };
    default:
      return null;
  }
}
