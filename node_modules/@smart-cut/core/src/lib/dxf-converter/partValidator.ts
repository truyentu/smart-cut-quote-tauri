/**
 * Part Validator
 * Validates individual parts and tracks errors per part
 *
 * Phase 2: Multi-part Error Tracking
 */

import { v4 as uuidv4 } from 'uuid';
import type {
  Contour,
  DetectedPart,
  PartError,
  OpenContourInfo,
  PartValidationStatus,
  DetectedPartWithErrors,
  BoundingBox,
  PointTuple,
} from './types';

/**
 * Calculate adaptive tolerance based on bounding box size
 */
function calculateAdaptiveTolerance(bbox: BoundingBox): number {
  const modelSize = Math.max(bbox.width, bbox.height);
  const minTolerance = 0.001;
  const maxTolerance = 0.1;
  const relativeTolerance = modelSize * 0.0001;
  return Math.max(minTolerance, Math.min(maxTolerance, relativeTolerance));
}

/**
 * Calculate distance between two points
 */
function distance(p1: { x: number; y: number }, p2: { x: number; y: number }): number {
  return Math.sqrt(Math.pow(p2.x - p1.x, 2) + Math.pow(p2.y - p1.y, 2));
}

/**
 * Calculate perimeter of a polygon
 * @internal Used for future enhancements
 */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
function calculatePerimeter(polygon: PointTuple[]): number {
  if (polygon.length < 2) return 0;
  let perimeter = 0;
  for (let i = 1; i < polygon.length; i++) {
    const dx = polygon[i][0] - polygon[i - 1][0];
    const dy = polygon[i][1] - polygon[i - 1][1];
    perimeter += Math.sqrt(dx * dx + dy * dy);
  }
  // Add closing segment
  const first = polygon[0];
  const last = polygon[polygon.length - 1];
  perimeter += Math.sqrt(Math.pow(first[0] - last[0], 2) + Math.pow(first[1] - last[1], 2));
  return perimeter;
}

/**
 * Check if a contour is open and return gap info
 */
function checkContourOpen(
  contour: Contour,
  contourIndex: number,
  tolerance: number
): OpenContourInfo | null {
  // If DXF says it's closed, trust it
  if (contour.closed) {
    return null;
  }

  // Get first and last points from entities
  const entities = contour.entities;
  if (entities.length === 0) {
    return null;
  }

  // Find first and last vertex from entities
  let firstPoint: { x: number; y: number } | null = null;
  let lastPoint: { x: number; y: number } | null = null;
  const entityIds: string[] = [];

  for (const entity of entities) {
    if (entity.handle) {
      entityIds.push(entity.handle);
    }

    if (entity.type === 'LINE') {
      if (!firstPoint) {
        firstPoint = { x: entity.vertices[0].x, y: entity.vertices[0].y };
      }
      lastPoint = { x: entity.vertices[1].x, y: entity.vertices[1].y };
    } else if (entity.type === 'LWPOLYLINE' || entity.type === 'POLYLINE') {
      const vertices = entity.vertices;
      if (vertices.length > 0) {
        if (!firstPoint) {
          firstPoint = { x: vertices[0].x, y: vertices[0].y };
        }
        lastPoint = { x: vertices[vertices.length - 1].x, y: vertices[vertices.length - 1].y };
      }
    } else if (entity.type === 'ARC') {
      // Arc endpoints
      const startAngle = entity.startAngle;
      const endAngle = entity.endAngle;
      const center = entity.center;
      const radius = entity.radius;

      // NOTE: dxf-parser already converts angles to radians - use directly
      const startX = center.x + radius * Math.cos(startAngle);
      const startY = center.y + radius * Math.sin(startAngle);
      const endX = center.x + radius * Math.cos(endAngle);
      const endY = center.y + radius * Math.sin(endAngle);

      if (!firstPoint) {
        firstPoint = { x: startX, y: startY };
      }
      lastPoint = { x: endX, y: endY };
    }
  }

  if (!firstPoint || !lastPoint) {
    return null;
  }

  const gap = distance(firstPoint, lastPoint);

  // Check if gap is significant
  if (gap <= tolerance) {
    return null;
  }

  // Calculate relative gap
  const bbox = contour.boundingBox;
  const perimeter = (bbox.width + bbox.height) * 2; // Rough estimate
  const relativeGap = perimeter > 0 ? gap / perimeter : 0;

  // Only flag if relative gap > 0.1%
  if (relativeGap <= 0.001) {
    return null;
  }

  return {
    contourIndex,
    gapStart: firstPoint,
    gapEnd: lastPoint,
    gapDistance: gap,
    canAutoFix: gap <= tolerance * 10,
    entityIds,
  };
}

/**
 * Validate a single part and return errors
 */
export function validatePart(
  part: DetectedPart,
  contours: Contour[],
  openContourIndices: number[]
): { errors: PartError[]; openContours: OpenContourInfo[] } {
  const errors: PartError[] = [];
  const openContours: OpenContourInfo[] = [];

  const tolerance = calculateAdaptiveTolerance(part.boundingBox);

  // Check 1: Find open contours that belong to this part
  for (const contourIdx of part.sourceContourIndices) {
    // Check if this contour index is in the known open list
    if (openContourIndices.includes(contourIdx)) {
      const contour = contours[contourIdx];
      if (contour) {
        const openInfo = checkContourOpen(contour, contourIdx, tolerance);
        if (openInfo) {
          openContours.push(openInfo);

          errors.push({
            id: uuidv4(),
            type: 'OPEN_CONTOUR',
            severity: 'error',
            message: `Open contour: ${openInfo.gapDistance.toFixed(3)}mm gap`,
            contourIndex: contourIdx,
            entityIds: openInfo.entityIds,
            autoFixable: openInfo.canAutoFix,
            fixSuggestion: openInfo.canAutoFix
              ? 'Can be automatically closed by snapping endpoints'
              : 'Manual editing required to close the contour',
            location: openInfo.gapStart,
          });
        }
      }
    }
  }

  // Check 2: Validate exterior polygon
  if (part.exterior.length < 3) {
    errors.push({
      id: uuidv4(),
      type: 'INVALID_GEOMETRY',
      severity: 'error',
      message: 'Exterior polygon has less than 3 vertices',
      entityIds: [],
      autoFixable: false,
    });
  }

  // Check 3: Validate holes
  for (let i = 0; i < part.holes.length; i++) {
    const hole = part.holes[i];
    if (hole.length < 3) {
      errors.push({
        id: uuidv4(),
        type: 'INVALID_GEOMETRY',
        severity: 'warning',
        message: `Hole ${i + 1} has less than 3 vertices`,
        entityIds: [],
        autoFixable: false,
      });
    }
  }

  return { errors, openContours };
}

/**
 * Validate all parts and add error tracking
 */
export function validateAllParts(
  parts: DetectedPart[],
  contours: Contour[],
  openContourIndices: number[]
): DetectedPartWithErrors[] {
  const validatedParts: DetectedPartWithErrors[] = [];

  for (const part of parts) {
    const { errors, openContours } = validatePart(part, contours, openContourIndices);

    // Determine validation status
    let validationStatus: PartValidationStatus = 'valid';
    if (errors.some((e) => e.severity === 'error')) {
      validationStatus = 'has_errors';
    } else if (errors.some((e) => e.severity === 'warning')) {
      validationStatus = 'has_warnings';
    }

    const autoFixableCount = errors.filter((e) => e.autoFixable).length;

    const validatedPart: DetectedPartWithErrors = {
      ...part,
      validationStatus,
      errors,
      openContours,
      autoFixableCount,
    };

    validatedParts.push(validatedPart);
  }

  return validatedParts;
}

/**
 * Find open contours in a list of contours
 * Returns indices of contours that are open
 */
export function findOpenContourIndices(contours: Contour[]): number[] {
  const openIndices: number[] = [];

  for (let i = 0; i < contours.length; i++) {
    if (!contours[i].closed) {
      openIndices.push(i);
    }
  }

  return openIndices;
}

/**
 * Get summary of part validation results
 */
export function getValidationSummary(parts: DetectedPartWithErrors[]): {
  totalParts: number;
  validParts: number;
  partsWithErrors: number;
  partsWithWarnings: number;
  totalErrors: number;
  totalAutoFixable: number;
} {
  const validParts = parts.filter((p) => p.validationStatus === 'valid').length;
  const partsWithErrors = parts.filter((p) => p.validationStatus === 'has_errors').length;
  const partsWithWarnings = parts.filter((p) => p.validationStatus === 'has_warnings').length;
  const totalErrors = parts.reduce((sum, p) => sum + p.errors.length, 0);
  const totalAutoFixable = parts.reduce((sum, p) => sum + p.autoFixableCount, 0);

  return {
    totalParts: parts.length,
    validParts,
    partsWithErrors,
    partsWithWarnings,
    totalErrors,
    totalAutoFixable,
  };
}
