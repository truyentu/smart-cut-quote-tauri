/**
 * Gap Fixer - Auto-fix gap errors
 * Based on DXF_REPAIR_EDITOR_IMPLEMENTATION_GUIDE.md Section 8.4
 */

import { v4 as uuidv4 } from 'uuid';
import type {
  CADEntity,
  LineEntity,
  GapError,
  Point2D,
} from '../types';
import { distance } from '../geometry/geometryUtils';

export interface GapFixResult {
  success: boolean;
  fixType: 'extend' | 'add-line' | 'merge';
  modifiedEntities: CADEntity[];
  addedEntities: CADEntity[];
  removedEntityIds: string[];
}

/**
 * Fix a gap error by extending lines or adding connecting line
 */
export function fixGap(
  error: GapError,
  entities: Map<string, CADEntity>,
  options: {
    maxExtendDistance: number;
    preferExtend: boolean;
  } = { maxExtendDistance: 5, preferExtend: true }
): GapFixResult {
  const { endpoint1, endpoint2 } = error;

  // Can't fix if we don't have both endpoints
  if (!endpoint2) {
    return {
      success: false,
      fixType: 'extend',
      modifiedEntities: [],
      addedEntities: [],
      removedEntityIds: [],
    };
  }

  const entity1 = entities.get(endpoint1.entityId);
  const entity2 = entities.get(endpoint2.entityId);

  if (!entity1 || !entity2) {
    return {
      success: false,
      fixType: 'extend',
      modifiedEntities: [],
      addedEntities: [],
      removedEntityIds: [],
    };
  }

  const gapDistance = distance(endpoint1.point, endpoint2.point);

  // Strategy 1: Try to extend lines if both are LINE type and gap is small
  if (
    options.preferExtend &&
    entity1.type === 'LINE' &&
    entity2.type === 'LINE' &&
    gapDistance <= options.maxExtendDistance
  ) {
    const result = tryExtendLines(
      entity1 as LineEntity,
      endpoint1,
      entity2 as LineEntity,
      endpoint2
    );
    if (result) return result;
  }

  // Strategy 2: Add a connecting line
  return addConnectingLine(endpoint1.point, endpoint2.point);
}

/**
 * Try to extend lines to meet at their intersection or midpoint
 */
function tryExtendLines(
  line1: LineEntity,
  ep1: { point: Point2D; isStart: boolean },
  line2: LineEntity,
  ep2: { point: Point2D; isStart: boolean }
): GapFixResult | null {
  // Calculate intersection point of the two lines (extended infinitely)
  const intersection = lineIntersection(
    line1.start,
    line1.end,
    line2.start,
    line2.end
  );

  if (intersection) {
    // Extend both lines to meet at intersection
    const modifiedLine1: LineEntity = {
      ...line1,
      ...(ep1.isStart ? { start: intersection } : { end: intersection }),
    };

    const modifiedLine2: LineEntity = {
      ...line2,
      ...(ep2.isStart ? { start: intersection } : { end: intersection }),
    };

    return {
      success: true,
      fixType: 'extend',
      modifiedEntities: [modifiedLine1, modifiedLine2],
      addedEntities: [],
      removedEntityIds: [],
    };
  }

  // Lines are parallel - extend both to midpoint
  const midPoint = {
    x: (ep1.point.x + ep2.point.x) / 2,
    y: (ep1.point.y + ep2.point.y) / 2,
  };

  const modifiedLine1: LineEntity = {
    ...line1,
    ...(ep1.isStart ? { start: midPoint } : { end: midPoint }),
  };

  const modifiedLine2: LineEntity = {
    ...line2,
    ...(ep2.isStart ? { start: midPoint } : { end: midPoint }),
  };

  return {
    success: true,
    fixType: 'extend',
    modifiedEntities: [modifiedLine1, modifiedLine2],
    addedEntities: [],
    removedEntityIds: [],
  };
}

/**
 * Add a connecting line between two points
 */
function addConnectingLine(p1: Point2D, p2: Point2D): GapFixResult {
  const newLine: LineEntity = {
    id: uuidv4(),
    type: 'LINE',
    start: { ...p1 },
    end: { ...p2 },
    layer: '0',
    color: '#FFFFFF',
    visible: true,
    locked: false,
  };

  return {
    success: true,
    fixType: 'add-line',
    modifiedEntities: [],
    addedEntities: [newLine],
    removedEntityIds: [],
  };
}

/**
 * Calculate intersection point of two infinite lines
 */
function lineIntersection(
  p1: Point2D,
  p2: Point2D,
  p3: Point2D,
  p4: Point2D
): Point2D | null {
  const d = (p1.x - p2.x) * (p3.y - p4.y) - (p1.y - p2.y) * (p3.x - p4.x);

  // Lines are parallel
  if (Math.abs(d) < 1e-10) return null;

  const t = ((p1.x - p3.x) * (p3.y - p4.y) - (p1.y - p3.y) * (p3.x - p4.x)) / d;

  return {
    x: p1.x + t * (p2.x - p1.x),
    y: p1.y + t * (p2.y - p1.y),
  };
}

/**
 * Fix multiple gap errors at once
 */
export function fixAllGaps(
  errors: GapError[],
  entities: Map<string, CADEntity>,
  options?: {
    maxExtendDistance: number;
    preferExtend: boolean;
  }
): {
  fixedCount: number;
  results: GapFixResult[];
} {
  const results: GapFixResult[] = [];
  let fixedCount = 0;

  // Create a working copy of entities
  const workingEntities = new Map(entities);

  for (const error of errors) {
    const result = fixGap(error, workingEntities, options);
    results.push(result);

    if (result.success) {
      fixedCount++;

      // Update working entities for subsequent fixes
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
  fixGap,
  fixAllGaps,
};
