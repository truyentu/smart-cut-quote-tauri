/**
 * Dangling Fixer - Auto-fix dangling endpoint errors
 * Based on DXF_REPAIR_EDITOR_IMPLEMENTATION_GUIDE.md Section 8.4
 */

import { v4 as uuidv4 } from 'uuid';
import type {
  CADEntity,
  LineEntity,
  DanglingError,
  Point2D,
} from '../types';
import { distance, getEntityEndpoints } from '../geometry/geometryUtils';

export interface DanglingFixResult {
  success: boolean;
  fixType: 'extend' | 'connect' | 'remove';
  modifiedEntities: CADEntity[];
  addedEntities: CADEntity[];
  removedEntityIds: string[];
}

export interface NearbyEndpoint {
  entityId: string;
  point: Point2D;
  isStart: boolean;
  distance: number;
}

/**
 * Fix a dangling endpoint error
 */
export function fixDangling(
  error: DanglingError,
  entities: Map<string, CADEntity>,
  options: {
    searchRadius: number;
    minSegmentLength: number;
    removeIfTooShort: boolean;
  } = { searchRadius: 20, minSegmentLength: 1, removeIfTooShort: false }
): DanglingFixResult {
  const { endpoint } = error;
  const entity = entities.get(endpoint.entityId);

  if (!entity) {
    return {
      success: false,
      fixType: 'extend',
      modifiedEntities: [],
      addedEntities: [],
      removedEntityIds: [],
    };
  }

  // Strategy 1: Find nearest endpoint to connect to
  const nearbyEndpoints = findNearbyEndpoints(
    endpoint.point,
    endpoint.entityId,
    entities,
    options.searchRadius
  );

  if (nearbyEndpoints.length > 0) {
    const nearest = nearbyEndpoints[0];

    // If entity is a LINE, try to extend it to nearest endpoint
    if (entity.type === 'LINE') {
      const line = entity as LineEntity;
      const modifiedLine: LineEntity = {
        ...line,
        ...(endpoint.isStart
          ? { start: nearest.point }
          : { end: nearest.point }),
      };

      return {
        success: true,
        fixType: 'extend',
        modifiedEntities: [modifiedLine],
        addedEntities: [],
        removedEntityIds: [],
      };
    }

    // For other entities, add a connecting line
    return connectToEndpoint(endpoint.point, nearest.point);
  }

  // Strategy 2: Check if entity is too short and should be removed
  if (options.removeIfTooShort && entity.type === 'LINE') {
    const line = entity as LineEntity;
    const length = distance(line.start, line.end);

    if (length < options.minSegmentLength) {
      return {
        success: true,
        fixType: 'remove',
        modifiedEntities: [],
        addedEntities: [],
        removedEntityIds: [entity.id],
      };
    }
  }

  // Strategy 3: Find nearest point on any entity and connect
  const nearestOnEntity = findNearestPointOnEntity(
    endpoint.point,
    endpoint.entityId,
    entities,
    options.searchRadius
  );

  if (nearestOnEntity) {
    return connectToEndpoint(endpoint.point, nearestOnEntity.point);
  }

  // Cannot fix - no nearby geometry
  return {
    success: false,
    fixType: 'extend',
    modifiedEntities: [],
    addedEntities: [],
    removedEntityIds: [],
  };
}

/**
 * Find nearby endpoints within search radius
 */
function findNearbyEndpoints(
  point: Point2D,
  excludeEntityId: string,
  entities: Map<string, CADEntity>,
  searchRadius: number
): NearbyEndpoint[] {
  const nearby: NearbyEndpoint[] = [];

  for (const [id, entity] of entities) {
    if (id === excludeEntityId) continue;

    const endpoints = getEntityEndpoints(entity);

    endpoints.forEach((ep, index) => {
      const dist = distance(point, ep);
      if (dist <= searchRadius && dist > 0.001) {
        nearby.push({
          entityId: id,
          point: ep,
          isStart: index === 0,
          distance: dist,
        });
      }
    });
  }

  // Sort by distance
  nearby.sort((a, b) => a.distance - b.distance);

  return nearby;
}

/**
 * Find nearest point on any entity (not just endpoints)
 */
function findNearestPointOnEntity(
  point: Point2D,
  excludeEntityId: string,
  entities: Map<string, CADEntity>,
  searchRadius: number
): { entityId: string; point: Point2D; distance: number } | null {
  let nearest: { entityId: string; point: Point2D; distance: number } | null = null;

  for (const [id, entity] of entities) {
    if (id === excludeEntityId) continue;

    if (entity.type === 'LINE') {
      const line = entity as LineEntity;
      const proj = projectPointOnSegment(point, line.start, line.end);
      const dist = distance(point, proj);

      if (dist <= searchRadius && (!nearest || dist < nearest.distance)) {
        nearest = { entityId: id, point: proj, distance: dist };
      }
    }
    // Can extend for other entity types
  }

  return nearest;
}

/**
 * Project a point onto a line segment
 */
function projectPointOnSegment(point: Point2D, lineStart: Point2D, lineEnd: Point2D): Point2D {
  const dx = lineEnd.x - lineStart.x;
  const dy = lineEnd.y - lineStart.y;
  const lengthSq = dx * dx + dy * dy;

  if (lengthSq === 0) return lineStart;

  let t = ((point.x - lineStart.x) * dx + (point.y - lineStart.y) * dy) / lengthSq;
  t = Math.max(0, Math.min(1, t));

  return {
    x: lineStart.x + t * dx,
    y: lineStart.y + t * dy,
  };
}

/**
 * Add a connecting line between two points
 */
function connectToEndpoint(from: Point2D, to: Point2D): DanglingFixResult {
  const newLine: LineEntity = {
    id: uuidv4(),
    type: 'LINE',
    start: { ...from },
    end: { ...to },
    layer: '0',
    color: '#FFFFFF',
    visible: true,
    locked: false,
  };

  return {
    success: true,
    fixType: 'connect',
    modifiedEntities: [],
    addedEntities: [newLine],
    removedEntityIds: [],
  };
}

/**
 * Fix multiple dangling errors at once
 */
export function fixAllDangling(
  errors: DanglingError[],
  entities: Map<string, CADEntity>,
  options?: {
    searchRadius: number;
    minSegmentLength: number;
    removeIfTooShort: boolean;
  }
): {
  fixedCount: number;
  results: DanglingFixResult[];
} {
  const results: DanglingFixResult[] = [];
  let fixedCount = 0;

  // Create a working copy
  const workingEntities = new Map(entities);

  for (const error of errors) {
    const result = fixDangling(error, workingEntities, options);
    results.push(result);

    if (result.success) {
      fixedCount++;

      // Update working entities
      for (const entity of result.modifiedEntities) {
        workingEntities.set(entity.id, entity);
      }
      for (const entity of result.addedEntities) {
        workingEntities.set(entity.id, entity);
      }
      for (const id of result.removedEntityIds) {
        workingEntities.delete(id);
      }
    }
  }

  return { fixedCount, results };
}

export default {
  fixDangling,
  fixAllDangling,
};
