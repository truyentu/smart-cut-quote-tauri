/**
 * Duplicate Fixer - Auto-fix duplicate entity errors
 * Based on DXF_REPAIR_EDITOR_IMPLEMENTATION_GUIDE.md Section 8.4
 */

import type {
  CADEntity,
  LineEntity,
  CircleEntity,
  ArcEntity,
  PolylineEntity,
  DuplicateError,
  Point2D,
} from '../types';
import { pointsEqual } from '../geometry/geometryUtils';

export interface DuplicateFixResult {
  success: boolean;
  removedEntityIds: string[];
}

/**
 * Fix a duplicate error by removing the duplicate entity
 */
export function fixDuplicate(
  error: DuplicateError,
  entities: Map<string, CADEntity>
): DuplicateFixResult {
  const { removeEntityId } = error;

  // Check if entity exists
  if (!entities.has(removeEntityId)) {
    return {
      success: false,
      removedEntityIds: [],
    };
  }

  return {
    success: true,
    removedEntityIds: [removeEntityId],
  };
}

/**
 * Find all duplicate entities in the collection
 */
export function findDuplicates(
  entities: Map<string, CADEntity>,
  tolerance: number = 0.001
): DuplicateError[] {
  const duplicates: DuplicateError[] = [];
  const entityArray = Array.from(entities.values());
  const processed = new Set<string>();

  for (let i = 0; i < entityArray.length; i++) {
    if (processed.has(entityArray[i].id)) continue;

    for (let j = i + 1; j < entityArray.length; j++) {
      if (processed.has(entityArray[j].id)) continue;

      if (entitiesAreDuplicates(entityArray[i], entityArray[j], tolerance)) {
        // Mark the second entity as duplicate (to be removed)
        duplicates.push({
          id: `dup-${entityArray[i].id}-${entityArray[j].id}`,
          type: 'duplicate',
          entityIds: [entityArray[i].id, entityArray[j].id],
          location: getEntityCenter(entityArray[i]),
          autoFixable: true,
          removeEntityId: entityArray[j].id,
        });
        processed.add(entityArray[j].id);
      }
    }
  }

  return duplicates;
}

/**
 * Check if two entities are duplicates
 */
export function entitiesAreDuplicates(
  e1: CADEntity,
  e2: CADEntity,
  tolerance: number = 0.001
): boolean {
  // Different types can't be duplicates
  if (e1.type !== e2.type) return false;

  switch (e1.type) {
    case 'LINE':
      return linesAreDuplicates(e1 as LineEntity, e2 as LineEntity, tolerance);
    case 'CIRCLE':
      return circlesAreDuplicates(e1 as CircleEntity, e2 as CircleEntity, tolerance);
    case 'ARC':
      return arcsAreDuplicates(e1 as ArcEntity, e2 as ArcEntity, tolerance);
    case 'POLYLINE':
      return polylinesAreDuplicates(e1 as PolylineEntity, e2 as PolylineEntity, tolerance);
    default:
      return false;
  }
}

/**
 * Check if two lines are duplicates (same or reversed direction)
 */
function linesAreDuplicates(l1: LineEntity, l2: LineEntity, tolerance: number): boolean {
  // Same direction
  const sameDir =
    pointsEqual(l1.start, l2.start, tolerance) && pointsEqual(l1.end, l2.end, tolerance);

  // Reversed direction
  const reversedDir =
    pointsEqual(l1.start, l2.end, tolerance) && pointsEqual(l1.end, l2.start, tolerance);

  return sameDir || reversedDir;
}

/**
 * Check if two circles are duplicates
 */
function circlesAreDuplicates(c1: CircleEntity, c2: CircleEntity, tolerance: number): boolean {
  return (
    pointsEqual(c1.center, c2.center, tolerance) && Math.abs(c1.radius - c2.radius) <= tolerance
  );
}

/**
 * Check if two arcs are duplicates
 */
function arcsAreDuplicates(a1: ArcEntity, a2: ArcEntity, tolerance: number): boolean {
  // Same center and radius
  if (!pointsEqual(a1.center, a2.center, tolerance)) return false;
  if (Math.abs(a1.radius - a2.radius) > tolerance) return false;

  // Check angles (need to handle wraparound)
  const angleTolerance = (tolerance / a1.radius) || 0.01; // Convert to radians

  const sameAngles =
    Math.abs(normalizeAngle(a1.startAngle) - normalizeAngle(a2.startAngle)) <= angleTolerance &&
    Math.abs(normalizeAngle(a1.endAngle) - normalizeAngle(a2.endAngle)) <= angleTolerance;

  // Also check reversed arc (swapped start/end)
  const reversedAngles =
    Math.abs(normalizeAngle(a1.startAngle) - normalizeAngle(a2.endAngle)) <= angleTolerance &&
    Math.abs(normalizeAngle(a1.endAngle) - normalizeAngle(a2.startAngle)) <= angleTolerance;

  return sameAngles || reversedAngles;
}

/**
 * Check if two polylines are duplicates
 */
function polylinesAreDuplicates(
  p1: PolylineEntity,
  p2: PolylineEntity,
  tolerance: number
): boolean {
  // Different vertex count
  if (p1.vertices.length !== p2.vertices.length) return false;

  // Different closed state
  if (p1.closed !== p2.closed) return false;

  const n = p1.vertices.length;
  if (n === 0) return true;

  // Check same order
  let sameOrder = true;
  for (let i = 0; i < n; i++) {
    if (!pointsEqual(p1.vertices[i], p2.vertices[i], tolerance)) {
      sameOrder = false;
      break;
    }
  }
  if (sameOrder) return true;

  // Check reversed order
  let reversedOrder = true;
  for (let i = 0; i < n; i++) {
    if (!pointsEqual(p1.vertices[i], p2.vertices[n - 1 - i], tolerance)) {
      reversedOrder = false;
      break;
    }
  }
  if (reversedOrder) return true;

  // For closed polylines, also check shifted start points
  if (p1.closed) {
    for (let shift = 1; shift < n; shift++) {
      let matches = true;
      for (let i = 0; i < n; i++) {
        if (!pointsEqual(p1.vertices[i], p2.vertices[(i + shift) % n], tolerance)) {
          matches = false;
          break;
        }
      }
      if (matches) return true;
    }
  }

  return false;
}

/**
 * Normalize angle to [0, 2*PI) range
 */
function normalizeAngle(angle: number): number {
  const twoPi = Math.PI * 2;
  let normalized = angle % twoPi;
  if (normalized < 0) normalized += twoPi;
  return normalized;
}

/**
 * Get entity center point (for error location)
 */
function getEntityCenter(entity: CADEntity): Point2D {
  switch (entity.type) {
    case 'LINE': {
      const line = entity as LineEntity;
      return {
        x: (line.start.x + line.end.x) / 2,
        y: (line.start.y + line.end.y) / 2,
      };
    }
    case 'CIRCLE':
    case 'ARC':
      return (entity as CircleEntity | ArcEntity).center;
    case 'POLYLINE': {
      const poly = entity as PolylineEntity;
      if (poly.vertices.length === 0) return { x: 0, y: 0 };
      let sumX = 0;
      let sumY = 0;
      for (const v of poly.vertices) {
        sumX += v.x;
        sumY += v.y;
      }
      return {
        x: sumX / poly.vertices.length,
        y: sumY / poly.vertices.length,
      };
    }
    default:
      return { x: 0, y: 0 };
  }
}

/**
 * Fix multiple duplicate errors at once
 */
export function fixAllDuplicates(
  errors: DuplicateError[],
  entities: Map<string, CADEntity>
): {
  fixedCount: number;
  results: DuplicateFixResult[];
} {
  const results: DuplicateFixResult[] = [];
  let fixedCount = 0;

  // Track already removed entities
  const removedIds = new Set<string>();

  for (const error of errors) {
    // Skip if entity was already removed
    if (removedIds.has(error.removeEntityId)) {
      results.push({
        success: false,
        removedEntityIds: [],
      });
      continue;
    }

    const result = fixDuplicate(error, entities);
    results.push(result);

    if (result.success) {
      fixedCount++;
      for (const id of result.removedEntityIds) {
        removedIds.add(id);
      }
    }
  }

  return { fixedCount, results };
}

/**
 * Remove all duplicates from entity map
 */
export function removeAllDuplicates(
  entities: Map<string, CADEntity>,
  tolerance: number = 0.001
): {
  removedCount: number;
  removedIds: string[];
} {
  const duplicateErrors = findDuplicates(entities, tolerance);
  const removedIds: string[] = [];

  for (const error of duplicateErrors) {
    removedIds.push(error.removeEntityId);
    entities.delete(error.removeEntityId);
  }

  return {
    removedCount: removedIds.length,
    removedIds,
  };
}

export default {
  fixDuplicate,
  fixAllDuplicates,
  findDuplicates,
  entitiesAreDuplicates,
  removeAllDuplicates,
};
