/**
 * Gap Detector
 * Detects gaps (open contours) in CAD entities
 * Based on DXF_REPAIR_EDITOR_IMPLEMENTATION_GUIDE.md Section 7.3
 *
 * Phase 1.3: Updated to use adaptive tolerance and avoid false positives
 */

import RBush from 'rbush';
import { v4 as uuidv4 } from 'uuid';
import type { CADEntity, GapError, Point2D, BoundingBox } from '../types';
import {
  distance,
  getEntityEndpoints,
  getEntityBounds,
  calculateAdaptiveTolerance,
} from './geometryUtils';

// ============================================================
// DEBUG: Gap detector log collector — read by DxfRepairDialog
// ============================================================
export interface GapDebugLog {
  adaptiveTolerance: number;
  modelBbox: BoundingBox;
  totalEntities: number;
  skippedCircles: number;
  skippedClosedPolylines: number;
  totalEndpoints: number;
  degree1Count: number;
  gapCount: number;
  entityTypeCounts: Record<string, number>;
  closedFlagCounts: Record<string, number>;
  gaps: Array<{
    entityId: string;
    entityType: string;
    entityClosed: boolean;
    point: Point2D;
    gapDistance: number;
    nearbyEntityId: string | null;
    nearbyEntityType: string | null;
  }>;
}

let _lastGapDebugLog: GapDebugLog | null = null;

export function getLastGapDebugLog(): GapDebugLog | null {
  return _lastGapDebugLog;
}

interface EndpointEntry {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  entityId: string;
  isStart: boolean;
  point: Point2D;
}

/**
 * Calculate bounding box from all entities
 */
function calculateEntitiesBoundingBox(entities: CADEntity[]): BoundingBox {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const entity of entities) {
    const bounds = getEntityBounds(entity);
    if (bounds.minX < minX) minX = bounds.minX;
    if (bounds.minY < minY) minY = bounds.minY;
    if (bounds.maxX > maxX) maxX = bounds.maxX;
    if (bounds.maxY > maxY) maxY = bounds.maxY;
  }

  // Handle empty case
  if (minX === Infinity) {
    return { minX: 0, minY: 0, maxX: 100, maxY: 100 };
  }

  return { minX, minY, maxX, maxY };
}

/**
 * Detect gaps (open contours) in entities
 *
 * @param entities - Array of CAD entities to check
 * @param tolerance - Base tolerance value (will be adjusted adaptively)
 * @param modelBbox - Optional bounding box for adaptive tolerance calculation
 * @returns Array of detected gap errors
 */
export function detectGaps(
  entities: CADEntity[],
  tolerance: number,
  modelBbox?: BoundingBox
): GapError[] {
  const gaps: GapError[] = [];

  // Calculate adaptive tolerance based on model size
  const bbox = modelBbox || calculateEntitiesBoundingBox(entities);
  const adaptiveTolerance = calculateAdaptiveTolerance(bbox, tolerance);

  // DEBUG: build entity lookup map
  const entityMap = new Map<string, CADEntity>();
  entities.forEach(e => entityMap.set(e.id, e));

  // DEBUG: count entity types and closed flags
  const entityTypeCounts: Record<string, number> = {};
  const closedFlagCounts: Record<string, number> = {};
  let skippedCircles = 0;
  let skippedClosedPolylines = 0;

  // Build spatial index of all endpoints
  const tree = new RBush<EndpointEntry>();
  const endpoints: EndpointEntry[] = [];

  for (const entity of entities) {
    // DEBUG: count types
    entityTypeCounts[entity.type] = (entityTypeCounts[entity.type] || 0) + 1;
    if (entity.type === 'POLYLINE') {
      const key = entity.closed ? 'POLYLINE_closed=true' : 'POLYLINE_closed=false';
      closedFlagCounts[key] = (closedFlagCounts[key] || 0) + 1;
    }

    if (entity.type === 'CIRCLE') { skippedCircles++; continue; }

    // Skip closed polylines - they don't have open endpoints
    if (entity.type === 'POLYLINE' && entity.closed) { skippedClosedPolylines++; continue; }

    const pts = getEntityEndpoints(entity);
    pts.forEach((pt, idx) => {
      endpoints.push({
        minX: pt.x,
        minY: pt.y,
        maxX: pt.x,
        maxY: pt.y,
        entityId: entity.id,
        isStart: idx === 0,
        point: pt,
      });
    });
  }

  tree.load(endpoints);

  // Group endpoints by snapped position using adaptive tolerance
  const connections = new Map<string, EndpointEntry[]>();
  const snapKey = (p: Point2D) =>
    `${Math.round(p.x / adaptiveTolerance)},${Math.round(p.y / adaptiveTolerance)}`;

  endpoints.forEach((ep) => {
    const key = snapKey(ep.point);
    if (!connections.has(key)) {
      connections.set(key, []);
    }
    connections.get(key)!.push(ep);
  });

  // Find degree-1 vertices (only connected to one segment)
  const processedPairs = new Set<string>();

  // DEBUG: gap detail collector
  const gapDetails: GapDebugLog['gaps'] = [];
  let degree1Count = 0;

  connections.forEach((eps) => {
    // Degree 1 means open end (gap)
    if (eps.length === 1) {
      degree1Count++;
      const ep = eps[0];

      // Find nearest unconnected endpoint
      const searchRadius = adaptiveTolerance * 10;
      const nearby = findNearestEndpoint(ep.point, tree, ep.entityId, searchRadius);

      const gapDistance = nearby ? distance(ep.point, nearby.point) : Infinity;

      // Skip if gap distance is within tolerance (connected endpoints)
      if (gapDistance <= adaptiveTolerance) {
        return;
      }

      // Create unique pair ID to avoid duplicates
      if (nearby) {
        const pairId = [ep.entityId, nearby.entityId].sort().join('-');
        if (processedPairs.has(pairId)) return;
        processedPairs.add(pairId);
      }

      // DEBUG: collect gap detail
      const epEntity = entityMap.get(ep.entityId);
      const nearbyEntity = nearby ? entityMap.get(nearby.entityId) : undefined;
      gapDetails.push({
        entityId: ep.entityId,
        entityType: epEntity?.type ?? 'unknown',
        entityClosed: epEntity?.type === 'POLYLINE' ? (epEntity as any).closed : false,
        point: ep.point,
        gapDistance,
        nearbyEntityId: nearby?.entityId ?? null,
        nearbyEntityType: nearbyEntity?.type ?? null,
      });

      gaps.push({
        id: uuidv4(),
        type: 'gap',
        location: ep.point,
        distance: gapDistance,
        autoFixable: nearby !== null && gapDistance <= adaptiveTolerance * 5,
        entityIds: nearby ? [ep.entityId, nearby.entityId] : [ep.entityId],
        endpoint1: {
          entityId: ep.entityId,
          isStart: ep.isStart,
          point: ep.point,
        },
        endpoint2: nearby
          ? {
              entityId: nearby.entityId,
              isStart: nearby.isStart,
              point: nearby.point,
            }
          : undefined,
      });
    }
  });

  // DEBUG: save log for external read
  _lastGapDebugLog = {
    adaptiveTolerance,
    modelBbox: bbox,
    totalEntities: entities.length,
    skippedCircles,
    skippedClosedPolylines,
    totalEndpoints: endpoints.length,
    degree1Count,
    gapCount: gaps.length,
    entityTypeCounts,
    closedFlagCounts,
    gaps: gapDetails,
  };

  return gaps;
}

/**
 * Find nearest endpoint to a point, excluding same entity
 */
function findNearestEndpoint(
  point: Point2D,
  tree: RBush<EndpointEntry>,
  excludeEntityId: string,
  searchRadius: number
): EndpointEntry | null {
  const candidates = tree
    .search({
      minX: point.x - searchRadius,
      minY: point.y - searchRadius,
      maxX: point.x + searchRadius,
      maxY: point.y + searchRadius,
    })
    .filter((c) => c.entityId !== excludeEntityId);

  let nearest: EndpointEntry | null = null;
  let minDist = Infinity;

  for (const c of candidates) {
    const d = distance(point, c.point);
    if (d < minDist && d > 0.0001) {
      // Avoid same point
      minDist = d;
      nearest = c;
    }
  }

  return nearest;
}

export default detectGaps;
