/**
 * Spatial Index for Multi-Part Detection
 *
 * Provides fast bounding box queries for contour grouping.
 * Uses Flatbush R-tree for efficient spatial indexing.
 */

import Flatbush from 'flatbush';
import type { BoundingBox, ContourWithMetadata, PointTuple } from './types';

/**
 * Spatial index wrapper using Flatbush R-tree
 */
export class SpatialIndex {
  private index: Flatbush | null = null;
  private items: ContourWithMetadata[] = [];
  private isFinished: boolean = false;

  /**
   * Create spatial index từ array of contours
   */
  static fromContours(contours: ContourWithMetadata[]): SpatialIndex {
    const si = new SpatialIndex();
    si.buildFromContours(contours);
    return si;
  }

  /**
   * Build index từ contours
   */
  private buildFromContours(contours: ContourWithMetadata[]): void {
    if (contours.length === 0) {
      this.index = null;
      this.items = [];
      this.isFinished = true;
      return;
    }

    this.items = contours;
    this.index = new Flatbush(contours.length);

    for (const contour of contours) {
      const bbox = contour.boundingBox;
      this.index.add(bbox.minX, bbox.minY, bbox.maxX, bbox.maxY);
    }

    this.index.finish();
    this.isFinished = true;
  }

  /**
   * Search contours có bounding box overlap với given bbox
   * @param bbox - Bounding box to search
   * @returns Array of contour indices
   */
  search(bbox: BoundingBox): number[] {
    if (!this.index || !this.isFinished) return [];
    return this.index.search(bbox.minX, bbox.minY, bbox.maxX, bbox.maxY);
  }

  /**
   * Search contours có bounding box overlap với bbox được expand
   * @param bbox - Original bounding box
   * @param expansion - Amount to expand on each side
   * @returns Array of contour indices
   */
  searchExpanded(bbox: BoundingBox, expansion: number): number[] {
    if (!this.index || !this.isFinished) return [];
    return this.index.search(
      bbox.minX - expansion,
      bbox.minY - expansion,
      bbox.maxX + expansion,
      bbox.maxY + expansion
    );
  }

  /**
   * Get contour by index
   */
  getContour(index: number): ContourWithMetadata | undefined {
    return this.items[index];
  }

  /**
   * Get total number of items
   */
  get count(): number {
    return this.items.length;
  }
}

// ============================================
// BOUNDING BOX UTILITY FUNCTIONS
// ============================================

/**
 * Compute bounding box từ array of points
 */
export function computeBoundingBox(points: PointTuple[]): BoundingBox {
  if (points.length === 0) {
    return { minX: 0, minY: 0, maxX: 0, maxY: 0, width: 0, height: 0 };
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const [x, y] of points) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }

  return {
    minX,
    minY,
    maxX,
    maxY,
    width: maxX - minX,
    height: maxY - minY,
  };
}

/**
 * Check if bboxA fully contains bboxB
 */
export function bboxContains(outer: BoundingBox, inner: BoundingBox): boolean {
  return (
    outer.minX <= inner.minX &&
    outer.minY <= inner.minY &&
    outer.maxX >= inner.maxX &&
    outer.maxY >= inner.maxY
  );
}

/**
 * Check if 2 bounding boxes overlap
 */
export function bboxOverlaps(a: BoundingBox, b: BoundingBox): boolean {
  return !(
    a.maxX < b.minX ||
    a.minX > b.maxX ||
    a.maxY < b.minY ||
    a.minY > b.maxY
  );
}

/**
 * Expand bounding box by given amount on each side
 */
export function expandBbox(bbox: BoundingBox, amount: number): BoundingBox {
  return {
    minX: bbox.minX - amount,
    minY: bbox.minY - amount,
    maxX: bbox.maxX + amount,
    maxY: bbox.maxY + amount,
    width: bbox.width + amount * 2,
    height: bbox.height + amount * 2,
  };
}

/**
 * Merge multiple bounding boxes into one
 */
export function mergeBboxes(bboxes: BoundingBox[]): BoundingBox {
  if (bboxes.length === 0) {
    return { minX: 0, minY: 0, maxX: 0, maxY: 0, width: 0, height: 0 };
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const bbox of bboxes) {
    if (bbox.minX < minX) minX = bbox.minX;
    if (bbox.minY < minY) minY = bbox.minY;
    if (bbox.maxX > maxX) maxX = bbox.maxX;
    if (bbox.maxY > maxY) maxY = bbox.maxY;
  }

  return {
    minX,
    minY,
    maxX,
    maxY,
    width: maxX - minX,
    height: maxY - minY,
  };
}
