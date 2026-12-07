/**
 * DXF Validation Service
 * Detect issues in DXF entities (open contours, duplicates, zero-length, etc.)
 *
 * Phase 1.2: Updated to use adaptive tolerance to avoid false positives
 */

import type { DxfEntity, ValidationIssue } from '../types/dxfHealing';
import {
  isAnnotationLineType,
  isNonCuttingSheetMetalLayer,
} from '../lib/dxf-converter/lineClassifier';

/**
 * Bounding box interface for calculating adaptive tolerance
 */
interface BoundingBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/**
 * Calculate bounding box from entities
 */
function calculateEntitiesBounds(entities: DxfEntity[]): BoundingBox {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const entity of entities) {
    for (const v of entity.vertices) {
      if (v.x < minX) minX = v.x;
      if (v.y < minY) minY = v.y;
      if (v.x > maxX) maxX = v.x;
      if (v.y > maxY) maxY = v.y;
    }
  }

  // Handle empty case
  if (minX === Infinity) {
    return { minX: 0, minY: 0, maxX: 100, maxY: 100 };
  }

  return { minX, minY, maxX, maxY };
}

/**
 * Calculate adaptive tolerance based on model size
 * - Small models (< 10mm): use minimum tolerance 0.001mm
 * - Medium models (10-1000mm): use 0.01% of model size
 * - Large models (> 1000mm): cap at 0.1mm
 */
function calculateAdaptiveTolerance(bbox: BoundingBox): number {
  const width = bbox.maxX - bbox.minX;
  const height = bbox.maxY - bbox.minY;
  const modelSize = Math.max(width, height);

  const minTolerance = 0.001;
  const maxTolerance = 0.1;
  const relativeTolerance = modelSize * 0.0001; // 0.01% of model size

  return Math.max(minTolerance, Math.min(maxTolerance, relativeTolerance));
}

/**
 * Calculate polyline perimeter (sum of segment lengths)
 */
function calculatePolylinePerimeter(vertices: { x: number; y: number }[]): number {
  if (vertices.length < 2) return 0;

  let perimeter = 0;
  for (let i = 1; i < vertices.length; i++) {
    const dx = vertices[i].x - vertices[i - 1].x;
    const dy = vertices[i].y - vertices[i - 1].y;
    perimeter += Math.sqrt(dx * dx + dy * dy);
  }

  return perimeter;
}

/**
 * Validate all entities and return list of issues
 * @param entities - Array of DXF entities to validate
 * @param modelBbox - Optional bounding box for adaptive tolerance calculation
 * @returns Array of validation issues found
 */
export function validateEntities(
  entities: DxfEntity[],
  modelBbox?: BoundingBox
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];

  // Calculate bounds if not provided
  const bbox = modelBbox || calculateEntitiesBounds(entities);

  // 1. Check for open contours (with adaptive tolerance)
  issues.push(...checkOpenContours(entities, bbox));

  // 2. Check for duplicate entities
  issues.push(...checkDuplicateEntities(entities));

  // 3. Check for zero-length entities
  issues.push(...checkZeroLengthEntities(entities));

  // 4. Check for self-intersecting polylines
  issues.push(...checkSelfIntersectingPolylines(entities));

  // 5. Check for disconnected contours (entities that can't form closed shape)
  issues.push(...checkContourConnectivity(entities, bbox));

  return issues;
}

/**
 * Check for open contours (polylines that should be closed but aren't)
 *
 * Uses multi-check approach to avoid false positives:
 * 1. Check DXF closed flag (metadata.closed)
 * 2. Check absolute gap > adaptive tolerance
 * 3. Check relative gap > 0.1% of perimeter
 *
 * Only flags as open if BOTH absolute and relative checks fail
 */
function checkOpenContours(entities: DxfEntity[], modelBbox: BoundingBox): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const tolerance = calculateAdaptiveTolerance(modelBbox);

  for (const entity of entities) {
    // Only check polylines (not lines, arcs, circles)
    if (entity.type !== 'POLYLINE' && entity.type !== 'LWPOLYLINE') {
      continue;
    }

    // Skip annotation/internal/bend/mark lines (CENTER, HIDDEN, BEND_UP, etc.) — they are intentionally open
    if (
      isAnnotationLineType(entity.metadata?.lineType) ||
      isNonCuttingSheetMetalLayer(entity.layer)
    ) {
      continue;
    }

    // Check 1: Trust DXF closed flag if present and true
    if (entity.metadata.closed === true) {
      continue;
    }

    // Need at least 2 vertices
    if (entity.vertices.length < 2) {
      continue;
    }

    // Calculate gap between first and last vertex
    const first = entity.vertices[0];
    const last = entity.vertices[entity.vertices.length - 1];

    const gap = Math.sqrt(
      Math.pow(last.x - first.x, 2) +
      Math.pow(last.y - first.y, 2)
    );

    // Check 2: Absolute gap within tolerance
    if (gap <= tolerance) {
      continue;
    }

    // Check 3: Calculate relative gap (gap / perimeter)
    const perimeter = calculatePolylinePerimeter(entity.vertices);
    const relativeGap = perimeter > 0 ? gap / perimeter : 0;

    // Only flag as open if relative gap > 0.1% of perimeter
    // This catches cases where gap is technically > tolerance but trivial compared to shape size
    if (relativeGap <= 0.001) {
      continue;
    }

    // Both checks failed - this is a genuine open contour
    const severity = relativeGap > 0.01 ? 'ERROR' : 'WARNING';

    issues.push({
      type: 'OPEN_CONTOUR',
      entityIds: [entity.id],
      severity,
      message: `Open contour: ${gap.toFixed(3)}mm gap (${(relativeGap * 100).toFixed(2)}% of perimeter)`,
      autoFixable: gap <= tolerance * 10, // Can auto-fix if gap is within 10x tolerance
    });
  }

  return issues;
}

/**
 * Check for duplicate entities (same geometry)
 */
function checkDuplicateEntities(entities: DxfEntity[]): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const checked = new Set<string>();

  for (let i = 0; i < entities.length; i++) {
    for (let j = i + 1; j < entities.length; j++) {
      const pairKey = `${entities[i].id}-${entities[j].id}`;

      // Skip if already checked this pair
      if (checked.has(pairKey)) {
        continue;
      }

      checked.add(pairKey);

      if (areEntitiesDuplicate(entities[i], entities[j])) {
        issues.push({
          type: 'DUPLICATE_LINE',
          entityIds: [entities[i].id, entities[j].id],
          severity: 'WARNING',
          message: 'Duplicate geometry detected',
          autoFixable: true,
        });
      }
    }
  }

  return issues;
}

/**
 * Check for zero-length entities
 */
function checkZeroLengthEntities(entities: DxfEntity[]): ValidationIssue[] {
  const issues: ValidationIssue[] = [];

  for (const entity of entities) {
    if (entity.metadata.length < 0.001) { // Less than 1 micron
      issues.push({
        type: 'ZERO_LENGTH',
        entityIds: [entity.id],
        severity: 'WARNING',
        message: `Zero-length entity (${entity.metadata.length.toFixed(6)}mm)`,
        autoFixable: true, // Can auto-delete
      });
    }
  }

  return issues;
}

/**
 * Check for self-intersecting polylines
 */
function checkSelfIntersectingPolylines(entities: DxfEntity[]): ValidationIssue[] {
  const issues: ValidationIssue[] = [];

  for (const entity of entities) {
    // Only check polylines with at least 4 vertices
    if (entity.type !== 'POLYLINE' || entity.vertices.length < 4) {
      continue;
    }

    if (hasSelfIntersection(entity.vertices)) {
      issues.push({
        type: 'SELF_INTERSECTING',
        entityIds: [entity.id],
        severity: 'WARNING',
        message: 'Self-intersecting polyline',
        autoFixable: false, // Requires manual fix
      });
    }
  }

  return issues;
}

/**
 * Check if two entities are duplicates
 */
function areEntitiesDuplicate(a: DxfEntity, b: DxfEntity): boolean {
  // Must be same type
  if (a.type !== b.type) {
    return false;
  }

  // Must have same number of vertices
  if (a.vertices.length !== b.vertices.length) {
    return false;
  }

  const tolerance = 0.001; // 1 micron tolerance

  // For lines, check both directions
  if (a.type === 'LINE' && a.vertices.length === 2 && b.vertices.length === 2) {
    const a1 = a.vertices[0];
    const a2 = a.vertices[1];
    const b1 = b.vertices[0];
    const b2 = b.vertices[1];

    // Same direction
    const sameDir =
      Math.abs(a1.x - b1.x) < tolerance &&
      Math.abs(a1.y - b1.y) < tolerance &&
      Math.abs(a2.x - b2.x) < tolerance &&
      Math.abs(a2.y - b2.y) < tolerance;

    // Reversed direction
    const revDir =
      Math.abs(a1.x - b2.x) < tolerance &&
      Math.abs(a1.y - b2.y) < tolerance &&
      Math.abs(a2.x - b1.x) < tolerance &&
      Math.abs(a2.y - b1.y) < tolerance;

    return sameDir || revDir;
  }

  // For polylines, check if all vertices match
  if (a.type === 'POLYLINE') {
    // Check forward direction
    let forwardMatch = true;
    for (let i = 0; i < a.vertices.length; i++) {
      const va = a.vertices[i];
      const vb = b.vertices[i];

      if (Math.abs(va.x - vb.x) >= tolerance || Math.abs(va.y - vb.y) >= tolerance) {
        forwardMatch = false;
        break;
      }
    }

    if (forwardMatch) {
      return true;
    }

    // Check reversed direction
    let reverseMatch = true;
    for (let i = 0; i < a.vertices.length; i++) {
      const va = a.vertices[i];
      const vb = b.vertices[b.vertices.length - 1 - i];

      if (Math.abs(va.x - vb.x) >= tolerance || Math.abs(va.y - vb.y) >= tolerance) {
        reverseMatch = false;
        break;
      }
    }

    return reverseMatch;
  }

  return false;
}

/**
 * Check if polyline has self-intersections
 * Uses line segment intersection algorithm
 */
function hasSelfIntersection(vertices: { x: number; y: number }[]): boolean {
  if (vertices.length < 4) {
    return false; // Need at least 4 vertices for self-intersection
  }

  // Check each line segment against all other non-adjacent segments
  for (let i = 0; i < vertices.length - 1; i++) {
    const seg1Start = vertices[i];
    const seg1End = vertices[i + 1];

    // Start from i+2 to skip adjacent segments
    for (let j = i + 2; j < vertices.length - 1; j++) {
      // Skip if checking last segment against first (they can touch at endpoints)
      if (i === 0 && j === vertices.length - 2) {
        continue;
      }

      const seg2Start = vertices[j];
      const seg2End = vertices[j + 1];

      if (segmentsIntersect(seg1Start, seg1End, seg2Start, seg2End)) {
        return true;
      }
    }
  }

  return false;
}

/**
 * Check if two line segments intersect
 * @returns true if segments intersect (not including endpoints)
 */
function segmentsIntersect(
  p1: { x: number; y: number },
  p2: { x: number; y: number },
  p3: { x: number; y: number },
  p4: { x: number; y: number }
): boolean {
  // Calculate direction vectors
  const d1x = p2.x - p1.x;
  const d1y = p2.y - p1.y;
  const d2x = p4.x - p3.x;
  const d2y = p4.y - p3.y;

  // Calculate cross product
  const cross = d1x * d2y - d1y * d2x;

  // Parallel lines (no intersection)
  if (Math.abs(cross) < 1e-10) {
    return false;
  }

  // Calculate intersection parameters
  const t1 = ((p3.x - p1.x) * d2y - (p3.y - p1.y) * d2x) / cross;
  const t2 = ((p3.x - p1.x) * d1y - (p3.y - p1.y) * d1x) / cross;

  // Check if intersection occurs within both segments
  // Exclude endpoints (t == 0 or t == 1)
  const epsilon = 1e-6;
  return (
    t1 > epsilon &&
    t1 < 1 - epsilon &&
    t2 > epsilon &&
    t2 < 1 - epsilon
  );
}

/**
 * Get summary of validation issues
 */
export function getValidationSummary(issues: ValidationIssue[]): {
  total: number;
  errors: number;
  warnings: number;
  autoFixable: number;
} {
  return {
    total: issues.length,
    errors: issues.filter(i => i.severity === 'ERROR').length,
    warnings: issues.filter(i => i.severity === 'WARNING').length,
    autoFixable: issues.filter(i => i.autoFixable).length,
  };
}

/**
 * Filter issues by type
 */
export function filterIssuesByType(
  issues: ValidationIssue[],
  type: ValidationIssue['type']
): ValidationIssue[] {
  return issues.filter(i => i.type === type);
}

/**
 * Filter issues by severity
 */
export function filterIssuesBySeverity(
  issues: ValidationIssue[],
  severity: ValidationIssue['severity']
): ValidationIssue[] {
  return issues.filter(i => i.severity === severity);
}

/**
 * Get all entity IDs that have issues
 */
export function getProblematicEntityIds(issues: ValidationIssue[]): string[] {
  const entityIds = new Set<string>();

  for (const issue of issues) {
    for (const id of issue.entityIds) {
      entityIds.add(id);
    }
  }

  return Array.from(entityIds);
}

/**
 * Get start and end points of an entity
 */
function getEntityEndpoints(entity: DxfEntity): { start: { x: number; y: number }; end: { x: number; y: number } } | null {
  if (entity.vertices.length < 2) {
    return null;
  }

  // For circles, they are closed - no endpoints
  if (entity.type === 'CIRCLE') {
    return null;
  }

  const first = entity.vertices[0];
  const last = entity.vertices[entity.vertices.length - 1];

  return {
    start: { x: first.x, y: first.y },
    end: { x: last.x, y: last.y },
  };
}

/**
 * Calculate distance between two points
 */
function pointDistance(p1: { x: number; y: number }, p2: { x: number; y: number }): number {
  return Math.sqrt(Math.pow(p2.x - p1.x, 2) + Math.pow(p2.y - p1.y, 2));
}

/**
 * Check if entities can form closed contours
 * This detects the case where multiple LINE/ARC entities cannot connect to form a closed shape
 *
 * Algorithm:
 * 1. Build a graph of entity connections (endpoints within tolerance)
 * 2. Try to form closed chains from the graph
 * 3. If any chain cannot close, report DISCONNECTED_CONTOUR error
 */
function checkContourConnectivity(entities: DxfEntity[], modelBbox: BoundingBox): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const tolerance = Math.max(calculateAdaptiveTolerance(modelBbox), 1.0); // Use at least 1mm for connection check

  // Filter out closed entities (circles, closed polylines) - they don't need connectivity check
  // Also filter out zero/near-zero length entities (degenerate point-like LINEs) - they are CAD artifacts
  // Also filter out annotation/internal lines (CENTER, HIDDEN, etc.) - they are intentionally open
  const openEntities = entities.filter(e => {
    if (e.type === 'CIRCLE') return false;
    if (e.metadata.closed) return false;
    // Skip degenerate entities (zero-length lines, point-like entities)
    if (e.metadata.length < 0.01) return false;
    // Skip annotation and sheet-metal bend/mark lines
    if (
      isAnnotationLineType(e.metadata?.lineType) ||
      isNonCuttingSheetMetalLayer(e.layer)
    ) {
      return false;
    }
    return true;
  });

  if (openEntities.length === 0) {
    return issues; // All entities are closed, no connectivity issue
  }

  // Build endpoint list with entity references
  interface Endpoint {
    point: { x: number; y: number };
    entityId: string;
    entityIndex: number;
    isStart: boolean;
  }

  const endpoints: Endpoint[] = [];

  openEntities.forEach((entity, index) => {
    const ep = getEntityEndpoints(entity);
    if (ep) {
      endpoints.push({
        point: ep.start,
        entityId: entity.id,
        entityIndex: index,
        isStart: true,
      });
      endpoints.push({
        point: ep.end,
        entityId: entity.id,
        entityIndex: index,
        isStart: false,
      });
    }
  });

  // Find unconnected endpoints (endpoints that don't have a matching endpoint within tolerance)
  const unconnectedEndpoints: Endpoint[] = [];

  for (const ep of endpoints) {
    let hasMatch = false;

    for (const other of endpoints) {
      // Skip same entity
      if (ep.entityIndex === other.entityIndex) continue;

      // Check if endpoints match
      const dist = pointDistance(ep.point, other.point);
      if (dist < tolerance) {
        hasMatch = true;
        break;
      }
    }

    if (!hasMatch) {
      unconnectedEndpoints.push(ep);
    }
  }

  // If there are unconnected endpoints, report as DISCONNECTED_CONTOUR
  if (unconnectedEndpoints.length > 0) {
    // Group unconnected endpoints by entity to get affected entity IDs
    const affectedEntityIds = [...new Set(unconnectedEndpoints.map(ep => ep.entityId))];

    // Find the largest gap for reporting
    let maxGap = 0;
    let gapStart: { x: number; y: number } = { x: 0, y: 0 };
    let gapEnd: { x: number; y: number } = { x: 0, y: 0 };

    // Find the minimum distance between unconnected endpoints (this is the "gap" that needs to be closed)
    for (let i = 0; i < unconnectedEndpoints.length; i++) {
      for (let j = i + 1; j < unconnectedEndpoints.length; j++) {
        // Skip endpoints from same entity
        if (unconnectedEndpoints[i].entityIndex === unconnectedEndpoints[j].entityIndex) continue;

        const dist = pointDistance(unconnectedEndpoints[i].point, unconnectedEndpoints[j].point);
        if (dist > maxGap) {
          maxGap = dist;
          gapStart = unconnectedEndpoints[i].point;
          gapEnd = unconnectedEndpoints[j].point;
        }
      }
    }

    // If we found only one unconnected endpoint, find closest entity endpoint for gap
    if (unconnectedEndpoints.length === 1) {
      gapStart = unconnectedEndpoints[0].point;
      let minDist = Infinity;

      for (const ep of endpoints) {
        if (ep.entityIndex === unconnectedEndpoints[0].entityIndex) continue;
        const dist = pointDistance(gapStart, ep.point);
        if (dist < minDist) {
          minDist = dist;
          gapEnd = ep.point;
          maxGap = dist;
        }
      }
    }

    issues.push({
      type: 'DISCONNECTED_CONTOUR',
      entityIds: affectedEntityIds,
      severity: 'ERROR',
      message: `Cannot form closed contour: ${unconnectedEndpoints.length} unconnected endpoint(s), gap ${maxGap.toFixed(2)}mm`,
      autoFixable: false,
      gapLocation: {
        start: gapStart,
        end: gapEnd,
        distance: maxGap,
      },
    });
  }

  return issues;
}
