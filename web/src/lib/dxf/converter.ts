/**
 * Main DXF to JSON Converter (TypeScript Port)
 *
 * Orchestrates the entire conversion process:
 * 1. Parse DXF files
 * 2. Extract entities
 * 3. Build contours
 * 4. Convert to polygon points
 * 5. Detect exterior vs holes
 * 6. Format as Sparrow JSON
 *
 * Ported from: refactor_dxf_converter_js/src/core/converter.js
 */

import type {
  DxfFileInput,
  ConversionResult,
  ConversionSettings,
  NestingConfig,
  NestingItem,
  Polygon,
  BoundingBox,
  Shape,
  Contour,
  DxfEntity,
  ValidationResult,
  ConversionStats,
} from './types';

// Note: Các import này sẽ cần dxf-parser package
// npm install dxf-parser
import DxfParser from 'dxf-parser';

/**
 * Convert multiple DXF files to Sparrow JSON format
 */
export async function convertDxfToJson(
  files: DxfFileInput[],
  settings: ConversionSettings = {}
): Promise<ConversionResult> {
  const defaultSettings: NestingConfig = {
    bin: {
      width: 1500,
      height: 6000,
    },
    spacing: 5,
    arcSegments: 32,
    splineSegments: 100, // CRITICAL: 100 segments for SPLINE
    allowRotations: true,
    rotationSteps: 4,
    tolerance: 0.1,
    autoClose: true,
  };

  const config = { ...defaultSettings, ...settings };

  const items: NestingItem[] = [];
  const errors: any[] = [];
  const warnings: any[] = [];

  // Process each DXF file
  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    const quantity = file.quantity || 1;

    try {
      console.log(
        `Processing file ${i + 1}/${files.length}: ${file.name} (quantity: ${quantity})`
      );

      // Step 1: Parse DXF
      const parseResult = parseDxf(file.content);

      if (!parseResult.success) {
        errors.push({
          file: file.name,
          stage: 'parsing',
          message: parseResult.error,
        });
        continue;
      }

      const dxf = parseResult.data!;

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

      if (validation.warnings.length > 0) {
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
      const entities = filterEntitiesByType(allEntities, supportedTypes);

      console.log(
        `  Entities: ${entities.length} (${allEntities.length} total)`
      );

      if (entities.length === 0) {
        errors.push({
          file: file.name,
          stage: 'extraction',
          message: 'No supported entities found',
        });
        continue;
      }

      // Step 4: Build contours
      const contours = buildContours(entities, {
        tolerance: config.tolerance || 0.5,
        autoClose: config.autoClose,
        minContourLength: 1,
      });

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
        contourToPolygon(
          contour,
          config.arcSegments || 32,
          config.splineSegments || 100
        )
      );

      // Step 6: Detect exterior vs holes
      const shape = detectShapeFromPolygons(polygons);

      // Step 6.5: Validate polygon
      const polygonValidation = validatePolygon(shape.exterior, file.name);

      if (polygonValidation.warnings.length > 0) {
        warnings.push(
          ...polygonValidation.warnings.map((w) => ({
            file: file.name,
            message: w,
          }))
        );
      }

      if (!polygonValidation.valid) {
        errors.push({
          file: file.name,
          stage: 'polygon validation',
          message: polygonValidation.errors.join('; '),
        });
        continue;
      }

      // Step 7: Create item for this file
      const item: NestingItem = {
        id: i,
        quantity: quantity,
        shape: {
          exterior: shape.exterior,
          interiors: shape.holes,
        },
        allowed_rotations: config.allowRotations ? [0, 90, 180, 270] : [0],
        metadata: {
          filename: file.name,
          originalEntityCount: allEntities.length,
          contourCount: contours.length,
          boundingBox: shape.boundingBox,
        },
      };

      items.push(item);
      console.log(`  ✓ Successfully converted ${file.name}`);
    } catch (error: any) {
      console.error(`Error processing ${file.name}:`, error);
      errors.push({
        file: file.name,
        stage: 'conversion',
        message: error.message,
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

  const json = {
    items,
    config,
  };

  // Step 9: Validate output JSON
  const jsonValidation = validateNestingJson(json);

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
  };
}

/**
 * Parse DXF file content
 */
function parseDxf(dxfContent: string): {
  success: boolean;
  data: any | null;
  error: string | null;
} {
  const parser = new DxfParser();

  try {
    const dxf = parser.parseSync(dxfContent);
    return {
      success: true,
      data: dxf,
      error: null,
    };
  } catch (error: any) {
    console.error('DXF parsing error:', error);
    return {
      success: false,
      data: null,
      error: error.message,
    };
  }
}

/**
 * Extract entities from parsed DXF
 */
function extractEntities(dxf: any): DxfEntity[] {
  if (!dxf || !dxf.entities) {
    return [];
  }
  return dxf.entities;
}

/**
 * Filter entities by type
 */
function filterEntitiesByType(
  entities: DxfEntity[],
  types: string[]
): DxfEntity[] {
  return entities.filter((entity) => types.includes(entity.type));
}

/**
 * Validate DXF data
 */
function validateDxf(dxf: any): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!dxf) {
    errors.push('DXF data is null or undefined');
    return { valid: false, errors, warnings };
  }

  if (!dxf.entities || dxf.entities.length === 0) {
    errors.push('DXF has no entities');
    return { valid: false, errors, warnings };
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}

/**
 * Build contours from entities (PLACEHOLDER - needs full implementation)
 * TODO: Import from contourBuilder.ts
 */
function buildContours(
  entities: DxfEntity[],
  options: any
): Contour[] {
  // SIMPLIFIED PLACEHOLDER - real implementation in contourBuilder.ts
  // For now, treat each entity as a separate contour
  return entities.map((entity) => ({
    entities: [entity],
    isClosed: entity.type === 'CIRCLE' || entity.type === 'LWPOLYLINE',
    length: 1,
  }));
}

/**
 * Validate contours
 */
function validateContours(contours: Contour[]): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (contours.length === 0) {
    errors.push('No contours found');
  }

  return { valid: errors.length === 0, errors, warnings };
}

/**
 * Convert contour to polygon points
 * CRITICAL: Polygon MUST be CLOSED (first point == last point)
 */
function contourToPolygon(
  contour: Contour,
  arcSegments: number = 32,
  splineSegments: number = 100
): Polygon {
  const points: Polygon = [];

  contour.entities.forEach((entity) => {
    const entityPoints = entityToPoints(entity, arcSegments, splineSegments);

    // Add points, avoiding duplicates
    entityPoints.forEach((point, index) => {
      if (index === 0 && points.length > 0) {
        const lastPoint = points[points.length - 1];
        const distance = Math.sqrt(
          Math.pow(point[0] - lastPoint[0], 2) +
            Math.pow(point[1] - lastPoint[1], 2)
        );

        if (distance < 0.01) {
          return; // Skip duplicate
        }
      }

      points.push(point);
    });
  });

  // CRITICAL: Ensure polygon is CLOSED
  if (points.length > 0) {
    const firstPoint = points[0];
    const lastPoint = points[points.length - 1];

    const distance = Math.sqrt(
      Math.pow(lastPoint[0] - firstPoint[0], 2) +
        Math.pow(lastPoint[1] - firstPoint[1], 2)
    );

    if (distance > 0.01) {
      points.push([firstPoint[0], firstPoint[1]]);
      console.log('  Closed polygon by adding closing point');
    }
  }

  // Subdivide long edges
  const maxEdgeLength = 20.0;
  const subdivided = subdivideAllLongEdges(points, maxEdgeLength);

  if (subdivided.length !== points.length) {
    console.log(
      `  Subdivided polygon: ${points.length} → ${subdivided.length} points`
    );
  }

  return subdivided;
}

/**
 * Subdivide all edges longer than maxLength
 */
function subdivideAllLongEdges(
  points: Polygon,
  maxLength: number = 20.0
): Polygon {
  if (!points || points.length < 2) {
    return points;
  }

  const subdivided: Polygon = [];

  for (let i = 0; i < points.length; i++) {
    const p1 = points[i];
    const p2 = points[(i + 1) % points.length];

    subdivided.push(p1);

    const edgeLength = Math.sqrt(
      Math.pow(p2[0] - p1[0], 2) + Math.pow(p2[1] - p1[1], 2)
    );

    if (edgeLength > maxLength) {
      const numSegments = Math.ceil(edgeLength / maxLength);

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
 * Convert entity to points (SIMPLIFIED PLACEHOLDER)
 * TODO: Full implementation with arc, spline, etc.
 */
function entityToPoints(
  entity: DxfEntity,
  arcSegments: number = 32,
  splineSegments: number = 100
): Polygon {
  const points: Polygon = [];

  switch (entity.type) {
    case 'LINE':
      if (entity.vertices && entity.vertices.length >= 2) {
        points.push(
          [entity.vertices[0].x, entity.vertices[0].y],
          [entity.vertices[1].x, entity.vertices[1].y]
        );
      }
      break;

    case 'CIRCLE':
      if (entity.center && entity.radius) {
        for (let i = 0; i <= arcSegments; i++) {
          const angle = (i / arcSegments) * 2 * Math.PI;
          const x = entity.center.x + entity.radius * Math.cos(angle);
          const y = entity.center.y + entity.radius * Math.sin(angle);
          points.push([x, y]);
        }
      }
      break;

    case 'LWPOLYLINE':
    case 'POLYLINE':
      if (entity.vertices) {
        entity.vertices.forEach((vertex) => {
          points.push([vertex.x, vertex.y]);
        });
      }
      break;

    // TODO: Implement ARC, SPLINE, etc.
    default:
      console.warn(`entityToPoints: Unknown entity type ${entity.type}`);
  }

  return points;
}

/**
 * Detect exterior and holes from polygons
 */
function detectShapeFromPolygons(polygons: Polygon[]): Shape {
  if (polygons.length === 0) {
    return {
      exterior: [],
      holes: [],
      boundingBox: { minX: 0, minY: 0, maxX: 0, maxY: 0, width: 0, height: 0 },
    };
  }

  // Single polygon - it's the exterior
  if (polygons.length === 1) {
    return {
      exterior: polygons[0],
      holes: [],
      boundingBox: calculateBoundingBox(polygons[0]),
    };
  }

  // Multiple polygons - use area to detect exterior vs holes
  // TODO: Implement proper detection logic
  const sortedByArea = polygons
    .map((p) => ({
      polygon: p,
      area: Math.abs(calculateSignedArea(p)),
    }))
    .sort((a, b) => b.area - a.area);

  return {
    exterior: sortedByArea[0].polygon,
    holes: sortedByArea.slice(1).map((p) => p.polygon),
    boundingBox: calculateBoundingBox(sortedByArea[0].polygon),
  };
}

/**
 * Calculate signed area (for winding order)
 */
function calculateSignedArea(polygon: Polygon): number {
  let area = 0;
  for (let i = 0; i < polygon.length - 1; i++) {
    const p1 = polygon[i];
    const p2 = polygon[i + 1];
    area += p1[0] * p2[1] - p2[0] * p1[1];
  }
  return area / 2;
}

/**
 * Calculate bounding box
 */
function calculateBoundingBox(points: Polygon): BoundingBox {
  if (!points || points.length === 0) {
    return { minX: 0, minY: 0, maxX: 0, maxY: 0, width: 0, height: 0 };
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  points.forEach((point) => {
    const x = point[0];
    const y = point[1];

    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  });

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
 * Validate polygon
 */
function validatePolygon(
  polygon: Polygon,
  filename: string
): ValidationResult {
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

  // Check for very small polygons
  const bbox = calculateBoundingBox(polygon);
  if (bbox.width < 0.1 || bbox.height < 0.1) {
    warnings.push(
      `Polygon is very small (${bbox.width.toFixed(3)}mm x ${bbox.height.toFixed(3)}mm)`
    );
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}

/**
 * Validate nesting JSON output
 */
function validateNestingJson(json: any): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!json.items || json.items.length === 0) {
    errors.push('No items in output');
  }

  return { valid: errors.length === 0, errors, warnings };
}

/**
 * Convert a single DXF file (convenience function)
 */
export async function convertSingleDxf(
  filename: string,
  content: string,
  settings: ConversionSettings = {}
): Promise<ConversionResult> {
  return convertDxfToJson([{ name: filename, content }], settings);
}

/**
 * Get conversion statistics
 */
export function getConversionStats(result: ConversionResult): ConversionStats {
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
    totalPoints: result.json!.items.reduce(
      (sum, item) => sum + item.shape.exterior.length,
      0
    ),
    jsonSize: JSON.stringify(result.json).length,
  };
}
