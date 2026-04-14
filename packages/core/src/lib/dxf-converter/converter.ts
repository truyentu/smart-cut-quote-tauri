/**
 * Main DXF to JSON Converter
 *
 * Orchestrates the entire conversion process:
 * 1. Parse DXF content
 * 2. Extract entities
 * 3. Build contours
 * 4. Convert to polygon points
 * 5. Detect exterior vs holes
 * 6. Format as sparroWASM JSON
 */

import {
  parseDxf,
  extractEntities,
  validateDxf,
  filterEntitiesByType,
  filterOutAnnotationLineTypes,
  filterOutAnnotationLayers,
  getStartPoint,
  getEndPoint,
  isClosedEntity,
} from './dxfParser';
import { buildContours, validateContours } from './contourBuilder';
import {
  arcToPoints,
  circleToPoints,
  splineToPoints,
  calculateBoundingBox,
} from './geometryUtils';
import { formatSparrowJson, validateSparrowJson } from './jsonFormatter';
import { detectMultipleParts } from './multiPartDetector';
import type {
  DxfConverterOptions,
  ConversionResult,
  ConversionError,
  ConversionWarning,
  DxfFileInput,
  NestingInputItem,
  PointTuple,
  Contour,
  DxfEntity,
  DxfLineEntity,
  DxfCircleEntity,
  DxfArcEntity,
  DxfPolylineEntity,
  DxfEllipseEntity,
  DxfSplineEntity,
  PolygonValidationResult,
} from './types';

// ============================================================================
// Text Glyph / Annotation Entity Filtering
// ============================================================================

/**
 * Minimum dimension (mm) for a real cutting part.
 * Laser/plasma cut parts are almost always > 15mm.
 * Text glyphs from SolidWorks/AutoCAD DXF export are typically 1-11mm.
 */
const MIN_REAL_PART_DIMENSION_MM = 15;

/**
 * Get bounding box dimensions of a single entity
 */
function getEntityBboxDimensions(entity: DxfEntity): { width: number; height: number } {
  switch (entity.type) {
    case 'LINE': {
      const line = entity as DxfLineEntity;
      return {
        width: Math.abs(line.vertices[0].x - line.vertices[1].x),
        height: Math.abs(line.vertices[0].y - line.vertices[1].y),
      };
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
 * When CAD exports DXF with text annotations (notes, dimensions, etc.),
 * text characters are converted to tiny closed LWPOLYLINE shapes
 * (typically 1-11mm bounding box). These are NOT real cutting geometry.
 *
 * Removes:
 * 1. Self-contained closed entities smaller than threshold
 * 2. Open entities smaller than threshold that are NOT connected to larger entities
 */
function filterTextGlyphEntities(
  entities: DxfEntity[],
  minDimension: number = MIN_REAL_PART_DIMENSION_MM,
  connectionTolerance: number = 1.0
): { entities: DxfEntity[]; removedCount: number } {
  const large: DxfEntity[] = [];
  const small: DxfEntity[] = [];

  for (const entity of entities) {
    const bbox = getEntityBboxDimensions(entity);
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
    // Small closed entities could be bolt holes inside a part — keep them.
    // The containment analyzer will classify them as holes (inside exterior)
    // or standalone parts (outside exterior, rejected later by MIN_PART_AREA_MM2).
    if (isClosedEntity(entity)) {
      result.push(entity);
      continue;
    }

    // Open small entities: check connectivity to large entities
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
      result.push(entity); // Small but connected to larger geometry → keep
    } else {
      removedCount++; // Small and isolated → text glyph → remove
    }
  }

  return { entities: result, removedCount };
}

// ============================================================================
// Main Converter
// ============================================================================

/**
 * Convert multiple DXF files to sparroWASM JSON format
 */
export async function convertDxfToJson(
  files: DxfFileInput[],
  settings: DxfConverterOptions = {}
): Promise<ConversionResult> {
  const defaultSettings: Required<DxfConverterOptions> = {
    stripHeight: 6000,
    spacing: 5,
    arcSegments: 32,
    splineSegments: 100,
    allowRotations: true,
    tolerance: 1.0, // Increased tolerance for better connection detection
    autoClose: true,
    problemName: 'dxf_conversion',
  };

  const config = { ...defaultSettings, ...settings };

  const items: NestingInputItem[] = [];
  const errors: ConversionError[] = [];
  const warnings: ConversionWarning[] = [];

  // Process each DXF file
  for (let i = 0; i < files.length; i++) {
    const fileObj = files[i];
    const file = fileObj;
    const quantity = fileObj.quantity || 1;

    try {
      console.log(
        `Processing file ${i + 1}/${files.length}: ${file.name} (quantity: ${quantity})`
      );

      // Step 1: Parse DXF
      const parseResult = parseDxf(file.content);

      if (!parseResult.success || !parseResult.data) {
        errors.push({
          file: file.name,
          stage: 'parsing',
          message: parseResult.error || 'Unknown parsing error',
        });
        continue;
      }

      const dxf = parseResult.data;

      // Step 2: Validate DXF
      const validation = validateDxf(dxf);

      if (!validation.valid) {
        errors.push({
          file: file.name,
          stage: 'validation',
          message: validation.errors.join('; '),
        });
        continue;
      }

      if (validation.warnings && validation.warnings.length > 0) {
        warnings.push(
          ...validation.warnings.map((w) => ({
            file: file.name,
            message: w,
          }))
        );
      }

      // Step 3: Extract entities
      const allEntities = extractEntities(dxf);

      // Filter to supported types only
      const supportedTypes = [
        'LINE',
        'CIRCLE',
        'ARC',
        'LWPOLYLINE',
        'POLYLINE',
        'SPLINE',
      ];
      const typeFilteredEntities = filterEntitiesByType(allEntities, supportedTypes);

      // Filter out entities on annotation/text/dimension layers
      const layerFilteredEntities = filterOutAnnotationLayers(typeFilteredEntities);

      // Filter out annotation line types (centerlines, hidden lines, etc.)
      // These are not actual geometry, just drafting annotations
      const lineTypeFiltered = filterOutAnnotationLineTypes(layerFilteredEntities);

      // Filter out text glyph entities (exploded text from SolidWorks/AutoCAD)
      const { entities: entities, removedCount: textGlyphCount } = filterTextGlyphEntities(lineTypeFiltered);
      if (textGlyphCount > 0) {
        console.log(`  Filtered out ${textGlyphCount} text glyph entities from ${file.name} (< ${MIN_REAL_PART_DIMENSION_MM}mm)`);
        warnings.push({
          file: file.name,
          message: `Removed ${textGlyphCount} small entities likely to be text/annotations (< ${MIN_REAL_PART_DIMENSION_MM}mm)`,
        });
      }

      console.log(`  Entities: ${entities.length} (${typeFilteredEntities.length} after type filter, ${allEntities.length} total)`);

      // Debug: log entity types and their lineTypes
      console.log('  === Entities after filtering ===');
      entities.forEach((e, idx) => {
        const lt = (e as { lineType?: string }).lineType || 'undefined';
        console.log(`    [${idx}] ${e.type} (lineType: ${lt})`);
      });
      console.log('  === End entities ===');

      if (entities.length === 0) {
        errors.push({
          file: file.name,
          stage: 'extraction',
          message: 'No supported entities found',
        });
        continue;
      }

      // Step 4: Build contours
      const rawContours = buildContours(entities, {
        tolerance: config.tolerance || 0.5,
        autoClose: config.autoClose,
        minContourLength: 1,
      });

      // Post-filter: remove contours that are too small to be real parts
      // But keep small single closed contours (CIRCLEs) — they could be bolt holes
      // The containment analyzer will classify them as holes if inside an exterior
      const contours = rawContours.filter((contour) => {
        const bb = contour.boundingBox;
        const maxDim = Math.max(bb.width, bb.height);
        if (maxDim < MIN_REAL_PART_DIMENSION_MM) {
          // Keep single closed entities (CIRCLE, closed POLYLINE) — potential holes
          if (contour.single && contour.closed) {
            console.log(
              `  Keeping small closed contour: ${bb.width.toFixed(1)}x${bb.height.toFixed(1)}mm (potential hole)`
            );
            return true;
          }
          console.log(
            `  Filtered out small contour: ${bb.width.toFixed(1)}x${bb.height.toFixed(1)}mm, ${contour.entities.length} entities (text glyph)`
          );
          return false;
        }
        return true;
      });

      if (rawContours.length !== contours.length) {
        const removed = rawContours.length - contours.length;
        console.log(`  Contour filter: removed ${removed} small contours (< ${MIN_REAL_PART_DIMENSION_MM}mm)`);
      }

      console.log(`  Contours: ${contours.length}`);

      // Validate contours
      const contourValidation = validateContours(contours);

      if (!contourValidation.valid) {
        errors.push({
          file: file.name,
          stage: 'contour building',
          message: contourValidation.errors.join('; '),
        });
        continue;
      }

      if (contourValidation.warnings.length > 0) {
        warnings.push(
          ...contourValidation.warnings.map((w) => ({
            file: file.name,
            message: w,
          }))
        );
      }

      // Step 5: Convert contours to polygon points
      const polygons = contours.map((contour) =>
        contourToPolygon(contour, config.arcSegments, config.splineSegments)
      );

      // Step 6: Detect multiple parts using new multi-part detection algorithm
      const detectionResult = detectMultipleParts(contours, polygons, {
        connectionTolerance: config.tolerance,
        partSeparationGap: 0.1,
        curveSegments: config.arcSegments,
      });

      // Log detection warnings
      if (detectionResult.warnings.length > 0) {
        warnings.push(
          ...detectionResult.warnings.map((w) => ({
            file: file.name,
            message: w,
          }))
        );
      }

      console.log(
        `  Multi-part detection: ${detectionResult.stats.totalParts} parts found (${detectionResult.stats.partsWithHoles} with holes)`
      );

      // Check if any parts were detected
      if (detectionResult.parts.length === 0) {
        errors.push({
          file: file.name,
          stage: 'multi-part detection',
          message: 'No valid parts detected in file',
        });
        continue;
      }

      // Step 7: Create items for each detected part
      // IMPORTANT: Use items.length as ID to ensure consecutive IDs starting from 0
      // jagua-rs requires: "All items should have consecutive IDs starting from 0"
      let partsAddedFromFile = 0;

      // Minimum part area threshold (mm²)
      // Parts smaller than this are likely text/annotations exploded into geometry
      // 10mm² = ~3.2mm x 3.2mm - too small to be a real cutting part
      const MIN_PART_AREA_MM2 = 10.0;

      for (const part of detectionResult.parts) {
        // Step 6.5a: Filter out text-like tiny parts
        if (part.boundingBox) {
          const bbWidth = part.boundingBox.maxX - part.boundingBox.minX;
          const bbHeight = part.boundingBox.maxY - part.boundingBox.minY;
          const bbArea = bbWidth * bbHeight;

          if (bbArea < MIN_PART_AREA_MM2) {
            console.log(
              `  Part ${part.id} skipped: bounding box area ${bbArea.toFixed(2)}mm² < ${MIN_PART_AREA_MM2}mm² (likely text/annotation)`
            );
            warnings.push({
              file: file.name,
              message: `Part ${part.id} skipped: too small (${bbWidth.toFixed(1)}×${bbHeight.toFixed(1)}mm, area=${bbArea.toFixed(1)}mm²) - likely text or annotation`,
            });
            continue;
          }
        }

        // Step 6.5b: Validate polygon for degenerate cases
        const polygonValidation = validatePolygon(part.exterior, file.name);

        if (polygonValidation.warnings.length > 0) {
          warnings.push(
            ...polygonValidation.warnings.map((w) => ({
              file: file.name,
              message: `Part ${part.id}: ${w}`,
            }))
          );
        }

        if (!polygonValidation.valid) {
          warnings.push({
            file: file.name,
            message: `Part ${part.id} skipped: ${polygonValidation.errors.join('; ')}`,
          });
          continue;
        }

        const item: NestingInputItem = {
          id: items.length, // Use current array length as ID (0, 1, 2, ...)
          quantity: quantity,
          shape: {
            exterior: part.exterior,
            interiors: part.holes,
          },
          allowed_rotations: config.allowRotations ? [0, 90, 180, 270] : [0],
          metadata: {
            filename: file.name,
            partIndex: part.id,
            originalEntityCount: allEntities.length,
            contourCount: contours.length,
            sourceContourIndices: part.sourceContourIndices,
            boundingBox: part.boundingBox,
          },
        };

        items.push(item);
        partsAddedFromFile++;
      }

      console.log(
        `  ✓ Successfully converted ${file.name}: ${partsAddedFromFile} part(s) added`
      );
    } catch (error) {
      console.error(`Error processing ${file.name}:`, error);
      errors.push({
        file: file.name,
        stage: 'conversion',
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }

  // Step 8: Format final JSON
  if (items.length === 0) {
    return {
      success: false,
      json: null,
      errors,
      warnings,
      message: 'No items were successfully converted',
    };
  }

  // Extract holes map for SVG post-processing
  // (jagua-rs v0.6.4 silently drops holes for items, so we need this for visual overlay)
  const holesMap = new Map<number, PointTuple[][]>();
  items.forEach((item) => {
    if (item.shape.interiors && item.shape.interiors.length > 0) {
      holesMap.set(item.id, item.shape.interiors);
    }
  });

  const json = formatSparrowJson(items, {
    stripHeight: config.stripHeight,
    problemName: config.problemName,
  });

  // Step 9: Validate output JSON
  const jsonValidation = validateSparrowJson(json);

  if (!jsonValidation.valid) {
    return {
      success: false,
      json: null,
      errors: [
        ...errors,
        ...jsonValidation.errors.map((e) => ({
          file: 'output',
          stage: 'json validation',
          message: e,
        })),
      ],
      warnings,
      message: 'Generated JSON is invalid',
    };
  }

  return {
    success: true,
    json,
    errors,
    warnings,
    stats: {
      totalFiles: files.length,
      successfulFiles: items.length,
      failedFiles: errors.length,
      totalItems: items.length,
    },
    holesMap: holesMap.size > 0 ? holesMap : undefined,
  };
}

/**
 * Convert a single contour to polygon points
 * CRITICAL: Polygon MUST be CLOSED (first point == last point) for sparroWASM
 */
function contourToPolygon(
  contour: Contour,
  arcSegments: number = 16,
  splineSegments: number = 100
): PointTuple[] {
  const points: PointTuple[] = [];

  contour.entities.forEach((entity) => {
    const entityPoints = entityToPoints(entity, arcSegments, splineSegments);

    // Add points, avoiding duplicates at connection points
    entityPoints.forEach((point, index) => {
      // Skip first point if it matches last added point (continuity)
      if (index === 0 && points.length > 0) {
        const lastPoint = points[points.length - 1];
        const distance = Math.sqrt(
          Math.pow(point[0] - lastPoint[0], 2) +
            Math.pow(point[1] - lastPoint[1], 2)
        );

        if (distance < 0.01) {
          return;
        }
      }

      points.push(point);
    });
  });

  // CRITICAL FIX: Ensure polygon is CLOSED (first point == last point)
  if (points.length > 0) {
    const firstPoint = points[0];
    const lastPoint = points[points.length - 1];

    const distance = Math.sqrt(
      Math.pow(lastPoint[0] - firstPoint[0], 2) +
        Math.pow(lastPoint[1] - firstPoint[1], 2)
    );

    // If not already closed, add closing point
    if (distance > 0.01) {
      points.push([firstPoint[0], firstPoint[1]]);
      console.log('  Closed polygon by adding closing point');
    }
  }

  // CRITICAL FIX: Subdivide ALL long edges
  const maxEdgeLength = 20.0;
  const subdivided = subdivideAllLongEdges(points, maxEdgeLength);

  if (subdivided.length !== points.length) {
    console.log(
      `  Subdivided polygon: ${points.length} → ${subdivided.length} points (added ${subdivided.length - points.length} points to split long edges)`
    );
  }

  return subdivided;
}

/**
 * Subdivide all edges longer than maxLength
 */
function subdivideAllLongEdges(
  points: PointTuple[],
  maxLength: number = 20.0
): PointTuple[] {
  if (!points || points.length < 2) {
    return points;
  }

  const subdivided: PointTuple[] = [];

  for (let i = 0; i < points.length; i++) {
    const p1 = points[i];
    const p2 = points[(i + 1) % points.length];

    subdivided.push(p1);

    // Calculate edge length
    const edgeLength = Math.sqrt(
      Math.pow(p2[0] - p1[0], 2) + Math.pow(p2[1] - p1[1], 2)
    );

    // If edge is too long, subdivide it
    if (edgeLength > maxLength) {
      const numSegments = Math.ceil(edgeLength / maxLength);

      // Add intermediate points
      for (let j = 1; j < numSegments; j++) {
        const t = j / numSegments;
        const x = p1[0] + t * (p2[0] - p1[0]);
        const y = p1[1] + t * (p2[1] - p1[1]);
        subdivided.push([x, y]);
      }
    }
  }

  return subdivided;
}

/**
 * Convert a single entity to array of points
 */
function entityToPoints(
  entity: DxfEntity,
  arcSegments: number = 16,
  splineSegments: number = 100
): PointTuple[] {
  const points: PointTuple[] = [];

  switch (entity.type) {
    case 'LINE': {
      const lineEntity = entity as DxfLineEntity;
      points.push(
        [lineEntity.vertices[0].x, lineEntity.vertices[0].y],
        [lineEntity.vertices[1].x, lineEntity.vertices[1].y]
      );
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
      polyEntity.vertices.forEach((vertex) => {
        points.push([vertex.x, vertex.y]);
      });

      // Handle bulge (arc segments) in LWPOLYLINE
      if (polyEntity.vertices.some((v) => v.bulge !== undefined && v.bulge !== 0)) {
        console.warn(
          'LWPOLYLINE with bulge detected - bulge handling not yet implemented'
        );
      }
      break;
    }

    case 'ELLIPSE': {
      const ellipseEntity = entity as DxfEllipseEntity;
      console.warn('ELLIPSE entity detected - converting to approximate circle');
      const ellipsePoints = circleToPoints(
        {
          center: ellipseEntity.center,
          radius: ellipseEntity.majorAxisEndPoint
            ? Math.sqrt(
                Math.pow(ellipseEntity.majorAxisEndPoint.x, 2) +
                  Math.pow(ellipseEntity.majorAxisEndPoint.y, 2)
              )
            : 10,
        },
        arcSegments
      );
      points.push(...ellipsePoints);
      break;
    }

    case 'SPLINE': {
      const splineEntity = entity as DxfSplineEntity;
      console.log(
        `  Converting SPLINE entity to points with ${splineSegments} segments`
      );
      const splinePoints = splineToPoints(splineEntity, splineSegments);
      points.push(...splinePoints);
      break;
    }

    default: {
      // Handle unknown entity types safely
      const unknownEntity = entity as DxfEntity;
      console.warn(`entityToPoints: Unknown entity type ${unknownEntity.type}`);
    }
  }

  return points;
}


/**
 * Validate polygon for degenerate cases
 */
function validatePolygon(
  polygon: PointTuple[],
  _filename: string
): PolygonValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!polygon || polygon.length === 0) {
    errors.push('Polygon has no points');
    return { valid: false, errors, warnings };
  }

  if (polygon.length < 3) {
    errors.push(`Polygon has less than 3 points (${polygon.length})`);
    return { valid: false, errors, warnings };
  }

  // Check for duplicate consecutive points
  const tolerance = 0.01;
  let duplicateCount = 0;

  for (let i = 1; i < polygon.length; i++) {
    const prev = polygon[i - 1];
    const curr = polygon[i];

    const dist = Math.sqrt(
      Math.pow(curr[0] - prev[0], 2) + Math.pow(curr[1] - prev[1], 2)
    );

    if (dist < tolerance) {
      duplicateCount++;
      console.warn(
        `  Polygon validation: Found duplicate points at index ${i - 1} and ${i}: [${prev[0]}, ${prev[1]}] ≈ [${curr[0]}, ${curr[1]}]`
      );
    }
  }

  if (duplicateCount > 0) {
    warnings.push(
      `Found ${duplicateCount} duplicate consecutive point(s) - this may cause nesting issues`
    );
  }

  // Check for points at or very near origin
  const nearOriginCount = polygon.filter((p) => {
    const distFromOrigin = Math.sqrt(p[0] * p[0] + p[1] * p[1]);
    return distFromOrigin < 0.01;
  }).length;

  if (nearOriginCount > 1) {
    warnings.push(
      `Found ${nearOriginCount} points near origin [0,0] - may indicate conversion artifacts`
    );
  }

  // Check for very small polygons (degenerate)
  const bbox = calculateBoundingBox(polygon);
  if (bbox.width < 0.1 || bbox.height < 0.1) {
    warnings.push(
      `Polygon is very small (${bbox.width.toFixed(3)}mm x ${bbox.height.toFixed(3)}mm) - may be degenerate`
    );
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}

/**
 * Convert a single DXF content string (convenience function)
 */
export async function convertSingleDxf(
  filename: string,
  content: string,
  settings: DxfConverterOptions = {}
): Promise<ConversionResult> {
  return convertDxfToJson([{ name: filename, content }], settings);
}

/**
 * Get conversion statistics
 */
export function getConversionStats(result: ConversionResult): {
  status: string;
  message?: string;
  errorCount: number;
  warningCount: number;
  totalFiles?: number;
  successfulFiles?: number;
  failedFiles?: number;
  totalItems?: number;
  totalPoints?: number;
  jsonSize?: number;
} {
  if (!result.success) {
    return {
      status: 'failed',
      message: result.message,
      errorCount: result.errors.length,
      warningCount: result.warnings.length,
    };
  }

  return {
    status: 'success',
    ...result.stats,
    errorCount: result.errors.length,
    warningCount: result.warnings.length,
    totalPoints: result.json?.items.reduce(
      (sum, item) => {
        if (item.shape.type === 'simple_polygon') {
          return sum + ((item.shape.data as PointTuple[])?.length || 0);
        } else if (item.shape.type === 'polygon') {
          const data = item.shape.data as { outer: PointTuple[]; inner: PointTuple[][] };
          return sum + (data.outer?.length || 0);
        }
        return sum;
      },
      0
    ),
    jsonSize: result.json ? JSON.stringify(result.json).length : 0,
  };
}

export default {
  convertDxfToJson,
  convertSingleDxf,
  getConversionStats,
};
