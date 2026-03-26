/**
 * Spatial Index using RBush
 * Provides efficient spatial queries for entities and endpoints
 * Based on DXF_REPAIR_EDITOR_IMPLEMENTATION_GUIDE.md Section 8
 */

import RBush from 'rbush';
import type { CADEntity, Point2D, BoundingBox } from '../types';
import { getEntityBounds, getEntityEndpoints } from './geometryUtils';

export interface SpatialIndexItem {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  entityId: string;
  type: 'entity' | 'endpoint';
  data?: {
    index?: number;
    point?: Point2D;
    isStart?: boolean;
  };
}

/**
 * Spatial index for efficient entity queries
 */
export class SpatialIndex {
  private entityTree: RBush<SpatialIndexItem>;
  private endpointTree: RBush<SpatialIndexItem>;

  constructor() {
    this.entityTree = new RBush();
    this.endpointTree = new RBush();
  }

  /**
   * Build index from entities
   */
  build(entities: CADEntity[]): void {
    this.clear();

    const entityItems: SpatialIndexItem[] = [];
    const endpointItems: SpatialIndexItem[] = [];

    for (const entity of entities) {
      // Add entity bounding box
      const bounds = getEntityBounds(entity);
      entityItems.push({
        ...bounds,
        entityId: entity.id,
        type: 'entity',
      });

      // Add endpoints
      const endpoints = getEntityEndpoints(entity);
      endpoints.forEach((pt, idx) => {
        endpointItems.push({
          minX: pt.x,
          minY: pt.y,
          maxX: pt.x,
          maxY: pt.y,
          entityId: entity.id,
          type: 'endpoint',
          data: { index: idx, point: pt, isStart: idx === 0 },
        });
      });
    }

    this.entityTree.load(entityItems);
    this.endpointTree.load(endpointItems);
  }

  /**
   * Clear index
   */
  clear(): void {
    this.entityTree.clear();
    this.endpointTree.clear();
  }

  /**
   * Query entities in bounding box
   */
  queryEntities(bounds: BoundingBox): SpatialIndexItem[] {
    return this.entityTree.search(bounds);
  }

  /**
   * Query endpoints in bounding box
   */
  queryEndpoints(bounds: BoundingBox): SpatialIndexItem[] {
    return this.endpointTree.search(bounds);
  }

  /**
   * Query entities near a point
   */
  queryEntitiesNearPoint(point: Point2D, radius: number): SpatialIndexItem[] {
    const bounds: BoundingBox = {
      minX: point.x - radius,
      minY: point.y - radius,
      maxX: point.x + radius,
      maxY: point.y + radius,
    };
    return this.entityTree.search(bounds);
  }

  /**
   * Query endpoints near a point
   */
  queryEndpointsNearPoint(point: Point2D, radius: number): SpatialIndexItem[] {
    const bounds: BoundingBox = {
      minX: point.x - radius,
      minY: point.y - radius,
      maxX: point.x + radius,
      maxY: point.y + radius,
    };
    return this.endpointTree.search(bounds);
  }

  /**
   * Find nearest endpoint to a point
   */
  findNearestEndpoint(
    point: Point2D,
    radius: number,
    excludeEntityId?: string
  ): { entityId: string; point: Point2D; distance: number; isStart: boolean } | null {
    const candidates = this.queryEndpointsNearPoint(point, radius);

    let nearest: { entityId: string; point: Point2D; distance: number; isStart: boolean } | null = null;
    let minDist = Infinity;

    for (const item of candidates) {
      if (excludeEntityId && item.entityId === excludeEntityId) continue;

      const pt = item.data?.point as Point2D;
      if (!pt) continue;

      const dx = pt.x - point.x;
      const dy = pt.y - point.y;
      const dist = Math.sqrt(dx * dx + dy * dy);

      if (dist < minDist) {
        minDist = dist;
        nearest = {
          entityId: item.entityId,
          point: pt,
          distance: dist,
          isStart: item.data?.isStart ?? false,
        };
      }
    }

    return nearest;
  }
}

// Singleton instance
let spatialIndexInstance: SpatialIndex | null = null;

export function getSpatialIndex(): SpatialIndex {
  if (!spatialIndexInstance) {
    spatialIndexInstance = new SpatialIndex();
  }
  return spatialIndexInstance;
}

export function rebuildSpatialIndex(entities: CADEntity[]): void {
  getSpatialIndex().build(entities);
}

export default SpatialIndex;
