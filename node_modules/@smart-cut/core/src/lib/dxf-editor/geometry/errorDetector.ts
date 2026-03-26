/**
 * Error Detector - Main Module
 * Combines all error detection algorithms
 * Based on DXF_REPAIR_EDITOR_IMPLEMENTATION_GUIDE.md Section 7.2
 */

import type { CADEntity, GeometryError, ErrorStats } from '../types';
import { detectGaps } from './gapDetector';
import { detectDanglingLines } from './danglingDetector';
import { detectOverlaps, detectDuplicates } from './overlapDetector';

/**
 * Detect all geometry errors in entities
 */
export function detectAllErrors(entities: CADEntity[], tolerance: number): GeometryError[] {
  const errors: GeometryError[] = [];
  // entityArray is already typed as CADEntity[]
  const entityArray: CADEntity[] = entities;

  // Detect gaps
  const gaps = detectGaps(entityArray, tolerance);
  errors.push(...gaps);

  // Detect dangling lines
  const danglers = detectDanglingLines(entityArray, tolerance);
  errors.push(...danglers);

  // Detect overlapping lines
  const overlaps = detectOverlaps(entityArray, tolerance);
  errors.push(...overlaps);

  // Detect duplicates
  const duplicates = detectDuplicates(entityArray, tolerance);
  errors.push(...duplicates);

  return errors;
}

/**
 * Get error statistics
 */
export function getErrorStats(errors: GeometryError[]): ErrorStats {
  return {
    total: errors.length,
    gaps: errors.filter((e) => e.type === 'gap').length,
    danglers: errors.filter((e) => e.type === 'dangling').length,
    overlaps: errors.filter((e) => e.type === 'overlap').length,
    duplicates: errors.filter((e) => e.type === 'duplicate').length,
    autoFixable: errors.filter((e) => e.autoFixable).length,
  };
}

/**
 * Filter errors by type
 */
export function filterErrorsByType(errors: GeometryError[], type: string): GeometryError[] {
  return errors.filter((e) => e.type === type);
}

/**
 * Find errors affecting specific entity
 */
export function findErrorsForEntity(errors: GeometryError[], entityId: string): GeometryError[] {
  return errors.filter((e) => e.entityIds.includes(entityId));
}

/**
 * Sort errors by location (for consistent navigation)
 */
export function sortErrorsByLocation(errors: GeometryError[]): GeometryError[] {
  return [...errors].sort((a, b) => {
    if (a.location.y !== b.location.y) {
      return a.location.y - b.location.y;
    }
    return a.location.x - b.location.x;
  });
}

export default {
  detectAllErrors,
  getErrorStats,
  filterErrorsByType,
  findErrorsForEntity,
  sortErrorsByLocation,
};
