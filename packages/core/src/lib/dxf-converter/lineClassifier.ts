/**
 * Line Classifier for DXF files
 *
 * Detects and classifies different types of lines in DXF files:
 * - Contour: Cutting lines that form closed shapes
 * - Bend: Lines for metal bending
 * - Centerline: Center/construction lines
 * - Construction: Helper lines for drawing
 *
 * Phase 1: Simple classification - detect contour vs non-contour
 */

import type {
  DxfEntity,
  PointTuple,
  BoundingBox,
  Contour,
  ClassifiedEntity,
  LineType,
  ClassificationResult,
  LineClassificationOptions,
} from './types';

// ============================================================================
// DEFAULT OPTIONS
// ============================================================================

const DEFAULT_OPTIONS: LineClassificationOptions = {
  boundaryTolerance: 0.1, // 0.1mm
  constructionThreshold: 0.15, // 15% of diagonal
  centerlineExtensionThreshold: 0.05, // 5% extension beyond bbox
};

// ============================================================================
// ANNOTATION LINE TYPES (to be hidden)
// ============================================================================

/**
 * Line types that indicate annotation/construction lines
 * These should typically be hidden for cutting/nesting purposes
 */
const ANNOTATION_LINE_TYPES = [
  'CENTER',
  'CENTERX2',
  'CENTER2',
  'PHANTOM',
  'PHANTOMX2',
  'PHANTOM2',
  'HIDDEN',
  'HIDDENX2',
  'HIDDEN2',
  'DOT',
  'DOT2',
  'DOTX2',
  'DASHDOT',
  'DASHDOT2',
  'DASHDOTX2',
  'DASHED',
  'DASHED2',
  'DASHEDX2',
];

const EXPLICIT_HEM_LAYER_RE = /^(HEM|HEM_UP|HEM_DOWN|IV_HEM|IV_HEM_UP|IV_HEM_DOWN)$/i;

/**
 * Classify explicit sheet-metal / CAD semantic layer names before linetype heuristics.
 */
export function classifyExplicitSheetMetalLayer(layerName?: string): LineType | null {
  if (!layerName) return null;
  const upper = layerName.trim().toUpperCase();
  if (!upper) return null;

  if (
    upper === 'BEND_NOTE' ||
    upper === 'COUNTERSINK_MARK' ||
    upper === 'FORMING_MARK' ||
    upper.includes('COUNTERSINK_MARK') ||
    upper.includes('FORMING_MARK') ||
    upper.includes('CENTER') ||
    upper.includes('CONSTRUCTION')
  ) {
    return 'centerline';
  }

  if (upper.includes('BEND') || EXPLICIT_HEM_LAYER_RE.test(upper)) {
    return 'bend';
  }

  return null;
}

/**
 * Returns true if the layer is an explicit non-cutting sheet-metal bend or mark layer
 * (e.g. BEND_UP, BEND_DOWN, IV_BEND, BEND_NOTE, COUNTERSINK_MARK, FORMING_MARK).
 */
export function isNonCuttingSheetMetalLayer(layerName?: string): boolean {
  if (!layerName) return false;
  const upper = layerName.trim().toUpperCase();
  if (!upper) return false;
  return (
    upper.includes('BEND') ||
    EXPLICIT_HEM_LAYER_RE.test(upper) ||
    upper === 'COUNTERSINK_MARK' ||
    upper === 'FORMING_MARK' ||
    upper.includes('COUNTERSINK_MARK') ||
    upper.includes('FORMING_MARK')
  );
}

// ============================================================================
// MAIN CLASSIFIER CLASS
// ============================================================================

export class LineClassifier {
  protected classifierOptions: LineClassificationOptions;

  constructor(options: Partial<LineClassificationOptions> = {}) {
    this.classifierOptions = { ...DEFAULT_OPTIONS, ...options };
  }

  /**
   * Phase 1: Simple classification - detect contour vs non-contour
   *
   * Logic:
   * 1. Check linetype for annotation types (CENTER, HIDDEN, etc.) -> non-contour
   * 2. Check if entity is part of a closed contour -> contour
   * 3. Everything else -> unknown (non-contour)
   *
   * @param entities - All entities from DXF
   * @param contours - Closed contours detected
   */
  classifySimple(
    entities: DxfEntity[],
    contours: Contour[]
  ): ClassificationResult {
    const warnings: string[] = [];

    // Build a Set of entity IDs that belong to closed contours
    const contourEntityIds = new Set<string>();

    for (const contour of contours) {
      if (contour.closed) {
        for (const entity of contour.entities) {
          const entityId = this.getEntityId(entity);
          contourEntityIds.add(entityId);
        }
      }
    }

    // Classify each entity
    const classifiedEntities: ClassifiedEntity[] = entities.map(
      (entity, index) => {
        const entityId = this.getEntityId(entity, index);
        const isPartOfContour = contourEntityIds.has(entityId);

        // Check 0: Explicit sheet-metal / CAD layer semantics (highest priority — before DASHDOT check)
        const explicitLayerType = classifyExplicitSheetMetalLayer(entity.layer);
        if (explicitLayerType && !isPartOfContour) {
          return {
            id: entityId,
            entity,
            lineType: explicitLayerType,
            confidence: 0.98,
            source: 'layer' as const,
            isPartOfContour: false,
            visible: true,
          };
        }

        // Check 1: Is this an annotation line type?
        if (entity.lineType) {
          const linetypeUpper = entity.lineType.toUpperCase();
          if (ANNOTATION_LINE_TYPES.includes(linetypeUpper)) {
            return {
              id: entityId,
              entity,
              lineType: 'centerline' as LineType,
              confidence: 0.9,
              source: 'linetype' as const,
              isPartOfContour: false,
              visible: true,
            };
          }
        }

        // Check 2: Is this part of a closed contour?
        if (isPartOfContour) {
          return {
            id: entityId,
            entity,
            lineType: 'contour' as LineType,
            confidence: 1.0,
            source: 'geometry' as const,
            isPartOfContour: true,
            visible: true,
          };
        }

        // Check 3: Everything else is unknown (non-contour)
        return {
          id: entityId,
          entity,
          lineType: 'unknown' as LineType,
          confidence: 0.5,
          source: 'geometry' as const,
          isPartOfContour: false,
          visible: true,
        };
      }
    );

    // Calculate stats
    const stats = this.calculateStats(classifiedEntities);

    return {
      entities: classifiedEntities,
      stats,
      warnings,
    };
  }

  /**
   * Create unique ID for entity
   */
  private getEntityId(entity: DxfEntity, fallbackIndex?: number): string {
    // Prefer handle if available
    if (entity.handle) {
      return `handle-${entity.handle}`;
    }

    // Fallback: use type + coordinates
    if (entity.type === 'LINE' && 'vertices' in entity && entity.vertices) {
      const v = entity.vertices;
      return `line-${v[0]?.x?.toFixed(4)}-${v[0]?.y?.toFixed(4)}-${v[1]?.x?.toFixed(4)}-${v[1]?.y?.toFixed(4)}`;
    }

    if (entity.type === 'CIRCLE' && 'center' in entity && entity.center) {
      return `circle-${entity.center.x?.toFixed(4)}-${entity.center.y?.toFixed(4)}-${entity.radius?.toFixed(4)}`;
    }

    if (entity.type === 'ARC' && 'center' in entity && entity.center) {
      return `arc-${entity.center.x?.toFixed(4)}-${entity.center.y?.toFixed(4)}-${entity.radius?.toFixed(4)}`;
    }

    // Last resort: index
    return `entity-${fallbackIndex ?? Math.random().toString(36).slice(2, 11)}`;
  }

  /**
   * Calculate statistics
   */
  private calculateStats(entities: ClassifiedEntity[]) {
    const stats = {
      total: entities.length,
      contour: 0,
      bend: 0,
      centerline: 0,
      construction: 0,
      unknown: 0,
    };

    for (const e of entities) {
      stats[e.lineType]++;
    }

    return stats;
  }

  /**
   * Filter entities to get only visible ones
   */
  static filterVisible(entities: ClassifiedEntity[]): ClassifiedEntity[] {
    return entities.filter((e) => e.visible);
  }

  /**
   * Toggle visibility of non-contour entities
   */
  static toggleInternalLines(
    entities: ClassifiedEntity[],
    hide: boolean
  ): ClassifiedEntity[] {
    return entities.map((e) => ({
      ...e,
      visible: e.isPartOfContour ? true : !hide,
    }));
  }
}

// ============================================================================
// CONVENIENCE FUNCTIONS
// ============================================================================

/**
 * Quick function to classify and filter internal lines
 */
export function classifyAndFilterLines(
  entities: DxfEntity[],
  contours: Contour[],
  hideInternal: boolean = false
): ClassifiedEntity[] {
  const classifier = new LineClassifier();
  const result = classifier.classifySimple(entities, contours);

  if (hideInternal) {
    return LineClassifier.toggleInternalLines(result.entities, true);
  }

  return result.entities;
}

/**
 * Check if entity is a LINE type (not polyline, circle, etc.)
 */
export function isLineEntity(entity: DxfEntity): boolean {
  return entity.type === 'LINE';
}

/**
 * Get entities that don't belong to any contour (internal lines)
 */
export function getInternalLines(
  classified: ClassifiedEntity[]
): ClassifiedEntity[] {
  return classified.filter((e) => !e.isPartOfContour);
}

/**
 * Get entities that belong to contours
 */
export function getContourEntities(
  classified: ClassifiedEntity[]
): ClassifiedEntity[] {
  return classified.filter((e) => e.isPartOfContour);
}

/**
 * Check if linetype is an annotation type that should be hidden
 */
export function isAnnotationLineType(lineType: string | undefined): boolean {
  if (!lineType) return false;
  return ANNOTATION_LINE_TYPES.includes(lineType.toUpperCase());
}

// ============================================================================
// PHASE 2: ADVANCED LINE CLASSIFIER
// ============================================================================

import {
  arcToPoints,
  calculateSignedArea,
  calculateBoundingBox,
  circleToPoints,
  splineToPoints,
} from './geometryUtils';
import { buildContours } from './contourBuilder';
import type {
  DxfArcEntity,
  DxfCircleEntity,
  DxfLineEntity,
  DxfPolylineEntity,
  DxfSplineEntity,
} from './types';

/**
 * Advanced Line Classifier with geometric analysis
 *
 * Provides more accurate classification using:
 * - Layer name detection (BEND, CENTER, etc.)
 * - Linetype detection
 * - Geometric analysis (endpoints on boundary, extends beyond bbox, etc.)
 */
export class AdvancedLineClassifier extends LineClassifier {
  /**
   * Full classification with geometric analysis
   */
  classifyAdvanced(
    entities: DxfEntity[],
    contours: Contour[],
    polygons: PointTuple[][]
  ): ClassificationResult {
    const warnings: string[] = [];

    // Step 1: Find outer boundary (largest polygon)
    const outerBoundary = this.findOuterBoundary(polygons);
    if (!outerBoundary) {
      warnings.push('Could not detect outer boundary, using simple classification');
      return this.classifySimple(entities, contours);
    }

    const boundaryBbox = calculateBoundingBox(outerBoundary);
    const diagonal = this.computeDiagonal(boundaryBbox);
    const centroid = this.computeCentroid(outerBoundary);

    // Step 2: Build set of entity IDs belonging to closed contours
    const contourEntityIds = this.buildContourEntitySet(contours);

    // Step 3: Classify each entity
    const classifiedEntities: ClassifiedEntity[] = entities.map(
      (entity, index) => {
        const entityId = this.getEntityIdPublic(entity, index);
        const isPartOfContour = contourEntityIds.has(entityId);

        // Check 0: Explicit sheet-metal / CAD layer semantics (highest priority — before DASHDOT check)
        const explicitLayerType = classifyExplicitSheetMetalLayer(entity.layer);
        if (explicitLayerType && !isPartOfContour) {
          return {
            id: entityId,
            entity,
            lineType: explicitLayerType,
            confidence: 0.98,
            source: 'layer' as const,
            isPartOfContour: false,
            visible: true,
          };
        }

        // Check 1: Annotation linetype (high priority)
        if (entity.lineType) {
          const linetypeUpper = entity.lineType.toUpperCase();
          if (ANNOTATION_LINE_TYPES.includes(linetypeUpper)) {
            return {
              id: entityId,
              entity,
              lineType: 'centerline' as LineType,
              confidence: 0.9,
              source: 'linetype' as const,
              isPartOfContour: false,
              visible: true,
            };
          }
        }

        // Check 2: Part of closed contour -> contour
        if (isPartOfContour) {
          return {
            id: entityId,
            entity,
            lineType: 'contour' as LineType,
            confidence: 1.0,
            source: 'geometry' as const,
            isPartOfContour: true,
            visible: true,
          };
        }

        // Check 3: Geometric analysis for non-contour lines
        const classification = this.classifyByGeometry(
          entity,
          outerBoundary,
          boundaryBbox,
          diagonal,
          centroid
        );

        return {
          id: entityId,
          entity,
          lineType: classification.type,
          confidence: classification.confidence,
          source: classification.source,
          isPartOfContour: false,
          visible: true,
        };
      }
    );

    return {
      entities: classifiedEntities,
      stats: this.calculateStatsPublic(classifiedEntities),
      warnings,
    };
  }

  /**
   * Classify LINE entity based on geometric analysis
   */
  private classifyByGeometry(
    entity: DxfEntity,
    boundary: PointTuple[],
    bbox: BoundingBox,
    diagonal: number,
    centroid: PointTuple
  ): { type: LineType; confidence: number; source: 'layer' | 'linetype' | 'geometry' } {
    // Only process LINE entities
    if (entity.type !== 'LINE' || !('vertices' in entity) || !entity.vertices || entity.vertices.length < 2) {
      return { type: 'unknown', confidence: 0.3, source: 'geometry' };
    }

    const start: PointTuple = [entity.vertices[0].x, entity.vertices[0].y];
    const end: PointTuple = [entity.vertices[1].x, entity.vertices[1].y];

    // === CHECK 1: Layer name (highest priority) ===
    if (entity.layer) {
      const layerLower = entity.layer.toLowerCase();
      if (layerLower.includes('bend')) {
        return { type: 'bend', confidence: 0.95, source: 'layer' };
      }
      if (layerLower.includes('center') || layerLower.includes('construction')) {
        return { type: 'centerline', confidence: 0.90, source: 'layer' };
      }
    }

    // === CHECK 2: Scoring based on geometry ===
    const scores = {
      bend: 0,
      centerline: 0,
      construction: 0,
    };

    // 2a. Check endpoints on boundary
    const startOnBoundary = this.isPointOnBoundary(start, boundary);
    const endOnBoundary = this.isPointOnBoundary(end, boundary);

    if (startOnBoundary && endOnBoundary) {
      scores.bend += 0.35; // Both endpoints on boundary = likely bend line
    } else if (!startOnBoundary && !endOnBoundary) {
      scores.construction += 0.20; // Neither on boundary
    }

    // 2b. Check if extends beyond bbox
    const extendsBeyond = this.lineExtendsBeyond(start, end, bbox);
    if (extendsBeyond) {
      scores.centerline += 0.30; // Extends beyond = centerline
    }

    // 2c. Check proximity to centroid (for centerlines)
    const distToCentroid = this.perpendicularDistance(start, end, centroid);
    if (distToCentroid < diagonal * 0.02) {
      scores.centerline += 0.25; // Passes near center
    }

    // 2d. Check line length relative to diagonal
    const length = this.lineLength(start, end);
    const lengthRatio = length / diagonal;

    if (lengthRatio < 0.15) {
      scores.construction += 0.35; // Short line = construction mark
    } else if (lengthRatio > 0.3 && lengthRatio < 0.9) {
      scores.bend += 0.20; // Medium length = bend line
    } else if (lengthRatio > 1.0) {
      scores.centerline += 0.20; // Long line = centerline
    }

    // 2e. Check if axis-aligned
    const isAxisAligned = this.isAxisAligned(start, end);
    if (isAxisAligned && startOnBoundary && endOnBoundary) {
      scores.bend += 0.15; // Axis-aligned with endpoints on boundary = bend
    }

    // Find highest score
    const entries = Object.entries(scores) as [LineType, number][];
    entries.sort((a, b) => b[1] - a[1]);

    const [bestType, bestScore] = entries[0];

    // If best score is too low, return unknown
    if (bestScore < 0.3) {
      return { type: 'unknown', confidence: bestScore, source: 'geometry' };
    }

    return { type: bestType, confidence: Math.min(bestScore, 0.85), source: 'geometry' };
  }

  // ============================================================================
  // HELPER METHODS
  // ============================================================================

  private findOuterBoundary(polygons: PointTuple[][]): PointTuple[] | null {
    if (polygons.length === 0) return null;

    // Find polygon with largest area
    let maxArea = 0;
    let outer: PointTuple[] | null = null;

    for (const polygon of polygons) {
      const area = Math.abs(calculateSignedArea(polygon));
      if (area > maxArea) {
        maxArea = area;
        outer = polygon;
      }
    }

    return outer;
  }

  private buildContourEntitySet(contours: Contour[]): Set<string> {
    const set = new Set<string>();
    for (const contour of contours) {
      if (contour.closed) {
        for (const entity of contour.entities) {
          set.add(this.getEntityIdPublic(entity));
        }
      }
    }
    return set;
  }

  // Public wrapper for getEntityId
  private getEntityIdPublic(entity: DxfEntity, fallbackIndex?: number): string {
    if (entity.handle) {
      return `handle-${entity.handle}`;
    }
    if (entity.type === 'LINE' && 'vertices' in entity && entity.vertices) {
      const v = entity.vertices;
      return `line-${v[0]?.x?.toFixed(4)}-${v[0]?.y?.toFixed(4)}-${v[1]?.x?.toFixed(4)}-${v[1]?.y?.toFixed(4)}`;
    }
    if (entity.type === 'CIRCLE' && 'center' in entity && entity.center) {
      return `circle-${entity.center.x?.toFixed(4)}-${entity.center.y?.toFixed(4)}-${'radius' in entity ? entity.radius?.toFixed(4) : ''}`;
    }
    if (entity.type === 'ARC' && 'center' in entity && entity.center) {
      return `arc-${entity.center.x?.toFixed(4)}-${entity.center.y?.toFixed(4)}-${'radius' in entity ? entity.radius?.toFixed(4) : ''}`;
    }
    return `entity-${fallbackIndex ?? Math.random().toString(36).slice(2, 11)}`;
  }

  // Public wrapper for calculateStats
  private calculateStatsPublic(entities: ClassifiedEntity[]) {
    const stats = {
      total: entities.length,
      contour: 0,
      bend: 0,
      centerline: 0,
      construction: 0,
      unknown: 0,
    };
    for (const e of entities) {
      stats[e.lineType]++;
    }
    return stats;
  }

  private computeDiagonal(bbox: BoundingBox): number {
    const width = bbox.maxX - bbox.minX;
    const height = bbox.maxY - bbox.minY;
    return Math.sqrt(width * width + height * height);
  }

  private computeCentroid(polygon: PointTuple[]): PointTuple {
    let sumX = 0;
    let sumY = 0;
    for (const [x, y] of polygon) {
      sumX += x;
      sumY += y;
    }
    return [sumX / polygon.length, sumY / polygon.length];
  }

  private isPointOnBoundary(point: PointTuple, boundary: PointTuple[]): boolean {
    const tolerance = this.classifierOptions.boundaryTolerance;

    for (let i = 0; i < boundary.length; i++) {
      const p1 = boundary[i];
      const p2 = boundary[(i + 1) % boundary.length];

      const dist = this.pointToSegmentDistance(point, p1, p2);
      if (dist < tolerance) {
        return true;
      }
    }
    return false;
  }

  private lineExtendsBeyond(start: PointTuple, end: PointTuple, bbox: BoundingBox): boolean {
    const diagonal = this.computeDiagonal(bbox);
    const margin = this.classifierOptions.centerlineExtensionThreshold * diagonal;

    const expandedBbox = {
      minX: bbox.minX - margin,
      minY: bbox.minY - margin,
      maxX: bbox.maxX + margin,
      maxY: bbox.maxY + margin,
    };

    // Check if either endpoint is outside expanded bbox
    const startOutside =
      start[0] < expandedBbox.minX ||
      start[0] > expandedBbox.maxX ||
      start[1] < expandedBbox.minY ||
      start[1] > expandedBbox.maxY;

    const endOutside =
      end[0] < expandedBbox.minX ||
      end[0] > expandedBbox.maxX ||
      end[1] < expandedBbox.minY ||
      end[1] > expandedBbox.maxY;

    return startOutside || endOutside;
  }

  private perpendicularDistance(
    lineStart: PointTuple,
    lineEnd: PointTuple,
    point: PointTuple
  ): number {
    const [x1, y1] = lineStart;
    const [x2, y2] = lineEnd;
    const [px, py] = point;

    const dx = x2 - x1;
    const dy = y2 - y1;
    const length = Math.sqrt(dx * dx + dy * dy);

    if (length === 0) {
      return Math.sqrt((px - x1) ** 2 + (py - y1) ** 2);
    }

    // Distance from point to infinite line
    return Math.abs(dy * px - dx * py + x2 * y1 - y2 * x1) / length;
  }

  private lineLength(start: PointTuple, end: PointTuple): number {
    const dx = end[0] - start[0];
    const dy = end[1] - start[1];
    return Math.sqrt(dx * dx + dy * dy);
  }

  private isAxisAligned(start: PointTuple, end: PointTuple): boolean {
    const dx = Math.abs(end[0] - start[0]);
    const dy = Math.abs(end[1] - start[1]);
    const tolerance = this.classifierOptions.boundaryTolerance;

    // Horizontal (parallel to X axis)
    if (dy < tolerance) return true;

    // Vertical (parallel to Y axis)
    if (dx < tolerance) return true;

    return false;
  }

  private pointToSegmentDistance(
    point: PointTuple,
    segStart: PointTuple,
    segEnd: PointTuple
  ): number {
    const [px, py] = point;
    const [x1, y1] = segStart;
    const [x2, y2] = segEnd;

    const dx = x2 - x1;
    const dy = y2 - y1;
    const lengthSq = dx * dx + dy * dy;

    if (lengthSq === 0) {
      // Segment is a point
      return Math.sqrt((px - x1) ** 2 + (py - y1) ** 2);
    }

    // Project point onto line
    let t = ((px - x1) * dx + (py - y1) * dy) / lengthSq;
    t = Math.max(0, Math.min(1, t));

    const projX = x1 + t * dx;
    const projY = y1 + t * dy;

    return Math.sqrt((px - projX) ** 2 + (py - projY) ** 2);
  }
}

function discretizeContourForClassification(contour: Contour): PointTuple[] {
  const pts: PointTuple[] = [];
  for (const e of contour.entities) {
    if (e.type === 'LINE') {
      const line = e as DxfLineEntity;
      if (line.vertices?.length >= 2) {
        pts.push([line.vertices[0].x, line.vertices[0].y], [line.vertices[1].x, line.vertices[1].y]);
      }
    } else if (e.type === 'CIRCLE') {
      pts.push(...circleToPoints(e as DxfCircleEntity, 24));
    } else if (e.type === 'ARC') {
      pts.push(...arcToPoints(e as DxfArcEntity, 16));
    } else if (e.type === 'LWPOLYLINE' || e.type === 'POLYLINE') {
      const poly = e as DxfPolylineEntity;
      for (const v of poly.vertices || []) {
        pts.push([v.x, v.y]);
      }
    } else if (e.type === 'SPLINE') {
      pts.push(...splineToPoints(e as DxfSplineEntity, 32));
    }
  }
  return pts;
}

/**
 * Convenience helper to classify raw DXF entities directly (building contours & polygons when omitted).
 */
export function classifyDxfEntities(
  entities: DxfEntity[],
  contours?: Contour[],
  polygons?: PointTuple[][],
  options?: Partial<LineClassificationOptions>
): ClassificationResult {
  const resolvedContours =
    contours ??
    buildContours(
      entities.filter(
        (e) =>
          !isNonCuttingSheetMetalLayer(e.layer) &&
          !isAnnotationLineType(e.lineType)
      ),
      { tolerance: 0.5, autoClose: true }
    );

  const resolvedPolygons =
    polygons ??
    resolvedContours
      .filter((c) => c.closed)
      .map((c) => discretizeContourForClassification(c))
      .filter((p) => p.length >= 3);

  const classifier = new AdvancedLineClassifier(options);
  return classifier.classifyAdvanced(entities, resolvedContours, resolvedPolygons);
}

// ============================================================================
// LINE TYPE COLOR CONSTANTS (for UI)
// ============================================================================

export const LINE_COLORS: Record<LineType, string> = {
  contour: '#000000', // Black - cutting line
  bend: '#2196F3', // Blue - bend line
  centerline: '#9E9E9E', // Gray - centerline
  construction: '#BDBDBD', // Light gray - construction
  unknown: '#FF9800', // Orange - needs review
};

export const LINE_STYLES: Record<LineType, { dashArray?: string; opacity: number; strokeWidth: number }> = {
  contour: { opacity: 1.0, strokeWidth: 2 },
  bend: { dashArray: '8 4', opacity: 1.0, strokeWidth: 1.5 },
  centerline: { dashArray: '12 4 4 4', opacity: 0.7, strokeWidth: 1 },
  construction: { dashArray: '4 4', opacity: 0.5, strokeWidth: 1 },
  unknown: { dashArray: '2 2', opacity: 0.8, strokeWidth: 1 },
};

export default LineClassifier;
