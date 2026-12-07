/**
 * Multi-Part Detector
 *
 * Main orchestration module for detecting multiple parts in a single DXF file.
 *
 * Algorithm Overview:
 * 1. Filter closed contours only
 * 2. Prepare contour metadata (bbox, area, polygon)
 * 3. Cluster contours that belong to same part (using Union-Find)
 * 4. For each cluster, classify exterior vs holes (using containment hierarchy)
 * 5. Return array of DetectedPart
 */

import type {
  Contour,
  PointTuple,
  ContourWithMetadata,
  DetectedPart,
  MultiPartDetectionConfig,
  MultiPartDetectionResult,
  MultiPartDetectionResultWithErrors,
  DxfEntity,
  DxfLineEntity,
  OriginalDxfData,
  DxfTextEntity,
  BoundingBox,
} from './types';
import { UnionFind } from './unionFind';
import { SpatialIndex, computeBoundingBox, bboxContains } from './spatialIndex';
import {
  buildContainmentHierarchy,
  extractPartsFromHierarchy,
  extractSimpleParts,
} from './containmentAnalyzer';
import { calculateSignedArea, pointInPolygon } from './geometryUtils';
import {
  validateAllParts,
  findOpenContourIndices,
  getValidationSummary,
} from './partValidator';

/**
 * Default configuration
 */
const DEFAULT_CONFIG: MultiPartDetectionConfig = {
  connectionTolerance: 0.0001,
  partSeparationGap: 0.1,
  curveSegments: 32,
  rejectIfHasOpenContours: true,
  mergeAdjacentParts: false,
};

/**
 * Main class for multi-part detection
 */
export class MultiPartDetector {
  private config: MultiPartDetectionConfig;

  constructor(config: Partial<MultiPartDetectionConfig> = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };
  }

  /**
   * Detect multiple parts từ array of contours (đã được discretize thành polygons)
   *
   * @param contours - Array of Contour objects từ contourBuilder
   * @param polygons - Array of discretized polygons (parallel với contours)
   * @param allEntities - Optional: All original DXF entities (to find internal lines)
   * @returns MultiPartDetectionResult với detected parts
   */
  detect(
    contours: Contour[],
    polygons: PointTuple[][],
    allEntities?: DxfEntity[]
  ): MultiPartDetectionResult {
    const warnings: string[] = [];

    // Validate input
    if (contours.length !== polygons.length) {
      throw new Error(
        `Contour/polygon count mismatch: ${contours.length} vs ${polygons.length}`
      );
    }

    if (contours.length === 0) {
      return {
        parts: [],
        warnings: ['No contours to process'],
        stats: { totalContours: 0, totalParts: 0, partsWithHoles: 0 },
      };
    }

    // Step 1: Filter only closed contours
    const closedIndices: number[] = [];
    const openIndices: number[] = [];
    for (let i = 0; i < contours.length; i++) {
      if (contours[i].closed) {
        closedIndices.push(i);
      } else {
        openIndices.push(i);
        warnings.push(`Contour ${i} is not closed - skipped`);
      }
    }

    // NEW: If rejectIfHasOpenContours is true and there are open contours, throw error
    if (this.config.rejectIfHasOpenContours && openIndices.length > 0) {
      const openCount = openIndices.length;
      throw new Error(
        `Cannot process file: ${openCount} open contour(s) detected. ` +
        `Please fix the file to close all contours before processing. ` +
        `Open contour indices: ${openIndices.join(', ')}`
      );
    }

    if (closedIndices.length === 0) {
      return {
        parts: [],
        warnings: [...warnings, 'No closed contours found'],
        stats: {
          totalContours: contours.length,
          totalParts: 0,
          partsWithHoles: 0,
        },
      };
    }

    // Step 2: Prepare contour metadata
    const contoursWithMetadata: ContourWithMetadata[] = closedIndices.map(
      (originalIndex) => {
        const polygon = polygons[originalIndex];
        const boundingBox = computeBoundingBox(polygon);
        const area = Math.abs(calculateSignedArea(polygon));

        return {
          contour: contours[originalIndex],
          polygon,
          boundingBox,
          area,
          originalIndex,
        };
      }
    );

    console.log(
      `  MultiPartDetector: Processing ${contoursWithMetadata.length} closed contours`
    );

    // Step 3: Cluster contours that belong to same part
    const clusters = this.clusterContours(contoursWithMetadata);

    console.log(`  MultiPartDetector: Found ${clusters.length} clusters`);

    // Step 4: For each cluster, classify exterior vs holes
    // Then merge adjacent parts within the same cluster
    const parts: DetectedPart[] = [];
    let partIdCounter = 0;

    for (const cluster of clusters) {
      let clusterParts: DetectedPart[];

      if (cluster.length === 1) {
        // Single contour = simple part without holes
        clusterParts = extractSimpleParts(cluster);
      } else {
        // Multiple contours = need containment analysis
        const hierarchy = buildContainmentHierarchy(cluster);
        clusterParts = extractPartsFromHierarchy(hierarchy);
      }

      // Only merge touching parts when explicitly enabled (disabled by default so parts placed
      // < 1mm apart in a customer DWG layout are NOT collapsed into a bounding box rectangle!)
      if (this.config.mergeAdjacentParts) {
        clusterParts = this.mergeAdjacentParts(clusterParts);
      }

      // Merge nested parts (depth=2 "islands") back into the containing part
      // In CNC cutting context, islands inside holes are still part of the same panel
      clusterParts = this.mergeNestedPartsIntoParent(clusterParts);

      for (const part of clusterParts) {
        part.id = partIdCounter++;
        parts.push(part);
      }
    }

    // Step 5: Find internal lines for each part
    if (allEntities && allEntities.length > 0) {
      this.assignInternalLinesToParts(parts, allEntities, contours);
    }

    // Step 6: Post-process to remove diagonal segments from exterior polygons
    // This catches cases where contour builder incorrectly merged diagonals into exterior
    this.removeDiagonalsFromExteriors(parts);

    // Step 7: Build originalDxfData for split preview
    let originalDxfData: OriginalDxfData | undefined;
    if (allEntities && allEntities.length > 0) {
      originalDxfData = this.buildOriginalDxfData(allEntities, parts, contours);
    }

    // Calculate stats
    const partsWithHoles = parts.filter((p) => p.holes.length > 0).length;
    const partsWithInternalLines = parts.filter((p) => p.internalLines.length > 0).length;

    console.log(
      `  MultiPartDetector: Detected ${parts.length} parts (${partsWithHoles} with holes, ${partsWithInternalLines} with internal lines)`
    );

    return {
      parts,
      warnings,
      stats: {
        totalContours: contours.length,
        totalParts: parts.length,
        partsWithHoles,
      },
      originalDxfData,
      _debugUnclusteredInfo: (this as any)._debugUnclusteredInfo,
      _debugUnclusteredCount: (this as any)._debugUnclusteredCount,
    } as any;
  }

  /**
   * Find and assign internal lines to each part
   *
   * Internal lines are LINE entities where:
   * 1. The midpoint is inside the part's exterior (but not inside any hole)
   * 2. Both endpoints lie ON the exterior boundary (within tolerance)
   *
   * This catches diagonal lines that share endpoints with the exterior boundary,
   * even if the contour builder has joined them into closed contours.
   */
  private assignInternalLinesToParts(
    parts: DetectedPart[],
    allEntities: DxfEntity[],
    _contours: Contour[] // Keep for backwards compatibility but not used
  ): void {
    const POINT_ON_EDGE_TOLERANCE = 1.0; // mm tolerance for point-on-edge check

    // Collect all LINE entities
    const allLines: Array<{ entity: DxfLineEntity; index: number }> = [];
    for (let i = 0; i < allEntities.length; i++) {
      const entity = allEntities[i];
      if (entity.type === 'LINE') {
        const lineEntity = entity as DxfLineEntity;
        if (lineEntity.vertices && lineEntity.vertices.length >= 2) {
          allLines.push({ entity: lineEntity, index: i });
        }
      }
    }

    console.log(`  MultiPartDetector: Checking ${allLines.length} LINE entities for internal lines`);

    // For each part, find internal lines
    for (const part of parts) {
      const exterior = part.exterior;

      // Debug: log exterior polygon info
      console.log(`  Part ${part.id}: exterior has ${exterior.length} points, ${part.holes.length} holes`);
      if (exterior.length > 0 && exterior.length <= 10) {
        console.log(`    Exterior vertices: ${exterior.map(p => `(${p[0].toFixed(1)}, ${p[1].toFixed(1)})`).join(' -> ')}`);
      }

      for (const { entity: line, index } of allLines) {
        const start: PointTuple = [line.vertices[0].x, line.vertices[0].y];
        const end: PointTuple = [line.vertices[1].x, line.vertices[1].y];
        const midpoint: PointTuple = [(start[0] + end[0]) / 2, (start[1] + end[1]) / 2];

        const bbox = part.boundingBox;

        // Strategy 1: Check if both endpoints are on bounding box corners (diagonal detection)
        // This is more robust because diagonals share corners with the bounding box
        const bboxCorners: PointTuple[] = [
          [bbox.minX, bbox.minY],
          [bbox.maxX, bbox.minY],
          [bbox.maxX, bbox.maxY],
          [bbox.minX, bbox.maxY],
        ];

        const startAtCorner = bboxCorners.some(corner => this.pointsEqual(start, corner, POINT_ON_EDGE_TOLERANCE));
        const endAtCorner = bboxCorners.some(corner => this.pointsEqual(end, corner, POINT_ON_EDGE_TOLERANCE));

        // If both endpoints are at bbox corners, this is likely a diagonal
        if (startAtCorner && endAtCorner) {
          // Check this is not a bounding box edge (horizontal or vertical line)
          const isHorizontal = Math.abs(start[1] - end[1]) < POINT_ON_EDGE_TOLERANCE;
          const isVertical = Math.abs(start[0] - end[0]) < POINT_ON_EDGE_TOLERANCE;

          if (!isHorizontal && !isVertical) {
            // This is a diagonal line connecting corners
            const alreadyAdded = part.internalLines.some(
              (existing) =>
                (this.pointsEqual(existing.start, start) && this.pointsEqual(existing.end, end)) ||
                (this.pointsEqual(existing.start, end) && this.pointsEqual(existing.end, start))
            );

            if (!alreadyAdded) {
              console.log(`    Found diagonal in Part ${part.id}: (${start[0].toFixed(2)}, ${start[1].toFixed(2)}) -> (${end[0].toFixed(2)}, ${end[1].toFixed(2)})`);
              part.internalLines.push({
                start,
                end,
                entityIndex: index,
              });
            }
            continue; // Move to next line
          }
        }

        // Strategy 2: Check midpoint inside exterior (for bend lines etc.)
        if (!pointInPolygon(midpoint, exterior)) {
          continue;
        }

        // Check 2: Midpoint must NOT be inside any hole
        let insideHole = false;
        for (const hole of part.holes) {
          if (pointInPolygon(midpoint, hole)) {
            insideHole = true;
            break;
          }
        }
        if (insideHole) {
          continue;
        }

        // Check 3: Both endpoints must be ON the exterior boundary
        const startOnBbox = this.isPointOnBoundingBox(start, bbox, POINT_ON_EDGE_TOLERANCE);
        const endOnBbox = this.isPointOnBoundingBox(end, bbox, POINT_ON_EDGE_TOLERANCE);
        const startOnEdge = this.isPointOnPolygonEdge(start, exterior, POINT_ON_EDGE_TOLERANCE);
        const endOnEdge = this.isPointOnPolygonEdge(end, exterior, POINT_ON_EDGE_TOLERANCE);

        const startValid = startOnBbox || startOnEdge;
        const endValid = endOnBbox || endOnEdge;

        if (startValid && endValid) {
          // Check not part of any boundary
          const isExteriorEdge = this.isLineOnPolygonBoundary(start, end, exterior, POINT_ON_EDGE_TOLERANCE);
          let isHoleEdge = false;
          for (const hole of part.holes) {
            if (this.isLineOnPolygonBoundary(start, end, hole, POINT_ON_EDGE_TOLERANCE)) {
              isHoleEdge = true;
              break;
            }
          }

          if (!isExteriorEdge && !isHoleEdge) {
            const alreadyAdded = part.internalLines.some(
              (existing) =>
                (this.pointsEqual(existing.start, start) && this.pointsEqual(existing.end, end)) ||
                (this.pointsEqual(existing.start, end) && this.pointsEqual(existing.end, start))
            );

            if (!alreadyAdded) {
              console.log(`    Found internal line in Part ${part.id}: (${start[0].toFixed(2)}, ${start[1].toFixed(2)}) -> (${end[0].toFixed(2)}, ${end[1].toFixed(2)})`);
              part.internalLines.push({
                start,
                end,
                entityIndex: index,
              });
            }
          }
        }
      }
    }

    // Log internal lines per part
    for (const part of parts) {
      if (part.internalLines.length > 0) {
        console.log(`  Part ${part.id}: ${part.internalLines.length} internal lines`);
      }
    }
  }

  /**
   * Check if a point lies on any edge OR at any vertex of a polygon (within tolerance)
   */
  private isPointOnPolygonEdge(
    point: PointTuple,
    polygon: PointTuple[],
    tolerance: number
  ): boolean {
    // First check if point is at any vertex
    for (const vertex of polygon) {
      if (this.pointsEqual(point, vertex, tolerance)) {
        return true;
      }
    }

    // Then check if point is on any edge
    for (let i = 0; i < polygon.length; i++) {
      const p1 = polygon[i];
      const p2 = polygon[(i + 1) % polygon.length];

      if (this.isPointOnLineSegment(point, p1, p2, tolerance)) {
        return true;
      }
    }
    return false;
  }

  /**
   * Check if a point lies on a line segment (within tolerance)
   */
  private isPointOnLineSegment(
    point: PointTuple,
    lineStart: PointTuple,
    lineEnd: PointTuple,
    tolerance: number
  ): boolean {
    const [px, py] = point;
    const [x1, y1] = lineStart;
    const [x2, y2] = lineEnd;

    // Calculate distance from point to line segment
    const lineLength = Math.sqrt((x2 - x1) ** 2 + (y2 - y1) ** 2);
    if (lineLength < 0.0001) {
      // Line segment is a point
      return Math.sqrt((px - x1) ** 2 + (py - y1) ** 2) < tolerance;
    }

    // Project point onto line
    const t = Math.max(0, Math.min(1, ((px - x1) * (x2 - x1) + (py - y1) * (y2 - y1)) / (lineLength ** 2)));

    // Closest point on segment
    const closestX = x1 + t * (x2 - x1);
    const closestY = y1 + t * (y2 - y1);

    // Distance from point to closest point on segment
    const distance = Math.sqrt((px - closestX) ** 2 + (py - closestY) ** 2);

    return distance < tolerance;
  }

  /**
   * Check if two points are equal (within small tolerance)
   */
  private pointsEqual(p1: PointTuple, p2: PointTuple, tolerance: number = 0.001): boolean {
    return Math.abs(p1[0] - p2[0]) < tolerance && Math.abs(p1[1] - p2[1]) < tolerance;
  }

  /**
   * Check if a point is on the bounding box boundary (corners or edges)
   */
  private isPointOnBoundingBox(
    point: PointTuple,
    bbox: { minX: number; maxX: number; minY: number; maxY: number },
    tolerance: number
  ): boolean {
    const [x, y] = point;

    // Check if point is at any corner
    const corners: PointTuple[] = [
      [bbox.minX, bbox.minY],
      [bbox.maxX, bbox.minY],
      [bbox.maxX, bbox.maxY],
      [bbox.minX, bbox.maxY],
    ];

    for (const corner of corners) {
      if (this.pointsEqual(point, corner, tolerance)) {
        return true;
      }
    }

    // Check if point is on any edge of the bounding box
    const onLeftEdge = Math.abs(x - bbox.minX) < tolerance && y >= bbox.minY - tolerance && y <= bbox.maxY + tolerance;
    const onRightEdge = Math.abs(x - bbox.maxX) < tolerance && y >= bbox.minY - tolerance && y <= bbox.maxY + tolerance;
    const onBottomEdge = Math.abs(y - bbox.minY) < tolerance && x >= bbox.minX - tolerance && x <= bbox.maxX + tolerance;
    const onTopEdge = Math.abs(y - bbox.maxY) < tolerance && x >= bbox.minX - tolerance && x <= bbox.maxX + tolerance;

    return onLeftEdge || onRightEdge || onBottomEdge || onTopEdge;
  }

  /**
   * Post-process to detect diagonal segments in exterior polygons and add them as internal lines
   *
   * IMPORTANT: This function NO LONGER reconstructs the exterior polygon.
   * After CAD Editor edits, the exterior polygon from contour detection is CORRECT.
   * We only identify diagonals that were detected in assignInternalLinesToParts
   * and already added to internalLines.
   *
   * Previously this function would overwrite the actual polygon with a bounding box rectangle,
   * which caused Part Preview to show wrong geometry after editing.
   */
  private removeDiagonalsFromExteriors(parts: DetectedPart[]): void {
    const TOLERANCE = 1.0;

    for (const part of parts) {
      const bbox = part.boundingBox;
      const exterior = part.exterior;

      if (exterior.length < 3) continue;

      // Get bounding box corners
      const bboxCorners: PointTuple[] = [
        [bbox.minX, bbox.minY],
        [bbox.maxX, bbox.minY],
        [bbox.maxX, bbox.maxY],
        [bbox.minX, bbox.maxY],
      ];

      // Find diagonal segments in exterior polygon (for logging only)
      // We DO NOT modify the exterior polygon anymore - it reflects actual geometry
      const diagonalSegments: Array<{ p1: PointTuple; p2: PointTuple }> = [];

      for (let i = 0; i < exterior.length; i++) {
        const p1 = exterior[i];
        const p2 = exterior[(i + 1) % exterior.length];

        // Check if both points are at bbox corners
        const p1AtCorner = bboxCorners.some(corner => this.pointsEqual(p1, corner, TOLERANCE));
        const p2AtCorner = bboxCorners.some(corner => this.pointsEqual(p2, corner, TOLERANCE));

        if (p1AtCorner && p2AtCorner) {
          // Check if this is a diagonal (not horizontal or vertical)
          const isHorizontal = Math.abs(p1[1] - p2[1]) < TOLERANCE;
          const isVertical = Math.abs(p1[0] - p2[0]) < TOLERANCE;

          if (!isHorizontal && !isVertical) {
            diagonalSegments.push({ p1, p2 });
            console.log(`  Detected diagonal in exterior of Part ${part.id}: (${p1[0].toFixed(1)}, ${p1[1].toFixed(1)}) -> (${p2[0].toFixed(1)}, ${p2[1].toFixed(1)})`);

            // Add as internal line if not already present
            // This diagonal is part of the actual geometry, so we mark it for special rendering
            const alreadyAdded = part.internalLines.some(
              (existing) =>
                (this.pointsEqual(existing.start, p1, TOLERANCE) && this.pointsEqual(existing.end, p2, TOLERANCE)) ||
                (this.pointsEqual(existing.start, p2, TOLERANCE) && this.pointsEqual(existing.end, p1, TOLERANCE))
            );

            if (!alreadyAdded) {
              part.internalLines.push({
                start: p1,
                end: p2,
                entityIndex: -1, // Unknown entity index since it came from polygon
              });
            }
          }
        }
      }

      // Log detected diagonals but DO NOT modify exterior polygon
      // The exterior polygon from contour detection reflects the actual geometry
      if (diagonalSegments.length > 0) {
        console.log(`  Part ${part.id}: Found ${diagonalSegments.length} diagonal(s) in exterior - keeping actual geometry (${exterior.length} vertices)`);
      }
    }
  }

  /**
   * Build original DXF data với entity-to-part mapping
   * Dùng cho Split Preview feature
   */
  private buildOriginalDxfData(
    entities: DxfEntity[],
    parts: DetectedPart[],
    contours: Contour[]
  ): OriginalDxfData {
    // Build mapping từ contour index → entity IDs
    const contourToEntities = new Map<number, string[]>();

    contours.forEach((contour, contourIdx) => {
      const entityIds = contour.entities.map((e, idx) =>
        e.handle ? `handle-${e.handle}` : `entity-${contourIdx}-${idx}`
      );
      contourToEntities.set(contourIdx, entityIds);
    });

    // Build mapping từ part → entity IDs
    const partEntityMapping = new Map<number, string[]>();

    for (const part of parts) {
      const entityIds: string[] = [];

      for (const contourIdx of part.sourceContourIndices) {
        const ids = contourToEntities.get(contourIdx) || [];
        entityIds.push(...ids);
      }

      partEntityMapping.set(part.id, entityIds);

      // Debug logging for mismatch issue
      console.log(`  partEntityMapping: part.id=${part.id}, entityIds count=${entityIds.length}, contourIndices=${part.sourceContourIndices.join(',')}`);

      // Also save to part object for convenience
      part.originalEntityIds = entityIds;
    }

    // Log all mapping keys
    console.log('  partEntityMapping keys:', Array.from(partEntityMapping.keys()));

    // Extract text entities
    const textEntities = this.extractTextEntities(entities);

    // Calculate overall bounding box
    const boundingBox = this.calculateOverallBoundingBox(entities);

    console.log(`  BuildOriginalDxfData: ${entities.length} entities, ${textEntities.length} text entities`);

    return {
      entities,
      textEntities,
      boundingBox,
      partEntityMapping,
    };
  }

  /**
   * Extract TEXT và MTEXT entities từ DXF
   */
  private extractTextEntities(entities: DxfEntity[]): DxfTextEntity[] {
    const textEntities: DxfTextEntity[] = [];

    for (const entity of entities) {
      // Handle TEXT entity (need to cast to any since DxfEntity union doesn't include TEXT)
      const anyEntity = entity as any;

      if (anyEntity.type === 'TEXT') {
        textEntities.push({
          id: anyEntity.handle ? `handle-${anyEntity.handle}` : `text-${textEntities.length}`,
          type: 'TEXT',
          content: this.normalizeText(anyEntity.text || ''),
          rawContent: anyEntity.text || '',
          position: {
            x: anyEntity.startPoint?.x ?? anyEntity.position?.x ?? 0,
            y: anyEntity.startPoint?.y ?? anyEntity.position?.y ?? 0,
          },
          height: anyEntity.textHeight || 2.5,
          rotation: anyEntity.rotation || 0,
          layer: anyEntity.layer || '0',
          hAlign: this.getHAlign(anyEntity.halign),
          vAlign: this.getVAlign(anyEntity.valign),
          style: anyEntity.style || undefined,
          inPaperSpace: anyEntity.inPaperSpace === true,
        });
      }

      if (anyEntity.type === 'MTEXT') {
        textEntities.push({
          id: anyEntity.handle ? `handle-${anyEntity.handle}` : `mtext-${textEntities.length}`,
          type: 'MTEXT',
          content: this.normalizeMText(anyEntity.text || ''),
          rawContent: anyEntity.text || '',
          position: {
            x: anyEntity.position?.x ?? 0,
            y: anyEntity.position?.y ?? 0,
          },
          height: anyEntity.height || 2.5,
          rotation: ((anyEntity.rotation || 0) * 180) / Math.PI, // MTEXT rotation is in radians
          layer: anyEntity.layer || '0',
          hAlign: 'left',
          vAlign: 'top',
          style: anyEntity.style || undefined,
          inPaperSpace: anyEntity.inPaperSpace === true,
        });
      }
    }

    return textEntities;
  }

  /**
   * Normalize TEXT content (replace DXF special codes)
   */
  private normalizeText(text: string): string {
    return text
      .replace(/%%C/gi, 'Ø') // Diameter
      .replace(/%%D/gi, '°') // Degree
      .replace(/%%P/gi, '±') // Plus/minus
      .replace(/\\U\+([0-9A-F]{4})/gi, (_, hex) =>
        String.fromCharCode(parseInt(hex, 16))
      )
      .trim();
  }

  /**
   * Normalize MTEXT content (strip formatting codes)
   */
  private normalizeMText(content: string): string {
    return content
      .replace(/\\P/g, '\n') // Paragraph breaks
      .replace(/\\f[^;]*;/g, '') // Font specs
      .replace(/\\[HCTWQA]\d*\.?\d*[x;]?/gi, '') // Height, color, etc.
      .replace(/\\[LOKlok]/g, '') // Underline, overline
      .replace(/\\S([^;]*);/g, '$1') // Stacked fractions
      .replace(/[{}]/g, '') // Braces
      .replace(/\\~/g, ' ') // Non-breaking space
      .replace(/\\\\/g, '\\') // Escaped backslash
      .replace(/%%C/gi, 'Ø')
      .replace(/%%D/gi, '°')
      .replace(/%%P/gi, '±')
      .replace(/\\U\+([0-9A-F]{4})/gi, (_, hex) =>
        String.fromCharCode(parseInt(hex, 16))
      )
      .trim();
  }

  /**
   * Get horizontal alignment from DXF halign value
   */
  private getHAlign(value?: number): 'left' | 'center' | 'right' {
    switch (value) {
      case 1:
        return 'center';
      case 2:
        return 'right';
      default:
        return 'left';
    }
  }

  /**
   * Get vertical alignment from DXF valign value
   */
  private getVAlign(value?: number): 'baseline' | 'bottom' | 'middle' | 'top' {
    switch (value) {
      case 1:
        return 'bottom';
      case 2:
        return 'middle';
      case 3:
        return 'top';
      default:
        return 'baseline';
    }
  }

  /**
   * Calculate overall bounding box từ all entities
   */
  private calculateOverallBoundingBox(entities: DxfEntity[]): BoundingBox {
    let minX = Infinity,
      minY = Infinity;
    let maxX = -Infinity,
      maxY = -Infinity;

    for (const entity of entities) {
      const points = this.getEntityPoints(entity);
      for (const p of points) {
        if (p.x < minX) minX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.x > maxX) maxX = p.x;
        if (p.y > maxY) maxY = p.y;
      }
    }

    // Handle empty case
    if (minX === Infinity) {
      minX = minY = 0;
      maxX = maxY = 100;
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
   * Get representative points from entity for bounding box calculation
   */
  private getEntityPoints(entity: DxfEntity): Array<{ x: number; y: number }> {
    const anyEntity = entity as any;

    if (anyEntity.vertices) return anyEntity.vertices;
    if (anyEntity.center) {
      const r = anyEntity.radius || 0;
      return [
        { x: anyEntity.center.x - r, y: anyEntity.center.y - r },
        { x: anyEntity.center.x + r, y: anyEntity.center.y + r },
      ];
    }
    if (anyEntity.position) return [anyEntity.position];
    if (anyEntity.startPoint)
      return [anyEntity.startPoint, anyEntity.endPoint].filter(Boolean);
    return [];
  }

  /**
   * Check if a line segment matches any edge of the polygon boundary
   */
  private isLineOnPolygonBoundary(
    lineStart: PointTuple,
    lineEnd: PointTuple,
    polygon: PointTuple[],
    tolerance: number
  ): boolean {
    for (let i = 0; i < polygon.length; i++) {
      const p1 = polygon[i];
      const p2 = polygon[(i + 1) % polygon.length];

      // Check if line matches this edge (in either direction)
      const matchForward =
        this.pointsEqual(lineStart, p1, tolerance) && this.pointsEqual(lineEnd, p2, tolerance);
      const matchBackward =
        this.pointsEqual(lineStart, p2, tolerance) && this.pointsEqual(lineEnd, p1, tolerance);

      if (matchForward || matchBackward) {
        return true;
      }
    }
    return false;
  }

  /**
   * Cluster contours thuộc cùng 1 part
   *
   * Logic: 2 contours thuộc cùng part nếu:
   * - Một cái contains cái kia (exterior-hole relationship)
   *
   * Với yêu cầu "parts tách biệt hoàn toàn", chỉ cần check containment
   */
  private clusterContours(
    contours: ContourWithMetadata[]
  ): ContourWithMetadata[][] {
    if (contours.length <= 1) {
      return contours.length === 1 ? [[contours[0]]] : [];
    }

    const n = contours.length;
    const uf = new UnionFind(n);

    // Build spatial index
    const spatialIndex = SpatialIndex.fromContours(contours);

    // For each contour, find contours it contains or is contained by (or adjacent to)
    for (let i = 0; i < n; i++) {
      const contourA = contours[i];

      // Search with expansion to also catch adjacent/touching bounding boxes
      const candidates = spatialIndex.searchExpanded(contourA.boundingBox, 2.0);

      for (const j of candidates) {
        if (j <= i) continue; // Avoid duplicate checks

        const contourB = contours[j];

        // Check containment or adjacency relationship
        if (this.contoursAreRelated(contourA, contourB)) {
          uf.union(i, j);
        }
      }
    }

    // Group contours by their cluster
    const groups = uf.getGroups();
    const clusters: ContourWithMetadata[][] = [];

    for (const indices of groups.values()) {
      clusters.push(indices.map((i) => contours[i]));
    }

    // Debug: log cluster sizes
    const sortedSizes = clusters.map(c => c.length).sort((a, b) => b - a);
    console.log(`  clusterContours: ${clusters.length} clusters, top sizes: [${sortedSizes.slice(0, 10).join(', ')}]`);
    // Log the largest cluster's contour areas
    if (clusters.length > 0) {
      const largest = clusters.reduce((a, b) => a.length > b.length ? a : b);
      const largeContours = largest.filter(c => c.area > 100000);
      console.log(`  Largest cluster: ${largest.length} contours, ${largeContours.length} large (area>100000)`);
    }

    // Debug: find contours that SHOULD be inside large rects but aren't clustered with them
    const largeRects = contours.filter(c => c.area > 1000000);
    if (largeRects.length > 0) {
      let unclustered = 0;
      const debugLines: string[] = [];
      for (let i = 0; i < n; i++) {
        const c = contours[i];
        if (c.area > 1000000) continue;
        for (const lr of largeRects) {
          if (bboxContains(lr.boundingBox, c.boundingBox)) {
            const lrIdx = contours.indexOf(lr);
            if (!uf.connected(i, lrIdx)) {
              unclustered++;
              if (unclustered <= 10) {
                const pipResult = pointInPolygon(c.polygon[0], lr.polygon);
                debugLines.push(`contour[${i}] origIdx=${c.originalIndex} (${c.boundingBox.width.toFixed(1)}x${c.boundingBox.height.toFixed(1)} at ${c.boundingBox.minX.toFixed(1)},${c.boundingBox.minY.toFixed(1)}) inside largeRect[${lrIdx}] origIdx=${lr.originalIndex} bbox BUT NOT clustered. pointInPolygon(polygon[0]=(${c.polygon[0][0].toFixed(2)}, ${c.polygon[0][1].toFixed(2)}), largeRect)=${pipResult}, largeRect.polygon.length=${lr.polygon.length}, largeRect.polygon[0..3]=${lr.polygon.slice(0,4).map(p => `(${p[0].toFixed(1)},${p[1].toFixed(1)})`).join(' ')}`);
              }
            }
            break;
          }
        }
      }
      if (unclustered > 0) {
        console.log(`  DEBUG: ${unclustered} contours inside large rects but NOT clustered with them`);
        debugLines.forEach(l => console.log(`    ${l}`));
        // Store for external access
        (this as any)._debugUnclusteredInfo = debugLines;
        (this as any)._debugUnclusteredCount = unclustered;
      }
    }

    return clusters;
  }

  /**
   * Check if 2 contours are related (one contains the other, OR they share an edge)
   */
  private contoursAreRelated(
    a: ContourWithMetadata,
    b: ContourWithMetadata
  ): boolean {
    // Check if A contains B
    if (bboxContains(a.boundingBox, b.boundingBox)) {
      if (pointInPolygon(b.polygon[0], a.polygon)) {
        return true;
      }
    }

    // Check if B contains A
    if (bboxContains(b.boundingBox, a.boundingBox)) {
      if (pointInPolygon(a.polygon[0], b.polygon)) {
        return true;
      }
    }

    // Check if A and B are adjacent (share an edge) — only when mergeAdjacentParts is enabled
    if (this.config.mergeAdjacentParts && this.contoursShareEdge(a, b)) {
      return true;
    }

    return false;
  }

  /**
   * Check if 2 contours share an edge (are touching/adjacent)
   *
   * Two contours share an edge when their bounding boxes touch along one axis
   * and overlap substantially on the other axis.
   * This handles the case of 2 sub-rectangles forming a single panel.
   */
  private contoursShareEdge(
    a: ContourWithMetadata,
    b: ContourWithMetadata
  ): boolean {
    const EDGE_TOLERANCE = 1.0; // mm - tolerance for edge touching
    const OVERLAP_RATIO = 0.5; // At least 50% overlap on the shared axis

    const bboxA = a.boundingBox;
    const bboxB = b.boundingBox;

    // Check X-axis adjacency: a.maxX ≈ b.minX or b.maxX ≈ a.minX
    const touchingOnX =
      Math.abs(bboxA.maxX - bboxB.minX) < EDGE_TOLERANCE ||
      Math.abs(bboxB.maxX - bboxA.minX) < EDGE_TOLERANCE;

    if (touchingOnX) {
      // Check Y-axis overlap is substantial
      const overlapMinY = Math.max(bboxA.minY, bboxB.minY);
      const overlapMaxY = Math.min(bboxA.maxY, bboxB.maxY);
      const overlap = overlapMaxY - overlapMinY;

      if (overlap > 0) {
        const smallerHeight = Math.min(bboxA.height, bboxB.height);
        if (smallerHeight > 0 && overlap / smallerHeight >= OVERLAP_RATIO) {
          return true;
        }
      }
    }

    // Check Y-axis adjacency: a.maxY ≈ b.minY or b.maxY ≈ a.minY
    const touchingOnY =
      Math.abs(bboxA.maxY - bboxB.minY) < EDGE_TOLERANCE ||
      Math.abs(bboxB.maxY - bboxA.minY) < EDGE_TOLERANCE;

    if (touchingOnY) {
      // Check X-axis overlap is substantial
      const overlapMinX = Math.max(bboxA.minX, bboxB.minX);
      const overlapMaxX = Math.min(bboxA.maxX, bboxB.maxX);
      const overlap = overlapMaxX - overlapMinX;

      if (overlap > 0) {
        const smallerWidth = Math.min(bboxA.width, bboxB.width);
        if (smallerWidth > 0 && overlap / smallerWidth >= OVERLAP_RATIO) {
          return true;
        }
      }
    }

    return false;
  }

  /**
   * Merge adjacent parts within a cluster into single parts
   *
   * When 2 outer rectangles touch each other (share an edge), they should be
   * treated as 1 panel. This merges them by combining their bounding boxes
   * and collecting all holes.
   */
  private mergeAdjacentParts(parts: DetectedPart[]): DetectedPart[] {
    if (parts.length <= 1) return parts;

    const EDGE_TOLERANCE = 1.0;
    const OVERLAP_RATIO = 0.5;

    const n = parts.length;
    const uf = new UnionFind(n);

    // Find adjacent parts and union them
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        if (this.partsShareEdge(parts[i], parts[j], EDGE_TOLERANCE, OVERLAP_RATIO)) {
          uf.union(i, j);
        }
      }
    }

    // Group parts by their union-find root
    const groups = uf.getGroups();

    // If no merging happened, return as-is
    if (groups.size === n) return parts;

    console.log(`  mergeAdjacentParts: Merging ${n} parts into ${groups.size} groups`);

    const mergedParts: DetectedPart[] = [];

    for (const indices of groups.values()) {
      if (indices.length === 1) {
        // Single part, no merge needed
        mergedParts.push(parts[indices[0]]);
      } else {
        // Merge multiple adjacent parts into one
        const merged = this.doMergeParts(indices.map(i => parts[i]));
        mergedParts.push(merged);
      }
    }

    return mergedParts;
  }

  /**
   * Check if 2 parts share an edge (bounding boxes touch)
   */
  private partsShareEdge(
    a: DetectedPart,
    b: DetectedPart,
    edgeTolerance: number,
    overlapRatio: number
  ): boolean {
    const bboxA = a.boundingBox;
    const bboxB = b.boundingBox;

    // Check X-axis adjacency
    const touchingOnX =
      Math.abs(bboxA.maxX - bboxB.minX) < edgeTolerance ||
      Math.abs(bboxB.maxX - bboxA.minX) < edgeTolerance;

    if (touchingOnX) {
      const overlapMinY = Math.max(bboxA.minY, bboxB.minY);
      const overlapMaxY = Math.min(bboxA.maxY, bboxB.maxY);
      const overlap = overlapMaxY - overlapMinY;
      if (overlap > 0) {
        const smallerHeight = Math.min(bboxA.height, bboxB.height);
        if (smallerHeight > 0 && overlap / smallerHeight >= overlapRatio) {
          return true;
        }
      }
    }

    // Check Y-axis adjacency
    const touchingOnY =
      Math.abs(bboxA.maxY - bboxB.minY) < edgeTolerance ||
      Math.abs(bboxB.maxY - bboxA.minY) < edgeTolerance;

    if (touchingOnY) {
      const overlapMinX = Math.max(bboxA.minX, bboxB.minX);
      const overlapMaxX = Math.min(bboxA.maxX, bboxB.maxX);
      const overlap = overlapMaxX - overlapMinX;
      if (overlap > 0) {
        const smallerWidth = Math.min(bboxA.width, bboxB.width);
        if (smallerWidth > 0 && overlap / smallerWidth >= overlapRatio) {
          return true;
        }
      }
    }

    return false;
  }

  /**
   * Merge multiple adjacent parts into a single part
   * Uses combined bounding box as exterior polygon
   */
  private doMergeParts(parts: DetectedPart[]): DetectedPart {
    // Compute merged bounding box
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    const allHoles: PointTuple[][] = [];
    const allInternalLines: DetectedPart['internalLines'] = [];
    const allSourceIndices: number[] = [];

    for (const part of parts) {
      const bb = part.boundingBox;
      if (bb.minX < minX) minX = bb.minX;
      if (bb.minY < minY) minY = bb.minY;
      if (bb.maxX > maxX) maxX = bb.maxX;
      if (bb.maxY > maxY) maxY = bb.maxY;

      allHoles.push(...part.holes);
      allInternalLines.push(...part.internalLines);
      allSourceIndices.push(...part.sourceContourIndices);
    }

    const mergedBbox: BoundingBox = {
      minX, minY, maxX, maxY,
      width: maxX - minX,
      height: maxY - minY,
    };

    // Build exterior polygon from merged bounding box (CCW rectangle)
    const mergedExterior: PointTuple[] = [
      [minX, minY],
      [maxX, minY],
      [maxX, maxY],
      [minX, maxY],
    ];

    console.log(`    Merged ${parts.length} adjacent parts: ${mergedBbox.width.toFixed(1)} x ${mergedBbox.height.toFixed(1)} mm, ${allHoles.length} holes`);

    return {
      id: 0, // Will be reassigned
      exterior: mergedExterior,
      holes: allHoles,
      internalLines: allInternalLines,
      boundingBox: mergedBbox,
      sourceContourIndices: allSourceIndices,
    };
  }

  /**
   * Merge nested parts (depth=2 "islands inside holes") back into the parent part
   *
   * In CNC cutting context, when a cluster has one large exterior part and
   * several small "island" parts that are geometrically inside it,
   * those islands are features of the same panel, not separate parts.
   * Their exteriors become additional holes of the parent part.
   */
  private mergeNestedPartsIntoParent(parts: DetectedPart[]): DetectedPart[] {
    if (parts.length <= 1) return parts;

    // Find the largest part (by area) as the "parent"
    let parentIdx = 0;
    let maxArea = 0;
    for (let i = 0; i < parts.length; i++) {
      const bb = parts[i].boundingBox;
      const area = bb.width * bb.height;
      if (area > maxArea) {
        maxArea = area;
        parentIdx = i;
      }
    }

    const parent = parts[parentIdx];
    const parentBbox = parent.boundingBox;

    // Find parts that are fully inside the parent's bounding box
    const nestedIndices: number[] = [];
    for (let i = 0; i < parts.length; i++) {
      if (i === parentIdx) continue;
      const childBbox = parts[i].boundingBox;
      // Check if child is fully inside parent bbox
      if (
        childBbox.minX >= parentBbox.minX - 1.0 &&
        childBbox.minY >= parentBbox.minY - 1.0 &&
        childBbox.minX + childBbox.width <= parentBbox.minX + parentBbox.width + 1.0 &&
        childBbox.minY + childBbox.height <= parentBbox.minY + parentBbox.height + 1.0
      ) {
        nestedIndices.push(i);
      }
    }

    if (nestedIndices.length === 0) return parts;

    console.log(`  mergeNestedPartsIntoParent: Absorbing ${nestedIndices.length} nested parts into parent (${parentBbox.width.toFixed(1)}x${parentBbox.height.toFixed(1)})`);

    // Absorb nested parts: they are features of the same panel
    // Their exteriors are NOT holes - they are solid material (islands inside holes)
    // We only need to collect their source contour indices for entity mapping
    for (const idx of nestedIndices) {
      const nested = parts[idx];
      // Collect source contour indices for entity mapping
      parent.sourceContourIndices.push(...nested.sourceContourIndices);
      // Collect internal lines
      parent.internalLines.push(...nested.internalLines);
    }

    // Return only parts that weren't absorbed
    const nestedSet = new Set(nestedIndices);
    return parts.filter((_, i) => !nestedSet.has(i));
  }
}

/**
 * Convenience function để detect parts từ contours
 */
export function detectMultipleParts(
  contours: Contour[],
  polygons: PointTuple[][],
  config?: Partial<MultiPartDetectionConfig>,
  allEntities?: DxfEntity[]
): MultiPartDetectionResult {
  const detector = new MultiPartDetector(config);
  return detector.detect(contours, polygons, allEntities);
}

/**
 * Detect parts with validation (Phase 2)
 * Returns parts with error tracking information
 */
export function detectMultiplePartsWithValidation(
  contours: Contour[],
  polygons: PointTuple[][],
  config?: Partial<MultiPartDetectionConfig>,
  allEntities?: DxfEntity[]
): MultiPartDetectionResultWithErrors {
  // First, do normal detection
  const result = detectMultipleParts(contours, polygons, config, allEntities);

  // Find open contour indices
  const openContourIndices = findOpenContourIndices(contours);
  console.log(`  Validation: Found ${openContourIndices.length} open contours`);

  // Validate all parts
  const validatedParts = validateAllParts(result.parts, contours, openContourIndices);

  // Get validation summary
  const summary = getValidationSummary(validatedParts);
  console.log(`  Validation summary: ${summary.validParts} valid, ${summary.partsWithErrors} with errors, ${summary.partsWithWarnings} with warnings`);

  // Build error/warning part indices
  const errorPartIndices: number[] = [];
  const warningPartIndices: number[] = [];

  validatedParts.forEach((part, index) => {
    if (part.validationStatus === 'has_errors') {
      errorPartIndices.push(index);
    } else if (part.validationStatus === 'has_warnings') {
      warningPartIndices.push(index);
    }
  });

  return {
    parts: validatedParts,
    warnings: result.warnings,
    stats: {
      totalContours: result.stats.totalContours,
      totalParts: result.stats.totalParts,
      partsWithHoles: result.stats.partsWithHoles,
      partsWithErrors: summary.partsWithErrors,
      totalErrors: summary.totalErrors,
      autoFixableCount: summary.totalAutoFixable,
    },
    originalDxfData: result.originalDxfData,
    validationSummary: {
      hasErrors: summary.partsWithErrors > 0,
      hasWarnings: summary.partsWithWarnings > 0,
      errorPartIndices,
      warningPartIndices,
    },
  };
}
