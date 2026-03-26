/**
 * Overlap and Duplicate Detector
 * Detects overlapping collinear line segments and duplicate entities
 * Based on DXF_REPAIR_EDITOR_IMPLEMENTATION_GUIDE.md Section 7.5
 */

import RBush from 'rbush';
import { v4 as uuidv4 } from 'uuid';
import type { CADEntity, OverlapError, DuplicateError, LineEntity, BoundingBox, Point2D } from '../types';
import { distance, getEntityBounds } from './geometryUtils';

interface BBoxEntry {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  index: number;
  entityId: string;
}

/**
 * Detect overlapping collinear line segments
 */
export function detectOverlaps(entities: CADEntity[], tolerance: number): OverlapError[] {
  const overlaps: OverlapError[] = [];
  const lines = entities.filter((e) => e.type === 'LINE') as LineEntity[];

  if (lines.length < 2) return overlaps;

  // Build spatial index
  const tree = new RBush<BBoxEntry>();
  const entries: BBoxEntry[] = lines.map((line, index) => {
    const bounds = getEntityBounds(line);
    return {
      ...bounds,
      index,
      entityId: line.id,
    };
  });
  tree.load(entries);

  // Check pairs
  const processedPairs = new Set<string>();

  lines.forEach((line1, i) => {
    const searchBounds = expandBBox(getEntityBounds(line1), tolerance);
    const candidates = tree.search(searchBounds);

    for (const item of candidates) {
      if (item.index <= i) continue; // Avoid duplicate pairs

      const line2 = lines[item.index];
      const pairId = [line1.id, line2.id].sort().join('-');

      if (processedPairs.has(pairId)) continue;
      processedPairs.add(pairId);

      // Check collinearity
      if (areCollinear(line1, line2, tolerance)) {
        // Check overlap
        if (segmentsOverlap(line1, line2)) {
          const merged = mergeCollinearSegments(line1, line2);
          const overlapLength = calculateOverlapLength(line1, line2);

          overlaps.push({
            id: uuidv4(),
            type: 'overlap',
            location: {
              x: (line1.start.x + line1.end.x + line2.start.x + line2.end.x) / 4,
              y: (line1.start.y + line1.end.y + line2.start.y + line2.end.y) / 4,
            },
            autoFixable: true,
            entityIds: [line1.id, line2.id],
            overlapLength,
            mergeResult: merged,
          });
        }
      }
    }
  });

  return overlaps;
}

/**
 * Detect duplicate entities (exact or near-exact match)
 */
export function detectDuplicates(entities: CADEntity[], tolerance: number): DuplicateError[] {
  const duplicates: DuplicateError[] = [];
  const lines = entities.filter((e) => e.type === 'LINE') as LineEntity[];

  if (lines.length < 2) return duplicates;

  const processedPairs = new Set<string>();

  for (let i = 0; i < lines.length; i++) {
    for (let j = i + 1; j < lines.length; j++) {
      const line1 = lines[i];
      const line2 = lines[j];

      const pairId = [line1.id, line2.id].sort().join('-');
      if (processedPairs.has(pairId)) continue;
      processedPairs.add(pairId);

      // Check if endpoints match (either direction)
      const match1 =
        distance(line1.start, line2.start) < tolerance && distance(line1.end, line2.end) < tolerance;

      const match2 =
        distance(line1.start, line2.end) < tolerance && distance(line1.end, line2.start) < tolerance;

      if (match1 || match2) {
        duplicates.push({
          id: uuidv4(),
          type: 'duplicate',
          location: {
            x: (line1.start.x + line1.end.x) / 2,
            y: (line1.start.y + line1.end.y) / 2,
          },
          autoFixable: true,
          entityIds: [line1.id, line2.id],
          removeEntityId: line2.id, // Keep the first, remove the second
        });
      }
    }
  }

  return duplicates;
}

/**
 * Check if two lines are collinear
 */
function areCollinear(line1: LineEntity, line2: LineEntity, tolerance: number): boolean {
  const v1 = { x: line1.end.x - line1.start.x, y: line1.end.y - line1.start.y };

  // Cross product of v1 with vector from line1.start to line2.start/end
  const cross1 =
    v1.x * (line2.start.y - line1.start.y) - v1.y * (line2.start.x - line1.start.x);
  const cross2 =
    v1.x * (line2.end.y - line1.start.y) - v1.y * (line2.end.x - line1.start.x);

  const len = Math.sqrt(v1.x * v1.x + v1.y * v1.y);
  if (len === 0) return false;

  return Math.abs(cross1) / len < tolerance && Math.abs(cross2) / len < tolerance;
}

/**
 * Check if two collinear segments overlap
 */
function segmentsOverlap(line1: LineEntity, line2: LineEntity): boolean {
  const dx = line1.end.x - line1.start.x;
  const dy = line1.end.y - line1.start.y;
  const len = Math.sqrt(dx * dx + dy * dy);

  if (len === 0) return false;

  // Project onto line direction
  const project = (p: Point2D) =>
    ((p.x - line1.start.x) * dx + (p.y - line1.start.y) * dy) / len;

  const [t1a, t1b] = [0, len].sort((a, b) => a - b);
  const [t2a, t2b] = [project(line2.start), project(line2.end)].sort((a, b) => a - b);

  return t1b > t2a && t2b > t1a;
}

/**
 * Calculate overlap length between two collinear segments
 */
function calculateOverlapLength(line1: LineEntity, line2: LineEntity): number {
  const dx = line1.end.x - line1.start.x;
  const dy = line1.end.y - line1.start.y;
  const len = Math.sqrt(dx * dx + dy * dy);

  if (len === 0) return 0;

  const project = (p: Point2D) =>
    ((p.x - line1.start.x) * dx + (p.y - line1.start.y) * dy) / len;

  const [t1a, t1b] = [0, len].sort((a, b) => a - b);
  const [t2a, t2b] = [project(line2.start), project(line2.end)].sort((a, b) => a - b);

  const overlapStart = Math.max(t1a, t2a);
  const overlapEnd = Math.min(t1b, t2b);

  return Math.max(0, overlapEnd - overlapStart);
}

/**
 * Merge two collinear overlapping segments
 */
function mergeCollinearSegments(line1: LineEntity, line2: LineEntity): LineEntity {
  const dx = line1.end.x - line1.start.x;
  const dy = line1.end.y - line1.start.y;
  const len = Math.sqrt(dx * dx + dy * dy);

  if (len === 0) return line1;

  const project = (p: Point2D) =>
    ((p.x - line1.start.x) * dx + (p.y - line1.start.y) * dy) / len;

  const points = [
    { t: 0, p: line1.start },
    { t: len, p: line1.end },
    { t: project(line2.start), p: line2.start },
    { t: project(line2.end), p: line2.end },
  ];

  points.sort((a, b) => a.t - b.t);

  return {
    ...line1,
    start: points[0].p,
    end: points[points.length - 1].p,
  };
}

function expandBBox(bbox: BoundingBox, margin: number): BoundingBox {
  return {
    minX: bbox.minX - margin,
    minY: bbox.minY - margin,
    maxX: bbox.maxX + margin,
    maxY: bbox.maxY + margin,
  };
}

export default { detectOverlaps, detectDuplicates };
