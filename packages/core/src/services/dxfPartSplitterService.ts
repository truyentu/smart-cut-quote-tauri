/**
 * DXF Part Splitter Service
 *
 * Detects and splits multi-part DXF files into separate logical parts.
 * Each part can then have its own configuration (quantity, material, thickness).
 */

import { getFileService } from '../platform';
import {
  parseDxf,
  extractEntities,
  filterEntitiesByType,
  filterOutAnnotationLineTypes,
  getStartPoint,
  getEndPoint,
  isClosedEntity,
} from '../lib/dxf-converter/dxfParser';
import { buildContours } from '../lib/dxf-converter/contourBuilder';
import { detectMultipleParts } from '../lib/dxf-converter/multiPartDetector';
import {
  arcToPoints,
  circleToPoints,
  splineToPoints,
} from '../lib/dxf-converter/geometryUtils';
import type {
  Contour,
  PointTuple,
  DetectedPart,
  DxfEntity,
  DxfLineEntity,
  DxfCircleEntity,
  DxfArcEntity,
  DxfPolylineEntity,
  DxfSplineEntity,
  BoundingBox,
  InternalLine,
  OriginalDxfData,
} from '../lib/dxf-converter/types';
import type { DxfFile } from '../types/quote';

// ============================================================================
// Duplicate Entity Detection & Removal
// ============================================================================

/**
 * Check if two entities have the same geometry
 * Handles LINE, POLYLINE, LWPOLYLINE, CIRCLE, ARC
 */
function areEntitiesGeometricallyEqual(a: DxfEntity, b: DxfEntity, tolerance: number = 0.01): boolean {
  // Must be same type
  if (a.type !== b.type) return false;

  switch (a.type) {
    case 'LINE': {
      const lineA = a as DxfLineEntity;
      const lineB = b as DxfLineEntity;
      if (lineA.vertices.length !== 2 || lineB.vertices.length !== 2) return false;

      // Check both directions (A→B or B→A)
      const sameDirection =
        Math.abs(lineA.vertices[0].x - lineB.vertices[0].x) < tolerance &&
        Math.abs(lineA.vertices[0].y - lineB.vertices[0].y) < tolerance &&
        Math.abs(lineA.vertices[1].x - lineB.vertices[1].x) < tolerance &&
        Math.abs(lineA.vertices[1].y - lineB.vertices[1].y) < tolerance;

      const reversedDirection =
        Math.abs(lineA.vertices[0].x - lineB.vertices[1].x) < tolerance &&
        Math.abs(lineA.vertices[0].y - lineB.vertices[1].y) < tolerance &&
        Math.abs(lineA.vertices[1].x - lineB.vertices[0].x) < tolerance &&
        Math.abs(lineA.vertices[1].y - lineB.vertices[0].y) < tolerance;

      return sameDirection || reversedDirection;
    }

    case 'LWPOLYLINE':
    case 'POLYLINE': {
      const polyA = a as DxfPolylineEntity;
      const polyB = b as DxfPolylineEntity;

      // Must have same vertex count
      if (polyA.vertices.length !== polyB.vertices.length) return false;
      if (polyA.vertices.length === 0) return false;

      // Check if all vertices match (with possible starting point offset for closed polylines)
      const vertexCount = polyA.vertices.length;

      // Try direct match
      let directMatch = true;
      for (let i = 0; i < vertexCount; i++) {
        if (Math.abs(polyA.vertices[i].x - polyB.vertices[i].x) > tolerance ||
            Math.abs(polyA.vertices[i].y - polyB.vertices[i].y) > tolerance) {
          directMatch = false;
          break;
        }
      }
      if (directMatch) return true;

      // For closed polylines, try rotated match (different starting vertex)
      if (polyA.closed || polyB.closed) {
        for (let offset = 1; offset < vertexCount; offset++) {
          let rotatedMatch = true;
          for (let i = 0; i < vertexCount; i++) {
            const j = (i + offset) % vertexCount;
            if (Math.abs(polyA.vertices[i].x - polyB.vertices[j].x) > tolerance ||
                Math.abs(polyA.vertices[i].y - polyB.vertices[j].y) > tolerance) {
              rotatedMatch = false;
              break;
            }
          }
          if (rotatedMatch) return true;
        }
      }

      return false;
    }

    case 'CIRCLE': {
      const circleA = a as DxfCircleEntity;
      const circleB = b as DxfCircleEntity;
      return Math.abs(circleA.center.x - circleB.center.x) < tolerance &&
             Math.abs(circleA.center.y - circleB.center.y) < tolerance &&
             Math.abs(circleA.radius - circleB.radius) < tolerance;
    }

    case 'ARC': {
      const arcA = a as DxfArcEntity;
      const arcB = b as DxfArcEntity;
      return Math.abs(arcA.center.x - arcB.center.x) < tolerance &&
             Math.abs(arcA.center.y - arcB.center.y) < tolerance &&
             Math.abs(arcA.radius - arcB.radius) < tolerance &&
             Math.abs(arcA.startAngle - arcB.startAngle) < 0.1 &&
             Math.abs(arcA.endAngle - arcB.endAngle) < 0.1;
    }

    default:
      return false;
  }
}

/**
 * Remove duplicate entities from array
 * Keeps the first occurrence, removes subsequent duplicates
 *
 * @param entities - Array of DXF entities
 * @param tolerance - Tolerance for geometry comparison (default 0.01mm)
 * @returns Array with duplicates removed and count of removed entities
 */
function removeDuplicateEntities(
  entities: DxfEntity[],
  tolerance: number = 0.01
): { entities: DxfEntity[]; removedCount: number } {
  const result: DxfEntity[] = [];
  let removedCount = 0;

  for (const entity of entities) {
    // Check if this entity is duplicate of any already added
    let isDuplicate = false;

    for (const existing of result) {
      if (areEntitiesGeometricallyEqual(entity, existing, tolerance)) {
        isDuplicate = true;
        removedCount++;
        break;
      }
    }

    if (!isDuplicate) {
      result.push(entity);
    }
  }

  return { entities: result, removedCount };
}

// ============================================================================
// Text Glyph / Annotation Filter
// ============================================================================

/**
 * Minimum bounding box dimension (mm) for a real cutting part.
 * Entities/contours smaller than this are considered text annotations,
 * dimension markers, or other CAD artifacts from SolidWorks/AutoCAD.
 *
 * Rationale: Laser/plasma cut parts are almost always > 15mm.
 * Text glyphs from SolidWorks DXF export are typically 1-11mm.
 */
const MIN_REAL_PART_DIMENSION_MM = 15;

/**
 * Get bounding box dimensions of an entity
 */
function getEntityBoundingBox(entity: DxfEntity): { width: number; height: number } {
  switch (entity.type) {
    case 'LINE': {
      const line = entity as DxfLineEntity;
      const w = Math.abs(line.vertices[1].x - line.vertices[0].x);
      const h = Math.abs(line.vertices[1].y - line.vertices[0].y);
      // LINE length is the diagonal, use it as max dimension proxy
      return { width: w, height: h };
    }
    case 'CIRCLE': {
      const circle = entity as DxfCircleEntity;
      const d = circle.radius * 2;
      return { width: d, height: d };
    }
    case 'ARC': {
      const arc = entity as DxfArcEntity;
      const d = arc.radius * 2;
      return { width: d, height: d };
    }
    case 'LWPOLYLINE':
    case 'POLYLINE': {
      const poly = entity as DxfPolylineEntity;
      if (!poly.vertices || poly.vertices.length === 0) return { width: 0, height: 0 };
      const xs = poly.vertices.map(v => v.x);
      const ys = poly.vertices.map(v => v.y);
      return {
        width: Math.max(...xs) - Math.min(...xs),
        height: Math.max(...ys) - Math.min(...ys),
      };
    }
    case 'SPLINE': {
      const spline = entity as DxfSplineEntity;
      if (!spline.controlPoints || spline.controlPoints.length === 0) return { width: 0, height: 0 };
      const xs = spline.controlPoints.map(v => v.x);
      const ys = spline.controlPoints.map(v => v.y);
      return {
        width: Math.max(...xs) - Math.min(...xs),
        height: Math.max(...ys) - Math.min(...ys),
      };
    }
    default:
      return { width: 0, height: 0 };
  }
}

/**
 * Filter out text glyph entities exported from SolidWorks / AutoCAD.
 *
 * When SolidWorks exports DXF with text annotations (notes, dimensions, etc.),
 * the text characters are converted to tiny closed LWPOLYLINE shapes
 * (typically 1-11mm bounding box). These are NOT real cutting geometry.
 *
 * This filter removes:
 * 1. Self-contained closed entities (CIRCLE, closed LWPOLYLINE) smaller than threshold
 * 2. Open entities (LINE, ARC) smaller than threshold that are NOT connected to larger entities
 *
 * For open entities (LINE, ARC), we only filter if the entity is "isolated" —
 * its endpoints don't connect to any larger entity within tolerance.
 * This prevents removing small LINE/ARC segments that are part of a real part contour.
 */
function filterTextGlyphEntities(
  entities: DxfEntity[],
  minDimension: number = MIN_REAL_PART_DIMENSION_MM,
  connectionTolerance: number = 1.0
): { entities: DxfEntity[]; removedCount: number } {
  // Separate into large entities (definitely keep) and small entities (check further)
  const large: DxfEntity[] = [];
  const small: DxfEntity[] = [];

  for (const entity of entities) {
    const bbox = getEntityBoundingBox(entity);
    const maxDim = Math.max(bbox.width, bbox.height);

    if (maxDim >= minDimension) {
      large.push(entity);
    } else {
      small.push(entity);
    }
  }

  if (small.length === 0) {
    return { entities, removedCount: 0 };
  }

  // For small entities, check if they are self-contained (text glyphs)
  // or connected to large entities (part of a real contour)

  // Collect all endpoints from large entities for connectivity check
  const largeEndpoints: Array<{ x: number; y: number }> = [];
  for (const entity of large) {
    if (!isClosedEntity(entity)) {
      const start = getStartPoint(entity);
      const end = getEndPoint(entity);
      if (start) largeEndpoints.push(start);
      if (end) largeEndpoints.push(end);
    }
  }

  const result: DxfEntity[] = [...large];
  let removedCount = 0;

  for (const entity of small) {
    // Small closed entities could be bolt holes inside a part — keep them
    if (isClosedEntity(entity)) {
      result.push(entity);
      continue;
    }

    // Open small entities (LINE, ARC): check connectivity to large entities
    const start = getStartPoint(entity);
    const end = getEndPoint(entity);
    let connected = false;

    for (const ep of largeEndpoints) {
      const distToStart = Math.sqrt((ep.x - start.x) ** 2 + (ep.y - start.y) ** 2);
      const distToEnd = Math.sqrt((ep.x - end.x) ** 2 + (ep.y - end.y) ** 2);

      if (distToStart < connectionTolerance || distToEnd < connectionTolerance) {
        connected = true;
        break;
      }
    }

    if (connected) {
      // Small but connected to larger geometry → keep (part of a real contour)
      result.push(entity);
    } else {
      // Small and isolated → text glyph → remove
      removedCount++;
    }
  }

  return { entities: result, removedCount };
}

// ============================================================================
// Main Service Functions
// ============================================================================

/**
 * Result of splitting a DXF file into parts
 */
export interface SplitPartResult {
  /** Part index within the original file (array index, stable across re-parsing) */
  partIndex: number;
  /** Detection ID from multiPartDetector (used for partEntityMapping lookup) */
  detectionId: number;
  /** Bounding box of this part */
  boundingBox: BoundingBox;
  /** Number of contours in this part */
  contourCount: number;
  /** Number of holes in this part */
  holeCount: number;
  /** Estimated cut length for this part (mm) */
  estimatedCutLength: number;
  /** Source contour indices */
  sourceContourIndices: number[];
  /** Original entity IDs that belong to this part (Phase 3: for accurate save) */
  originalEntityIds: string[];
  /** Exterior polygon points */
  exteriorPolygon: PointTuple[];
  /** Hole polygons */
  holePolygons: PointTuple[][];
  /** Internal lines (bend lines, centerlines, etc.) */
  internalLines: InternalLine[];
}

/**
 * Result of analyzing a DXF file for multi-part splitting
 */
export interface DxfAnalysisResult {
  /** Whether the file contains multiple parts */
  isMultiPart: boolean;
  /** Total number of parts detected */
  partCount: number;
  /** Individual part details */
  parts: SplitPartResult[];
  /** Any warnings during analysis */
  warnings: string[];
  /** Original file path */
  originalFilePath: string;
  /** Original file name */
  originalFileName: string;
  /** Original DXF data for split preview (entities, text, etc.) */
  originalDxfData?: OriginalDxfData;
  /** Whether file has open contours (cannot be processed) */
  hasOpenContours?: boolean;
}

/**
 * Analyze a DXF file to detect multiple parts
 */
export async function analyzeDxfForParts(filePath: string): Promise<DxfAnalysisResult> {
  const fileName = filePath.split(/[/\\]/).pop() || filePath;

  try {
    // Read file content
    const content = await getFileService().readTextFile(filePath);

    // Parse DXF
    const parseResult = parseDxf(content);
    if (!parseResult.success || !parseResult.data) {
      throw new Error(parseResult.error || 'Failed to parse DXF');
    }

    // Extract entities
    const allEntities = extractEntities(parseResult.data);
    if (allEntities.length === 0) {
      return {
        isMultiPart: false,
        partCount: 0,
        parts: [],
        warnings: ['No entities found in DXF file'],
        originalFilePath: filePath,
        originalFileName: fileName,
      };
    }

    // Filter to supported geometry types only
    const supportedTypes = ['LINE', 'CIRCLE', 'ARC', 'LWPOLYLINE', 'POLYLINE', 'SPLINE'];
    const typeFilteredEntities = filterEntitiesByType(allEntities, supportedTypes);

    // Filter out annotation line types
    const filteredEntities = filterOutAnnotationLineTypes(typeFilteredEntities);

    // Remove duplicate entities (same geometry drawn multiple times)
    const { entities: dedupedEntities, removedCount } = removeDuplicateEntities(filteredEntities, 0.01);
    if (removedCount > 0) {
      console.log(`🔧 Removed ${removedCount} duplicate entities from ${fileName}`);
    }

    // Filter out text glyph entities (SolidWorks/AutoCAD text exported as tiny polylines)
    const { entities, removedCount: textGlyphCount } = filterTextGlyphEntities(dedupedEntities);
    if (textGlyphCount > 0) {
      console.log(`🔤 Filtered out ${textGlyphCount} text glyph entities from ${fileName} (< ${MIN_REAL_PART_DIMENSION_MM}mm)`);
    }

    if (entities.length === 0) {
      return {
        isMultiPart: false,
        partCount: 0,
        parts: [],
        warnings: ['No supported geometry entities found'],
        originalFilePath: filePath,
        originalFileName: fileName,
      };
    }

    // Build contours
    const rawContours = buildContours(entities, {
      tolerance: 1.0,
      autoClose: true,
      minContourLength: 1,
      separateClosedEntities: true,
    });

    // Post-filter: remove contours that are too small to be real parts
    // This catches any remaining text glyph contours that survived entity-level filtering
    // (e.g., text ARCs that connected with text LINEs to form tiny contours)
    const contours = rawContours.filter((contour) => {
      const bb = contour.boundingBox;
      const maxDim = Math.max(bb.width, bb.height);
      if (maxDim < MIN_REAL_PART_DIMENSION_MM) {
        // Keep small single closed contours — they could be bolt holes
        if (contour.single && contour.closed) {
          return true;
        }
        console.log(
          `🔤 Filtered out small contour: ${bb.width.toFixed(1)}x${bb.height.toFixed(1)}mm, ${contour.entities.length} entities (text glyph)`
        );
        return false;
      }
      return true;
    });

    if (rawContours.length !== contours.length) {
      console.log(
        `🔤 Removed ${rawContours.length - contours.length} small contours (text glyphs), ${contours.length} real contours remain`
      );
    }

    console.log(`📐 analyzeDxfForParts "${fileName}": rawContours=${rawContours.length}, afterFilter=${contours.length}`);
    const contourSummary = contours.map((c, i) => ({
      i, closed: c.closed, single: c.single,
      w: parseFloat(c.boundingBox.width.toFixed(1)), h: parseFloat(c.boundingBox.height.toFixed(1)),
      minX: parseFloat(c.boundingBox.minX.toFixed(1)), minY: parseFloat(c.boundingBox.minY.toFixed(1)),
      entities: c.entities.length,
    }));
    console.log(`📐 Contour summary:`, contourSummary);

    // Write debug log to file
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      const logPath = `E:/DEV_CONTEXT_PROJECTs/smart-cut-quote-tauri/debug_output/contour_debug_${Date.now()}.json`;
      const logData = {
        fileName, rawContours: rawContours.length, afterFilter: contours.length,
        contours: contourSummary,
      };
      await invoke('write_debug_log', { path: logPath, content: JSON.stringify(logData, null, 2) });
      console.log(`📝 Debug log written to: ${logPath}`);
    } catch (e) {
      console.warn('Could not write debug log:', e);
    }

    if (contours.length === 0) {
      return {
        isMultiPart: false,
        partCount: 0,
        parts: [],
        warnings: ['No closed contours found'],
        originalFilePath: filePath,
        originalFileName: fileName,
      };
    }

    // CHECK FOR OPEN CONTOURS - warn but do NOT block splitting
    // Open contours are often decorative cut paths (slots, patterns) that are intentionally open
    // detectMultipleParts() already filters to closed contours only, so splitting still works
    const openContourIndices: number[] = [];
    for (let i = 0; i < contours.length; i++) {
      if (!contours[i].closed) {
        openContourIndices.push(i);
      }
    }

    if (openContourIndices.length > 0) {
      console.warn(
        `⚠️ File "${fileName}" has ${openContourIndices.length} open contour(s) - will skip them and split from closed contours only.`
      );
    }

    // Convert contours to polygons
    const polygons = contours.map((contour) => contourToPolygon(contour, 32, 100));

    // Detect multiple parts (pass entities to detect internal lines)
    const detectionResult = detectMultipleParts(
      contours,
      polygons,
      {
        connectionTolerance: 1.0,
        partSeparationGap: 0.1,
        curveSegments: 32,
        rejectIfHasOpenContours: false, // open contours are decorative paths, don't block splitting
      },
      entities // Pass all entities to find internal lines
    );

    // Write detection result debug log
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      const logPath = `E:/DEV_CONTEXT_PROJECTs/smart-cut-quote-tauri/debug_output/detection_debug_${Date.now()}.json`;
      const logData = {
        fileName,
        totalParts: detectionResult.parts.length,
        parts: detectionResult.parts.map((p, i) => ({
          id: p.id,
          idx: i,
          bbox: p.boundingBox,
          holesCount: p.holes.length,
          sourceContourIndices: p.sourceContourIndices,
          exteriorPointCount: p.exterior.length,
        })),
        warnings: detectionResult.warnings.slice(0, 20),
        stats: detectionResult.stats,
        _debugUnclusteredInfo: (detectionResult as any)?._debugUnclusteredInfo,
        _debugUnclusteredCount: (detectionResult as any)?._debugUnclusteredCount,
      };
      await invoke('write_debug_log', { path: logPath, content: JSON.stringify(logData, null, 2) });
      console.log(`📝 Detection debug log written to: ${logPath}`);
    } catch (e) {
      console.warn('Could not write detection debug log:', e);
    }

    // Convert detected parts to split results
    // Note: part.id (detection ID) is stored in detectionId for partEntityMapping lookup
    // partIndex uses array index for stable IDs across re-parsing
    const parts: SplitPartResult[] = detectionResult.parts.map((part, arrayIndex) => ({
      partIndex: arrayIndex, // Use array index for stable matching when re-parsing
      detectionId: part.id, // Store original detection ID for partEntityMapping lookup
      boundingBox: part.boundingBox,
      contourCount: 1 + part.holes.length,
      holeCount: part.holes.length,
      estimatedCutLength: estimatePartCutLength(part),
      sourceContourIndices: part.sourceContourIndices,
      // Phase 3: Include original entity IDs for accurate save
      originalEntityIds: part.originalEntityIds || [],
      exteriorPolygon: part.exterior,
      holePolygons: part.holes,
      internalLines: part.internalLines,
    }));

    // Debug log
    console.log('analyzeDxfForParts result:', {
      filePath,
      isMultiPart: parts.length > 1,
      partCount: parts.length,
      hasOriginalDxfData: !!detectionResult.originalDxfData,
      originalDxfDataEntities: detectionResult.originalDxfData?.entities?.length,
    });

    return {
      isMultiPart: parts.length > 1,
      partCount: parts.length,
      parts,
      warnings: detectionResult.warnings,
      originalFilePath: filePath,
      originalFileName: fileName,
      originalDxfData: detectionResult.originalDxfData,
    };
  } catch (error) {
    console.error('Error analyzing DXF for parts:', error);
    return {
      isMultiPart: false,
      partCount: 0,
      parts: [],
      warnings: [error instanceof Error ? error.message : String(error)],
      originalFilePath: filePath,
      originalFileName: fileName,
    };
  }
}

/**
 * Create DxfFile entries for each part in a multi-part DXF
 */
export function createDxfFilesFromParts(
  analysis: DxfAnalysisResult,
  baseId: string
): DxfFile[] {
  // If file has open contours, return as single file with error status
  if (analysis.hasOpenContours) {
    return [
      {
        id: baseId,
        name: analysis.originalFileName,
        path: analysis.originalFilePath,
        size: 0,
        quantity: 1,
        operations: [],
        status: 'error',
        selected: true,
        hasOpenContours: true,
        metadata: undefined,
      },
    ];
  }

  if (analysis.partCount <= 1) {
    // Single part - return as-is with original file info
    const part = analysis.parts[0];
    return [
      {
        id: baseId,
        name: analysis.originalFileName,
        path: analysis.originalFilePath,
        size: 0,
        quantity: 1,
        operations: [],
        status: 'pending',
        selected: true,
        metadata: part
          ? {
              cutLength: part.estimatedCutLength,
              pierceCount: 1 + part.holeCount,
              area: part.boundingBox.width * part.boundingBox.height,
              dimensions: {
                width: part.boundingBox.width,
                height: part.boundingBox.height,
              },
              holeDetails: getHoleDetails(part.holePolygons),
            }
          : undefined,
      },
    ];
  }

  // Multiple parts - create separate DxfFile for each
  // IMPORTANT: Use array index (not detection ID) for consistent partIndex
  // This ensures parts maintain stable IDs across re-parsing
  return analysis.parts.map((part, arrayIndex) => {
    // Use array index + 1 for display number (stable across re-parsing)
    const partNumber = arrayIndex + 1;
    const baseName = analysis.originalFileName.replace(/\.dxf$/i, '');

    return {
      id: `${baseId}-part${partNumber}`,
      name: `${baseName}_Part${partNumber}.dxf`,
      path: analysis.originalFilePath,
      size: 0,
      quantity: 1,
      operations: [],
      status: 'pending',
      selected: true,
      // Multi-part fields
      originalFilePath: analysis.originalFilePath,
      partIndex: arrayIndex, // Use array index for stable partIndex across re-parsing
      detectionId: part.detectionId, // Detection ID for partEntityMapping lookup
      sourceContourIndices: part.sourceContourIndices,
      // Phase 3: Include original entity IDs for accurate save
      originalEntityIds: part.originalEntityIds,
      isFromMultiPart: true,
      parentFileId: baseId,
      // Store polygon data for rendering
      partPolygon: {
        exterior: part.exteriorPolygon,
        holes: part.holePolygons,
        internalLines: part.internalLines,
        boundingBox: part.boundingBox,
      },
      metadata: {
        cutLength: part.estimatedCutLength,
        pierceCount: 1 + part.holeCount,
        area: part.boundingBox.width * part.boundingBox.height,
        dimensions: {
          width: part.boundingBox.width,
          height: part.boundingBox.height,
        },
        holeDetails: getHoleDetails(part.holePolygons),
      },
    } as DxfFile;
  });
}

/**
 * Process uploaded DXF files and split multi-part files
 */
export async function processAndSplitDxfFiles(
  filePaths: string[]
): Promise<{
  files: DxfFile[];
  analysisResults: Map<string, DxfAnalysisResult>;
}> {
  const files: DxfFile[] = [];
  const analysisResults = new Map<string, DxfAnalysisResult>();

  for (const filePath of filePaths) {
    const baseId = `file-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;

    // Analyze DXF for multi-part
    const analysis = await analyzeDxfForParts(filePath);
    analysisResults.set(filePath, analysis);

    // Create DxfFile entries
    const dxfFiles = createDxfFilesFromParts(analysis, baseId);
    files.push(...dxfFiles);

    // Log results
    if (analysis.isMultiPart) {
      console.log(
        `📦 Split "${analysis.originalFileName}" into ${analysis.partCount} parts`
      );
    }
  }

  return { files, analysisResults };
}

// ============================================================================
// Helper Functions
// ============================================================================

/**
 * Convert contour to polygon points
 */
function contourToPolygon(
  contour: Contour,
  arcSegments: number,
  splineSegments: number
): PointTuple[] {
  const points: PointTuple[] = [];

  for (const entity of contour.entities) {
    const entityPoints = entityToPoints(entity, arcSegments, splineSegments);
    points.push(...entityPoints);
  }

  // Remove duplicate consecutive points
  return removeDuplicatePoints(points);
}

/**
 * Convert entity to points
 */
function entityToPoints(
  entity: DxfEntity,
  arcSegments: number,
  splineSegments: number
): PointTuple[] {
  const points: PointTuple[] = [];

  switch (entity.type) {
    case 'LINE': {
      const lineEntity = entity as DxfLineEntity;
      points.push([lineEntity.vertices[0].x, lineEntity.vertices[0].y]);
      points.push([lineEntity.vertices[1].x, lineEntity.vertices[1].y]);
      break;
    }

    case 'CIRCLE': {
      const circleEntity = entity as DxfCircleEntity;
      const circlePoints = circleToPoints(circleEntity, arcSegments);
      points.push(...circlePoints);
      break;
    }

    case 'ARC': {
      const arcEntity = entity as DxfArcEntity;
      const arcPoints = arcToPoints(arcEntity, arcSegments);
      points.push(...arcPoints);
      break;
    }

    case 'LWPOLYLINE':
    case 'POLYLINE': {
      const polyEntity = entity as DxfPolylineEntity;
      for (const vertex of polyEntity.vertices) {
        points.push([vertex.x, vertex.y]);
      }
      break;
    }

    case 'SPLINE': {
      const splineEntity = entity as DxfSplineEntity;
      const splinePoints = splineToPoints(splineEntity, splineSegments);
      points.push(...splinePoints);
      break;
    }
  }

  return points;
}

/**
 * Remove duplicate consecutive points
 */
function removeDuplicatePoints(points: PointTuple[], tolerance = 0.001): PointTuple[] {
  if (points.length === 0) return [];

  const result: PointTuple[] = [points[0]];

  for (let i = 1; i < points.length; i++) {
    const prev = result[result.length - 1];
    const curr = points[i];
    const dist = Math.sqrt(Math.pow(curr[0] - prev[0], 2) + Math.pow(curr[1] - prev[1], 2));

    if (dist > tolerance) {
      result.push(curr);
    }
  }

  return result;
}

/**
 * Estimate cut length for a part
 */
function estimatePartCutLength(part: DetectedPart): number {
  let totalLength = 0;

  // Calculate exterior perimeter
  totalLength += calculatePolygonPerimeter(part.exterior);

  // Calculate hole perimeters
  for (const hole of part.holes) {
    totalLength += calculatePolygonPerimeter(hole);
  }

  return Math.round(totalLength * 100) / 100;
}

/**
 * Get hole details (perimeter) for each hole in a part
 */
function getHoleDetails(holes: PointTuple[][]): { perimeter: number }[] {
  return holes.map(hole => ({
    perimeter: Math.round(calculatePolygonPerimeter(hole) * 100) / 100,
  }));
}

/**
 * Calculate polygon perimeter
 */
export function calculatePolygonPerimeter(polygon: PointTuple[]): number {
  if (polygon.length < 2) return 0;

  let perimeter = 0;
  for (let i = 0; i < polygon.length; i++) {
    const p1 = polygon[i];
    const p2 = polygon[(i + 1) % polygon.length];
    perimeter += Math.sqrt(Math.pow(p2[0] - p1[0], 2) + Math.pow(p2[1] - p1[1], 2));
  }

  return perimeter;
}

/**
 * Analyze DXF content string for multiple parts (no file system access needed).
 * Identical logic to analyzeDxfForParts but accepts content directly.
 * Use this in web/browser environments where file paths are not available.
 */
export async function analyzeDxfContentForParts(
  content: string,
  fileName: string = 'unknown.dxf'
): Promise<DxfAnalysisResult> {
  try {
    const parseResult = parseDxf(content);
    if (!parseResult.success || !parseResult.data) {
      throw new Error(parseResult.error || 'Failed to parse DXF');
    }

    const allEntities = extractEntities(parseResult.data);
    if (allEntities.length === 0) {
      return { isMultiPart: false, partCount: 0, parts: [], warnings: ['No entities found in DXF file'], originalFilePath: fileName, originalFileName: fileName };
    }

    const supportedTypes = ['LINE', 'CIRCLE', 'ARC', 'LWPOLYLINE', 'POLYLINE', 'SPLINE'];
    const typeFilteredEntities = filterEntitiesByType(allEntities, supportedTypes);
    const filteredEntities = filterOutAnnotationLineTypes(typeFilteredEntities);
    const { entities: dedupedEntities, removedCount } = removeDuplicateEntities(filteredEntities, 0.01);
    if (removedCount > 0) console.log(`🔧 Removed ${removedCount} duplicate entities from ${fileName}`);

    const { entities, removedCount: textGlyphCount } = filterTextGlyphEntities(dedupedEntities);
    if (textGlyphCount > 0) console.log(`🔤 Filtered out ${textGlyphCount} text glyph entities from ${fileName}`);

    if (entities.length === 0) {
      return { isMultiPart: false, partCount: 0, parts: [], warnings: ['No supported geometry entities found'], originalFilePath: fileName, originalFileName: fileName };
    }

    const rawContours = buildContours(entities, { tolerance: 1.0, autoClose: true, minContourLength: 1, separateClosedEntities: true });
    const contours = rawContours.filter((contour) => {
      const bb = contour.boundingBox;
      const maxDim = Math.max(bb.width, bb.height);
      if (maxDim < MIN_REAL_PART_DIMENSION_MM) {
        // Keep small single closed contours — they could be bolt holes
        if (contour.single && contour.closed) {
          return true;
        }
        return false;
      }
      return true;
    });

    if (contours.length === 0) {
      return { isMultiPart: false, partCount: 0, parts: [], warnings: ['No closed contours found'], originalFilePath: fileName, originalFileName: fileName };
    }

    const openContourIndices: number[] = [];
    for (let i = 0; i < contours.length; i++) {
      if (!contours[i].closed) openContourIndices.push(i);
    }
    if (openContourIndices.length > 0) {
      console.warn(`⚠️ "${fileName}" has ${openContourIndices.length} open contour(s) - will skip them and split from closed contours only.`);
    }

    const polygons = contours.map((contour) => contourToPolygon(contour, 32, 100));
    const detectionResult = detectMultipleParts(contours, polygons, { connectionTolerance: 1.0, partSeparationGap: 0.1, curveSegments: 32, rejectIfHasOpenContours: false }, entities);

    const parts: SplitPartResult[] = detectionResult.parts.map((part, arrayIndex) => ({
      partIndex: arrayIndex,
      detectionId: part.id,
      boundingBox: part.boundingBox,
      contourCount: 1 + part.holes.length,
      holeCount: part.holes.length,
      estimatedCutLength: estimatePartCutLength(part),
      sourceContourIndices: part.sourceContourIndices,
      originalEntityIds: part.originalEntityIds || [],
      exteriorPolygon: part.exterior,
      holePolygons: part.holes,
      internalLines: part.internalLines,
    }));

    return {
      isMultiPart: parts.length > 1,
      partCount: parts.length,
      parts,
      warnings: detectionResult.warnings,
      originalFilePath: fileName,
      originalFileName: fileName,
      originalDxfData: detectionResult.originalDxfData,
    };
  } catch (error) {
    console.error('Error analyzing DXF content for parts:', error);
    return {
      isMultiPart: false, partCount: 0, parts: [],
      warnings: [error instanceof Error ? error.message : String(error)],
      originalFilePath: fileName, originalFileName: fileName,
    };
  }
}

export default {
  analyzeDxfForParts,
  analyzeDxfContentForParts,
  createDxfFilesFromParts,
  processAndSplitDxfFiles,
};
