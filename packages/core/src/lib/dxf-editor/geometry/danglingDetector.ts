/**
 * Dangling Line Detector
 * Detects lines connected at one end only
 * Based on DXF_REPAIR_EDITOR_IMPLEMENTATION_GUIDE.md Section 7.4
 */

import { v4 as uuidv4 } from 'uuid';
import type { CADEntity, DanglingError, Point2D, LineEntity } from '../types';
import { getEntityEndpoints } from './geometryUtils';

/**
 * Detect dangling lines (connected at one end only)
 */
export function detectDanglingLines(entities: CADEntity[], tolerance: number): DanglingError[] {
  const danglers: DanglingError[] = [];

  // Build connection map
  const connections = buildConnectionMap(entities, tolerance);

  for (const entity of entities) {
    if (entity.type !== 'LINE') continue;

    const line = entity as LineEntity;
    const startKey = snapKey(line.start, tolerance);
    const endKey = snapKey(line.end, tolerance);

    const startDegree = connections.get(startKey)?.length ?? 0;
    const endDegree = connections.get(endKey)?.length ?? 0;

    // Dangling: one end connected (degree > 1), other end free (degree = 1)
    if ((startDegree === 1 && endDegree > 1) || (endDegree === 1 && startDegree > 1)) {
      const freeEnd = startDegree === 1 ? line.start : line.end;
      const isFreeEndStart = startDegree === 1;

      danglers.push({
        id: uuidv4(),
        type: 'dangling',
        location: freeEnd,
        autoFixable: true, // Can always delete
        entityIds: [entity.id],
        endpoint: {
          entityId: entity.id,
          point: freeEnd,
          isStart: isFreeEndStart,
        },
      });
    }
  }

  return danglers;
}

/**
 * Build map of endpoint connections
 */
function buildConnectionMap(entities: CADEntity[], tolerance: number): Map<string, string[]> {
  const connections = new Map<string, string[]>();

  for (const entity of entities) {
    const endpoints = getEntityEndpoints(entity);

    for (const pt of endpoints) {
      const key = snapKey(pt, tolerance);
      if (!connections.has(key)) {
        connections.set(key, []);
      }
      connections.get(key)!.push(entity.id);
    }
  }

  return connections;
}

function snapKey(p: Point2D, tolerance: number): string {
  return `${Math.round(p.x / tolerance)},${Math.round(p.y / tolerance)}`;
}

export default detectDanglingLines;
