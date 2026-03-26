/**
 * DXF Repair Editor - Geometry Utilities
 * Common geometry calculations used throughout the editor
 * Based on DXF_REPAIR_EDITOR_IMPLEMENTATION_GUIDE.md Section 6
 */

import type { Point2D, CADEntity, LineEntity } from '../types';

/**
 * Calculate distance between two points
 */
export function distance(p1: Point2D, p2: Point2D): number {
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  return Math.sqrt(dx * dx + dy * dy);
}

/**
 * Check if two points are equal within tolerance
 */
export function pointsEqual(p1: Point2D, p2: Point2D, tolerance: number = 0.001): boolean {
  return distance(p1, p2) <= tolerance;
}

/**
 * Midpoint between two points
 */
export function midpoint(p1: Point2D, p2: Point2D): Point2D {
  return {
    x: (p1.x + p2.x) / 2,
    y: (p1.y + p2.y) / 2,
  };
}

/**
 * Get point along line at parameter t (0 = start, 1 = end)
 */
export function lerp(p1: Point2D, p2: Point2D, t: number): Point2D {
  return {
    x: p1.x + (p2.x - p1.x) * t,
    y: p1.y + (p2.y - p1.y) * t,
  };
}

/**
 * Normalize a vector
 */
export function normalize(v: Point2D): Point2D {
  const len = Math.sqrt(v.x * v.x + v.y * v.y);
  if (len === 0) return { x: 0, y: 0 };
  return { x: v.x / len, y: v.y / len };
}

/**
 * Dot product of two vectors
 */
export function dot(v1: Point2D, v2: Point2D): number {
  return v1.x * v2.x + v1.y * v2.y;
}

/**
 * Cross product (z-component) of two 2D vectors
 */
export function cross(v1: Point2D, v2: Point2D): number {
  return v1.x * v2.y - v1.y * v2.x;
}

/**
 * Perpendicular vector (90 degrees counterclockwise)
 */
export function perpendicular(v: Point2D): Point2D {
  return { x: -v.y, y: v.x };
}

/**
 * Get angle from origin to point (in radians)
 */
export function angleToPoint(origin: Point2D, point: Point2D): number {
  return Math.atan2(point.y - origin.y, point.x - origin.x);
}

/**
 * Get point at angle and distance from origin
 */
export function pointAtAngle(origin: Point2D, angle: number, dist: number): Point2D {
  return {
    x: origin.x + Math.cos(angle) * dist,
    y: origin.y + Math.sin(angle) * dist,
  };
}

/**
 * Calculate distance from point to line segment
 */
export function distanceToLineSegment(point: Point2D, lineStart: Point2D, lineEnd: Point2D): number {
  const lineVec = { x: lineEnd.x - lineStart.x, y: lineEnd.y - lineStart.y };
  const pointVec = { x: point.x - lineStart.x, y: point.y - lineStart.y };

  const lineLen = Math.sqrt(lineVec.x * lineVec.x + lineVec.y * lineVec.y);
  if (lineLen === 0) return distance(point, lineStart);

  const t = Math.max(0, Math.min(1, dot(pointVec, lineVec) / (lineLen * lineLen)));
  const projection = {
    x: lineStart.x + t * lineVec.x,
    y: lineStart.y + t * lineVec.y,
  };

  return distance(point, projection);
}

/**
 * Find nearest point on line segment to given point
 */
export function nearestPointOnLineSegment(point: Point2D, lineStart: Point2D, lineEnd: Point2D): Point2D {
  const lineVec = { x: lineEnd.x - lineStart.x, y: lineEnd.y - lineStart.y };
  const pointVec = { x: point.x - lineStart.x, y: point.y - lineStart.y };

  const lineLen = Math.sqrt(lineVec.x * lineVec.x + lineVec.y * lineVec.y);
  if (lineLen === 0) return { ...lineStart };

  const t = Math.max(0, Math.min(1, dot(pointVec, lineVec) / (lineLen * lineLen)));

  return {
    x: lineStart.x + t * lineVec.x,
    y: lineStart.y + t * lineVec.y,
  };
}

/**
 * Check if two line segments intersect
 */
export function lineSegmentsIntersect(
  p1: Point2D,
  p2: Point2D,
  p3: Point2D,
  p4: Point2D
): { intersects: boolean; point?: Point2D; t1?: number; t2?: number } {
  const d1 = { x: p2.x - p1.x, y: p2.y - p1.y };
  const d2 = { x: p4.x - p3.x, y: p4.y - p3.y };

  const denominator = cross(d1, d2);

  // Parallel lines
  if (Math.abs(denominator) < 1e-10) {
    return { intersects: false };
  }

  const d3 = { x: p3.x - p1.x, y: p3.y - p1.y };
  const t1 = cross(d3, d2) / denominator;
  const t2 = cross(d3, d1) / denominator;

  // Check if intersection is within both segments
  if (t1 >= 0 && t1 <= 1 && t2 >= 0 && t2 <= 1) {
    return {
      intersects: true,
      point: {
        x: p1.x + t1 * d1.x,
        y: p1.y + t1 * d1.y,
      },
      t1,
      t2,
    };
  }

  return { intersects: false };
}

/**
 * Get all endpoints of an entity
 */
export function getEntityEndpoints(entity: CADEntity): Point2D[] {
  switch (entity.type) {
    case 'LINE':
      return [entity.start, entity.end];

    case 'ARC': {
      const startPoint = pointAtAngle(entity.center, entity.startAngle, entity.radius);
      const endPoint = pointAtAngle(entity.center, entity.endAngle, entity.radius);
      return [startPoint, endPoint];
    }

    case 'POLYLINE': {
      if (entity.closed || entity.vertices.length === 0) {
        return [];
      }
      return [entity.vertices[0], entity.vertices[entity.vertices.length - 1]];
    }

    case 'CIRCLE':
      // Circles have no endpoints
      return [];

    default:
      return [];
  }
}

/**
 * Get the center point of an entity
 */
export function getEntityCenter(entity: CADEntity): Point2D {
  switch (entity.type) {
    case 'LINE':
      return midpoint(entity.start, entity.end);

    case 'CIRCLE':
    case 'ARC':
      return entity.center;

    case 'POLYLINE': {
      if (entity.vertices.length === 0) {
        return { x: 0, y: 0 };
      }
      const sum = entity.vertices.reduce(
        (acc, v) => ({ x: acc.x + v.x, y: acc.y + v.y }),
        { x: 0, y: 0 }
      );
      return {
        x: sum.x / entity.vertices.length,
        y: sum.y / entity.vertices.length,
      };
    }

    default:
      return { x: 0, y: 0 };
  }
}

/**
 * Calculate the length of an entity
 */
export function getEntityLength(entity: CADEntity): number {
  switch (entity.type) {
    case 'LINE':
      return distance(entity.start, entity.end);

    case 'CIRCLE':
      return 2 * Math.PI * entity.radius;

    case 'ARC': {
      let angleDiff = entity.endAngle - entity.startAngle;
      if (angleDiff < 0) angleDiff += 2 * Math.PI;
      return angleDiff * entity.radius;
    }

    case 'POLYLINE': {
      let length = 0;
      for (let i = 1; i < entity.vertices.length; i++) {
        length += distance(entity.vertices[i - 1], entity.vertices[i]);
      }
      if (entity.closed && entity.vertices.length > 1) {
        length += distance(
          entity.vertices[entity.vertices.length - 1],
          entity.vertices[0]
        );
      }
      return length;
    }

    default:
      return 0;
  }
}

/**
 * Check if a point is inside a polygon (closed polyline)
 */
export function pointInPolygon(point: Point2D, polygon: Point2D[]): boolean {
  let inside = false;

  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i].x;
    const yi = polygon[i].y;
    const xj = polygon[j].x;
    const yj = polygon[j].y;

    if (
      yi > point.y !== yj > point.y &&
      point.x < ((xj - xi) * (point.y - yi)) / (yj - yi) + xi
    ) {
      inside = !inside;
    }
  }

  return inside;
}

/**
 * Check if point is near entity (within tolerance)
 */
export function isPointNearEntity(
  point: Point2D,
  entity: CADEntity,
  tolerance: number
): boolean {
  switch (entity.type) {
    case 'LINE':
      return distanceToLineSegment(point, entity.start, entity.end) <= tolerance;

    case 'CIRCLE': {
      const dist = distance(point, entity.center);
      return Math.abs(dist - entity.radius) <= tolerance;
    }

    case 'ARC': {
      const dist = distance(point, entity.center);
      if (Math.abs(dist - entity.radius) > tolerance) return false;

      // Check if angle is within arc range
      let angle = angleToPoint(entity.center, point);
      let start = entity.startAngle;
      let end = entity.endAngle;

      // Normalize angles
      while (angle < 0) angle += 2 * Math.PI;
      while (start < 0) start += 2 * Math.PI;
      while (end < 0) end += 2 * Math.PI;

      if (start <= end) {
        return angle >= start && angle <= end;
      } else {
        return angle >= start || angle <= end;
      }
    }

    case 'POLYLINE': {
      for (let i = 1; i < entity.vertices.length; i++) {
        if (
          distanceToLineSegment(point, entity.vertices[i - 1], entity.vertices[i]) <=
          tolerance
        ) {
          return true;
        }
      }
      if (entity.closed && entity.vertices.length > 1) {
        if (
          distanceToLineSegment(
            point,
            entity.vertices[entity.vertices.length - 1],
            entity.vertices[0]
          ) <= tolerance
        ) {
          return true;
        }
      }
      return false;
    }

    default:
      return false;
  }
}

/**
 * Translate an entity by delta
 */
export function translateEntity(entity: CADEntity, delta: Point2D): CADEntity {
  switch (entity.type) {
    case 'LINE':
      return {
        ...entity,
        start: { x: entity.start.x + delta.x, y: entity.start.y + delta.y },
        end: { x: entity.end.x + delta.x, y: entity.end.y + delta.y },
      };

    case 'CIRCLE':
    case 'ARC':
      return {
        ...entity,
        center: { x: entity.center.x + delta.x, y: entity.center.y + delta.y },
      };

    case 'POLYLINE':
      return {
        ...entity,
        vertices: entity.vertices.map((v) => ({
          x: v.x + delta.x,
          y: v.y + delta.y,
        })),
      };

    default:
      return entity;
  }
}

/**
 * Check if two lines are collinear (on the same infinite line)
 */
export function areLinesCollinear(
  line1: LineEntity,
  line2: LineEntity,
  tolerance: number = 0.001
): boolean {
  // Direction vectors
  const d1 = normalize({ x: line1.end.x - line1.start.x, y: line1.end.y - line1.start.y });
  const d2 = normalize({ x: line2.end.x - line2.start.x, y: line2.end.y - line2.start.y });

  // Check if parallel (cross product ~ 0)
  const crossProduct = Math.abs(cross(d1, d2));
  if (crossProduct > tolerance) return false;

  // Check if line2 start is on line1's infinite line
  const toLine2Start = { x: line2.start.x - line1.start.x, y: line2.start.y - line1.start.y };
  const dist = Math.abs(cross(d1, toLine2Start));

  return dist <= tolerance;
}
