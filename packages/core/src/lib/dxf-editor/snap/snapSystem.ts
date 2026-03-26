/**
 * Snap System - Precise Drawing Snap Points
 * Based on DXF_REPAIR_EDITOR_IMPLEMENTATION_GUIDE.md Section 9
 */

import type { CADEntity, Point2D, SnapResult, SnapType, LineEntity, CircleEntity, ArcEntity } from '../types';
import { distance, midpoint } from '../geometry/geometryUtils';

interface SnapConfig {
  enabled: boolean;
  tolerance: number;
  gridSize: number;
  snapTypes: SnapType[];
}

const defaultConfig: SnapConfig = {
  enabled: true,
  tolerance: 10,
  gridSize: 10,
  snapTypes: ['endpoint', 'midpoint', 'center', 'grid'],
};

/**
 * Find the best snap point near cursor position
 */
export function findSnapPoint(
  cursorWorld: Point2D,
  entities: CADEntity[],
  camera: { zoom: number },
  config: Partial<SnapConfig> = {}
): SnapResult | null {
  const cfg = { ...defaultConfig, ...config };

  if (!cfg.enabled) return null;

  // Scale tolerance by zoom for consistent screen-space snapping
  const worldTolerance = cfg.tolerance / camera.zoom;

  // Priority order: endpoint > midpoint > center > intersection > grid
  const snapFinders: Array<() => SnapResult | null> = [];

  if (cfg.snapTypes.includes('endpoint')) {
    snapFinders.push(() => findEndpointSnap(cursorWorld, entities, worldTolerance));
  }
  if (cfg.snapTypes.includes('midpoint')) {
    snapFinders.push(() => findMidpointSnap(cursorWorld, entities, worldTolerance));
  }
  if (cfg.snapTypes.includes('center')) {
    snapFinders.push(() => findCenterSnap(cursorWorld, entities, worldTolerance));
  }
  if (cfg.snapTypes.includes('intersection')) {
    snapFinders.push(() => findIntersectionSnap(cursorWorld, entities, worldTolerance));
  }
  if (cfg.snapTypes.includes('grid')) {
    snapFinders.push(() => findGridSnap(cursorWorld, cfg.gridSize, worldTolerance));
  }

  // Try each snap type in priority order
  for (const finder of snapFinders) {
    const result = finder();
    if (result) return result;
  }

  return null;
}

/**
 * Find endpoint snap (highest priority)
 */
function findEndpointSnap(
  cursor: Point2D,
  entities: CADEntity[],
  tolerance: number
): SnapResult | null {
  let closest: { point: Point2D; distance: number; entityId: string } | null = null;

  for (const entity of entities) {
    const endpoints = getEntityEndpoints(entity);

    for (const pt of endpoints) {
      const dist = distance(cursor, pt);
      if (dist <= tolerance && (!closest || dist < closest.distance)) {
        closest = { point: pt, distance: dist, entityId: entity.id };
      }
    }
  }

  if (closest) {
    return {
      point: closest.point,
      type: 'endpoint',
      entityId: closest.entityId,
    };
  }

  return null;
}

/**
 * Find midpoint snap
 */
function findMidpointSnap(
  cursor: Point2D,
  entities: CADEntity[],
  tolerance: number
): SnapResult | null {
  let closest: { point: Point2D; distance: number; entityId: string } | null = null;

  for (const entity of entities) {
    const midpoint = getEntityMidpoint(entity);
    if (!midpoint) continue;

    const dist = distance(cursor, midpoint);
    if (dist <= tolerance && (!closest || dist < closest.distance)) {
      closest = { point: midpoint, distance: dist, entityId: entity.id };
    }
  }

  if (closest) {
    return {
      point: closest.point,
      type: 'midpoint',
      entityId: closest.entityId,
    };
  }

  return null;
}

/**
 * Find center snap (for circles and arcs)
 */
function findCenterSnap(
  cursor: Point2D,
  entities: CADEntity[],
  tolerance: number
): SnapResult | null {
  let closest: { point: Point2D; distance: number; entityId: string } | null = null;

  for (const entity of entities) {
    if (entity.type !== 'CIRCLE' && entity.type !== 'ARC') continue;

    const center = (entity as CircleEntity | ArcEntity).center;
    const dist = distance(cursor, center);

    if (dist <= tolerance && (!closest || dist < closest.distance)) {
      closest = { point: center, distance: dist, entityId: entity.id };
    }
  }

  if (closest) {
    return {
      point: closest.point,
      type: 'center',
      entityId: closest.entityId,
    };
  }

  return null;
}

/**
 * Find intersection snap
 */
function findIntersectionSnap(
  cursor: Point2D,
  entities: CADEntity[],
  tolerance: number
): SnapResult | null {
  // Find intersections between lines
  const lines = entities.filter((e) => e.type === 'LINE') as LineEntity[];

  for (let i = 0; i < lines.length; i++) {
    for (let j = i + 1; j < lines.length; j++) {
      const intersection = lineLineIntersection(lines[i], lines[j]);
      if (intersection) {
        const dist = distance(cursor, intersection);
        if (dist <= tolerance) {
          return {
            point: intersection,
            type: 'intersection',
            entityId: lines[i].id,
          };
        }
      }
    }
  }

  return null;
}

/**
 * Find grid snap (lowest priority)
 */
function findGridSnap(
  cursor: Point2D,
  gridSize: number,
  tolerance: number
): SnapResult | null {
  const snappedX = Math.round(cursor.x / gridSize) * gridSize;
  const snappedY = Math.round(cursor.y / gridSize) * gridSize;
  const gridPoint = { x: snappedX, y: snappedY };

  const dist = distance(cursor, gridPoint);
  if (dist <= tolerance) {
    return {
      point: gridPoint,
      type: 'grid',
    };
  }

  return null;
}

/**
 * Get entity endpoints
 */
function getEntityEndpoints(entity: CADEntity): Point2D[] {
  switch (entity.type) {
    case 'LINE':
      return [entity.start, entity.end];
    case 'ARC': {
      const arc = entity as ArcEntity;
      // ArcEntity.startAngle/endAngle are already in radians
      return [
        {
          x: arc.center.x + arc.radius * Math.cos(arc.startAngle),
          y: arc.center.y + arc.radius * Math.sin(arc.startAngle),
        },
        {
          x: arc.center.x + arc.radius * Math.cos(arc.endAngle),
          y: arc.center.y + arc.radius * Math.sin(arc.endAngle),
        },
      ];
    }
    case 'POLYLINE':
      if (entity.vertices.length === 0) return [];
      if (entity.closed) return [];
      return [entity.vertices[0], entity.vertices[entity.vertices.length - 1]];
    default:
      return [];
  }
}

/**
 * Get entity midpoint
 */
function getEntityMidpoint(entity: CADEntity): Point2D | null {
  switch (entity.type) {
    case 'LINE':
      return midpoint(entity.start, entity.end);
    case 'ARC': {
      const arc = entity as ArcEntity;
      // ArcEntity angles are already in radians
      const midAngle = (arc.startAngle + arc.endAngle) / 2;
      return {
        x: arc.center.x + arc.radius * Math.cos(midAngle),
        y: arc.center.y + arc.radius * Math.sin(midAngle),
      };
    }
    case 'POLYLINE': {
      if (entity.vertices.length < 2) return null;
      // Return midpoint of first segment
      return midpoint(entity.vertices[0], entity.vertices[1]);
    }
    default:
      return null;
  }
}

/**
 * Calculate line-line intersection
 */
function lineLineIntersection(line1: LineEntity, line2: LineEntity): Point2D | null {
  const { start: p1, end: p2 } = line1;
  const { start: p3, end: p4 } = line2;

  const d = (p1.x - p2.x) * (p3.y - p4.y) - (p1.y - p2.y) * (p3.x - p4.x);
  if (Math.abs(d) < 1e-10) return null; // Parallel lines

  const t = ((p1.x - p3.x) * (p3.y - p4.y) - (p1.y - p3.y) * (p3.x - p4.x)) / d;
  const u = -((p1.x - p2.x) * (p1.y - p3.y) - (p1.y - p2.y) * (p1.x - p3.x)) / d;

  // Check if intersection is within both line segments
  if (t >= 0 && t <= 1 && u >= 0 && u <= 1) {
    return {
      x: p1.x + t * (p2.x - p1.x),
      y: p1.y + t * (p2.y - p1.y),
    };
  }

  return null;
}

export default {
  findSnapPoint,
};
