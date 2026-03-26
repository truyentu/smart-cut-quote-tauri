/**
 * Overlap Fixer - Auto-fix overlapping line errors
 * Based on DXF_REPAIR_EDITOR_IMPLEMENTATION_GUIDE.md Section 8.4
 */

import type {
  CADEntity,
  LineEntity,
  OverlapError,
} from '../types';
import { linesCollinear, linesOverlap } from '../geometry/geometryUtils';

export interface OverlapFixResult {
  success: boolean;
  fixType: 'merge' | 'trim' | 'remove';
  modifiedEntities: CADEntity[];
  addedEntities: CADEntity[];
  removedEntityIds: string[];
}

/**
 * Fix an overlap error by merging overlapping lines
 */
export function fixOverlap(
  error: OverlapError,
  entities: Map<string, CADEntity>
): OverlapFixResult {
  const [entityId1, entityId2] = error.entityIds;
  const entity1 = entities.get(entityId1);
  const entity2 = entities.get(entityId2);

  if (!entity1 || !entity2) {
    return {
      success: false,
      fixType: 'merge',
      modifiedEntities: [],
      addedEntities: [],
      removedEntityIds: [],
    };
  }

  // Only handle LINE type for now
  if (entity1.type !== 'LINE' || entity2.type !== 'LINE') {
    return {
      success: false,
      fixType: 'merge',
      modifiedEntities: [],
      addedEntities: [],
      removedEntityIds: [],
    };
  }

  const line1 = entity1 as LineEntity;
  const line2 = entity2 as LineEntity;

  // Use the pre-calculated merge result if available
  if (error.mergeResult) {
    return {
      success: true,
      fixType: 'merge',
      modifiedEntities: [{
        ...line1,
        start: error.mergeResult.start,
        end: error.mergeResult.end,
      }],
      addedEntities: [],
      removedEntityIds: [entityId2],
    };
  }

  // Calculate merged line manually
  const mergedLine = mergeCollinearLines(line1, line2);

  if (mergedLine) {
    return {
      success: true,
      fixType: 'merge',
      modifiedEntities: [mergedLine],
      addedEntities: [],
      removedEntityIds: [entityId2],
    };
  }

  return {
    success: false,
    fixType: 'merge',
    modifiedEntities: [],
    addedEntities: [],
    removedEntityIds: [],
  };
}

/**
 * Merge two collinear overlapping lines into one
 */
function mergeCollinearLines(line1: LineEntity, line2: LineEntity): LineEntity | null {
  // Verify lines are collinear
  if (!linesCollinear(line1.start, line1.end, line2.start, line2.end)) {
    return null;
  }

  // Get all points
  const points = [line1.start, line1.end, line2.start, line2.end];

  // Find the direction of the line (use line1)
  const dx = line1.end.x - line1.start.x;
  const dy = line1.end.y - line1.start.y;

  // Project all points onto the line direction
  const projections = points.map((p, index) => ({
    point: p,
    t: dx !== 0 || dy !== 0
      ? ((p.x - line1.start.x) * dx + (p.y - line1.start.y) * dy) / (dx * dx + dy * dy)
      : 0,
    index,
  }));

  // Sort by projection value
  projections.sort((a, b) => a.t - b.t);

  // The merged line is from the first to the last point
  const mergedLine: LineEntity = {
    ...line1,
    start: projections[0].point,
    end: projections[projections.length - 1].point,
  };

  return mergedLine;
}

/**
 * Find and fix all overlapping lines between two entities
 */
export function findAndMergeOverlaps(
  entities: Map<string, CADEntity>,
  tolerance: number = 0.01
): OverlapFixResult[] {
  const results: OverlapFixResult[] = [];
  const lines: LineEntity[] = [];

  // Collect all lines
  for (const entity of entities.values()) {
    if (entity.type === 'LINE') {
      lines.push(entity as LineEntity);
    }
  }

  // Check all pairs
  const processed = new Set<string>();

  for (let i = 0; i < lines.length; i++) {
    for (let j = i + 1; j < lines.length; j++) {
      const key = `${lines[i].id}-${lines[j].id}`;
      if (processed.has(key)) continue;

      if (linesOverlap(lines[i].start, lines[i].end, lines[j].start, lines[j].end, tolerance)) {
        const merged = mergeCollinearLines(lines[i], lines[j]);

        if (merged) {
          results.push({
            success: true,
            fixType: 'merge',
            modifiedEntities: [merged],
            addedEntities: [],
            removedEntityIds: [lines[j].id],
          });
          processed.add(key);
        }
      }
    }
  }

  return results;
}

/**
 * Fix multiple overlap errors at once
 */
export function fixAllOverlaps(
  errors: OverlapError[],
  entities: Map<string, CADEntity>
): {
  fixedCount: number;
  results: OverlapFixResult[];
} {
  const results: OverlapFixResult[] = [];
  let fixedCount = 0;

  // Create working copy
  const workingEntities = new Map(entities);

  // Track already removed entities to avoid double-processing
  const removedIds = new Set<string>();

  for (const error of errors) {
    // Skip if any involved entity was already removed
    const involvedIds = error.entityIds;
    if (involvedIds.some((id) => removedIds.has(id))) {
      results.push({
        success: false,
        fixType: 'merge',
        modifiedEntities: [],
        addedEntities: [],
        removedEntityIds: [],
      });
      continue;
    }

    const result = fixOverlap(error, workingEntities);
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
        removedIds.add(id);
      }
    }
  }

  return { fixedCount, results };
}

export default {
  fixOverlap,
  fixAllOverlaps,
  findAndMergeOverlaps,
};
